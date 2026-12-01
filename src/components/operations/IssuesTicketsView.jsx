import React, { useState, useEffect, useMemo } from 'react';
import {
  Ticket,
  Plus,
  Search,
  Store,
  ChevronDown,
  X,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Wrench,
  Droplets,
  AlertCircle,
  FileText,
  Trash2,
  RotateCcw,
  User,
  ArrowRight
} from 'lucide-react';
import {
  getOpsIssues,
  saveOpsIssue,
  updateOpsIssueStatus,
  deleteOpsIssue,
  getOpsLocations
} from '../../lib/operations';

// Helper to format clean card metadata
function formatIssueMeta(issue) {
  const store = (issue.location_name || 'All Outlets').replace(/\s+(Outlet|Store|Hub)$/i, '');
  const assignee = issue.assigned_to_name || 'Store Manager';
  
  // Format SLA / Due status
  let slaText = 'SLA: 24h';
  if (issue.status === 'resolved') {
    slaText = 'Resolved';
  } else if (issue.sla_due_at) {
    const diffHours = Math.round((new Date(issue.sla_due_at).getTime() - Date.now()) / 3600000);
    if (diffHours < 0) {
      slaText = 'Overdue';
    } else if (diffHours <= 24) {
      slaText = `SLA: ${diffHours}h left`;
    } else {
      slaText = `SLA: ${Math.round(diffHours / 24)}d left`;
    }
  }

  return { store, assignee, slaText };
}

// Category visual helper
function getCategoryVisual(category) {
  const cat = (category || '').toLowerCase();
  if (cat.includes('hygiene') || cat.includes('food')) {
    return { icon: ShieldAlert, boxClass: 'hygiene', label: 'Hygiene' };
  }
  if (cat.includes('equip') || cat.includes('chiller') || cat.includes('pos')) {
    return { icon: Wrench, boxClass: 'equipment', label: 'Equipment' };
  }
  if (cat.includes('facil') || cat.includes('pipe') || cat.includes('leak') || cat.includes('water')) {
    return { icon: Droplets, boxClass: 'facilities', label: 'Facilities' };
  }
  if (cat.includes('safe') || cat.includes('security')) {
    return { icon: AlertTriangle, boxClass: 'safety', label: 'Safety' };
  }
  return { icon: Ticket, boxClass: 'general', label: 'Operations' };
}

