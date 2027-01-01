import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Table2,
  Trash2,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId } from '../lib/tenant';
import Skeleton from './common/Skeleton';
import '../styles/leads.css';
import '../styles/meta.css';
import '../styles/sheets.css';

const MAPPING_FIELDS = [
  { key: 'name', label: 'Full Name' },
  { key: 'phone', label: 'Phone Number' },
  { key: 'email', label: 'Email Address' },
  { key: 'city', label: 'City / Location' },
  { key: 'notes', label: 'Notes / Message' },
  { key: 'external_id', label: 'Lead / Row ID' },
  { key: 'campaign_name', label: 'Campaign Name' }
];

function isMissingTableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function formatSyncTime(iso) {
  if (!iso) return 'Not synced yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not synced yet';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function SquareSwitch({ checked, onClick, ariaLabel, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 40,
        height: 22,
        borderRadius: 6,
        border: checked ? '1px solid var(--accent-solid)' : '1px solid var(--border-strong)',
        background: checked ? 'var(--accent-solid)' : 'var(--surface-chip)',
        position: 'relative',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1,
        transition: 'background-color 0.15s ease, border-color 0.15s ease',
        flexShrink: 0,
        padding: 0
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 2,
          left: checked ? 20 : 2,
          width: 16,
          height: 16,
          borderRadius: 4,
          background: 'var(--surface-card)',
          transition: 'left 0.15s ease',
          boxShadow: 'var(--shadow-switch-thumb)'
        }}
      />
    </button>
  );
}

