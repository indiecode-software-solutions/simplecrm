import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { isReducedMotionActive } from '../lib/motionSettings';
import {
  Plus,
  Search,
  KeyRound,
  Trash2,
  X,
  Check,
  Eye,
  EyeOff,
  Sliders,
  ChevronRight,
  ChevronDown,
  Mail,
  Copy,
  CheckCircle2
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getActiveCompany, getActiveCompanyId, readTenantCache, writeTenantCache } from '../lib/tenant';
import { fetchCompanyBillingSnapshot, syncSubscriptionSeats } from '../lib/billing';
import PermissionsEditor from './PermissionsEditor';
import {
  normalizePermissions,
  DEFAULT_MEMBER_PERMISSIONS,
  DEFAULT_ADMIN_PERMISSIONS,
  isUserInSalesLeaderboard,
  canUserManageBilling,
  isWorkspaceBillingOwner,
  isLeadAssignedToUser
} from '../lib/permissions';
import { computeWeightedCounts, reassignUserLeads } from '../lib/leadReassignment';
import {
  hashPassword,
  verifyUserCredentials,
  setUserPassword,
  generateHumanPassword,
  sendUserInviteEmail,
  validatePasswordStrength
} from '../lib/auth.js';
import Skeleton from './common/Skeleton';
import { haptic } from '../lib/haptics';
import { registerBackHandler } from '../lib/backButton';
import '../styles/admin.css';
import '../styles/pipeline.css';
import '../styles/securityModal.css';
import '../styles/billing.css';

function allocateEvenPercentages(targets) {
  const enabledIndices = [];
  targets.forEach((t, idx) => {
    if (t.enabled) enabledIndices.push(idx);
  });
  const count = enabledIndices.length;
  if (count === 0) return targets.map((t) => ({ ...t, weight: 0 }));

  const base = Math.floor(100 / count);
  let remainder = 100 - base * count;
  const pctByIndex = new Map();
  enabledIndices.forEach((idx) => {
    pctByIndex.set(idx, base + (remainder > 0 ? 1 : 0));
    if (remainder > 0) remainder -= 1;
  });

  return targets.map((t, idx) =>
    t.enabled ? { ...t, weight: pctByIndex.get(idx) ?? 0 } : { ...t, weight: 0 }
  );
}

const ROLE_OPTIONS = [
  { value: 'member', label: 'Team Member' },
  { value: 'admin', label: 'Administrator' }
];

