import React, { useState, useEffect, useRef } from 'react';
import { Bot, Mic, Square, Send, Loader2 } from 'lucide-react';
import {
  generateLeadCallPrep,
  askAiAssistant,
  executeCrmAction
} from '../lib/aiAssistant';
import {
  AiOutreachDraftCard,
  AiConfirmationTable,
  useVoiceToCrm
} from './ai/AiStructuredBlocks';

export default function LeadInlineAiPrep({
  lead,
  leads = [],
  pipelinesList = [],
  usersList = [],
  activities = [],
  followUps = [],
  currentUser = {},
  onBack,
  onClose,
  onRefreshFollowUps
}) {
  const [isLoadingPrep, setIsLoadingPrep] = useState(true);
  const [prepData, setPrepData] = useState(null);
  const [copilotQuery, setCopilotQuery] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [copilotResult, setCopilotResult] = useState(null); // { text, actionPlan, draftCard }
  const [isApplied, setIsApplied] = useState(false);
  const [appliedMsg, setAppliedMsg] = useState('');
  const inputRef = useRef(null);

  const activePipeline = pipelinesList.find((p) => p.id === lead?.pipeline_id) || pipelinesList[0] || null;

  useEffect(() => {
    let mounted = true;
    setIsLoadingPrep(true);
    setCopilotResult(null);
    setIsApplied(false);
    setAppliedMsg('');

    generateLeadCallPrep({
      lead,
      pipeline: activePipeline,
      pipelinesList,
      activities,
      followUps,
      currentUser
    })
      .then((res) => {
        if (mounted) {
          setPrepData(res);
          setIsLoadingPrep(false);
        }
      })
      .catch(() => {
        if (mounted) setIsLoadingPrep(false);
      });

    return () => {
      mounted = false;
    };
  }, [lead?.id]);

  const handleAskCopilot = async (overrideText) => {
    const q = (overrideText ?? copilotQuery).trim();
    if (!q || isThinking || !lead) return;
    setIsThinking(true);
    setCopilotQuery('');
    setIsApplied(false);
    setAppliedMsg('');

    try {
      const res = await askAiAssistant(q, {
        leads: leads.length > 0 ? leads : [lead],
        pipelinesList,
        usersList,
        currentUser,
        activities,
        activeTab: 'Leads',
        focusLead: lead
      });
      setCopilotResult(res);
    } catch {
      setCopilotResult({
        text: 'Could not process update right now. Try again.',
        actionPlan: null,
        draftCard: null
      });
    } finally {
      setIsThinking(false);
    }
  };

  const voice = useVoiceToCrm({
    onInterim: (text) => setCopilotQuery(text),
    onFinalSubmit: (finalText) => {
      setCopilotQuery('');
      handleAskCopilot(finalText);
    }
  });

  const handleConfirmPlan = async (editedPlan) => {
    const res = await executeCrmAction(editedPlan, { currentUser, pipelinesList });
    if (res.success) {
      setIsApplied(true);
      setAppliedMsg(res.message);
      if (onRefreshFollowUps) {
        onRefreshFollowUps();
      }
    }
    return res;
  };

  const outreachDraft = prepData
    ? {
        channel: 'whatsapp',
        leadId: lead?.id,
        leadName: lead?.name,
        leadPhone: lead?.phone || '',
        leadEmail: lead?.email || '',
        pipelineId: lead?.pipeline_id || null,
        stageId: lead?.stage || null,
        subject: prepData.emailSubject || 'Following up on your inquiry',
        body: prepData.whatsappDraft || ''
      }
    : null;

  return (
    <>
      <div className="lead-properties-body lead-morph-view">
        <div className="lead-inline-ai-stack">
          {/* Panel 1: Call Prep & Signals */}
          <div className="lead-admin-panel">
            <div className="lead-admin-panel-head">
              <span className="lead-admin-panel-title">Call Prep & Signals</span>
              <span className="lead-admin-panel-lead-chip" title={lead?.name}>
                {lead?.name || 'Prospect'}
              </span>
            </div>

            {isLoadingPrep ? (
              <div style={{ padding: '18px 20px', display: 'flex', alignItems: 'center', gap: 10, color: 'var(--ink-muted)', fontSize: 13 }}>
                <Loader2 size={15} className="crm-ai-spin" />
                <span>Preparing briefing from lead signals & history...</span>
              </div>
            ) : (
              <div className="lead-admin-rows">
                {(prepData?.snapshotRows || []).map((row, idx) => (
                  <div key={idx} className="lead-admin-row">
                    <div className={`lead-admin-field ${row.bullets ? 'is-top' : ''}`}>
                      {row.label}
                    </div>
                    <div className="lead-admin-val">
                      {row.bullets ? (
                        <ul className="lead-inline-ai-bullets">
                          {row.bullets.map((b, bIdx) => (
                            <li key={bIdx}>{b}</li>
                          ))}
                        </ul>
                      ) : (
                        row.value
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Panel 2: Personalized Outreach */}
          {!isLoadingPrep && outreachDraft && (
            <AiOutreachDraftCard draftCard={outreachDraft} />
          )}

          {/* Panel 3: Lead Co-Pilot (Voice / Text Updates & Actions) */}
          <div className="crm-ai-panel crm-ai-panel-overflow">
            <div className="crm-ai-panel-head">
              <span className="crm-ai-panel-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Bot size={13} strokeWidth={2} />
                <span>Lead Co-Pilot</span>
              </span>
              <span className="crm-ai-panel-badge">Preview before write</span>
            </div>

            <div className="lead-inline-ai-copilot-body">
              {voice.isListening && (
                <div className="crm-ai-voice-status-bar">
                  <span className="crm-ai-voice-pulse-dot" />
                  <span>Listening... auto-submits when you finish ({voice.elapsedSec}s)</span>
                </div>
              )}

              <div className="crm-ai-input-shell">
                <textarea
                  ref={inputRef}
                  rows={1}
                  placeholder={`Dictate post-call update for ${lead?.name?.split(' ')[0] || 'this lead'} (e.g. "Move to Call Booked, add note interested in 40 seats, remind me Friday 3pm")`}
                  value={copilotQuery}
                  onChange={(e) => setCopilotQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleAskCopilot();
                    }
                  }}
                />
                <div className="crm-ai-input-controls">
                  {voice.isSupported && (
                    <button
                      type="button"
                      className={`crm-ai-mic-btn ${voice.isListening ? 'is-recording' : ''}`}
                      onClick={voice.toggleListening}
                      disabled={isThinking}
                      title={voice.isListening ? 'Stop & process update' : 'Dictate post-call update'}
                    >
                      {voice.isListening ? <Square size={12} fill="currentColor" /> : <Mic size={14} strokeWidth={2} />}
                    </button>
                  )}
                  <button
                    type="button"
                    className="crm-ai-send-btn"
                    onClick={() => handleAskCopilot()}
                    disabled={!copilotQuery.trim() || isThinking}
                    aria-label="Send update"
                  >
                    {isThinking ? <Loader2 size={14} className="crm-ai-spin" /> : <Send size={13} strokeWidth={2} />}
                  </button>
                </div>
              </div>

              {copilotResult?.text && (
                <div className="lead-inline-ai-answer">{copilotResult.text}</div>
              )}

              {copilotResult?.actionPlan && (
                <AiConfirmationTable
                  actionPlan={copilotResult.actionPlan}
                  isExecuted={isApplied}
                  executionSummary={appliedMsg}
                  usersList={usersList}
                  onConfirm={handleConfirmPlan}
                />
              )}

              {copilotResult?.draftCard && (
                <AiOutreachDraftCard draftCard={copilotResult.draftCard} />
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="lead-modal-footer lead-properties-footer">
        <button
          type="button"
          className="lead-modal-cancel-btn"
          onClick={onBack}
        >
          Back to Lead
        </button>
        <button
          type="button"
          className="lead-modal-submit-btn"
          onClick={onClose}
        >
          Done
        </button>
      </div>
    </>
  );
}