function SheetRowMenu({
  conn,
  isActive,
  isSyncing,
  isOpen,
  onOpenChange,
  onSync,
  onEdit,
  onDelete
}) {
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [pos, setPos] = useState({ top: 0, right: 0, openUp: false });

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuHeight = 168;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < menuHeight + 12 && rect.top > menuHeight;
      const right = Math.max(12, window.innerWidth - rect.right);
      setPos({
        top: openUp ? rect.top - 6 : rect.bottom + 6,
        right,
        openUp
      });
    };

    updatePosition();

    const handleMouseDown = (e) => {
      if (triggerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) {
        return;
      }
      onOpenChange(false);
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };

    const handleScroll = (e) => {
      if (menuRef.current?.contains(e.target)) return;
      onOpenChange(false);
    };

    const handleResize = () => onOpenChange(false);

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, onOpenChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="sheets-icon-btn"
        aria-label={`Actions for ${conn.name}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => onOpenChange(!isOpen)}
      >
        <MoreHorizontal size={15} />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            className="sheets-action-menu"
            role="menu"
            aria-label={`Actions for ${conn.name}`}
            style={{
              right: pos.right,
              top: pos.openUp ? undefined : pos.top,
              bottom: pos.openUp ? window.innerHeight - pos.top : undefined
            }}
          >
            <button
              type="button"
              role="menuitem"
              className="sheets-action-menu-item"
              disabled={!isActive || isSyncing}
              onClick={() => {
                onOpenChange(false);
                onSync();
              }}
            >
              <RefreshCw size={13} className={isSyncing ? 'meta-spin' : ''} />
              <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="sheets-action-menu-item"
              onClick={() => {
                onOpenChange(false);
                onEdit();
              }}
            >
              <Pencil size={13} />
              <span>Edit Settings</span>
            </button>
            <a
              href={conn.sheet_url}
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              className="sheets-action-menu-item"
              onClick={() => onOpenChange(false)}
            >
              <ExternalLink size={13} />
              <span>Open Sheet</span>
            </a>
            <div className="sheets-action-menu-divider" />
            <button
              type="button"
              role="menuitem"
              className="sheets-action-menu-item is-danger"
              onClick={() => {
                onOpenChange(false);
                onDelete();
              }}
            >
              <Trash2 size={13} />
              <span>Disconnect</span>
            </button>
          </div>,
          document.body
        )}
    </>
  );
}

function SheetsSelect({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  ariaLabel,
  size = 'md',
  allowEmpty = false
}) {
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 180, openUp: false });

  const normalizedValue = value ?? '';
  const selected = options.find((opt) => String(opt.value) === String(normalizedValue));
  const isEmpty = !selected || (selected.value === '' && !allowEmpty);

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const popWidth = Math.max(rect.width, 160);
      const maxHeight = 224;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < maxHeight + 16 && rect.top > maxHeight;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - popWidth - 12));
      setPos({
        top: openUp ? rect.top - 6 : rect.bottom + 6,
        left,
        width: popWidth,
        openUp
      });
    };

    updatePosition();

    const rafId = window.requestAnimationFrame(() => {
      const activeEl = popoverRef.current?.querySelector('.sheets-select-option.is-selected');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    });

    const handleMouseDown = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        popoverRef.current?.contains(e.target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScroll = (e) => {
      if (popoverRef.current?.contains(e.target)) return;
      setIsOpen(false);
    };

    const handleResize = () => setIsOpen(false);

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen]);

  const displayLabel = selected && selected.value !== ''
    ? selected.label
    : (selected && allowEmpty ? selected.label : placeholder);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`sheets-select-trigger${size === 'sm' ? ' is-sm' : ''}${isOpen ? ' is-open' : ''}${isEmpty ? ' is-placeholder' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={() => setIsOpen((prev) => !prev)}
      >
        <span className="sheets-select-label">{displayLabel}</span>
        <ChevronDown
          size={13}
          strokeWidth={2}
          className={`sheets-select-chevron${isOpen ? ' is-open' : ''}`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            className="sheets-select-popover"
            role="listbox"
            aria-label={ariaLabel}
            style={{
              left: pos.left,
              width: pos.width,
              top: pos.openUp ? undefined : pos.top,
              bottom: pos.openUp ? window.innerHeight - pos.top : undefined
            }}
          >
            {options.map((opt) => {
              const isSelected = String(opt.value) === String(normalizedValue);
              const isMuted = opt.value === '';
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`sheets-select-option${isSelected ? ' is-selected' : ''}${isMuted ? ' is-muted' : ''}`}
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                >
                  <span className="sheets-select-option-label">{opt.label}</span>
                  {isSelected && <Check size={13} strokeWidth={2.5} style={{ flexShrink: 0 }} />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

export default function GoogleSheetsIntegrationView({ currentUser, isTourDemo = false }) {
  const activeCompanyId = getActiveCompanyId() || currentUser?.company_id || null;

  const [connections, setConnections] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [isLoading, setIsLoading] = useState(!isTourDemo);
  const [missingTable, setMissingTable] = useState(false);

  const [feedback, setFeedback] = useState(null);
  const [syncingId, setSyncingId] = useState(null);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [serviceAccountEmail, setServiceAccountEmail] = useState('');
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Connect / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalStep, setModalStep] = useState(1);
  const [editingConn, setEditingConn] = useState(null);
  const [sheetUrl, setSheetUrl] = useState('');
  const [connName, setConnName] = useState('');
  const [spreadsheetTitle, setSpreadsheetTitle] = useState('');
  const [pipelineId, setPipelineId] = useState('');
  const [detectedHeaders, setDetectedHeaders] = useState([]);
  const [detectedRowCount, setDetectedRowCount] = useState(0);
  const [detectedMeta, setDetectedMeta] = useState({ spreadsheet_id: '', sheet_gid: '0' });
  const [availableTabs, setAvailableTabs] = useState([]);
  const [columnMapping, setColumnMapping] = useState({});
  const [onlyNewRows, setOnlyNewRows] = useState(true);
  const [isDetecting, setIsDetecting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);

  const loadData = async () => {
    if (isTourDemo || !activeCompanyId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [connRes, pipeRes, cfgRes] = await Promise.all([
        supabase
          .from('google_sheet_connections')
          .select('*')
          .eq('company_id', activeCompanyId)
          .order('created_at', { ascending: false }),
        supabase
          .from('pipelines')
          .select('id, name, is_default, pipeline_type')
          .eq('company_id', activeCompanyId)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true }),
        supabase.functions
          .invoke('google-sheets-sync', { body: { action: 'get_config' } })
          .catch(() => ({ data: null }))
      ]);

      if (cfgRes?.data?.service_account_email) {
        setServiceAccountEmail(cfgRes.data.service_account_email);
      }

      if (isMissingTableError(connRes.error)) {
        setMissingTable(true);
        setConnections([]);
      } else {
        setMissingTable(false);
        setConnections(Array.isArray(connRes.data) ? connRes.data : []);
      }

      const salesPipes = (pipeRes.data || []).filter(
        (p) => !p.pipeline_type || p.pipeline_type === 'sales'
      );
      setPipelines(salesPipes);
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to load Google Sheets connections.' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeCompanyId, isTourDemo]);

  const getDefaultPipelineId = () => {
    const def = pipelines.find((p) => p.is_default) || pipelines[0];
    return def?.id || '';
  };

  const openConnectModal = () => {
    setEditingConn(null);
    setModalStep(1);
    setSheetUrl('');
    setConnName('');
    setSpreadsheetTitle('');
    setPipelineId(getDefaultPipelineId());
    setDetectedHeaders([]);
    setDetectedRowCount(0);
    setDetectedMeta({ spreadsheet_id: '', sheet_gid: '0' });
    setAvailableTabs([]);
    setColumnMapping({});
    setOnlyNewRows(true);
    setModalError('');
    setIsModalOpen(true);
  };

  const openEditModal = (conn) => {
    setEditingConn(conn);
    setModalStep(2);
    setSheetUrl(conn.sheet_url || '');
    setConnName(conn.name || '');
    setSpreadsheetTitle(conn.name || '');
    setPipelineId(conn.pipeline_id || getDefaultPipelineId());
    setDetectedHeaders(Array.isArray(conn.detected_headers) ? conn.detected_headers : []);
    setDetectedRowCount(Number(conn.last_row_count) || 0);
    setDetectedMeta({
      spreadsheet_id: conn.spreadsheet_id || '',
      sheet_gid: conn.sheet_gid || '0'
    });
    setAvailableTabs([]);
    setColumnMapping(conn.column_mapping && typeof conn.column_mapping === 'object' ? conn.column_mapping : {});
    setOnlyNewRows(false);
    setModalError('');
    setIsModalOpen(true);
  };

  const handleCopyServiceEmail = () => {
    if (!serviceAccountEmail) return;
    try {
      navigator.clipboard.writeText(serviceAccountEmail);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDetectColumns = async (preferredGid = null) => {
    const trimmedUrl = sheetUrl.trim();
    if (!trimmedUrl) {
      setModalError('Paste a Google Sheet URL first.');
      return;
    }
    setIsDetecting(true);
    setModalError('');
    try {
      const { data, error } = await supabase.functions.invoke('google-sheets-sync', {
        body: {
          action: 'preview_sheet',
          sheet_url: trimmedUrl,
          ...(preferredGid !== null ? { sheet_gid: String(preferredGid) } : {})
        }
      });
      if (error || !data?.ok) {
        throw new Error(data?.error || error?.message || 'Could not read this Google Sheet.');
      }
      if (data.service_account_email) {
        setServiceAccountEmail(data.service_account_email);
      }
      const headers = Array.isArray(data.headers) ? data.headers : [];
      setDetectedHeaders(headers);
      setDetectedRowCount(Number(data.row_count) || 0);
      setAvailableTabs(Array.isArray(data.available_tabs) ? data.available_tabs : []);
      setDetectedMeta({
        spreadsheet_id: data.spreadsheet_id || '',
        sheet_gid: data.sheet_gid || '0'
      });
      setColumnMapping((prev) => {
        if (preferredGid !== null) {
          return data.suggested_mapping || {};
        }
        if (editingConn && Object.keys(prev).length > 0) {
          return { ...(data.suggested_mapping || {}), ...prev };
        }
        return data.suggested_mapping || {};
      });
      if (!connName.trim()) {
        setConnName(data.spreadsheet_title || 'Google Sheet Leads');
      }
      setSpreadsheetTitle(data.spreadsheet_title || connName.trim() || 'Google Sheet');
      setModalStep(2);
    } catch (err) {
      setModalError(
        err?.message ||
          (serviceAccountEmail
            ? `Could not read this sheet. Make sure ${serviceAccountEmail} is added as Viewer in Share settings.`
            : 'Could not detect columns. Make sure the sheet is shared properly.')
      );
    } finally {
      setIsDetecting(false);
    }
  };

  const handleSaveConnection = async (e) => {
    e.preventDefault();
    if (!activeCompanyId) return;
    if (!sheetUrl.trim()) {
      setModalError('Please enter a Google Sheet URL.');
      return;
    }
    if (!connName.trim()) {
      setModalError('Please enter a name for this sheet connection.');
      return;
    }
    if (detectedHeaders.length === 0) {
      setModalError('Click "Detect Columns" first so we can verify access and map fields.');
      return;
    }

    setIsSaving(true);
    setModalError('');
    const nowIso = new Date().toISOString();

    try {
      if (editingConn) {
        const { data: updated, error } = await supabase
          .from('google_sheet_connections')
          .update({
            name: connName.trim(),
            sheet_url: sheetUrl.trim(),
            spreadsheet_id: detectedMeta.spreadsheet_id || editingConn.spreadsheet_id,
            sheet_gid: detectedMeta.sheet_gid || editingConn.sheet_gid || '0',
            pipeline_id: pipelineId || null,
            column_mapping: columnMapping,
            detected_headers: detectedHeaders,
            updated_at: nowIso
          })
          .eq('id', editingConn.id)
          .eq('company_id', activeCompanyId)
          .select()
          .single();
        if (error) throw error;
        setConnections((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setIsModalOpen(false);
        setFeedback({ type: 'success', text: `Updated "${updated.name}".` });
        return;
      }

      const { data: inserted, error } = await supabase
        .from('google_sheet_connections')
        .insert([{
          company_id: activeCompanyId,
          name: connName.trim(),
          sheet_url: sheetUrl.trim(),
          spreadsheet_id: detectedMeta.spreadsheet_id,
          sheet_gid: detectedMeta.sheet_gid || '0',
          pipeline_id: pipelineId || null,
          entry_stage_id: 'new',
          column_mapping: columnMapping,
          detected_headers: detectedHeaders,
          is_active: true,
          created_by: currentUser?.name || currentUser?.email || 'Admin',
          created_at: nowIso,
          updated_at: nowIso
        }])
        .select()
        .single();
      if (error) throw error;

      setConnections((prev) => [inserted, ...prev]);
      setIsModalOpen(false);

      // Baseline existing rows or import immediately
      if (onlyNewRows) {
        const { data: baseRes } = await supabase.functions.invoke('google-sheets-sync', {
          body: { action: 'baseline_existing', connection_id: inserted.id }
        });
        setFeedback({
          type: 'success',
          text: `Connected "${inserted.name}". Skipped ${baseRes?.baselined ?? detectedRowCount} existing rows — new rows will sync every 2 minutes.`
        });
      } else {
        setSyncingId(inserted.id);
        const { data: syncRes } = await supabase.functions.invoke('google-sheets-sync', {
          body: { action: 'sync_connection', connection_id: inserted.id }
        });
        setSyncingId(null);
        setFeedback({
          type: 'success',
          text: `Connected "${inserted.name}" — imported ${syncRes?.imported ?? 0} lead${syncRes?.imported === 1 ? '' : 's'}.`
        });
      }
      loadData();
    } catch (err) {
      setModalError(err?.message || 'Failed to save Google Sheet connection.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncOne = async (conn) => {
    setSyncingId(conn.id);
    setFeedback(null);
    try {
      const { data, error } = await supabase.functions.invoke('google-sheets-sync', {
        body: { action: 'sync_connection', connection_id: conn.id }
      });
      if (error || data?.ok === false) {
        throw new Error(data?.error || error?.message || 'Sync failed.');
      }
      const imported = Number(data?.imported) || 0;
      const dups = Number(data?.duplicates) || 0;
      setFeedback({
        type: 'success',
        text: imported > 0 || dups > 0
          ? `"${conn.name}": imported ${imported} new lead${imported === 1 ? '' : 's'}${dups > 0 ? ` (${dups} duplicate${dups === 1 ? '' : 's'} merged)` : ''}.`
          : `"${conn.name}" is up to date — no new rows found.`
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to sync Google Sheet.' });
      await loadData();
    } finally {
      setSyncingId(null);
    }
  };

  const handleSyncAll = async () => {
    const active = connections.filter((c) => c.is_active !== false);
    if (active.length === 0) return;
    setIsSyncingAll(true);
    setFeedback(null);
    let totalImported = 0;
    let errors = 0;
    for (const conn of active) {
      try {
        const { data, error } = await supabase.functions.invoke('google-sheets-sync', {
          body: { action: 'sync_connection', connection_id: conn.id }
        });
        if (error || data?.ok === false) errors++;
        else totalImported += Number(data?.imported) || 0;
      } catch {
        errors++;
      }
    }
    setFeedback({
      type: errors > 0 ? 'error' : 'success',
      text: errors > 0
        ? `Synced sheets with ${errors} error${errors === 1 ? '' : 's'} (${totalImported} imported).`
        : `All ${active.length} sheet${active.length === 1 ? '' : 's'} synced — ${totalImported} new lead${totalImported === 1 ? '' : 's'} imported.`
    });
    setIsSyncingAll(false);
    await loadData();
  };

  const handleToggleActive = async (conn) => {
    const nextActive = conn.is_active === false;
    setConnections((prev) => prev.map((c) => (c.id === conn.id ? { ...c, is_active: nextActive } : c)));
    const { error } = await supabase
      .from('google_sheet_connections')
      .update({ is_active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', conn.id)
      .eq('company_id', activeCompanyId);
    if (error) {
      setConnections((prev) => prev.map((c) => (c.id === conn.id ? conn : c)));
      setFeedback({ type: 'error', text: 'Failed to update sheet sync status.' });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const { error } = await supabase
        .from('google_sheet_connections')
        .delete()
        .eq('id', deleteTarget.id)
        .eq('company_id', activeCompanyId);
      if (error) throw error;
      setConnections((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      setFeedback({ type: 'success', text: `"${deleteTarget.name}" removed. Existing leads are unchanged.` });
      setDeleteTarget(null);
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to remove sheet connection.' });
    } finally {
      setIsDeleting(false);
    }
  };

  const pipelineOptions = pipelines.map((p) => ({
    value: p.id,
    label: p.name
  }));

  const headerOptions = [
    { value: '', label: 'Not mapped' },
    ...detectedHeaders.map((h) => ({ value: h, label: h }))
  ];

  const visibleMappedCount = MAPPING_FIELDS.filter((f) => Boolean(columnMapping[f.key])).length;

  const activeCount = connections.filter((c) => c.is_active !== false).length;

  if (isLoading) {
    return (
      <div className="sheets-integration-view">
        <div className="fb-master-header">
          <div className="fb-master-title-group">
            <div className="fb-master-title-row">
              <h1 className="meta-master-title">Google Sheets</h1>
            </div>
          </div>
        </div>
        <div className="fb-panel">
          <div className="fb-panel-head">
            <span className="fb-panel-title">Google Sheets Connection</span>
          </div>
          <div style={{ padding: 20 }}>
            <Skeleton width="100%" height="56px" borderRadius="8px" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sheets-integration-view">
      {/* Master Header */}
      <div className="fb-master-header">
        <div className="fb-master-title-group">
          <div className="fb-master-title-row">
            <h1 className="meta-master-title">Google Sheets</h1>
          </div>
        </div>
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
            <Check size={16} className="fb-error-icon" />
          )}
          <span className="fb-error-text">{feedback.text}</span>
          <button
            type="button"
            className="fb-error-close"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      )}

      <div className="fb-morph-stack">
        {missingTable && (
          <div className="fb-panel sheets-notice-panel">
            Google Sheets tables are not deployed yet. Run{' '}
            <code style={{ fontSize: 12 }}>supabase/migrations/20270101_google_sheets_integration.sql</code>{' '}
            and deploy the <code style={{ fontSize: 12 }}>google-sheets-sync</code> Edge Function to activate live syncing.
          </div>
        )}

        {/* Connected Sheets Panel */}
        <div className="fb-panel">
          {connections.length === 0 ? (
            <>
              <div className="fb-panel-head">
                <span className="fb-panel-title">Google Sheets Connection</span>
              </div>
              <div className="fb-account-strip is-solo">
                <div className="fb-account-identity">
                  <div className="fb-brand-tile is-muted">
                    <Table2 size={18} color="var(--ink-subtle)" />
                  </div>
                  <div className="fb-account-meta">
                    <span className="fb-account-name">Connect with Google Sheets</span>
                    <span className="fb-account-sub">
                      Import new rows from Google Sheets into your pipeline automatically every 2 minutes.
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  className="fb-btn-primary"
                  onClick={openConnectModal}
                  disabled={missingTable}
                >
                  Connect Sheet
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="fb-panel-head fb-panel-head--flush">
                <div className="fb-panel-head-left">
                  <span className="fb-panel-title">Connected Sheets</span>
                  <span className="fb-panel-count">{connections.length}</span>
                  {activeCount > 0 && (
                    <span className="sheets-sync-pill">
                      <span className="sheets-sync-dot" />
                      Auto-sync · 2m
                    </span>
                  )}
                </div>
                <div className="fb-panel-head-actions fb-panel-head-actions--flush">
                  {activeCount > 0 && (
                    <button
                      type="button"
                      className="fb-head-cell"
                      onClick={handleSyncAll}
                      disabled={isSyncingAll || missingTable}
                    >
                      <RefreshCw size={13} className={isSyncingAll ? 'meta-spin' : ''} />
                      <span>{isSyncingAll ? 'Syncing...' : 'Sync All'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="fb-head-cell fb-head-cell--primary"
                    onClick={openConnectModal}
                    disabled={missingTable}
                  >
                    <Plus size={13} />
                    <span>Connect Sheet</span>
                  </button>
                </div>
              </div>
              <div className="sheets-list">
              {connections.map((conn) => {
                const isActive = conn.is_active !== false;
                const isSyncing = syncingId === conn.id;
                const total = Number(conn.total_imported) || 0;
                const pipelineName = pipelines.find((p) => p.id === conn.pipeline_id)?.name;
                return (
                  <div
                    key={conn.id}
                    className="fb-form-row"
                    style={{ opacity: isActive ? 1 : 0.65 }}
                  >
                    <div className="fb-account-identity" style={{ minWidth: 0, flex: '1 1 260px' }}>
                      <div className="fb-brand-tile">
                        <Table2 size={17} color="var(--ink-heading)" />
                      </div>
                      <div className="fb-account-meta" style={{ minWidth: 0 }}>
                        <a
                          href={conn.sheet_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="sheets-row-title-link"
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {conn.name}
                          </span>
                          <ExternalLink size={12} style={{ flexShrink: 0, color: 'var(--ink-muted)' }} />
                        </a>
                        <span className="fb-account-sub">
                          {!isActive ? 'Paused · ' : ''}
                          {pipelineName ? `${pipelineName} · ` : ''}
                          {total} lead{total === 1 ? '' : 's'} imported · {formatSyncTime(conn.last_synced_at)}
                        </span>
                        {conn.last_error && (
                          <span className="sheets-row-error">{conn.last_error}</span>
                        )}
                      </div>
                    </div>

                    <div className="sheets-row-actions">
                      {isSyncing && (
                        <span className="sheets-syncing-label">
                          <RefreshCw size={12} className="meta-spin" />
                          <span>Syncing...</span>
                        </span>
                      )}
                      <SquareSwitch
                        checked={isActive}
                        onClick={() => handleToggleActive(conn)}
                        ariaLabel={`Toggle sync for ${conn.name}`}
                      />
                      <SheetRowMenu
                        conn={conn}
                        isActive={isActive}
                        isSyncing={isSyncing}
                        isOpen={openMenuId === conn.id}
                        onOpenChange={(next) => setOpenMenuId(next ? conn.id : null)}
                        onSync={() => handleSyncOne(conn)}
                        onEdit={() => openEditModal(conn)}
                        onDelete={() => setDeleteTarget(conn)}
                      />
                    </div>
                  </div>
                );
              })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Connect / Edit Google Sheet Modal (Lead Details design system) */}
      {isModalOpen &&
        createPortal(
          <div className="lead-modal-backdrop" onClick={() => !isSaving && !isDetecting && setIsModalOpen(false)}>
            <div
              className="lead-modal-container lead-properties-modal sheets-properties-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div className="lead-modal-header lead-properties-header">
                <div className="lead-properties-header-content">
                  <div className="lead-properties-header-left">
                    <h2 className="lead-properties-modal-title">
                      {editingConn ? 'Edit Google Sheet' : 'Connect Google Sheet'}
                    </h2>
                    <div className="lead-properties-modal-subtitle">
                      {modalStep === 1 ? (
                        <span>Add the email below as Viewer in Google Sheets Share settings, then paste the link.</span>
                      ) : (
                        <>
                          <span>{spreadsheetTitle || connName || 'Google Sheet'}</span>
                          <span className="lead-properties-subtitle-dot">·</span>
                          <span>{detectedRowCount} row{detectedRowCount === 1 ? '' : 's'}</span>
                          <span className="lead-properties-subtitle-dot">·</span>
                          <span>{detectedHeaders.length} column{detectedHeaders.length === 1 ? '' : 's'}</span>
                          <span className="lead-properties-subtitle-dot">·</span>
                          <button
                            type="button"
                            className="sheets-subtitle-link"
                            onClick={() => {
                              setModalError('');
                              setModalStep(1);
                            }}
                          >
                            Change sheet
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="lead-properties-header-right">
                    <button
                      type="button"
                      className="lead-properties-close-btn"
                      onClick={() => !isSaving && !isDetecting && setIsModalOpen(false)}
                      disabled={isSaving || isDetecting}
                      aria-label="Close"
                    >
                      <X size={18} strokeWidth={2} />
                    </button>
                  </div>
                </div>
              </div>

              {modalStep === 1 ? (
                <form
                  className="lead-create-modal-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleDetectColumns(null);
                  }}
                >
                  <div className="lead-properties-body">
                    <div className="lead-admin-panel">
                      <div className="lead-admin-panel-head">
                        <span className="lead-admin-panel-title">Sheet Access</span>
                      </div>
                      <div className="lead-admin-rows">
                        <div className="lead-admin-row">
                          <div className="lead-admin-field">
                            {serviceAccountEmail ? 'Viewer Email' : 'Access'}
                          </div>
                          <div className="lead-admin-val">
                            {serviceAccountEmail ? (
                              <div className="sheets-inline-email-row">
                                <span className="sheets-inline-email" title={serviceAccountEmail}>
                                  {serviceAccountEmail}
                                </span>
                                <button
                                  type="button"
                                  className={`sheets-inline-copy-btn${copiedEmail ? ' is-copied' : ''}`}
                                  onClick={handleCopyServiceEmail}
                                  title={copiedEmail ? 'Copied' : 'Copy email'}
                                  aria-label={copiedEmail ? 'Copied email' : 'Copy viewer email'}
                                >
                                  {copiedEmail ? <Check size={14} strokeWidth={2.3} /> : <Copy size={14} />}
                                </button>
                              </div>
                            ) : (
                              <span style={{ fontSize: 13, color: 'var(--ink-muted-gray)' }}>
                                Share → Anyone with the link (Viewer)
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="lead-admin-row">
                          <label htmlFor="sheets-url-input" className="lead-admin-field">
                            Sheet URL
                          </label>
                          <div className="lead-admin-val">
                            <input
                              id="sheets-url-input"
                              type="url"
                              autoFocus
                              className="lead-prop-custom-input lead-inline-full-input"
                              value={sheetUrl}
                              onChange={(e) => {
                                setSheetUrl(e.target.value);
                                if (modalError) setModalError('');
                              }}
                              placeholder="https://docs.google.com/spreadsheets/d/..."
                              required
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {modalError && (
                      <div className="sheets-modal-error" role="alert">
                        <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>{modalError}</span>
                      </div>
                    )}
                  </div>

                  <div className="lead-modal-footer lead-properties-footer">
                    <div className="lead-properties-footer-left">
                      <span className="sheets-footer-meta">Step 1 of 2</span>
                    </div>
                    <div className="sheets-footer-actions">
                      <button
                        type="button"
                        className="lead-modal-cancel-btn"
                        onClick={() => setIsModalOpen(false)}
                        disabled={isDetecting}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="lead-modal-submit-btn"
                        disabled={isDetecting || !sheetUrl.trim()}
                      >
                        {isDetecting ? (
                          <>
                            <RefreshCw size={13} className="meta-spin" />
                            <span>Verifying...</span>
                          </>
                        ) : (
                          <>
                            <span>Verify &amp; Continue</span>
                            <ArrowRight size={13} />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <form className="lead-create-modal-form" onSubmit={handleSaveConnection}>
                  <div className="lead-properties-body">
                    {/* Configuration Panel */}
                    <div className="lead-admin-panel">
                      <div className="lead-admin-list-head" aria-hidden="true">
                        <span className="lead-admin-list-head-cell">Property</span>
                        <span className="lead-admin-list-head-cell">Details</span>
                      </div>
                      <div className="lead-admin-rows">
                        <div className="lead-admin-row">
                          <label htmlFor="sheets-name-input" className="lead-admin-field">
                            Source Name
                          </label>
                          <div className="lead-admin-val">
                            <input
                              id="sheets-name-input"
                              type="text"
                              className="lead-prop-custom-input"
                              value={connName}
                              onChange={(e) => setConnName(e.target.value)}
                              placeholder="e.g. Meta Leads – CapOasis"
                              required
                            />
                          </div>
                        </div>

                        {availableTabs.length > 1 && (
                          <div className="lead-admin-row">
                            <div className="lead-admin-field">Sheet Tab</div>
                            <div className="lead-admin-val">
                              <div className="lead-admin-select-slot">
                                <SheetsSelect
                                  value={detectedMeta.sheet_gid || ''}
                                  onChange={(nextGid) => handleDetectColumns(nextGid)}
                                  options={availableTabs.map((t) => ({
                                    value: t.sheetId,
                                    label: t.title
                                  }))}
                                  placeholder="Select a tab..."
                                  ariaLabel="Sheet tab"
                                />
                              </div>
                            </div>
                          </div>
                        )}

                        {pipelines.length > 0 && (
                          <div className="lead-admin-row">
                            <div className="lead-admin-field">Target Pipeline</div>
                            <div className="lead-admin-val">
                              <div className="lead-admin-select-slot">
                                <SheetsSelect
                                  value={pipelineId}
                                  onChange={setPipelineId}
                                  options={pipelineOptions}
                                  placeholder="Select a pipeline..."
                                  ariaLabel="Target pipeline"
                                />
                              </div>
                            </div>
                          </div>
                        )}

                        {!editingConn && detectedRowCount > 0 && (
                          <div className="lead-admin-row">
                            <div className="lead-admin-field">Existing Rows</div>
                            <div className="lead-admin-val">
                              <div className="sheets-segment" role="radiogroup" aria-label="Existing rows handling">
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={onlyNewRows}
                                  className={`sheets-segment-btn${onlyNewRows ? ' is-active' : ''}`}
                                  onClick={() => setOnlyNewRows(true)}
                                >
                                  Skip {detectedRowCount} existing
                                </button>
                                <button
                                  type="button"
                                  role="radio"
                                  aria-checked={!onlyNewRows}
                                  className={`sheets-segment-btn${!onlyNewRows ? ' is-active' : ''}`}
                                  onClick={() => setOnlyNewRows(false)}
                                >
                                  Import all {detectedRowCount}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Column Mapping Panel */}
                    <div className="lead-admin-panel">
                      <div className="lead-admin-panel-head">
                        <span className="lead-admin-panel-title">Column Mapping</span>
                        <span className="lead-admin-panel-count">
                          {visibleMappedCount}/{MAPPING_FIELDS.length}
                        </span>
                      </div>
                      <div className="lead-admin-rows">
                        {MAPPING_FIELDS.map((field) => {
                          const isMapped = Boolean(columnMapping[field.key]);
                          return (
                            <div key={field.key} className="lead-admin-row">
                              <div className="lead-admin-field">
                                <span className="sheets-mapping-field">
                                  <span className={`sheets-map-dot${isMapped ? ' is-mapped' : ''}`} />
                                  <span>{field.label}</span>
                                </span>
                              </div>
                              <div className="lead-admin-val">
                                <div className="lead-admin-select-slot">
                                  <SheetsSelect
                                    value={columnMapping[field.key] || ''}
                                    onChange={(val) =>
                                      setColumnMapping((prev) => ({ ...prev, [field.key]: val }))
                                    }
                                    options={headerOptions}
                                    placeholder="Not mapped"
                                    ariaLabel={`${field.label} column`}
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {modalError && (
                      <div className="sheets-modal-error" role="alert">
                        <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>{modalError}</span>
                      </div>
                    )}
                  </div>

                  <div className="lead-modal-footer lead-properties-footer">
                    <div className="lead-properties-footer-left">
                      <span className="sheets-footer-meta">
                        {editingConn ? 'Auto-syncs every 2 minutes' : 'Step 2 of 2 · Syncs every 2 minutes'}
                      </span>
                    </div>
                    <div className="sheets-footer-actions">
                      <button
                        type="button"
                        className="lead-modal-cancel-btn"
                        onClick={() => (editingConn ? setIsModalOpen(false) : setModalStep(1))}
                        disabled={isSaving}
                      >
                        {editingConn ? 'Cancel' : 'Back'}
                      </button>
                      <button
                        type="submit"
                        className="lead-modal-submit-btn"
                        disabled={isSaving || detectedHeaders.length === 0}
                      >
                        {isSaving ? 'Connecting...' : editingConn ? 'Save Changes' : 'Connect Sheet'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Delete Confirmation Modal */}
      {deleteTarget &&
        createPortal(
          <div className="meta-modal-backdrop" onClick={() => !isDeleting && setDeleteTarget(null)}>
            <div className="meta-modal" style={{ maxWidth: 400, width: '100%' }} onClick={(e) => e.stopPropagation()}>
              <div className="meta-modal-header">
                <h3 className="meta-modal-title" style={{ margin: 0 }}>Disconnect Google Sheet?</h3>
              </div>
              <div style={{ padding: '16px 20px 20px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                <p style={{ margin: '0 0 18px' }}>
                  <strong>{deleteTarget.name}</strong> will stop syncing new rows. Leads already imported into your pipeline will stay intact.
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="fb-btn-secondary fb-btn-sm"
                    onClick={() => setDeleteTarget(null)}
                    disabled={isDeleting}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    disabled={isDeleting}
                    style={{
                      height: 32,
                      padding: '0 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: '#dc2626',
                      color: '#ffffff',
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer'
                    }}
                  >
                    {isDeleting ? 'Removing...' : 'Disconnect'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
