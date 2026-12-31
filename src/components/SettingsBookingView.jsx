import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  Video,
  X
} from 'lucide-react';
import Skeleton from './common/Skeleton';
import { supabase } from '../lib/supabase';
import {
  BOOKING_DURATIONS,
  cancelCalendarBooking,
  createBookingLink,
  deleteBookingLink,
  detectMeetingProvider,
  fetchBookingPipelines,
  fetchMyBookingSetup,
  fetchMyBookingsHistory,
  formatBookingTimeRange,
  getBookingPublicUrl,
  slugifyHandle,
  slugifyLink,
  updateBookingLink,
  upsertBookingProfile
} from '../lib/bookings';
import '../styles/leads.css';
import '../styles/admin.css';
import '../styles/booking.css';

const WEEKDAY_OPTIONS = [
  { id: 0, label: 'Sun' },
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' }
];

const TIME_OPTIONS = Array.from({ length: 33 }, (_, i) => {
  const totalMin = 7 * 60 + i * 30;
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  const value = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  const label = `${h12}:${String(mm).padStart(2, '0')} ${period}`;
  return { value, label };
});

function toMinutes(timeStr) {
  const [h, m] = String(timeStr || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatDurationRange(start, end) {
  const diff = toMinutes(end) - toMinutes(start);
  if (diff <= 0) return '';
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs === 0) return `${mins} min`;
  if (mins === 0) return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'}`;
  return `${hrs}h ${mins}m`;
}

function BookingTimeSelect({ value, onChange, minValue = null, ariaLabel, isOpen, onOpenChange }) {
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 152, openUp: false });

  const selected = TIME_OPTIONS.find((t) => t.value === value) || TIME_OPTIONS[0];

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const popWidth = 152;
      const maxHeight = 240;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < 256 && rect.top > maxHeight;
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
      const activeEl = popoverRef.current?.querySelector('.booking-time-option.is-selected');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'center' });
      }
    });

    const handleMouseDown = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        popoverRef.current?.contains(e.target)
      ) {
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

    const handleResize = () => onOpenChange(false);

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, onOpenChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`booking-time-trigger${isOpen ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={() => onOpenChange(!isOpen)}
      >
        <span>{selected?.label || value}</span>
        <ChevronDown
          size={13}
          strokeWidth={2}
          className={`booking-time-chevron${isOpen ? ' is-open' : ''}`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            className="booking-time-popover"
            role="listbox"
            aria-label={ariaLabel}
            style={{
              left: pos.left,
              width: pos.width,
              top: pos.openUp ? undefined : pos.top,
              bottom: pos.openUp ? window.innerHeight - pos.top : undefined
            }}
          >
            {TIME_OPTIONS.map((t) => {
              const isSelected = t.value === value;
              const isDisabled = Boolean(minValue && t.value <= minValue);
              return (
                <button
                  key={t.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={isDisabled}
                  className={`booking-time-option${isSelected ? ' is-selected' : ''}`}
                  onClick={() => {
                    onChange(t.value);
                    onOpenChange(false);
                  }}
                >
                  <span>{t.label}</span>
                  {isSelected && <Check size={13} strokeWidth={2.5} />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

function BookingLinkMenu({ url, linkTitle, isOpen, onOpenChange, onEdit, onDelete }) {
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [pos, setPos] = useState({ top: 0, right: 0, openUp: false });

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuHeight = 136;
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

    const handleResize = () => onOpenChange(false);

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, onOpenChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="booking-icon-btn"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`More actions for ${linkTitle}`}
        title="More actions"
        onClick={() => onOpenChange(!isOpen)}
      >
        <MoreHorizontal size={15} />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            className="booking-action-menu"
            role="menu"
            style={{
              right: pos.right,
              top: pos.openUp ? undefined : pos.top,
              bottom: pos.openUp ? window.innerHeight - pos.top : undefined
            }}
          >
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="booking-action-menu-item"
                role="menuitem"
                onClick={() => onOpenChange(false)}
              >
                <ExternalLink size={13} />
                <span>Open preview</span>
              </a>
            )}
            <button
              type="button"
              className="booking-action-menu-item"
              role="menuitem"
              onClick={() => {
                onOpenChange(false);
                onEdit();
              }}
            >
              <Pencil size={13} />
              <span>Edit</span>
            </button>
            <div className="booking-action-menu-divider" />
            <button
              type="button"
              className="booking-action-menu-item is-danger"
              role="menuitem"
              onClick={() => {
                onOpenChange(false);
                onDelete();
              }}
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </button>
          </div>,
          document.body
        )}
    </>
  );
}

function formatDurationLabel(mins) {
  const total = Number(mins) || 30;
  const hrs = Math.floor(total / 60);
  const rem = total % 60;
  if (hrs === 0) return `${rem} min`;
  if (rem === 0) return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'}`;
  return `${hrs} hr ${rem} min`;
}

function formatShortDuration(mins) {
  const total = Number(mins) || 30;
  const hrs = Math.floor(total / 60);
  const rem = total % 60;
  if (hrs === 0) return `${rem}m`;
  if (rem === 0) return `${hrs}h`;
  return `${hrs}h ${rem}m`;
}

