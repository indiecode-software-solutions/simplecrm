import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Database,
  Download,
  RotateCcw,
  Plus,
  ShieldCheck,
  HardDrive,
  AlertTriangle,
  CheckCircle2,
  Upload,
  Clock,
  Loader2,
  Eye,
  X,
  Monitor
} from 'lucide-react';
import {
  fetchBackups,
  createFullBackup,
  downloadBackupToDisk,
  loadBackupPayload,
  restoreBackupData
} from '../lib/backups';
import Skeleton from './common/Skeleton';
import '../styles/backups.css';
import '../styles/admin.css';

export default function BackupsView({ currentUser, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  const [backups, setBackups] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.adminDemo?.backups)
      ? tourDemoData.adminDemo.backups
      : []
  );
  const [isLoading, setIsLoading] = useState(() => !isTourDemo);
  const [isCreating, setIsCreating] = useState(false);
  const [selectedBackupToRestore, setSelectedBackupToRestore] = useState(null);
  const [selectedBackupForDetails, setSelectedBackupForDetails] = useState(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [restoreSuccess, setRestoreSuccess] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef(null);

  const getCleanBackupName = (b) => {
    if (!b?.backup_name) return b?.backup_type === 'auto' ? 'Daily Auto-Backup' : 'Manual Snapshot';
    return b.backup_name.replace(/\s*-\s*[A-Za-z]{3}\s*\d{1,2}.*$/, '');
  };

  const loadBackups = async () => {
    if (isTourDemo) return;
    setIsLoading(true);
    try {
      const data = await fetchBackups();
      setBackups(data);
    } catch (err) {
      console.warn('Error fetching backups:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isTourDemo) return undefined;
    loadBackups();
    return undefined;
  }, [isTourDemo]);

  const handleCreateBackup = async () => {
    if (isTourDemo) return;
    setIsCreating(true);
    setErrorMsg('');
    try {
      await createFullBackup({
        type: 'manual',
        createdBy: currentUser?.name || 'Admin'
      });
      await loadBackups();
    } catch (err) {
      console.error('Failed to create backup:', err);
      setErrorMsg('Failed to create backup snapshot. Please try again.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleDownload = async (backup) => {
    if (isTourDemo) return;
    try {
      await downloadBackupToDisk(backup);
    } catch (err) {
      console.error('Download error:', err);
      setErrorMsg('Could not download backup file: ' + err.message);
    }
  };

  const handleConfirmRestore = async () => {
    if (isTourDemo || !selectedBackupToRestore) return;
    setIsRestoring(true);
    setRestoreError('');
    setErrorMsg('');
    try {
      const payload = await loadBackupPayload(selectedBackupToRestore);
      const res = await restoreBackupData(payload);
      setRestoreSuccess(res);
      setSelectedBackupToRestore(null);
      // Trigger update event across tabs
      window.dispatchEvent(new CustomEvent('crm-followups-updated'));
    } catch (err) {
      console.error('Restore error:', err);
      setRestoreError('Failed to restore backup: ' + err.message);
    } finally {
      setIsRestoring(false);
    }
  };

  const openRestoreModal = (backup) => {
    setRestoreError('');
    setSelectedBackupToRestore(backup);
  };

  const handleUploadFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        if (!parsed.data || !parsed.version) {
          setErrorMsg('Invalid simplecrm backup file structure.');
          return;
        }
        openRestoreModal({
          backup_name: file.name,
          created_at: parsed.created_at || new Date().toISOString(),
          record_counts: parsed.record_counts || {},
          payload: parsed
        });
      } catch (err) {
        setErrorMsg('Invalid JSON file: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const formatFileSize = (bytes) => {
    if (!bytes) return '0 KB';
    if (bytes < 1024) return `${bytes} B`;
    const kb = (bytes / 1024).toFixed(1);
    if (kb < 1024) return `${kb} KB`;
    return `${(kb / 1024).toFixed(2)} MB`;
  };

  const formatDateTime = (value) => new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const formatDateTimeShort = (value) => new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const latestBackup = backups[0];

  return (
    <div className="backups-view-container">
      {/* Mobile Overview View (Strictly visible on mobile <= 900px) */}
      <div className="backups-mobile-overview-view">
        <div className="backups-mobile-overview-card">
          <div className="backups-mobile-overview-table-header">
            <span className="backups-overview-th-left">Snapshot</span>
            <span className="backups-overview-th-right">Status</span>
          </div>

          <div className="backups-mobile-overview-table-body">
            {isLoading ? (
              [1, 2, 3].map((i) => (
                <div key={i} className="backups-mobile-overview-row">
                  <div className="backups-mobile-overview-left">
                    <Skeleton width="36px" height="36px" borderRadius="10px" />
                    <div className="backups-mobile-overview-info">
                      <Skeleton width="130px" height="14px" borderRadius="4px" />
                      <Skeleton width="90px" height="11px" borderRadius="3px" />
                    </div>
                  </div>
                  <div className="backups-mobile-overview-right">
                    <Skeleton width="48px" height="20px" borderRadius="5px" />
                  </div>
                </div>
              ))
            ) : backups.length === 0 ? (
              <div className="backups-mobile-empty">
                <Database size={28} strokeWidth={1.5} color="var(--ink-subtle)" />
                <span>No snapshots available</span>
              </div>
            ) : (
              backups.map((b) => {
                const dateFormatted = new Date(b.created_at).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric'
                });

                return (
                  <div key={b.id || b.created_at} className="backups-mobile-overview-row">
                    <div className="backups-mobile-overview-left">
                      <div className="backups-mobile-overview-icon-box">
                        <Database size={17} strokeWidth={1.75} style={{ color: 'var(--ink-secondary)' }} />
                      </div>
                      <div className="backups-mobile-overview-info">
                        <span className="backups-mobile-overview-name">{getCleanBackupName(b)}</span>
                        <span className="backups-mobile-overview-sub">
                          {dateFormatted} · {formatFileSize(b.file_size_bytes)}
                        </span>
                      </div>
                    </div>

                    <div className="backups-mobile-overview-right">
                      <span className="backups-mobile-status-badge">
                        Ready
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Clean Desktop Notice Banner */}
        <div className="backups-mobile-desktop-notice">
          <div className="backups-notice-icon-box">
            <Monitor size={17} strokeWidth={1.75} />
          </div>
          <div className="backups-notice-text-col">
            <span className="backups-notice-title">Desktop Management</span>
            <span className="backups-notice-desc">
              To create manual snapshots, download backups, or restore database files, open simplecrm on your computer.
            </span>
          </div>
        </div>

        {/* Minimal App Version indicator */}
        <div className="backups-mobile-version-tag">
          simplecrm v1.0.27 (Build 27)
        </div>
      </div>

      {/* Desktop Full-Featured View (Hidden on mobile <= 900px) */}
      <div className="backups-desktop-full-view">
        <div className="backups-view-inner">
          {/* Master Header */}
          <div className="backups-master-header" data-tour="admin-backups-header">
            <div className="backups-master-title-group">
              <div className="backups-master-title-row">
                <h1 className="backups-master-title">Backups</h1>
                {isLoading ? (
                  <Skeleton width="24px" height="20px" borderRadius="6px" />
                ) : (
                  <span className="backups-master-count">{backups.length}</span>
                )}
              </div>
            </div>

            <div className="backups-header-actions">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleUploadFile}
                accept=".json"
                style={{ display: 'none' }}
              />

              {isLoading ? (
                <>
                  <Skeleton width="136px" height="38px" borderRadius="8px" />
                  <Skeleton width="152px" height="38px" borderRadius="8px" />
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="backups-secondary-btn"
                    onClick={() => fileInputRef.current?.click()}
                    title="Restore from an external .json backup file"
                  >
                    <Upload size={14} strokeWidth={2} />
                    <span>Upload & Restore</span>
                  </button>

                  <button
                    type="button"
                    className="backups-primary-btn"
                    onClick={handleCreateBackup}
                    disabled={isCreating}
                  >
                    {isCreating ? (
                      <>
                        <Loader2 size={15} className="spin-animate" />
                        <span>Creating Snapshot...</span>
                      </>
                    ) : (
                      <>
                        <Plus size={15} strokeWidth={2} />
                        <span>Create Backup Now</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Success / Error Messages */}
          {restoreSuccess && (
            <div className="backups-alert-box success" role="status">
              <CheckCircle2 size={16} strokeWidth={2} />
              <div>
                <strong>Backup Restored Successfully!</strong> Restored{' '}
                {restoreSuccess.leadsRestored} leads and {restoreSuccess.followUpsRestored} follow-ups.
              </div>
              <button
                type="button"
                className="backups-alert-dismiss"
                onClick={() => setRestoreSuccess(null)}
                aria-label="Dismiss message"
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="backups-alert-box error" role="alert">
              <AlertTriangle size={16} strokeWidth={2} />
              <div>{errorMsg}</div>
              <button
                type="button"
                className="backups-alert-dismiss"
                onClick={() => setErrorMsg('')}
                aria-label="Dismiss message"
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
          )}

          {/* Overview Panel */}
          <div className="backups-overview-panel">
            <div className="backups-overview-grid">
              <div className="backups-overview-cell">
                <div className="backups-overview-label">
                  <ShieldCheck size={14} strokeWidth={2} />
                  <span>Retention Policy</span>
                </div>
                <div className="backups-overview-value">7-Day Rolling</div>
                <div className="backups-overview-hint">Older snapshots automatically pruned</div>
              </div>

              <div className="backups-overview-cell">
                <div className="backups-overview-label">
                  <Clock size={14} strokeWidth={2} />
                  <span>Latest Snapshot</span>
                </div>
                {isLoading ? (
                  <>
                    <Skeleton width="136px" height="18px" borderRadius="4px" />
                    <Skeleton width="104px" height="12px" borderRadius="3px" />
                  </>
                ) : (
                  <>
                    <div className="backups-overview-value">
                      {latestBackup ? formatDateTimeShort(latestBackup.created_at) : 'No Snapshots Yet'}
                    </div>
                    <div className="backups-overview-hint">
                      {latestBackup ? `${formatFileSize(latestBackup.file_size_bytes)} total size` : 'Take your first backup today'}
                    </div>
                  </>
                )}
              </div>

              <div className="backups-overview-cell">
                <div className="backups-overview-label">
                  <HardDrive size={14} strokeWidth={2} />
                  <span>Snapshots Stored</span>
                </div>
                {isLoading ? (
                  <Skeleton width="80px" height="18px" borderRadius="4px" />
                ) : (
                  <div className="backups-overview-value">{backups.length} / 7 Days</div>
                )}
                <div className="backups-overview-hint">Dual-layer (Supabase + Local disk ready)</div>
              </div>
            </div>
          </div>

          {/* Snapshots Panel */}
          <div className="backups-panel" data-tour="admin-backups-list">
            <div className="backups-list-head">
              <span className="backups-list-head-cell">Snapshot</span>
              <span className="backups-list-head-cell is-records">Records</span>
              <span className="backups-list-head-cell is-size">Size</span>
              <span className="backups-list-head-cell is-actions">Actions</span>
            </div>

            {isLoading ? (
              <div className="backups-list-body">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="backups-list-row" style={{ pointerEvents: 'none' }}>
                    <div className="backups-row-identity">
                      <Skeleton width="36px" height="36px" borderRadius="10px" />
                      <div className="backups-row-text">
                        <Skeleton
                          width={i === 1 ? '180px' : i === 2 ? '220px' : i === 3 ? '150px' : '190px'}
                          height="14px"
                          borderRadius="4px"
                        />
                        <Skeleton width="128px" height="11px" borderRadius="3px" />
                      </div>
                    </div>
                    <div className="backups-row-records">
                      <Skeleton width="180px" height="20px" borderRadius="5px" />
                    </div>
                    <div className="backups-row-size">
                      <Skeleton width="52px" height="13px" borderRadius="3px" />
                    </div>
                    <div className="backups-row-actions">
                      <Skeleton width="32px" height="32px" borderRadius="7px" />
                      <Skeleton width="32px" height="32px" borderRadius="7px" />
                      <Skeleton width="32px" height="32px" borderRadius="7px" />
                    </div>
                  </div>
                ))}
              </div>
            ) : backups.length === 0 ? (
              <div className="backups-empty-state">
                <div className="backups-empty-icon">
                  <Database size={20} strokeWidth={1.75} />
                </div>
                <h3 className="backups-empty-title">No Backup Snapshots Yet</h3>
                <p className="backups-empty-text">
                  Create your first snapshot to protect leads, follow-ups, pipelines, and users. You can restore it at any time.
                </p>
                <button
                  type="button"
                  className="backups-primary-btn"
                  onClick={handleCreateBackup}
                  disabled={isCreating}
                >
                  {isCreating ? (
                    <>
                      <Loader2 size={15} className="spin-animate" />
                      <span>Creating Snapshot...</span>
                    </>
                  ) : (
                    <>
                      <Plus size={15} strokeWidth={2} />
                      <span>Create Backup Now</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="backups-list-body">
                {backups.map((b) => {
                  const counts = b.record_counts || {};

                  return (
                    <div key={b.id || b.created_at} className="backups-list-row">
                      <div className="backups-row-identity">
                        <div className="backups-row-icon">
                          <Database size={16} strokeWidth={1.75} />
                        </div>
                        <div className="backups-row-text">
                          <div className="backups-row-name-row">
                            <span className="backups-row-name" title={getCleanBackupName(b)}>
                              {getCleanBackupName(b)}
                            </span>
                            <span className="backups-row-badge">
                              {b.backup_type === 'auto' ? 'Auto' : 'Manual'}
                            </span>
                          </div>
                          <span className="backups-row-date">{formatDateTime(b.created_at)}</span>
                        </div>
                      </div>

                      <div className="backups-row-records">
                        <span className="backup-count-tag" title="Leads">
                          <strong>{counts.leads || 0}</strong> Leads
                        </span>
                        <span className="backup-count-tag" title="Follow-ups">
                          <strong>{counts.follow_ups || 0}</strong> Follow-ups
                        </span>
                        <span className="backup-count-tag" title="Users">
                          <strong>{counts.users || 0}</strong> Users
                        </span>
                      </div>

                      <div className="backups-row-size">{formatFileSize(b.file_size_bytes)}</div>

                      <div className="backups-row-actions">
                        <button
                          type="button"
                          className="backups-row-action"
                          onClick={() => setSelectedBackupForDetails(b)}
                          title="View details"
                          aria-label={`View details for ${getCleanBackupName(b)}`}
                        >
                          <Eye size={15} strokeWidth={1.8} />
                        </button>
                        <button
                          type="button"
                          className="backups-row-action"
                          onClick={() => handleDownload(b)}
                          title="Download to disk"
                          aria-label={`Download ${getCleanBackupName(b)}`}
                        >
                          <Download size={15} strokeWidth={1.8} />
                        </button>
                        <button
                          type="button"
                          className="backups-row-action is-restore"
                          onClick={() => openRestoreModal(b)}
                          title="Restore snapshot"
                          aria-label={`Restore ${getCleanBackupName(b)}`}
                        >
                          <RotateCcw size={15} strokeWidth={1.8} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Snapshot Details Modal */}
      {selectedBackupForDetails && createPortal(
        <div
          className="admin-modal-backdrop"
          onClick={() => setSelectedBackupForDetails(null)}
        >
          <div
            className="admin-modal-card backups-details-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-details-title"
          >
            <div className="admin-modal-header">
              <div
                className="admin-modal-title-group"
                style={{ flexDirection: 'row', alignItems: 'center', gap: '10px' }}
              >
                <div className="backups-modal-icon-badge">
                  <Database size={16} strokeWidth={2} />
                </div>
                <div>
                  <h2 className="admin-modal-title" id="backup-details-title">
                    {getCleanBackupName(selectedBackupForDetails)}
                  </h2>
                  <span className="admin-modal-subtitle">
                    {formatDateTime(selectedBackupForDetails.created_at)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => setSelectedBackupForDetails(null)}
                aria-label="Close"
              >
                <X size={16} strokeWidth={1.8} />
              </button>
            </div>

            <div className="admin-modal-body">
              <div className="backup-details-meta-grid">
                <div className="backup-details-meta-item">
                  <span className="backup-details-label">Created By</span>
                  <span className="backup-details-value">
                    {selectedBackupForDetails.created_by || 'System'}
                  </span>
                </div>
                <div className="backup-details-meta-item">
                  <span className="backup-details-label">File Size</span>
                  <span className="backup-details-value">
                    {formatFileSize(selectedBackupForDetails.file_size_bytes)}
                  </span>
                </div>
                <div className="backup-details-meta-item">
                  <span className="backup-details-label">Snapshot Type</span>
                  <span className="backup-details-value">
                    {selectedBackupForDetails.backup_type === 'auto' ? 'Automated' : 'Manual'}
                  </span>
                </div>
                <div className="backup-details-meta-item">
                  <span className="backup-details-label">Retention Policy</span>
                  <span className="backup-details-value">7 Days Rolling</span>
                </div>
              </div>

              <div className="backup-details-breakdown-section">
                <h4>Records Included in Snapshot</h4>
                <div className="backup-details-breakdown-grid">
                  <div className="backup-breakdown-chip">
                    <span className="chip-count">{selectedBackupForDetails.record_counts?.leads || 0}</span>
                    <span className="chip-label">Leads</span>
                  </div>
                  <div className="backup-breakdown-chip">
                    <span className="chip-count">{selectedBackupForDetails.record_counts?.follow_ups || 0}</span>
                    <span className="chip-label">Follow-ups</span>
                  </div>
                  <div className="backup-breakdown-chip">
                    <span className="chip-count">{selectedBackupForDetails.record_counts?.users || 0}</span>
                    <span className="chip-label">Users</span>
                  </div>
                  <div className="backup-breakdown-chip">
                    <span className="chip-count">{selectedBackupForDetails.record_counts?.activities || 0}</span>
                    <span className="chip-label">Activities</span>
                  </div>
                  <div className="backup-breakdown-chip">
                    <span className="chip-count">{selectedBackupForDetails.record_counts?.pipelines || 1}</span>
                    <span className="chip-label">Pipelines</span>
                  </div>
                  <div className="backup-breakdown-chip">
                    <span className="chip-count">{selectedBackupForDetails.record_counts?.todos || 0}</span>
                    <span className="chip-label">To-Do Tasks</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="admin-modal-footer">
              <button
                type="button"
                className="backups-secondary-btn"
                onClick={() => handleDownload(selectedBackupForDetails)}
              >
                <Download size={14} strokeWidth={2} />
                <span>Download to Disk</span>
              </button>
              <button
                type="button"
                className="backups-primary-btn"
                onClick={() => {
                  openRestoreModal(selectedBackupForDetails);
                  setSelectedBackupForDetails(null);
                }}
              >
                <RotateCcw size={14} strokeWidth={2} />
                <span>Restore Snapshot</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Restore Confirmation Modal */}
      {selectedBackupToRestore && createPortal(
        <div
          className="admin-modal-backdrop"
          onClick={() => !isRestoring && setSelectedBackupToRestore(null)}
        >
          <div
            className="admin-modal-card admin-modal-delete"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-restore-title"
          >
            <div className="admin-modal-header">
              <div
                className="admin-modal-title-group"
                style={{ flexDirection: 'row', alignItems: 'center', gap: '10px' }}
              >
                <div className="admin-delete-icon-badge">
                  <AlertTriangle size={16} strokeWidth={2} />
                </div>
                <div>
                  <h2 className="admin-modal-title" id="backup-restore-title">
                    Restore Snapshot
                  </h2>
                  <span className="admin-modal-subtitle">Confirm data replacement</span>
                </div>
              </div>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => setSelectedBackupToRestore(null)}
                aria-label="Close"
                disabled={isRestoring}
              >
                <X size={16} strokeWidth={1.8} />
              </button>
            </div>

            <div className="admin-modal-body">
              {restoreError && (
                <div className="admin-modal-error-banner">{restoreError}</div>
              )}
              <p className="admin-delete-prompt">
                You are about to restore CRM data from{' '}
                <strong>"{getCleanBackupName(selectedBackupToRestore)}"</strong>. Existing leads and
                follow-ups will be updated with snapshot data.
              </p>

              <div className="backup-restore-summary-box">
                <div className="restore-summary-row">
                  <span>Leads in Snapshot</span>
                  <strong>{selectedBackupToRestore.record_counts?.leads || 'All'}</strong>
                </div>
                <div className="restore-summary-row">
                  <span>Follow-ups in Snapshot</span>
                  <strong>{selectedBackupToRestore.record_counts?.follow_ups || 'All'}</strong>
                </div>
                <div className="restore-summary-row">
                  <span>Snapshot Date</span>
                  <strong>{formatDateTime(selectedBackupToRestore.created_at)}</strong>
                </div>
              </div>

              <div className="admin-delete-warning-banner">
                <span>
                  Restoring will overwrite current CRM records. This action cannot be undone.
                </span>
              </div>
            </div>

            <div className="admin-modal-footer">
              <button
                type="button"
                className="backups-secondary-btn"
                onClick={() => setSelectedBackupToRestore(null)}
                disabled={isRestoring}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger-confirm"
                onClick={handleConfirmRestore}
                disabled={isRestoring}
              >
                {isRestoring ? (
                  <>
                    <Loader2 size={14} className="spin-animate" />
                    <span>Restoring...</span>
                  </>
                ) : (
                  <>
                    <RotateCcw size={14} strokeWidth={2} />
                    <span>Restore Snapshot</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
