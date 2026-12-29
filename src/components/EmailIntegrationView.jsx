import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Mail,
  CheckCircle2,
  AlertCircle,
  Key,
  Eye,
  EyeOff,
  Send,
  Plus,
  Trash2,
  Edit2,
  X,
  Check,
  Unlink,
  ExternalLink,
  FileText
} from 'lucide-react';
import {
  fetchEmailConfig,
  saveEmailConfig,
  fetchEmailTemplates,
  saveEmailTemplate,
  deleteEmailTemplate,
  testResendCredentials,
  verifyResendApiKey,
  htmlToPlainText,
  plainTextToHtml
} from '../lib/email';
import { sanitizeHtml } from '../lib/sanitizeHtml';
import Skeleton from './common/Skeleton';
import '../styles/meta.css';
import '../styles/email.css';

const DEFAULT_TEMPLATE_BODY =
  'Hi {{name}},\n\nThank you for connecting with us. We have received your inquiry and our team is reviewing your requirements.\n\nBest regards,\nThe Team';

export default function EmailIntegrationView({ currentUser, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  const demoEmail = isTourDemo ? tourDemoData?.adminDemo?.emailConfig || null : null;
  const apiKeyInputRef = useRef(null);
  const textareaRef = useRef(null);
  const [config, setConfig] = useState(() =>
    demoEmail || {
      provider: 'resend',
      api_key: '',
      from_name: 'simplecrm',
      from_email: 'onboarding@resend.dev',
      reply_to: '',
      is_connected: false
    }
  );
  const [initialConfig, setInitialConfig] = useState(() => demoEmail || null);
  const [templates, setTemplates] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.adminDemo?.emailTemplates)
      ? tourDemoData.adminDemo.emailTemplates
      : []
  );
  const [discoveredDomains, setDiscoveredDomains] = useState(() =>
    isTourDemo ? [{ name: 'acme.com', status: 'verified' }] : []
  );
  const [isDetectingDomains, setIsDetectingDomains] = useState(false);
  const [isLoading, setIsLoading] = useState(() => !isTourDemo);
  const [isSaving, setIsSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const isEmailConnected = Boolean(
    config.is_connected || (config.api_key && config.api_key.trim())
  );

  const isDirty = initialConfig && (
    (config.api_key || '').trim() !== (initialConfig.api_key || '').trim() ||
    (config.from_name || '').trim() !== (initialConfig.from_name || '').trim() ||
    (config.from_email || '').trim() !== (initialConfig.from_email || '').trim() ||
    (config.reply_to || '').trim() !== (initialConfig.reply_to || '').trim()
  );

  // Auto-detect domains when API key is provided
  const detectDomains = async (key) => {
    const k = (key || config.api_key || '').trim();
    if (!k || !k.startsWith('re_')) return;
    setIsDetectingDomains(true);
    try {
      const res = await verifyResendApiKey(k);
      if (res.valid && res.domains && res.domains.length > 0) {
        setDiscoveredDomains(res.domains);
        const bestDomain = res.domains[0].name;
        setConfig(prev => {
          if (!prev.from_email || prev.from_email === 'onboarding@resend.dev' || prev.from_email.endsWith('@resend.dev')) {
            return { ...prev, from_email: `notifications@${bestDomain}` };
          }
          return prev;
        });
      }
    } catch (err) {
      console.warn('Could not auto-detect domains:', err);
    } finally {
      setIsDetectingDomains(false);
    }
  };

  const handleApiKeyChange = async (key) => {
    setConfig(prev => ({ ...prev, api_key: key }));
    if (key && key.trim().startsWith('re_')) {
      detectDomains(key.trim());
    }
  };

  // Test Email Modal
  const [isTestModalOpen, setIsTestModalOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState(() => currentUser?.email || '');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState(null);

  // Template Modal
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [templateTab, setTemplateTab] = useState('write'); // 'write' | 'preview'
  const [editingTemplate, setEditingTemplate] = useState({
    id: null,
    name: '',
    subject: '',
    body_text: ''
  });
  const [templateFeedback, setTemplateFeedback] = useState(null);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  // Confirmation Modal (disconnect / delete template)
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [isConfirming, setIsConfirming] = useState(false);

  // Load configuration & templates
  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;
    async function loadData() {
      setIsLoading(true);
      try {
        const [loadedConfig, loadedTemplates] = await Promise.all([
          fetchEmailConfig(),
          fetchEmailTemplates()
        ]);
        if (isMounted) {
          if (loadedConfig) {
            setConfig(loadedConfig);
            setInitialConfig(loadedConfig);
            if (loadedConfig.api_key && loadedConfig.api_key.trim().startsWith('re_')) {
              verifyResendApiKey(loadedConfig.api_key.trim()).then(res => {
                if (isMounted && res.valid && res.domains && res.domains.length > 0) {
                  setDiscoveredDomains(res.domains);
                  setConfig(prev => {
                    if (!prev.from_email || prev.from_email === 'onboarding@resend.dev' || prev.from_email.endsWith('@resend.dev')) {
                      return { ...prev, from_email: `notifications@${res.domains[0].name}` };
                    }
                    return prev;
                  });
                }
              });
            }
          }
          if (Array.isArray(loadedTemplates)) setTemplates(loadedTemplates);
        }
      } catch (err) {
        console.error('Error loading email integration data:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }
    loadData();
    return () => { isMounted = false; };
  }, []);

  // Save Settings
  const handleSaveSettings = async (overrideConfig) => {
    const toSave = overrideConfig || config;
    setIsSaving(true);
    setFeedback(null);
    try {
      let isConnected = false;
      if (toSave.api_key && toSave.api_key.trim()) {
        const testRes = await verifyResendApiKey(toSave.api_key.trim());
        if (!testRes.valid) {
          setFeedback({
            type: 'error',
            text: `Resend API key verification failed: ${testRes.error}`
          });
          setIsSaving(false);
          return false;
        }
        isConnected = true;
      }

      const updated = {
        ...toSave,
        is_connected: isConnected
      };

      const saved = await saveEmailConfig(updated);
      setConfig(saved);
      setInitialConfig(saved);
      setFeedback({
        type: 'success',
        text: isConnected
          ? 'Resend API key verified & settings saved successfully.'
          : 'Email settings saved.'
      });
      return true;
    } catch (err) {
      setFeedback({ type: 'error', text: 'Failed to save email settings: ' + err.message });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  // Disconnect
  const handleDisconnect = async () => {
    const resetConfig = {
      ...config,
      api_key: '',
      is_connected: false
    };
    const saved = await handleSaveSettings(resetConfig);
    if (saved) {
      setDiscoveredDomains([]);
      setFeedback({ type: 'success', text: 'Resend disconnected. Automated emails are paused.' });
    }
  };

  // Live Test Email
  const handleSendTestEmail = async (e) => {
    e.preventDefault();
    if (!testRecipient || !testRecipient.trim()) return;

    setIsSendingTest(true);
    setTestFeedback(null);
    try {
      const data = await testResendCredentials({
        apiKey: config.api_key,
        fromEmail: config.from_email,
        fromName: config.from_name,
        replyTo: config.reply_to,
        testRecipient: testRecipient.trim()
      });

      setTestFeedback({
        type: 'success',
        text: `Test email dispatched! Resend ID: ${data.id || 'ok'}`
      });
      setFeedback({
        type: 'success',
        text: `Test email dispatched successfully to ${testRecipient.trim()}!`
      });

      // Auto-close modal after brief confirmation
      setTimeout(() => {
        setIsTestModalOpen(false);
        setTestFeedback(null);
      }, 1400);
    } catch (err) {
      setTestFeedback({
        type: 'error',
        text: 'Failed to send test email: ' + err.message
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  // Save Template
  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    setTemplateFeedback(null);
    if (!editingTemplate.name?.trim() || !editingTemplate.subject?.trim() || !editingTemplate.body_text?.trim()) {
      setTemplateFeedback({ type: 'error', text: 'Please fill in all template fields.' });
      return;
    }

    setIsSavingTemplate(true);
    try {
      const payload = {
        id: editingTemplate.id,
        name: editingTemplate.name.trim(),
        subject: editingTemplate.subject.trim(),
        body_html: plainTextToHtml(editingTemplate.body_text)
      };
      const saved = await saveEmailTemplate(payload);
      setTemplates(prev => {
        const exists = prev.some(t => t.id === saved.id);
        if (exists) return prev.map(t => t.id === saved.id ? saved : t);
        return [...prev, saved];
      });
      setIsTemplateModalOpen(false);
      setFeedback({ type: 'success', text: `Template "${saved.name}" saved.` });
    } catch (err) {
      setTemplateFeedback({ type: 'error', text: 'Failed to save template: ' + err.message });
    } finally {
      setIsSavingTemplate(false);
    }
  };

  // Delete Template
  const handleDeleteTemplate = async (id, name) => {
    try {
      await deleteEmailTemplate(id);
      setTemplates(prev => prev.filter(t => t.id !== id));
      setFeedback({ type: 'success', text: `Template "${name}" deleted.` });
    } catch (err) {
      setFeedback({ type: 'error', text: 'Failed to delete template: ' + err.message });
    }
  };

  const handleConfirm = async () => {
    if (!confirmDialog) return;
    setIsConfirming(true);
    try {
      if (confirmDialog.type === 'disconnect') {
        await handleDisconnect();
      } else if (confirmDialog.type === 'delete-template') {
        await handleDeleteTemplate(confirmDialog.template.id, confirmDialog.template.name);
      }
      setConfirmDialog(null);
    } finally {
      setIsConfirming(false);
    }
  };

  const openCreateTemplate = () => {
    setEditingTemplate({
      id: null,
      name: '',
      subject: '',
      body_text: DEFAULT_TEMPLATE_BODY
    });
    setTemplateFeedback(null);
    setTemplateTab('write');
    setIsTemplateModalOpen(true);
  };

  const openTemplate = (tmpl, tab) => {
    setEditingTemplate({
      id: tmpl.id,
      name: tmpl.name,
      subject: tmpl.subject,
      body_text: htmlToPlainText(tmpl.body_html || '')
    });
    setTemplateFeedback(null);
    setTemplateTab(tab);
    setIsTemplateModalOpen(true);
  };

  // Cursor-aware Insert Variable helper
  const insertVariable = (tag) => {
    const el = textareaRef.current;
    if (!el) {
      setEditingTemplate(prev => ({
        ...prev,
        body_text: (prev.body_text || '') + ' ' + tag + ' '
      }));
      return;
    }

    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const current = editingTemplate.body_text || '';
    const newText = current.substring(0, start) + tag + current.substring(end);

    setEditingTemplate(prev => ({
      ...prev,
      body_text: newText
    }));

    setTimeout(() => {
      el.focus();
      const newPos = start + tag.length;
      el.setSelectionRange(newPos, newPos);
    }, 0);
  };

  // Live Preview Helpers
  const sampleData = {
    '{{name}}': 'John Doe',
    '{{company}}': 'Acme Corporation',
    '{{phone}}': '+1 (555) 234-5678',
    '{{stage}}': 'Proposal Sent'
  };

  const getPreviewSubject = () => {
    let s = editingTemplate.subject || '';
    Object.entries(sampleData).forEach(([k, v]) => {
      s = s.replaceAll(k, v);
    });
    return s || '(No subject line)';
  };

  const getPreviewHtml = () => {
    let text = editingTemplate.body_text || '';
    Object.entries(sampleData).forEach(([k, v]) => {
      text = text.replaceAll(k, `<span class="email-preview-merge-tag">${v}</span>`);
    });
    return plainTextToHtml(text);
  };

  if (isLoading) {
    return (
      <div className="email-view-container">
        <div className="fb-master-header">
          <div className="fb-master-title-group">
            <div className="fb-master-title-row">
              <h1 className="meta-master-title">Email</h1>
            </div>
          </div>
          <Skeleton width="108px" height="36px" borderRadius="8px" />
        </div>

        <div className="fb-morph-stack">
          <div className="fb-panel">
            <div className="fb-panel-head">
              <span className="fb-panel-title">Email Account</span>
            </div>
            <div className="fb-account-strip is-solo">
              <div className="fb-account-identity">
                <Skeleton width="36px" height="36px" borderRadius="9px" />
                <div className="fb-account-meta">
                  <Skeleton width="150px" height="15px" borderRadius="4px" />
                  <Skeleton width="200px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                </div>
              </div>
              <Skeleton width="92px" height="24px" borderRadius="6px" />
            </div>
          </div>

          <div className="fb-panel">
            <div className="fb-panel-head">
              <div className="fb-panel-head-left">
                <span className="fb-panel-title">API Credentials &amp; Sender Profile</span>
              </div>
              <Skeleton width="118px" height="24px" borderRadius="6px" />
            </div>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="fb-setting-row">
                <div className="fb-setting-info">
                  <Skeleton width={i === 1 ? '120px' : '92px'} height="13px" borderRadius="4px" />
                  <Skeleton width={i === 1 ? '230px' : '190px'} height="11px" borderRadius="3px" style={{ marginTop: 4 }} />
                </div>
                <div className="fb-setting-control">
                  <Skeleton width="100%" height="36px" borderRadius="8px" />
                </div>
              </div>
            ))}
          </div>

          <div className="fb-panel">
            <div className="fb-panel-head">
              <div className="fb-panel-head-left">
                <span className="fb-panel-title">Email Templates</span>
                <Skeleton width="22px" height="20px" borderRadius="6px" />
              </div>
              <Skeleton width="130px" height="32px" borderRadius="8px" />
            </div>
            <div className="fb-rows-list">
              {[1, 2].map((i) => (
                <div key={i} className="fb-row-wrap">
                  <div className="fb-form-row">
                    <div className="fb-account-identity">
                      <Skeleton width="34px" height="34px" borderRadius="8px" />
                      <div className="fb-account-meta">
                        <Skeleton width={i === 1 ? '150px' : '180px'} height="14px" borderRadius="4px" />
                        <Skeleton width="210px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                      </div>
                    </div>
                    <div className="fb-form-actions">
                      <Skeleton width="32px" height="32px" borderRadius="8px" />
                      <Skeleton width="32px" height="32px" borderRadius="8px" />
                    </div>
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
    <div className="email-view-container">
      {/* Master Header */}
      <div className="fb-master-header">
        <div className="fb-master-title-group">
          <div className="fb-master-title-row">
            <h1 className="meta-master-title">Email</h1>
          </div>
        </div>

        {isEmailConnected && (
          <div className="fb-header-actions">
            <button
              type="button"
              className="fb-btn-danger-ghost"
              onClick={() => setConfirmDialog({ type: 'disconnect' })}
            >
              <Unlink size={13} />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`meta-sync-banner ${feedback.type === 'error' ? 'error fb-error-banner' : 'success fb-error-banner'}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          {feedback.type === 'error' ? (
            <AlertCircle size={16} className="fb-error-icon" />
          ) : (
            <CheckCircle2 size={16} className="fb-error-icon" />
          )}
          <span className="fb-error-text">{feedback.text}</span>
          <button
            type="button"
            className="fb-error-close"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            title="Dismiss"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      )}

      <div className="fb-morph-stack">
        {/* Section 1: Email Account / Connection */}
        <div className="fb-panel">
          <div className={`fb-panel-head${isEmailConnected ? ' fb-panel-head--flush' : ''}`}>
            <span className="fb-panel-title">
              {isEmailConnected ? 'Email Account' : 'Email Connection'}
            </span>
            {isEmailConnected && (
              <div className="fb-panel-head-actions fb-panel-head-actions--flush">
                <button
                  type="button"
                  className="fb-head-cell"
                  onClick={() => {
                    setTestFeedback(null);
                    setIsTestModalOpen(true);
                  }}
                  disabled={!config.api_key}
                >
                  <Send size={12} />
                  <span>Send Test Email</span>
                </button>
              </div>
            )}
          </div>

          <div className="fb-account-strip is-solo">
            <div className="fb-account-identity">
              <div className={`fb-brand-tile ${isEmailConnected ? '' : 'is-muted'}`}>
                <Mail size={18} color={isEmailConnected ? 'var(--ink-heading)' : 'var(--ink-subtle)'} />
              </div>
              <div className="fb-account-meta">
                <span className="fb-account-name">
                  {isEmailConnected ? 'Resend Email Engine' : 'Connect Resend Email'}
                </span>
                <span className="fb-account-sub">
                  {isEmailConnected
                    ? (config.from_email || 'No sender address configured')
                    : 'Send automated stage emails through Resend with your own verified domain.'}
                </span>
              </div>
            </div>

            {isEmailConnected ? (
              <span className="fb-status-pill is-connected">
                <span className="fb-status-dot" />
                Active
              </span>
            ) : (
              <button
                type="button"
                className="fb-btn-primary"
                onClick={() => {
                  if (apiKeyInputRef.current) {
                    apiKeyInputRef.current.focus();
                  }
                }}
              >
                <Key size={13} />
                <span>Enter API Key</span>
              </button>
            )}
          </div>
        </div>

        {/* Section 2: Credentials & Sender Profile */}
        <div className="fb-panel">
          <div className="fb-panel-head fb-panel-head--flush">
            <div className="fb-panel-head-left">
              <span className="fb-panel-title">API Credentials &amp; Sender Profile</span>
            </div>
            <div className="fb-panel-head-actions fb-panel-head-actions--flush">
              <a
                href="https://resend.com/api-keys"
                target="_blank"
                rel="noreferrer"
                className="fb-head-cell"
              >
                <span>Get Resend API Key</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>

          <div>
            <div className="fb-setting-row">
              <div className="fb-setting-info">
                <span className="fb-setting-title">
                  Resend API Key <span className="email-required">*</span>
                </span>
                <span className="fb-setting-desc">Full access key used to send all outbound email.</span>
              </div>
              <div className="fb-setting-control email-setting-control">
                <div className="email-input-affix">
                  <input
                    ref={apiKeyInputRef}
                    type={showKey ? 'text' : 'password'}
                    className={`fb-input ${showKey ? '' : 'email-mono-input'}`}
                    placeholder="re_123456789_abcdef..."
                    value={config.api_key}
                    onChange={(e) => handleApiKeyChange(e.target.value)}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="email-input-affix-btn"
                    onClick={() => setShowKey(!showKey)}
                    title={showKey ? 'Hide key' : 'Show key'}
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {isDetectingDomains && (
                  <span className="email-field-hint">Detecting verified domains…</span>
                )}
                {!isDetectingDomains && discoveredDomains.length > 0 && (
                  <span className="email-field-hint">
                    {discoveredDomains.length} verified {discoveredDomains.length === 1 ? 'domain' : 'domains'} detected.
                  </span>
                )}
              </div>
            </div>

            <div className="fb-setting-row">
              <div className="fb-setting-info">
                <span className="fb-setting-title">From Name</span>
                <span className="fb-setting-desc">Display name recipients see in their inbox.</span>
              </div>
              <div className="fb-setting-control email-setting-control">
                <input
                  type="text"
                  className="fb-input"
                  placeholder="e.g. simplecrm or Team Support"
                  value={config.from_name}
                  onChange={(e) => setConfig({ ...config, from_name: e.target.value })}
                />
              </div>
            </div>

            <div className="fb-setting-row">
              <div className="fb-setting-info">
                <span className="fb-setting-title">From Email Address</span>
                <span className="fb-setting-desc">Must belong to a domain verified in Resend.</span>
              </div>
              <div className="fb-setting-control email-setting-control">
                <input
                  type="email"
                  className="fb-input"
                  placeholder="e.g. notifications@yourdomain.com"
                  value={config.from_email}
                  onChange={(e) => setConfig({ ...config, from_email: e.target.value })}
                />
                {discoveredDomains.length > 0 && (
                  <div className="email-verified-domains-row">
                    <span className="email-verified-domains-label">Verified domains:</span>
                    <div className="email-verified-domains-scroll">
                      {discoveredDomains.map((d) => {
                        const domainName = typeof d === 'string' ? d : d.name;
                        const emailOpt = `notifications@${domainName}`;
                        const isSelected = config.from_email === emailOpt || config.from_email?.endsWith(`@${domainName}`);
                        return (
                          <button
                            key={domainName}
                            type="button"
                            className={`email-domain-pill ${isSelected ? 'active' : ''}`}
                            onClick={() => setConfig(prev => ({ ...prev, from_email: emailOpt }))}
                            title={`Select ${emailOpt}`}
                          >
                            {isSelected && <Check size={11} strokeWidth={2.5} />}
                            <span>{domainName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="fb-setting-row">
              <div className="fb-setting-info">
                <span className="fb-setting-title">Reply-To Email</span>
                <span className="fb-setting-desc">Optional address for lead replies. Defaults to the sender.</span>
              </div>
              <div className="fb-setting-control email-setting-control">
                <input
                  type="email"
                  className="fb-input"
                  placeholder="e.g. sales@yourcompany.com"
                  value={config.reply_to}
                  onChange={(e) => setConfig({ ...config, reply_to: e.target.value })}
                />
              </div>
            </div>
          </div>

          {isDirty && (
            <div className="fb-capi-footer">
              <span className="fb-capi-footer-note">You have unsaved sender settings.</span>
              <div className="fb-input-row">
                <button
                  type="button"
                  className="fb-btn-secondary fb-btn-sm"
                  onClick={() => {
                    if (initialConfig) setConfig(initialConfig);
                    setFeedback(null);
                  }}
                  disabled={isSaving}
                >
                  Discard
                </button>
                <button
                  type="button"
                  className="fb-btn-primary fb-btn-sm"
                  onClick={() => handleSaveSettings()}
                  disabled={isSaving}
                >
                  <Check size={13} strokeWidth={2.5} />
                  <span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section 3: Email Templates */}
        <div className="fb-panel">
          <div className="fb-panel-head fb-panel-head--flush">
            <div className="fb-panel-head-left">
              <span className="fb-panel-title">Email Templates</span>
              <span className="fb-panel-count">{templates.length}</span>
            </div>
            <div className="fb-panel-head-actions fb-panel-head-actions--flush">
              <button
                type="button"
                className="fb-head-cell fb-head-cell--primary"
                onClick={openCreateTemplate}
              >
                <Plus size={13} />
                <span>Create Template</span>
              </button>
            </div>
          </div>

          {templates.length === 0 ? (
            <div className="fb-empty-state">
              <Mail size={22} color="var(--ink-subtle)" />
              <p className="fb-empty-text">
                No email templates yet. Create a template to send automated emails at each pipeline stage.
              </p>
              <button
                type="button"
                className="fb-btn-secondary fb-btn-sm"
                onClick={openCreateTemplate}
              >
                <Plus size={13} />
                <span>Create Template</span>
              </button>
            </div>
          ) : (
            <div className="fb-rows-list">
              {templates.map(tmpl => (
                <div key={tmpl.id} className="fb-row-wrap">
                  <div className="fb-form-row">
                    <div className="fb-account-identity">
                      <div className="fb-doc-tile">
                        <Mail size={15} color="var(--ink-secondary)" />
                      </div>
                      <div className="fb-account-meta">
                        <span className="fb-form-name">{tmpl.name}</span>
                        {tmpl.subject && (
                          <span className="fb-form-id email-template-subject">
                            Subject: {tmpl.subject}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="fb-form-actions">
                      <button
                        type="button"
                        className="fb-btn-icon-view"
                        onClick={() => openTemplate(tmpl, 'preview')}
                        data-tooltip="Preview"
                        aria-label={`Preview ${tmpl.name}`}
                      >
                        <Eye size={15} />
                      </button>
                      <button
                        type="button"
                        className="fb-btn-icon-view"
                        onClick={() => openTemplate(tmpl, 'write')}
                        data-tooltip="Edit template"
                        aria-label={`Edit ${tmpl.name}`}
                      >
                        <Edit2 size={15} />
                      </button>
                      <button
                        type="button"
                        className="fb-btn-icon-trash"
                        onClick={() => setConfirmDialog({ type: 'delete-template', template: tmpl })}
                        data-tooltip="Delete template"
                        data-tooltip-pos="right-edge"
                        aria-label={`Delete ${tmpl.name}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: TEST EMAIL MODAL */}
      {isTestModalOpen && createPortal(
        <div className="meta-modal-backdrop" onClick={() => !isSendingTest && setIsTestModalOpen(false)}>
          <div className="meta-modal meta-test-modal email-test-modal" onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Mail size={20} color="var(--ink-heading)" />
                  <h3 className="meta-modal-title">Send Test Email</h3>
                </div>
                <p className="meta-modal-subtitle" style={{ marginTop: '4px' }}>
                  Send a live test through Resend to verify your API key, sender identity, and delivery.
                </p>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => !isSendingTest && setIsTestModalOpen(false)}
                disabled={isSendingTest}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSendTestEmail} className="email-modal-form">
              <div className="meta-modal-body">
                {testFeedback && (
                  <div className={`meta-sync-banner ${testFeedback.type === 'error' ? 'error' : 'success'}`} style={{ margin: 0 }}>
                    {testFeedback.type === 'error' ? (
                      <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    ) : (
                      <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                    )}
                    <div style={{ flex: 1, fontSize: '13px' }}>{testFeedback.text}</div>
                  </div>
                )}

                <div className="meta-modal-field">
                  <label className="meta-modal-label">
                    Recipient Email Address <span className="email-required">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    className="meta-wa-input"
                    placeholder="you@company.com"
                    value={testRecipient}
                    onChange={(e) => setTestRecipient(e.target.value)}
                  />
                  <span className="meta-wa-hint">
                    Sent from {config.from_name || 'simplecrm'} &lt;{config.from_email || 'onboarding@resend.dev'}&gt;
                  </span>
                </div>
              </div>

              <div className="meta-modal-footer">
                <button
                  type="button"
                  className="meta-modal-btn-cancel"
                  onClick={() => {
                    setIsTestModalOpen(false);
                    setTestFeedback(null);
                  }}
                  disabled={isSendingTest}
                >
                  {testFeedback?.type === 'success' ? 'Close' : 'Cancel'}
                </button>
                {testFeedback?.type !== 'success' && (
                  <button
                    type="submit"
                    className="fb-btn-primary fb-btn-sm"
                    disabled={isSendingTest || !testRecipient}
                  >
                    <Send size={13} />
                    <span>{isSendingTest ? 'Sending...' : 'Send Test Email'}</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 2: CREATE / EDIT TEMPLATE MODAL */}
      {isTemplateModalOpen && createPortal(
        <div className="meta-modal-backdrop" onClick={() => !isSavingTemplate && setIsTemplateModalOpen(false)}>
          <div className="meta-modal meta-test-modal email-template-modal" onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Mail size={20} color="var(--ink-heading)" />
                  <h3 className="meta-modal-title">
                    {editingTemplate.id ? 'Edit Email Template' : 'Create Email Template'}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => !isSavingTemplate && setIsTemplateModalOpen(false)}
                disabled={isSavingTemplate}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="email-modal-form">
              <div className="meta-modal-body">
                {templateFeedback && (
                  <div className={`meta-sync-banner ${templateFeedback.type === 'error' ? 'error' : 'success'}`} style={{ margin: 0 }}>
                    {templateFeedback.type === 'error' ? (
                      <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    ) : (
                      <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                    )}
                    <div style={{ flex: 1, fontSize: '13px' }}>{templateFeedback.text}</div>
                  </div>
                )}

                <div className="email-template-fields">
                  <div className="meta-modal-field">
                    <label className="meta-modal-label">
                      Template Name <span className="email-required">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      className="meta-wa-input"
                      placeholder="e.g. Welcome Introduction"
                      value={editingTemplate.name}
                      onChange={(e) => setEditingTemplate({ ...editingTemplate, name: e.target.value })}
                    />
                  </div>

                  <div className="meta-modal-field">
                    <label className="meta-modal-label">
                      Subject Line <span className="email-required">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      className="meta-wa-input"
                      placeholder="e.g. Welcome to {{company}}, {{name}}!"
                      value={editingTemplate.subject}
                      onChange={(e) => setEditingTemplate({ ...editingTemplate, subject: e.target.value })}
                    />
                  </div>
                </div>

                <div className="meta-modal-field">
                  <div className="email-template-editor-topbar">
                    <div className="email-template-mode-tabs">
                      <button
                        type="button"
                        className={`email-template-mode-tab ${templateTab === 'write' ? 'active' : ''}`}
                        onClick={() => setTemplateTab('write')}
                      >
                        <FileText size={13} />
                        <span>Write</span>
                      </button>
                      <button
                        type="button"
                        className={`email-template-mode-tab ${templateTab === 'preview' ? 'active' : ''}`}
                        onClick={() => setTemplateTab('preview')}
                      >
                        <Eye size={13} />
                        <span>Preview</span>
                      </button>
                    </div>
                  </div>

                  {templateTab === 'write' ? (
                    <>
                      <textarea
                        ref={textareaRef}
                        required
                        rows={9}
                        className="email-textarea email-template-natural-textarea"
                        placeholder="Write your email naturally. Use blank lines to create new paragraphs..."
                        value={editingTemplate.body_text}
                        onChange={(e) => setEditingTemplate({ ...editingTemplate, body_text: e.target.value })}
                      />
                      <div className="email-var-chips-row email-var-chips-row-bottom">
                        <span className="email-var-chips-label">Insert:</span>
                        {[
                          { tag: '{{name}}', label: 'Name' },
                          { tag: '{{company}}', label: 'Company' },
                          { tag: '{{phone}}', label: 'Phone' },
                          { tag: '{{stage}}', label: 'Stage' }
                        ].map(item => (
                          <button
                            key={item.tag}
                            type="button"
                            className="email-var-chip"
                            onClick={() => insertVariable(item.tag)}
                            title={`Insert ${item.tag} tag`}
                          >
                            + {item.label}
                          </button>
                        ))}
                      </div>
                      <span className="meta-wa-hint" style={{ marginTop: '6px' }}>
                        Tags like <code>{`{{name}}`}</code> are replaced with each lead&apos;s details when the email is sent.
                      </span>
                    </>
                  ) : (
                    <div className="email-template-preview-card">
                      <div className="email-preview-meta-row">
                        <span className="email-preview-meta-label">Subject</span>
                        <span className="email-preview-meta-subject">{getPreviewSubject()}</span>
                      </div>
                      <div className="email-preview-meta-row sub">
                        <span className="email-preview-meta-label">From</span>
                        <span className="email-preview-meta-value">
                          {config.from_name || 'simplecrm'} &lt;{config.from_email || 'notifications@example.com'}&gt;
                        </span>
                      </div>
                      <div className="email-preview-meta-row sub">
                        <span className="email-preview-meta-label">To</span>
                        <span className="email-preview-meta-value">
                          John Doe &lt;john@acmecorp.com&gt;
                        </span>
                      </div>

                      <div
                        className="email-preview-body-container"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeHtml(
                            getPreviewHtml() || '<p style="color: var(--ink-subtle); font-style: italic; margin: 0;">(Email body is empty)</p>'
                          )
                        }}
                      />

                      <div className="email-preview-footer-note">
                        <CheckCircle2 size={13} color="var(--status-success-text)" />
                        <span>Highlighted pills show simulated sample data for lead variables.</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="meta-modal-footer">
                <button
                  type="button"
                  className="meta-modal-btn-cancel"
                  onClick={() => setIsTemplateModalOpen(false)}
                  disabled={isSavingTemplate}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="fb-btn-primary fb-btn-sm"
                  disabled={isSavingTemplate}
                >
                  <Check size={13} />
                  <span>{isSavingTemplate ? 'Saving...' : 'Save Template'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 3: CONFIRMATION MODAL */}
      {confirmDialog && createPortal(
        <div className="meta-modal-backdrop" onClick={() => !isConfirming && setConfirmDialog(null)}>
          <div className="meta-modal email-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                <div className="email-confirm-icon">
                  {confirmDialog.type === 'disconnect' ? <Unlink size={18} /> : <Trash2 size={18} />}
                </div>
                <div>
                  <h3 className="meta-modal-title">
                    {confirmDialog.type === 'disconnect' ? 'Disconnect Resend?' : 'Delete email template?'}
                  </h3>
                  <p className="meta-modal-subtitle" style={{ marginTop: '4px' }}>
                    {confirmDialog.type === 'disconnect'
                      ? 'Automated stage emails will be paused until an API key is added again.'
                      : `"${confirmDialog.template?.name}" will be permanently removed.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => !isConfirming && setConfirmDialog(null)}
                disabled={isConfirming}
              >
                <X size={18} />
              </button>
            </div>

            <div className="meta-modal-footer">
              <button
                type="button"
                className="meta-modal-btn-cancel"
                onClick={() => setConfirmDialog(null)}
                disabled={isConfirming}
              >
                Cancel
              </button>
              <button
                type="button"
                className="fb-btn-danger-ghost"
                onClick={handleConfirm}
                disabled={isConfirming}
              >
                {confirmDialog.type === 'disconnect' ? <Unlink size={13} /> : <Trash2 size={13} />}
                <span>
                  {isConfirming
                    ? 'Working...'
                    : confirmDialog.type === 'disconnect'
                      ? 'Disconnect'
                      : 'Delete Template'}
                </span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