function BookingDurationSelect({ value, onChange, isOpen, onOpenChange }) {
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 220, openUp: false });

  const numericValue = Number(value) || 30;
  const durationList = BOOKING_DURATIONS.includes(numericValue)
    ? BOOKING_DURATIONS
    : [...BOOKING_DURATIONS, numericValue].sort((a, b) => a - b);

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const popWidth = Math.max(220, rect.width);
      const maxHeight = 240;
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
      const activeEl = popoverRef.current?.querySelector('.booking-time-option.is-selected');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'center' });
      }
    });

    const handleMouseDown = (e) => {
      if (triggerRef.current?.contains(e.target) || popoverRef.current?.contains(e.target)) {
        return;
      }
      onOpenChange(false);
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };

    const handleResize = () => onOpenChange(false);

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, onOpenChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`booking-time-trigger booking-pipeline-trigger${isOpen ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Meeting Duration"
        onClick={() => onOpenChange(!isOpen)}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {formatDurationLabel(numericValue)}
        </span>
        <ChevronDown
          size={13}
          strokeWidth={2}
          className={`booking-time-chevron${isOpen ? ' is-open' : ''}`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            className="booking-time-popover booking-pipeline-popover"
            role="listbox"
            aria-label="Meeting Duration"
            style={{
              left: pos.left,
              width: pos.width,
              top: pos.openUp ? undefined : pos.top,
              bottom: pos.openUp ? window.innerHeight - pos.top : undefined
            }}
          >
            {durationList.map((mins) => {
              const isSelected = mins === numericValue;
              return (
                <button
                  key={mins}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`booking-time-option${isSelected ? ' is-selected' : ''}`}
                  onClick={() => {
                    onChange(mins);
                    onOpenChange(false);
                  }}
                >
                  <span>{formatDurationLabel(mins)}</span>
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

function BookingPipelineSelect({ value, pipelines, onChange, isOpen, onOpenChange }) {
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 220, openUp: false });

  const options = pipelines.map((p) => ({
    value: p.id,
    label: `${p.name}${p.is_default && pipelines.length > 1 ? ' (Default)' : ''}`
  }));
  const selected = options.find((o) => o.value === value) || options[0] || { value: '', label: 'Default Pipeline' };

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const popWidth = Math.max(220, rect.width);
      const maxHeight = 220;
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

    const handleMouseDown = (e) => {
      if (triggerRef.current?.contains(e.target) || popoverRef.current?.contains(e.target)) {
        return;
      }
      onOpenChange(false);
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };

    const handleResize = () => onOpenChange(false);

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, onOpenChange]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`booking-time-trigger booking-pipeline-trigger${isOpen ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Target Pipeline"
        onClick={() => onOpenChange(!isOpen)}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selected.label}
        </span>
        <ChevronDown
          size={13}
          strokeWidth={2}
          className={`booking-time-chevron${isOpen ? ' is-open' : ''}`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            className="booking-time-popover booking-pipeline-popover"
            role="listbox"
            aria-label="Target Pipeline"
            style={{
              left: pos.left,
              width: pos.width,
              top: pos.openUp ? undefined : pos.top,
              bottom: pos.openUp ? window.innerHeight - pos.top : undefined
            }}
          >
            {options.map((opt) => {
              const isSelected = opt.value === (value || '');
              return (
                <button
                  key={opt.value || '__default__'}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`booking-time-option${isSelected ? ' is-selected' : ''}`}
                  onClick={() => {
                    onChange(opt.value);
                    onOpenChange(false);
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {opt.label}
                  </span>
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
        width: 44,
        height: 24,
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
          left: checked ? 22 : 2,
          width: 18,
          height: 18,
          borderRadius: 4,
          background: 'var(--surface-card)',
          transition: 'left 0.15s ease',
          boxShadow: 'var(--shadow-switch-thumb)'
        }}
      />
    </button>
  );
}

const DEFAULT_BOOKING_TIMEZONE = 'Asia/Kolkata';

const BOOKING_LOG_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'past', label: 'Past' },
  { id: 'cancelled', label: 'Cancelled' }
];

function getBookingStatusKind(booking, nowMs = Date.now()) {
  if (booking?.status === 'cancelled') return 'cancelled';
  const refTime = new Date(booking?.end_time || booking?.start_time || 0).getTime();
  if (Number.isFinite(refTime) && refTime >= nowMs) return 'upcoming';
  return 'past';
}

function formatScheduledDate(iso, timeZone = DEFAULT_BOOKING_TIMEZONE) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const nowYear = new Date().toLocaleDateString('en-US', { year: 'numeric', timeZone });
  const itemYear = d.toLocaleDateString('en-US', { year: 'numeric', timeZone });
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(nowYear !== itemYear ? { year: 'numeric' } : {}),
    timeZone
  });
}

