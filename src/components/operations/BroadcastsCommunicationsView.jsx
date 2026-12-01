import React, { useState, useEffect, useMemo } from 'react';
import {
  Megaphone,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Store,
  Plus,
  X,
  Search,
  ChevronDown,
  Trash2,
  FileText,
  Send,
  Users,
  ShieldAlert,
  BellRing,
  Check
} from 'lucide-react';
import {
  getOpsBroadcasts,
  saveOpsBroadcast,
  acknowledgeOpsBroadcast,
  deleteOpsBroadcast,
  getOpsLocations
} from '../../lib/operations';

// Visual helper for broadcast icon and box styling
function getBroadcastVisual(priority) {
  const prio = (priority || '').toLowerCase();
  if (prio === 'urgent') {
    return { icon: ShieldAlert, boxClass: 'bcast-urgent', label: 'Urgent' };
  }
  if (prio === 'high') {
    return { icon: AlertTriangle, boxClass: 'bcast-high', label: 'High Priority' };
  }
  return { icon: Megaphone, boxClass: 'bcast-normal', label: 'Notice' };
}

export default function BroadcastsCommunicationsView() {
  const [broadcasts, setBroadcasts] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [filterView, setFilterView] = useState('all'); // 'all' | 'urgent' | 'pending_ack'
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [activeBroadcast, setActiveBroadcast] = useState(null);
  const [hasAcknowledged, setHasAcknowledged] = useState(false);

  // New Broadcast Form State
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Operations & Policy');
  const [newPriority, setNewPriority] = useState('normal');
  const [newAudience, setNewAudience] = useState('All Outlets & Staff');
  const [newLocationId, setNewLocationId] = useState('all');
  const [newContent, setNewContent] = useState('');
  const [newRequireAck, setNewRequireAck] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [allBroadcasts, allLocs] = await Promise.all([
        getOpsBroadcasts(),
        getOpsLocations()
      ]);
      setBroadcasts(allBroadcasts || []);
      setLocations(allLocs || []);
    } catch (err) {
      console.error('Failed to load broadcasts data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Counts for filter view
  const { urgentCount, pendingAckCount } = useMemo(() => {
    let urg = 0;
    let pending = 0;
    broadcasts.forEach((b) => {
      if (b.priority === 'urgent' || b.priority === 'high') urg++;
      if (b.requires_acknowledgment && (b.acknowledged_count || 0) < (b.total_target_count || 24)) {
        pending++;
      }
    });
    return { urgentCount: urg, pendingAckCount: pending };
  }, [broadcasts]);

  // Filtered broadcasts
  const filteredBroadcasts = useMemo(() => {
    return broadcasts.filter((bcast) => {
      // Filter tab
      if (filterView === 'urgent' && bcast.priority !== 'urgent' && bcast.priority !== 'high') {
        return false;
      }
      if (filterView === 'pending_ack' && (!bcast.requires_acknowledgment || (bcast.acknowledged_count || 0) >= (bcast.total_target_count || 24))) {
        return false;
      }

      // Location filter
      if (selectedLocationId !== 'all' && bcast.location_id !== 'all' && bcast.location_id !== selectedLocationId) {
        return false;
      }

      // Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchTitle = (bcast.title || '').toLowerCase().includes(query);
        const matchCat = (bcast.category || '').toLowerCase().includes(query);
        const matchAudience = (bcast.target_audience || '').toLowerCase().includes(query);
        const matchContent = (bcast.content || '').toLowerCase().includes(query);
        const matchSender = (bcast.sender_name || '').toLowerCase().includes(query);
        if (!matchTitle && !matchCat && !matchAudience && !matchContent && !matchSender) {
          return false;
        }
      }

      return true;
    });
  }, [broadcasts, filterView, selectedLocationId, searchQuery]);

  // Handle Create Broadcast
  async function handleCreateBroadcast(e) {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;

    const payload = {
      title: newTitle.trim(),
      category: newCategory,
      priority: newPriority,
      target_audience: newAudience,
      location_id: newLocationId,
      sender_name: 'Store Operations Lead',
      sent_at: new Date().toISOString(),
      requires_acknowledgment: newRequireAck,
      total_target_count: 28,
      acknowledged_count: 0,
      content: newContent.trim()
    };

    try {
      const created = await saveOpsBroadcast(payload);
      setBroadcasts((prev) => [created, ...prev]);
      setIsCreateOpen(false);
      setNewTitle('');
      setNewContent('');
      setNewRequireAck(true);
    } catch (err) {
      console.error('Failed to create broadcast:', err);
    }
  }

  // Handle Staff Acknowledgment
  async function handleAcknowledge(bcastId) {
    try {
      const updated = await acknowledgeOpsBroadcast(bcastId, 'Store Staff');
      if (updated) {
        setBroadcasts((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        if (activeBroadcast?.id === updated.id) {
          setActiveBroadcast(updated);
        }
      }
      setHasAcknowledged(true);
    } catch (err) {
      console.error('Failed to acknowledge broadcast:', err);
    }
  }

  // Handle Delete Broadcast
  async function handleDeleteBroadcast(id, e) {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this broadcast announcement?')) return;
    try {
      await deleteOpsBroadcast(id);
      setBroadcasts((prev) => prev.filter((b) => b.id !== id));
      if (activeBroadcast?.id === id) setActiveBroadcast(null);
    } catch (err) {
      console.error('Failed to delete broadcast:', err);
    }
  }

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Calm & Balanced) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: View Dropdown Selector (No horizontal tabs) */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <Megaphone size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={filterView}
              onChange={(e) => setFilterView(e.target.value)}
              title="Filter broadcasts"
            >
              <option value="all">All Broadcasts ({broadcasts.length})</option>
              <option value="urgent">Urgent & High Priority ({urgentCount})</option>
              <option value="pending_ack">Pending Acknowledgment ({pendingAckCount})</option>
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>
        </div>

        {/* Right: Search + Outlet Filter + Primary Action CTA */}
        <div className="ops-header-right">
          <div className="ops-search-wrapper">
            <Search size={14} strokeWidth={1.8} className="ops-search-icon" />
            <input
              type="text"
              placeholder="Search announcements, policies, keywords..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="ops-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                className="ops-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="ops-location-select-wrap">
            <Store size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={selectedLocationId}
              onChange={(e) => setSelectedLocationId(e.target.value)}
              title="Filter by outlet"
            >
              <option value="all">All Outlets ({locations.length || 3})</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>

          <button
            type="button"
            className="ops-primary-btn"
            onClick={() => setIsCreateOpen(true)}
          >
            <Plus size={14} strokeWidth={2.4} />
            <span>New Broadcast</span>
          </button>
        </div>
      </header>

      {/* ----------------- CONTENT CANVAS ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {filteredBroadcasts.length === 0 ? (
            <div className="ops-clean-empty">
              {loading
                ? 'Loading broadcast announcements...'
                : searchQuery || filterView !== 'all' || selectedLocationId !== 'all'
                ? 'No broadcast notices match your filter.'
                : 'No broadcasts sent yet. Click "New Broadcast" to message store teams.'}
            </div>
          ) : (
            <div className="ops-clean-list">
              {filteredBroadcasts.map((bcast) => {
                const visual = getBroadcastVisual(bcast.priority);
                const IconComponent = visual.icon;
                const dateStr = bcast.sent_at
                  ? new Date(bcast.sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                  : 'Recently';
                const ackCount = bcast.acknowledged_count || 0;
                const totalTarget = bcast.total_target_count || 24;
                const ackPercent = Math.min(100, Math.round((ackCount / totalTarget) * 100));
                const isUrgent = bcast.priority === 'urgent';
                const isHigh = bcast.priority === 'high';

                return (
                  <div
                    key={bcast.id}
                    className="ops-routine-card"
                    onClick={() => {
                      setActiveBroadcast(bcast);
                      setHasAcknowledged(false);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="ops-routine-card-left">
                      <div className={`ops-routine-icon-box ${visual.boxClass}`}>
                        <IconComponent size={22} strokeWidth={1.8} />
                      </div>

                      <div className="ops-routine-details">
                        <h3 className="ops-routine-title">{bcast.title}</h3>
                        <div className="ops-routine-meta-row">
                          <span
                            className={`ops-priority-tag ${bcast.priority || 'normal'}`}
                          >
                            {bcast.priority}
                          </span>
                          <span className="ops-meta-dot">·</span>
                          <span>{bcast.category}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{bcast.target_audience}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>Sent {dateStr}</span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="ops-routine-card-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Read Receipts / Acknowledgment Pill */}
                      {bcast.requires_acknowledgment ? (
                        <span
                          className={`ops-compliance-pill ${
                            ackPercent >= 80 ? 'approved' : 'action_required'
                          }`}
                        >
                          <CheckCircle2 size={13} strokeWidth={2} />
                          <span>{ackCount}/{totalTarget} Confirmed ({ackPercent}%)</span>
                        </span>
                      ) : (
                        <span className="ops-compliance-pill approved" style={{ background: '#f1f5f9', color: '#475569', borderColor: '#e2e8f0' }}>
                          <BellRing size={13} strokeWidth={2} />
                          <span>Notice Only</span>
                        </span>
                      )}

                      <button
                        type="button"
                        className="ops-run-btn secondary"
                        onClick={() => {
                          setActiveBroadcast(bcast);
                          setHasAcknowledged(false);
                        }}
                      >
                        <FileText size={13} strokeWidth={2} />
                        <span>View Notice</span>
                      </button>

                      <button
                        type="button"
                        className="ops-delete-btn"
                        title="Delete announcement"
                        onClick={(e) => handleDeleteBroadcast(bcast.id, e)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ----------------- CREATE BROADCAST MODAL ----------------- */}
      {isCreateOpen && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsCreateOpen(false)}
        >
          <div
            className="ops-clean-modal compact"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleCreateBroadcast} className="ops-clean-modal-form">
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">New Broadcast Announcement</h2>
                  <p className="ops-clean-modal-sub">
                    Send targeted operational notices and policy updates to frontline teams
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsCreateOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                {/* 1. Title */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Notice Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Festive Season Extended Operating Hours & Overtime Roster"
                    className="ops-clean-input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    autoFocus
                  />
                </div>

                {/* 2. Category & Priority */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Category</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                      >
                        <option value="Operations & Policy">Operations & Policy</option>
                        <option value="Health & Safety">Health & Safety</option>
                        <option value="Cash & Compliance">Cash & Compliance</option>
                        <option value="Product Launch">Product Launch</option>
                        <option value="Emergency Alert">Emergency Alert</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Priority</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newPriority}
                        onChange={(e) => setNewPriority(e.target.value)}
                      >
                        <option value="normal">Normal</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                {/* 3. Target Audience & Location */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Target Audience</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newAudience}
                        onChange={(e) => setNewAudience(e.target.value)}
                      >
                        <option value="All Outlets & Staff">All Outlets & Staff</option>
                        <option value="Kitchen & Food Handlers">Kitchen & Food Handlers</option>
                        <option value="Cashiers & Shift Leads">Cashiers & Shift Leads</option>
                        <option value="Baristas & Coffee Leads">Baristas & Coffee Leads</option>
                        <option value="Store Managers Only">Store Managers Only</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Store Scope</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newLocationId}
                        onChange={(e) => setNewLocationId(e.target.value)}
                      >
                        <option value="all">All Outlets (Network-wide)</option>
                        {locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                {/* 4. Mandatory Acknowledgment Toggle */}
                <div style={{ padding: '12px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={newRequireAck}
                      onChange={(e) => setNewRequireAck(e.target.checked)}
                      style={{ width: 16, height: 16, accentColor: '#0f172a' }}
                    />
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 500, color: '#0f172a' }}>
                        Require Staff Tap-to-Acknowledge
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b' }}>
                        Enables mandatory read receipts and compliance confirmation tracking
                      </div>
                    </div>
                  </label>
                </div>

                {/* 5. Message Content */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Notice Message *</label>
                  <textarea
                    required
                    placeholder="Type corporate announcement, scheduling instructions, safety alert, or operational guidelines..."
                    className="ops-clean-input"
                    rows={4}
                    style={{ height: 100, padding: '10px 14px', resize: 'vertical' }}
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                  />
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsCreateOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn">
                  <Send size={13} style={{ marginRight: 6 }} />
                  Send Broadcast
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ----------------- VIEW BROADCAST MODAL ----------------- */}
      {activeBroadcast && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setActiveBroadcast(null)}
        >
          <div
            className="ops-clean-modal"
            style={{ maxWidth: 600 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">{activeBroadcast.title}</h2>
                <p className="ops-clean-modal-sub">
                  <span>{activeBroadcast.category}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>Sent by {activeBroadcast.sender_name}</span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActiveBroadcast(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body" style={{ gap: 16 }}>
              {/* Meta details bar */}
              <div className="ops-issue-detail-card">
                <div className="ops-issue-detail-row">
                  <div className="ops-issue-detail-col">
                    <label>Priority</label>
                    <span>
                      <span className={`ops-priority-tag ${activeBroadcast.priority || 'normal'}`}>
                        {activeBroadcast.priority}
                      </span>
                    </span>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Audience</label>
                    <span style={{ fontSize: 13, color: '#0f172a' }}>
                      {activeBroadcast.target_audience}
                    </span>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Sent Date</label>
                    <span style={{ fontSize: 13, color: '#64748b' }}>
                      {activeBroadcast.sent_at ? new Date(activeBroadcast.sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Recently'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Message Content Body */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">Notice Announcement Body</label>
                <div
                  className="ops-issue-notes-box"
                  style={{ fontSize: 13.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', color: '#0f172a' }}
                >
                  {activeBroadcast.content}
                </div>
              </div>

              {/* Read Receipts & Acknowledgment Progress */}
              {activeBroadcast.requires_acknowledgment && (
                <div style={{ padding: '14px 16px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 13 }}>
                    <span style={{ fontWeight: 600, color: '#0f172a' }}>
                      Staff Acknowledgment Status
                    </span>
                    <span style={{ fontWeight: 600, color: '#059669' }}>
                      {activeBroadcast.acknowledged_count || 0} of {activeBroadcast.total_target_count || 24} confirmed ({Math.min(100, Math.round(((activeBroadcast.acknowledged_count || 0) / (activeBroadcast.total_target_count || 24)) * 100))}%)
                    </span>
                  </div>

                  <div className="ops-ack-progress-track">
                    <div
                      className="ops-ack-progress-fill"
                      style={{
                        width: `${Math.min(100, Math.round(((activeBroadcast.acknowledged_count || 0) / (activeBroadcast.total_target_count || 24)) * 100))}%`
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActiveBroadcast(null)}
              >
                Close
              </button>

              {activeBroadcast.requires_acknowledgment && (
                <button
                  type="button"
                  className="ops-primary-btn"
                  disabled={hasAcknowledged}
                  onClick={() => handleAcknowledge(activeBroadcast.id)}
                >
                  <Check size={14} strokeWidth={2.4} />
                  <span>{hasAcknowledged ? 'Acknowledged' : 'Tap to Acknowledge'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
