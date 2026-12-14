import React, { useState, useEffect, useRef } from 'react';
import {
  Check,
  Copy,
  Send,
  Mail,
  ArrowUpRight,
  CalendarClock,
  MessageSquare,
  AlertCircle,
  Loader2,
  CheckSquare,
  Square
} from 'lucide-react';
import CustomSelect from '../common/CustomSelect';
import CustomDateTimePicker from '../common/CustomDateTimePicker';
import {
  isWhatsAppCloudConnected,
  sendWhatsAppTextMessage,
  formatWhatsAppNumber
} from '../../lib/whatsapp';
import { fetchEmailConfig, sendEmailViaResend } from '../../lib/email';

/**
 * Web Speech API Voice-to-CRM Hook
 * Streams live speech into the input bar and auto-submits as soon as speech ends.
 */
export function useVoiceToCrm({ onInterim, onFinalSubmit }) {
  const [isListening, setIsListening] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const recognitionRef = useRef(null);
  const transcriptRef = useRef('');
  const manualCancelRef = useRef(false);
  const timerRef = useRef(null);

  const isSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      try {
        recognitionRef.current?.abort();
      } catch {}
    };
  }, []);

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setElapsedSec(0);
  };

  const startListening = () => {
    if (!isSupported || isListening) return;
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    transcriptRef.current = '';
    manualCancelRef.current = false;

    rec.onstart = () => {
      setIsListening(true);
      setElapsedSec(0);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalStr = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript || '';
        if (res.isFinal) {
          finalStr += piece + ' ';
        } else {
          interim += piece;
        }
      }
      const combined = (finalStr + interim).trim();
      transcriptRef.current = combined;
      if (onInterim && combined) {
        onInterim(combined);
      }
    };

    rec.onerror = () => {
      stopTimer();
      setIsListening(false);
    };

    rec.onend = () => {
      stopTimer();
      setIsListening(false);
      const text = transcriptRef.current.trim();
      transcriptRef.current = '';
      if (!manualCancelRef.current && text && onFinalSubmit) {
        onFinalSubmit(text);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      stopTimer();
      setIsListening(false);
    }
  };

  const stopListening = () => {
    if (!isListening) return;
    try {
      recognitionRef.current?.stop();
    } catch {
      stopTimer();
      setIsListening(false);
    }
  };

  const toggleListening = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  return {
    isSupported,
    isListening,
    elapsedSec,
    toggleListening,
    stopListening
  };
}

/**
 * Monochrome Horizontal Bar Metrics Block
 */
