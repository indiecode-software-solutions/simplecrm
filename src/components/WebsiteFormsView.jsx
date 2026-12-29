import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Globe,
  FileText,
  Trash2,
  Copy,
  Check,
  RefreshCw,
  Code,
  Search,
  X,
  ShieldCheck,
  AlertCircle,
  Pencil
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId } from '../lib/tenant';
import Skeleton from './common/Skeleton';
import '../styles/meta.css';
import '../styles/website.css';

const timestamp = () => new Date().toISOString();

const formatEventTime = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
};

export default function WebsiteFormsView() {
  const [forms, setForms] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [pixelId, setPixelId] = useState('');
  const [lastPixelEvent, setLastPixelEvent] = useState(null);
  const [detectedFieldsMap, setDetectedFieldsMap] = useState({});
  const [isLoading, setIsLoading] = useState(true);

  const [pixelCopied, setPixelCopied] = useState(false);
  const [isPixelModalOpen, setIsPixelModalOpen] = useState(false);
  const [isDetectModalOpen, setIsDetectModalOpen] = useState(false);

  const [scanUrl, setScanUrl] = useState('');
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectFeedback, setDetectFeedback] = useState(null);
  const [editingFormId, setEditingFormId] = useState(null);
  const [editingFormName, setEditingFormName] = useState('');

  const [pageFeedback, setPageFeedback] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';

  const fetchData = async () => {
    const companyId = getActiveCompanyId();
    if (!companyId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [compRes, formsRes, pipesRes, pixelRes, detectedEventsRes] = await Promise.all([
        supabase.from('companies').select('id, pixel_id').eq('id', companyId).maybeSingle(),
        supabase
          .from('connected_forms')
          .select('*')
          .eq('company_id', companyId)
          .eq('source', 'website')
          .order('created_at', { ascending: false }),
        supabase
          .from('pipelines')
          .select('id, name')
          .eq('company_id', companyId),
        supabase
          .from('website_pixel_events')
          .select('id, created_at, site_domain, event_name')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
          .limit(1),
        supabase
          .from('website_pixel_events')
          .select('metadata, page_url, site_domain, created_at')
          .eq('company_id', companyId)
          .eq('event_name', 'FormDetected')
          .order('created_at', { ascending: false })
          .limit(50)
      ]);

      const resolvedPid =
        compRes.data?.pixel_id || `px_${companyId.replace(/-/g, '').slice(0, 16)}`;
      setPixelId(resolvedPid);

      if (formsRes.data) setForms(formsRes.data);
      if (pipesRes.data) setPipelines(pipesRes.data);
      if (pixelRes.data && pixelRes.data.length > 0) {
        const event = pixelRes.data[0];
        setLastPixelEvent({ ...event, display_time: formatEventTime(event.created_at) });
      }

      if (Array.isArray(detectedEventsRes.data)) {
        const fieldMap = {};
        for (const ev of detectedEventsRes.data) {
          const fk = ev.metadata?.form_key;
          if (fk && !fieldMap[fk]) {
            fieldMap[fk] = {
              fields: Array.isArray(ev.metadata?.fields) ? ev.metadata.fields : [],
              page_url: ev.page_url || '',
              site_domain: ev.site_domain || ''
            };
          }
        }
        setDetectedFieldsMap((prev) => ({ ...fieldMap, ...prev }));
      }
    } catch (err) {
      console.warn('Error loading website forms:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const oneLinePixelSnippet = useMemo(() => {
    if (!supabaseUrl || !pixelId) return '';
    return `<script src="${supabaseUrl}/functions/v1/website-pixel?script=1&pid=${pixelId}" async></script>`;
  }, [supabaseUrl, pixelId]);

  const isPixelActive = Boolean(lastPixelEvent);

  const pixelStatusSub = isPixelActive
    ? `Last event from ${lastPixelEvent.site_domain || 'your site'}${
        lastPixelEvent.display_time ? ` · ${lastPixelEvent.display_time}` : ''
      }`
    : 'Not receiving events yet. Install the snippet below on your website.';

  const handleCopyPixel = () => {
    if (!oneLinePixelSnippet) return;
    navigator.clipboard.writeText(oneLinePixelSnippet);
    setPixelCopied(true);
    setTimeout(() => setPixelCopied(false), 2000);
  };

  const handleDetectForms = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const companyId = getActiveCompanyId();
    if (!companyId || isDetecting) return;

    setIsDetecting(true);
    setDetectFeedback(null);

    try {
      const discovered = [];
      let pixelVerified = Boolean(lastPixelEvent);
      let scannedDomain = '';

      // 1. Refresh connected_forms directly (pixel FormDetected registers forms here immediately)
      const { data: latestForms } = await supabase
        .from('connected_forms')
        .select('*')
        .eq('company_id', companyId)
        .eq('source', 'website')
        .order('created_at', { ascending: false });

      if (Array.isArray(latestForms) && latestForms.length > 0) {
        setForms(latestForms);
        latestForms.forEach((f) => {
          discovered.push({
            form_key: f.form_id,
            form_name: f.form_name,
            fields: Array.isArray(f.tags) ? f.tags.map((name) => ({ name })) : []
          });
        });
      }

      const { data: liveEvents } = await supabase
        .from('website_pixel_events')
        .select('metadata, page_url, site_domain, created_at')
        .eq('company_id', companyId)
        .eq('event_name', 'FormDetected')
        .order('created_at', { ascending: false })
        .limit(50);

      if (Array.isArray(liveEvents)) {
        for (const ev of liveEvents) {
          const fk = ev.metadata?.form_key;
          if (!fk) continue;
          pixelVerified = true;
          if (!discovered.some((d) => d.form_key === fk)) {
            discovered.push({
              form_key: fk,
              form_name: ev.metadata?.form_name || fk,
              page_url: ev.page_url || '',
              site_domain: ev.site_domain || '',
              fields: Array.isArray(ev.metadata?.fields) ? ev.metadata.fields : []
            });
          }
        }
      }

      const trimmedUrl = scanUrl.trim();
      if (trimmedUrl) {
        const { data: scanData, error: invokeErr } = await supabase.functions.invoke('website-pixel', {
          body: {
            action: 'scan_url',
            url: trimmedUrl,
            tracking_id: pixelId
          }
        });
        if (invokeErr) {
          throw new Error(invokeErr.message || 'Could not scan that URL.');
        }
        if (!scanData || scanData.success === false) {
          throw new Error(scanData?.error || 'Could not scan that URL.');
        }
        if (scanData.pixel_installed) pixelVerified = true;
        scannedDomain = scanData.site_domain || '';
        if (Array.isArray(scanData.forms)) {
          for (const f of scanData.forms) {
            if (!discovered.some((d) => d.form_key === f.form_key)) {
              discovered.push(f);
            }
          }
        }
      }

      if (discovered.length === 0) {
        const { data: anyPixelHits } = await supabase
          .from('website_pixel_events')
          .select('id, site_domain')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
          .limit(1);

        const hasPixelActivity = pixelVerified || (Array.isArray(anyPixelHits) && anyPixelHits.length > 0);

        setDetectFeedback({
          type: 'warning',
          text: !hasPixelActivity
            ? `No forms found in ${scannedDomain || trimmedUrl || 'your site'}'s static HTML, and no pixel hits have been received yet. Ensure website-pixel is deployed (--no-verify-jwt) and visit the page with your form once.`
            : `Pixel is active${scannedDomain ? ` on ${scannedDomain}` : ''}, but no <form> has been detected yet. Open the exact page or popup containing your form in a browser tab, then click Detect Forms again.`
        });
        setIsDetecting(false);
        return;
      }

      const existingKeys = new Set((latestForms || forms).map((f) => f.form_id));
      const nowIso = timestamp();
      const toInsert = discovered
        .filter((d) => !existingKeys.has(d.form_key))
        .map((d) => ({
          company_id: companyId,
          form_id: d.form_key,
          form_name: String(d.form_name || d.form_key).slice(0, 120),
          source: 'website',
          pipeline_id: null,
          entry_stage_id: 'new',
          allocation_mode: 'inherit_global',
          is_active: true,
          created_at: nowIso,
          updated_at: nowIso
        }));

      if (toInsert.length > 0) {
        const { data: inserted, error: insertErr } = await supabase
          .from('connected_forms')
          .insert(toInsert)
          .select();
        if (insertErr) throw new Error(insertErr.message);
        if (Array.isArray(inserted)) {
          setForms((prev) => [...inserted, ...prev]);
        }
      }

      const nextFieldMap = {};
      discovered.forEach((d) => {
        nextFieldMap[d.form_key] = {
          fields: d.fields || [],
          page_url: d.page_url || '',
          site_domain: d.site_domain || ''
        };
      });
      setDetectedFieldsMap((prev) => ({ ...prev, ...nextFieldMap }));

      setDetectFeedback({
        type: 'success',
        text:
          toInsert.length > 0
            ? `Added ${toInsert.length} new ${toInsert.length === 1 ? 'form' : 'forms'}${pixelVerified ? ' · Pixel active' : ''}`
            : `All ${discovered.length} detected ${discovered.length === 1 ? 'form is' : 'forms are'} already connected.`
      });
    } catch (err) {
      setDetectFeedback({
        type: 'error',
        text: err?.message || 'Failed to detect forms.'
      });
    } finally {
      setIsDetecting(false);
    }
  };

  const handleUpdateFormPipeline = async (formId, newPipelineId) => {
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    const normalizedPipelineId = newPipelineId || null;
    const previous = forms.find((f) => f.id === formId);
    setForms((prev) =>
      prev.map((f) => (f.id === formId ? { ...f, pipeline_id: normalizedPipelineId } : f))
    );
    const { error } = await supabase
      .from('connected_forms')
      .update({ pipeline_id: normalizedPipelineId, updated_at: timestamp() })
      .eq('id', formId)
      .eq('company_id', companyId);
    if (error) {
      if (previous) {
        setForms((prev) => prev.map((f) => (f.id === formId ? previous : f)));
      }
      setPageFeedback({ type: 'error', text: 'Failed to update the form pipeline.' });
    }
  };

  const handleToggleFormActive = async (form) => {
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    const nextActive = form.is_active === false;
    setForms((prev) =>
      prev.map((f) => (f.id === form.id ? { ...f, is_active: nextActive } : f))
    );
    const { error } = await supabase
      .from('connected_forms')
      .update({ is_active: nextActive, updated_at: timestamp() })
      .eq('id', form.id)
      .eq('company_id', companyId);
    if (error) {
      setForms((prev) =>
        prev.map((f) => (f.id === form.id ? { ...f, is_active: form.is_active !== false } : f))
      );
      setPageFeedback({ type: 'error', text: 'Failed to update form capture status.' });
    }
  };

  const handleDeleteForm = async () => {
    if (!deleteTarget) return;
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    setIsDeleting(true);
    try {
      const { error } = await supabase
        .from('connected_forms')
        .delete()
        .eq('id', deleteTarget.id)
        .eq('company_id', companyId);
      if (error) throw error;
      setForms((prev) => prev.filter((f) => f.id !== deleteTarget.id));
      setPageFeedback({
        type: 'success',
        text: `"${deleteTarget.form_name}" removed. Existing leads are unchanged.`
      });
      setDeleteTarget(null);
    } catch (err) {
      setPageFeedback({
        type: 'error',
        text: 'Failed to remove form: ' + (err?.message || 'Unknown error')
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleStartRename = (form) => {
    setEditingFormId(form.id);
    setEditingFormName(form.form_name || '');
  };

  const handleSaveRename = async (form) => {
    const trimmed = editingFormName.trim();
    setEditingFormId(null);
    if (!trimmed || trimmed === form.form_name) return;
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    setForms((prev) =>
      prev.map((f) => (f.id === form.id ? { ...f, form_name: trimmed } : f))
    );
    const { error } = await supabase
      .from('connected_forms')
      .update({ form_name: trimmed, updated_at: timestamp() })
      .eq('id', form.id)
      .eq('company_id', companyId);
    if (error) {
      setForms((prev) =>
        prev.map((f) => (f.id === form.id ? { ...f, form_name: form.form_name } : f))
      );
      setPageFeedback({ type: 'error', text: 'Failed to rename form.' });
    }
  };

  if (isLoading) {
    return (
      <div className="website-forms-view">
        <div className="fb-master-header">
          <div className="fb-master-title-group">
            <div className="fb-master-title-row">
              <h1 className="meta-master-title">Website Forms</h1>
            </div>
          </div>
          <div className="fb-header-actions">
            <Skeleton width="108px" height="36px" borderRadius="8px" />
            <Skeleton width="124px" height="36px" borderRadius="8px" />
          </div>
        </div>

        <div className="fb-morph-stack">
          <div className="fb-panel">
            <div className="fb-panel-head">
              <span className="fb-panel-title">Website Pixel</span>
            </div>
            <div className="fb-account-strip">
              <div className="fb-account-identity">
                <Skeleton width="36px" height="36px" borderRadius="9px" />
                <div className="fb-account-meta">
                  <Skeleton width="132px" height="15px" borderRadius="4px" />
                  <Skeleton width="240px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                </div>
              </div>
              <Skeleton width="118px" height="24px" borderRadius="6px" />
            </div>
            <div className="website-pixel-body">
              <Skeleton width="100%" height="42px" borderRadius="8px" />
            </div>
          </div>

          <div className="fb-panel">
            <div className="fb-panel-head">
              <div className="fb-panel-head-left">
                <span className="fb-panel-title">Connected Forms</span>
                <Skeleton width="22px" height="20px" borderRadius="6px" />
              </div>
            </div>
            <div className="website-forms-grid">
              {[1, 2].map((i) => (
                <div key={i} className="website-form-card">
                  <div className="website-form-card-head">
                    <div className="fb-account-identity">
                      <Skeleton width="34px" height="34px" borderRadius="8px" />
                      <div className="fb-account-meta">
                        <Skeleton width={i === 1 ? '158px' : '188px'} height="14px" borderRadius="4px" />
                        <Skeleton width="160px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                      </div>
                    </div>
                    <Skeleton width="66px" height="22px" borderRadius="11px" />
                  </div>
                  <div className="website-form-preview">
                    {[1, 2, 3].map((j) => (
                      <Skeleton key={j} width="100%" height="32px" borderRadius="6px" />
                    ))}
                    <Skeleton width="100%" height="48px" borderRadius="6px" style={{ gridColumn: '1 / -1' }} />
                  </div>
                  <div className="website-form-card-foot">
                    <Skeleton width="76px" height="12px" borderRadius="4px" />
                    <Skeleton width="132px" height="30px" borderRadius="8px" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="website-forms-view">
      {/* Master Header */}
      <div className="fb-master-header">
        <div className="fb-master-title-group">
          <div className="fb-master-title-row">
            <h1 className="meta-master-title">Website Forms</h1>
          </div>
        </div>

        <div className="fb-header-actions">
          <button
            type="button"
            className="fb-btn-secondary"
            onClick={() => setIsPixelModalOpen(true)}
          >
            <Code size={13} />
            <span>Pixel Code</span>
          </button>
          <button
            type="button"
            className="fb-btn-primary"
            onClick={() => {
              setDetectFeedback(null);
              setIsDetectModalOpen(true);
            }}
          >
            <Search size={13} />
            <span>Detect Forms</span>
          </button>
        </div>
      </div>

      {/* Page feedback */}
      {pageFeedback && (
        <div
          className={`meta-sync-banner ${pageFeedback.type === 'error' ? 'error fb-error-banner' : 'success fb-error-banner'}`}
          role={pageFeedback.type === 'error' ? 'alert' : 'status'}
        >
          {pageFeedback.type === 'error' ? (
            <AlertCircle size={16} className="fb-error-icon" />
          ) : (
            <Check size={16} className="fb-error-icon" />
          )}
          <span className="fb-error-text">{pageFeedback.text}</span>
          <button
            type="button"
            className="fb-error-close"
            onClick={() => setPageFeedback(null)}
            aria-label="Dismiss message"
            title="Dismiss"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      )}

      <div className="fb-morph-stack">
        {/* Panel 1: Website Pixel */}
        <div className="fb-panel">
          <div className="fb-panel-head fb-panel-head--flush">
            <span className="fb-panel-title">Website Pixel</span>
            <div className="fb-panel-head-actions fb-panel-head-actions--flush">
              <button
                type="button"
                className="fb-head-cell"
                onClick={handleCopyPixel}
                disabled={!oneLinePixelSnippet}
              >
                {pixelCopied ? <Check size={12} /> : <Copy size={12} />}
                <span>{pixelCopied ? 'Copied' : 'Copy Script'}</span>
              </button>
            </div>
          </div>

          <div className="fb-account-strip">
            <div className="fb-account-identity">
              <div className="fb-brand-tile">
                <Globe size={18} color="var(--ink-heading)" />
              </div>
              <div className="fb-account-meta">
                <span className="fb-account-name">Tracking Pixel</span>
                <span className="fb-account-sub">{pixelStatusSub}</span>
              </div>
            </div>

            <span className={`fb-status-pill ${isPixelActive ? 'is-connected' : 'is-disconnected'}`}>
              <span className="fb-status-dot" />
              {isPixelActive ? 'Receiving Events' : 'No Events Yet'}
            </span>
          </div>

          <div className="website-pixel-body">
            <div className="website-pixel-snippet-row">
              <code className="website-pixel-code">
                {oneLinePixelSnippet || 'Loading pixel snippet…'}
              </code>
              <button
                type="button"
                className="fb-btn-secondary fb-btn-sm"
                onClick={handleCopyPixel}
                disabled={!oneLinePixelSnippet}
              >
                {pixelCopied ? <Check size={13} /> : <Copy size={13} />}
                <span>{pixelCopied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="website-pixel-note">
              Paste this single line inside your website&apos;s <code>&lt;head&gt;</code>. Once added,
              run Detect Forms to import your existing forms automatically.
            </p>
          </div>
        </div>

        {/* Panel 2: Connected Forms */}
        <div className="fb-panel">
          <div className="fb-panel-head fb-panel-head--flush">
            <div className="fb-panel-head-left">
              <span className="fb-panel-title">Connected Forms</span>
              <span className="fb-panel-count">{forms.length}</span>
            </div>
            <div className="fb-panel-head-actions fb-panel-head-actions--flush">
              <button
                type="button"
                className="fb-head-cell"
                onClick={() => {
                  setDetectFeedback(null);
                  setIsDetectModalOpen(true);
                }}
              >
                <Search size={13} />
                <span>Detect Forms</span>
              </button>
            </div>
          </div>

          {forms.length === 0 ? (
            <div className="fb-empty-state">
              <FileText size={22} color="var(--ink-subtle)" />
              <p className="fb-empty-text">
                No website forms connected yet. Install the pixel and detect forms to start capturing
                leads from your site.
              </p>
              <div className="website-empty-actions">
                <button
                  type="button"
                  className="fb-btn-secondary fb-btn-sm"
                  onClick={() => setIsPixelModalOpen(true)}
                >
                  <Code size={13} />
                  <span>Pixel Code</span>
                </button>
                <button
                  type="button"
                  className="fb-btn-primary fb-btn-sm"
                  onClick={() => {
                    setDetectFeedback(null);
                    setIsDetectModalOpen(true);
                  }}
                >
                  <Search size={13} />
                  <span>Detect Forms</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="website-forms-grid">
              {forms.map((form) => {
                const meta = detectedFieldsMap[form.form_id];
                const isActive = form.is_active !== false;
                const fieldsList =
                  meta?.fields?.length > 0
                    ? meta.fields
                    : Array.isArray(form.tags)
                    ? form.tags.map((name) => ({ name }))
                    : [];
                const isEditing = editingFormId === form.id;
                const displaySource = String(form.form_id || '').replace(':/', ' · /');

                return (
                  <article
                    key={form.id}
                    className={`website-form-card ${isActive ? '' : 'is-paused'}`}
                  >
                    <div className="website-form-card-head">
                      <div className="fb-account-identity">
                        <div className={`fb-doc-tile ${isActive ? '' : 'is-muted'}`}>
                          <FileText size={15} color={isActive ? 'var(--ink-secondary)' : 'var(--ink-subtle)'} />
                        </div>
                        <div className="fb-account-meta">
                          {isEditing ? (
                            <input
                              type="text"
                              autoFocus
                              className="website-form-name-input"
                              value={editingFormName}
                              onChange={(e) => setEditingFormName(e.target.value)}
                              onBlur={() => handleSaveRename(form)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRename(form);
                                if (e.key === 'Escape') setEditingFormId(null);
                              }}
                              aria-label="Form name"
                            />
                          ) : (
                            <button
                              type="button"
                              className="website-form-name-btn"
                              onClick={() => handleStartRename(form)}
                              title="Click to rename"
                            >
                              <span>{form.form_name}</span>
                              <Pencil size={11} />
                            </button>
                          )}
                          <span className="fb-form-id website-form-source">
                            {displaySource}
                            {fieldsList.length > 0
                              ? ` · ${fieldsList.length} ${fieldsList.length === 1 ? 'field' : 'fields'}`
                              : ''}
                          </span>
                        </div>
                      </div>

                      <div className="website-form-card-tools">
                        <label
                          className="fb-switch"
                          title={isActive ? 'Pause form capture' : 'Resume form capture'}
                        >
                          <input
                            type="checkbox"
                            checked={isActive}
                            onChange={() => handleToggleFormActive(form)}
                            aria-label={`${isActive ? 'Pause' : 'Resume'} ${form.form_name}`}
                          />
                          <span className="fb-slider" />
                        </label>

                        <button
                          type="button"
                          className="fb-btn-icon-trash"
                          onClick={() => setDeleteTarget(form)}
                          data-tooltip="Remove form"
                          data-tooltip-pos="right-edge"
                          aria-label={`Remove ${form.form_name}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    <div className="website-form-preview">
                      {fieldsList.length === 0 ? (
                        <div className="website-form-preview-empty">No field preview available</div>
                      ) : (
                        fieldsList.slice(0, 6).map((f, i) => {
                          const fieldLabel = f.placeholder || f.name || `Field ${i + 1}`;
                          const isLong =
                            f.type === 'textarea' ||
                            /message|feedback|note|system|comment|detail|desc/i.test(fieldLabel) ||
                            fieldLabel.length > 22;
                          return (
                            <div
                              key={i}
                              className={`website-preview-field ${isLong ? 'is-long' : ''}`}
                              title={fieldLabel}
                            >
                              {fieldLabel}
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="website-form-card-foot">
                      <span className={`website-form-state ${isActive ? 'is-on' : 'is-off'}`}>
                        <span className="website-form-state-dot" />
                        {isActive ? 'Capturing' : 'Paused'}
                      </span>

                      {pipelines.length > 0 ? (
                        <label className="website-form-pipeline">
                          <span className="website-form-pipeline-label">Pipeline</span>
                          <select
                            className="website-pipeline-select"
                            value={form.pipeline_id || ''}
                            onChange={(e) => handleUpdateFormPipeline(form.id, e.target.value)}
                            aria-label={`Pipeline for ${form.form_name}`}
                            title="Pipeline for new leads"
                          >
                            <option value="">Unassigned (Default)</option>
                            {pipelines.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <span className="website-pipeline-empty">No pipeline</span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: PIXEL CODE */}
      {isPixelModalOpen && createPortal(
        <div className="meta-modal-backdrop" onClick={() => setIsPixelModalOpen(false)}>
          <div className="meta-modal website-pixel-modal" onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div>
                <div className="website-modal-title-row">
                  <Globe size={20} color="var(--ink-heading)" />
                  <h3 className="meta-modal-title">Website Pixel</h3>
                </div>
                <p className="meta-modal-subtitle" style={{ marginTop: '4px' }}>
                  Paste this one-line script inside your website&apos;s &lt;head&gt;.
                </p>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => setIsPixelModalOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="meta-modal-body">
              <div className="website-pixel-snippet-row is-modal">
                <code className="website-pixel-code">
                  {oneLinePixelSnippet || 'Loading pixel snippet…'}
                </code>
              </div>
              <p className="website-pixel-note" style={{ margin: 0 }}>
                After adding the script, open your website once. The pixel will start reporting
                events and detected forms to this workspace.
              </p>
            </div>

            <div className="meta-modal-footer">
              <button
                type="button"
                className="meta-modal-btn-cancel"
                onClick={() => setIsPixelModalOpen(false)}
              >
                Close
              </button>
              <button
                type="button"
                className="fb-btn-primary fb-btn-sm"
                onClick={handleCopyPixel}
                disabled={!oneLinePixelSnippet}
              >
                {pixelCopied ? <Check size={13} /> : <Copy size={13} />}
                <span>{pixelCopied ? 'Copied' : 'Copy Script'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 2: DETECT FORMS */}
      {isDetectModalOpen && createPortal(
        <div className="meta-modal-backdrop" onClick={() => !isDetecting && setIsDetectModalOpen(false)}>
          <div className="meta-modal website-detect-modal" onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div>
                <div className="website-modal-title-row">
                  <Search size={20} color="var(--ink-heading)" />
                  <h3 className="meta-modal-title">Detect Website Forms</h3>
                </div>
                <p className="meta-modal-subtitle" style={{ marginTop: '4px' }}>
                  Scan a page URL or sync forms already reported by your pixel.
                </p>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => !isDetecting && setIsDetectModalOpen(false)}
                disabled={isDetecting}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleDetectForms} className="website-detect-form">
              <div className="meta-modal-body">
                {detectFeedback && (
                  <div className={`website-detect-feedback is-${detectFeedback.type}`}>
                    {detectFeedback.type === 'success' ? (
                      <ShieldCheck size={16} className="website-detect-feedback-icon" />
                    ) : (
                      <AlertCircle size={16} className="website-detect-feedback-icon" />
                    )}
                    <span>{detectFeedback.text}</span>
                  </div>
                )}

                <div className="meta-modal-field">
                  <label className="meta-modal-label">Page URL (optional)</label>
                  <div className="website-detect-input-wrap">
                    <Globe size={15} className="website-detect-input-icon" />
                    <input
                      type="text"
                      autoFocus
                      className="meta-wa-input website-detect-input"
                      value={scanUrl}
                      onChange={(e) => setScanUrl(e.target.value)}
                      placeholder="https://yourwebsite.com/contact"
                      disabled={isDetecting}
                    />
                  </div>
                  <span className="meta-wa-hint">
                    Leave blank to only sync forms already discovered by the pixel.
                  </span>
                </div>
              </div>

              <div className="meta-modal-footer">
                <button
                  type="button"
                  className="meta-modal-btn-cancel"
                  onClick={() => setIsDetectModalOpen(false)}
                  disabled={isDetecting}
                >
                  {detectFeedback?.type === 'success' ? 'Close' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="fb-btn-primary fb-btn-sm"
                  disabled={isDetecting}
                >
                  {isDetecting ? (
                    <RefreshCw size={13} className="meta-spin" />
                  ) : (
                    <Search size={13} />
                  )}
                  <span>{isDetecting ? 'Detecting…' : 'Detect Forms'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 3: DELETE CONFIRMATION */}
      {deleteTarget && createPortal(
        <div className="meta-modal-backdrop" onClick={() => !isDeleting && setDeleteTarget(null)}>
          <div className="meta-modal website-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div className="website-confirm-heading">
                <div className="website-confirm-icon">
                  <Trash2 size={18} />
                </div>
                <div>
                  <h3 className="meta-modal-title">Remove website form?</h3>
                  <p className="meta-modal-subtitle" style={{ marginTop: '4px' }}>
                    &quot;{deleteTarget.form_name}&quot; will stop capturing new leads. Existing leads
                    will remain unchanged.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => !isDeleting && setDeleteTarget(null)}
                disabled={isDeleting}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="meta-modal-footer">
              <button
                type="button"
                className="meta-modal-btn-cancel"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="fb-btn-danger-ghost"
                onClick={handleDeleteForm}
                disabled={isDeleting}
              >
                <Trash2 size={13} />
                <span>{isDeleting ? 'Removing…' : 'Remove Form'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
