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
import '../styles/admin.css';
import '../styles/pipeline.css';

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

  // Optional Manual / Advanced fallback inside Pixel modal
  const [showManual, setShowManual] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPipelineId, setManualPipelineId] = useState('');
  const [isCreatingManual, setIsCreatingManual] = useState(false);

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
      if (pipesRes.data) {
        setPipelines(pipesRes.data);
        if (pipesRes.data.length > 0 && !manualPipelineId) {
          setManualPipelineId(pipesRes.data[0].id);
        }
      }
      if (pixelRes.data && pixelRes.data.length > 0) {
        setLastPixelEvent(pixelRes.data[0]);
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
      const defaultPipelineId = pipelines[0]?.id || null;
      const nowIso = new Date().toISOString();
      const toInsert = discovered
        .filter((d) => !existingKeys.has(d.form_key))
        .map((d) => ({
          company_id: companyId,
          form_id: d.form_key,
          form_name: String(d.form_name || d.form_key).slice(0, 120),
          source: 'website',
          pipeline_id: defaultPipelineId,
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
    setForms((prev) =>
      prev.map((f) => (f.id === formId ? { ...f, pipeline_id: newPipelineId } : f))
    );
    await supabase
      .from('connected_forms')
      .update({ pipeline_id: newPipelineId, updated_at: new Date().toISOString() })
      .eq('id', formId)
      .eq('company_id', companyId);
  };

  const handleToggleFormActive = async (form) => {
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    const nextActive = form.is_active === false;
    setForms((prev) =>
      prev.map((f) => (f.id === form.id ? { ...f, is_active: nextActive } : f))
    );
    await supabase
      .from('connected_forms')
      .update({ is_active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', form.id)
      .eq('company_id', companyId);
  };

  const handleDeleteForm = async (form) => {
    if (!window.confirm(`Remove "${form.form_name}"? Existing leads will remain unchanged.`)) return;
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    await supabase
      .from('connected_forms')
      .delete()
      .eq('id', form.id)
      .eq('company_id', companyId);
    setForms((prev) => prev.filter((f) => f.id !== form.id));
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
    await supabase
      .from('connected_forms')
      .update({ form_name: trimmed, updated_at: new Date().toISOString() })
      .eq('id', form.id)
      .eq('company_id', companyId);
  };

  const handleCreateManualForm = async (e) => {
    e.preventDefault();
    const name = manualName.trim();
    const companyId = getActiveCompanyId();
    if (!name || !companyId || isCreatingManual) return;

    setIsCreatingManual(true);
    try {
      const uniqueId = `wf_${Math.random().toString(36).substring(2, 9)}_${Date.now().toString(36)}`;
      const { data, error } = await supabase
        .from('connected_forms')
        .insert([
          {
            company_id: companyId,
            form_id: uniqueId,
            form_name: name,
            source: 'website',
            pipeline_id: manualPipelineId || pipelines[0]?.id || null,
            entry_stage_id: 'new',
            allocation_mode: 'inherit_global',
            is_active: true,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }
        ])
        .select()
        .single();
      if (error) throw error;
      if (data) setForms((prev) => [data, ...prev]);
      setManualName('');
      setIsPixelModalOpen(false);
    } catch (err) {
      alert('Could not create form: ' + (err.message || 'Unknown error'));
    } finally {
      setIsCreatingManual(false);
    }
  };

  return (
    <div className="meta-container">
      <div className="meta-inner">
        {/* Minimal Single-Row Header */}
        <div className="meta-master-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1 className="meta-master-title">Website Forms</h1>
            {lastPixelEvent && (
              <span style={{ fontSize: '12px', color: '#047857', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#10b981' }} />
                Active
              </span>
            )}
          </div>

          {forms.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                className="btn-minimal"
                onClick={() => setIsPixelModalOpen(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '34px', padding: '0 12px', fontSize: '12.5px' }}
              >
                <Code size={14} />
                <span>Pixel Code</span>
              </button>
              <button
                type="button"
                className="btn-minimal-save"
                onClick={() => {
                  setDetectFeedback(null);
                  setIsDetectModalOpen(true);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '34px', padding: '0 14px', fontSize: '12.5px' }}
              >
                <Search size={14} />
                <span>Detect Forms</span>
              </button>
            </div>
          )}
        </div>

        {/* Main Content */}
        {isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <Skeleton width="100%" height="68px" borderRadius="6px" />
            <Skeleton width="100%" height="68px" borderRadius="6px" />
          </div>
        ) : forms.length === 0 ? (
          <div
            style={{
              padding: '32px 24px',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px'
            }}
          >
            <FileText size={22} strokeWidth={1.6} color="#64748b" />
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '14.5px', fontWeight: 600, color: '#0f172a' }}>
                Paste this 1-line pixel in your website&apos;s &lt;head&gt;
              </div>
              <div style={{ fontSize: '12.5px', color: '#64748b', marginTop: '3px' }}>
                Once added, click Detect Forms to import your forms automatically.
              </div>
            </div>

            <div
              style={{
                width: '100%',
                maxWidth: '640px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 10px',
                borderRadius: '6px',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                marginTop: '4px'
              }}
            >
              <code
                style={{
                  flex: 1,
                  color: '#0f172a',
                  fontSize: '12px',
                  overflowX: 'auto',
                  whiteSpace: 'nowrap',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
                }}
              >
                {oneLinePixelSnippet || 'Loading pixel...'}
              </code>
              <button
                type="button"
                className="btn-minimal"
                onClick={handleCopyPixel}
                disabled={!oneLinePixelSnippet}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', height: '30px', padding: '0 10px', fontSize: '12px', flexShrink: 0 }}
              >
                {pixelCopied ? <Check size={13} /> : <Copy size={13} />}
                <span>{pixelCopied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <button
              type="button"
              className="btn-minimal-save"
              onClick={() => {
                setDetectFeedback(null);
                setIsDetectModalOpen(true);
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '34px', padding: '0 16px', fontSize: '12.5px', marginTop: '2px' }}
            >
              <Search size={14} />
              <span>Detect Forms</span>
            </button>
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
              gap: '16px'
            }}
          >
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
                <div
                  key={form.id}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.06)',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    opacity: isActive ? 1 : 0.65
                  }}
                >
                  {/* Form Card Header */}
                  <div
                    style={{
                      padding: '14px 16px',
                      borderBottom: '1px solid #e2e8f0',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px'
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      {isEditing ? (
                        <input
                          type="text"
                          autoFocus
                          value={editingFormName}
                          onChange={(e) => setEditingFormName(e.target.value)}
                          onBlur={() => handleSaveRename(form)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveRename(form);
                            if (e.key === 'Escape') setEditingFormId(null);
                          }}
                          style={{
                            width: '100%',
                            height: '26px',
                            padding: '0 6px',
                            fontSize: '14px',
                            fontWeight: 600,
                            color: '#0f172a',
                            border: '1px solid #3b82f6',
                            borderRadius: '4px',
                            outline: 'none',
                            boxSizing: 'border-box'
                          }}
                        />
                      ) : (
                        <div
                          onClick={() => handleStartRename(form)}
                          title="Click to rename"
                          style={{
                            fontSize: '14px',
                            fontWeight: 600,
                            color: '#0f172a',
                            cursor: 'pointer',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {form.form_name}
                        </div>
                      )}
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: '#64748b',
                          marginTop: '2px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {displaySource}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => handleToggleFormActive(form)}
                        style={{
                          height: '26px',
                          padding: '0 9px',
                          fontSize: '11.5px',
                          fontWeight: 500,
                          borderRadius: '4px',
                          border: `1px solid ${isActive ? '#a7f3d0' : '#cbd5e1'}`,
                          background: isActive ? '#ecfdf5' : '#f8fafc',
                          color: isActive ? '#047857' : '#475569',
                          cursor: 'pointer'
                        }}
                      >
                        {isActive ? 'Capturing' : 'Paused'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteForm(form)}
                        title="Remove form"
                        style={{
                          width: '26px',
                          height: '26px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: '4px',
                          border: 'none',
                          background: 'transparent',
                          color: '#64748b',
                          cursor: 'pointer'
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Miniature Form Preview Body */}
                  <div
                    style={{
                      padding: '12px 14px',
                      background: '#f1f5f9',
                      flex: 1,
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: '8px',
                      alignContent: 'start'
                    }}
                  >
                    {fieldsList.length === 0 ? (
                      <div
                        style={{
                          gridColumn: '1 / -1',
                          fontSize: '12px',
                          color: '#64748b',
                          padding: '8px 0'
                        }}
                      >
                        No field preview available
                      </div>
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
                            style={{
                              gridColumn: isLong ? '1 / -1' : 'span 1',
                              height: isLong ? '46px' : '30px',
                              padding: isLong ? '6px 9px' : '0 9px',
                              background: '#ffffff',
                              border: '1px solid #cbd5e1',
                              borderRadius: '4px',
                              display: 'flex',
                              alignItems: isLong ? 'flex-start' : 'center',
                              fontSize: '11.5px',
                              color: '#334155',
                              overflow: 'hidden',
                              whiteSpace: isLong ? 'normal' : 'nowrap',
                              textOverflow: 'ellipsis'
                            }}
                            title={fieldLabel}
                          >
                            {fieldLabel}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Form Card Footer */}
                  <div
                    style={{
                      padding: '10px 14px',
                      borderTop: '1px solid #e2e8f0',
                      background: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px'
                    }}
                  >
                    <span style={{ fontSize: '12px', color: '#334155', fontWeight: 500 }}>
                      Pipeline
                    </span>
                    <select
                      value={form.pipeline_id || ''}
                      onChange={(e) => handleUpdateFormPipeline(form.id, e.target.value)}
                      style={{
                        height: '28px',
                        padding: '0 8px',
                        fontSize: '12px',
                        border: '1px solid #cbd5e1',
                        borderRadius: '4px',
                        background: '#ffffff',
                        color: '#0f172a',
                        maxWidth: '190px'
                      }}
                      aria-label={`Pipeline for ${form.form_name}`}
                    >
                      {pipelines.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal: 1-Line Pixel Code */}
      {isPixelModalOpen && createPortal(
        <div className="admin-modal-backdrop" onClick={() => setIsPixelModalOpen(false)}>
          <div
            className="admin-modal-card"
            style={{ maxWidth: '520px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="admin-modal-header">
              <div className="admin-modal-title-group">
                <h2 className="admin-modal-title">Website Pixel</h2>
                <span className="admin-modal-subtitle">Paste inside &lt;head&gt; on your website</span>
              </div>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => setIsPixelModalOpen(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="admin-modal-body" style={{ padding: '18px 24px' }}>
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '6px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  overflowX: 'auto'
                }}
              >
                <code
                  style={{
                    color: '#0f172a',
                    fontSize: '12px',
                    lineHeight: 1.5,
                    whiteSpace: 'nowrap',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
                  }}
                >
                  {oneLinePixelSnippet}
                </code>
              </div>
            </div>

            <div className="admin-modal-footer">
              <button type="button" className="btn-minimal" onClick={() => setIsPixelModalOpen(false)}>
                Close
              </button>
              <button
                type="button"
                className="btn-minimal-save"
                onClick={handleCopyPixel}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                {pixelCopied ? <Check size={14} /> : <Copy size={14} />}
                <span>{pixelCopied ? 'Copied' : 'Copy Pixel'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal: Detect Forms */}
      {isDetectModalOpen && createPortal(
        <div className="admin-modal-backdrop" onClick={() => !isDetecting && setIsDetectModalOpen(false)}>
          <div
            className="admin-modal-card"
            style={{ maxWidth: '480px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <form onSubmit={handleDetectForms}>
              <div className="admin-modal-header">
                <div className="admin-modal-title-group">
                  <h2 className="admin-modal-title">Detect Website Forms</h2>
                  <span className="admin-modal-subtitle">Scan a page URL or sync forms found by your pixel</span>
                </div>
                <button
                  type="button"
                  className="admin-modal-close-btn"
                  onClick={() => setIsDetectModalOpen(false)}
                  disabled={isDetecting}
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="admin-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ position: 'relative' }}>
                  <Globe
                    size={15}
                    style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}
                  />
                  <input
                    type="text"
                    autoFocus
                    value={scanUrl}
                    onChange={(e) => setScanUrl(e.target.value)}
                    placeholder="https://yourwebsite.com/contact (optional)"
                    disabled={isDetecting}
                    style={{
                      width: '100%',
                      height: '38px',
                      padding: '0 12px 0 34px',
                      fontSize: '13px',
                      border: '1px solid #cbd5e1',
                      borderRadius: '7px',
                      outline: 'none',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>

                {detectFeedback && (
                  <div
                    style={{
                      padding: '9px 12px',
                      borderRadius: '7px',
                      fontSize: '12.5px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      backgroundColor:
                        detectFeedback.type === 'success'
                          ? '#ecfdf5'
                          : detectFeedback.type === 'warning'
                          ? '#fffbeb'
                          : '#fef2f2',
                      color:
                        detectFeedback.type === 'success'
                          ? '#065f46'
                          : detectFeedback.type === 'warning'
                          ? '#92400e'
                          : '#991b1b'
                    }}
                  >
                    {detectFeedback.type === 'success' ? <ShieldCheck size={15} /> : <AlertCircle size={15} />}
                    <span>{detectFeedback.text}</span>
                  </div>
                )}
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="btn-minimal"
                  onClick={() => setIsDetectModalOpen(false)}
                  disabled={isDetecting}
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="btn-minimal-save"
                  disabled={isDetecting}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  {isDetecting ? <RefreshCw size={14} className="spin" /> : <Search size={14} />}
                  <span>{isDetecting ? 'Detecting...' : 'Detect Forms'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
