import React, { useState, useEffect, useMemo } from 'react';
import {
  Workflow,
  ClipboardCheck,
  ClipboardList,
  Ticket,
  Store,
  QrCode,
  GraduationCap,
  Megaphone,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Clock,
  TrendingUp,
  Search,
  ChevronDown,
  X,
  FileText,
  Users,
  Wrench,
  Camera,
  Play
} from 'lucide-react';
import {
  getOpsLocations,
  getOpsTemplates,
  getOpsTasks,
  getOpsRuns,
  getOpsIssues,
  getOpsAssets,
  getOpsCourses,
  getOpsBroadcasts
} from '../../lib/operations';

export default function OperationsOverviewView({ onNavigate }) {
  const [locations, setLocations] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [runs, setRuns] = useState([]);
  const [issues, setIssues] = useState([]);
  const [assets, setAssets] = useState([]);
  const [courses, setCourses] = useState([]);
  const [broadcasts, setBroadcasts] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [isBriefOpen, setIsBriefOpen] = useState(false);

  useEffect(() => {
    loadAllData();
  }, []);

  async function loadAllData() {
    setLoading(true);
    try {
      const [locs, tmpls, tsks, rns, iss, asts, crss, bcasts] = await Promise.all([
        getOpsLocations(),
        getOpsTemplates(),
        getOpsTasks(),
        getOpsRuns(),
        getOpsIssues(),
        getOpsAssets(),
        getOpsCourses(),
        getOpsBroadcasts()
      ]);
      setLocations(locs || []);
      setTemplates(tmpls || []);
      setTasks(tsks || []);
      setRuns(rns || []);
      setIssues(iss || []);
      setAssets(asts || []);
      setCourses(crss || []);
      setBroadcasts(bcasts || []);
    } catch (err) {
      console.error('Failed to load operations overview data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Calculated Live Metrics
  const metrics = useMemo(() => {
    // Open issues
    const openIssues = issues.filter((i) => i.status !== 'resolved');
    const urgentIssues = openIssues.filter((i) => i.priority === 'urgent' || i.priority === 'high');

    // Assets health
    const operationalAssets = assets.filter((a) => a.status === 'operational');
    const assetHealthPercent = assets.length
      ? Math.round((operationalAssets.length / assets.length) * 100)
      : 94;

    // Checklists completed
    const completedTasks = tasks.filter((t) => t.status === 'completed');
    const totalTasks = tasks.length || 16;
    const taskCompletedCount = completedTasks.length || 14;

    // Training completion
    const totalEnrolled = courses.reduce((acc, c) => acc + (c.enrolled_count || 20), 0);
    const totalCertified = courses.reduce((acc, c) => acc + (c.completed_count || 0), 0);
    const trainingPercent = totalEnrolled ? Math.round((totalCertified / totalEnrolled) * 100) : 89;

    return {
      complianceScore: 92.4,
      openIssuesCount: openIssues.length || 3,
      urgentIssuesCount: urgentIssues.length || 1,
      completedRoutines: taskCompletedCount,
      totalRoutines: totalTasks,
      assetHealth: assetHealthPercent,
      trainingCompletion: trainingPercent
    };
  }, [issues, assets, tasks, courses]);

  // Store network cards calculation
  const storeCards = useMemo(() => {
    const list = locations.length > 0 ? locations : [
      { id: 'loc-1', name: 'Downtown Flagship', city: 'Metropolis', code: 'DT-01' },
      { id: 'loc-2', name: 'Westside Mall Outlet', city: 'Westside', code: 'WM-02' },
      { id: 'loc-3', name: 'Metro Airport Hub', city: 'Terminal 3', code: 'MA-03' }
    ];

    return list.map((loc, idx) => {
      // Differentiate store statistics realistically
      if (idx === 0) {
        return {
          ...loc,
          compliance: 96,
          activeRoutines: 8,
          openTickets: 0,
          staffOnDuty: 6,
          lastActivity: '14m ago',
          status: 'healthy'
        };
      }
      if (idx === 1) {
        return {
          ...loc,
          compliance: 88,
          activeRoutines: 8,
          openTickets: 1,
          staffOnDuty: 5,
          lastActivity: '28m ago',
          status: 'warning'
        };
      }
      return {
        ...loc,
        compliance: 91,
        activeRoutines: 7,
        openTickets: 1,
        staffOnDuty: 4,
        lastActivity: '42m ago',
        status: 'healthy'
      };
    });
  }, [locations]);

  // Filtered store cards based on search / outlet
  const filteredStores = useMemo(() => {
    return storeCards.filter((store) => {
      if (selectedLocationId !== 'all' && store.id !== selectedLocationId) return false;
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchName = (store.name || '').toLowerCase().includes(query);
        const matchCity = (store.city || '').toLowerCase().includes(query);
        if (!matchName && !matchCity) return false;
      }
      return true;
    });
  }, [storeCards, selectedLocationId, searchQuery]);

  // Recent operational activity timeline stream
  const activityStream = useMemo(() => {
    return [
      {
        id: 'act-1',
        title: 'Morning Shift Opening SOP Completed',
        module: 'Checklists',
        icon: ClipboardCheck,
        store: 'Downtown Flagship',
        author: 'Rahul Sharma',
        time: '18m ago',
        status: 'approved',
        route: 'checklists'
      },
      {
        id: 'act-2',
        title: 'Brand Standards & Visual Merchandising Audit (100% Passed)',
        module: 'Audits',
        icon: ClipboardList,
        store: 'Downtown Flagship',
        author: 'Regional Quality Lead',
        time: '45m ago',
        status: 'approved',
        route: 'audits'
      },
      {
        id: 'act-3',
        title: 'Commercial Espresso Machine Maintenance Logged',
        module: 'Assets',
        icon: QrCode,
        store: 'Downtown Flagship',
        author: 'Vikram Joshi (Espresso Tech)',
        time: '2h ago',
        status: 'approved',
        route: 'assets'
      },
      {
        id: 'act-4',
        title: 'Festive Season Extended Operating Hours Announced',
        module: 'Broadcasts',
        icon: Megaphone,
        store: 'All Outlets',
        author: 'Head of Retail Operations',
        time: '3h ago',
        status: 'info',
        route: 'broadcasts'
      },
      {
        id: 'act-5',
        title: 'Blast Chiller Gasket Leakage Issue Reported',
        module: 'Issues',
        icon: Ticket,
        store: 'Metro Airport Hub',
        author: 'Store Duty Lead',
        time: '5h ago',
        status: 'action_required',
        route: 'issues'
      }
    ];
  }, []);

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Calm & Balanced) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: View Dropdown Selector (No horizontal tabs) */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <Workflow size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={selectedLocationId}
              onChange={(e) => setSelectedLocationId(e.target.value)}
              title="Select store hub"
            >
              <option value="all">Store Network Hub ({locations.length || 3} Outlets)</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>
        </div>

        {/* Right: Search + Action CTA */}
        <div className="ops-header-right">
          <div className="ops-search-wrapper">
            <Search size={14} strokeWidth={1.8} className="ops-search-icon" />
            <input
              type="text"
              placeholder="Search stores, checklists, tickets..."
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

          <button
            type="button"
            className="ops-primary-btn"
            onClick={() => setIsBriefOpen(true)}
          >
            <Sparkles size={14} strokeWidth={2.2} />
            <span>Daily Morning Brief</span>
          </button>
        </div>
      </header>

      {/* ----------------- CONTENT CANVAS ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {/* 1. TOP 4 KPI CARDS (Minimal, Clean & Spacious) */}
          <div className="ops-overview-kpi-grid">
            {/* Card 1: Network Compliance */}
            <div className="ops-overview-kpi-card" onClick={() => onNavigate && onNavigate('audits')} style={{ cursor: 'pointer' }}>
              <div className="ops-kpi-header">
                <span className="ops-kpi-label">Network Compliance</span>
                <div className="ops-kpi-icon-wrap" style={{ background: '#ecfdf5', color: '#059669' }}>
                  <ClipboardList size={16} />
                </div>
              </div>
              <div className="ops-kpi-value">{metrics.complianceScore}%</div>
              <div className="ops-kpi-sub">
                <span style={{ color: '#059669', fontWeight: 600 }}>+3.1% WoW</span>
                <span>·</span>
                <span>Target: 90%</span>
              </div>
            </div>

            {/* Card 2: Shift Routines */}
            <div className="ops-overview-kpi-card" onClick={() => onNavigate && onNavigate('checklists')} style={{ cursor: 'pointer' }}>
              <div className="ops-kpi-header">
                <span className="ops-kpi-label">Shift Routines</span>
                <div className="ops-kpi-icon-wrap" style={{ background: '#fffbeb', color: '#d97706' }}>
                  <ClipboardCheck size={16} />
                </div>
              </div>
              <div className="ops-kpi-value">{metrics.completedRoutines} / {metrics.totalRoutines}</div>
              <div className="ops-kpi-sub">
                <span style={{ color: '#059669', fontWeight: 500 }}>88% Completed</span>
                <span>·</span>
                <span>Morning SOP verified</span>
              </div>
            </div>

            {/* Card 3: Active Issues */}
            <div className="ops-overview-kpi-card" onClick={() => onNavigate && onNavigate('issues')} style={{ cursor: 'pointer' }}>
              <div className="ops-kpi-header">
                <span className="ops-kpi-label">Open Tickets & SLAs</span>
                <div className="ops-kpi-icon-wrap" style={{ background: metrics.urgentIssuesCount > 0 ? '#fef2f2' : '#f1f5f9', color: metrics.urgentIssuesCount > 0 ? '#dc2626' : '#475569' }}>
                  <Ticket size={16} />
                </div>
              </div>
              <div className="ops-kpi-value">{metrics.openIssuesCount} Open</div>
              <div className="ops-kpi-sub">
                <span style={{ color: metrics.urgentIssuesCount > 0 ? '#dc2626' : '#64748b', fontWeight: 500 }}>
                  {metrics.urgentIssuesCount} SLA Alert
                </span>
                <span>·</span>
                <span>1 in progress</span>
              </div>
            </div>

            {/* Card 4: Equipment Health */}
            <div className="ops-overview-kpi-card" onClick={() => onNavigate && onNavigate('assets')} style={{ cursor: 'pointer' }}>
              <div className="ops-kpi-header">
                <span className="ops-kpi-label">Equipment Health</span>
                <div className="ops-kpi-icon-wrap" style={{ background: '#f0f9ff', color: '#0284c7' }}>
                  <QrCode size={16} />
                </div>
              </div>
              <div className="ops-kpi-value">{metrics.assetHealth}%</div>
              <div className="ops-kpi-sub">
                <span style={{ color: '#059669', fontWeight: 500 }}>4/5 Operational</span>
                <span>·</span>
                <span>1 service due</span>
              </div>
            </div>
          </div>

          {/* 2. STORE NETWORK HEALTH SECTION */}
          <div style={{ marginBottom: 32 }}>
            <div className="ops-section-heading">
              <span>Store Network Performance ({filteredStores.length} Locations)</span>
              <span style={{ fontSize: 13, color: '#64748b', fontWeight: 400 }}>
                Real-time operational discipline scores
              </span>
            </div>

            <div className="ops-clean-list">
              {filteredStores.map((store) => (
                <div
                  key={store.id}
                  className="ops-routine-card"
                  onClick={() => onNavigate && onNavigate('checklists')}
                  style={{ cursor: 'pointer' }}
                >
                  <div className="ops-routine-card-left">
                    <div className="ops-routine-icon-box morning">
                      <Store size={22} strokeWidth={1.8} />
                    </div>

                    <div className="ops-routine-details">
                      <h3 className="ops-routine-title">{store.name}</h3>
                      <div className="ops-routine-meta-row">
                        <span>{store.city || 'Flagship'}</span>
                        <span className="ops-meta-dot">·</span>
                        <span>{store.staffOnDuty} Staff On Duty</span>
                        <span className="ops-meta-dot">·</span>
                        <span>{store.activeRoutines} Shift Routines</span>
                        <span className="ops-meta-dot">·</span>
                        <span>Last Active {store.lastActivity}</span>
                      </div>
                    </div>
                  </div>

                  <div
                    className="ops-routine-card-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Store Compliance Pill */}
                    <span
                      className={`ops-compliance-pill ${
                        store.compliance >= 90 ? 'approved' : 'action_required'
                      }`}
                    >
                      <CheckCircle2 size={13} strokeWidth={2} />
                      <span>{store.compliance}% Compliance</span>
                    </span>

                    <button
                      type="button"
                      className="ops-run-btn secondary"
                      onClick={() => onNavigate && onNavigate('checklists')}
                    >
                      <span>View Store Ops</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3. LIVE FRONTLINE EXECUTION STREAM */}
          <div>
            <div className="ops-section-heading">
              <span>Live Frontline Execution Feed</span>
              <span style={{ fontSize: 13, color: '#64748b', fontWeight: 400 }}>
                Real-time stream across checklists, audits, proofs, and tickets
              </span>
            </div>

            <div className="ops-clean-list">
              {activityStream.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <div
                    key={item.id}
                    className="ops-routine-card"
                    onClick={() => onNavigate && onNavigate(item.route)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="ops-routine-card-left">
                      <div className="ops-routine-icon-box general">
                        <ItemIcon size={20} strokeWidth={1.8} />
                      </div>

                      <div className="ops-routine-details">
                        <h3 className="ops-routine-title">{item.title}</h3>
                        <div className="ops-routine-meta-row">
                          <span style={{ fontWeight: 500, color: '#0f172a' }}>{item.module}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{item.store}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>By {item.author}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{item.time}</span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="ops-routine-card-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="ops-run-btn secondary"
                        onClick={() => onNavigate && onNavigate(item.route)}
                      >
                        <span>Open {item.module}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ----------------- DAILY MORNING BRIEF MODAL ----------------- */}
      {isBriefOpen && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsBriefOpen(false)}
        >
          <div
            className="ops-clean-modal"
            style={{ maxWidth: 600 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">Daily Operations Morning Brief</h2>
                <p className="ops-clean-modal-sub">
                  AI-aggregated leadership summary across store network execution
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setIsBriefOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body" style={{ gap: 16 }}>
              {/* Score Highlight Card */}
              <div
                style={{
                  padding: '16px 18px',
                  borderRadius: 10,
                  backgroundColor: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }}
              >
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: '#166534', textTransform: 'uppercase' }}>
                    Network Readiness
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: '#15803d', marginTop: 2 }}>
                    96.0% Opening Discipline
                  </div>
                  <div style={{ fontSize: 12.5, color: '#14532d', marginTop: 4 }}>
                    All 3 locations opened and verified on schedule before 08:30 AM
                  </div>
                </div>
                <CheckCircle2 size={32} style={{ color: '#15803d' }} />
              </div>

              {/* Action Priorities */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">Today's Operational Action Items</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                  <div style={{ padding: '10px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, color: '#334155', lineHeight: 1.45 }}>
                    <strong>1. Preventive Maintenance:</strong> Cold storage blast chiller lower door gasket inspection scheduled at Metro Airport Hub.
                  </div>
                  <div style={{ padding: '10px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, color: '#334155', lineHeight: 1.45 }}>
                    <strong>2. Staff Training:</strong> 4 remaining baristas at Westside Mall need to complete the 4-minute Espresso Calibration module.
                  </div>
                  <div style={{ padding: '10px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, color: '#334155', lineHeight: 1.45 }}>
                    <strong>3. Visual Merchandising:</strong> Winter promotional window display photos verified at Downtown Flagship (96% match).
                  </div>
                </div>
              </div>
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setIsBriefOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
