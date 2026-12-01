import React, { useState, useEffect, useMemo } from 'react';
import {
  Store,
  Layers,
  Sparkles,
  Camera,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
  ChevronDown,
  Plus,
  X,
  FileText,
  Trash2,
  Upload,
  User,
  ExternalLink,
  Award,
  Check,
  LayoutGrid
} from 'lucide-react';
import {
  getOpsCampaigns,
  saveOpsCampaign,
  deleteOpsCampaign,
  getOpsSubmissions,
  saveOpsSubmission,
  updateOpsSubmissionStatus,
  deleteOpsSubmission,
  getOpsLocations
} from '../../lib/operations';

// Category visual helper
function getCategoryVisual(category) {
  const cat = (category || '').toLowerCase();
  if (cat.includes('window') || cat.includes('facade')) {
    return { icon: Sparkles, boxClass: 'vm-window', label: 'Window Display' };
  }
  if (cat.includes('end-cap') || cat.includes('endcap') || cat.includes('cooler')) {
    return { icon: Layers, boxClass: 'vm-endcap', label: 'End-Cap' };
  }
  if (cat.includes('wall') || cat.includes('bay')) {
    return { icon: Store, boxClass: 'vm-wall', label: 'Wall Bay' };
  }
  return { icon: Store, boxClass: 'vm-table', label: 'Promotional Table' };
}

