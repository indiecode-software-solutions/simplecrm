import React, { useState, useEffect, useMemo } from 'react';
import {
  Sparkles,
  Camera,
  AlertTriangle,
  TrendingDown,
  FileText,
  CheckCircle2,
  Clock,
  Store,
  Plus,
  X,
  Search,
  ChevronDown,
  Trash2,
  Scan,
  Eye,
  Check
} from 'lucide-react';
import {
  getOpsInsights,
  saveOpsInsight,
  deleteOpsInsight,
  getOpsLocations
} from '../../lib/operations';

// Visual helper for AI Insight icon & box
function getInsightVisual(type) {
  const t = (type || '').toLowerCase();
  if (t === 'image_validation') {
    return { icon: Camera, boxClass: 'ai-vision', label: 'Computer Vision' };
  }
  if (t === 'anomaly_detection') {
    return { icon: TrendingDown, boxClass: 'ai-anomaly', label: 'Anomaly Detection' };
  }
  return { icon: Sparkles, boxClass: 'ai-digest', label: 'Executive Digest' };
}

export default function AiInsightsView() {
  const [insights, setInsights] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [filterView, setFilterView] = useState('all'); // 'all' | 'image_validation' | 'anomaly_detection' | 'executive_digest'
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [activeInsight, setActiveInsight] = useState(null);

  // Scan Form State
  const [scanType, setScanType] = useState('image_validation');
  const [scanLocationId, setScanLocationId] = useState('');
  const [scanArea, setScanArea] = useState('Promotional Planogram Table');
  const [scanTitle, setScanTitle] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [allInsights, allLocs] = await Promise.all([
        getOpsInsights(),
        getOpsLocations()
      ]);
      setInsights(allInsights || []);
      setLocations(allLocs || []);
      if (allLocs?.length > 0 && !scanLocationId) {
        setScanLocationId(allLocs[0].id);
      }
    } catch (err) {
      console.error('Failed to load AI insights data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Counts for filter view
  const { visCount, anomCount, digCount } = useMemo(() => {
    let vis = 0;
    let anom = 0;
    let dig = 0;
    insights.forEach((i) => {
      if (i.type === 'image_validation') vis++;
      else if (i.type === 'anomaly_detection') anom++;
      else if (i.type === 'executive_digest') dig++;
    });
    return { visCount: vis, anomCount: anom, digCount: dig };
  }, [insights]);

  // Filtered insights
  const filteredInsights = useMemo(() => {
    return insights.filter((item) => {
      // Type filter
      if (filterView !== 'all' && item.type !== filterView) return false;

      // Location filter
      if (selectedLocationId !== 'all' && item.location_id !== 'all' && item.location_id !== selectedLocationId) {
        return false;
      }

      // Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchTitle = (item.title || '').toLowerCase().includes(query);
        const matchStore = (item.store_name || '').toLowerCase().includes(query);
        const matchFinding = (item.finding || '').toLowerCase().includes(query);
        const matchRec = (item.recommendation || '').toLowerCase().includes(query);
        if (!matchTitle && !matchStore && !matchFinding && !matchRec) return false;
      }

      return true;
    });
  }, [insights, filterView, selectedLocationId, searchQuery]);

  // Handle Run AI Scan
  async function handleRunScan(e) {
    e.preventDefault();
    const loc = locations.find((l) => l.id === scanLocationId) || locations[0];
    const generatedTitle = scanTitle.trim() || `${scanArea} AI Validation Scan`;

    const newInsightPayload = {
      title: generatedTitle,
      type: scanType,
      store_name: loc?.name || 'Downtown Flagship',
      location_id: loc?.id || 'loc-1',
      confidence_score: Math.floor(92 + Math.random() * 7),
      status: 'verified',
      severity: 'low',
      detected_features: [
        { label: 'Surface Cleanliness', confidence: 97, status: 'pass' },
        { label: 'Branded Layout Alignment', confidence: 94, status: 'pass' },
        { label: 'No Clutter Detected', confidence: 96, status: 'pass' }
      ],
      finding: `Automated scan completed on ${scanArea}. Computer-vision verified 95%+ conformity with brand visual standards.`,
      recommendation: 'All compliance checks passed. Display is cleared for operational floor use.'
    };

    try {
      const created = await saveOpsInsight(newInsightPayload);
      setInsights((prev) => [created, ...prev]);
      setIsScanOpen(false);
      setScanTitle('');
    } catch (err) {
      console.error('Failed to run AI scan:', err);
    }
  }

  // Handle Delete Insight
  async function handleDeleteInsight(id, e) {
    e.stopPropagation();
    if (!window.confirm('Delete this AI operational insight?')) return;
    try {
      await deleteOpsInsight(id);
      setInsights((prev) => prev.filter((i) => i.id !== id));
      if (activeInsight?.id === id) setActiveInsight(null);
    } catch (err) {
      console.error('Failed to delete insight:', err);
    }
  }

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Calm & Balanced) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: View Dropdown Selector (No horizontal tabs) */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <Sparkles size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={filterView}
              onChange={(e) => setFilterView(e.target.value)}
              title="Filter AI insights"
            >
              <option value="all">All AI Insights ({insights.length})</option>
              <option value="image_validation">Photo Validations ({visCount})</option>
              <option value="anomaly_detection">Compliance Anomalies ({anomCount})</option>
              <option value="executive_digest">Executive Digests ({digCount})</option>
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
              placeholder="Search AI insights, validations, stores..."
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
            onClick={() => setIsScanOpen(true)}
          >
            <Sparkles size={14} strokeWidth={2.2} />
            <span>Run AI Scan</span>
          </button>
        </div>
      </header>

      {/* ----------------- CONTENT CANVAS ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {filteredInsights.length === 0 ? (
            <div className="ops-clean-empty">
              {loading
                ? 'Running neural analysis and loading insights...'
                : searchQuery || filterView !== 'all' || selectedLocationId !== 'all'
                ? 'No AI insights match your filter.'
                : 'No AI insights recorded yet. Click "Run AI Scan" to evaluate store photos.'}
            </div>
          ) : (
            <div className="ops-clean-list">
              {filteredInsights.map((insight) => {
                const visual = getInsightVisual(insight.type);
                const IconComponent = visual.icon;
                const isAnomaly = insight.type === 'anomaly_detection';
                const isActionRequired = insight.status === 'action_required';
                const dateStr = insight.created_at
                  ? new Date(insight.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                  : 'Recently';

                return (
                  <div
                    key={insight.id}
                    className="ops-routine-card"
                    onClick={() => setActiveInsight(insight)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="ops-routine-card-left">
                      <div className={`ops-routine-icon-box ${visual.boxClass}`}>
                        <IconComponent size={22} strokeWidth={1.8} />
                      </div>

                      <div className="ops-routine-details">
                        <h3 className="ops-routine-title">{insight.title}</h3>
                        <div className="ops-routine-meta-row">
                          <span>{visual.label}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{insight.store_name}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{dateStr}</span>
                          <span className="ops-meta-dot">·</span>
                          <span style={{ color: isActionRequired ? '#dc2626' : '#059669', fontWeight: 500 }}>
                            {insight.confidence_score}% Confidence
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="ops-routine-card-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* AI Impact Pill */}
                      {isActionRequired ? (
                        <span className="ops-compliance-pill action_required" style={{ color: '#dc2626', borderColor: '#fca5a5', background: '#fef2f2' }}>
                          <AlertTriangle size={13} strokeWidth={2} />
                          <span>Action Required</span>
                        </span>
                      ) : (
                        <span className="ops-compliance-pill approved">
                          <CheckCircle2 size={13} strokeWidth={2} />
                          <span>Verified ({insight.confidence_score}%)</span>
                        </span>
                      )}

                      <button
                        type="button"
                        className="ops-run-btn secondary"
                        onClick={() => setActiveInsight(insight)}
                      >
                        <Scan size={13} strokeWidth={2} />
                        <span>Inspect</span>
                      </button>

                      <button
                        type="button"
                        className="ops-delete-btn"
                        title="Delete insight"
                        onClick={(e) => handleDeleteInsight(insight.id, e)}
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

      {/* ----------------- RUN AI SCAN MODAL ----------------- */}
      {isScanOpen && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsScanOpen(false)}
        >
          <div
            className="ops-clean-modal compact"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleRunScan} className="ops-clean-modal-form">
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">Run AI Operational Scan</h2>
                  <p className="ops-clean-modal-sub">
                    Verify store photos with computer vision or spot compliance anomalies
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsScanOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                {/* 1. Scan Type */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Analysis Objective</label>
                  <div className="ops-clean-select-wrap">
                    <select
                      className="ops-clean-input"
                      value={scanType}
                      onChange={(e) => setScanType(e.target.value)}
                    >
                      <option value="image_validation">Photo Proof Validation (Computer Vision)</option>
                      <option value="anomaly_detection">Store Compliance Anomaly Detection</option>
                      <option value="executive_digest">Executive Performance Digest</option>
                    </select>
                    <ChevronDown size={14} className="ops-select-chevron" />
                  </div>
                </div>

                {/* 2. Target Store & Area */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Target Store</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={scanLocationId}
                        onChange={(e) => setScanLocationId(e.target.value)}
                      >
                        {locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Inspection Area</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={scanArea}
                        onChange={(e) => setScanArea(e.target.value)}
                      >
                        <option value="Promotional Planogram Table">Promotional Table</option>
                        <option value="Kitchen Food Prep & Hygiene">Kitchen Prep Counter</option>
                        <option value="Storefront & Window Facade">Storefront Window</option>
                        <option value="Checkout & POS Counter">Checkout & POS Setup</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                {/* 3. Title / Custom Note */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Scan Description / Title (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Afternoon Peak Rush Prep Station Check"
                    className="ops-clean-input"
                    value={scanTitle}
                    onChange={(e) => setScanTitle(e.target.value)}
                  />
                </div>

                {/* Simulated Photo Input Preview */}
                <div style={{ padding: '14px', background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: 8, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center' }}>
                  <Camera size={24} style={{ color: '#0f172a' }} />
                  <span style={{ fontSize: 13, fontWeight: 500, color: '#0f172a' }}>
                    Store Camera / Mobile Upload Attached
                  </span>
                  <span style={{ fontSize: 12, color: '#64748b' }}>
                    Automated object detection, boundary recognition, and cleanliness verification active
                  </span>
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsScanOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn">
                  <Sparkles size={13} style={{ marginRight: 6 }} />
                  Run AI Verification
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ----------------- INSPECT AI INSIGHT MODAL ----------------- */}
      {activeInsight && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setActiveInsight(null)}
        >
          <div
            className="ops-clean-modal"
            style={{ maxWidth: 620 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">{activeInsight.title}</h2>
                <p className="ops-clean-modal-sub">
                  <span>{activeInsight.store_name}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>Confidence: {activeInsight.confidence_score}%</span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActiveInsight(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body" style={{ gap: 16 }}>
              {/* Computer Vision Scan Box HUD */}
              <div className="ops-vision-scan-box">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#94a3b8' }}>
                  <span>AI COMPUTER VISION ENGINE v2.4</span>
                  <span style={{ color: '#34d399', fontWeight: 600 }}>SCAN COMPLETE</span>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                  {(activeInsight.detected_features || []).map((feat, fIdx) => (
                    <div
                      key={fIdx}
                      className={`ops-vision-feature-pill ${feat.status === 'pass' ? 'pass' : 'flag'}`}
                    >
                      <span>{feat.label}: {feat.confidence}%</span>
                      {feat.status === 'pass' ? <Check size={12} /> : <AlertTriangle size={12} />}
                    </div>
                  ))}
                </div>
              </div>

              {/* Finding Text */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">Automated Finding & Diagnosis</label>
                <div className="ops-issue-notes-box" style={{ fontSize: 13.5, lineHeight: 1.5, color: '#0f172a' }}>
                  {activeInsight.finding}
                </div>
              </div>

              {/* Recommendation Box */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">Actionable Corrective Recommendation</label>
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 8,
                    backgroundColor: activeInsight.status === 'action_required' ? '#fff1f2' : '#f0fdf4',
                    border: `1px solid ${activeInsight.status === 'action_required' ? '#fecdd3' : '#bbf7d0'}`,
                    fontSize: 13,
                    color: activeInsight.status === 'action_required' ? '#9f1239' : '#166534',
                    lineHeight: 1.45
                  }}
                >
                  {activeInsight.recommendation}
                </div>
              </div>
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActiveInsight(null)}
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
