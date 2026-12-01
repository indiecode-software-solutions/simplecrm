import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  ClipboardList,
  CheckCircle2,
  AlertTriangle,
  Store,
  Search,
  Plus,
  X,
  ChevronDown,
  Trash2,
  FileText,
  Clock,
  User,
  Award,
  Sparkles
} from 'lucide-react';
import {
  getOpsTemplates,
  getOpsRuns,
  getOpsLocations,
  saveOpsTemplate,
  deleteOpsTemplate,
  submitOpsRun
} from '../../lib/operations';

// Helper to format clean, uncrowded card metadata
function formatAuditMeta(run) {
  const store = (run.location_name || 'All Outlets').replace(/\s+(Outlet|Store|Hub)$/i, '');
  const auditor = (run.submitted_by_name || 'Quality Lead').replace(/\s*\([^)]*\)/g, '').trim();
  const date = run.completed_at
    ? new Date(run.completed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : 'Recently';
  return { store, auditor, date };
}

export default function AuditsComplianceView() {
  const [tab, setTab] = useState('audits'); // 'audits' | 'templates'
  const [templates, setTemplates] = useState([]);
  const [runs, setRuns] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Active Runner (Auditor Evaluation modal)
  const [activeRunner, setActiveRunner] = useState(null);
  const [runnerAnswers, setRunnerAnswers] = useState({});
  const [runnerAuditor, setRunnerAuditor] = useState('');
  const [runnerLocationId, setRunnerLocationId] = useState('');
  const [runnerNotes, setRunnerNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // View Report Modal
  const [selectedReport, setSelectedReport] = useState(null);

  // New Template Modal
  const [isNewTemplateOpen, setIsNewTemplateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('hygiene');
  const [newFrequency, setNewFrequency] = useState('monthly');
  const [newPassThreshold, setNewPassThreshold] = useState(85);
  const [newItems, setNewItems] = useState([
    { title: '', section_name: 'General Compliance', auto_create_issue_on_failure: true }
  ]);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [allTemplates, allRuns, locs] = await Promise.all([
        getOpsTemplates(),
        getOpsRuns(),
        getOpsLocations()
      ]);
      setTemplates(allTemplates.filter((t) => t.type === 'audit'));
      // Filter runs that are audit runs (either type === 'audit' or template_id matches an audit template)
      const auditTemplateIds = new Set(allTemplates.filter((t) => t.type === 'audit').map((t) => t.id));
      const auditRuns = allRuns.filter(
        (r) => r.type === 'audit' || auditTemplateIds.has(r.template_id)
      );
      setRuns(auditRuns);
      setLocations(locs);
    } catch (err) {
      console.error('Failed to load audits data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Filtered Templates
  const filteredTemplates = useMemo(() => {
    return templates.filter((tmpl) => {
      const matchSearch =
        tmpl.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (tmpl.description || '').toLowerCase().includes(searchQuery.toLowerCase());
      return matchSearch;
    });
  }, [templates, searchQuery]);

  // Filtered Runs
  const filteredRuns = useMemo(() => {
    return runs.filter((run) => {
      const matchLoc =
        selectedLocationId === 'all' || run.location_id === selectedLocationId;
      const matchSearch =
        run.template_title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (run.submitted_by_name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (run.location_name || '').toLowerCase().includes(searchQuery.toLowerCase());
      return matchLoc && matchSearch;
    });
  }, [runs, selectedLocationId, searchQuery]);

  // Start Audit Runner
  function handleStartAudit(tmpl) {
    const defaultLoc =
      selectedLocationId !== 'all'
        ? selectedLocationId
        : locations[0]?.id || '';
    setActiveRunner(tmpl);
    setRunnerLocationId(defaultLoc);
    setRunnerAuditor('Regional Quality Lead');
    setRunnerNotes('');

    // Pre-populate answers as passed by default
    const initial = {};
    (tmpl.items || []).forEach((item) => {
      initial[item.id] = {
        id: item.id,
        title: item.title,
        section_name: item.section_name || 'General',
        input_type: item.input_type || 'yes_no',
        is_passed: true,
        notes: '',
        auto_create_issue_on_failure: item.auto_create_issue_on_failure !== false,
        issue_severity_on_failure: item.issue_severity_on_failure || 'medium'
      };
    });
    setRunnerAnswers(initial);
  }

  // Toggle Checkpoint in Runner
  function handleToggleCheckpoint(itemId, pass) {
    setRunnerAnswers((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        is_passed: pass
      }
    }));
  }

  // Set failure notes
  function handleNotesChange(itemId, notes) {
    setRunnerAnswers((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        notes
      }
    }));
  }

  // Submit Audit Run
  async function handleSubmitAudit() {
    if (!activeRunner) return;
    setIsSubmitting(true);
    try {
      const targetLoc = locations.find((l) => l.id === runnerLocationId) || locations[0];
      const itemResults = Object.values(runnerAnswers);
      const res = await submitOpsRun(
        {
          template_id: activeRunner.id,
          template_title: activeRunner.title,
          location_id: targetLoc?.id || null,
          location_name: targetLoc?.name || 'All Outlets',
          shift: 'ad_hoc',
          type: 'audit',
          pass_threshold_percent: activeRunner.pass_threshold_percent || 85,
          submitted_by_name: runnerAuditor.trim() || 'Auditor',
          summary_notes: runnerNotes.trim()
        },
        itemResults
      );

      // Refresh runs
      await loadData();
      setActiveRunner(null);
      if (res?.run) {
        setSelectedReport(res.run);
      }
    } catch (err) {
      console.error('Failed to submit audit:', err);
    } finally {
      setIsSubmitting(false);
    }
  }

  // Delete Template
  async function handleDeleteTemplate(id) {
    if (!confirm('Are you sure you want to delete this audit template?')) return;
    try {
      await deleteOpsTemplate(id);
      await loadData();
    } catch (err) {
      console.error('Failed to delete template:', err);
    }
  }

  // Save New Audit Template
  async function handleSaveNewTemplate(e) {
    e.preventDefault();
    if (!newTitle.trim()) return;

    try {
      const formattedItems = newItems
        .filter((it) => it.title.trim())
        .map((it, idx) => ({
          id: `aud-item-${Date.now()}-${idx}`,
          title: it.title.trim(),
          section_name: it.section_name?.trim() || 'General Compliance',
          input_type: 'yes_no',
          requires_photo: false,
          auto_create_issue_on_failure: it.auto_create_issue_on_failure !== false,
          issue_severity_on_failure: 'high',
          weight: 1
        }));

      await saveOpsTemplate({
        title: newTitle.trim(),
        description: `Standardized ${newFrequency} inspection for store compliance.`,
        type: 'audit',
        category: newCategory,
        frequency: newFrequency,
        estimated_minutes: 20,
        is_scored: true,
        pass_threshold_percent: Number(newPassThreshold) || 85,
        items: formattedItems
      });

      setNewTitle('');
      setNewItems([{ title: '', section_name: 'General Compliance', auto_create_issue_on_failure: true }]);
      setIsNewTemplateOpen(false);
      await loadData();
    } catch (err) {
      console.error('Failed to save audit template:', err);
    }
  }

  // Live score calculation inside active runner
  const runnerScoreCalc = useMemo(() => {
    const list = Object.values(runnerAnswers);
    if (!list.length) return { score: 100, passedCount: 0, totalCount: 0 };
    const passedCount = list.filter((it) => it.is_passed).length;
    const score = Math.round((passedCount / list.length) * 100);
    return { score, passedCount, totalCount: list.length };
  }, [runnerAnswers]);

  // Group runner checkpoints by section
  const runnerSections = useMemo(() => {
    if (!activeRunner?.items) return {};
    const groups = {};
    activeRunner.items.forEach((it) => {
      const sec = it.section_name || 'General';
      if (!groups[sec]) groups[sec] = [];
      groups[sec].push(it);
    });
    return groups;
  }, [activeRunner]);

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Calm & Balanced) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: Mode Switcher Dropdown */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <ClipboardList size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={tab}
              onChange={(e) => setTab(e.target.value)}
              title="Switch audit view"
            >
              <option value="audits">Audits ({filteredRuns.length})</option>
              <option value="templates">Templates ({filteredTemplates.length})</option>
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>
        </div>

        {/* Right: Tools & Actions (Search + Outlet Filter + Action CTA) */}
        <div className="ops-header-right">
          <div className="ops-search-wrapper">
            <Search size={14} strokeWidth={1.8} className="ops-search-icon" />
            <input
              type="text"
              placeholder={tab === 'audits' ? 'Search audits...' : 'Search templates...'}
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

          {tab === 'audits' ? (
            <button
              type="button"
              className="ops-primary-btn"
              onClick={() => {
                if (templates.length > 0) {
                  handleStartAudit(templates[0]);
                } else {
                  setIsNewTemplateOpen(true);
                }
              }}
            >
              <Plus size={14} strokeWidth={2.4} />
              <span>Conduct Audit</span>
            </button>
          ) : (
            <button
              type="button"
              className="ops-primary-btn"
              onClick={() => setIsNewTemplateOpen(true)}
            >
              <Plus size={14} strokeWidth={2.4} />
              <span>New Template</span>
            </button>
          )}
        </div>
      </header>

      {/* ----------------- SCROLLABLE CONTENT CANVAS (Ghostwhite) ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {/* TAB 1: AUDITS RUN HISTORY */}
          {tab === 'audits' && (
            <div className="ops-clean-list">
              {filteredRuns.length === 0 ? (
                <div className="ops-clean-empty">
                  {searchQuery
                    ? 'No audits match your search.'
                    : 'No audits recorded yet. Click “Conduct Audit” to evaluate a store.'}
                </div>
              ) : (
                filteredRuns.map((run) => {
                  const isPassed = run.score_percent >= 85;
                  const meta = formatAuditMeta(run);

                  return (
                    <div key={run.id} className="ops-routine-card">
                      <div className="ops-routine-card-left">
                        <div
                          className={`ops-routine-icon-box ${isPassed ? 'morning' : 'closing'}`}
                        >
                          <ShieldCheck size={22} strokeWidth={1.8} />
                        </div>

                        <div className="ops-routine-details">
                          <h3 className="ops-routine-title">{run.template_title}</h3>
                          <div className="ops-routine-meta-row">
                            <span>{meta.store}</span>
                            <span className="ops-meta-dot">·</span>
                            <span>{meta.auditor}</span>
                            <span className="ops-meta-dot">·</span>
                            <span>{meta.date}</span>
                          </div>
                        </div>
                      </div>

                      <div className="ops-routine-card-right">
                        {isPassed ? (
                          <div className="ops-status-clean completed">
                            <CheckCircle2 size={13} strokeWidth={2.4} />
                            <span>Passed ({run.score_percent}%)</span>
                          </div>
                        ) : (
                          <div className="ops-status-clean action-required">
                            <AlertTriangle size={13} strokeWidth={2} />
                            <span>Requires Action ({run.score_percent}%)</span>
                          </div>
                        )}

                        <button
                          type="button"
                          className="ops-run-btn secondary"
                          onClick={() => setSelectedReport(run)}
                        >
                          <FileText size={13} strokeWidth={2} />
                          <span>View Report</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 2: AUDIT TEMPLATES */}
          {tab === 'templates' && (
            <div className="ops-clean-list">
              {filteredTemplates.length === 0 ? (
                <div className="ops-clean-empty">
                  {searchQuery
                    ? 'No templates match your search.'
                    : 'No audit templates available. Click “New Template” to create one.'}
                </div>
              ) : (
                filteredTemplates.map((tmpl) => {
                  return (
                    <div key={tmpl.id} className="ops-routine-card">
                      <div className="ops-routine-card-left">
                        <div className="ops-routine-icon-box hygiene">
                          <ClipboardList size={22} strokeWidth={1.8} />
                        </div>

                        <div className="ops-routine-details">
                          <h3 className="ops-routine-title">{tmpl.title}</h3>
                          <div className="ops-routine-meta-row">
                            <span>{tmpl.items?.length || 0} checkpoints</span>
                            <span className="ops-meta-dot">·</span>
                            <span style={{ textTransform: 'capitalize' }}>
                              {tmpl.frequency || 'Monthly'}
                            </span>
                            <span className="ops-meta-dot">·</span>
                            <span>Pass threshold: {tmpl.pass_threshold_percent || 85}%</span>
                          </div>
                        </div>
                      </div>

                      <div className="ops-routine-card-right">
                        <button
                          type="button"
                          className="ops-run-btn primary"
                          onClick={() => handleStartAudit(tmpl)}
                        >
                          <Award size={13} strokeWidth={2} />
                          <span>Start Audit</span>
                        </button>

                        <button
                          type="button"
                          className="ops-delete-btn"
                          title="Delete template"
                          onClick={() => handleDeleteTemplate(tmpl.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* ----------------- AUDITOR EVALUATION MODAL (RUNNER) ----------------- */}
      {activeRunner && (
        <div className="ops-clean-modal-backdrop" onClick={() => setActiveRunner(null)}>
          <div
            className="ops-clean-modal"
            style={{ maxWidth: 740 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">{activeRunner.title}</h2>
                <p className="ops-clean-modal-sub">
                  Store Compliance Audit · {activeRunner.items?.length || 0} checkpoints to evaluate
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActiveRunner(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body" style={{ gap: 16 }}>
              {/* Top Sub-Bar (Outlet Selector, Auditor, Live Score Badge) */}
              <div className="ops-audit-runner-subbar">
                <div className="ops-audit-subbar-left">
                  <Store size={14} className="ops-subbar-icon" />
                  <span className="ops-subbar-label">Outlet:</span>
                  <div className="ops-runner-select-wrap">
                    <select
                      value={runnerLocationId}
                      onChange={(e) => setRunnerLocationId(e.target.value)}
                      className="ops-runner-select"
                    >
                      {locations.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={13} className="ops-select-chevron" />
                  </div>
                  <span className="ops-meta-dot">·</span>
                  <span className="ops-subbar-label">Auditor:</span>
                  <span className="ops-subbar-value">{runnerAuditor || 'Regional Quality Lead'}</span>
                </div>

                <div className="ops-audit-subbar-right">
                  <span
                    className={`ops-runner-score-badge ${
                      runnerScoreCalc.score >= (activeRunner.pass_threshold_percent || 85)
                        ? 'passed'
                        : 'warning'
                    }`}
                  >
                    {runnerScoreCalc.score}% ({runnerScoreCalc.passedCount}/{runnerScoreCalc.totalCount} passed)
                  </span>
                </div>
              </div>

              {/* Checkpoints Evaluation Table */}
              <div className="ops-audit-table-wrap">
                <table className="ops-audit-table">
                  <thead>
                    <tr>
                      <th style={{ width: 36, textAlign: 'center' }}>#</th>
                      <th style={{ width: 175 }}>CATEGORY</th>
                      <th>CHECKPOINT / REQUIREMENT</th>
                      <th style={{ width: 125, textAlign: 'center' }}>EVALUATION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(activeRunner.items || []).map((item, idx) => {
                      const ans = runnerAnswers[item.id] || {};
                      const isPassed = ans.is_passed !== false;

                      return (
                        <tr key={item.id || idx}>
                          <td style={{ textAlign: 'center', color: '#64748b', fontWeight: 500 }}>
                            {idx + 1}
                          </td>
                          <td>
                            <span className="ops-audit-category-tag">
                              {item.section_name || 'General'}
                            </span>
                          </td>
                          <td>
                            <div className="ops-audit-req-text">{item.title}</div>
                            {!isPassed && (
                              <div style={{ marginTop: 6 }}>
                                <input
                                  type="text"
                                  placeholder="Describe non-compliance or corrective action required..."
                                  className="ops-clean-input"
                                  style={{ height: 32, fontSize: 12, borderColor: '#fca5a5' }}
                                  value={ans.notes || ''}
                                  onChange={(e) => handleNotesChange(item.id, e.target.value)}
                                />
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <div className="ops-clean-toggle-group">
                              <button
                                type="button"
                                className={`ops-clean-toggle-btn pass ${isPassed ? 'active' : ''}`}
                                onClick={() => handleToggleCheckpoint(item.id, true)}
                              >
                                Pass
                              </button>
                              <button
                                type="button"
                                className={`ops-clean-toggle-btn fail ${!isPassed ? 'active' : ''}`}
                                onClick={() => handleToggleCheckpoint(item.id, false)}
                              >
                                Fail
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Bottom Optional Summary Remarks Input */}
              <div style={{ marginTop: 2 }}>
                <input
                  type="text"
                  placeholder="Optional auditor summary remarks or signoff notes..."
                  className="ops-clean-input"
                  style={{ height: 40 }}
                  value={runnerNotes}
                  onChange={(e) => setRunnerNotes(e.target.value)}
                />
              </div>
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActiveRunner(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ops-primary-btn"
                style={{ height: 38, padding: '0 20px' }}
                disabled={isSubmitting}
                onClick={handleSubmitAudit}
              >
                {isSubmitting ? 'Submitting...' : 'Complete & Sign Off Audit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- AUDIT REPORT MODAL ----------------- */}
      {selectedReport && (
        <div className="ops-clean-modal-backdrop" onClick={() => setSelectedReport(null)}>
          <div
            className="ops-clean-modal compact"
            style={{ maxWidth: 540 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">Audit Report Summary</h2>
                <p className="ops-clean-modal-sub">
                  <span>{selectedReport.location_name || 'Downtown Store'}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>
                    {selectedReport.completed_at
                      ? new Date(selectedReport.completed_at).toLocaleDateString()
                      : 'Recently'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setSelectedReport(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body" style={{ gap: 16 }}>
              {/* Score Hero Card */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '18px 20px',
                  borderRadius: 10,
                  backgroundColor: selectedReport.score_percent >= 85 ? '#f0fdf4' : '#fff1f2',
                  border: `1px solid ${selectedReport.score_percent >= 85 ? '#bbf7d0' : '#fecdd3'}`
                }}
              >
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                    Compliance Score
                  </div>
                  <div
                    style={{
                      fontSize: 32,
                      fontWeight: 700,
                      color: selectedReport.score_percent >= 85 ? '#15803d' : '#be123c',
                      lineHeight: 1.1
                    }}
                  >
                    {selectedReport.score_percent}%
                  </div>
                  <div style={{ fontSize: 13, color: '#475569', marginTop: 4 }}>
                    {selectedReport.passed_items} passed of {selectedReport.total_items} checkpoints
                  </div>
                </div>

                <div
                  style={{
                    padding: '6px 14px',
                    borderRadius: 20,
                    fontWeight: 600,
                    fontSize: 13,
                    backgroundColor: selectedReport.score_percent >= 85 ? '#15803d' : '#be123c',
                    color: '#ffffff'
                  }}
                >
                  {selectedReport.score_percent >= 85 ? 'PASSED' : 'REQUIRES ACTION'}
                </div>
              </div>

              {/* Meta Details */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: 8 }}>
                  <span style={{ color: '#64748b' }}>Audit Routine:</span>
                  <span style={{ fontWeight: 500, color: '#0f172a' }}>{selectedReport.template_title}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: 8 }}>
                  <span style={{ color: '#64748b' }}>Store Location:</span>
                  <span style={{ fontWeight: 500, color: '#0f172a' }}>{selectedReport.location_name || 'All Outlets'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: 8 }}>
                  <span style={{ color: '#64748b' }}>Audited By:</span>
                  <span style={{ fontWeight: 500, color: '#0f172a' }}>{selectedReport.submitted_by_name || 'Auditor'}</span>
                </div>
                {selectedReport.failed_items > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: 8 }}>
                    <span style={{ color: '#e11d48', fontWeight: 500 }}>Failed Checkpoints:</span>
                    <span style={{ fontWeight: 600, color: '#e11d48' }}>{selectedReport.failed_items} ticket(s) issued</span>
                  </div>
                )}
                {selectedReport.summary_notes && (
                  <div style={{ marginTop: 4 }}>
                    <span style={{ color: '#64748b', display: 'block', marginBottom: 4 }}>Auditor Notes:</span>
                    <div
                      style={{
                        padding: '10px 14px',
                        backgroundColor: '#f8fafc',
                        borderRadius: 8,
                        color: '#334155',
                        border: '1px solid #e2e8f0',
                        fontSize: 13
                      }}
                    >
                      {selectedReport.summary_notes}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setSelectedReport(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- NEW AUDIT TEMPLATE MODAL ----------------- */}
      {isNewTemplateOpen && (
        <div className="ops-clean-modal-backdrop" onClick={() => setIsNewTemplateOpen(false)}>
          <div className="ops-clean-modal compact" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSaveNewTemplate}>
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">New Audit Template</h2>
                  <p className="ops-clean-modal-sub">
                    Create a standardized store inspection routine.
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsNewTemplateOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Audit Title</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Monthly Fire Safety & OSHA Audit"
                    className="ops-clean-input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Category</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                      >
                        <option value="hygiene">Hygiene & Safety</option>
                        <option value="merchandising">Merchandising & Brand</option>
                        <option value="operations">Store Operations</option>
                        <option value="security">Loss Prevention & Security</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Inspection Frequency</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newFrequency}
                        onChange={(e) => setNewFrequency(e.target.value)}
                      >
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                        <option value="quarterly">Quarterly</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                <div className="ops-clean-field">
                  <label className="ops-clean-label">
                    Pass Threshold Score: {newPassThreshold}%
                  </label>
                  <input
                    type="range"
                    min="50"
                    max="100"
                    step="5"
                    value={newPassThreshold}
                    onChange={(e) => setNewPassThreshold(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#0f172a' }}
                  />
                </div>

                <div className="ops-clean-field">
                  <div className="ops-checkpoint-header">
                    <label className="ops-clean-label">
                      Checkpoints <span className="ops-checkpoint-count">({newItems.length})</span>
                    </label>
                    <button
                      type="button"
                      className="ops-checkpoint-add-btn"
                      onClick={() =>
                        setNewItems([
                          ...newItems,
                          { title: '', section_name: 'General Compliance', auto_create_issue_on_failure: true }
                        ])
                      }
                    >
                      <Plus size={13} strokeWidth={2.4} />
                      <span>Add Checkpoint</span>
                    </button>
                  </div>

                  <div className="ops-checkpoint-list">
                    {newItems.map((it, idx) => (
                      <div key={idx} className="ops-checkpoint-row">
                        <span className="ops-checkpoint-index">{idx + 1}</span>
                        <input
                          type="text"
                          required
                          placeholder="Audit checkpoint criterion..."
                          className="ops-clean-input ops-checkpoint-input"
                          value={it.title}
                          onChange={(e) => {
                            const val = e.target.value;
                            const copy = [...newItems];
                            copy[idx] = { ...copy[idx], title: val };
                            setNewItems(copy);
                          }}
                        />
                        <button
                          type="button"
                          className="ops-checkpoint-delete-btn"
                          title="Remove checkpoint"
                          disabled={newItems.length <= 1}
                          onClick={() => {
                            if (newItems.length > 1) {
                              setNewItems(newItems.filter((_, i) => i !== idx));
                            }
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsNewTemplateOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn" style={{ height: 38, padding: '0 18px' }}>
                  Create Template
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