export default function VisualMerchandisingView() {
  const [tab, setTab] = useState('campaigns'); // 'campaigns' | 'submissions' | 'pending'
  const [campaigns, setCampaigns] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [activeCampaignDetail, setActiveCampaignDetail] = useState(null);
  const [isNewCampaignOpen, setIsNewCampaignOpen] = useState(false);
  const [isSubmitProofOpen, setIsSubmitProofOpen] = useState(false);
  const [activeReviewSubmission, setActiveReviewSubmission] = useState(null);

  // New Campaign form state
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Promotional Table');
  const [newDescription, setNewDescription] = useState('');
  const [newDeadlineDays, setNewDeadlineDays] = useState('7');
  const [newCheckpoints, setNewCheckpoints] = useState([
    'Hero promotional products face-forward',
    'Price talkers and marketing standees in place',
    'Lighting aimed directly at focal point'
  ]);

  // Submit Proof form state
  const [proofCampaignId, setProofCampaignId] = useState('');
  const [proofLocationId, setProofLocationId] = useState('');
  const [proofSubmitter, setProofSubmitter] = useState('Rahul Sharma');
  const [proofNotes, setProofNotes] = useState('');
  const [proofChecklist, setProofChecklist] = useState([]);

  // Review Feedback state
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewScore, setReviewScore] = useState(90);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [allCamps, allSubs, locs] = await Promise.all([
        getOpsCampaigns(),
        getOpsSubmissions(),
        getOpsLocations()
      ]);
      setCampaigns(allCamps || []);
      setSubmissions(allSubs || []);
      setLocations(locs || []);
      if (locs?.length > 0 && !proofLocationId) {
        setProofLocationId(locs[0].id);
      }
      if (allCamps?.length > 0 && !proofCampaignId) {
        setProofCampaignId(allCamps[0].id);
      }
    } catch (err) {
      console.error('Failed to load visual merchandising data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Pending submissions count
  const pendingCount = useMemo(() => {
    return submissions.filter((s) => s.status === 'pending_review').length;
  }, [submissions]);

  // Filtered Campaigns
  const filteredCampaigns = useMemo(() => {
    return campaigns.filter((camp) => {
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchTitle = (camp.title || '').toLowerCase().includes(query);
        const matchDesc = (camp.description || '').toLowerCase().includes(query);
        const matchCat = (camp.category || '').toLowerCase().includes(query);
        if (!matchTitle && !matchDesc && !matchCat) return false;
      }
      return true;
    });
  }, [campaigns, searchQuery]);

  // Filtered Submissions
  const filteredSubmissions = useMemo(() => {
    return submissions.filter((sub) => {
      // Tab filter
      if (tab === 'pending' && sub.status !== 'pending_review') return false;

      // Location filter
      if (selectedLocationId !== 'all' && sub.location_id !== selectedLocationId) return false;

      // Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchCamp = (sub.campaign_title || '').toLowerCase().includes(query);
        const matchLoc = (sub.location_name || '').toLowerCase().includes(query);
        const matchSubmitter = (sub.submitted_by_name || '').toLowerCase().includes(query);
        if (!matchCamp && !matchLoc && !matchSubmitter) return false;
      }

      return true;
    });
  }, [submissions, tab, selectedLocationId, searchQuery]);

  // Open Proof Submission modal
  function handleOpenSubmitProof(camp = null) {
    const selectedCamp = camp || campaigns[0];
    if (selectedCamp) {
      setProofCampaignId(selectedCamp.id);
      setProofChecklist(
        (selectedCamp.checkpoints || []).map((cp) => ({
          checkpoint: cp,
          passed: true
        }))
      );
    }
    setProofLocationId(selectedLocationId !== 'all' ? selectedLocationId : (locations[0]?.id || ''));
    setProofSubmitter('Store Team Lead');
    setProofNotes('');
    setIsSubmitProofOpen(true);
  }

  // Create Campaign
  async function handleCreateCampaign(e) {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const days = parseInt(newDeadlineDays, 10) || 7;
    const deadline = new Date(Date.now() + days * 86400000).toISOString();

    const payload = {
      title: newTitle.trim(),
      category: newCategory,
      description: newDescription.trim(),
      deadline,
      status: 'active',
      target_locations_count: locations.length || 3,
      checkpoints: newCheckpoints.filter((c) => c.trim().length > 0)
    };

    try {
      const created = await saveOpsCampaign(payload);
      setCampaigns((prev) => [created, ...prev]);
      setIsNewCampaignOpen(false);
      setNewTitle('');
      setNewDescription('');
    } catch (err) {
      console.error('Failed to create campaign:', err);
    }
  }

  // Submit Store Display Proof
  async function handleSubmitProof(e) {
    e.preventDefault();
    const camp = campaigns.find((c) => c.id === proofCampaignId);
    const loc = locations.find((l) => l.id === proofLocationId);

    const passedCount = proofChecklist.filter((c) => c.passed).length;
    const totalCount = proofChecklist.length || 1;
    const score = Math.round((passedCount / totalCount) * 100);

    const submissionPayload = {
      campaign_id: proofCampaignId,
      campaign_title: camp?.title || 'Visual Planogram',
      location_id: proofLocationId,
      location_name: loc?.name || 'Downtown Store',
      submitted_by_name: proofSubmitter.trim() || 'Store Staff',
      submitted_at: new Date().toISOString(),
      status: 'pending_review',
      compliance_score: score,
      checklist_results: proofChecklist,
      reviewer_feedback: null
    };

    try {
      const created = await saveOpsSubmission(submissionPayload);
      setSubmissions((prev) => [created, ...prev]);
      setIsSubmitProofOpen(false);
      setTab('submissions');
    } catch (err) {
      console.error('Failed to submit proof:', err);
    }
  }

  // Review & Approve / Request Changes
  async function handleReviewDecision(status) {
    if (!activeReviewSubmission) return;
    try {
      const updated = await updateOpsSubmissionStatus(activeReviewSubmission.id, status, {
        compliance_score: Number(reviewScore) || 90,
        reviewer_feedback: reviewNotes.trim() || (status === 'approved' ? 'Planogram approved.' : 'Please fix non-compliant items.'),
        reviewed_by_name: 'Regional VM Lead',
        reviewed_at: new Date().toISOString()
      });
      if (updated) {
        setSubmissions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      }
      setActiveReviewSubmission(null);
    } catch (err) {
      console.error('Failed to update submission review:', err);
    }
  }

  // Delete Campaign
  async function handleDeleteCampaign(id, e) {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this campaign planogram?')) return;
    try {
      await deleteOpsCampaign(id);
      setCampaigns((prev) => prev.filter((c) => c.id !== id));
      if (activeCampaignDetail?.id === id) setActiveCampaignDetail(null);
    } catch (err) {
      console.error('Failed to delete campaign:', err);
    }
  }

  // Delete Submission
  async function handleDeleteSubmission(id, e) {
    e.stopPropagation();
    if (!window.confirm('Delete this store submission?')) return;
    try {
      await deleteOpsSubmission(id);
      setSubmissions((prev) => prev.filter((s) => s.id !== id));
      if (activeReviewSubmission?.id === id) setActiveReviewSubmission(null);
    } catch (err) {
      console.error('Failed to delete submission:', err);
    }
  }

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Calm & Balanced) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: Mode / View Dropdown Selector (No Horizontal Tabs) */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <Store size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={tab}
              onChange={(e) => setTab(e.target.value)}
              title="Switch Visual Merchandising view"
            >
              <option value="campaigns">Campaign Guidelines ({campaigns.length})</option>
              <option value="submissions">Store Submissions ({submissions.length})</option>
              <option value="pending">Pending Review ({pendingCount})</option>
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
              placeholder={tab === 'campaigns' ? 'Search campaigns...' : 'Search store displays...'}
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

          {tab === 'campaigns' ? (
            <button
              type="button"
              className="ops-primary-btn"
              onClick={() => setIsNewCampaignOpen(true)}
            >
              <Plus size={14} strokeWidth={2.4} />
              <span>Launch Campaign</span>
            </button>
          ) : (
            <button
              type="button"
              className="ops-primary-btn"
              onClick={() => handleOpenSubmitProof()}
            >
              <Camera size={14} strokeWidth={2.2} />
              <span>Submit Proof</span>
            </button>
          )}
        </div>
      </header>

      {/* ----------------- CONTENT CANVAS ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {tab === 'campaigns' ? (
            /* CAMPAIGNS & PLANOGRAM GUIDELINES LIST */
            filteredCampaigns.length === 0 ? (
              <div className="ops-clean-empty">
                {loading
                  ? 'Loading visual merchandising campaigns...'
                  : searchQuery
                  ? 'No campaigns match your search.'
                  : 'No campaigns created yet. Click "Launch Campaign" to push new visual guidelines.'}
              </div>
            ) : (
              <div className="ops-clean-list">
                {filteredCampaigns.map((camp) => {
                  const visual = getCategoryVisual(camp.category);
                  const IconComponent = visual.icon;
                  const deadlineStr = camp.deadline
                    ? new Date(camp.deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                    : 'Upcoming';

                  // Calculate execution submissions
                  const campSubs = submissions.filter((s) => s.campaign_id === camp.id);
                  const approvedCount = campSubs.filter((s) => s.status === 'approved').length;
                  const targetCount = camp.target_locations_count || 3;
                  const percent = Math.min(100, Math.round((approvedCount / targetCount) * 100));

                  return (
                    <div
                      key={camp.id}
                      className="ops-routine-card"
                      onClick={() => setActiveCampaignDetail(camp)}
                      style={{ cursor: 'pointer' }}
                    >
                      <div className="ops-routine-card-left">
                        <div className={`ops-routine-icon-box ${visual.boxClass}`}>
                          <IconComponent size={22} strokeWidth={1.8} />
                        </div>

                        <div className="ops-routine-details">
                          <h3 className="ops-routine-title">{camp.title}</h3>
                          <div className="ops-routine-meta-row">
                            <span>{camp.category}</span>
                            <span className="ops-meta-dot">·</span>
                            <span>{camp.target_locations_count || 3} Outlets</span>
                            <span className="ops-meta-dot">·</span>
                            <span>{camp.checkpoints?.length || 0} checkpoints</span>
                          </div>
                        </div>
                      </div>

                      <div
                        className="ops-routine-card-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {/* Status / Compliance Pill */}
                        <span className="ops-compliance-pill approved">
                          <CheckCircle2 size={13} strokeWidth={2} />
                          <span>{approvedCount}/{targetCount} Verified</span>
                        </span>

                        <button
                          type="button"
                          className="ops-run-btn primary"
                          onClick={() => handleOpenSubmitProof(camp)}
                        >
                          <Camera size={13} strokeWidth={2} />
                          <span>Submit Proof</span>
                        </button>

                        <button
                          type="button"
                          className="ops-delete-btn"
                          title="Delete campaign"
                          onClick={(e) => handleDeleteCampaign(camp.id, e)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* STORE SUBMISSIONS LIST */
            filteredSubmissions.length === 0 ? (
              <div className="ops-clean-empty">
                {loading
                  ? 'Loading store submissions...'
                  : searchQuery || selectedLocationId !== 'all' || tab === 'pending'
                  ? 'No store submissions match your filter.'
                  : 'No store display proofs submitted yet. Click "Submit Proof" to log execution.'}
              </div>
            ) : (
              <div className="ops-clean-list">
                {filteredSubmissions.map((sub) => {
                  const dateStr = sub.submitted_at
                    ? new Date(sub.submitted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                    : 'Recently';
                  const isApproved = sub.status === 'approved';
                  const isActionReq = sub.status === 'action_required';

                  return (
                    <div
                      key={sub.id}
                      className={`ops-routine-card ${isApproved ? 'completed' : ''}`}
                      onClick={() => {
                        setActiveReviewSubmission(sub);
                        setReviewNotes(sub.reviewer_feedback || '');
                        setReviewScore(sub.compliance_score || 90);
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      <div className="ops-routine-card-left">
                        <div className={`ops-routine-icon-box ${isApproved ? 'hygiene' : isActionReq ? 'facilities' : 'general'}`}>
                          <Camera size={22} strokeWidth={1.8} />
                        </div>

                        <div className="ops-routine-details">
                          <h3 className="ops-routine-title">{sub.location_name} &mdash; {sub.campaign_title}</h3>
                          <div className="ops-routine-meta-row">
                            <span>Submitted by {sub.submitted_by_name}</span>
                            <span className="ops-meta-dot">·</span>
                            <span>{dateStr}</span>
                          </div>
                        </div>
                      </div>

                      <div
                        className="ops-routine-card-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isApproved ? (
                          <span className="ops-compliance-pill approved">
                            <CheckCircle2 size={13} strokeWidth={2} />
                            <span>Approved ({sub.compliance_score}%)</span>
                          </span>
                        ) : isActionReq ? (
                          <span className="ops-compliance-pill action_required">
                            <AlertTriangle size={13} strokeWidth={2} />
                            <span>Action Required</span>
                          </span>
                        ) : (
                          <span className="ops-compliance-pill pending">
                            <Clock size={13} strokeWidth={2} />
                            <span>Needs Review</span>
                          </span>
                        )}

                        <button
                          type="button"
                          className="ops-run-btn secondary"
                          onClick={() => {
                            setActiveReviewSubmission(sub);
                            setReviewNotes(sub.reviewer_feedback || '');
                            setReviewScore(sub.compliance_score || 90);
                          }}
                        >
                          <CheckCircle2 size={13} strokeWidth={2} />
                          <span>Review Display</span>
                        </button>

                        <button
                          type="button"
                          className="ops-delete-btn"
                          title="Delete submission"
                          onClick={(e) => handleDeleteSubmission(sub.id, e)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      </div>

      {/* ----------------- CAMPAIGN / PLANOGRAM DETAIL MODAL ----------------- */}
      {activeCampaignDetail && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setActiveCampaignDetail(null)}
        >
          <div
            className="ops-clean-modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 600 }}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">{activeCampaignDetail.title}</h2>
                <p className="ops-clean-modal-sub">
                  <span>{activeCampaignDetail.category}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>Due {activeCampaignDetail.deadline ? new Date(activeCampaignDetail.deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Ongoing'}</span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActiveCampaignDetail(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body">
              {/* Guidelines Overview */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">Display Instructions & Visual Objective</label>
                <div className="ops-issue-notes-box">
                  {activeCampaignDetail.description}
                </div>
              </div>

              {/* Checkpoints Requirements */}
              <div className="ops-clean-field">
                <div className="ops-checkpoint-header">
                  <label className="ops-clean-label">
                    Mandatory Checkpoints & Planogram Guidelines
                    <span className="ops-checkpoint-count">
                      ({activeCampaignDetail.checkpoints?.length || 0})
                    </span>
                  </label>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                  {(activeCampaignDetail.checkpoints || []).map((cp, idx) => (
                    <div key={idx} className="ops-vm-check-row">
                      <div className="ops-vm-check-left">
                        <span className="ops-checkpoint-index">{idx + 1}</span>
                        <span className="ops-vm-check-text">{cp}</span>
                      </div>
                      <Check size={14} style={{ color: '#059669', flexShrink: 0 }} />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActiveCampaignDetail(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="ops-primary-btn"
                onClick={() => {
                  const camp = activeCampaignDetail;
                  setActiveCampaignDetail(null);
                  handleOpenSubmitProof(camp);
                }}
              >
                <Camera size={14} strokeWidth={2.2} />
                <span>Submit Store Proof</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- SUBMIT STORE PROOF MODAL ----------------- */}
      {isSubmitProofOpen && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsSubmitProofOpen(false)}
        >
          <div
            className="ops-clean-modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 580 }}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">Submit Store Display Proof</h2>
                <p className="ops-clean-modal-sub">
                  Upload display photo and verify checkpoints for VM team review
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setIsSubmitProofOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleSubmitProof}
              className="ops-clean-modal-form"
              style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}
            >
              <div className="ops-clean-modal-body">
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Campaign Planogram</label>
                  <div className="ops-clean-select-wrap">
                    <select
                      className="ops-clean-input"
                      value={proofCampaignId}
                      onChange={(e) => {
                        setProofCampaignId(e.target.value);
                        const camp = campaigns.find((c) => c.id === e.target.value);
                        if (camp) {
                          setProofChecklist(
                            (camp.checkpoints || []).map((cp) => ({
                              checkpoint: cp,
                              passed: true
                            }))
                          );
                        }
                      }}
                    >
                      {campaigns.map((camp) => (
                        <option key={camp.id} value={camp.id}>
                          {camp.title} ({camp.category})
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} className="ops-select-chevron" />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Store Location</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={proofLocationId}
                        onChange={(e) => setProofLocationId(e.target.value)}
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
                    <label className="ops-clean-label">Submitter Name</label>
                    <input
                      type="text"
                      className="ops-clean-input"
                      value={proofSubmitter}
                      onChange={(e) => setProofSubmitter(e.target.value)}
                      placeholder="e.g. Rahul Sharma (Store Lead)"
                    />
                  </div>
                </div>

                {/* Display Photo Upload Box */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Display Photo Evidence *</label>
                  <div className="ops-vm-photo-placeholder">
                    <Camera size={26} strokeWidth={1.8} style={{ color: '#0f172a' }} />
                    <span style={{ fontSize: 13, fontWeight: 500, color: '#0f172a' }}>
                      Store Display Photo Attached
                    </span>
                    <span style={{ fontSize: 12, color: '#64748b' }}>
                      Ready for computer-vision & VM compliance verification
                    </span>
                  </div>
                </div>

                {/* Checkpoint Self-Verification */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Planogram Checkpoint Self-Verification</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                    {proofChecklist.map((item, idx) => (
                      <div key={idx} className="ops-vm-check-row">
                        <div className="ops-vm-check-left">
                          <span className="ops-checkpoint-index">{idx + 1}</span>
                          <span className="ops-vm-check-text">{item.checkpoint}</span>
                        </div>
                        <button
                          type="button"
                          className={`ops-clean-toggle-btn pass ${item.passed ? 'active' : ''}`}
                          style={{ border: '1px solid #cbd5e1' }}
                          onClick={() => {
                            setProofChecklist((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, passed: !p.passed } : p))
                            );
                          }}
                        >
                          {item.passed ? 'Verified' : 'Skip'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="ops-clean-field">
                  <label className="ops-clean-label">Notes for VM Reviewer (Optional)</label>
                  <input
                    type="text"
                    className="ops-clean-input"
                    placeholder="e.g. Extra gift sets added due to weekend rush..."
                    value={proofNotes}
                    onChange={(e) => setProofNotes(e.target.value)}
                  />
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsSubmitProofOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn">
                  Submit Proof for Review
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ----------------- REVIEW DISPLAY SUBMISSION MODAL ----------------- */}
      {activeReviewSubmission && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setActiveReviewSubmission(null)}
        >
          <div
            className="ops-clean-modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 580 }}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">Review Display Execution</h2>
                <p className="ops-clean-modal-sub">
                  <span>{activeReviewSubmission.location_name}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>{activeReviewSubmission.campaign_title}</span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActiveReviewSubmission(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body">
              {/* Submission Overview Card */}
              <div className="ops-issue-detail-card">
                <div className="ops-issue-detail-row">
                  <div className="ops-issue-detail-col">
                    <label>Status</label>
                    <span>
                      {activeReviewSubmission.status === 'approved' ? (
                        <span className="ops-compliance-pill approved">
                          <CheckCircle2 size={12} /> Approved
                        </span>
                      ) : activeReviewSubmission.status === 'action_required' ? (
                        <span className="ops-compliance-pill action_required">
                          <AlertTriangle size={12} /> Action Required
                        </span>
                      ) : (
                        <span className="ops-compliance-pill pending">
                          <Clock size={12} /> Pending Review
                        </span>
                      )}
                    </span>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Submitter</label>
                    <span>{activeReviewSubmission.submitted_by_name}</span>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Match Score</label>
                    <span style={{ fontWeight: 600, color: '#059669' }}>
                      {activeReviewSubmission.compliance_score}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Checkpoints Evaluation */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">Checkpoint Compliance Verification</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                  {(activeReviewSubmission.checklist_results || []).map((res, idx) => (
                    <div key={idx} className="ops-vm-check-row">
                      <div className="ops-vm-check-left">
                        <span className="ops-checkpoint-index">{idx + 1}</span>
                        <span className="ops-vm-check-text">{res.checkpoint}</span>
                      </div>
                      <span
                        className={`ops-compliance-pill ${res.passed ? 'approved' : 'action_required'}`}
                        style={{ fontSize: 11 }}
                      >
                        {res.passed ? 'Passed' : 'Failed'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Review Notes */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">Reviewer Feedback & Instructions</label>
                <textarea
                  className="ops-clean-input"
                  rows={2}
                  style={{ height: 65, padding: '10px 14px', resize: 'vertical' }}
                  placeholder="Add feedback for the store manager on layout, lighting, or riser positioning..."
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                />
              </div>
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActiveReviewSubmission(null)}
              >
                Close
              </button>

              <button
                type="button"
                className="ops-clean-btn-secondary"
                style={{ color: '#dc2626', borderColor: '#fca5a5' }}
                onClick={() => handleReviewDecision('action_required')}
              >
                <AlertTriangle size={13} style={{ marginRight: 5 }} />
                Request Changes
              </button>

              <button
                type="button"
                className="ops-primary-btn"
                onClick={() => handleReviewDecision('approved')}
              >
                <CheckCircle2 size={14} strokeWidth={2.2} />
                <span>Approve Display</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- LAUNCH NEW CAMPAIGN MODAL (Clean & Minimal) ----------------- */}
      {isNewCampaignOpen && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsNewCampaignOpen(false)}
        >
          <div
            className="ops-clean-modal compact"
            onClick={(e) => e.stopPropagation()}
          >
            <form
              onSubmit={handleCreateCampaign}
              className="ops-clean-modal-form"
            >
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">New Campaign Planogram</h2>
                  <p className="ops-clean-modal-sub">
                    Publish visual display guidelines across store locations
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsNewCampaignOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                {/* 1. Campaign Title */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Campaign Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Summer Beverage Launch Hero Table"
                    className="ops-clean-input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    autoFocus
                  />
                </div>

                {/* 2. Display Area & Rollout Deadline (Clean 2-Column Row) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Display Area</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                      >
                        <option value="Promotional Table">Promotional Table</option>
                        <option value="End-Cap">End-Cap Display</option>
                        <option value="Window Display">Window Display</option>
                        <option value="Wall Bay">Wall Bay</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Rollout Deadline</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newDeadlineDays}
                        onChange={(e) => setNewDeadlineDays(e.target.value)}
                      >
                        <option value="3">3 Days (Urgent)</option>
                        <option value="7">7 Days (1 Week)</option>
                        <option value="14">14 Days (2 Weeks)</option>
                        <option value="30">30 Days (1 Month)</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                {/* 3. Visual Guidelines & Instructions */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Visual Guidelines & Instructions</label>
                  <textarea
                    placeholder="Describe hero product tiering, riser angle, lighting focal point, and promotional price placement..."
                    className="ops-clean-input"
                    rows={2}
                    style={{ height: 65, padding: '10px 14px', resize: 'vertical' }}
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                  />
                </div>

                {/* 4. Checkpoints Checklist */}
                <div className="ops-clean-field">
                  <div className="ops-checkpoint-header">
                    <label className="ops-clean-label">
                      Checkpoints <span className="ops-checkpoint-count">({newCheckpoints.length})</span>
                    </label>
                    <button
                      type="button"
                      className="ops-checkpoint-add-btn"
                      onClick={() => setNewCheckpoints((prev) => [...prev, ''])}
                    >
                      <Plus size={13} strokeWidth={2.4} />
                      <span>Add Checkpoint</span>
                    </button>
                  </div>

                  <div className="ops-checkpoint-list" style={{ maxHeight: 180 }}>
                    {newCheckpoints.map((cp, idx) => (
                      <div key={idx} className="ops-checkpoint-row">
                        <span className="ops-checkpoint-index">{idx + 1}</span>
                        <input
                          type="text"
                          required
                          className="ops-clean-input ops-checkpoint-input"
                          placeholder={`Checkpoint #${idx + 1}`}
                          value={cp}
                          onChange={(e) => {
                            const val = e.target.value;
                            setNewCheckpoints((prev) =>
                              prev.map((c, i) => (i === idx ? val : c))
                            );
                          }}
                        />
                        <button
                          type="button"
                          className="ops-checkpoint-delete-btn"
                          disabled={newCheckpoints.length <= 1}
                          onClick={() =>
                            setNewCheckpoints((prev) => prev.filter((_, i) => i !== idx))
                          }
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
                  onClick={() => setIsNewCampaignOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn">
                  Publish Planogram Guidelines
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
