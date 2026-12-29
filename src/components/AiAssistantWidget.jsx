/**
 * AiAssistantWidget.jsx - Centered Morphing CRM AI Co-Pilot
 * Summon via 3D Mascot Orb (morphs to center) or Cmd+K / Ctrl+K anywhere.
 */

import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  ThumbsUp,
  ThumbsDown,
  Mic,
  Square,
  ArrowUpRight,
  Send,
  X,
  RotateCcw
} from 'lucide-react';
import {
  askAiAssistant,
  executeCrmAction,
  buildAiBriefing
} from '../lib/aiAssistant';
import { logAiInteraction, updateAiFeedback } from '../lib/aiLogger';
import { formatAssistantMarkdown } from '../lib/markdownFormatter';
import { registerBackHandler } from '../lib/backButton';
import {
  AiMetricsChart,
  AiLeadsTable,
  AiConfirmationTable,
  AiOutreachDraftCard,
  useVoiceToCrm
} from './ai/AiStructuredBlocks';
import '../styles/aiAssistant.css';

export default function AiAssistantWidget({
  leads = [],
  deals = [],
  pipelinesList = [],
  usersList = [],
  currentUser = {},
  activities = [],
  activeTab = 'Dashboard',
  adminSubTab = '',
  adBudget = null,
  canViewAdBudget = false,
  onNavigate
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [morphHasOrigin, setMorphHasOrigin] = useState(false);
  const [messages, setMessages] = useState([]);
  const [inputQuery, setInputQuery] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [actionResults, setActionResults] = useState({}); // { [msgId]: { executed: bool, message: string } }
  const [copyFeedback, setCopyFeedback] = useState(null);
  const [feedbackMap, setFeedbackMap] = useState({});
  const [streamingMsgId, setStreamingMsgId] = useState(null);

  const sessionIdRef = useRef('sess_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now());
  const orbRef = useRef(null);
  const backdropRef = useRef(null);
  const modalRef = useRef(null);
  const morphOriginRectRef = useRef(null);
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef(null);
  const feedScrollRef = useRef(null);
  const textareaRef = useRef(null);

  // Scroll only the chat feed. `scrollIntoView` also scrolls `overflow: hidden`
  // ancestors (the modal body) programmatically, which pushed the whole feed out
  // of view and made freshly sent messages look invisible/glitched.
  const scrollFeedToBottom = useCallback((behavior = 'smooth') => {
    const el = feedScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const isMobileScreen = typeof window !== 'undefined' && window.innerWidth <= 768;

  // Compute Live Briefing & Screen-Aware Smart Chips
  const briefing = useMemo(
    () =>
      buildAiBriefing({
        leads,
        deals,
        pipelinesList,
        currentUser,
        activeTab,
        adminSubTab,
        adBudget,
        canViewAdBudget
      }),
    [leads, deals, pipelinesList, currentUser, activeTab, adminSubTab, adBudget, canViewAdBudget]
  );

  // Open Modal (optionally morphing from the bottom-right 3D orb)
  const openModal = useCallback((useOrbOrigin = true) => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    isClosingRef.current = false;
    setIsClosing(false);

    if (useOrbOrigin && orbRef.current && window.innerWidth > 768) {
      const rect = orbRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        morphOriginRectRef.current = rect;
        setMorphHasOrigin(true);
      } else {
        morphOriginRectRef.current = null;
        setMorphHasOrigin(false);
      }
    } else {
      morphOriginRectRef.current = null;
      setMorphHasOrigin(false);
    }

    setIsOpen(true);
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 160);
  }, []);

  // Close Modal (reverse-morph back into the 3D orb)
  const closeModal = useCallback(() => {
    if (!isOpen || isClosingRef.current) return;
    isClosingRef.current = true;
    setIsClosing(true);

    const modalEl = modalRef.current;
    const backdropEl = backdropRef.current;
    const orbRect = orbRef.current?.getBoundingClientRect();
    const isOrbVisible =
      window.innerWidth > 768 &&
      orbRect &&
      orbRect.width > 10 &&
      orbRect.height > 10;

    if (backdropEl) {
      backdropEl.style.transition = 'opacity 200ms ease';
      backdropEl.style.opacity = '0';
    }

    if (modalEl && isOrbVisible) {
      const modalRect = modalEl.getBoundingClientRect();
      if (modalRect.width > 0 && modalRect.height > 0) {
        const dx = (orbRect.left + orbRect.width / 2) - (modalRect.left + modalRect.width / 2);
        const dy = (orbRect.top + orbRect.height / 2) - (modalRect.top + modalRect.height / 2);
        const sx = Math.max(0.08, orbRect.width / modalRect.width);
        const sy = Math.max(0.08, orbRect.height / modalRect.height);

        modalEl.style.transformOrigin = 'center center';
        modalEl.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease 40ms';
        modalEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
        modalEl.style.opacity = '0.1';
      }
    } else if (modalEl) {
      modalEl.style.transition = 'transform 170ms cubic-bezier(0.16, 1, 0.3, 1), opacity 160ms ease';
      modalEl.style.transform = 'translate3d(0, 8px, 0) scale(0.96)';
      modalEl.style.opacity = '0';
    }

    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      isClosingRef.current = false;
      morphOriginRectRef.current = null;
      setMorphHasOrigin(false);
      setIsClosing(false);
      setIsOpen(false);
    }, isOrbVisible ? 230 : 175);
  }, [isOpen]);

  // FLIP Open Animation (Orb -> Centered Command Modal)
  useLayoutEffect(() => {
    if (!isOpen || isMobileScreen) return;
    const originRect = morphOriginRectRef.current;
    const modalEl = modalRef.current;
    const backdropEl = backdropRef.current;
    if (!originRect || !modalEl) return;

    const modalRect = modalEl.getBoundingClientRect();
    if (modalRect.width <= 0 || modalRect.height <= 0) return;

    const dx = (originRect.left + originRect.width / 2) - (modalRect.left + modalRect.width / 2);
    const dy = (originRect.top + originRect.height / 2) - (modalRect.top + modalRect.height / 2);
    const sx = Math.max(0.08, originRect.width / modalRect.width);
    const sy = Math.max(0.08, originRect.height / modalRect.height);

    modalEl.classList.add('is-morph-content-hidden');
    modalEl.style.transformOrigin = 'center center';
    modalEl.style.transition = 'none';
    modalEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
    modalEl.style.opacity = '0.85';

    if (backdropEl) {
      backdropEl.style.transition = 'none';
      backdropEl.style.opacity = '0';
    }

    void modalEl.offsetHeight;

    modalEl.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease';
    modalEl.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
    modalEl.style.opacity = '1';
    modalEl.classList.remove('is-morph-content-hidden');

    if (backdropEl) {
      backdropEl.style.transition = 'opacity 220ms ease';
      backdropEl.style.opacity = '1';
    }

    const cleanupTimer = setTimeout(() => {
      if (modalRef.current && !isClosingRef.current) {
        modalRef.current.style.transition = '';
        modalRef.current.style.transform = '';
        modalRef.current.style.opacity = '';
        modalRef.current.style.transformOrigin = '';
      }
      if (backdropRef.current && !isClosingRef.current) {
        backdropRef.current.style.transition = '';
        backdropRef.current.style.opacity = '';
      }
    }, 280);

    return () => clearTimeout(cleanupTimer);
  }, [isOpen, isMobileScreen]);

  // Global Cmd+K / Ctrl+K + Escape + Custom Events
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) {
          closeModal();
        } else {
          openModal(true);
        }
        return;
      }
      if (e.key === 'Escape' && isOpen) {
        closeModal();
      }
    };

    const handleOpen = () => openModal(true);
    const handleClose = () => closeModal();
    const handleToggle = () => (isOpen ? closeModal() : openModal(true));

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('crm-open-ai-assistant', handleOpen);
    window.addEventListener('crm-close-ai-assistant', handleClose);
    window.addEventListener('crm-toggle-ai-assistant', handleToggle);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('crm-open-ai-assistant', handleOpen);
      window.removeEventListener('crm-close-ai-assistant', handleClose);
      window.removeEventListener('crm-toggle-ai-assistant', handleToggle);
    };
  }, [isOpen, openModal, closeModal]);

  // Mobile hardware/swipe back button integration
  useEffect(() => {
    if (!isOpen) return;
    return registerBackHandler(() => {
      closeModal();
      return true;
    });
  }, [isOpen, closeModal]);

  // Auto-grow textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }
  }, [inputQuery]);

  // Submit query to AI Co-Pilot
  const handleSendMessage = useCallback(
    async (queryText) => {
      const textToSend = (queryText ?? inputQuery).trim();
      if (!textToSend || isTyping) return;

      const userMsgId = `user-${Date.now()}`;
      const assistantMsgId = `ai-${Date.now()}`;
      const newMsg = {
        id: userMsgId,
        sender: 'user',
        text: textToSend,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      setMessages((prev) => [...prev, newMsg]);
      setInputQuery('');
      setIsTyping(true);
      setStreamingMsgId(assistantMsgId);

      setTimeout(() => {
        scrollFeedToBottom('smooth');
      }, 30);

      try {
        const response = await askAiAssistant(textToSend, {
          leads,
          deals,
          pipelinesList,
          usersList,
          currentUser,
          chatHistory: messages,
          activities,
          activeTab,
          adminSubTab,
          adBudget,
          onChunk: (partialText) => {
            setIsTyping(false);
            setMessages((prev) => {
              const exists = prev.some((m) => m.id === assistantMsgId);
              if (exists) {
                return prev.map((m) => (m.id === assistantMsgId ? { ...m, text: partialText } : m));
              }
              return [
                ...prev,
                {
                  id: assistantMsgId,
                  sender: 'assistant',
                  text: partialText,
                  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                }
              ];
            });
          }
        });

        setStreamingMsgId(null);

        const assistantMsg = {
          id: assistantMsgId,
          sender: 'assistant',
          text: response.text,
          uiBlocks: response.uiBlocks || [],
          actionPlan: response.actionPlan || null,
          draftCard: response.draftCard || null,
          model: response.model,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };

        setMessages((prev) => {
          const exists = prev.some((m) => m.id === assistantMsgId);
          return exists
            ? prev.map((m) => (m.id === assistantMsgId ? assistantMsg : m))
            : [...prev, assistantMsg];
        });

        requestAnimationFrame(() => {
          scrollFeedToBottom('smooth');
        });

        logAiInteraction({
          sessionId: sessionIdRef.current,
          userQuery: textToSend,
          assistantResponse: response.text,
          modelUsed: response.model || 'edge-ai',
          currentUser
        }).then((logId) => {
          if (logId) {
            setMessages((prev) => prev.map((m) => (m.id === assistantMsgId ? { ...m, logId } : m)));
          }
        });
      } catch (err) {
        console.error('Error generating AI response:', err);
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== assistantMsgId),
          {
            id: `ai-err-${Date.now()}`,
            sender: 'assistant',
            text: 'Unable to analyze CRM data right now. Please try again.',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ]);
      } finally {
        setIsTyping(false);
        setStreamingMsgId(null);
      }
    },
    [inputQuery, isTyping, leads, deals, pipelinesList, usersList, currentUser, messages, activities, activeTab, adminSubTab, adBudget, scrollFeedToBottom]
  );

  // Voice-to-CRM (streams live into input box, auto-submits as soon as speaking ends)
  const voice = useVoiceToCrm({
    onInterim: (text) => setInputQuery(text),
    onFinalSubmit: (finalText) => {
      setInputQuery('');
      handleSendMessage(finalText);
    }
  });

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Apply confirmed action plan
  const handleConfirmPlan = async (msgId, plan) => {
    const res = await executeCrmAction(plan, { currentUser, pipelinesList });
    if (res.success) {
      setActionResults((prev) => ({
        ...prev,
        [msgId]: { executed: true, message: res.message }
      }));
    }
    return res;
  };

  // Propose action from inline AiLeadsTable dropdown changes (always preview before writing)
  const handleProposeActionFromTable = (plan) => {
    const proposalMsgId = `ai-prop-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: proposalMsgId,
        sender: 'assistant',
        text: `Review **${plan.title}** below before applying to the CRM.`,
        actionPlan: plan,
        uiBlocks: [],
        draftCard: null,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ]);
    setTimeout(() => {
      scrollFeedToBottom('smooth');
    }, 40);
  };

  // Open Lead Details directly from chat table
  const handleOpenLeadDetail = (leadRow) => {
    const raw = leadRow?.rawLead || leadRow;
    const targetTab = 'Leads';
    closeModal();
    if (onNavigate) onNavigate(targetTab);
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('crm-open-lead-detail', {
          detail: { leadId: leadRow.id, lead: raw }
        })
      );
    }, 120);
  };

  const handleCopyText = (text, id) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopyFeedback(id);
    setTimeout(() => setCopyFeedback(null), 1800);
  };

  const handleFeedback = (msgId, logId, type) => {
    const current = feedbackMap[msgId];
    const next = current === type ? null : type;
    setFeedbackMap((prev) => ({ ...prev, [msgId]: next }));
    if (logId) updateAiFeedback(logId, next);
  };

  return (
    <>
      {/* 1. Bottom-right 3D Mascot Orb (hidden on Messages and Calendar so it doesn't overlap composers or calendar grids; remains mounted invisibly while open elsewhere so reverse-morph knows exact destination) */}
      {activeTab !== 'Messages' && activeTab !== 'Calendar' && (
        <div className={`crm-ai-floating-widget ${isOpen ? 'is-orb-hidden' : ''}`}>
          <button
            ref={orbRef}
            type="button"
            className="container-wrap"
            data-tour="ai-orb"
            onClick={() => openModal(true)}
            aria-label="Open AI Co-Pilot (Cmd+K)"
            title="AI Co-Pilot (⌘K)"
          >
            <div className="card">
              <div className="background-blur-balls" />

              <div className="content-card">
                <div className="background-blur-card">
                  <div className="eyes">
                    <span className="eye"></span>
                    <span className="eye"></span>
                  </div>
                  <div className="eyes happy">
                    <svg fill="none" viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M8.28386 16.2843C8.9917 15.7665 9.8765 14.731 12 14.731C14.1235 14.731 15.0083 15.7665 15.7161 16.2843C17.8397 17.8376 18.7542 16.4845 18.9014 15.7665C19.4323 13.1777 17.6627 11.1066 17.3088 10.5888C16.3844 9.23666 14.1235 8 12 8C9.87648 8 7.61556 9.23666 6.69122 10.5888C6.33728 11.1066 4.56771 13.1777 5.09858 15.7665C5.24582 16.4845 6.16034 17.8376 8.28386 16.2843Z"
                      />
                    </svg>
                    <svg fill="none" viewBox="0 0 24 24">
                      <path
                        fill="currentColor"
                        d="M8.28386 16.2843C8.9917 15.7665 9.8765 14.731 12 14.731C14.1235 14.731 15.0083 15.7665 15.7161 16.2843C17.8397 17.8376 18.7542 16.4845 18.9014 15.7665C19.4323 13.1777 17.6627 11.1066 17.3088 10.5888C16.3844 9.23666 14.1235 8 12 8C9.87648 8 7.61556 9.23666 6.69122 10.5888C6.33728 11.1066 4.56771 13.1777 5.09858 15.7665C5.24582 16.4845 6.16034 17.8376 8.28386 16.2843Z"
                      />
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </button>
        </div>
      )}

      {/* 2. Centered Monochrome Command Modal */}
      {isOpen &&
        createPortal(
          <div
            ref={backdropRef}
            className="crm-ai-modal-backdrop"
            onClick={closeModal}
          >
            <div
              ref={modalRef}
              className={`crm-ai-command-modal ${morphHasOrigin ? 'has-orb-origin' : ''} ${isClosing ? 'is-morph-closing' : ''}`}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="CRM AI Co-Pilot"
            >
              {/* Modal Header */}
              <div className="crm-ai-modal-header">
                <div className="crm-ai-modal-header-left">
                  <span className="lead-ai-mini-orb" aria-hidden="true">
                    <span className="lead-ai-mini-eyes">
                      <span className="lead-ai-mini-eye" />
                      <span className="lead-ai-mini-eye" />
                    </span>
                  </span>
                  <span className="crm-ai-modal-title">Ask AI</span>
                </div>
                <div className="crm-ai-modal-header-actions">
                  {messages.length > 0 && !isTyping && (
                    <button
                      type="button"
                      className="crm-ai-clear-btn"
                      onClick={() => {
                        setMessages([]);
                        setDraftData(null);
                      }}
                      title="Clear conversation"
                      aria-label="Clear conversation"
                    >
                      <RotateCcw size={13} strokeWidth={2} />
                      <span>Clear</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="crm-ai-close-btn"
                    onClick={closeModal}
                    aria-label="Close AI Co-Pilot"
                    title="Close (Esc)"
                  >
                    <X size={17} strokeWidth={2} />
                  </button>
                </div>
              </div>

              {/* Scrollable Body */}
              <div className="crm-ai-modal-body">
                <div className="crm-ai-modal-scroll" ref={feedScrollRef}>
                {messages.length === 0 ? (
                  <div className="crm-ai-home-view">
                    {/* Live Briefing Pulse Strip */}
                    <div className="crm-ai-panel crm-ai-briefing-panel">
                      <div className="crm-ai-panel-head">
                        <span className="crm-ai-panel-title">Live CRM Briefing</span>
                      </div>
                      <div className="crm-ai-pulse-grid">
                        {briefing.pulseItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="crm-ai-pulse-cell"
                            onClick={() => handleSendMessage(item.prompt)}
                          >
                            <span className="crm-ai-pulse-label">{item.label}</span>
                            <strong className="crm-ai-pulse-value">{item.value}</strong>
                            <span className="crm-ai-pulse-sub">{item.sublabel}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Screen-Aware Suggested Prompts */}
                    <div className="crm-ai-panel">
                      <div className="crm-ai-panel-head">
                        <span className="crm-ai-panel-title">
                          Suggested for {briefing.contextLabel}
                        </span>
                      </div>
                      <div className="crm-ai-chips-list">
                        {briefing.smartChips.map((promptText, idx) => (
                          <button
                            key={idx}
                            type="button"
                            className="crm-ai-chip-row"
                            onClick={() => handleSendMessage(promptText)}
                          >
                            <span>{promptText}</span>
                            <ArrowUpRight size={14} strokeWidth={1.85} className="crm-ai-chip-arrow" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="crm-ai-messages-feed">
                    {messages.map((m) => {
                      const isAssistant = m.sender === 'assistant';
                      const actStatus = actionResults[m.id];

                      return (
                        <div key={m.id} id={`msg-${m.id}`} className={`crm-ai-message-row ${m.sender}`}>
                          {isAssistant ? (
                            <div className="crm-ai-assistant-turn">
                              {m.text && (
                                <div className="crm-ai-prose-card">
                                  <div
                                    className="crm-ai-bubble-content"
                                    dangerouslySetInnerHTML={{ __html: formatAssistantMarkdown(m.text) }}
                                  />
                                  {streamingMsgId === m.id && <span className="crm-ai-streaming-cursor" />}
                                </div>
                              )}

                              {/* Structured UI Blocks (Metrics Charts & Interactive Leads Tables) */}
                              {Array.isArray(m.uiBlocks) &&
                                m.uiBlocks.map((blk, bIdx) => {
                                  if (blk.type === 'metrics_chart') {
                                    return <AiMetricsChart key={bIdx} block={blk} />;
                                  }
                                  if (blk.type === 'leads_table') {
                                    return (
                                      <AiLeadsTable
                                        key={bIdx}
                                        block={blk}
                                        usersList={usersList}
                                        onProposeAction={handleProposeActionFromTable}
                                        onOpenLeadDetail={handleOpenLeadDetail}
                                      />
                                    );
                                  }
                                  return null;
                                })}

                              {/* Editable Dual-Mode Outreach Draft Card */}
                              {m.draftCard && <AiOutreachDraftCard draftCard={m.draftCard} />}

                              {/* Interactive Multi-Action Confirmation Table */}
                              {m.actionPlan && (
                                <AiConfirmationTable
                                  actionPlan={m.actionPlan}
                                  isExecuted={Boolean(actStatus?.executed)}
                                  executionSummary={actStatus?.message}
                                  usersList={usersList}
                                  onConfirm={(editedPlan) => handleConfirmPlan(m.id, editedPlan)}
                                />
                              )}

                              {/* Subtle Action Footer */}
                              <div className="crm-ai-msg-footer">
                                <div className="crm-ai-msg-actions-left">
                                  <button
                                    type="button"
                                    className="crm-ai-msg-action-btn"
                                    title="Copy response"
                                    onClick={() => handleCopyText(m.text, m.id)}
                                  >
                                    {copyFeedback === m.id ? <Check size={12} /> : <Copy size={12} />}
                                  </button>
                                  <button
                                    type="button"
                                    className={`crm-ai-msg-action-btn ${feedbackMap[m.id] === 'thumbs_up' ? 'is-active' : ''}`}
                                    title="Helpful"
                                    onClick={() => handleFeedback(m.id, m.logId, 'thumbs_up')}
                                  >
                                    <ThumbsUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    className={`crm-ai-msg-action-btn ${feedbackMap[m.id] === 'thumbs_down' ? 'is-active' : ''}`}
                                    title="Needs improvement"
                                    onClick={() => handleFeedback(m.id, m.logId, 'thumbs_down')}
                                  >
                                    <ThumbsDown size={12} />
                                  </button>
                                </div>
                                <span className="crm-ai-msg-time">{m.timestamp}</span>
                              </div>
                            </div>
                          ) : (
                            <div className="crm-ai-user-turn">
                              <div className="crm-ai-user-bubble">{m.text}</div>
                              <span className="crm-ai-msg-time">{m.timestamp}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {isTyping && (
                      <div className="crm-ai-message-row assistant">
                        <div className="crm-ai-typing">
                          <span className="crm-ai-typing-dot"></span>
                          <span className="crm-ai-typing-dot"></span>
                          <span className="crm-ai-typing-dot"></span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                </div>
              </div>

              {/* Command & Voice Input Footer */}
              <div className="crm-ai-modal-footer">
                {voice.isListening && (
                  <div className="crm-ai-voice-status-bar">
                    <span className="crm-ai-voice-pulse-dot" />
                    <span>Listening... speak naturally, auto-submits when you pause ({voice.elapsedSec}s)</span>
                  </div>
                )}
                <div className="crm-ai-input-row">
                  <div className="crm-ai-input-island">
                    <div className="crm-ai-input-shell">
                      <textarea
                        ref={textareaRef}
                        placeholder={isMobileScreen ? 'Ask anything or search leads...' : 'Ask anything, search leads, or dictate a post-call update...'}
                        value={inputQuery}
                        onChange={(e) => setInputQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        rows={1}
                      />

                      <div className="crm-ai-input-controls">
                        {voice.isSupported && (
                          <button
                            type="button"
                            className={`crm-ai-mic-btn ${voice.isListening ? 'is-recording' : ''}`}
                            onClick={voice.toggleListening}
                            disabled={isTyping}
                            title={voice.isListening ? 'Stop & send voice update' : 'Voice-to-CRM update'}
                            aria-label={voice.isListening ? 'Stop recording' : 'Start voice input'}
                          >
                            {voice.isListening ? <Square size={13} fill="currentColor" /> : <Mic size={15} strokeWidth={2} />}
                          </button>
                        )}
                        <button
                          type="button"
                          className="crm-ai-send-btn crm-ai-send-btn-labeled"
                          onClick={() => handleSendMessage()}
                          disabled={!inputQuery.trim() || isTyping}
                          aria-label="Send message"
                        >
                          <Send size={14} strokeWidth={2} />
                          <span>Send</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