export default function IssuesTicketsView() {
  const [tab, setTab] = useState('all'); // 'all' | 'open' | 'in_progress' | 'resolved'
  const [issues, setIssues] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Active Issue Detail Modal
  const [activeIssue, setActiveIssue] = useState(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Report Issue Modal
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newLocationId, setNewLocationId] = useState('');
  const [newCategory, setNewCategory] = useState('hygiene');
  const [newSeverity, setNewSeverity] = useState('medium');
  const [newAssignee, setNewAssignee] = useState('Store Manager');
  const [newSlaHours, setNewSlaHours] = useState('24');
  const [newDescription, setNewDescription] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [allIssues, locs] = await Promise.all([
        getOpsIssues(),
        getOpsLocations()
      ]);
      setIssues(allIssues || []);
      setLocations(locs || []);
      if (locs?.length > 0 && !newLocationId) {
        setNewLocationId(locs[0].id);
      }
    } catch (err) {
      console.error('Failed to load issues data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Counts for tabs
  const openCount = useMemo(() => issues.filter((i) => i.status === 'open').length, [issues]);
  const inProgressCount = useMemo(() => issues.filter((i) => i.status === 'in_progress').length, [issues]);
  const resolvedCount = useMemo(() => issues.filter((i) => i.status === 'resolved').length, [issues]);

  // Filtered Issues list
  const filteredIssues = useMemo(() => {
    return issues.filter((issue) => {
      // Tab filter
      if (tab === 'open' && issue.status !== 'open') return false;
      if (tab === 'in_progress' && issue.status !== 'in_progress') return false;
      if (tab === 'resolved' && issue.status !== 'resolved') return false;

      // Location filter
      if (selectedLocationId !== 'all' && issue.location_id !== selectedLocationId) return false;

      // Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchTitle = (issue.title || '').toLowerCase().includes(query);
        const matchDesc = (issue.description || '').toLowerCase().includes(query);
        const matchAssignee = (issue.assigned_to_name || '').toLowerCase().includes(query);
        const matchLocation = (issue.location_name || '').toLowerCase().includes(query);
        const matchCat = (issue.category || '').toLowerCase().includes(query);
        if (!matchTitle && !matchDesc && !matchAssignee && !matchLocation && !matchCat) {
          return false;
        }
      }

      return true;
    });
  }, [issues, tab, selectedLocationId, searchQuery]);

  // Open Issue Detail
  function handleOpenDetail(issue) {
    setActiveIssue(issue);
    setResolutionNotes(issue.resolution_notes || '');
  }

  // Quick Status Updates
  async function handleUpdateStatus(issueId, newStatus, extra = {}) {
    setIsSubmitting(true);
    try {
      const updated = await updateOpsIssueStatus(issueId, newStatus, extra);
      if (updated) {
        setIssues((prev) => prev.map((i) => (i.id === issueId ? updated : i)));
        if (activeIssue && activeIssue.id === issueId) {
          setActiveIssue(updated);
        }
      }
    } catch (err) {
      console.error('Failed to update issue status:', err);
    } finally {
      setIsSubmitting(false);
    }
  }

  // Resolve Ticket
  async function handleResolveIssue() {
    if (!activeIssue) return;
    await handleUpdateStatus(activeIssue.id, 'resolved', {
      resolution_notes: resolutionNotes.trim() || 'Issue resolved per frontline operational standards.',
      resolved_by_name: 'Store Manager',
      resolved_at: new Date().toISOString()
    });
    setActiveIssue(null);
  }

  // Delete Issue
  async function handleDeleteIssue(issueId, e) {
    if (e) e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this issue ticket?')) return;
    try {
      await deleteOpsIssue(issueId);
      setIssues((prev) => prev.filter((i) => i.id !== issueId));
      if (activeIssue?.id === issueId) {
        setActiveIssue(null);
      }
    } catch (err) {
      console.error('Failed to delete issue:', err);
    }
  }

  // Create New Issue Ticket
  async function handleCreateIssue(e) {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const loc = locations.find((l) => l.id === newLocationId);
    const slaHoursNum = parseInt(newSlaHours, 10) || 24;
    const slaDueAt = new Date(Date.now() + slaHoursNum * 3600000).toISOString();

    const issuePayload = {
      title: newTitle.trim(),
      description: newDescription.trim(),
      category: newCategory,
      severity: newSeverity,
      status: 'open',
      location_id: newLocationId || (locations[0]?.id || null),
      location_name: loc?.name || (locations[0]?.name || 'Downtown Flagship'),
      reported_by_name: 'Store Staff',
      assigned_to_name: newAssignee.trim() || 'Store Manager',
      sla_due_at: slaDueAt
    };

    try {
      const created = await saveOpsIssue(issuePayload);
      setIssues((prev) => [created, ...prev]);
      setIsReportModalOpen(false);
      // Reset form
      setNewTitle('');
      setNewDescription('');
      setNewSeverity('medium');
      setNewAssignee('Store Manager');
    } catch (err) {
      console.error('Failed to create issue:', err);
    }
  }

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Calm & Balanced) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: View / Status Selector Dropdown */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <Ticket size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={tab}
              onChange={(e) => setTab(e.target.value)}
              title="Filter by issue status"
            >
              <option value="all">All Issues ({issues.length})</option>
              <option value="open">Open Issues ({openCount})</option>
              <option value="in_progress">In Progress ({inProgressCount})</option>
              <option value="resolved">Resolved ({resolvedCount})</option>
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>
        </div>

        {/* Right: Search + Outlet Filter + "+ Report Issue" CTA */}
        <div className="ops-header-right">
          <div className="ops-search-wrapper">
            <Search size={14} strokeWidth={1.8} className="ops-search-icon" />
            <input
              type="text"
              placeholder="Search issues..."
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
            onClick={() => setIsReportModalOpen(true)}
          >
            <Plus size={14} strokeWidth={2.4} />
            <span>Report Issue</span>
          </button>
        </div>
      </header>

      {/* ----------------- CONTENT CANVAS ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {filteredIssues.length === 0 ? (
            <div className="ops-clean-empty">
              {loading
                ? 'Loading operational issues...'
                : searchQuery || selectedLocationId !== 'all' || tab !== 'all'
                ? 'No issues match your current filters.'
                : 'No issues logged yet. Click "Report Issue" to log a ticket.'}
            </div>
          ) : (
            <div className="ops-clean-list">
              {filteredIssues.map((issue) => {
                const { store, assignee, slaText } = formatIssueMeta(issue);
                const visual = getCategoryVisual(issue.category);
                const IconComponent = visual.icon;
                const isResolved = issue.status === 'resolved';
                const isInProgress = issue.status === 'in_progress';

                return (
                  <div
                    key={issue.id}
                    className={`ops-routine-card ${isResolved ? 'completed' : ''}`}
                    onClick={() => handleOpenDetail(issue)}
                    style={{ cursor: 'pointer' }}
                  >
                    {/* Left: Icon & Details */}
                    <div className="ops-routine-card-left">
                      <div className={`ops-routine-icon-box ${visual.boxClass}`}>
                        <IconComponent size={22} strokeWidth={1.8} />
                      </div>

                      <div className="ops-routine-details">
                        <h3 className="ops-routine-title">{issue.title}</h3>
                        <div className="ops-routine-meta-row">
                          <span>{store}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>Assigned to {assignee}</span>
                          <span className="ops-meta-dot">·</span>
                          <span style={{ color: slaText.includes('Overdue') ? '#e11d48' : undefined }}>
                            {slaText}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Severity Pill, Status Pill, Action Button, Delete */}
                    <div
                      className="ops-routine-card-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Priority Badge */}
                      <span className={`ops-priority-pill ${issue.severity || 'medium'}`}>
                        {issue.severity || 'medium'}
                      </span>

                      {/* Status Pill */}
                      {isResolved ? (
                        <span className="ops-issue-status-pill resolved">
                          <CheckCircle2 size={13} strokeWidth={2} />
                          <span>Resolved</span>
                        </span>
                      ) : isInProgress ? (
                        <span className="ops-issue-status-pill in_progress">
                          <Clock size={12} strokeWidth={2} />
                          <span>In Progress</span>
                        </span>
                      ) : (
                        <span className="ops-issue-status-pill open">
                          <span className="ops-status-dot-pulse" />
                          <span>Open</span>
                        </span>
                      )}

                      {/* Quick Action Buttons */}
                      {isResolved ? (
                        <button
                          type="button"
                          className="ops-run-btn secondary"
                          onClick={() => handleOpenDetail(issue)}
                        >
                          <FileText size={13} strokeWidth={2} />
                          <span>View Details</span>
                        </button>
                      ) : isInProgress ? (
                        <button
                          type="button"
                          className="ops-run-btn primary"
                          onClick={() => handleOpenDetail(issue)}
                        >
                          <CheckCircle2 size={13} strokeWidth={2} />
                          <span>Resolve</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ops-run-btn secondary"
                          onClick={() => handleUpdateStatus(issue.id, 'in_progress')}
                          title="Start working on this issue"
                        >
                          <ArrowRight size={13} strokeWidth={2} />
                          <span>Start Progress</span>
                        </button>
                      )}

                      {/* Delete */}
                      <button
                        type="button"
                        className="ops-delete-btn"
                        title="Delete issue ticket"
                        onClick={(e) => handleDeleteIssue(issue.id, e)}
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

      {/* ----------------- REPORT NEW ISSUE MODAL ----------------- */}
      {isReportModalOpen && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsReportModalOpen(false)}
        >
          <div
            className="ops-clean-modal compact"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">Report New Issue</h2>
                <p className="ops-clean-modal-sub">
                  Create a maintenance or compliance ticket for store operations
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setIsReportModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleCreateIssue}
              className="ops-clean-modal-form"
              style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}
            >
              <div className="ops-clean-modal-body">
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Issue Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Display chiller #2 temperature fluctuation"
                    className="ops-clean-input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    autoFocus
                  />
                </div>

                <div className="ops-clean-field">
                  <label className="ops-clean-label">Target Store / Outlet</label>
                  <div className="ops-clean-select-wrap">
                    <select
                      className="ops-clean-input"
                      value={newLocationId}
                      onChange={(e) => setNewLocationId(e.target.value)}
                    >
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name} ({loc.code})
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} className="ops-select-chevron" />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Category</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                      >
                        <option value="hygiene">Hygiene & Food Safety</option>
                        <option value="equipment">Equipment & Chiller</option>
                        <option value="facilities">Facilities & Plumbing</option>
                        <option value="safety">Safety & Security</option>
                        <option value="general">Store Operations</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Priority / Severity</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newSeverity}
                        onChange={(e) => setNewSeverity(e.target.value)}
                      >
                        <option value="urgent">Urgent (Immediate attention)</option>
                        <option value="high">High (4h response)</option>
                        <option value="medium">Medium (Standard)</option>
                        <option value="low">Low (Routine)</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Assigned To</label>
                    <input
                      type="text"
                      placeholder="e.g. Store Manager, CoolCare Technician"
                      className="ops-clean-input"
                      value={newAssignee}
                      onChange={(e) => setNewAssignee(e.target.value)}
                    />
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">SLA Resolution Target</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newSlaHours}
                        onChange={(e) => setNewSlaHours(e.target.value)}
                      >
                        <option value="4">4 Hours (Urgent SLA)</option>
                        <option value="8">8 Hours (Same Shift)</option>
                        <option value="24">24 Hours (Next Day)</option>
                        <option value="48">48 Hours (Standard)</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                <div className="ops-clean-field">
                  <label className="ops-clean-label">Issue Details & Observations</label>
                  <textarea
                    placeholder="Provide details about the issue, affected equipment, or observed risk..."
                    className="ops-clean-input"
                    rows={3}
                    style={{ height: 75, padding: '10px 14px', resize: 'vertical' }}
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                  />
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsReportModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn">
                  Create Issue Ticket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ----------------- ISSUE DETAIL & RESOLUTION MODAL ----------------- */}
      {activeIssue && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setActiveIssue(null)}
        >
          <div
            className="ops-clean-modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 560 }}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">{activeIssue.title}</h2>
                <p className="ops-clean-modal-sub">
                  <span>{activeIssue.location_name || 'Downtown Store'}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span style={{ textTransform: 'capitalize' }}>
                    {activeIssue.category || 'Operations'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActiveIssue(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body">
              {/* Info Detail Grid */}
              <div className="ops-issue-detail-card">
                <div className="ops-issue-detail-row">
                  <div className="ops-issue-detail-col">
                    <label>Status</label>
                    <div>
                      {activeIssue.status === 'resolved' ? (
                        <span className="ops-issue-status-pill resolved">
                          <CheckCircle2 size={12} /> Resolved
                        </span>
                      ) : activeIssue.status === 'in_progress' ? (
                        <span className="ops-issue-status-pill in_progress">
                          <Clock size={12} /> In Progress
                        </span>
                      ) : (
                        <span className="ops-issue-status-pill open">
                          <span className="ops-status-dot-pulse" /> Open
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Priority</label>
                    <div>
                      <span className={`ops-priority-pill ${activeIssue.severity || 'medium'}`}>
                        {activeIssue.severity || 'medium'}
                      </span>
                    </div>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Assigned To</label>
                    <span>{activeIssue.assigned_to_name || 'Store Manager'}</span>
                  </div>
                </div>

                <div className="ops-issue-detail-row" style={{ borderTop: '1px solid #f1f5f9', paddingTop: 10 }}>
                  <div className="ops-issue-detail-col">
                    <label>Reported By</label>
                    <span>{activeIssue.reported_by_name || 'Frontline Staff'}</span>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Logged Date</label>
                    <span>
                      {activeIssue.created_at
                        ? new Date(activeIssue.created_at).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        : 'Today'}
                    </span>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>SLA Target</label>
                    <span>
                      {activeIssue.sla_due_at
                        ? new Date(activeIssue.sla_due_at).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        : 'Within 24 Hours'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Description */}
              {activeIssue.description && (
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Observed Issue / Checklist Finding</label>
                  <div className="ops-issue-notes-box">
                    {activeIssue.description}
                  </div>
                </div>
              )}

              {/* Resolution Info or Form */}
              {activeIssue.status === 'resolved' ? (
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Resolution Details</label>
                  <div
                    className="ops-issue-notes-box"
                    style={{ backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' }}
                  >
                    <p style={{ margin: 0, color: '#166534', fontWeight: 500 }}>
                      {activeIssue.resolution_notes || 'Resolved per frontline operational guidelines.'}
                    </p>
                    <p style={{ margin: '6px 0 0', fontSize: 12, color: '#15803d' }}>
                      Resolved by {activeIssue.resolved_by_name || 'Store Manager'} on{' '}
                      {activeIssue.resolved_at
                        ? new Date(activeIssue.resolved_at).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        : 'Recently'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Resolution Notes / Action Taken</label>
                  <textarea
                    placeholder="Enter resolution notes, technician details, or corrective actions taken to resolve..."
                    className="ops-clean-input"
                    rows={3}
                    style={{ height: 75, padding: '10px 14px', resize: 'vertical' }}
                    value={resolutionNotes}
                    onChange={(e) => setResolutionNotes(e.target.value)}
                  />
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActiveIssue(null)}
              >
                Close
              </button>

              {activeIssue.status === 'open' && (
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  style={{ color: '#4f46e5', borderColor: '#c7d2fe' }}
                  onClick={() => handleUpdateStatus(activeIssue.id, 'in_progress')}
                  disabled={isSubmitting}
                >
                  <Clock size={13} style={{ marginRight: 5 }} />
                  Start Progress
                </button>
              )}

              {activeIssue.status !== 'resolved' ? (
                <button
                  type="button"
                  className="ops-primary-btn"
                  onClick={handleResolveIssue}
                  disabled={isSubmitting}
                >
                  <CheckCircle2 size={14} strokeWidth={2.2} />
                  <span>Mark as Resolved</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => handleUpdateStatus(activeIssue.id, 'open')}
                  disabled={isSubmitting}
                >
                  <RotateCcw size={13} style={{ marginRight: 5 }} />
                  Reopen Issue
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