export function AiMetricsChart({ block }) {
  if (!block || !Array.isArray(block.items) || block.items.length === 0) return null;

  return (
    <div className="crm-ai-panel">
      <div className="crm-ai-panel-head">
        <span className="crm-ai-panel-title">{block.title || 'Metrics Breakdown'}</span>
        {block.subtitle && <span className="crm-ai-panel-badge">{block.subtitle}</span>}
      </div>
      <div className="crm-ai-chart-rows">
        {block.items.map((item, idx) => {
          const pct = Math.max(2, Math.min(100, Number(item.pct) || 0));
          return (
            <div key={`${item.label}-${idx}`} className="crm-ai-chart-row">
              <div className="crm-ai-chart-top">
                <span className="crm-ai-chart-label">{item.label}</span>
                <span className="crm-ai-chart-val">{item.formattedValue || item.value}</span>
              </div>
              <div className="crm-ai-chart-track">
                <div className="crm-ai-chart-fill" style={{ width: `${pct}%` }} />
              </div>
              {item.sublabel && <span className="crm-ai-chart-sub">{item.sublabel}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Interactive Admin-Styled Leads Table Block
 * Changing Stage or Assignee triggers `onProposeAction` (always preview before write).
 */
export function AiLeadsTable({
  block,
  usersList = [],
  onProposeAction,
  onOpenLeadDetail
}) {
  if (!block || !Array.isArray(block.leads) || block.leads.length === 0) return null;

  const repOptions = (usersList || [])
    .filter((u) => u && u.name && u.is_active !== false)
    .map((u) => ({ value: u.name, label: u.name }));

  return (
    <div className="crm-ai-panel crm-ai-panel-overflow">
      <div className="crm-ai-panel-head">
        <span className="crm-ai-panel-title">{block.title || 'Leads'}</span>
        {block.subtitle && <span className="crm-ai-panel-badge">{block.subtitle}</span>}
      </div>

      <div className="crm-ai-leads-table">
        <div className="crm-ai-leads-thead">
          <span>Lead</span>
          <span>Stage</span>
          <span>Assigned</span>
          <span className="is-right">Actions</span>
        </div>

        <div className="crm-ai-leads-tbody">
          {block.leads.map((row) => {
            const cleanPhone = row.phone ? formatWhatsAppNumber(row.phone) : '';
            const stageOpts = Array.isArray(row.stageOptions) && row.stageOptions.length > 0
              ? row.stageOptions
              : [{ value: row.stageId || row.stageLabel, label: row.stageLabel }];

            return (
              <div key={row.id || row.name} className="crm-ai-leads-tr">
                <div className="crm-ai-lead-cell-main">
                  <button
                    type="button"
                    className="crm-ai-lead-name-link"
                    onClick={() => onOpenLeadDetail?.(row)}
                    title="Open Lead Details"
                  >
                    {row.name}
                  </button>
                  <span className="crm-ai-lead-meta">
                    {[row.city, row.ageLabel].filter(Boolean).join(' · ') || row.phone || row.email || '—'}
                  </span>
                </div>

                <div className="crm-ai-lead-cell-select">
                  <CustomSelect
                    value={row.stageId || row.stageLabel}
                    options={stageOpts}
                    onChange={(nextVal) => {
                      const matched = stageOpts.find((o) => String(o.value) === String(nextVal));
                      onProposeAction?.({
                        type: 'action_plan',
                        title: `Update ${row.name}`,
                        steps: [
                          {
                            id: `tbl_stage_${row.id}_${Date.now()}`,
                            enabled: true,
                            type: 'update_lead_stage',
                            label: 'Pipeline Stage',
                            leadId: row.id,
                            leadName: row.name,
                            newStageId: nextVal,
                            newStageLabel: matched?.label || nextVal,
                            stageOptions: stageOpts
                          }
                        ]
                      });
                    }}
                  />
                </div>

                <div className="crm-ai-lead-cell-select">
                  <CustomSelect
                    value={row.assignedTo && row.assignedTo !== 'Unassigned' ? row.assignedTo : ''}
                    placeholder="Unassigned"
                    options={repOptions}
                    onChange={(nextRep) => {
                      onProposeAction?.({
                        type: 'action_plan',
                        title: `Assign ${row.name}`,
                        steps: [
                          {
                            id: `tbl_assign_${row.id}_${Date.now()}`,
                            enabled: true,
                            type: 'assign_lead',
                            label: 'Assigned Rep',
                            leadId: row.id,
                            leadName: row.name,
                            assignTo: nextRep,
                            repOptions
                          }
                        ]
                      });
                    }}
                  />
                </div>

                <div className="crm-ai-lead-cell-actions">
                  {cleanPhone && (
                    <a
                      href={`https://wa.me/${cleanPhone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="crm-ai-row-icon-btn"
                      title="Open in WhatsApp"
                      aria-label="Open in WhatsApp"
                    >
                      <MessageSquare size={14} strokeWidth={1.85} />
                    </a>
                  )}
                  <button
                    type="button"
                    className="crm-ai-row-icon-btn"
                    title="Open Lead Details"
                    aria-label="Open Lead Details"
                    onClick={() => onOpenLeadDetail?.(row)}
                  >
                    <ArrowUpRight size={14} strokeWidth={1.85} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Editable Multi-Action Confirmation Table
 * Never writes until the user explicitly clicks "Confirm & Apply".
 */
export function AiConfirmationTable({
  actionPlan,
  isExecuted = false,
  executionSummary = '',
  onConfirm,
  usersList = []
}) {
  const [steps, setSteps] = useState(() => (actionPlan?.steps || []).map((s) => ({ ...s, enabled: s.enabled !== false })));
  const [isApplying, setIsApplying] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setSteps((actionPlan?.steps || []).map((s) => ({ ...s, enabled: s.enabled !== false })));
    setLocalError('');
  }, [actionPlan]);

  if (!actionPlan || steps.length === 0) return null;

  const enabledCount = steps.filter((s) => s.enabled).length;
  const fallbackReps = (usersList || [])
    .filter((u) => u && u.name && u.is_active !== false)
    .map((u) => ({ value: u.name, label: u.name }));

  const toggleStep = (id) => {
    if (isExecuted || isApplying) return;
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));
  };

  const updateStepField = (id, patch) => {
    if (isExecuted || isApplying) return;
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleApply = async () => {
    if (isExecuted || isApplying || enabledCount === 0) return;
    setIsApplying(true);
    setLocalError('');
    try {
      const res = await onConfirm?.({ ...actionPlan, steps });
      if (res && !res.success) {
        setLocalError(res.message || 'Could not apply updates.');
      }
    } catch (err) {
      setLocalError(err?.message || 'Could not apply updates.');
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="crm-ai-panel crm-ai-panel-overflow">
      <div className="crm-ai-panel-head">
        <span className="crm-ai-panel-title">
          {actionPlan.title || 'Proposed Actions'}
        </span>
        <span className={`crm-ai-panel-badge ${isExecuted ? 'is-success' : ''}`}>
          {isExecuted ? 'Applied' : `${enabledCount} of ${steps.length} selected`}
        </span>
      </div>

      {localError && (
        <div className="crm-ai-inline-error">
          <AlertCircle size={14} />
          <span>{localError}</span>
        </div>
      )}

      <div className="crm-ai-confirm-rows">
        {steps.map((step) => {
          return (
            <div key={step.id} className={`crm-ai-confirm-row ${!step.enabled ? 'is-unchecked' : ''}`}>
              <div className="crm-ai-confirm-field">
                <button
                  type="button"
                  className="crm-ai-checkbox-btn"
                  onClick={() => toggleStep(step.id)}
                  disabled={isExecuted || isApplying}
                  aria-label={step.enabled ? 'Deselect step' : 'Select step'}
                >
                  {step.enabled ? (
                    <CheckSquare size={16} strokeWidth={2} />
                  ) : (
                    <Square size={16} strokeWidth={1.8} />
                  )}
                </button>
                <div className="crm-ai-confirm-label-col">
                  <span className="crm-ai-confirm-type">{step.label || 'CRM Update'}</span>
                  {step.leadName && (
                    <span className="crm-ai-confirm-lead">{step.leadName}</span>
                  )}
                </div>
              </div>

              <div className="crm-ai-confirm-val">
                {step.type === 'update_lead_stage' && (
                  <CustomSelect
                    value={step.newStageId || step.newStage}
                    options={step.stageOptions || [{ value: step.newStageId, label: step.newStageLabel }]}
                    disabled={isExecuted || isApplying || !step.enabled}
                    onChange={(val) => {
                      const opt = (step.stageOptions || []).find((o) => String(o.value) === String(val));
                      updateStepField(step.id, {
                        newStageId: val,
                        newStageLabel: opt?.label || val
                      });
                    }}
                  />
                )}

                {step.type === 'assign_lead' && (
                  <CustomSelect
                    value={step.assignTo}
                    options={step.repOptions?.length ? step.repOptions : fallbackReps}
                    disabled={isExecuted || isApplying || !step.enabled}
                    onChange={(val) => updateStepField(step.id, { assignTo: val })}
                  />
                )}

                {step.type === 'append_lead_note' && (
                  <textarea
                    className="crm-ai-inline-textarea"
                    rows={2}
                    value={step.noteText || ''}
                    disabled={isExecuted || isApplying || !step.enabled}
                    onChange={(e) => updateStepField(step.id, { noteText: e.target.value })}
                    placeholder="Internal note..."
                  />
                )}

                {step.type === 'schedule_followup' && (
                  <div className="crm-ai-followup-editor">
                    <input
                      type="text"
                      className="crm-ai-inline-input"
                      value={step.title || ''}
                      disabled={isExecuted || isApplying || !step.enabled}
                      onChange={(e) => updateStepField(step.id, { title: e.target.value })}
                      placeholder="Follow-up title"
                    />
                    <CustomDateTimePicker
                      value={step.dueDate || ''}
                      disabled={isExecuted || isApplying || !step.enabled}
                      onChange={(val) => updateStepField(step.id, { dueDate: val })}
                      placeholder="Select due date & time..."
                    />
                  </div>
                )}

                {step.type === 'bulk_assign_leads' && (
                  <div className="crm-ai-bulk-list">
                    {(step.assignments || []).map((a, idx) => (
                      <div key={a.leadId || idx} className="crm-ai-bulk-item">
                        <span className="crm-ai-bulk-lead">{a.leadName}</span>
                        <div className="crm-ai-bulk-rep-select">
                          <CustomSelect
                            value={a.assignTo}
                            options={step.repOptions?.length ? step.repOptions : fallbackReps}
                            disabled={isExecuted || isApplying || !step.enabled}
                            onChange={(val) => {
                              const nextAssignments = (step.assignments || []).map((item, i) =>
                                i === idx ? { ...item, assignTo: val } : item
                              );
                              updateStepField(step.id, { assignments: nextAssignments });
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {step.type === 'create_task' && (
                  <div className="crm-ai-followup-editor">
                    <input
                      type="text"
                      className="crm-ai-inline-input"
                      value={step.title || ''}
                      disabled={isExecuted || isApplying || !step.enabled}
                      onChange={(e) => updateStepField(step.id, { title: e.target.value })}
                    />
                    {step.description && <span className="crm-ai-muted-sub">{step.description}</span>}
                  </div>
                )}

                {step.type === 'create_pipeline' && (
                  <div className="crm-ai-pipeline-preview">
                    <strong>{step.pipelineName}</strong>
                    <span>{step.stageSummary}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="crm-ai-panel-foot">
        {isExecuted ? (
          <div className="crm-ai-applied-note">
            <Check size={14} />
            <span>{executionSummary || 'Changes applied to CRM.'}</span>
          </div>
        ) : (
          <button
            type="button"
            className="crm-ai-primary-btn"
            onClick={handleApply}
            disabled={isApplying || enabledCount === 0}
          >
            {isApplying ? (
              <>
                <Loader2 size={14} className="crm-ai-spin" />
                <span>Applying...</span>
              </>
            ) : (
              <>
                <Check size={14} />
                <span>Confirm & Apply ({enabledCount})</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Smart Dual-Mode Editable WhatsApp & Email Outreach Draft Card
 */
export function AiOutreachDraftCard({ draftCard }) {
  const [channel, setChannel] = useState(draftCard?.channel === 'email' ? 'email' : 'whatsapp');
  const [subject, setSubject] = useState(draftCard?.subject || '');
  const [body, setBody] = useState(draftCard?.body || '');
  const [waApiReady, setWaApiReady] = useState(false);
  const [emailApiReady, setEmailApiReady] = useState(false);
  const [sendingState, setSendingState] = useState(null); // null | 'sending' | 'sent' | 'error'
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setChannel(draftCard?.channel === 'email' ? 'email' : 'whatsapp');
    setSubject(draftCard?.subject || '');
    setBody(draftCard?.body || '');
    setSendingState(null);
    setFeedbackMsg('');
  }, [draftCard]);

  useEffect(() => {
    let active = true;
    isWhatsAppCloudConnected().then((ok) => {
      if (active) setWaApiReady(Boolean(ok));
    }).catch(() => {});
    fetchEmailConfig().then((cfg) => {
      if (active) setEmailApiReady(Boolean(cfg?.is_connected && cfg?.api_key));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  if (!draftCard) return null;

  const cleanPhone = draftCard.leadPhone ? formatWhatsAppNumber(draftCard.leadPhone) : '';
  const leadEmail = draftCard.leadEmail || '';

  const handleCopy = () => {
    const textToCopy = channel === 'email' && subject ? `Subject: ${subject}\n\n${body}` : body;
    navigator.clipboard?.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSendViaWaApi = async () => {
    if (!cleanPhone || !body.trim()) return;
    setSendingState('sending');
    setFeedbackMsg('');
    try {
      await sendWhatsAppTextMessage({
        to: cleanPhone,
        text: body,
        leadId: draftCard.leadId,
        leadName: draftCard.leadName,
        pipelineId: draftCard.pipelineId,
        stageId: draftCard.stageId
      });
      setSendingState('sent');
      setFeedbackMsg('Sent via WhatsApp Cloud API.');
    } catch (err) {
      setSendingState('error');
      setFeedbackMsg(err?.message || 'Cloud API send failed. Use Open in WhatsApp instead.');
    }
  };

  const handleSendViaEmailApi = async () => {
    if (!leadEmail || !body.trim()) return;
    setSendingState('sending');
    setFeedbackMsg('');
    try {
      const htmlBody = body
        .split('\n')
        .map((line) => (line.trim() ? `<p>${line}</p>` : '<br/>'))
        .join('');
      const res = await sendEmailViaResend({
        to: leadEmail,
        leadId: draftCard.leadId,
        leadName: draftCard.leadName,
        subject: subject || 'Following up on your inquiry',
        html: htmlBody,
        pipelineId: draftCard.pipelineId,
        stageId: draftCard.stageId,
        isAutomated: false
      });
      if (res?.success) {
        setSendingState('sent');
        setFeedbackMsg('Email sent via Resend.');
      } else {
        setSendingState('error');
        setFeedbackMsg(res?.error || 'Could not send via Email API.');
      }
    } catch (err) {
      setSendingState('error');
      setFeedbackMsg(err?.message || 'Could not send email.');
    }
  };

  return (
    <div className="crm-ai-panel">
      <div className="crm-ai-panel-head">
        <span className="crm-ai-panel-title">
          Outreach Draft {draftCard.leadName ? `· ${draftCard.leadName}` : ''}
        </span>
        <div className="crm-ai-channel-switch" role="tablist">
          <button
            type="button"
            className={`crm-ai-channel-tab ${channel === 'whatsapp' ? 'active' : ''}`}
            onClick={() => { setChannel('whatsapp'); setSendingState(null); setFeedbackMsg(''); }}
          >
            WhatsApp
          </button>
          <button
            type="button"
            className={`crm-ai-channel-tab ${channel === 'email' ? 'active' : ''}`}
            onClick={() => { setChannel('email'); setSendingState(null); setFeedbackMsg(''); }}
          >
            Email
          </button>
        </div>
      </div>

      <div className="crm-ai-draft-body">
        {channel === 'email' && (
          <div className="crm-ai-draft-row">
            <span className="crm-ai-draft-label">Subject</span>
            <input
              type="text"
              className="crm-ai-inline-input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Email subject line..."
            />
          </div>
        )}
        <div className="crm-ai-draft-row is-col">
          <textarea
            className="crm-ai-inline-textarea"
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
      </div>

      {feedbackMsg && (
        <div className={`crm-ai-inline-notice ${sendingState === 'error' ? 'is-error' : 'is-success'}`}>
          <span>{feedbackMsg}</span>
        </div>
      )}

      <div className="crm-ai-panel-foot is-split">
        <button type="button" className="crm-ai-secondary-btn" onClick={handleCopy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>

        <div className="crm-ai-draft-actions">
          {channel === 'whatsapp' ? (
            <>
              {cleanPhone && (
                <a
                  href={`https://wa.me/${cleanPhone}?text=${encodeURIComponent(body)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={waApiReady ? 'crm-ai-secondary-btn' : 'crm-ai-primary-btn'}
                >
                  <MessageSquare size={13} />
                  <span>Open in WhatsApp</span>
                </a>
              )}
              {waApiReady && cleanPhone && (
                <button
                  type="button"
                  className="crm-ai-primary-btn"
                  onClick={handleSendViaWaApi}
                  disabled={sendingState === 'sending' || sendingState === 'sent'}
                >
                  <Send size={13} />
                  <span>
                    {sendingState === 'sending'
                      ? 'Sending...'
                      : sendingState === 'sent'
                      ? 'Sent'
                      : 'Send via Cloud API'}
                  </span>
                </button>
              )}
              {!cleanPhone && (
                <span className="crm-ai-muted-sub">No phone number on lead</span>
              )}
            </>
          ) : (
            <>
              {leadEmail && (
                <a
                  href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(leadEmail.trim())}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={emailApiReady ? 'crm-ai-secondary-btn' : 'crm-ai-primary-btn'}
                >
                  <Mail size={13} />
                  <span>Open in Gmail</span>
                </a>
              )}
              {emailApiReady && leadEmail && (
                <button
                  type="button"
                  className="crm-ai-primary-btn"
                  onClick={handleSendViaEmailApi}
                  disabled={sendingState === 'sending' || sendingState === 'sent'}
                >
                  <Send size={13} />
                  <span>
                    {sendingState === 'sending'
                      ? 'Sending...'
                      : sendingState === 'sent'
                      ? 'Sent'
                      : 'Send via Email API'}
                  </span>
                </button>
              )}
              {!leadEmail && (
                <span className="crm-ai-muted-sub">No email address on lead</span>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