function formatBookedAt(iso, timeZone = DEFAULT_BOOKING_TIMEZONE) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin >= 0 && diffMin < 1) return 'Booked just now';
  if (diffMin >= 1 && diffMin < 60) return `Booked ${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs >= 1 && diffHrs < 24) return `Booked ${diffHrs}h ago`;
  const label = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone
  });
  return `Booked ${label}`;
}

const EMPTY_LINK_FORM = {
  title: '',
  duration_minutes: 30,
  meeting_url: '',
  description: '',
  pipeline_id: '',
  create_lead_and_followup: true
};

export default function SettingsBookingView({ currentUser, isTourDemo = false }) {
  const userId = currentUser?.id;
  const companyId = currentUser?.company_id || currentUser?.companyId;

  const [loading, setLoading] = useState(!isTourDemo);
  const [missingTable, setMissingTable] = useState(false);

  // Profile state
  const [savedProfile, setSavedProfile] = useState(null);
  const [handle, setHandle] = useState(() => slugifyHandle(currentUser?.name || currentUser?.email?.split('@')[0] || ''));
  const [displayName, setDisplayName] = useState(() => currentUser?.name || '');
  const [headline, setHeadline] = useState(() => currentUser?.job_title || '');
  const [timezone, setTimezone] = useState(() => currentUser?.timezone || DEFAULT_BOOKING_TIMEZONE);
  const [availableDays, setAvailableDays] = useState([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('18:00');
  const [openTimePicker, setOpenTimePicker] = useState(null);

  const handleStartTimeChange = (nextStart) => {
    setStartTime(nextStart);
    if (nextStart >= endTime) {
      const targetMin = toMinutes(nextStart) + 60;
      const nextEnd =
        TIME_OPTIONS.find((t) => toMinutes(t.value) >= targetMin) ||
        TIME_OPTIONS.find((t) => t.value > nextStart) ||
        TIME_OPTIONS[TIME_OPTIONS.length - 1];
      if (nextEnd) setEndTime(nextEnd.value);
    }
  };
  const [isAccepting, setIsAccepting] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedFlash, setProfileSavedFlash] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Links state
  const [links, setLinks] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [copiedId, setCopiedId] = useState(null);
  const [openLinkMenuId, setOpenLinkMenuId] = useState(null);
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [isDurationPickerOpen, setIsDurationPickerOpen] = useState(false);
  const [isPipelinePickerOpen, setIsPipelinePickerOpen] = useState(false);
  const [editingLink, setEditingLink] = useState(null);
  const [linkForm, setLinkForm] = useState(EMPTY_LINK_FORM);
  const [savingLink, setSavingLink] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Booked meetings log state
  const [bookings, setBookings] = useState([]);
  const [bookingFilter, setBookingFilter] = useState('all');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (isTourDemo) {
      const demoHandle = slugifyHandle(currentUser?.name || 'alex-mehta') || 'alex-mehta';
      setSavedProfile({
        id: 'demo-prof',
        handle: demoHandle,
        display_name: currentUser?.name || 'Alex Mehta',
        headline: 'Product Specialist',
        timezone: DEFAULT_BOOKING_TIMEZONE,
        available_days: [1, 2, 3, 4, 5],
        start_time: '10:00',
        end_time: '18:00',
        buffer_minutes: 0,
        is_active: true
      });
      setPipelines([{ id: 'demo-pipe', name: 'Sales Pipeline', is_default: true }]);
      setLinks([
        {
          id: 'demo-link-1',
          title: '30 Min Product Demo',
          slug: '30-min-demo',
          duration_minutes: 30,
          meeting_url: 'https://meet.google.com/abc-defg-hij',
          description: 'Walkthrough of pipelines, WhatsApp inbox, and automation.',
          pipeline_id: 'demo-pipe',
          create_lead_and_followup: true,
          is_active: true
        }
      ]);
      const sampleStart = new Date(Date.now() + 2 * 60 * 60 * 1000);
      const sampleEnd = new Date(sampleStart.getTime() + 30 * 60 * 1000);
      setBookings([
        {
          id: 'demo-book-1',
          link_title: '30 Min Product Demo',
          meeting_url: 'https://meet.google.com/abc-defg-hij',
          guest_name: 'Riya Sharma',
          guest_email: 'riya@acme.in',
          guest_phone: '9876543210',
          guest_notes: 'Interested in WhatsApp automation for a 10-person team.',
          start_time: sampleStart.toISOString(),
          end_time: sampleEnd.toISOString(),
          status: 'confirmed',
          created_at: new Date(Date.now() - 45 * 60 * 1000).toISOString()
        }
      ]);
      setLoading(false);
      return undefined;
    }

    let active = true;
    async function load() {
      if (!userId || !companyId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [res, pipeList, historyRes] = await Promise.all([
          fetchMyBookingSetup(userId, companyId),
          fetchBookingPipelines(companyId, currentUser),
          fetchMyBookingsHistory(userId, companyId).catch(() => ({ bookings: [], missingTable: false }))
        ]);
        if (!active) return;
        setPipelines(Array.isArray(pipeList) ? pipeList : []);
        setMissingTable(Boolean(res.missingTable));
        if (res.profile) {
          setSavedProfile(res.profile);
          setHandle(res.profile.handle || '');
          setDisplayName(res.profile.display_name || currentUser?.name || '');
          setHeadline(res.profile.headline || '');
          setTimezone(res.profile.timezone || DEFAULT_BOOKING_TIMEZONE);
          setAvailableDays(
            Array.isArray(res.profile.available_days) && res.profile.available_days.length > 0
              ? res.profile.available_days.map(Number)
              : [1, 2, 3, 4, 5]
          );
          setStartTime(res.profile.start_time || '10:00');
          setEndTime(res.profile.end_time || '18:00');
          setIsAccepting(res.profile.is_active !== false);
        }
        setLinks(Array.isArray(res.links) ? res.links : []);
        setBookings(Array.isArray(historyRes?.bookings) ? historyRes.bookings : []);
      } catch (err) {
        if (active) setProfileError(err?.message || 'Failed to load booking settings.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [userId, companyId, isTourDemo]);

  useEffect(() => {
    if (isTourDemo || !userId || !companyId || missingTable) return undefined;
    const channel = supabase
      .channel(`settings-bookings-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'meeting_bookings',
          filter: `user_id=eq.${userId}`
        },
        () => {
          fetchMyBookingsHistory(userId, companyId)
            .then((res) => {
              if (!res.missingTable) {
                setBookings(Array.isArray(res.bookings) ? res.bookings : []);
              }
            })
            .catch(() => {});
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, companyId, isTourDemo, missingTable]);

  const handleCopy = (url, key) => {
    try {
      navigator.clipboard.writeText(url);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const toggleDay = (dayId) => {
    setAvailableDays((prev) => {
      if (prev.includes(dayId)) {
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== dayId);
      }
      return [...prev, dayId].sort();
    });
  };

  const handleSaveProfile = async () => {
    if (isTourDemo) {
      setProfileSavedFlash(true);
      setTimeout(() => setProfileSavedFlash(false), 1800);
      return;
    }
    setSavingProfile(true);
    setProfileError('');
    try {
      const saved = await upsertBookingProfile(userId, companyId, {
        handle,
        display_name: displayName,
        headline,
        timezone,
        available_days: availableDays,
        start_time: startTime,
        end_time: endTime,
        buffer_minutes: 0,
        is_active: isAccepting
      });
      setSavedProfile(saved);
      setHandle(saved.handle);
      setProfileSavedFlash(true);
      setTimeout(() => setProfileSavedFlash(false), 2000);
      window.dispatchEvent(new CustomEvent('crm-booking-setup-updated'));
    } catch (err) {
      setProfileError(err?.message || 'Could not save booking profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleAccepting = async () => {
    const nextVal = !isAccepting;
    setIsAccepting(nextVal);
    setProfileError('');
    if (isTourDemo) {
      setProfileSavedFlash(true);
      setTimeout(() => setProfileSavedFlash(false), 1600);
      return;
    }
    setSavingProfile(true);
    try {
      const saved = await upsertBookingProfile(userId, companyId, {
        handle,
        display_name: displayName,
        headline,
        timezone,
        available_days: availableDays,
        start_time: startTime,
        end_time: endTime,
        buffer_minutes: 0,
        is_active: nextVal
      });
      setSavedProfile(saved);
      setHandle(saved.handle);
      setProfileSavedFlash(true);
      setTimeout(() => setProfileSavedFlash(false), 1600);
      window.dispatchEvent(new CustomEvent('crm-booking-setup-updated'));
    } catch (err) {
      setIsAccepting(!nextVal);
      setProfileError(err?.message || 'Could not update booking availability.');
    } finally {
      setSavingProfile(false);
    }
  };

  const getDefaultAccessiblePipelineId = (pipeList) => {
    if (!Array.isArray(pipeList) || pipeList.length === 0) return '';
    return (pipeList.find((p) => p.is_default) || pipeList[0])?.id || '';
  };

  const openCreateLink = () => {
    setEditingLink(null);
    setLinkForm({
      ...EMPTY_LINK_FORM,
      pipeline_id: getDefaultAccessiblePipelineId(pipelines)
    });
    setLinkError('');
    setIsDurationPickerOpen(false);
    setIsPipelinePickerOpen(false);
    setIsLinkModalOpen(true);
  };

  const openEditLink = (link) => {
    setEditingLink(link);
    const hasAccessToExisting = pipelines.some((p) => p.id === link.pipeline_id);
    setLinkForm({
      title: link.title || '',
      duration_minutes: Number(link.duration_minutes) || 30,
      meeting_url: link.meeting_url || '',
      description: link.description || '',
      pipeline_id: hasAccessToExisting ? link.pipeline_id : getDefaultAccessiblePipelineId(pipelines),
      create_lead_and_followup: true
    });
    setLinkError('');
    setIsDurationPickerOpen(false);
    setIsPipelinePickerOpen(false);
    setIsLinkModalOpen(true);
  };

  const handleSaveLink = async (e) => {
    e.preventDefault();
    const derivedSlug = slugifyLink(linkForm.title);
    if (!linkForm.title.trim() || !derivedSlug) {
      setLinkError('Please enter a meeting title.');
      return;
    }
    const parsedDuration = Math.round(Number(linkForm.duration_minutes));
    if (!Number.isFinite(parsedDuration) || parsedDuration < 5 || parsedDuration > 120) {
      setLinkError('Please select a duration between 5 minutes and 2 hours.');
      return;
    }
    if (isTourDemo) {
      setIsLinkModalOpen(false);
      return;
    }
    if (!savedProfile?.id) {
      setLinkError('Save your booking profile first.');
      return;
    }
    setSavingLink(true);
    setLinkError('');
    try {
      const payload = {
        ...linkForm,
        pipeline_id: linkForm.pipeline_id || getDefaultAccessiblePipelineId(pipelines) || null,
        duration_minutes: parsedDuration,
        create_lead_and_followup: true,
        slug: derivedSlug
      };
      if (editingLink) {
        const updated = await updateBookingLink(editingLink.id, userId, payload);
        setLinks((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      } else {
        const created = await createBookingLink(userId, companyId, savedProfile.id, payload);
        setLinks((prev) => [...prev, created]);
      }
      setIsLinkModalOpen(false);
      window.dispatchEvent(new CustomEvent('crm-booking-setup-updated'));
    } catch (err) {
      setLinkError(err?.message || 'Failed to save meeting link.');
    } finally {
      setSavingLink(false);
    }
  };

  const handleToggleLinkActive = async (link) => {
    if (isTourDemo) return;
    const nextActive = link.is_active === false;
    setLinks((prev) => prev.map((l) => (l.id === link.id ? { ...l, is_active: nextActive } : l)));
    try {
      await updateBookingLink(link.id, userId, { is_active: nextActive });
      window.dispatchEvent(new CustomEvent('crm-booking-setup-updated'));
    } catch {
      setLinks((prev) => prev.map((l) => (l.id === link.id ? link : l)));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (isTourDemo) {
      setDeleteTarget(null);
      return;
    }
    setDeleting(true);
    try {
      await deleteBookingLink(deleteTarget.id, userId);
      setLinks((prev) => prev.filter((l) => l.id !== deleteTarget.id));
      setDeleteTarget(null);
      window.dispatchEvent(new CustomEvent('crm-booking-setup-updated'));
    } catch (err) {
      setLinkError(err?.message || 'Failed to delete meeting link.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    if (isTourDemo) {
      setBookings((prev) =>
        prev.map((b) => (b.id === cancelTarget.id ? { ...b, status: 'cancelled' } : b))
      );
      setCancelTarget(null);
      return;
    }
    setCancelling(true);
    try {
      await cancelCalendarBooking(cancelTarget, userId);
      setBookings((prev) =>
        prev.map((b) => (b.id === cancelTarget.id ? { ...b, status: 'cancelled' } : b))
      );
      setCancelTarget(null);
    } catch (err) {
      setProfileError(err?.message || 'Failed to cancel booking.');
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  };

  const bookingCounts = useMemo(() => {
    const nowMs = Date.now();
    const counts = { all: bookings.length, upcoming: 0, past: 0, cancelled: 0 };
    for (const b of bookings) {
      counts[getBookingStatusKind(b, nowMs)] += 1;
    }
    return counts;
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    const nowMs = Date.now();
    const list =
      bookingFilter === 'all'
        ? bookings.slice()
        : bookings.filter((b) => getBookingStatusKind(b, nowMs) === bookingFilter);
    list.sort((a, b) => {
      const ta = new Date(a.start_time || 0).getTime();
      const tb = new Date(b.start_time || 0).getTime();
      return bookingFilter === 'upcoming' ? ta - tb : tb - ta;
    });
    return list;
  }, [bookings, bookingFilter]);

  const originPrefix =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin.replace(/^https?:\/\//, '')}/book/`
      : 'simplecrm/book/';

  const activeProfileUrl = savedProfile?.handle ? getBookingPublicUrl(savedProfile.handle) : '';

  if (loading) {
    return (
      <div className="admin-view-container">
        <div className="admin-view-inner" style={{ maxWidth: 820 }}>
          <div className="lead-admin-panel" style={{ padding: 20 }}>
            <Skeleton width="35%" height={16} style={{ marginBottom: 16 }} />
            <Skeleton width="100%" height={40} style={{ marginBottom: 12 }} />
            <Skeleton width="100%" height={40} style={{ marginBottom: 12 }} />
            <Skeleton width="70%" height={40} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-view-container">
      <div className="admin-view-inner" style={{ maxWidth: 820 }}>
        {missingTable && (
          <div
            className="lead-admin-panel"
            style={{
              padding: '14px 18px',
              marginBottom: 16,
              fontSize: 13,
              color: 'var(--ink-secondary)',
              background: 'var(--surface-subtle)'
            }}
          >
            Booking tables are not set up yet. Run{' '}
            <code style={{ fontSize: 12 }}>supabase/migrations/20261230_booking_links.sql</code>{' '}
            once in your Supabase SQL Editor to enable Booking Links.
          </div>
        )}

        {/* Panel 1: Booking Profile */}
        <div className="lead-admin-panel">
          <div
            className="lead-admin-list-head"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingRight: 16 }}
          >
            <span
              className="lead-admin-list-head-cell"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Link2 size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
              Booking Profile
            </span>
            <div className="booking-head-right">
              {profileSavedFlash ? (
                <span className="booking-saved-flash">
                  <Check size={13} strokeWidth={2.5} />
                  Saved
                </span>
              ) : (
                <span className="lead-admin-list-head-cell">
                  {isAccepting ? 'Availability' : 'Paused'}
                </span>
              )}
              <SquareSwitch
                checked={isAccepting}
                onClick={handleToggleAccepting}
                disabled={savingProfile || missingTable}
                ariaLabel="Accepting bookings"
              />
            </div>
          </div>

          {!isAccepting && (
            <div
              className="booking-paused-bar"
              style={profileError ? { color: 'var(--status-danger-text, #dc2626)' } : undefined}
            >
              {profileError || 'Bookings are paused — turn on availability to accept meetings and manage links.'}
            </div>
          )}

          <div
            className={`booking-collapsible${isAccepting ? '' : ' is-collapsed'}`}
            aria-hidden={!isAccepting}
          >
            <div className="booking-collapsible-inner">
              <div className="lead-admin-rows profile-table-rows">
            {/* Booking URL */}
            <div className="lead-admin-row">
              <div className="lead-admin-field">Booking URL</div>
              <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 12 }}>
                <div className="booking-url-inline">
                  <span className="booking-url-prefix">{originPrefix}</span>
                  <input
                    type="text"
                    className="booking-url-input"
                    value={handle}
                    size={Math.max((handle || 'your-name').length, 6)}
                    onChange={(e) => setHandle(e.target.value)}
                    onBlur={() => setHandle((h) => slugifyHandle(h))}
                    placeholder="your-name"
                    aria-label="Booking handle"
                  />
                  {activeProfileUrl && (
                    <button
                      type="button"
                      className={`booking-inline-copy-btn${copiedId === 'profile' ? ' is-copied' : ''}`}
                      onClick={() => handleCopy(activeProfileUrl, 'profile')}
                      title={copiedId === 'profile' ? 'Copied!' : 'Copy booking URL'}
                      aria-label="Copy booking URL"
                    >
                      {copiedId === 'profile' ? <Check size={13} strokeWidth={2.4} /> : <Copy size={13} />}
                    </button>
                  )}
                </div>
                {activeProfileUrl && (
                  <a
                    href={activeProfileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="booking-icon-btn"
                    title="Open booking page"
                    style={{ flexShrink: 0 }}
                  >
                    <ExternalLink size={13} />
                  </a>
                )}
              </div>
            </div>

            {/* Display Name */}
            <div className="lead-admin-row">
              <div className="lead-admin-field">Display Name</div>
              <div className="lead-admin-val">
                <input
                  type="text"
                  className="profile-inline-input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your name shown to guests"
                />
              </div>
            </div>

            {/* Job Title */}
            <div className="lead-admin-row">
              <div className="lead-admin-field">Job Title</div>
              <div className="lead-admin-val">
                <input
                  type="text"
                  className="profile-inline-input"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="e.g. Sales Specialist (optional)"
                />
              </div>
            </div>

            {/* Available Days */}
            <div className="lead-admin-row">
              <div className="lead-admin-field">Available Days</div>
              <div className="lead-admin-val booking-inline-row-pad" style={{ gap: 6, flexWrap: 'wrap' }}>
                {WEEKDAY_OPTIONS.map((d) => {
                  const active = availableDays.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={`booking-day-btn ${active ? 'is-active' : ''}`}
                      onClick={() => toggleDay(d.id)}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Working Hours */}
            <div className="lead-admin-row" style={{ borderBottom: 'none' }}>
              <div className="lead-admin-field">Working Hours</div>
              <div className="lead-admin-val booking-inline-row-pad" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <BookingTimeSelect
                  value={startTime}
                  onChange={handleStartTimeChange}
                  ariaLabel="Start time"
                  isOpen={openTimePicker === 'start'}
                  onOpenChange={(next) => setOpenTimePicker(next ? 'start' : null)}
                />
                <span className="booking-hours-sep" aria-hidden="true">to</span>
                <BookingTimeSelect
                  value={endTime}
                  onChange={setEndTime}
                  minValue={startTime}
                  ariaLabel="End time"
                  isOpen={openTimePicker === 'end'}
                  onOpenChange={(next) => setOpenTimePicker(next ? 'end' : null)}
                />
                {formatDurationRange(startTime, endTime) && (
                  <span className="booking-hours-duration">
                    {formatDurationRange(startTime, endTime)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="profile-card-footer">
            <div style={{ fontSize: 12.5, color: 'var(--status-danger-text, #dc2626)' }}>
              {profileError || ''}
            </div>
            <button
              type="button"
              className="booking-save-btn"
              onClick={handleSaveProfile}
              disabled={savingProfile || missingTable}
            >
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
            </div>
          </div>
        </div>

        {/* Panel 2: Online Meeting Links */}
        <div
          className={`booking-collapsible booking-links-collapsible${isAccepting ? '' : ' is-collapsed'}`}
          aria-hidden={!isAccepting}
        >
          <div className="booking-collapsible-inner">
        <div className="lead-admin-panel">
          <div
            className="lead-admin-list-head"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingRight: 14
            }}
          >
            <span
              className="lead-admin-list-head-cell"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Video size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
              Meeting Links
            </span>
            <button
              type="button"
              className="booking-head-action-btn"
              onClick={openCreateLink}
              disabled={!savedProfile?.id || missingTable}
              title={!savedProfile?.id ? 'Save your Booking Profile first' : 'Create a new online meeting link'}
            >
              <Plus size={13} strokeWidth={2.2} />
              <span>New Link</span>
            </button>
          </div>

          {links.length === 0 ? (
            <div style={{ padding: '32px 20px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: 13.5 }}>
              {savedProfile?.id ? (
                <>
                  <p style={{ margin: '0 0 12px' }}>No meeting links yet. Create one to share with prospects.</p>
                  <button type="button" className="booking-outline-btn" onClick={openCreateLink} style={{ height: 34, padding: '0 14px' }}>
                    Create your first link
                  </button>
                </>
              ) : (
                <p style={{ margin: 0 }}>Save your Booking Profile above to create your first online meeting link.</p>
              )}
            </div>
          ) : (
            <div className="lead-admin-rows">
              {links.map((link) => {
                const url = savedProfile?.handle ? getBookingPublicUrl(savedProfile.handle, link.slug) : '';
                const provider = detectMeetingProvider(link.meeting_url);
                const isActive = link.is_active !== false;
                const targetPipe = link.pipeline_id
                  ? pipelines.find((p) => p.id === link.pipeline_id)
                  : null;
                const metaParts = [
                  `/book/${savedProfile?.handle}/${link.slug}`
                ];
                if (provider && provider !== 'Online Meeting') {
                  metaParts.push(provider);
                }
                if (targetPipe?.name) {
                  metaParts.push(targetPipe.name);
                }
                return (
                  <div
                    key={link.id}
                    className="booking-link-row"
                    style={{ opacity: isActive ? 1 : 0.6 }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: '1 1 240px' }}>
                      <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--ink-primary)' }}>
                        {link.title}
                        <span style={{ color: 'var(--ink-muted)', fontWeight: 400 }}>
                          {' '}- {formatShortDuration(link.duration_minutes)}
                        </span>
                      </span>
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          minWidth: 0,
                          maxWidth: '100%'
                        }}
                      >
                        <span
                          style={{
                            fontSize: 12.5,
                            color: 'var(--ink-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {metaParts.join(' · ')}
                        </span>
                        {url && (
                          <button
                            type="button"
                            className={`booking-inline-copy-btn${copiedId === link.id ? ' is-copied' : ''}`}
                            onClick={() => handleCopy(url, link.id)}
                            title={copiedId === link.id ? 'Copied!' : 'Copy booking link'}
                            aria-label={`Copy link for ${link.title}`}
                          >
                            {copiedId === link.id ? <Check size={13} strokeWidth={2.4} /> : <Copy size={13} />}
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      <SquareSwitch
                        checked={isActive}
                        onClick={() => handleToggleLinkActive(link)}
                        ariaLabel={`Toggle ${link.title}`}
                      />
                      <BookingLinkMenu
                        url={url}
                        linkTitle={link.title}
                        isOpen={openLinkMenuId === link.id}
                        onOpenChange={(next) => setOpenLinkMenuId(next ? link.id : null)}
                        onEdit={() => openEditLink(link)}
                        onDelete={() => setDeleteTarget(link)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
          </div>
        </div>

        {/* Panel 3: Booked Meetings & Logs */}
        <div className="lead-admin-panel" style={{ marginTop: 18 }}>
          <div className="lead-admin-list-head booking-logs-head">
            <span
              className="lead-admin-list-head-cell"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Calendar size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
              Booked Meetings
              {bookings.length > 0 && (
                <span className="booking-logs-total">{bookings.length}</span>
              )}
            </span>

            <div className="booking-logs-filters" role="tablist" aria-label="Filter booked meetings">
              {BOOKING_LOG_FILTERS.map((f) => {
                const isActive = bookingFilter === f.id;
                const count = bookingCounts[f.id] || 0;
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`booking-logs-filter-btn${isActive ? ' is-active' : ''}`}
                    onClick={() => setBookingFilter(f.id)}
                  >
                    <span>{f.label}</span>
                    {f.id !== 'all' && count > 0 && (
                      <span className="booking-logs-filter-count">{count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredBookings.length === 0 ? (
            <div className="booking-logs-empty">
              {bookings.length === 0
                ? 'No meetings have been booked yet. Bookings made through your links will show up here.'
                : `No ${bookingFilter} meetings found.`}
            </div>
          ) : (
            <div className="booking-logs-table-wrap">
              <table className="booking-logs-table">
                <thead>
                  <tr>
                    <th>Guest</th>
                    <th>Meeting</th>
                    <th>Scheduled</th>
                    <th>Status</th>
                    <th className="is-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBookings.map((b) => {
                    const kind = getBookingStatusKind(b);
                    const statusLabel =
                      kind === 'cancelled'
                        ? 'Cancelled'
                        : kind === 'upcoming'
                          ? 'Upcoming'
                          : 'Completed';
                    const timeRange = formatBookingTimeRange(
                      b.start_time,
                      b.end_time,
                      DEFAULT_BOOKING_TIMEZONE
                    );
                    const bookedAtLabel = formatBookedAt(b.created_at, DEFAULT_BOOKING_TIMEZONE);
                    return (
                      <tr key={b.id} className={kind === 'cancelled' ? 'is-cancelled' : ''}>
                        <td>
                          <div className="booking-log-primary">{b.guest_name || 'Guest'}</div>
                          <div className="booking-log-sub">
                            {[b.guest_email, b.guest_phone].filter(Boolean).join(' · ') || '—'}
                          </div>
                        </td>
                        <td>
                          <div className="booking-log-primary">{b.link_title || 'Meeting'}</div>
                          {b.guest_notes ? (
                            <div className="booking-log-note" title={b.guest_notes}>
                              {b.guest_notes}
                            </div>
                          ) : (
                            <div className="booking-log-sub">—</div>
                          )}
                        </td>
                        <td className="is-nowrap">
                          <div className="booking-log-primary">
                            {formatScheduledDate(b.start_time, DEFAULT_BOOKING_TIMEZONE)}
                            {timeRange ? ` · ${timeRange}` : ''}
                          </div>
                          {bookedAtLabel && (
                            <div className="booking-log-sub">{bookedAtLabel}</div>
                          )}
                        </td>
                        <td className="is-nowrap">
                          <span className={`booking-log-status is-${kind}`}>
                            {statusLabel}
                          </span>
                        </td>
                        <td className="is-actions">
                          {kind === 'upcoming' ? (
                            <div className="booking-log-actions">
                              {b.meeting_url && (
                                <a
                                  href={b.meeting_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="booking-log-join-btn"
                                >
                                  <span>Join</span>
                                  <ExternalLink size={11} />
                                </a>
                              )}
                              <button
                                type="button"
                                className="booking-log-cancel-btn"
                                onClick={() => setCancelTarget(b)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <span className="booking-log-sub">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Meeting Link Modal */}
      {isLinkModalOpen &&
        createPortal(
          <div
            className="meta-modal-backdrop"
            onClick={() => {
              if (!savingLink) {
                setIsDurationPickerOpen(false);
                setIsPipelinePickerOpen(false);
                setIsLinkModalOpen(false);
              }
            }}
          >
            <div className="meta-modal booking-link-modal" onClick={(e) => e.stopPropagation()}>
              <div className="booking-link-modal-header">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Video size={15} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
                  <h3 className="meta-modal-title" style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                    {editingLink ? 'Edit Meeting Link' : 'New Meeting Link'}
                  </h3>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsDurationPickerOpen(false);
                    setIsPipelinePickerOpen(false);
                    setIsLinkModalOpen(false);
                  }}
                  aria-label="Close modal"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--ink-muted)',
                    padding: 4,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 6
                  }}
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveLink}>
                <div className="lead-admin-rows profile-table-rows booking-modal-table">
                  {/* Title */}
                  <div className="lead-admin-row">
                    <label htmlFor="booking-link-title" className="lead-admin-field">
                      Title
                    </label>
                    <div className="lead-admin-val">
                      <input
                        id="booking-link-title"
                        type="text"
                        required
                        className="profile-inline-input"
                        value={linkForm.title}
                        onChange={(e) => setLinkForm((prev) => ({ ...prev, title: e.target.value }))}
                        placeholder="e.g. 30 Min Product Demo"
                      />
                    </div>
                  </div>

                  {/* Duration */}
                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Duration</div>
                    <div className="lead-admin-val booking-inline-row-pad">
                      <BookingDurationSelect
                        value={linkForm.duration_minutes}
                        onChange={(mins) => {
                          setLinkForm((prev) => ({ ...prev, duration_minutes: mins }));
                          if (linkError) setLinkError('');
                        }}
                        isOpen={isDurationPickerOpen}
                        onOpenChange={(next) => {
                          setIsDurationPickerOpen(next);
                          if (next) setIsPipelinePickerOpen(false);
                        }}
                      />
                    </div>
                  </div>

                  {/* Meeting URL */}
                  <div className="lead-admin-row">
                    <label htmlFor="booking-link-url" className="lead-admin-field">
                      Meeting URL
                    </label>
                    <div className="lead-admin-val">
                      <input
                        id="booking-link-url"
                        type="url"
                        className="profile-inline-input"
                        value={linkForm.meeting_url}
                        onChange={(e) => setLinkForm((prev) => ({ ...prev, meeting_url: e.target.value }))}
                        placeholder="https://meet.google.com/... or Zoom link"
                      />
                    </div>
                  </div>

                  {/* Note */}
                  <div
                    className="lead-admin-row"
                    style={pipelines.length === 0 ? { borderBottom: 'none' } : undefined}
                  >
                    <label htmlFor="booking-link-note" className="lead-admin-field">
                      Note
                    </label>
                    <div className="lead-admin-val">
                      <input
                        id="booking-link-note"
                        type="text"
                        className="profile-inline-input"
                        value={linkForm.description}
                        onChange={(e) => setLinkForm((prev) => ({ ...prev, description: e.target.value }))}
                        placeholder="Short note shown to guests (optional)"
                      />
                    </div>
                  </div>

                  {/* Target Pipeline */}
                  {pipelines.length > 0 && (
                    <div className="lead-admin-row" style={{ borderBottom: 'none' }}>
                      <div className="lead-admin-field">Pipeline</div>
                      <div className="lead-admin-val booking-inline-row-pad">
                        {pipelines.length === 1 ? (
                          <span style={{ fontSize: 14, color: 'var(--ink-heading)' }}>
                            {pipelines[0].name}
                          </span>
                        ) : (
                          <BookingPipelineSelect
                            value={linkForm.pipeline_id}
                            pipelines={pipelines}
                            onChange={(nextVal) => setLinkForm((prev) => ({ ...prev, pipeline_id: nextVal }))}
                            isOpen={isPipelinePickerOpen}
                            onOpenChange={(next) => {
                              setIsPipelinePickerOpen(next);
                              if (next) setIsDurationPickerOpen(false);
                            }}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="profile-card-footer" style={{ gap: 12 }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: linkError ? 'var(--status-danger-text, #dc2626)' : 'var(--ink-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      minWidth: 0
                    }}
                  >
                    {linkError || `/book/${savedProfile?.handle || 'your-handle'}/${slugifyLink(linkForm.title) || 'meeting'}`}
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="booking-outline-btn"
                      onClick={() => {
                        setIsDurationPickerOpen(false);
                        setIsPipelinePickerOpen(false);
                        setIsLinkModalOpen(false);
                      }}
                      disabled={savingLink}
                      style={{ height: 34, padding: '0 14px' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="booking-save-btn"
                      disabled={savingLink}
                    >
                      {savingLink ? 'Saving...' : editingLink ? 'Save Changes' : 'Create Link'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Delete Confirmation Modal */}
      {deleteTarget &&
        createPortal(
          <div className="meta-modal-backdrop" onClick={() => !deleting && setDeleteTarget(null)}>
            <div className="meta-modal" style={{ maxWidth: 400, width: '100%' }} onClick={(e) => e.stopPropagation()}>
              <div className="meta-modal-header">
                <h3 className="meta-modal-title" style={{ margin: 0 }}>Delete meeting link?</h3>
              </div>
              <div style={{ padding: '16px 20px 20px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                <p style={{ margin: '0 0 18px' }}>
                  <strong>{deleteTarget.title}</strong> will stop accepting new bookings. Existing calendar bookings will remain intact.
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="booking-outline-btn"
                    onClick={() => setDeleteTarget(null)}
                    disabled={deleting}
                    style={{ height: 34, padding: '0 14px' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    disabled={deleting}
                    style={{
                      height: 34,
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
                    {deleting ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
      {/* Cancel Booking Confirmation Modal */}
      {cancelTarget &&
        createPortal(
          <div className="meta-modal-backdrop" onClick={() => !cancelling && setCancelTarget(null)}>
            <div className="meta-modal" style={{ maxWidth: 400, width: '100%' }} onClick={(e) => e.stopPropagation()}>
              <div className="meta-modal-header">
                <h3 className="meta-modal-title" style={{ margin: 0 }}>Cancel this booking?</h3>
              </div>
              <div style={{ padding: '16px 20px 20px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                <p style={{ margin: '0 0 18px' }}>
                  <strong>{cancelTarget.guest_name || 'Guest'}</strong>&apos;s{' '}
                  {cancelTarget.link_title || 'meeting'} on{' '}
                  <strong>{formatScheduledDate(cancelTarget.start_time, DEFAULT_BOOKING_TIMEZONE)}</strong>{' '}
                  will be marked as cancelled and freed up on your calendar.
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="booking-outline-btn"
                    onClick={() => setCancelTarget(null)}
                    disabled={cancelling}
                    style={{ height: 34, padding: '0 14px' }}
                  >
                    Keep Booking
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmCancel}
                    disabled={cancelling}
                    style={{
                      height: 34,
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
                    {cancelling ? 'Cancelling...' : 'Cancel Booking'}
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
