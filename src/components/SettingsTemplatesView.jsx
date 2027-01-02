import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Ghost, Info, Mail, MessageSquare, Pencil, Phone, Plus, Trash2, User, X } from 'lucide-react';
import Skeleton from './common/Skeleton';
import { fetchMessageTemplates, createMessageTemplate, updateMessageTemplate, deleteMessageTemplate } from '../lib/messageTemplates';
import '../styles/leads.css';

export default function SettingsTemplatesView({ currentUser, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  const [channel, setChannel] = useState('whatsapp');
  const [templates, setTemplates] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.settingsDemo?.messageTemplates)
      ? tourDemoData.settingsDemo.messageTemplates
      : []
  );
  const [loading, setLoading] = useState(() => !isTourDemo);
  const [error, setError] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalChannel, setModalChannel] = useState('whatsapp');
  const [isNewMenuOpen, setIsNewMenuOpen] = useState(false);
  const newMenuRef = useRef(null);
  const bodyTextareaRef = useRef(null);
  const selectionRef = useRef({ start: null, end: null });
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const userId = currentUser?.id;
  const companyId = currentUser?.company_id || currentUser?.companyId;

  useEffect(() => {
    if (isTourDemo) return undefined;
    let active = true;
    async function load() {
      if (!userId || !companyId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const rows = await fetchMessageTemplates(userId, companyId);
        if (active) setTemplates(rows);
      } catch (err) {
        if (active) setError(err?.message || 'Failed to load templates.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [userId, companyId]);

  const filteredTemplates = templates.filter((t) => t.channel === channel);

  useEffect(() => {
    if (!isNewMenuOpen) return;
    const handleOutside = (e) => {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target)) {
        setIsNewMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isNewMenuOpen]);

  const openCreateModal = (targetChannel) => {
    setIsNewMenuOpen(false);
    setEditingTemplate(null);
    setModalChannel(targetChannel);
    setName('');
    setSubject('');
    setBody('');
    selectionRef.current = { start: null, end: null };
    setError('');
    setIsModalOpen(true);
  };

  const openEditModal = (tpl) => {
    setEditingTemplate(tpl);
    setModalChannel(tpl.channel || channel);
    setName(tpl.name || '');
    setSubject(tpl.subject || '');
    setBody(tpl.body || '');
    selectionRef.current = { start: null, end: null };
    setError('');
    setIsModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (isTourDemo) {
      setIsModalOpen(false);
      return;
    }
    if (!name.trim() || !body.trim()) return;
    if (modalChannel === 'email' && !subject.trim()) return;

    setSaving(true);
    setError('');
    try {
      if (editingTemplate) {
        const updated = await updateMessageTemplate(editingTemplate.id, {
          channel: modalChannel,
          name,
          subject,
          body
        });
        setTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      } else {
        const created = await createMessageTemplate({
          userId,
          companyId,
          channel: modalChannel,
          name,
          subject,
          body
        });
        setTemplates((prev) => [created, ...prev]);
        setChannel(modalChannel);
      }
      setIsModalOpen(false);
    } catch (err) {
      setError(err?.message || 'Failed to save template.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (isTourDemo) {
      setTemplateToDelete(null);
      return;
    }
    if (!templateToDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteMessageTemplate(templateToDelete.id);
      setTemplates((prev) => prev.filter((t) => t.id !== templateToDelete.id));
      setTemplateToDelete(null);
    } catch (err) {
      setError(err?.message || 'Failed to delete template.');
    } finally {
      setDeleting(false);
    }
  };

  const saveSelection = (el) => {
    if (!el) return;
    selectionRef.current = {
      start: el.selectionStart,
      end: el.selectionEnd
    };
  };

  const insertVariable = (token) => {
    const el = bodyTextareaRef.current;
    setBody((prev) => {
      const current = prev || '';
      const rawStart =
        el && document.activeElement === el && typeof el.selectionStart === 'number'
          ? el.selectionStart
          : selectionRef.current.start;
      const rawEnd =
        el && document.activeElement === el && typeof el.selectionEnd === 'number'
          ? el.selectionEnd
          : selectionRef.current.end;

      const start = typeof rawStart === 'number' ? Math.max(0, Math.min(rawStart, current.length)) : current.length;
      const end = typeof rawEnd === 'number' ? Math.max(start, Math.min(rawEnd, current.length)) : start;
      const nextPos = start + token.length;
      selectionRef.current = { start: nextPos, end: nextPos };

      if (el) {
        window.requestAnimationFrame(() => {
          el.focus();
          el.setSelectionRange(nextPos, nextPos);
        });
      }

      return current.slice(0, start) + token + current.slice(end);
    });
  };

  const whatsappCount = templates.filter((t) => t.channel === 'whatsapp').length;
  const emailCount = templates.filter((t) => t.channel === 'email').length;

  return (
    <div className="admin-view-container">
      <div className="admin-view-inner">
        <div className="admin-master-header">
          <div className="admin-actions-group" style={{ width: '100%', justifyContent: 'space-between' }}>
            <div
              role="tablist"
              aria-label="Template channel"
              className="templates-channel-tabs"
              style={{
                position: 'relative',
                display: 'inline-grid',
                gridTemplateColumns: '1fr 1fr',
                padding: 4,
                borderRadius: 10,
                background: 'var(--surface-muted)',
                border: '1px solid var(--border-default)',
                gap: 4
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 4,
                  bottom: 4,
                  left: 4,
                  width: 'calc(50% - 6px)',
                  borderRadius: 7,
                  background: 'var(--surface-card)',
                  boxShadow: 'var(--shadow-subtab-active)',
                  transform: channel === 'email' ? 'translateX(calc(100% + 4px))' : 'translateX(0)',
                  transition: 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)'
                }}
              />
              <button
                type="button"
                role="tab"
                aria-selected={channel === 'whatsapp'}
                onClick={() => setChannel('whatsapp')}
                style={{
                  position: 'relative',
                  zIndex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  padding: '7px 16px',
                  borderRadius: 7,
                  border: 'none',
                  background: 'transparent',
                  color: channel === 'whatsapp' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'color 0.15s ease',
                  whiteSpace: 'nowrap'
                }}
              >
                <MessageSquare size={14} strokeWidth={1.85} />
                <span>WhatsApp</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 500,
                    color: channel === 'whatsapp' ? 'var(--ink-secondary)' : 'var(--ink-subtle)',
                    background: channel === 'whatsapp' ? 'var(--surface-muted)' : 'transparent',
                    padding: '1px 6px',
                    borderRadius: 999
                  }}
                >
                  {whatsappCount}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={channel === 'email'}
                onClick={() => setChannel('email')}
                style={{
                  position: 'relative',
                  zIndex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  padding: '7px 16px',
                  borderRadius: 7,
                  border: 'none',
                  background: 'transparent',
                  color: channel === 'email' ? 'var(--ink-primary)' : 'var(--ink-muted)',
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'color 0.15s ease',
                  whiteSpace: 'nowrap'
                }}
              >
                <Mail size={14} strokeWidth={1.85} />
                <span>Email</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 500,
                    color: channel === 'email' ? 'var(--ink-secondary)' : 'var(--ink-subtle)',
                    background: channel === 'email' ? 'var(--surface-muted)' : 'transparent',
                    padding: '1px 6px',
                    borderRadius: 999
                  }}
                >
                  {emailCount}
                </span>
              </button>
            </div>

            <div className="templates-new-cta-wrap" style={{ position: 'relative' }} ref={newMenuRef}>
              <button
                type="button"
                className="admin-add-user-btn"
                onClick={() => setIsNewMenuOpen((prev) => !prev)}
                aria-expanded={isNewMenuOpen}
                aria-haspopup="menu"
              >
                <Plus size={15} strokeWidth={2} />
                <span>New template</span>
                <ChevronDown size={14} strokeWidth={2} />
              </button>

              {isNewMenuOpen && (
                <div
                  role="menu"
                  className="templates-new-menu crm-dropdown-menu"
                  style={{
                    position: 'absolute',
                    top: '100%',
                    right: 0,
                    minWidth: 210,
                    zIndex: 50
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="crm-dropdown-item"
                    onClick={() => openCreateModal('whatsapp')}
                    style={{ justifyContent: 'flex-start' }}
                  >
                    <MessageSquare size={15} strokeWidth={1.85} style={{ color: 'var(--ink-secondary)' }} />
                    <span>WhatsApp template</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="crm-dropdown-item"
                    onClick={() => openCreateModal('email')}
                    style={{ justifyContent: 'flex-start' }}
                  >
                    <Mail size={15} strokeWidth={1.85} style={{ color: 'var(--ink-secondary)' }} />
                    <span>Email template</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {error && (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--status-danger-bg)', color: 'var(--status-danger-text-strong)', fontSize: 13 }}>
            {error}
          </div>
        )}

        <div className="admin-users-panel" data-tour="settings-templates-panel">
          <div className="admin-list-head" aria-hidden="true">
            <span className="admin-list-head-cell">Template</span>
            <span className="admin-list-head-cell">Preview</span>
            <span className="admin-list-head-cell admin-list-head-cell-actions">Actions</span>
          </div>

          <div className="admin-users-numbered-list">
            {loading ? (
              [1, 2, 3].map((i) => (
                <div key={i} className="admin-user-row-wrap" style={{ pointerEvents: 'none' }}>
                  <div className="admin-user-numbered-item">
                    <div className="admin-user-details-col">
                      <div className="admin-user-main">
                        <Skeleton width="36px" height="36px" borderRadius="10px" />
                        <div className="admin-user-text" style={{ width: '100%' }}>
                          <Skeleton width={i === 1 ? '140px' : i === 2 ? '170px' : '120px'} height="14px" borderRadius="4px" />
                        </div>
                      </div>
                    </div>
                    <div className="admin-col-perm">
                      <Skeleton width={i === 1 ? '220px' : i === 2 ? '260px' : '190px'} height="14px" borderRadius="4px" />
                    </div>
                    <div className="admin-col-actions" style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                      <Skeleton width="32px" height="32px" borderRadius="8px" />
                      <Skeleton width="32px" height="32px" borderRadius="8px" />
                    </div>
                  </div>
                </div>
              ))
            ) : filteredTemplates.length === 0 ? (
              <div
                style={{
                  padding: '52px 20px',
                  color: 'var(--ink-secondary)',
                  fontSize: 15,
                  fontWeight: 500,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  textAlign: 'center'
                }}
              >
                <Ghost size={34} strokeWidth={1.25} style={{ color: 'var(--ink-subtle)' }} aria-hidden="true" />
                <span>No {channel === 'whatsapp' ? 'WhatsApp' : 'Email'} templates yet.</span>
              </div>
            ) : (
              filteredTemplates.map((tpl) => (
                <div key={tpl.id} className="admin-user-row-wrap">
                  <div className="admin-user-numbered-item">
                    <div className="admin-user-details-col">
                      <div className="admin-user-main">
                        <div className="admin-user-avatar" aria-hidden="true">
                          {tpl.channel === 'whatsapp' ? <MessageSquare size={15} /> : <Mail size={15} />}
                        </div>
                        <div className="admin-user-text">
                          <div className="admin-user-name-row">
                            <span className="admin-user-title">{tpl.name}</span>
                          </div>
                          {tpl.channel === 'email' && tpl.subject && (
                            <span className="admin-user-subtext">{tpl.subject}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="admin-col-perm">
                      <span
                        className="admin-access-primary"
                        style={{
                          display: 'block',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: 320
                        }}
                      >
                        {tpl.body}
                      </span>
                    </div>

                    <div className="admin-col-actions">
                      <div className="admin-action-icons-cluster">
                        <button
                          type="button"
                          className="btn-admin-action"
                          onClick={() => openEditModal(tpl)}
                          aria-label="Edit template"
                        >
                          <Pencil size={15} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          className="btn-admin-action delete"
                          onClick={() => setTemplateToDelete(tpl)}
                          aria-label="Delete template"
                        >
                          <Trash2 size={15} strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

      {isModalOpen && createPortal(
        <div
          className="admin-modal-backdrop"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="admin-modal-card"
            style={{ maxWidth: 640, width: '100%', borderRadius: 14, overflow: 'hidden' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 9,
                    background: 'var(--surface-muted)',
                    color: 'var(--ink-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                >
                  {modalChannel === 'whatsapp' ? <MessageSquare size={16} /> : <Mail size={16} />}
                </div>
                <div>
                  <h3 className="admin-modal-title">
                    {name.trim() || `${editingTemplate ? 'Edit' : 'New'} ${modalChannel === 'whatsapp' ? 'WhatsApp' : 'Email'} Template`}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave}>
              <div className="admin-modal-body" style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 14, fontWeight: 500, color: 'var(--ink-body)', marginBottom: 8 }}>
                    Template Name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Initial Follow-up"
                    required
                    style={{
                      width: '100%',
                      padding: '11px 14px',
                      borderRadius: 9,
                      border: '1px solid var(--border-default)',
                      background: 'var(--surface-subtle)',
                      color: 'var(--ink-primary)',
                      fontSize: 14,
                      fontWeight: 400,
                      outline: 'none',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>

                {modalChannel === 'email' && (
                  <div>
                    <label style={{ display: 'block', fontSize: 14, fontWeight: 500, color: 'var(--ink-body)', marginBottom: 8 }}>
                      Subject
                    </label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="e.g. Following up on your inquiry"
                      required
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: 9,
                        border: '1px solid var(--border-default)',
                        background: 'var(--surface-subtle)',
                        color: 'var(--ink-primary)',
                        fontSize: 14,
                        outline: 'none',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>
                )}

                <div>
                  <label style={{ display: 'block', fontSize: 14, fontWeight: 500, color: 'var(--ink-body)', marginBottom: 8 }}>
                    Message Body
                  </label>
                  <div
                    style={{
                      borderRadius: 10,
                      border: '1px solid var(--border-default)',
                      background: 'var(--surface-subtle)',
                      overflow: 'hidden'
                    }}
                  >
                    <textarea
                      ref={bodyTextareaRef}
                      value={body}
                      onChange={(e) => {
                        setBody(e.target.value);
                        saveSelection(e.target);
                      }}
                      onSelect={(e) => saveSelection(e.target)}
                      onKeyUp={(e) => saveSelection(e.target)}
                      onClick={(e) => saveSelection(e.target)}
                      placeholder="Hi {{name}}, ..."
                      rows={6}
                      required
                      style={{
                        width: '100%',
                        padding: '12px 14px',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--ink-primary)',
                        fontSize: 14,
                        lineHeight: 1.55,
                        resize: 'none',
                        outline: 'none',
                        boxSizing: 'border-box',
                        fontFamily: 'inherit',
                        display: 'block'
                      }}
                    />
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '8px 12px',
                        background: 'var(--surface-card)',
                        borderTop: '1px solid var(--border-default)',
                        flexWrap: 'wrap'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12, color: 'var(--ink-muted)', marginRight: 2 }}>Variables:</span>
                        {[
                          { label: 'Name', token: '{{name}}', Icon: User },
                          { label: 'Phone', token: '{{phone}}', Icon: Phone },
                          { label: 'Email', token: '{{email}}', Icon: Mail }
                        ].map((v) => {
                          const VarIcon = v.Icon;
                          return (
                            <button
                              key={v.token}
                              type="button"
                              className="template-var-chip"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => insertVariable(v.token)}
                            >
                              <VarIcon size={12} strokeWidth={1.85} />
                              <span>{v.label}</span>
                            </button>
                          );
                        })}
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--ink-subtle)' }}>
                        {body.length} chars
                      </span>
                    </div>
                  </div>
                  <p style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--ink-muted)', lineHeight: 1.45, display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                    <Info size={13} strokeWidth={1.75} style={{ flexShrink: 0, color: 'var(--ink-subtle)', marginTop: 2 }} />
                    <span>
                      Need to attach images or docs?<br />
                      Upload them to Google Drive first and include the link in your message.
                    </span>
                  </p>
                </div>
              </div>

              <div className="admin-modal-footer" style={{ padding: '14px 24px', borderTop: '1px solid var(--border-default)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: '1px solid var(--border-default)',
                    background: 'var(--surface-card)',
                    color: 'var(--ink-secondary)',
                    fontSize: 13,
                    fontWeight: 500,
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="admin-add-user-btn"
                  style={{
                    cursor: saving ? 'not-allowed' : 'pointer',
                    opacity: saving ? 0.7 : 1
                  }}
                >
                  {saving ? 'Saving...' : 'Save Template'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {templateToDelete && createPortal(
        <div
          className="lead-modal-backdrop"
          style={{ zIndex: 10050 }}
          onClick={() => !deleting && setTemplateToDelete(null)}
        >
          <div
            className="lead-delete-confirm-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="lead-delete-confirm-body">
              <div className="lead-delete-confirm-title">
                <Trash2 size={16} strokeWidth={2} style={{ color: 'var(--status-danger-text)' }} />
                <span>Delete Template</span>
              </div>
              <p className="lead-delete-confirm-desc">
                Are you sure you want to delete <strong>{templateToDelete.name || 'this template'}</strong>? This action cannot be undone.
              </p>
            </div>
            <div className="lead-delete-confirm-footer">
              <button
                type="button"
                className="lead-modal-cancel-btn"
                disabled={deleting}
                onClick={() => setTemplateToDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="lead-delete-confirm-btn"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                <Trash2 size={13} strokeWidth={2} />
                <span>{deleting ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      </div>
    </div>
  );
}