function RemoveAssigneeMenu({
  value,
  options,
  onChange,
  disabled = false,
  placeholder = 'Select team member',
  allowEmpty = false,
  prefixIcon = null
}) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const wrapRef = useRef(null);
  const menuRef = useRef(null);

  const selected = allowEmpty
    ? options.find((opt) => opt.value === value) || null
    : options.find((opt) => opt.value === value) || options[0] || null;

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      if (!wrapRef.current) return;
      const rect = wrapRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openUpward = spaceBelow < 200 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, Math.min(260, openUpward ? spaceAbove : spaceBelow));

      setMenuStyle({
        position: 'fixed',
        left: `${rect.left}px`,
        width: `${rect.width}px`,
        maxHeight: `${maxHeight}px`,
        ...(openUpward
          ? { bottom: `${window.innerHeight - rect.top}px`, borderRadius: '10px 10px 0 0' }
          : { top: `${rect.bottom}px`, borderRadius: '0 0 10px 10px' })
      });
    };

    updatePosition();

    const handleOutside = (e) => {
      if (
        wrapRef.current &&
        !wrapRef.current.contains(e.target) &&
        menuRef.current &&
        !menuRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="admin-remove-menu-wrap">
      <button
        type="button"
        className={`admin-remove-menu-trigger ${open ? 'is-open' : ''}`}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className={`admin-remove-menu-name ${!selected ? 'is-placeholder' : ''}`}>
          {prefixIcon ? <span className="admin-remove-menu-prefix">{prefixIcon}</span> : null}
          {selected ? selected.name : placeholder}
        </span>
        <span className="admin-remove-menu-right">
          {selected ? (
            <span className="admin-remove-menu-role">{selected.roleLabel}</span>
          ) : null}
          <ChevronDown
            size={15}
            strokeWidth={2}
            className={`admin-remove-menu-chevron ${open ? 'is-open' : ''}`}
          />
        </span>
      </button>

      {open && menuStyle && createPortal(
        <div
          ref={menuRef}
          className="admin-remove-menu-popover"
          style={menuStyle}
          role="listbox"
          aria-label="Assign leads to"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`admin-remove-menu-item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="admin-remove-menu-item-name">{opt.name}</span>
                <span className="admin-remove-menu-item-role">{opt.roleLabel}</span>
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </div>
  );
}

function RemoveTeamMemberModal({
  user,
  remainingUsers,
  leadsCount,
  isLoadingLeads,
  isSubmitting,
  onClose,
  onConfirm
}) {
  const [reassignMode, setReassignMode] = useState('unassigned');
  const [singleAssignee, setSingleAssignee] = useState(() => remainingUsers[0]?.name || '');
  const [weightedTargets, setWeightedTargets] = useState(() =>
    remainingUsers.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role || 'member',
      enabled: false,
      weight: 0
    }))
  );
  const [isEvenSplit, setIsEvenSplit] = useState(true);
  const [deleteSecret, setDeleteSecret] = useState('');
  const [showDeleteSecret, setShowDeleteSecret] = useState(false);
  const [deleteSecretError, setDeleteSecretError] = useState('');
  const [reassignError, setReassignError] = useState('');

  const splitAnimRafRef = useRef(null);
  const inputRefs = useRef(new Map());
  const pctWrapRefs = useRef(new Map());
  const shareRefs = useRef(new Map());

  const clearAnimatingClasses = () => {
    pctWrapRefs.current.forEach((el) => el?.classList.remove('is-animating'));
    shareRefs.current.forEach((el) => el?.classList.remove('is-animating'));
  };

  const stopSplitAnimation = () => {
    if (splitAnimRafRef.current) {
      cancelAnimationFrame(splitAnimRafRef.current);
      splitAnimRafRef.current = null;
    }
    clearAnimatingClasses();
  };

  useEffect(() => () => {
    if (splitAnimRafRef.current) {
      cancelAnimationFrame(splitAnimRafRef.current);
    }
  }, []);

  const totalSplitPercent = useMemo(
    () => weightedTargets.reduce((sum, t) => sum + (t.enabled ? Number(t.weight) || 0 : 0), 0),
    [weightedTargets]
  );

  const weightedRecipientsPayload = useMemo(() => {
    if (isEvenSplit) {
      return weightedTargets.filter((t) => t.enabled).map((t) => ({ ...t, weight: 1 }));
    }
    return weightedTargets.filter((t) => t.enabled && Number(t.weight) > 0);
  }, [weightedTargets, isEvenSplit]);

  const weightedCountsPreview = useMemo(() => {
    if (reassignMode !== 'weighted') return [];
    return computeWeightedCounts(leadsCount, weightedRecipientsPayload);
  }, [reassignMode, weightedRecipientsPayload, leadsCount]);

  const isReassignValid = useMemo(() => {
    if (leadsCount === 0 || reassignMode === 'unassigned') return true;
    if (reassignMode === 'single') return Boolean(singleAssignee);
    if (reassignMode === 'weighted') {
      return weightedRecipientsPayload.length > 0 && (isEvenSplit || totalSplitPercent === 100);
    }
    return true;
  }, [leadsCount, reassignMode, singleAssignee, weightedRecipientsPayload.length, isEvenSplit, totalSplitPercent]);

  const handleEqualizeWeights = () => {
    const nextTargets = allocateEvenPercentages(weightedTargets);
    const enabledTargets = nextTargets.filter((t) => t.enabled);

    const fromById = new Map();
    const showDirect = !isEvenSplit && totalSplitPercent !== 100;
    weightedTargets.forEach((t) => {
      if (!t.enabled) return;
      const pct = Number(t.weight) || 0;
      const preview = weightedCountsPreview.find((p) => p.name === t.name);
      const count = showDirect
        ? Math.round((leadsCount * pct) / 100)
        : (preview ? preview.count : 0);
      fromById.set(t.id, { pct, count });
    });

    const evenRecipients = enabledTargets.map((t) => ({ ...t, weight: 1 }));
    const evenCounts = computeWeightedCounts(leadsCount, evenRecipients);
    const toById = new Map();
    enabledTargets.forEach((t) => {
      const targetCount = evenCounts.find((p) => p.name === t.name)?.count ?? 0;
      toById.set(t.id, { pct: Number(t.weight) || 0, count: targetCount });
    });

    setIsEvenSplit(true);
    setWeightedTargets(nextTargets);
    if (reassignError) setReassignError('');

    if (enabledTargets.length < 2 || isReducedMotionActive()) {
      stopSplitAnimation();
      return;
    }

    const hasDiff = enabledTargets.some((t) => {
      const from = fromById.get(t.id);
      const to = toById.get(t.id);
      return from && to && (from.pct !== to.pct || from.count !== to.count);
    });
    if (!hasDiff) return;

    stopSplitAnimation();

    enabledTargets.forEach((t) => {
      pctWrapRefs.current.get(t.id)?.classList.add('is-animating');
      shareRefs.current.get(t.id)?.classList.add('is-animating');
    });

    const duration = 340;
    const startTime = performance.now();

    const step = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);

      enabledTargets.forEach((t) => {
        const from = fromById.get(t.id) || { pct: 0, count: 0 };
        const to = toById.get(t.id) || { pct: 0, count: 0 };
        const pct = Math.round(from.pct + (to.pct - from.pct) * eased);
        const count = Math.round(from.count + (to.count - from.count) * eased);

        const inputEl = inputRefs.current.get(t.id);
        if (inputEl) inputEl.value = String(pct);

        const shareEl = shareRefs.current.get(t.id);
        if (shareEl && !isLoadingLeads) {
          shareEl.textContent = `${count} ${count === 1 ? 'lead' : 'leads'}`;
        }
      });

      if (progress < 1) {
        splitAnimRafRef.current = requestAnimationFrame(step);
      } else {
        splitAnimRafRef.current = null;
        clearAnimatingClasses();
      }
    };

    splitAnimRafRef.current = requestAnimationFrame(step);
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (isLoadingLeads || isSubmitting) return;
    setDeleteSecretError('');
    setReassignError('');

    if (leadsCount > 0) {
      if (reassignMode === 'single' && !singleAssignee) {
        setReassignError('Please select a team member to receive the leads.');
        return;
      }
      if (reassignMode === 'weighted') {
        if (weightedRecipientsPayload.length === 0) {
          setReassignError('Select at least one team member to split leads.');
          return;
        }
        if (!isEvenSplit && totalSplitPercent !== 100) {
          setReassignError(
            totalSplitPercent < 100
              ? `Percentages total ${totalSplitPercent}%. Add ${100 - totalSplitPercent}% more to reach 100%.`
              : `Percentages total ${totalSplitPercent}%. Reduce by ${totalSplitPercent - 100}% to reach 100%.`
          );
          return;
        }
      }
    }

    const trimmedSecret = (deleteSecret || '').trim();
    if (!trimmedSecret) {
      setDeleteSecretError('Please enter your admin password to confirm deletion.');
      return;
    }

    const errResult = await onConfirm({
      reassignMode,
      singleAssignee,
      weightedRecipients: weightedRecipientsPayload,
      adminPassword: trimmedSecret
    });

    if (errResult?.message) {
      if (errResult.field === 'reassign') {
        setReassignError(errResult.message);
      } else {
        setDeleteSecretError(errResult.message);
      }
    }
  };

  const selectedMembers = weightedTargets.filter((t) => t.enabled);
  const availableMembers = weightedTargets.filter((t) => !t.enabled);
  const showDirectPctPreview = !isEvenSplit && totalSplitPercent !== 100;

  return createPortal(
    <div
      className="admin-modal-backdrop"
      onClick={() => {
        if (!isSubmitting) {
          stopSplitAnimation();
          onClose();
        }
      }}
    >
      <div
        className="admin-modal-card admin-modal-delete"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-delete-modal-title"
      >
        <div className="admin-modal-header">
          <div className="admin-modal-title-group">
            <h2 id="admin-delete-modal-title" className="admin-modal-title">
              Remove {user.name}
            </h2>
            {user.email ? (
              <p className="admin-modal-subtitle">{user.email}</p>
            ) : null}
          </div>
          <button
            type="button"
            className="admin-modal-close-btn"
            onClick={() => {
              stopSplitAnimation();
              onClose();
            }}
            aria-label="Close"
            disabled={isSubmitting}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="admin-modal-body">
            <div className="admin-remove-notice">
              Immediately revokes CRM sign-in access. This cannot be undone.
            </div>

            {isLoadingLeads || leadsCount > 0 ? (
              <div className="admin-remove-section">
                <div className="admin-remove-section-head">
                  <span className="admin-remove-section-title">
                    {isLoadingLeads
                      ? 'Reassign leads'
                      : `Reassign ${leadsCount} ${leadsCount === 1 ? 'lead' : 'leads'}`}
                  </span>
                  <span className="admin-remove-section-meta">
                    {isLoadingLeads ? 'Counting leads…' : 'Stages preserved'}
                  </span>
                </div>

                <div className="admin-remove-segmented" role="radiogroup" aria-label="Lead reassignment mode">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={reassignMode === 'unassigned'}
                    className={`admin-remove-seg-btn ${reassignMode === 'unassigned' ? 'is-active' : ''}`}
                    onClick={() => {
                      stopSplitAnimation();
                      setReassignMode('unassigned');
                      if (reassignError) setReassignError('');
                    }}
                    disabled={isSubmitting}
                  >
                    Unassigned
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={reassignMode === 'single'}
                    className={`admin-remove-seg-btn ${reassignMode === 'single' ? 'is-active' : ''}`}
                    onClick={() => {
                      stopSplitAnimation();
                      setReassignMode('single');
                      if (reassignError) setReassignError('');
                    }}
                    disabled={isSubmitting}
                  >
                    Single user
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={reassignMode === 'weighted'}
                    className={`admin-remove-seg-btn ${reassignMode === 'weighted' ? 'is-active' : ''}`}
                    onClick={() => {
                      setReassignMode('weighted');
                      if (reassignError) setReassignError('');
                    }}
                    disabled={isSubmitting}
                  >
                    Split
                  </button>
                </div>

                {reassignMode === 'single' && (
                  <div className="admin-remove-single">
                    <RemoveAssigneeMenu
                      value={singleAssignee}
                      onChange={(val) => setSingleAssignee(val)}
                      disabled={isSubmitting}
                      options={weightedTargets.map((u) => ({
                        value: u.name,
                        name: u.name,
                        roleLabel: u.role === 'admin' ? 'Admin' : 'Member'
                      }))}
                    />
                  </div>
                )}

                {reassignMode === 'weighted' && (
                  <div className="admin-remove-weighted">
                    {selectedMembers.length > 0 && (
                      <>
                        <div className="admin-remove-weighted-head">
                          <span className="admin-remove-sublabel">
                            {selectedMembers.length} {selectedMembers.length === 1 ? 'member' : 'members'}
                          </span>

                          <div className="admin-remove-split-meta">
                            {isEvenSplit || totalSplitPercent === 100 ? (
                              <span className="admin-remove-split-status is-ok">
                                {isEvenSplit && selectedMembers.length >= 2 ? 'Even split · 100%' : '100% allocated'}
                              </span>
                            ) : totalSplitPercent < 100 ? (
                              <span className="admin-remove-split-status is-warn">
                                {100 - totalSplitPercent}% left
                              </span>
                            ) : (
                              <span className="admin-remove-split-status is-over">
                                {totalSplitPercent - 100}% over
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="admin-remove-roster">
                          {selectedMembers.map((member) => {
                            const preview = weightedCountsPreview.find((p) => p.name === member.name);
                            const pctVal = Number(member.weight) || 0;
                            const displayCount = showDirectPctPreview
                              ? Math.round((leadsCount * pctVal) / 100)
                              : (preview ? preview.count : 0);

                            return (
                              <div key={member.id} className="admin-remove-roster-row">
                                <span className="admin-remove-check-name">{member.name}</span>

                                <div className="admin-remove-weight-group">
                                  <div
                                    ref={(el) => {
                                      if (el) pctWrapRefs.current.set(member.id, el);
                                      else pctWrapRefs.current.delete(member.id);
                                    }}
                                    className="admin-remove-pct-wrap"
                                  >
                                    <input
                                      ref={(el) => {
                                        if (el) inputRefs.current.set(member.id, el);
                                        else inputRefs.current.delete(member.id);
                                      }}
                                      type="number"
                                      min="0"
                                      max="100"
                                      step="1"
                                      placeholder="0"
                                      value={member.weight === 0 ? '0' : member.weight}
                                      disabled={isSubmitting}
                                      onChange={(e) => {
                                        stopSplitAnimation();
                                        const raw = e.target.value;
                                        setIsEvenSplit(false);
                                        if (reassignError) setReassignError('');
                                        if (raw === '') {
                                          setWeightedTargets((prev) =>
                                            prev.map((t) => (t.id === member.id ? { ...t, weight: '' } : t))
                                          );
                                          return;
                                        }
                                        const val = Math.min(100, Math.max(0, Math.round(Number(raw) || 0)));
                                        setWeightedTargets((prev) =>
                                          prev.map((t) => (t.id === member.id ? { ...t, weight: val } : t))
                                        );
                                      }}
                                      className="admin-remove-weight-input"
                                      aria-label={`Percentage share for ${member.name}`}
                                    />
                                    <span className="admin-remove-pct-symbol">%</span>
                                  </div>

                                  <span
                                    ref={(el) => {
                                      if (el) shareRefs.current.set(member.id, el);
                                      else shareRefs.current.delete(member.id);
                                    }}
                                    className="admin-remove-share"
                                  >
                                    {isLoadingLeads
                                      ? '—'
                                      : `${displayCount} ${displayCount === 1 ? 'lead' : 'leads'}`}
                                  </span>

                                  <button
                                    type="button"
                                    className="admin-remove-row-x"
                                    onClick={() => {
                                      stopSplitAnimation();
                                      const updated = weightedTargets.map((t) =>
                                        t.id === member.id ? { ...t, enabled: false, weight: 0 } : t
                                      );
                                      const remainingCount = updated.filter((t) => t.enabled).length;
                                      if (remainingCount === 0) {
                                        setIsEvenSplit(true);
                                        setWeightedTargets(updated);
                                      } else if (isEvenSplit) {
                                        setWeightedTargets(allocateEvenPercentages(updated));
                                      } else {
                                        setWeightedTargets(updated);
                                      }
                                    }}
                                    disabled={isSubmitting}
                                    aria-label={`Remove ${member.name}`}
                                  >
                                    <X size={14} strokeWidth={1.8} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {(() => {
                          const showSplitHint = !isEvenSplit && totalSplitPercent !== 100;
                          const showSplitEvenBtn = !isEvenSplit && selectedMembers.length >= 2;
                          const showActionsRow = showSplitHint || showSplitEvenBtn;

                          return (
                            <div
                              className={`admin-remove-split-actions ${showActionsRow ? 'is-visible' : ''}`}
                              aria-hidden={!showActionsRow}
                            >
                              <div className="admin-remove-split-actions-inner">
                                <span
                                  className={`admin-remove-hint-warn ${totalSplitPercent > 100 ? 'is-over' : 'is-under'} ${showSplitHint ? 'is-visible' : ''}`}
                                >
                                  {totalSplitPercent < 100
                                    ? `Total must be 100% — add ${100 - totalSplitPercent}% more`
                                    : totalSplitPercent > 100
                                      ? `Total must be 100% — reduce by ${totalSplitPercent - 100}%`
                                      : ''}
                                </span>

                                {selectedMembers.length >= 2 && (
                                  <button
                                    type="button"
                                    className="admin-remove-equalize-btn"
                                    onClick={handleEqualizeWeights}
                                    disabled={isSubmitting || isEvenSplit}
                                    tabIndex={showSplitEvenBtn ? 0 : -1}
                                  >
                                    Split evenly
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </>
                    )}

                    {availableMembers.length > 0 && (
                      <RemoveAssigneeMenu
                        value=""
                        allowEmpty
                        placeholder="Add member"
                        prefixIcon={<Plus size={14} strokeWidth={2} />}
                        disabled={isSubmitting}
                        onChange={(memberId) => {
                          if (!memberId) return;
                          stopSplitAnimation();
                          if (reassignError) setReassignError('');
                          const nextCount = selectedMembers.length + 1;
                          const remainingPct = Math.max(0, 100 - totalSplitPercent);
                          const updated = weightedTargets.map((t) =>
                            t.id === memberId
                              ? { ...t, enabled: true, weight: remainingPct }
                              : t
                          );
                          if (isEvenSplit || nextCount === 1) {
                            setIsEvenSplit(true);
                            setWeightedTargets(allocateEvenPercentages(updated));
                          } else {
                            setWeightedTargets(updated);
                          }
                        }}
                        options={availableMembers.map((u) => ({
                          value: u.id,
                          name: u.name,
                          roleLabel: u.role === 'admin' ? 'Admin' : 'Member'
                        }))}
                      />
                    )}
                  </div>
                )}

                {reassignError && (
                  <span className="admin-remove-error">{reassignError}</span>
                )}
              </div>
            ) : (
              <div className="admin-remove-empty-row">
                <span>No leads assigned to {user.name}.</span>
              </div>
            )}

            <div className="admin-password-field">
              <label htmlFor="delete-secret-input" className="admin-field-label">
                Admin password
              </label>
              <div className="admin-password-input-wrap">
                <input
                  id="delete-secret-input"
                  type={showDeleteSecret ? 'text' : 'password'}
                  autoFocus
                  placeholder="Enter your password"
                  value={deleteSecret}
                  onChange={(e) => {
                    setDeleteSecret(e.target.value);
                    if (deleteSecretError) setDeleteSecretError('');
                  }}
                  className={`admin-field-input admin-password-input ${deleteSecretError ? 'has-error' : ''}`}
                  disabled={isSubmitting}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="admin-password-toggle-btn"
                  onClick={() => setShowDeleteSecret((prev) => !prev)}
                  aria-label={showDeleteSecret ? 'Hide password' : 'Show password'}
                  data-tooltip={showDeleteSecret ? 'Hide password' : 'Show password'}
                  data-tooltip-pos="right-edge"
                >
                  {showDeleteSecret ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                </button>
              </div>
              {deleteSecretError ? (
                <span className="admin-remove-error">{deleteSecretError}</span>
              ) : (
                <span className="admin-field-helper">
                  Confirm with your account password to remove this member.
                </span>
              )}
            </div>
          </div>

          <div className="admin-modal-footer">
            <button
              type="button"
              className="btn-minimal"
              onClick={() => {
                stopSplitAnimation();
                onClose();
              }}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-danger-confirm"
              disabled={isSubmitting || isLoadingLeads || !deleteSecret || !isReassignValid}
            >
              {isSubmitting ? 'Removing...' : 'Remove member'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

function SetPasswordModal({ user, isSubmitting, onClose, onSubmit }) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const isReset = Boolean(user.password_hash);
  const canSubmit = !isSubmitting && password.trim().length >= 6;

  const handleGenerate = () => {
    const gen = generateHumanPassword(user?.name || '');
    setPassword(gen);
    setShowPassword(true);
    if (error) setError('');
    setCopied(false);
  };

  const handleCopy = () => {
    if (!password) return;
    try {
      navigator.clipboard.writeText(password);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError('');

    const val = validatePasswordStrength(password);
    if (!val.isValid) {
      setError(val.message);
      return;
    }

    const errMsg = await onSubmit(password.trim());
    if (errMsg) setError(errMsg);
  };

  return createPortal(
    <div
      className="admin-modal-backdrop"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="admin-modal-card admin-modal-password"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-password-modal-title"
      >
        <div className="admin-modal-header">
          <div className="admin-modal-title-group">
            <h2 id="admin-password-modal-title" className="admin-modal-title">
              {isReset ? `Reset password for ${user.name}` : `Set password for ${user.name}`}
            </h2>
            {user.email ? (
              <p className="admin-modal-subtitle">{user.email}</p>
            ) : null}
          </div>
          <button
            type="button"
            className="admin-modal-close-btn"
            onClick={onClose}
            aria-label="Close"
            disabled={isSubmitting}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="admin-modal-body">
            <div className="admin-pwd-notice">
              They can sign in with this password immediately.
            </div>

            <div className="admin-password-field">
              <label className="admin-field-label" htmlFor="admin-new-password">
                New password
              </label>

              <div className="admin-password-input-wrap">
                <input
                  id="admin-new-password"
                  type={showPassword ? 'text' : 'password'}
                  className={`admin-field-input admin-password-input ${error ? 'has-error' : ''}`}
                  placeholder="Enter new password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                    if (copied) setCopied(false);
                  }}
                  autoFocus
                  disabled={isSubmitting}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  className="admin-password-toggle-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  data-tooltip={showPassword ? 'Hide password' : 'Show password'}
                  data-tooltip-pos="right-edge"
                >
                  {showPassword ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                </button>
              </div>

              <div className="admin-pwd-generator-row">
                {error ? (
                  <span className="admin-remove-error">{error}</span>
                ) : (
                  <span className="admin-field-helper">At least 6 characters.</span>
                )}

                <div className="admin-pwd-actions">
                  {password ? (
                    <button
                      type="button"
                      className="admin-pwd-action-btn"
                      onClick={handleCopy}
                      disabled={isSubmitting}
                    >
                      {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={1.75} />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    className="admin-pwd-action-btn"
                    onClick={handleGenerate}
                    disabled={isSubmitting}
                  >
                    <KeyRound size={13} strokeWidth={1.75} />
                    <span>Generate</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="admin-modal-footer">
            <button
              type="button"
              className="btn-minimal"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-minimal-save"
              disabled={!canSubmit}
            >
              {isSubmitting ? 'Saving...' : isReset ? 'Update password' : 'Set password'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

export default function AdminUsersView({
  currentUser,
  onLogout,
  onNavigateToBilling,
  onCurrentUserUpdated,
  tourDemoData = null
}) {
  const isTourDemo = Boolean(tourDemoData);
  const [companyMeta, setCompanyMeta] = useState(() =>
    isTourDemo ? tourDemoData?.company || null : getActiveCompany()
  );
  const effectiveCompany = companyMeta || getActiveCompany();
  const callerCanManageBilling = canUserManageBilling(currentUser, effectiveCompany);
  const callerIsAdmin = currentUser?.role === 'admin';
  const availableRoleOptions = callerIsAdmin
    ? ROLE_OPTIONS
    : ROLE_OPTIONS.filter((opt) => opt.value !== 'admin');
  const [users, setUsers] = useState(() => {
    if (isTourDemo && Array.isArray(tourDemoData?.adminDemo?.users)) {
      return tourDemoData.adminDemo.users;
    }
    const parsed = readTenantCache('crm_cached_users', []);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
  });
  const [salesPipelines, setSalesPipelines] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.pipelinesList)
      ? tourDemoData.pipelinesList.filter((p) => p.pipeline_type !== 'cold')
      : []
  );
  const [isLoading, setIsLoading] = useState(() => !isTourDemo);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMobileUser, setActiveMobileUser] = useState(null);

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);

  // Inline permissions editor state
  const [expandedPermissionsUserId, setExpandedPermissionsUserId] = useState(null);
  const [editingPermissionsUser, setEditingPermissionsUser] = useState(null);
  const [inlineOpenSettled, setInlineOpenSettled] = useState(false);
  const [isSavingPermissions, setIsSavingPermissions] = useState(false);

  // Add User Form state
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState('member');
  const [addPerms, setAddPerms] = useState(DEFAULT_MEMBER_PERMISSIONS);
  const [createdInviteInfo, setCreatedInviteInfo] = useState(null);
  const [copiedTempPwd, setCopiedTempPwd] = useState(false);

  // Set / Reset Password state (input state isolated in SetPasswordModal)
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Delete User Confirmation & Lead Reassignment state (local modal UI lives inside RemoveTeamMemberModal)
  const [userLeadsToReassign, setUserLeadsToReassign] = useState([]);
  const [isLoadingUserLeads, setIsLoadingUserLeads] = useState(false);
  const deleteLeadsReqIdRef = useRef(0);

  // Native back button handling for modals & mobile sheet
  useEffect(() => {
    if (activeMobileUser) {
      return registerBackHandler(() => {
        setActiveMobileUser(null);
        return true;
      });
    }
  }, [activeMobileUser]);

  useEffect(() => {
    if (isAddModalOpen) {
      return registerBackHandler(() => {
        setIsAddModalOpen(false);
        return true;
      });
    }
  }, [isAddModalOpen]);


  useEffect(() => {
    if (isPasswordModalOpen) {
      return registerBackHandler(() => {
        setIsPasswordModalOpen(false);
        return true;
      });
    }
  }, [isPasswordModalOpen]);

  useEffect(() => {
    if (isDeleteModalOpen) {
      return registerBackHandler(() => {
        setIsDeleteModalOpen(false);
        return true;
      });
    }
  }, [isDeleteModalOpen]);

  // Fetch users & setup realtime
  const activeCompanyId = getActiveCompanyId() || currentUser?.company_id || null;

  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) {
      setIsLoading(false);
      return;
    }

    const fetchUsers = async () => {
      try {
        setIsLoading(true);
        const { data, error } = await supabase
          .from('crm_users')
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: true });

        if (isMounted && !error) {
          setUsers(data || []);
          try {
            // Strip raw password hashes and unused auth columns from localStorage cache
            const safeCache = (data || []).map(({ password_hash, pin: _pin, ...u }) => ({
              ...u,
              has_password: Boolean(password_hash)
            }));
            writeTenantCache('crm_cached_users', safeCache, companyId);
          } catch (e) {}
        }

        const snap = await fetchCompanyBillingSnapshot(companyId);
        if (isMounted && snap?.company) {
          setCompanyMeta(snap.company);
        }

        const { data: pipesData } = await supabase
          .from('pipelines')
          .select('id, name, pipeline_type, track_revenue')
          .eq('company_id', companyId)
          .order('is_default', { ascending: false });
        if (isMounted && Array.isArray(pipesData)) {
          setSalesPipelines(pipesData.filter((p) => p.pipeline_type !== 'cold'));
        }
      } catch (err) {
        console.warn('Could not fetch crm_users from Supabase:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    fetchUsers();

    const channel = supabase
      .channel('crm_users-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'crm_users', filter: `company_id=eq.${companyId}` },
        (payload) => {
          if (!isMounted) return;
          if (payload.eventType === 'INSERT') {
            setUsers((prev) => {
              if (prev.some((u) => u.id === payload.new.id)) return prev;
              return [...prev, payload.new];
            });
          } else if (payload.eventType === 'DELETE') {
            setUsers((prev) => prev.filter((u) => u.id !== payload.old.id));
            if (
              currentUser &&
              currentUser.id === payload.old.id &&
              typeof onLogout === 'function'
            ) {
              onLogout();
            }
          } else if (payload.eventType === 'UPDATE') {
            setUsers((prev) =>
              prev.map((u) => (u.id === payload.new.id ? payload.new : u))
            );
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [isTourDemo, activeCompanyId]);

  // Expand/collapse demo inline Permissions Editor automatically during the Guided Tour
  useEffect(() => {
    if (!isTourDemo) return undefined;
    const handleTourStep = (e) => {
      const { active, stepId } = e?.detail || {};
      if (active && stepId === 'admin-users-permissions') {
        const target = users.find((u) => u.role !== 'admin') || users[0] || null;
        if (target) {
          setExpandedPermissionsUserId(target.id);
          setEditingPermissionsUser({
            ...target,
            permissions: normalizePermissions(target.permissions, target.role)
          });
          setInlineOpenSettled(true);
        }
      } else {
        setExpandedPermissionsUserId(null);
        setEditingPermissionsUser(null);
      }
    };
    window.addEventListener('crm-tour-step-change', handleTourStep);
    return () => window.removeEventListener('crm-tour-step-change', handleTourStep);
  }, [isTourDemo, users]);

  // Sync users to localStorage cache (sanitized)
  useEffect(() => {
    if (isTourDemo) return;
    if (users && users.length > 0 && activeCompanyId) {
      try {
        const safeCache = users.map(({ password_hash, pin: _pin, ...u }) => ({
          ...u,
          has_password: Boolean(password_hash)
        }));
        writeTenantCache('crm_cached_users', safeCache, activeCompanyId);
      } catch (e) {}
    }
  }, [users, activeCompanyId]);

  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return users;
    const q = searchQuery.toLowerCase();
    return users.filter(
      (u) =>
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q)
    );
  }, [users, searchQuery]);

  // Handle Add User (automated human temporary password + invitation dispatch)
  const handleAddUser = async (e) => {
    e.preventDefault();
    setFormError('');

    const trimmedName = addName.trim();
    const trimmedEmail = addEmail.trim().toLowerCase();

    if (!trimmedName || !trimmedEmail) {
      setFormError('Please enter user name and work email.');
      return;
    }

    if (!trimmedEmail.includes('@') || !trimmedEmail.includes('.')) {
      setFormError('Please enter a valid work email address.');
      return;
    }

    if (users.some((u) => u.email?.toLowerCase() === trimmedEmail)) {
      setFormError('A user with this email address already exists.');
      return;
    }

    const effectiveCompany = companyMeta || getActiveCompany();
    const companyId = effectiveCompany?.id || activeCompanyId;
    if (!companyId) {
      setFormError('Workspace context missing. Please sign in again.');
      return;
    }

    setIsSubmitting(true);

    try {
      // Generate human-friendly temporary initial password based on name (e.g. "Rahul@4892")
      const tempPassword = generateHumanPassword(trimmedName);
      const passwordHash = await hashPassword(tempPassword);

      const userPayload = {
        company_id: companyId,
        name: trimmedName,
        email: trimmedEmail,
        password_hash: passwordHash,
        password_updated_at: new Date().toISOString(),
        must_change_password: true, // Forces permanent password setup on first login
        role: addRole,
        permissions: addPerms
      };

      // Insert to Supabase BEFORE closing modal or emailing credentials (enforces Postgres seat trigger & global email uniqueness)
      const { data, error } = await supabase
        .from('crm_users')
        .insert([userPayload])
        .select()
        .single();

      if (error || !data) {
        const msg = String(error?.message || '');
        const code = String(error?.code || '');
        if (/23505|duplicate|unique/i.test(`${code} ${msg}`)) {
          setFormError('This work email is already registered on simplecrm.');
        } else {
          setFormError(msg || 'Could not add team member. Please try again.');
        }
        return;
      }

      setUsers((prev) => (prev.some((u) => u.id === data.id) ? prev : [...prev, data]));
      setIsAddModalOpen(false);
      setAddName('');
      setAddEmail('');
      setAddRole('member');
      setAddPerms(DEFAULT_MEMBER_PERMISSIONS);

      // Dynamically sync Razorpay Subscription seat quantity if Autopay is active
      if (activeCompanyId) {
        syncSubscriptionSeats(activeCompanyId);
      }

      // Dispatch automated Welcome & Invite Email via Resend only after persisted
      const inviteRes = await sendUserInviteEmail({
        name: trimmedName,
        email: trimmedEmail,
        tempPassword,
        role: addRole
      });

      // Display invitation confirmation dialog with copy fallback
      setCreatedInviteInfo({
        name: trimmedName,
        email: trimmedEmail,
        tempPassword,
        emailSent: inviteRes.emailSent,
        reason: inviteRes.reason
      });
      setCopiedTempPwd(false);
    } catch (err) {
      setFormError(err?.message || 'Unexpected error while creating team member.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Set / Reset Password
  const handleSetPassword = async (password) => {
    if (!selectedUser) return null;

    setIsSubmitting(true);
    const updatedUserId = selectedUser.id;

    try {
      const res = await setUserPassword(updatedUserId, password);
      if (!res.success) {
        return res.error || 'Failed to update password.';
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === updatedUserId
            ? {
                ...u,
                password_hash: res.user.password_hash ?? (res.user.is_secured ? 'secured' : null),
                is_secured: Boolean(res.user.is_secured || res.user.password_hash),
                password_updated_at: res.user.password_updated_at
              }
            : u
        )
      );
      setIsPasswordModalOpen(false);
      return null;
    } catch (err) {
      console.warn('Error updating password:', err);
      return 'Failed to update password.';
    } finally {
      setIsSubmitting(false);
    }
  };

  const prefersReducedMotion = () => isReducedMotionActive();

  const openPermissionsEditor = (user, { toggle = true } = {}) => {
    if (toggle && expandedPermissionsUserId === user.id) {
      closePermissionsEditor();
      return;
    }
    const p = normalizePermissions(user);
    setFormError('');
    setInlineOpenSettled(prefersReducedMotion());
    setEditingPermissionsUser({
      ...user,
      role: user.role || 'member',
      permissions: p,
      incentive_percent:
        user.incentive_percent !== null && user.incentive_percent !== undefined
          ? String(user.incentive_percent)
          : '0',
      incentive_rates:
        user.incentive_rates && typeof user.incentive_rates === 'object'
          ? { ...user.incentive_rates }
          : {}
    });
    setExpandedPermissionsUserId(user.id);
  };

  const closePermissionsEditor = () => {
    setInlineOpenSettled(false);
    setExpandedPermissionsUserId(null);
    if (prefersReducedMotion()) {
      setEditingPermissionsUser(null);
      setFormError('');
    }
  };

  const handleInlinePermissionsTransitionEnd = (e, userId) => {
    if (e.target !== e.currentTarget || e.propertyName !== 'grid-template-rows') return;
    if (expandedPermissionsUserId === userId) {
      setInlineOpenSettled(true);
    } else if (expandedPermissionsUserId === null && editingPermissionsUser?.id === userId) {
      setEditingPermissionsUser(null);
      setFormError('');
    }
  };

  // Handle Edit Permissions
  const handleUpdatePermissions = async (e) => {
    e.preventDefault();
    if (!editingPermissionsUser) return;

    setFormError('');
    setIsSavingPermissions(true);
    const updatedUserId = editingPermissionsUser.id;
    const updatedPerms = editingPermissionsUser.permissions;
    const updatedRole = editingPermissionsUser.role;

    try {
      const companyId = activeCompanyId || currentUser?.company_id;
      if (!companyId) throw new Error('No active workspace selected.');

      const originalUser = users.find((u) => u.id === updatedUserId);
      const otherAdminsCount = users.filter((u) => u.id !== updatedUserId && u.role === 'admin').length;
      if (originalUser?.role === 'admin' && updatedRole !== 'admin') {
        if (isWorkspaceBillingOwner(originalUser, effectiveCompany)) {
          setFormError('Workspace owner must remain an administrator.');
          return;
        }
        if (otherAdminsCount === 0) {
          setFormError('At least one administrator must remain in the workspace.');
          return;
        }
      }
      const hadBilling = canUserManageBilling(originalUser, effectiveCompany);
      const willHaveBilling = Boolean(updatedPerms?.admin?.manage_billing);
      const otherBillingCount = users.filter(
        (u) => u.id !== updatedUserId && canUserManageBilling(u, effectiveCompany)
      ).length;
      if (hadBilling && !willHaveBilling && otherBillingCount === 0) {
        setFormError('At least one user in the workspace must retain billing access.');
        return;
      }

      const parsedPercent = Math.max(0, Math.min(100, Number(editingPermissionsUser.incentive_percent) || 0));
      const cleanRates = {};
      if (editingPermissionsUser.incentive_rates && typeof editingPermissionsUser.incentive_rates === 'object') {
        Object.entries(editingPermissionsUser.incentive_rates).forEach(([k, v]) => {
          if (v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v))) {
            cleanRates[k] = Math.max(0, Math.min(100, Number(v)));
          }
        });
      }

      let { error } = await supabase
        .from('crm_users')
        .update({
          permissions: updatedPerms,
          role: updatedRole,
          incentive_percent: parsedPercent,
          incentive_rates: cleanRates
        })
        .eq('id', updatedUserId)
        .eq('company_id', companyId);

      // Graceful fallback if the incentive migration hasn't been applied yet
      if (error && /column|schema cache|does not exist/i.test(String(error.message || ''))) {
        const retry = await supabase
          .from('crm_users')
          .update({ permissions: updatedPerms, role: updatedRole })
          .eq('id', updatedUserId)
          .eq('company_id', companyId);
        error = retry.error;
      }

      if (error) {
        setFormError(error.message || 'Could not update user permissions.');
        return;
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === updatedUserId
            ? {
                ...u,
                permissions: updatedPerms,
                role: updatedRole,
                incentive_percent: parsedPercent,
                incentive_rates: cleanRates
              }
            : u
        )
      );

      if (updatedUserId === currentUser?.id && typeof onCurrentUserUpdated === 'function') {
        onCurrentUserUpdated({
          permissions: updatedPerms,
          role: updatedRole,
          incentive_percent: parsedPercent,
          incentive_rates: cleanRates
        });
      }

      closePermissionsEditor();
    } catch (err) {
      console.warn('Error updating permissions:', err);
      setFormError(err?.message || 'Could not update user permissions.');
    } finally {
      setIsSavingPermissions(false);
    }
  };

  // Trigger Delete Confirmation Modal
  const handlePromptDelete = async (user) => {
    if (users.length <= 1) {
      alert('Cannot delete the last remaining user.');
      return;
    }
    if (isWorkspaceBillingOwner(user, effectiveCompany)) {
      alert('The workspace owner account cannot be deleted.');
      return;
    }
    if (user.role === 'admin' && users.filter((u) => u.id !== user.id && u.role === 'admin').length === 0) {
      alert('At least one administrator must remain in the workspace.');
      return;
    }
    if (
      canUserManageBilling(user, effectiveCompany) &&
      users.filter((u) => u.id !== user.id && canUserManageBilling(u, effectiveCompany)).length === 0
    ) {
      alert('At least one user in the workspace must retain billing access.');
      return;
    }

    const reqId = ++deleteLeadsReqIdRef.current;

    setUserToDelete(user);
    setUserLeadsToReassign([]);
    setIsLoadingUserLeads(true);
    setIsDeleteModalOpen(true);

    try {
      if (activeCompanyId) {
        const escapeIlike = (val) =>
          String(val || '')
            .replace(/\\/g, '\\\\')
            .replace(/%/g, '\\%')
            .replace(/_/g, '\\_')
            .replace(/"/g, '\\"');

        const rawName = String(user.name || '').trim();
        const matchTerms = [
          ...new Set(
            [
              rawName,
              rawName.split(/\s+/)[0] || '',
              String(user.email || '').trim(),
              String(user.id || '').trim()
            ].filter(Boolean)
          )
        ];
        const orFilter = matchTerms
          .map((term) => `assigned_to.ilike."${escapeIlike(term)}"`)
          .join(',');

        const matched = [];
        const PAGE_SIZE = 1000;
        let from = 0;

        while (true) {
          let query = supabase
            .from('leads')
            .select('id, name, stage, assigned_to, custom_fields')
            .eq('company_id', activeCompanyId)
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

          if (orFilter) query = query.or(orFilter);

          const { data, error } = await query;
          if (reqId !== deleteLeadsReqIdRef.current) return;
          if (error) {
            console.warn('Could not load leads for user deletion:', error);
            break;
          }
          if (!Array.isArray(data) || data.length === 0) break;

          for (const lead of data) {
            if (isLeadAssignedToUser(lead, user)) {
              matched.push(lead);
            }
          }

          if (data.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
        }

        if (reqId === deleteLeadsReqIdRef.current) {
          setUserLeadsToReassign(matched);
        }
      }
    } catch (err) {
      console.warn('Could not load leads for user deletion:', err);
    } finally {
      if (reqId === deleteLeadsReqIdRef.current) {
        setIsLoadingUserLeads(false);
      }
    }
  };

  const handleCloseDeleteModal = () => {
    if (isSubmitting) return;
    deleteLeadsReqIdRef.current += 1;
    setIsDeleteModalOpen(false);
    setUserToDelete(null);
    setUserLeadsToReassign([]);
    setIsLoadingUserLeads(false);
  };

  const remainingUsersForDelete = useMemo(
    () => (userToDelete ? users.filter((u) => u.id !== userToDelete.id) : []),
    [users, userToDelete]
  );

  // Perform Delete after user confirmation (called by isolated RemoveTeamMemberModal)
  const handleConfirmDelete = async ({
    reassignMode,
    singleAssignee,
    weightedRecipients,
    adminPassword
  }) => {
    if (!userToDelete || isLoadingUserLeads) return null;

    // Active logged-in administrator credential check
    const activeAdmin = users.find(
      (u) =>
        (currentUser?.id && u.id === currentUser.id) ||
        (currentUser?.email && u.email?.toLowerCase() === currentUser.email?.toLowerCase())
    ) || currentUser;

    const trimmedSecret = (adminPassword || '').trim();
    if (!trimmedSecret) {
      return { field: 'password', message: 'Please enter your admin password to confirm deletion.' };
    }

    const adminEmail = currentUser?.email || activeAdmin?.email;
    const authCheck = await verifyUserCredentials(adminEmail, trimmedSecret, { attachSession: false });
    if (!authCheck.success) {
      return { field: 'password', message: 'Incorrect credentials. Please enter your valid admin password.' };
    }

    const userId = userToDelete.id;
    const targetUser = userToDelete;

    setIsSubmitting(true);

    try {
      if (!activeCompanyId) throw new Error('No active workspace selected.');

      // 1. Reassign or unassign leads first (strictly preserving their pipeline stage/column)
      if (userLeadsToReassign.length > 0) {
        await reassignUserLeads({
          supabase,
          companyId: activeCompanyId,
          leads: userLeadsToReassign,
          mode: reassignMode,
          previousAssigneeName: targetUser.name,
          singleAssignee,
          weightedRecipients
        });
      }

      // 2. Delete the user record from crm_users
      const { error } = await supabase
        .from('crm_users')
        .delete()
        .eq('id', userId)
        .eq('company_id', activeCompanyId);
      if (error) {
        throw new Error(error.message || 'Could not delete user in Supabase.');
      }

      // 3. Remove deleted user from pipeline & routing distribution rules so stale names never get assigned
      try {
        const matchDeleted = (entry) => {
          if (!entry) return false;
          if (entry.id && String(entry.id) === String(userId)) return true;
          if (targetUser.email && entry.email && String(entry.email).trim().toLowerCase() === String(targetUser.email).trim().toLowerCase()) return true;
          if (targetUser.name && entry.name && String(entry.name).trim().toLowerCase() === String(targetUser.name).trim().toLowerCase()) return true;
          return false;
        };
        const isDeletedName = (val) => {
          const v = String(val || '').trim().toLowerCase();
          return Boolean(
            v &&
              ((targetUser.name && v === String(targetUser.name).trim().toLowerCase()) ||
                (targetUser.email && v === String(targetUser.email).trim().toLowerCase()))
          );
        };

        const [{ data: companyPipes }, { data: companyRouting }, { data: companyForms }] = await Promise.all([
          supabase.from('pipelines').select('id, lead_distribution').eq('company_id', activeCompanyId),
          supabase.from('lead_routing_config').select('id, default_assignee, user_rules').eq('company_id', activeCompanyId).limit(1).maybeSingle(),
          supabase.from('connected_forms').select('id, assigned_to, user_rules').eq('company_id', activeCompanyId)
        ]);

        if (Array.isArray(companyPipes)) {
          for (const pipe of companyPipes) {
            const dist = pipe?.lead_distribution;
            if (!dist || typeof dist !== 'object') continue;
            const origRules = Array.isArray(dist.user_rules) ? dist.user_rules : [];
            const nextRules = origRules.filter((r) => !matchDeleted(r));
            const nextDefault = isDeletedName(dist.default_assignee) ? 'unassigned' : dist.default_assignee;
            if (nextRules.length !== origRules.length || nextDefault !== dist.default_assignee) {
              await supabase
                .from('pipelines')
                .update({
                  lead_distribution: { ...dist, default_assignee: nextDefault, user_rules: nextRules },
                  updated_at: new Date().toISOString()
                })
                .eq('id', pipe.id)
                .eq('company_id', activeCompanyId);
            }
          }
        }

        if (companyRouting?.id) {
          const origRules = Array.isArray(companyRouting.user_rules) ? companyRouting.user_rules : [];
          const nextRules = origRules.filter((r) => !matchDeleted(r));
          const nextDefault = isDeletedName(companyRouting.default_assignee) ? 'unassigned' : companyRouting.default_assignee;
          if (nextRules.length !== origRules.length || nextDefault !== companyRouting.default_assignee) {
            await supabase
              .from('lead_routing_config')
              .update({
                default_assignee: nextDefault,
                user_rules: nextRules,
                updated_at: new Date().toISOString()
              })
              .eq('id', companyRouting.id)
              .eq('company_id', activeCompanyId);
          }
        }

        if (Array.isArray(companyForms)) {
          for (const cf of companyForms) {
            const origRules = Array.isArray(cf.user_rules) ? cf.user_rules : [];
            const nextRules = origRules.filter((r) => !matchDeleted(r));
            const nextAssigned = isDeletedName(cf.assigned_to) ? null : cf.assigned_to;
            if (nextRules.length !== origRules.length || nextAssigned !== cf.assigned_to) {
              await supabase
                .from('connected_forms')
                .update({
                  assigned_to: nextAssigned,
                  user_rules: nextRules,
                  updated_at: new Date().toISOString()
                })
                .eq('id', cf.id)
                .eq('company_id', activeCompanyId);
            }
          }
        }
      } catch (pruneErr) {
        console.warn('Could not prune deleted user from routing rules:', pruneErr);
      }

      // Dynamically sync Razorpay Subscription seat quantity if Autopay is active
      syncSubscriptionSeats(activeCompanyId);

      setUsers((prev) => prev.filter((u) => u.id !== userId));
      setIsDeleteModalOpen(false);
      setUserToDelete(null);
      setUserLeadsToReassign([]);
    } catch (err) {
      console.warn('Error deleting user:', err);
      setIsSubmitting(false);
      return { field: 'password', message: err?.message || 'Could not complete user deletion.' };
    } finally {
      setIsSubmitting(false);
    }

    // If the deleted user is the currently logged in user, logout immediately
    if (
      currentUser &&
      (currentUser.id === userId ||
        (targetUser &&
          currentUser.email?.toLowerCase() === targetUser.email?.toLowerCase()))
    ) {
      if (typeof onLogout === 'function') {
        onLogout();
      }
    }

    return null;
  };

  return (
    <div className="admin-view-container">
      <div className="admin-view-inner">
        <div className="admin-master-header" data-tour="admin-users-header">
          <div className="admin-actions-group">
            <div className="admin-search-wrapper">
              <Search size={15} strokeWidth={1.75} className="admin-search-icon" />
              <input
                type="text"
                className="admin-search-input"
                placeholder="Search users"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search users"
              />
            </div>

            <button
              type="button"
              className="admin-add-user-btn"
              data-tooltip="Invite a new team member"
              data-tooltip-pos="right-edge"
              onClick={() => {
                setFormError('');
                setAddRole('member');
                setAddPerms({
                  ...DEFAULT_MEMBER_PERMISSIONS,
                  analytics: { ...DEFAULT_MEMBER_PERMISSIONS.analytics, include_in_leaderboard: true }
                });
                setIsAddModalOpen(true);
              }}
            >
              <Plus size={15} strokeWidth={2} />
              <span>Add user</span>
            </button>
          </div>
        </div>

        <div className="admin-users-panel" data-tour="admin-users-list">
          <div className="admin-list-head" aria-hidden="true">
            <span className="admin-list-head-cell">Member</span>
            <span className="admin-list-head-cell">Access</span>
            <span className="admin-list-head-cell admin-list-head-cell-actions">Actions</span>
          </div>

          <div className="admin-users-numbered-list">
            {isLoading ? (
              [1, 2, 3, 4].map((i) => (
                <div key={i} className="admin-user-row-wrap" style={{ pointerEvents: 'none' }}>
                  <div className="admin-user-numbered-item">
                    <div className="admin-user-details-col">
                      <div className="admin-user-main">
                        <Skeleton width="36px" height="36px" borderRadius="10px" />
                        <div className="admin-user-text" style={{ width: '100%' }}>
                          <Skeleton width={i === 1 ? '150px' : i === 2 ? '180px' : i === 3 ? '130px' : '160px'} height="15px" borderRadius="4px" />
                          <Skeleton width={i === 1 ? '200px' : i === 2 ? '230px' : i === 3 ? '170px' : '210px'} height="12px" borderRadius="3px" style={{ marginTop: 6 }} />
                        </div>
                      </div>
                    </div>
                    <div className="admin-col-perm">
                      <Skeleton width="170px" height="14px" borderRadius="4px" />
                    </div>
                    <div className="admin-col-actions" style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                      <Skeleton width="32px" height="32px" borderRadius="8px" />
                      <Skeleton width="32px" height="32px" borderRadius="8px" />
                      <Skeleton width="32px" height="32px" borderRadius="8px" />
                    </div>
                    <ChevronRight size={18} strokeWidth={1.75} className="admin-mobile-chevron" />
                  </div>
                </div>
              ))
            ) : filteredUsers.length > 0 ? (
              filteredUsers.map((user) => {
                const p = normalizePermissions(user);
                const userHasBilling = canUserManageBilling(user, effectiveCompany);
                const userIsOwner = isWorkspaceBillingOwner(user, effectiveCompany);
                const isLastAdmin = user.role === 'admin' && users.filter((u) => u.id !== user.id && u.role === 'admin').length === 0;
                const isLastBilling =
                  userHasBilling &&
                  users.filter((u) => u.id !== user.id && canUserManageBilling(u, effectiveCompany)).length === 0;
                const deleteDisabled = userIsOwner || isLastAdmin || isLastBilling;
                const deleteTooltip = userIsOwner
                  ? 'Workspace owner cannot be deleted'
                  : isLastAdmin
                    ? 'At least one administrator must remain'
                    : isLastBilling
                      ? 'At least one user must retain billing access'
                      : 'Delete user';
                const canEditRow = callerIsAdmin || user.role !== 'admin';
                const canResetPassword = callerIsAdmin || user.id === currentUser?.id;
                const activeModules = [
                  p.leads.view && `Leads (${p.leads.scope === 'all' ? 'All' : 'Assigned'})`,
                  p.pipeline.view && 'Pipeline',
                  p.dashboard.view && `Dashboard (${p.dashboard.scope === 'all' ? 'All' : 'Assigned'})`,
                  p.analytics?.view !== false && `Analytics (${p.analytics?.scope === 'all' ? 'All' : 'Assigned'})`,
                  (p.admin.manage_users || p.admin.manage_routing || p.admin.manage_meta || p.admin.view_ad_budget) && 'Admin',
                  userHasBilling && 'Billing'
                ].filter(Boolean);

                const displayName = (user.name || '').trim() || 'Unnamed user';
                const initials = displayName
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((part) => part[0]?.toUpperCase() || '')
                  .join('') || 'U';

                const accessLabel = user.role === 'admin'
                  ? (userHasBilling ? 'Admin + Billing' : 'Admin access')
                  : (userHasBilling ? 'Custom access · Billing' : 'Custom access');

                const isPermissionsExpanded = expandedPermissionsUserId === user.id;
                const isEditingThisUser = editingPermissionsUser?.id === user.id;

                return (
                  <div key={user.id} className={`admin-user-row-wrap ${isPermissionsExpanded ? 'is-expanded' : ''}`}>
                    <div
                      className="admin-user-numbered-item"
                      onClick={() => {
                        if (typeof window !== 'undefined' && window.innerWidth > 900) return;
                        haptic.light();
                        setActiveMobileUser(user);
                      }}
                    >
                      <div className="admin-user-details-col">
                        <div className="admin-user-main">
                          <div className="admin-user-avatar" aria-hidden="true">{initials}</div>
                          <div className="admin-user-text">
                            <div className="admin-user-name-row">
                              <span className="admin-user-title">{displayName}</span>
                            </div>
                            <span className="admin-user-subtext">{user.email || 'No email'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="admin-col-perm">
                        {user.role === 'admin' ? (
                          <span className="admin-access-primary">{accessLabel}</span>
                        ) : (
                          <button
                            type="button"
                            className="admin-access-primary admin-access-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!canEditRow) return;
                              openPermissionsEditor(user);
                            }}
                            data-tooltip={activeModules.length > 0 ? activeModules.join(' · ') : 'Restricted access'}
                          >
                            {accessLabel}
                          </button>
                        )}
                      </div>

                      <div className="admin-col-actions">
                        <div className="admin-action-icons-cluster">
                          {canResetPassword && (
                            <button
                              type="button"
                              className="btn-admin-action"
                              data-tooltip={user.password_hash ? 'Reset password' : 'Set password'}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedUser(user);
                                setFormError('');
                                setIsPasswordModalOpen(true);
                              }}
                              aria-label="Set or reset password"
                            >
                              <KeyRound size={15} strokeWidth={1.75} />
                            </button>
                          )}

                          {canEditRow && (
                            <button
                              type="button"
                              className={`btn-admin-action ${isPermissionsExpanded ? 'is-active' : ''}`}
                              data-tooltip={isPermissionsExpanded ? 'Close permissions' : 'Edit permissions'}
                              onClick={(e) => {
                                e.stopPropagation();
                                openPermissionsEditor(user);
                              }}
                              aria-label="Edit permissions"
                              aria-expanded={isPermissionsExpanded ? 'true' : 'false'}
                            >
                              <Sliders size={15} strokeWidth={1.75} />
                            </button>
                          )}

                          {users.length > 1 && callerIsAdmin && (
                            <button
                              type="button"
                              className="btn-admin-action danger"
                              data-tooltip={deleteTooltip}
                              data-tooltip-pos="right-edge"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (deleteDisabled) return;
                                handlePromptDelete(user);
                              }}
                              aria-label={deleteTooltip}
                              aria-disabled={deleteDisabled ? 'true' : undefined}
                            >
                              <Trash2 size={15} strokeWidth={1.75} />
                            </button>
                          )}
                        </div>
                      </div>

                      <ChevronRight size={18} strokeWidth={1.75} className="admin-mobile-chevron" />
                    </div>

                    {isEditingThisUser && (
                      <div
                        data-tour={isPermissionsExpanded ? 'admin-users-permissions' : undefined}
                        className={`admin-inline-permissions ${isPermissionsExpanded ? 'is-open' : ''} ${!inlineOpenSettled ? 'clip-overflow' : ''}`}
                        aria-hidden={!isPermissionsExpanded}
                        inert={!isPermissionsExpanded}
                        onTransitionEnd={(e) => handleInlinePermissionsTransitionEnd(e, user.id)}
                      >
                        <div className="admin-inline-permissions-inner">
                        <form className="admin-inline-permissions-form" onSubmit={handleUpdatePermissions}>
                          {formError && (
                            <div className="admin-inline-permissions-error">
                              <div className="admin-modal-error-banner">
                                <span>{formError}</span>
                              </div>
                            </div>
                          )}

                          <PermissionsEditor
                            permissions={editingPermissionsUser.permissions}
                            onChange={(updated) =>
                              setEditingPermissionsUser({ ...editingPermissionsUser, permissions: updated })
                            }
                            role={editingPermissionsUser.role || 'member'}
                            canGrantBilling={callerCanManageBilling}
                            isBillingOwner={isWorkspaceBillingOwner(editingPermissionsUser, effectiveCompany)}
                            isLastBillingManager={isLastBilling}
                            showRoleRow
                            roleValue={editingPermissionsUser.role || 'member'}
                            roleOptions={availableRoleOptions}
                            isRoleLocked={
                              isWorkspaceBillingOwner(editingPermissionsUser, effectiveCompany) ||
                              (user.role === 'admin' && users.filter((u) => u.id !== user.id && u.role === 'admin').length === 0)
                            }
                            roleLockReason={
                              isWorkspaceBillingOwner(editingPermissionsUser, effectiveCompany)
                                ? 'Workspace owner must remain an administrator'
                                : 'At least one administrator must remain in the workspace'
                            }
                            onRoleChange={(newRole) => {
                              const isOwnerLocked = isWorkspaceBillingOwner(editingPermissionsUser, effectiveCompany);
                              const isLastAdminLocked =
                                user.role === 'admin' && users.filter((u) => u.id !== user.id && u.role === 'admin').length === 0;
                              if ((isOwnerLocked || isLastAdminLocked) && newRole !== 'admin') return;
                              const prevBilling = Boolean(editingPermissionsUser.permissions?.admin?.manage_billing);
                              const base = newRole === 'admin' ? DEFAULT_ADMIN_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS;
                              setEditingPermissionsUser({
                                ...editingPermissionsUser,
                                role: newRole,
                                permissions: {
                                  ...base,
                                  analytics: {
                                    ...base.analytics,
                                    include_in_leaderboard: newRole !== 'admin'
                                  },
                                  admin: {
                                    ...base.admin,
                                    manage_billing: prevBilling
                                  }
                                }
                              });
                            }}
                            showSalesRepRow
                            salesRepValue={isUserInSalesLeaderboard(editingPermissionsUser)}
                            onSalesRepChange={(nextVal) => {
                              const currentPerms = editingPermissionsUser.permissions || {};
                              setEditingPermissionsUser({
                                ...editingPermissionsUser,
                                permissions: {
                                  ...currentPerms,
                                  analytics: {
                                    ...(currentPerms.analytics || {}),
                                    include_in_leaderboard: nextVal
                                  }
                                }
                              });
                            }}
                          />

                          {/* Incentive Commission Configuration */}
                          <div
                            style={{
                              marginTop: 14,
                              padding: '12px 14px',
                              border: '1px solid var(--border-default)',
                              borderRadius: 10,
                              background: 'var(--surface-subtle)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 10
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                              <div>
                                <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-primary)' }}>
                                  Incentive Rate (%)
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                                  Default commission percentage snapshotted when this rep closes a deal
                                </div>
                              </div>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.1"
                                  value={editingPermissionsUser.incentive_percent ?? '0'}
                                  onChange={(e) =>
                                    setEditingPermissionsUser({
                                      ...editingPermissionsUser,
                                      incentive_percent: e.target.value
                                    })
                                  }
                                  style={{
                                    width: 72,
                                    height: 32,
                                    padding: '0 8px',
                                    borderRadius: 6,
                                    border: '1px solid var(--border-strong)',
                                    background: 'var(--surface-card)',
                                    fontSize: 13,
                                    textAlign: 'right',
                                    color: 'var(--ink-primary)'
                                  }}
                                />
                                <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--ink-secondary)' }}>%</span>
                              </div>
                            </div>

                            {salesPipelines.length > 0 && (
                              <div
                                style={{
                                  borderTop: '1px solid var(--border-default)',
                                  paddingTop: 10,
                                  display: 'grid',
                                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                                  gap: 8
                                }}
                              >
                                {salesPipelines.map((pipe) => {
                                  const overrideVal = editingPermissionsUser.incentive_rates?.[pipe.id] ?? '';
                                  return (
                                    <div
                                      key={pipe.id}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 8,
                                        background: 'var(--surface-card)',
                                        border: '1px solid var(--border-default)',
                                        borderRadius: 7,
                                        padding: '6px 9px'
                                      }}
                                    >
                                      <span
                                        style={{
                                          fontSize: 12,
                                          color: 'var(--ink-body)',
                                          overflow: 'hidden',
                                          textOverflow: 'ellipsis',
                                          whiteSpace: 'nowrap'
                                        }}
                                        title={pipe.name}
                                      >
                                        {pipe.name}
                                      </span>
                                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                                        <input
                                          type="number"
                                          min="0"
                                          max="100"
                                          step="0.1"
                                          placeholder={String(editingPermissionsUser.incentive_percent || 0)}
                                          value={overrideVal}
                                          onChange={(e) => {
                                            const nextRates = {
                                              ...(editingPermissionsUser.incentive_rates || {})
                                            };
                                            if (e.target.value === '') {
                                              delete nextRates[pipe.id];
                                            } else {
                                              nextRates[pipe.id] = e.target.value;
                                            }
                                            setEditingPermissionsUser({
                                              ...editingPermissionsUser,
                                              incentive_rates: nextRates
                                            });
                                          }}
                                          style={{
                                            width: 54,
                                            height: 26,
                                            padding: '0 6px',
                                            borderRadius: 5,
                                            border: '1px solid var(--border-strong)',
                                            fontSize: 12,
                                            textAlign: 'right',
                                            color: 'var(--ink-primary)'
                                          }}
                                        />
                                        <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>%</span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div className="admin-inline-permissions-footer">
                            <button
                              type="button"
                              className="btn-minimal"
                              onClick={closePermissionsEditor}
                              disabled={isSavingPermissions}
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="btn-minimal-save"
                              disabled={isSavingPermissions}
                            >
                              {isSavingPermissions ? 'Saving...' : 'Save permissions'}
                            </button>
                          </div>
                        </form>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="admin-empty-wrap">
                <div className="admin-empty-icon">
                  <Search size={18} strokeWidth={1.6} />
                </div>
                <span className="admin-empty-title">{searchQuery ? 'No matching users' : 'No team members yet'}</span>
                <span className="admin-empty-text">
                  {searchQuery ? `Nothing matched "${searchQuery}". Try a different name, email, or role.` : 'Invite your first teammate to get started.'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 1. Modal: Add User */}
      {isAddModalOpen && createPortal(
        <div className="admin-modal-backdrop" onClick={() => setIsAddModalOpen(false)}>
          <div
            className="admin-modal-card admin-modal-perms"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="admin-modal-header">
              <div className="admin-modal-title-group">
                <h2 className="admin-modal-title">Add Team Member</h2>
              </div>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => setIsAddModalOpen(false)}
                aria-label="Close"
              >
                <X size={16} strokeWidth={1.8} />
              </button>
            </div>

            <form onSubmit={handleAddUser}>
              <div className="admin-modal-body">
                {formError && (
                  <div className="admin-modal-error-banner">
                    <span>{formError}</span>
                  </div>
                )}

                <div className="admin-form-grid">
                  <div className="admin-field-group">
                    <label className="admin-field-label">Full Name</label>
                    <input
                      type="text"
                      className="admin-field-input"
                      placeholder="e.g. Ramesh Patel"
                      value={addName}
                      onChange={(e) => setAddName(e.target.value)}
                      autoFocus
                      required
                    />
                  </div>

                  <div className="admin-field-group">
                    <label className="admin-field-label">Email Address</label>
                    <input
                      type="email"
                      className="admin-field-input"
                      placeholder="e.g. ramesh@company.com"
                      value={addEmail}
                      onChange={(e) => setAddEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="admin-modal-perms-table">
                  <PermissionsEditor
                    permissions={addPerms}
                    onChange={setAddPerms}
                    role={addRole}
                    canGrantBilling={callerCanManageBilling}
                    isBillingOwner={false}
                    showRoleRow
                    roleValue={addRole}
                    roleOptions={availableRoleOptions}
                    onRoleChange={(role) => {
                      const prevBilling = Boolean(addPerms?.admin?.manage_billing);
                      setAddRole(role);
                      if (role === 'admin') {
                        setAddPerms({
                          ...DEFAULT_ADMIN_PERMISSIONS,
                          analytics: { ...DEFAULT_ADMIN_PERMISSIONS.analytics, include_in_leaderboard: false },
                          admin: { ...DEFAULT_ADMIN_PERMISSIONS.admin, manage_billing: prevBilling }
                        });
                      } else {
                        setAddPerms({
                          ...DEFAULT_MEMBER_PERMISSIONS,
                          analytics: { ...DEFAULT_MEMBER_PERMISSIONS.analytics, include_in_leaderboard: true },
                          admin: { ...DEFAULT_MEMBER_PERMISSIONS.admin, manage_billing: prevBilling }
                        });
                      }
                    }}
                    showSalesRepRow
                    salesRepValue={addPerms?.analytics?.include_in_leaderboard ?? (addRole !== 'admin')}
                    onSalesRepChange={(nextVal) => {
                      setAddPerms((prev) => ({
                        ...prev,
                        analytics: {
                          ...(prev?.analytics || {}),
                          include_in_leaderboard: nextVal
                        }
                      }));
                    }}
                  />
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="btn-minimal"
                  onClick={() => setIsAddModalOpen(false)}
                  disabled={isSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-minimal-save"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? 'Inviting...' : 'Invite Team Member'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Invitation Sent Confirmation Modal */}
      {createdInviteInfo && createPortal(
        <div className="admin-modal-backdrop" onClick={() => setCreatedInviteInfo(null)}>
          <div
            className="admin-modal-card"
            style={{ maxWidth: '440px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="admin-modal-header" style={{ paddingBottom: '14px' }}>
              <div className="admin-modal-title-group" style={{ flexDirection: 'row', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'var(--status-success-bg)', border: '1px solid var(--status-success-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--status-success-text)' }}>
                  <CheckCircle2 size={20} strokeWidth={2.2} />
                </div>
                <div>
                  <h2 className="admin-modal-title" style={{ fontSize: '16.5px' }}>Team Member Invited</h2>
                  <span className="admin-modal-subtitle">Account created & credentials generated</span>
                </div>
              </div>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => setCreatedInviteInfo(null)}
                aria-label="Close"
              >
                <X size={16} strokeWidth={1.8} />
              </button>
            </div>

            <div className="admin-modal-body" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ background: 'var(--surface-subtle)', border: '1px solid var(--border-default)', borderRadius: '8px', padding: '16px' }}>
                <div style={{ marginBottom: '12px' }}>
                  <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--ink-muted)', fontWeight: 500, display: 'block' }}>Member</span>
                  <strong style={{ fontSize: '14.5px', color: 'var(--ink-primary)' }}>{createdInviteInfo.name}</strong>
                  <span style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', display: 'block' }}>{createdInviteInfo.email}</span>
                </div>

                <div>
                  <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--ink-muted)', fontWeight: 500, display: 'block', marginBottom: '4px' }}>Temporary Initial Password</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <code style={{ fontSize: '16px', fontWeight: 700, color: 'var(--status-info-text)', background: 'var(--status-info-bg)', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--status-info-border)', letterSpacing: '0.04em' }}>
                      {createdInviteInfo.tempPassword}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          navigator.clipboard.writeText(createdInviteInfo.tempPassword);
                          setCopiedTempPwd(true);
                          setTimeout(() => setCopiedTempPwd(false), 2000);
                        } catch {}
                      }}
                      style={{ background: 'var(--surface-card)', border: '1px solid var(--border-strong)', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--ink-body)' }}
                    >
                      {copiedTempPwd ? <Check size={14} color="var(--status-success-solid)" /> : <Copy size={14} />}
                      <span>{copiedTempPwd ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {createdInviteInfo.emailSent ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: 'var(--status-success-text-strong)', background: 'var(--status-success-bg)', border: '1px solid var(--status-success-border)', padding: '10px 12px', borderRadius: '6px' }}>
                  <Mail size={15} />
                  <span>Invitation email with sign-in instructions has been sent to <strong>{createdInviteInfo.email}</strong>.</span>
                </div>
              ) : (
                <div style={{ fontSize: '12px', color: 'var(--status-warning-text)', background: 'var(--status-warning-bg)', border: '1px solid var(--status-warning-border)', padding: '10px 12px', borderRadius: '6px', lineHeight: 1.4 }}>
                  ⚠️ {createdInviteInfo.reason || 'Email service is not connected. Please provide the temporary password to the team member directly.'}
                </div>
              )}

              <p style={{ fontSize: '12px', color: 'var(--ink-muted)', margin: 0 }}>
                The user will be required to change their temporary password to their own permanent password on their first sign-in.
              </p>
            </div>

            <div className="admin-modal-footer">
              <button
                type="button"
                className="btn-minimal-save"
                onClick={() => setCreatedInviteInfo(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* 2. Modal: Set or Reset Password */}
      {isPasswordModalOpen && selectedUser && (
        <SetPasswordModal
          key={selectedUser.id}
          user={selectedUser}
          isSubmitting={isSubmitting}
          onClose={() => setIsPasswordModalOpen(false)}
          onSubmit={handleSetPassword}
        />
      )}



      {/* 4. Modal: Delete User Confirmation */}
      {isDeleteModalOpen && userToDelete && (
        <RemoveTeamMemberModal
          key={userToDelete.id}
          user={userToDelete}
          remainingUsers={remainingUsersForDelete}
          leadsCount={userLeadsToReassign.length}
          isLoadingLeads={isLoadingUserLeads}
          isSubmitting={isSubmitting}
          onClose={handleCloseDeleteModal}
          onConfirm={handleConfirmDelete}
        />
      )}

      {/* 5. Mobile Bottom Sheet: Member Details & Quick Management */}
      {activeMobileUser && (() => {
        const currentUserData = users.find((u) => u.id === activeMobileUser.id) || activeMobileUser;
        const p = normalizePermissions(currentUserData);
        const mobileUserHasBilling = canUserManageBilling(currentUserData, effectiveCompany);
        const mobileUserIsOwner = isWorkspaceBillingOwner(currentUserData, effectiveCompany);
        const mobileIsLastAdmin =
          currentUserData.role === 'admin' &&
          users.filter((u) => u.id !== currentUserData.id && u.role === 'admin').length === 0;
        const mobileIsLastBilling =
          mobileUserHasBilling &&
          users.filter((u) => u.id !== currentUserData.id && canUserManageBilling(u, effectiveCompany)).length === 0;
        const mobileDeleteDisabled = mobileUserIsOwner || mobileIsLastAdmin || mobileIsLastBilling;
        const canEditMobileRow = callerIsAdmin || currentUserData.role !== 'admin';
        const canResetMobilePassword = callerIsAdmin || currentUserData.id === currentUser?.id;
        const activeModules = [
          p.leads?.view && `Leads (${p.leads?.scope === 'all' ? 'All' : 'Assigned'})`,
          p.pipeline?.view && 'Pipeline',
          p.dashboard?.view && `Dashboard (${p.dashboard?.scope === 'all' ? 'All' : 'Assigned'})`,
          p.analytics?.view !== false && `Analytics (${p.analytics?.scope === 'all' ? 'All' : 'Assigned'})`,
          (p.admin?.manage_users || p.admin?.manage_routing || p.admin?.manage_meta || p.admin?.view_ad_budget) && 'Admin',
          mobileUserHasBilling && 'Billing'
        ].filter(Boolean);
        const accessLabel = currentUserData.role === 'admin'
          ? (mobileUserHasBilling ? 'Admin access · Billing' : 'Admin access')
          : (activeModules.length > 0 ? activeModules.join(' · ') : 'Restricted access');

        return createPortal(
          <div className="admin-mobile-sheet-backdrop" onClick={() => setActiveMobileUser(null)}>
            <div
              className="admin-mobile-sheet-card"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div className="admin-sheet-handle-bar">
                <div className="admin-sheet-handle" />
              </div>

              <div className="admin-sheet-header">
                <div className="admin-sheet-user-info">
                  <div className="admin-sheet-title-row">
                    <h3 className="admin-sheet-user-name">{currentUserData.name}</h3>
                  </div>
                  <p className="admin-sheet-user-email">{currentUserData.email}</p>
                </div>
                <button
                  type="button"
                  className="admin-sheet-close-btn"
                  onClick={() => setActiveMobileUser(null)}
                  aria-label="Close sheet"
                >
                  <X size={18} strokeWidth={2} />
                </button>
              </div>

              <div className="admin-sheet-body">
                <div className="admin-sheet-tile">
                  <div className="admin-sheet-tile-left">
                    <span className="admin-sheet-tile-label">Access</span>
                    <span className="admin-sheet-perm-status">{accessLabel}</span>
                  </div>
                </div>

                <div className="admin-sheet-actions">
                  {canResetMobilePassword && (
                    <button
                      type="button"
                      className="admin-sheet-tile-btn"
                      onClick={() => {
                        setSelectedUser(currentUserData);
                        setFormError('');
                        setIsPasswordModalOpen(true);
                        setActiveMobileUser(null);
                      }}
                    >
                      <KeyRound size={14} strokeWidth={2} />
                      <span>{currentUserData.password_hash ? 'Reset password' : 'Set password'}</span>
                    </button>
                  )}

                  {canEditMobileRow && (
                    <button
                      type="button"
                      className="admin-sheet-tile-btn"
                      onClick={() => {
                        setActiveMobileUser(null);
                        openPermissionsEditor(currentUserData, { toggle: false });
                      }}
                    >
                      <Sliders size={14} strokeWidth={2} />
                      <span>Edit access</span>
                    </button>
                  )}

                  {users.length > 1 && callerIsAdmin && (
                    <button
                      type="button"
                      className="admin-sheet-tile-btn is-danger"
                      aria-disabled={mobileDeleteDisabled ? 'true' : undefined}
                      onClick={() => {
                        if (mobileDeleteDisabled) return;
                        const userToDel = currentUserData;
                        setActiveMobileUser(null);
                        handlePromptDelete(userToDel);
                      }}
                    >
                      <Trash2 size={14} strokeWidth={2} />
                      <span>
                        {mobileUserIsOwner
                          ? 'Workspace owner'
                          : mobileIsLastAdmin
                            ? 'Last admin'
                            : mobileIsLastBilling
                              ? 'Last billing user'
                              : 'Delete user'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}
    </div>
  );
}
