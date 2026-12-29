import { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Trash2,
  RotateCcw,
  Search,
  User,
  CalendarClock,
  RefreshCw,
  X,
  Check,
  AlertCircle
} from 'lucide-react';
import Skeleton from './common/Skeleton';
import {
  RECYCLE_BIN_RETENTION_DAYS,
  fetchRecycleBinItems,
  restoreRecycleBinItem,
  permanentlyDeleteRecycleBinItem,
  emptyRecycleBinItems
} from '../lib/recycleBin';

const TYPE_TABS = [
  { id: 'all', label: 'All' },
  { id: 'lead', label: 'Leads' },
  { id: 'follow_up', label: 'Follow-ups' }
];

const formatRelativeDeleted = (iso) => {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const getDaysLeft = (expiresAtIso) => {
  if (!expiresAtIso) return RECYCLE_BIN_RETENTION_DAYS;
  const ts = new Date(expiresAtIso).getTime();
  if (!Number.isFinite(ts)) return RECYCLE_BIN_RETENTION_DAYS;
  const diffDays = Math.ceil((ts - Date.now()) / (24 * 60 * 60 * 1000));
  return Math.max(0, diffDays);
};

export default function SettingsRecycleBinView({ currentUser, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  const [items, setItems] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.settingsDemo?.recycleBinItems)
      ? tourDemoData.settingsDemo.recycleBinItems
      : []
  );
  const [isLoading, setIsLoading] = useState(() => !isTourDemo);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeType, setActiveType] = useState('all'); // 'all' | 'lead' | 'follow_up'
  const [searchQuery, setSearchQuery] = useState('');
  const [restoringId, setRestoringId] = useState(null);
  const [confirmState, setConfirmState] = useState(null); // { mode: 'single' | 'empty', item?: object }
  const [isDeleting, setIsDeleting] = useState(false);

  const canViewAll = currentUser?.role === 'admin';

  const loadItems = useCallback(async () => {
    if (isTourDemo) return;
    setIsLoading(true);
    setError('');
    try {
      const data = await fetchRecycleBinItems({ currentUser, canViewAll });
      setItems(data);
    } catch (err) {
      console.warn('Error loading recycle bin:', err);
      setError('Could not load Recycle Bin items. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }, [isTourDemo, currentUser, canViewAll]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const showNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? '' : prev));
    }, 3200);
  };

  const counts = useMemo(() => {
    let lead = 0;
    let follow_up = 0;
    items.forEach((item) => {
      if (item.entity_type === 'lead') lead += 1;
      else if (item.entity_type === 'follow_up') follow_up += 1;
    });
    return { all: items.length, lead, follow_up };
  }, [items]);

  const activeTabIdx = Math.max(0, TYPE_TABS.findIndex((t) => t.id === activeType));

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activeType !== 'all' && item.entity_type !== activeType) return false;
      if (!q) return true;
      return (
        (item.title || '').toLowerCase().includes(q) ||
        (item.subtitle || '').toLowerCase().includes(q) ||
        (item.pipeline_name || '').toLowerCase().includes(q) ||
        (item.deleted_by_name || '').toLowerCase().includes(q) ||
        (item.assigned_to || '').toLowerCase().includes(q)
      );
    });
  }, [items, activeType, searchQuery]);

  const handleRestore = async (item) => {
    if (isTourDemo) return;
    setRestoringId(item.id);
    setError('');
    try {
      const res = await restoreRecycleBinItem(item, { currentUser });
      setItems((prev) => prev.filter((row) => row.id !== item.id));
      const destText = res?.pipelineName ? ` to ${res.pipelineName}` : '';
      const fuText = res?.relatedCount > 0 ? ` (+${res.relatedCount} follow-up${res.relatedCount === 1 ? '' : 's'})` : '';
      showNotice(`Restored "${res?.restoredName || item.title}"${destText}${fuText}`);
    } catch (err) {
      console.error('Failed to restore recycle bin item:', err);
      setError(err?.message || 'Failed to restore item. Please try again.');
    } finally {
      setRestoringId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (isTourDemo) {
      setConfirmState(null);
      return;
    }
    if (!confirmState) return;
    setIsDeleting(true);
    setError('');
    try {
      if (confirmState.mode === 'single' && confirmState.item?.id) {
        await permanentlyDeleteRecycleBinItem(confirmState.item.id);
        setItems((prev) => prev.filter((row) => row.id !== confirmState.item.id));
        showNotice(`Permanently deleted "${confirmState.item.title}"`);
      } else if (confirmState.mode === 'empty') {
        const idsToRemove = items.map((row) => row.id);
        await emptyRecycleBinItems(idsToRemove);
        setItems([]);
        showNotice('Recycle Bin emptied');
      }
      setConfirmState(null);
    } catch (err) {
      console.error('Failed to permanently delete item(s):', err);
      setError(err?.message || 'Could not delete item(s). Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="admin-view-container">
      <div className="admin-view-inner">
        {/* Open Header Bar (matches Templates & Users) */}
        <div className="admin-master-header recycle-header">
          <div className="recycle-seg-tabs" role="tablist" aria-label="Filter deleted items">
            <div
              className="recycle-seg-thumb"
              aria-hidden="true"
              style={{ transform: `translateX(${activeTabIdx * 100}%)` }}
            />
            {TYPE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeType === tab.id}
                className={`recycle-seg-btn ${activeType === tab.id ? 'is-active' : ''}`}
                onClick={() => setActiveType(tab.id)}
              >
                <span>{tab.label}</span>
                <span className="recycle-seg-count">{counts[tab.id]}</span>
              </button>
            ))}
          </div>

          <div className="recycle-header-right">
            <div className="recycle-search-box">
              <Search size={14} strokeWidth={1.8} className="recycle-search-icon" />
              <input
                type="text"
                className="recycle-search-input"
                placeholder="Search deleted items..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="recycle-search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={13} strokeWidth={2} />
                </button>
              )}
            </div>

            <button
              type="button"
              className="btn-admin-action recycle-refresh-btn"
              onClick={loadItems}
              disabled={isLoading}
              title="Refresh"
              aria-label="Refresh Recycle Bin"
            >
              <RefreshCw size={15} strokeWidth={1.75} className={isLoading ? 'recycle-spin' : ''} />
            </button>

            {items.length > 0 && (
              <button
                type="button"
                className="recycle-empty-btn"
                onClick={() => setConfirmState({ mode: 'empty' })}
              >
                Empty bin
              </button>
            )}
          </div>
        </div>

        {/* Inline Feedback */}
        {notice && (
          <div className="recycle-banner is-success" role="status">
            <Check size={14} strokeWidth={2.4} />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="recycle-banner is-error" role="alert">
            <AlertCircle size={14} strokeWidth={2} />
            <span>{error}</span>
          </div>
        )}

        {/* Table Panel (matches AdminUsersView) */}
        <div className="admin-users-panel recycle-panel" data-tour="settings-recycle-panel">
          <div className="recycle-list-head" aria-hidden="true">
            <span className="admin-list-head-cell">Item</span>
            <span className="admin-list-head-cell">Source</span>
            <span className="admin-list-head-cell">Deleted</span>
            <span className="admin-list-head-cell admin-list-head-cell-actions">Actions</span>
          </div>

          <div className="recycle-list-body">
            {isLoading ? (
              [1, 2, 3, 4].map((i) => (
                <div key={i} className="recycle-list-row" style={{ pointerEvents: 'none' }}>
                  <div className="recycle-col-item">
                    <Skeleton width="36px" height="36px" borderRadius="10px" />
                    <div className="recycle-item-text" style={{ width: '100%' }}>
                      <Skeleton width={i % 2 === 0 ? '160px' : '135px'} height="14px" borderRadius="4px" />
                      <Skeleton width={i % 2 === 0 ? '200px' : '175px'} height="12px" borderRadius="3px" style={{ marginTop: 6 }} />
                    </div>
                  </div>
                  <div className="recycle-col-source">
                    <Skeleton width="95px" height="14px" borderRadius="4px" />
                    <Skeleton width="72px" height="12px" borderRadius="3px" style={{ marginTop: 5 }} />
                  </div>
                  <div className="recycle-col-deleted">
                    <Skeleton width="120px" height="14px" borderRadius="4px" />
                    <Skeleton width="56px" height="12px" borderRadius="3px" style={{ marginTop: 5 }} />
                  </div>
                  <div className="recycle-col-actions">
                    <Skeleton width="82px" height="32px" borderRadius="8px" />
                    <Skeleton width="32px" height="32px" borderRadius="8px" />
                  </div>
                </div>
              ))
            ) : filteredItems.length === 0 ? (
              <div className="recycle-empty-state">
                <Trash2 size={22} strokeWidth={1.5} className="recycle-empty-icon" />
                <p className="recycle-empty-title">
                  {items.length === 0 ? 'Recycle Bin is empty' : 'No matching items'}
                </p>
                <p className="recycle-empty-desc">
                  {items.length === 0
                    ? `Deleted leads and follow-ups stay here for ${RECYCLE_BIN_RETENTION_DAYS} days.`
                    : 'Try clearing the search or switching tabs.'}
                </p>
              </div>
            ) : (
              filteredItems.map((item) => {
                const isLead = item.entity_type === 'lead';
                const daysLeft = getDaysLeft(item.expires_at);
                const isExpiringSoon = daysLeft <= 5;
                const relatedCount = Array.isArray(item.related_payload) ? item.related_payload.length : 0;
                const isRestoring = restoringId === item.id;

                const sourcePrimary = isLead ? (item.pipeline_name || 'Lead') : 'Follow-up';
                const sourceSecondary = isLead
                  ? [
                      item.stage_label,
                      relatedCount > 0 ? `+${relatedCount} follow-up${relatedCount === 1 ? '' : 's'}` : ''
                    ].filter(Boolean).join(' · ')
                  : (item.stage_label || 'Pending');

                const deletedPrimary = item.deleted_by_name
                  ? `${item.deleted_by_name} · ${formatRelativeDeleted(item.deleted_at)}`
                  : formatRelativeDeleted(item.deleted_at);

                return (
                  <div key={item.id} className="recycle-list-row">
                    <div className="recycle-col-item">
                      <div className="recycle-type-tile" aria-hidden="true">
                        {isLead
                          ? <User size={16} strokeWidth={1.75} />
                          : <CalendarClock size={16} strokeWidth={1.75} />}
                      </div>
                      <div className="recycle-item-text">
                        <span className="recycle-item-title">
                          {item.title || (isLead ? 'Unnamed Lead' : 'Follow-up')}
                        </span>
                        {item.subtitle && (
                          <span className="recycle-item-sub">{item.subtitle}</span>
                        )}
                      </div>
                    </div>

                    <div className="recycle-col-source">
                      <span className="recycle-cell-primary">{sourcePrimary}</span>
                      {sourceSecondary && (
                        <span className="recycle-cell-secondary">{sourceSecondary}</span>
                      )}
                    </div>

                    <div className="recycle-col-deleted">
                      <span className="recycle-cell-primary">{deletedPrimary}</span>
                      <span className={`recycle-cell-secondary ${isExpiringSoon ? 'is-soon' : ''}`}>
                        {daysLeft === 0 ? 'Expires today' : `${daysLeft}d left`}
                      </span>
                    </div>

                    <div className="recycle-col-actions">
                      <button
                        type="button"
                        className="recycle-restore-btn"
                        onClick={() => handleRestore(item)}
                        disabled={isRestoring}
                      >
                        <RotateCcw size={13} strokeWidth={1.9} />
                        <span>{isRestoring ? 'Restoring...' : 'Restore'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-admin-action danger"
                        data-tooltip="Delete forever"
                        data-tooltip-pos="right-edge"
                        onClick={() => setConfirmState({ mode: 'single', item })}
                        disabled={isRestoring}
                        aria-label={`Delete ${item.title} permanently`}
                      >
                        <Trash2 size={15} strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="recycle-panel-footer">
            Items are permanently removed {RECYCLE_BIN_RETENTION_DAYS} days after deletion.
          </div>
        </div>
      </div>

      {/* Permanent Delete / Empty Bin Confirmation Modal */}
      {confirmState && createPortal(
        <div
          className="admin-modal-overlay"
          style={{ zIndex: 10050 }}
          onClick={() => !isDeleting && setConfirmState(null)}
        >
          <div
            className="admin-modal-card"
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="admin-modal-header">
              <div className="admin-modal-title-group">
                <h2 className="admin-modal-title">
                  {confirmState.mode === 'empty' ? 'Empty Recycle Bin?' : 'Delete forever?'}
                </h2>
                <p className="admin-modal-subtitle">
                  {confirmState.mode === 'empty'
                    ? `Permanently removes ${items.length} item${items.length === 1 ? '' : 's'}.`
                    : confirmState.item?.title}
                </p>
              </div>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => !isDeleting && setConfirmState(null)}
                aria-label="Close"
                disabled={isDeleting}
              >
                <X size={16} strokeWidth={1.8} />
              </button>
            </div>

            <div className="admin-modal-body">
              <div className="admin-remove-notice">
                {confirmState.mode === 'empty'
                  ? 'All deleted leads and follow-ups currently visible in your Recycle Bin will be permanently removed. This cannot be undone.'
                  : 'This item will be permanently removed and cannot be restored.'}
              </div>
            </div>

            <div className="admin-modal-footer">
              <button
                type="button"
                className="btn-minimal"
                onClick={() => setConfirmState(null)}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger-confirm"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
              >
                {isDeleting
                  ? 'Deleting...'
                  : confirmState.mode === 'empty'
                    ? 'Empty bin'
                    : 'Delete forever'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
