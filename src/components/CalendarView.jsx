import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Ghost,
  ArrowRight,
  Link2,
  Copy,
  Check,
  ExternalLink,
  Video
} from 'lucide-react';
import {
  fetchMyBookingSetup,
  fetchCalendarBookings,
  cancelCalendarBooking,
  getBookingPublicUrl,
  formatBookingTimeRange,
  detectMeetingProvider
} from '../lib/bookings';
import { supabase } from '../lib/supabase';
import {
  fetchFollowUps,
  formatFollowUpLateLabel,
  formatFollowUpTime,
  getFollowUpUrgency
} from '../lib/followups';
import {
  getCachedTasks,
  fetchTasks,
  subscribeToTaskChanges,
  unsubscribeFromTaskChanges,
  toLocalDateKey,
  getTodayDateKey,
  isoToDateKey
} from '../lib/todos';
import { isLeadAssignedToUser } from '../lib/permissions';
import '../styles/leads.css';
import '../styles/todos.css';
import '../styles/admin.css';
import '../styles/calendar.css';

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DAY_HOURS = Array.from({ length: 14 }, (_, i) => i + 8); // 08:00 to 21:00
const HOUR_HEIGHT = 60;

const VIEW_TABS = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' }
];

const CALENDAR_VIEW_STORAGE_KEY = 'crm_calendar_view_mode';
const VALID_CALENDAR_VIEWS = new Set(['month', 'week', 'day']);

function parseDateKey(dateKey) {
  if (!dateKey) return null;
  const parts = String(dateKey).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function formatMonthYear(year, month) {
  return new Date(year, month, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  });
}

function formatAgendaDate(dateKey) {
  const d = parseDateKey(dateKey);
  if (!d) return '';
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
}

function formatShortDate(dateKey) {
  const d = parseDateKey(dateKey);
  if (!d) return '';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric'
  });
}

function formatTime(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function formatPhoneNumber(phone) {
  if (!phone) return '';
  const trimmed = String(phone).trim();
  if (/^\+\d{1,4}\s/.test(trimmed)) return trimmed;
  if (trimmed.startsWith('+91')) return `+91 ${trimmed.slice(3).trim()}`;
  const match = trimmed.match(/^(\+\d{1,3})(\d+)$/);
  if (match) return `${match[1]} ${match[2]}`;
  if (/^91\d{10}$/.test(trimmed)) return `+91 ${trimmed.slice(2)}`;
  return trimmed;
}

function getInitials(name) {
  if (!name) return '';
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatHourLabel(hour) {
  const p = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return `${h12} ${p}`;
}

function buildMonthCells(year, month) {
  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();
  const cells = [];

  for (let i = startWeekday - 1; i >= 0; i--) {
    const dayNum = prevMonthDays - i;
    const d = new Date(year, month - 1, dayNum);
    cells.push({
      dateKey: toLocalDateKey(d),
      day: dayNum,
      isOutside: true,
      isWeekend: d.getDay() === 0 || d.getDay() === 6
    });
  }

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const d = new Date(year, month, dayNum);
    cells.push({
      dateKey: toLocalDateKey(d),
      day: dayNum,
      isOutside: false,
      isWeekend: d.getDay() === 0 || d.getDay() === 6
    });
  }

  const trailingCount = (7 - (cells.length % 7)) % 7;
  for (let dayNum = 1; dayNum <= trailingCount; dayNum++) {
    const d = new Date(year, month + 1, dayNum);
    cells.push({
      dateKey: toLocalDateKey(d),
      day: dayNum,
      isOutside: true,
      isWeekend: d.getDay() === 0 || d.getDay() === 6
    });
  }

  return cells;
}

function buildWeekDays(anchorDateKey) {
  const d = parseDateKey(anchorDateKey) || new Date();
  const start = new Date(d);
  start.setDate(d.getDate() - d.getDay());
  return Array.from({ length: 7 }, (_, i) => {
    const cur = new Date(start);
    cur.setDate(start.getDate() + i);
    return {
      dateKey: toLocalDateKey(cur),
      day: cur.getDate(),
      weekday: WEEKDAYS[cur.getDay()]
    };
  });
}

function formatDayPill(dateKey, todayKey) {
  if (dateKey === todayKey) {
    return { top: 'Today', num: String(dateKey).slice(8, 10) };
  }
  const d = parseDateKey(dateKey);
  if (!d) return { top: '', num: '' };
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
  return { top: weekday, num: String(d.getDate()).padStart(2, '0') };
}

export default function CalendarView({
  user,
  activeCompanyId,
  followUps = [],
  leads = [],
  canViewFollowUps = true,
  followUpScope = 'all',
  followUpBadgeFilter = { followUpOwnerFilter: 'all', selectedFilterUser: null },
  demoTasks = null,
  onOpenBookingSettings
}) {
  const todayKey = getTodayDateKey();
  const today = new Date();

  const [scheduleView, setScheduleView] = useState(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY) : null;
      return VALID_CALENDAR_VIEWS.has(saved) ? saved : 'month';
    } catch {
      return 'month';
    }
  }); // 'month' | 'week' | 'day'

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, scheduleView);
      }
    } catch {
      // ignore storage errors
    }
  }, [scheduleView]);
  const [anchorDateKey, setAnchorDateKey] = useState(todayKey);
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [tasks, setTasks] = useState(() => (Array.isArray(demoTasks) ? demoTasks : getCachedTasks()));
  const [hydratedLeadsById, setHydratedLeadsById] = useState(() => new Map());

  const lastActiveDayIdxRef = useRef(0);
  const mobileSwipeStartXRef = useRef(null);
  const jumpPickerRef = useRef(null);
  const bookingPopoverRef = useRef(null);

  const [isJumpPickerOpen, setIsJumpPickerOpen] = useState(false);
  const [isBookingPopoverOpen, setIsBookingPopoverOpen] = useState(false);
  const [bookingSetup, setBookingSetup] = useState({ profile: null, links: [] });
  const [bookings, setBookings] = useState([]);
  const [copiedBookingKey, setCopiedBookingKey] = useState(null);
  const [confirmCancelBookingId, setConfirmCancelBookingId] = useState(null);
  const [pickerMode, setPickerMode] = useState('days'); // 'days' | 'months'
  const [pickerYear, setPickerYear] = useState(() => today.getFullYear());
  const [pickerMonth, setPickerMonth] = useState(() => today.getMonth());

  useEffect(() => {
    if (!isJumpPickerOpen) return undefined;
    const handleOutside = (e) => {
      if (jumpPickerRef.current && !jumpPickerRef.current.contains(e.target)) {
        setIsJumpPickerOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setIsJumpPickerOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isJumpPickerOpen]);

  useEffect(() => {
    if (!isBookingPopoverOpen) return undefined;
    const handleOutside = (e) => {
      if (bookingPopoverRef.current && !bookingPopoverRef.current.contains(e.target)) {
        setIsBookingPopoverOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setIsBookingPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isBookingPopoverOpen]);

  // Fetch user's booking setup & confirmed bookings + live realtime updates
  useEffect(() => {
    if (Array.isArray(demoTasks) || !user?.id || !activeCompanyId) {
      setBookingSetup({ profile: null, links: [] });
      setBookings([]);
      return undefined;
    }

    let active = true;
    const loadSetup = () => {
      fetchMyBookingSetup(user.id, activeCompanyId)
        .then((res) => {
          if (active && !res.missingTable) {
            setBookingSetup({ profile: res.profile, links: res.links });
          }
        })
        .catch(() => {});
    };

    const loadBookings = () => {
      fetchCalendarBookings(user.id, activeCompanyId)
        .then((res) => {
          if (active && !res.missingTable) {
            setBookings(res.bookings);
          }
        })
        .catch(() => {});
    };

    loadSetup();
    loadBookings();
    window.addEventListener('crm-booking-setup-updated', loadSetup);

    const channel = supabase
      .channel(`meeting-bookings-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'meeting_bookings',
          filter: `user_id=eq.${user.id}`
        },
        () => {
          loadBookings();
        }
      )
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener('crm-booking-setup-updated', loadSetup);
      supabase.removeChannel(channel);
    };
  }, [user?.id, activeCompanyId, demoTasks]);

  const handleCopyBookingUrl = (url, key) => {
    try {
      navigator.clipboard.writeText(url);
      setCopiedBookingKey(key);
      setTimeout(() => setCopiedBookingKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCancelBooking = async (booking) => {
    if (!booking?.id || !user?.id) return;
    setBookings((prev) => prev.filter((b) => b.id !== booking.id));
    setConfirmCancelBookingId(null);
    try {
      await cancelCalendarBooking(booking, user.id);
    } catch {
      fetchCalendarBookings(user.id, activeCompanyId)
        .then((res) => {
          if (!res.missingTable) setBookings(res.bookings);
        })
        .catch(() => {});
    }
  };

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(max-width: 980px)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 980px)');
    const handleChange = (e) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const handleSelectDay = (dateKey, isOutside = false) => {
    setSelectedDateKey(dateKey);
    if (isOutside || (!isMobileViewport && scheduleView === 'day')) {
      setAnchorDateKey(dateKey);
    }
  };

  const handleNavigateMonth = (dir) => {
    const d = parseDateKey(anchorDateKey) || new Date();
    const next = new Date(d.getFullYear(), d.getMonth() + dir, 1);
    setAnchorDateKey(toLocalDateKey(next));
  };

  const toggleJumpPicker = () => {
    if (isJumpPickerOpen) {
      setIsJumpPickerOpen(false);
      return;
    }
    const anchor = parseDateKey(anchorDateKey) || new Date();
    setPickerYear(anchor.getFullYear());
    setPickerMonth(anchor.getMonth());
    setPickerMode('days');
    setIsJumpPickerOpen(true);
  };

  const handleJumpSelectDate = (dateKey) => {
    setSelectedDateKey(dateKey);
    setAnchorDateKey(dateKey);
    setIsJumpPickerOpen(false);
  };

  const renderJumpPopover = () => {
    const MONTH_SHORTS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pickerCells = pickerMode === 'days' ? buildMonthCells(pickerYear, pickerMonth) : [];
    const shiftPicker = (dir) => {
      if (pickerMode === 'months') {
        setPickerYear((y) => y + dir);
      } else {
        const next = new Date(pickerYear, pickerMonth + dir, 1);
        setPickerYear(next.getFullYear());
        setPickerMonth(next.getMonth());
      }
    };

    return (
      <div className="cal-jump-popover" role="dialog" aria-label="Jump to date">
        <div className="cal-jump-head">
          <button
            type="button"
            className="cal-jump-nav-btn"
            onClick={() => shiftPicker(-1)}
            aria-label={pickerMode === 'months' ? 'Previous year' : 'Previous month'}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            className="cal-jump-title-btn"
            onClick={() => setPickerMode((m) => (m === 'days' ? 'months' : 'days'))}
          >
            {pickerMode === 'months' ? pickerYear : formatMonthYear(pickerYear, pickerMonth)}
          </button>
          <button
            type="button"
            className="cal-jump-nav-btn"
            onClick={() => shiftPicker(1)}
            aria-label={pickerMode === 'months' ? 'Next year' : 'Next month'}
          >
            <ChevronRight size={15} />
          </button>
        </div>

        {pickerMode === 'months' ? (
          <div className="cal-jump-months-grid">
            {MONTH_SHORTS.map((label, mIdx) => {
              const isActive = pickerYear === viewYear && mIdx === viewMonth;
              return (
                <button
                  key={label}
                  type="button"
                  className={`cal-jump-month-btn${isActive ? ' is-active' : ''}`}
                  onClick={() => {
                    setPickerMonth(mIdx);
                    if (isMobileViewport || scheduleView === 'month') {
                      setAnchorDateKey(toLocalDateKey(new Date(pickerYear, mIdx, 1)));
                      setIsJumpPickerOpen(false);
                    } else {
                      setPickerMode('days');
                    }
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        ) : (
          <>
            <div className="cal-jump-weekdays">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((wd, idx) => (
                <span key={`${wd}-${idx}`} className="cal-jump-wd">
                  {wd}
                </span>
              ))}
            </div>
            <div className="cal-jump-days">
              {pickerCells.map((cell) => {
                const isSelected = cell.dateKey === selectedDateKey;
                const isToday = cell.dateKey === todayKey;
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    className={[
                      'cal-jump-day',
                      cell.isOutside ? 'is-outside' : '',
                      isToday ? 'is-today' : '',
                      isSelected ? 'is-selected' : ''
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => handleJumpSelectDate(cell.dateKey)}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
          </>
        )}

        <div className="cal-jump-foot">
          <button
            type="button"
            className="cal-jump-today-btn"
            onClick={() => handleJumpSelectDate(todayKey)}
          >
            Today
          </button>
        </div>
      </div>
    );
  };

  useEffect(() => {
    if (Array.isArray(demoTasks)) {
      setTasks(demoTasks);
      return undefined;
    }
    let mounted = true;
    setTasks(getCachedTasks());
    if (!activeCompanyId) return undefined;

    fetchTasks().then((rows) => {
      if (mounted && Array.isArray(rows)) setTasks(rows);
    });

    const taskCh = subscribeToTaskChanges(activeCompanyId, () => {
      fetchTasks().then((rows) => {
        if (mounted && Array.isArray(rows)) setTasks(rows);
      });
    });

    return () => {
      mounted = false;
      unsubscribeFromTaskChanges(taskCh);
    };
  }, [activeCompanyId, demoTasks]);

  useEffect(() => {
    if (Array.isArray(demoTasks)) {
      const map = new Map();
      (leads || []).forEach((l) => {
        if (l?.id != null) map.set(String(l.id), l);
      });
      setHydratedLeadsById(map);
      return undefined;
    }
    let mounted = true;
    if (!canViewFollowUps || !activeCompanyId) {
      setHydratedLeadsById(new Map());
      return undefined;
    }

    const loadHydratedLeads = () => {
      fetchFollowUps({ includeLead: true }).then((rows) => {
        if (!mounted || !Array.isArray(rows)) return;
        const map = new Map();
        rows.forEach((row) => {
          if (row?.lead && row.lead.id != null) {
            map.set(String(row.lead.id), row.lead);
          }
        });
        setHydratedLeadsById(map);
      });
    };

    loadHydratedLeads();
    window.addEventListener('crm-followups-updated', loadHydratedLeads);
    return () => {
      mounted = false;
      window.removeEventListener('crm-followups-updated', loadHydratedLeads);
    };
  }, [canViewFollowUps, activeCompanyId, demoTasks, leads]);

  const resolveLeadForFollowUp = (f) => {
    if (!f) return null;
    if (f.lead && typeof f.lead === 'object') return f.lead;
    if (f.lead_id != null && hydratedLeadsById.has(String(f.lead_id))) {
      return hydratedLeadsById.get(String(f.lead_id));
    }
    if (f.lead_id != null) {
      const byId = leads.find((l) => String(l.id) === String(f.lead_id));
      if (byId) return byId;
    }
    if (f.lead_name) {
      const target = String(f.lead_name).trim().toLowerCase();
      return leads.find((l) => String(l.name || '').trim().toLowerCase() === target) || null;
    }
    return null;
  };

  const anchorDate = useMemo(() => parseDateKey(anchorDateKey) || new Date(), [anchorDateKey]);
  const viewYear = anchorDate.getFullYear();
  const viewMonth = anchorDate.getMonth();
  const monthCells = useMemo(() => buildMonthCells(viewYear, viewMonth), [viewYear, viewMonth]);
  const weekDays = useMemo(() => buildWeekDays(anchorDateKey), [anchorDateKey]);

  const scopedFollowUps = useMemo(() => {
    if (!canViewFollowUps || !Array.isArray(followUps)) return [];
    const targetOwner =
      followUpScope === 'self'
        ? user
        : followUpBadgeFilter?.followUpOwnerFilter === 'my'
          ? user
          : followUpBadgeFilter?.followUpOwnerFilter === 'by_user' &&
              followUpBadgeFilter?.selectedFilterUser
            ? followUpBadgeFilter.selectedFilterUser
            : null;
    const targetName = (targetOwner?.name || '').trim().toLowerCase();

    return followUps.filter((item) => {
      if (!item || !item.due_date) return false;
      if (!targetOwner) return true;
      const isCreatedByTarget =
        item.created_by &&
        targetName &&
        item.created_by.trim().toLowerCase() === targetName;
      const matchedLead = item.lead_id
        ? leads.find((l) => String(l.id) === String(item.lead_id))
        : item.lead_name
          ? leads.find((l) => l.name?.toLowerCase() === item.lead_name?.toLowerCase())
          : null;
      const isAssignedLead = matchedLead ? isLeadAssignedToUser(matchedLead, targetOwner) : false;
      return Boolean(isCreatedByTarget || isAssignedLead);
    });
  }, [canViewFollowUps, followUps, leads, followUpScope, followUpBadgeFilter, user]);

  // Map dateKey -> { followUps, todos, bookings }
  const eventsByDate = useMemo(() => {
    const map = new Map();
    const ensure = (key) => {
      if (!map.has(key)) map.set(key, { followUps: [], todos: [], bookings: [] });
      return map.get(key);
    };

    const bookingFollowUpIds = new Set();
    bookings.forEach((b) => {
      if (!b || !b.start_time) return;
      if (b.follow_up_id) bookingFollowUpIds.add(String(b.follow_up_id));
      const key = toLocalDateKey(new Date(b.start_time));
      if (key) ensure(key).bookings.push(b);
    });

    scopedFollowUps.forEach((f) => {
      if (f?.id && bookingFollowUpIds.has(String(f.id))) return;
      const key = toLocalDateKey(new Date(f.due_date));
      if (key) ensure(key).followUps.push(f);
    });

    tasks.forEach((t) => {
      if (!t || !t.dueDate) return;
      const key = isoToDateKey(t.dueDate);
      if (key) ensure(key).todos.push(t);
    });

    map.forEach((bucket) => {
      bucket.bookings.sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
      bucket.followUps.sort((a, b) => {
        const ad = a.status === 'completed' ? 1 : 0;
        const bd = b.status === 'completed' ? 1 : 0;
        if (ad !== bd) return ad - bd;
        return new Date(a.due_date) - new Date(b.due_date);
      });
      bucket.todos.sort((a, b) => {
        const ad = a.completed ? 1 : 0;
        const bd = b.completed ? 1 : 0;
        if (ad !== bd) return ad - bd;
        return String(a.title || '').localeCompare(String(b.title || ''));
      });
    });

    return map;
  }, [scopedFollowUps, tasks, bookings]);

  const selectedBucket = eventsByDate.get(selectedDateKey) || {
    followUps: [],
    todos: [],
    bookings: []
  };

  const nextScheduledDay = useMemo(() => {
    let bestKey = null;
    let bestCount = 0;
    eventsByDate.forEach((b, key) => {
      if (key <= selectedDateKey) return;
      const count = b.followUps.length + b.todos.length + b.bookings.length;
      if (count > 0 && (!bestKey || key < bestKey)) {
        bestKey = key;
        bestCount = count;
      }
    });
    return bestKey ? { dateKey: bestKey, count: bestCount } : null;
  }, [eventsByDate, selectedDateKey]);

  const rangeLabel = useMemo(
    () => formatMonthYear(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const handleNavigate = (dir) => {
    const d = parseDateKey(anchorDateKey) || new Date();
    if (scheduleView === 'month') {
      const next = new Date(d.getFullYear(), d.getMonth() + dir, 1);
      setAnchorDateKey(toLocalDateKey(next));
    } else {
      const next = new Date(d);
      next.setDate(d.getDate() + dir * 7);
      const key = toLocalDateKey(next);
      setAnchorDateKey(key);
      setSelectedDateKey(key);
    }
  };

  // Current time indicator position for Week/Day hourly views
  const nowMinutesFromStart =
    (today.getHours() - DAY_HOURS[0]) * 60 + today.getMinutes();
  const showNowLine =
    nowMinutesFromStart >= 0 && nowMinutesFromStart <= DAY_HOURS.length * 60;
  const nowTopPx = (nowMinutesFromStart / 60) * HOUR_HEIGHT;

  const renderAgendaRows = (bucket) => {
    const total = bucket.bookings.length + bucket.followUps.length + bucket.todos.length;
    if (total === 0) {
      return (
        <div className="cal-agenda-empty">
          <Ghost size={44} strokeWidth={1.2} className="cal-agenda-empty-ghost" />
          <p className="cal-agenda-empty-text">
            No events on {formatShortDate(selectedDateKey)}
          </p>
          {nextScheduledDay && (
            <button
              type="button"
              className="cal-agenda-jump-btn"
              onClick={() => {
                setSelectedDateKey(nextScheduledDay.dateKey);
                setAnchorDateKey(nextScheduledDay.dateKey);
              }}
            >
              <span className="cal-agenda-jump-meta">
                <span className="cal-agenda-jump-kicker">Next up</span>
                <span className="cal-agenda-jump-date">
                  {formatAgendaDate(nextScheduledDay.dateKey)} · {nextScheduledDay.count}{' '}
                  {nextScheduledDay.count === 1 ? 'item' : 'items'}
                </span>
              </span>
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      );
    }

    return (
      <>
        {bucket.bookings.map((b) => {
          const isConfirmingCancel = confirmCancelBookingId === b.id;
          return (
            <div key={`bk-${b.id}`} className="lead-card-item cal-readonly-card cal-booking-card">
              <div className="lead-card-header-handle">
                <div className="lead-card-title-group">
                  <span className="lead-card-name">{b.guest_name || 'Guest'}</span>
                </div>
                <span className="cal-booking-pill">{b.link_title || 'Booking'}</span>
              </div>

              <div className="lead-card-contact-info">
                {b.guest_phone && (
                  <div className="lead-card-contact-row">
                    <span className="lead-card-field-label">Phone :</span>
                    <span>{formatPhoneNumber(b.guest_phone)}</span>
                  </div>
                )}
                {b.guest_email && (
                  <div className="lead-card-contact-row">
                    <span className="lead-card-field-label">Email :</span>
                    <span className="lead-card-email-text">{b.guest_email}</span>
                  </div>
                )}
                {b.guest_notes && (
                  <div className="cal-booking-notes">{b.guest_notes}</div>
                )}
              </div>

              <div className="cal-booking-footer">
                <span className="cal-booking-time">
                  <Video size={11} strokeWidth={2.2} />
                  {formatBookingTimeRange(b.start_time, b.end_time)}
                </span>
                <div className="cal-booking-actions">
                  {b.meeting_url && (
                    <a
                      href={b.meeting_url}
                      target="_blank"
                      rel="noreferrer"
                      className="cal-booking-join-btn"
                    >
                      Join
                      <ExternalLink size={10} />
                    </a>
                  )}
                  {isConfirmingCancel ? (
                    <>
                      <button
                        type="button"
                        className="cal-booking-cancel-confirm"
                        onClick={() => handleCancelBooking(b)}
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        className="cal-booking-cancel-btn"
                        onClick={() => setConfirmCancelBookingId(null)}
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="cal-booking-cancel-btn"
                      onClick={() => setConfirmCancelBookingId(b.id)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {bucket.followUps.map((f) => {
          const lead = resolveLeadForFollowUp(f);
          const leadName = lead?.name || f.lead_name || 'Unnamed Lead';
          const cardPhone = lead?.phone || f.lead_phone || '';
          const cardEmail = lead?.email || f.lead_email || '';
          const cardCity = lead?.city || '';
          const assigneeName = lead?.assigned_to || lead?.assignedTo || '';
          const isDone = f.status === 'completed';
          const urgency = isDone ? 'done' : getFollowUpUrgency(f.due_date);
          const lateLabel = urgency === 'overdue' ? formatFollowUpLateLabel(f.due_date) : '';
          const timeLabel = formatFollowUpTime(f.due_date);

          return (
            <div
              key={`fu-${f.id}`}
              className={`lead-card-item cal-readonly-card${isDone ? ' is-followup-done' : ''}`}
            >
              <div className="lead-card-header-handle">
                <div className="lead-card-title-group">
                  <span className="lead-card-name">{leadName}</span>
                </div>
                {assigneeName && assigneeName !== 'unassigned' && (
                  <div className="lead-card-assign-wrap">
                    <span className="lead-card-assignee-badge" title={`Assigned to ${assigneeName}`}>
                      <span>{getInitials(assigneeName)}</span>
                    </span>
                  </div>
                )}
              </div>

              <div className="lead-card-contact-info">
                {cardPhone && (
                  <div className="lead-card-contact-row">
                    <span className="lead-card-field-label">Phone :</span>
                    <span>{formatPhoneNumber(cardPhone)}</span>
                  </div>
                )}
                {cardEmail && (
                  <div className="lead-card-contact-row">
                    <span className="lead-card-field-label">Email :</span>
                    <span className="lead-card-email-text">{cardEmail}</span>
                  </div>
                )}
                {cardCity && (
                  <div className="lead-card-contact-row">
                    <span className="lead-card-field-label">City :</span>
                    <span>{cardCity}</span>
                  </div>
                )}
                {!cardPhone && !cardEmail && !cardCity && (
                  <div className="lead-card-empty-contact">
                    <span>No contact details</span>
                  </div>
                )}
              </div>

              <div className={`lead-card-followup-footer followup-${urgency}`}>
                <div className="lead-card-followup-content">
                  <Clock size={11} strokeWidth={2.2} className="lead-card-followup-icon" />
                  <span className="lead-card-followup-title">{f.title || 'Follow-up'}</span>
                </div>
                <div className="lead-card-followup-time-group">
                  {lateLabel && (
                    <span className="lead-card-followup-late-pill">{lateLabel}</span>
                  )}
                  <span className="lead-card-followup-time">{timeLabel}</span>
                </div>
              </div>
            </div>
          );
        })}

        {bucket.todos.map((t) => {
          const isDone = Boolean(t.completed);
          const isOverdue = !isDone && selectedDateKey < todayKey;
          const statusClass = isDone ? 'is-completed' : isOverdue ? 'is-overdue' : 'is-todo';
          const statusLabel = isDone ? 'Completed' : isOverdue ? 'Overdue' : 'To-Do';
          const priorityLabel =
            !isDone && (t.priority === 'urgent' || t.priority === 'high')
              ? `${t.priority === 'urgent' ? 'Urgent' : 'High'} priority`
              : '';
          return (
            <article
              key={`td-${t.id}`}
              className={`todo-card cal-readonly-todo${isDone ? ' is-done' : ''}${isOverdue ? ' is-overdue' : ''}`}
            >
              <div className="todo-card-body-area">
                <div className={`todo-card-title${isDone ? ' is-done' : ''}`}>
                  {t.title || 'Untitled task'}
                </div>
              </div>
              <div className="todo-card-footer">
                <div className="todo-card-footer-date">
                  <span className={`cal-todo-status-pill ${statusClass}`}>{statusLabel}</span>
                </div>
                {priorityLabel && (
                  <span className="cal-todo-priority-label">{priorityLabel}</span>
                )}
              </div>
            </article>
          );
        })}
      </>
    );
  };

  const renderAgendaPane = () => (
    <aside className="cal-agenda-pane" data-tour="cal-agenda">
      <div className="cal-agenda-head">
        <div className="cal-agenda-date-wrap">
          <span className="cal-agenda-date">
            {selectedDateKey === todayKey
              ? `Today - ${formatShortDate(selectedDateKey)}`
              : formatAgendaDate(selectedDateKey)}
          </span>
        </div>
      </div>

      <div className="cal-agenda-scroll">{renderAgendaRows(selectedBucket)}</div>
    </aside>
  );

  const renderLegend = () => (
    <div className="cal-month-legend" aria-label="Calendar legend">
      <span className="cal-legend-item">
        <span className="cal-legend-dot is-followup" />
        Follow-ups
      </span>
      <span className="cal-legend-item">
        <span className="cal-legend-dot is-overdue" />
        Overdue Follow-ups
      </span>
      <span className="cal-legend-item">
        <span className="cal-legend-dot is-todo" />
        To-Do&apos;s
      </span>
      <span className="cal-legend-item">
        <span className="cal-legend-dot is-overdue-todo" />
        Overdue To-Do&apos;s
      </span>
      <span className="cal-legend-item">
        <span className="cal-legend-dot is-booking" />
        Bookings
      </span>
      <span className="cal-legend-item">
        <span className="cal-legend-dot is-completed" />
        Completed
      </span>
    </div>
  );

  const renderTimeGrid = (days, { compactMode = false } = {}) => {
    const colCount = days.length;
    const gridCols = `var(--cal-axis-w, 64px) repeat(${colCount}, minmax(var(--cal-col-min, 0px), 1fr))`;
    return (
      <div className={`cal-timegrid-wrap${colCount > 1 ? ' is-week' : ''}`} data-tour="cal-grid">
        <div className="cal-timegrid-scroll">
          <div
            className="cal-timegrid-head"
            style={{ gridTemplateColumns: gridCols }}
          >
            <div className="cal-timegrid-gutter-head" />
            {days.map((d) => {
              const isToday = d.dateKey === todayKey;
              const isSelected = d.dateKey === selectedDateKey;
              return (
                <div
                  key={d.dateKey}
                  className={`cal-timegrid-day-head ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => handleSelectDay(d.dateKey)}
                >
                  <span className="cal-timegrid-wd">{d.weekday}</span>
                  <span className="cal-timegrid-daynum">{d.day}</span>
                </div>
              );
            })}
          </div>

          <div
            className="cal-timegrid-body"
            style={{
              gridTemplateColumns: gridCols,
              height: DAY_HOURS.length * HOUR_HEIGHT
            }}
          >
            <div className="cal-timegrid-axis">
              {DAY_HOURS.map((h) => (
                <div key={h} className="cal-timegrid-axis-cell" style={{ height: HOUR_HEIGHT }}>
                  <span>{formatHourLabel(h)}</span>
                </div>
              ))}
            </div>

            {days.map((d) => {
              const bucket = eventsByDate.get(d.dateKey) || { followUps: [], bookings: [] };
              const isToday = d.dateKey === todayKey;

              const timedItems = [];
              (bucket.bookings || []).forEach((b) => {
                const s = new Date(b.start_time);
                const e = new Date(b.end_time);
                const startMin = (s.getHours() - DAY_HOURS[0]) * 60 + s.getMinutes();
                const durMin = Math.max(20, Math.round((e.getTime() - s.getTime()) / 60000) || 30);
                const slotHeight = Math.max(28, durMin);
                const clampedTop = Math.max(
                  0,
                  Math.min(DAY_HOURS.length * HOUR_HEIGHT - slotHeight, Math.round(startMin))
                );
                timedItems.push({
                  id: `bk-${b.id}`,
                  kind: 'booking',
                  title: b.guest_name || b.link_title || 'Booking',
                  sub: b.link_title || '',
                  startTimeMs: s.getTime(),
                  startLabel: formatTime(b.start_time),
                  top: clampedTop,
                  height: slotHeight
                });
              });
              bucket.followUps.forEach((f) => {
                const s = new Date(f.due_date);
                const startMin = (s.getHours() - DAY_HOURS[0]) * 60 + s.getMinutes();
                const isCompleted = f.status === 'completed';
                const isOverdue = !isCompleted && getFollowUpUrgency(f.due_date) === 'overdue';
                const slotHeight = 30;
                const clampedTop = Math.max(
                  0,
                  Math.min(DAY_HOURS.length * HOUR_HEIGHT - slotHeight, Math.round(startMin))
                );
                timedItems.push({
                  id: `fu-${f.id}`,
                  kind: isCompleted ? 'completed' : isOverdue ? 'overdue' : 'followup',
                  title: f.lead_name || f.title || 'Follow-up',
                  sub: '',
                  startTimeMs: s.getTime(),
                  startLabel: formatTime(f.due_date),
                  top: clampedTop,
                  height: slotHeight
                });
              });

              timedItems.sort((a, b) => a.top - b.top || b.height - a.height);
              const groups = [];
              timedItems.forEach((item) => {
                const itemEnd = item.top + item.height;
                let placed = false;
                for (let g = groups.length - 1; g >= 0; g--) {
                  const group = groups[g];
                  if (item.top < group.maxEnd) {
                    let colIdx = group.cols.findIndex((colEnd) => item.top >= colEnd);
                    if (colIdx === -1) {
                      colIdx = group.cols.length;
                      group.cols.push(itemEnd);
                    } else {
                      group.cols[colIdx] = itemEnd;
                    }
                    item.colIndex = colIdx;
                    group.items.push(item);
                    if (itemEnd > group.maxEnd) group.maxEnd = itemEnd;
                    placed = true;
                    break;
                  }
                }
                if (!placed) {
                  item.colIndex = 0;
                  groups.push({ maxEnd: itemEnd, cols: [itemEnd], items: [item] });
                }
              });
              groups.forEach((group) => {
                const count = group.cols.length;
                group.items.forEach((item) => {
                  item.colCount = count;
                });
              });

              return (
                <div
                  key={d.dateKey}
                  className={`cal-timegrid-col ${isToday ? 'is-today' : ''}`}
                >
                  {DAY_HOURS.map((h) => (
                    <div
                      key={h}
                      className="cal-timegrid-slot"
                      style={{ height: HOUR_HEIGHT }}
                      onClick={() => handleSelectDay(d.dateKey)}
                    />
                  ))}
                  {isToday && showNowLine && (
                    <div className="cal-now-line" style={{ top: nowTopPx }} />
                  )}
                  {compactMode
                    ? groups.map((group, gIdx) => {
                        if (group.items.length === 1) {
                          const ev = group.items[0];
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              className={`cal-timed-card is-${ev.kind}`}
                              style={{
                                top: ev.top,
                                height: ev.height - 1,
                                left: 0,
                                width: '100%'
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectDay(d.dateKey);
                              }}
                            >
                              <span className="cal-timed-title">{ev.title}</span>
                              {ev.sub && ev.height >= 34 && (
                                <span className="cal-timed-sub">{ev.sub}</span>
                              )}
                            </button>
                          );
                        }

                        const groupTop = Math.min(...group.items.map((it) => it.top));
                        const groupBottom = Math.max(
                          ...group.items.map((it) => it.top + it.height)
                        );
                        const clusterHeight = Math.max(30, groupBottom - groupTop);
                        const hasOverdue = group.items.some((it) => it.kind === 'overdue');
                        const hasOpen = group.items.some((it) => it.kind === 'followup');
                        const clusterKind = hasOverdue
                          ? 'overdue'
                          : hasOpen
                            ? 'followup'
                            : 'completed';
                        const count = group.items.length;
                        const earliest = [...group.items].sort(
                          (a, b) => a.startTimeMs - b.startTimeMs
                        )[0];

                        return (
                          <button
                            key={`cluster-${d.dateKey}-${gIdx}`}
                            type="button"
                            className={`cal-timed-card is-${clusterKind} is-cluster`}
                            style={{
                              top: groupTop,
                              height: clusterHeight - 1,
                              left: 0,
                              width: '100%'
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectDay(d.dateKey);
                            }}
                          >
                            <span className="cal-timed-title">{count} follow-ups</span>
                            {clusterHeight >= 44 && (
                              <span className="cal-timed-sub">{earliest?.startLabel || ''}</span>
                            )}
                          </button>
                        );
                      })
                    : timedItems.map((ev) => {
                        const colCount = ev.colCount || 1;
                        const colIndex = ev.colIndex || 0;
                        const widthPct = 100 / colCount;
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            className={`cal-timed-card is-${ev.kind}${colIndex > 0 ? ' has-col-divider' : ''}`}
                            style={{
                              top: ev.top,
                              height: ev.height - 1,
                              left: `${colIndex * widthPct}%`,
                              width: `${widthPct}%`
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectDay(d.dateKey);
                            }}
                          >
                            <span className="cal-timed-title">{ev.title}</span>
                            {ev.sub && ev.height >= 34 && <span className="cal-timed-sub">{ev.sub}</span>}
                          </button>
                        );
                      })}
                </div>
              );
            })}
          </div>
        </div>
        {renderLegend()}
      </div>
    );
  };

  if (isMobileViewport) {
    const totalSelectedEvents = selectedBucket.followUps.length + selectedBucket.todos.length;
    return (
      <div className="cal-page cal-page--mobile">
        <section
          className="cal-mobile-top"
          onTouchStart={(e) => {
            mobileSwipeStartXRef.current = e.touches?.[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            const startX = mobileSwipeStartXRef.current;
            const endX = e.changedTouches?.[0]?.clientX ?? null;
            mobileSwipeStartXRef.current = null;
            if (startX != null && endX != null) {
              const delta = endX - startX;
              if (Math.abs(delta) > 48) {
                handleNavigateMonth(delta < 0 ? 1 : -1);
              }
            }
          }}
        >
          <div className="cal-mobile-head" ref={jumpPickerRef}>
            <h2 className="cal-mobile-month">{formatMonthYear(viewYear, viewMonth)}</h2>
            <div className="cal-mobile-nav">
              <button
                type="button"
                className="cal-mobile-nav-btn"
                onClick={() => handleNavigateMonth(-1)}
                aria-label="Previous month"
              >
                <ChevronLeft size={17} />
              </button>
              <button
                type="button"
                className="cal-mobile-nav-btn"
                onClick={() => handleNavigateMonth(1)}
                aria-label="Next month"
              >
                <ChevronRight size={17} />
              </button>
              <button
                type="button"
                className={`cal-mobile-nav-btn${isJumpPickerOpen ? ' is-open' : ''}`}
                onClick={toggleJumpPicker}
                aria-label="Jump to date"
                aria-expanded={isJumpPickerOpen}
              >
                <Calendar size={16} />
              </button>
            </div>
            {isJumpPickerOpen && renderJumpPopover()}
          </div>

          <div className="cal-mobile-cal-body">
          <div className="cal-mobile-weekdays">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wd, idx) => (
              <span
                key={wd}
                className={`cal-mobile-wd${idx === 0 || idx === 6 ? ' is-weekend' : ''}`}
              >
                {wd}
              </span>
            ))}
          </div>

          <div className="cal-mobile-grid">
            {monthCells.map((cell) => {
              if (cell.isOutside) {
                return (
                  <div
                    key={cell.dateKey}
                    className="cal-mobile-day is-empty"
                    aria-hidden="true"
                  />
                );
              }
              const bucket = eventsByDate.get(cell.dateKey) || { followUps: [], todos: [] };
              const isToday = cell.dateKey === todayKey;
              const isSelected = cell.dateKey === selectedDateKey;

              const hasOverdueFu = bucket.followUps.some(
                (f) => f.status !== 'completed' && getFollowUpUrgency(f.due_date) === 'overdue'
              );
              const hasOverdueTodo = bucket.todos.some(
                (t) => !t.completed && cell.dateKey < todayKey
              );
              const hasOpenFu = bucket.followUps.some(
                (f) => f.status !== 'completed' && getFollowUpUrgency(f.due_date) !== 'overdue'
              );
              const hasOpenTodo = bucket.todos.some(
                (t) => !t.completed && cell.dateKey >= todayKey
              );
              const hasDone =
                bucket.followUps.some((f) => f.status === 'completed') ||
                bucket.todos.some((t) => t.completed);

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => handleSelectDay(cell.dateKey, false)}
                  className={[
                    'cal-mobile-day',
                    cell.isWeekend ? 'is-weekend' : '',
                    isToday ? 'is-today' : '',
                    isSelected ? 'is-selected' : ''
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <span className="cal-mobile-day-num">{cell.day}</span>
                  <span className="cal-mobile-dots" aria-hidden="true">
                    {hasOverdueFu && <span className="cal-legend-dot is-overdue" />}
                    {hasOverdueTodo && <span className="cal-legend-dot is-overdue-todo" />}
                    {hasOpenFu && <span className="cal-legend-dot is-followup" />}
                    {hasOpenTodo && <span className="cal-legend-dot is-todo" />}
                    {hasDone && <span className="cal-legend-dot is-completed" />}
                  </span>
                </button>
              );
            })}
          </div>
          </div>
        </section>

        <section className="cal-mobile-events">
          <div className="cal-mobile-events-head">
            <span className="cal-mobile-events-date">
              {selectedDateKey === todayKey
                ? `Today - ${formatShortDate(selectedDateKey)}`
                : formatAgendaDate(selectedDateKey)}
            </span>
            {totalSelectedEvents > 0 && (
              <span className="cal-mobile-events-count">
                {totalSelectedEvents} {totalSelectedEvents === 1 ? 'event' : 'events'}
              </span>
            )}
          </div>
          <div className="cal-agenda-scroll cal-mobile-events-scroll">
            {renderAgendaRows(selectedBucket)}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="cal-page">
      {/* Single Unified Flush Header Bar */}
      <div className="cal-topbar">
        <div className="cal-topbar-left">
          <div className="cal-tabs" role="tablist" aria-label="Calendar view">
            {VIEW_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={scheduleView === tab.id}
                className={`cal-tab-btn ${scheduleView === tab.id ? 'active' : ''}`}
                onClick={() => setScheduleView(tab.id)}
              >
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="cal-topbar-right">
          <div className="report-controls-group report-controls-date-group cal-date-group">
            {scheduleView === 'week' || scheduleView === 'day' ? (
              <div className="report-date-strip">
                <button
                  type="button"
                  className="report-nav-btn"
                  onClick={() => handleNavigate(-1)}
                  aria-label="Previous week"
                >
                  <ChevronLeft size={16} />
                </button>

                <div className="report-strip-track">
                  {(() => {
                    const activeIdx = weekDays.findIndex((d) => d.dateKey === selectedDateKey);
                    if (activeIdx >= 0) lastActiveDayIdxRef.current = activeIdx;
                    return (
                      <div
                        className="report-active-box"
                        aria-hidden="true"
                        style={{
                          transform: `translateX(calc(${lastActiveDayIdxRef.current} * (100% + var(--report-day-gap))))`,
                          opacity: activeIdx >= 0 ? 1 : 0
                        }}
                      />
                    );
                  })()}
                  {weekDays.map((d) => {
                    const isSelected = d.dateKey === selectedDateKey;
                    const { top, num } = formatDayPill(d.dateKey, todayKey);
                    return (
                      <button
                        key={d.dateKey}
                        type="button"
                        className={`report-day-btn ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => {
                          setSelectedDateKey(d.dateKey);
                          setAnchorDateKey(d.dateKey);
                        }}
                      >
                        <span className="report-day-weekday">{top}</span>
                        <span className="report-day-number">{num}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="report-nav-btn"
                  onClick={() => handleNavigate(1)}
                  aria-label="Next week"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            ) : (
              <div className="report-period-nav">
                <button
                  type="button"
                  className="report-nav-btn"
                  onClick={() => handleNavigate(-1)}
                  aria-label={`Previous ${scheduleView}`}
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="report-period-label">{rangeLabel}</span>
                <button
                  type="button"
                  className="report-nav-btn"
                  onClick={() => handleNavigate(1)}
                  aria-label={`Next ${scheduleView}`}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}

            <div className="report-calendar-wrap cal-booking-link-wrap" ref={bookingPopoverRef}>
              <button
                type="button"
                className={`cal-booking-trigger-btn${isBookingPopoverOpen ? ' is-open' : ''}`}
                onClick={() => {
                  setIsJumpPickerOpen(false);
                  setIsBookingPopoverOpen((prev) => !prev);
                }}
                aria-label="Booking Links"
                title="Booking Links"
                aria-expanded={isBookingPopoverOpen}
              >
                <Link2 size={14} />
                <span className="cal-booking-trigger-label">Booking Links</span>
              </button>

              {isBookingPopoverOpen && (
                <div className="cal-booking-popover" role="dialog" aria-label="Booking Links">
                  <div className="cal-booking-popover-head">
                    <span>Booking Links</span>
                  </div>
                  {bookingSetup.profile?.handle ? (
                    <div className="cal-booking-popover-list">
                      <div className="cal-booking-popover-row">
                        <div className="cal-booking-popover-meta">
                          <span className="cal-booking-popover-name">All Meetings</span>
                          <span className="cal-booking-popover-sub">/book/{bookingSetup.profile.handle}</span>
                        </div>
                        <div className="cal-booking-popover-btns">
                          <button
                            type="button"
                            className="cal-booking-popover-icon-btn"
                            title="Copy profile link"
                            onClick={() => handleCopyBookingUrl(getBookingPublicUrl(bookingSetup.profile.handle), 'prof')}
                          >
                            {copiedBookingKey === 'prof' ? <Check size={13} /> : <Copy size={13} />}
                          </button>
                          <a
                            href={getBookingPublicUrl(bookingSetup.profile.handle)}
                            target="_blank"
                            rel="noreferrer"
                            className="cal-booking-popover-icon-btn"
                            title="Open profile page"
                          >
                            <ExternalLink size={13} />
                          </a>
                        </div>
                      </div>

                      {bookingSetup.links
                        .filter((l) => l.is_active !== false)
                        .map((l) => {
                          const url = getBookingPublicUrl(bookingSetup.profile.handle, l.slug);
                          return (
                            <div key={l.id} className="cal-booking-popover-row">
                              <div className="cal-booking-popover-meta">
                                <span className="cal-booking-popover-name">{l.title}</span>
                                <span className="cal-booking-popover-sub">
                                  {l.duration_minutes}m · {detectMeetingProvider(l.meeting_url)}
                                </span>
                              </div>
                              <div className="cal-booking-popover-btns">
                                <button
                                  type="button"
                                  className="cal-booking-popover-icon-btn"
                                  title="Copy booking link"
                                  onClick={() => handleCopyBookingUrl(url, l.id)}
                                >
                                  {copiedBookingKey === l.id ? <Check size={13} /> : <Copy size={13} />}
                                </button>
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="cal-booking-popover-icon-btn"
                                  title="Open booking link"
                                >
                                  <ExternalLink size={13} />
                                </a>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  ) : (
                    <div className="cal-booking-popover-empty">
                      No booking links yet. Configure your handle and meeting links in Settings.
                    </div>
                  )}

                  {typeof onOpenBookingSettings === 'function' && (
                    <button
                      type="button"
                      className="cal-booking-popover-foot"
                      onClick={() => {
                        setIsBookingPopoverOpen(false);
                        onOpenBookingSettings();
                      }}
                    >
                      <span>{bookingSetup.profile?.handle ? 'Configure in Settings' : 'Set up in Settings'}</span>
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="report-calendar-wrap" ref={jumpPickerRef}>
              <button
                type="button"
                className={`report-nav-btn${isJumpPickerOpen ? ' is-open' : ''}`}
                onClick={toggleJumpPicker}
                aria-label="Jump to date"
                title="Jump to date"
                aria-expanded={isJumpPickerOpen}
              >
                <Calendar size={15} />
              </button>
              {isJumpPickerOpen && renderJumpPopover()}
            </div>
          </div>
        </div>
      </div>

      {/* Main Calendar Workspace */}
      <div className="cal-workspace-card">
        {scheduleView === 'month' && (
          <div className="cal-month-layout">
            <div className="cal-month-pane" data-tour="cal-grid">
              <div
                className="cal-month-grid"
                style={{ '--cal-weeks': Math.ceil(monthCells.length / 7) }}
              >
                {WEEKDAYS.map((wd) => (
                  <div key={wd} className="cal-month-wd">
                    {wd}
                  </div>
                ))}
                {monthCells.map((cell) => {
                  const bucket = eventsByDate.get(cell.dateKey) || {
                    followUps: [],
                    todos: [],
                    bookings: []
                  };
                  const isToday = cell.dateKey === todayKey;
                  const isSelected = cell.dateKey === selectedDateKey;

                  const bookingsCount = bucket.bookings.length;

                  const overdueFollowUpsCount = bucket.followUps.filter(
                    (f) => f.status !== 'completed' && getFollowUpUrgency(f.due_date) === 'overdue'
                  ).length;

                  const overdueTodosCount = bucket.todos.filter(
                    (t) => !t.completed && cell.dateKey < todayKey
                  ).length;

                  const followUpsCount = bucket.followUps.filter(
                    (f) => f.status !== 'completed' && getFollowUpUrgency(f.due_date) !== 'overdue'
                  ).length;

                  const todosCount = bucket.todos.filter(
                    (t) => !t.completed && cell.dateKey >= todayKey
                  ).length;

                  const completedCount =
                    bucket.followUps.filter((f) => f.status === 'completed').length +
                    bucket.todos.filter((t) => t.completed).length;

                  const hasCounts =
                    bookingsCount > 0 ||
                    overdueFollowUpsCount > 0 ||
                    overdueTodosCount > 0 ||
                    followUpsCount > 0 ||
                    todosCount > 0 ||
                    completedCount > 0;

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => handleSelectDay(cell.dateKey, cell.isOutside)}
                      className={[
                        'cal-month-cell',
                        cell.isOutside ? 'is-outside' : '',
                        cell.isWeekend ? 'is-weekend' : '',
                        isToday ? 'is-today' : '',
                        isSelected ? 'is-selected' : ''
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <div className="cal-month-cell-top">
                        <span className="cal-month-num">{cell.day}</span>
                      </div>
                      {hasCounts && (
                        <div className="cal-month-counts">
                          {bookingsCount > 0 && (
                            <span
                              className="cal-count-chip is-booking"
                              title={`${bookingsCount} ${bookingsCount === 1 ? 'booking' : 'bookings'}`}
                            >
                              {bookingsCount}
                            </span>
                          )}
                          {overdueFollowUpsCount > 0 && (
                            <span
                              className="cal-count-chip is-overdue"
                              title={`${overdueFollowUpsCount} overdue ${overdueFollowUpsCount === 1 ? 'follow-up' : 'follow-ups'}`}
                            >
                              {overdueFollowUpsCount}
                            </span>
                          )}
                          {overdueTodosCount > 0 && (
                            <span
                              className="cal-count-chip is-overdue-todo"
                              title={`${overdueTodosCount} overdue ${overdueTodosCount === 1 ? 'to-do' : 'to-dos'}`}
                            >
                              {overdueTodosCount}
                            </span>
                          )}
                          {followUpsCount > 0 && (
                            <span
                              className="cal-count-chip is-followup"
                              title={`${followUpsCount} ${followUpsCount === 1 ? 'follow-up' : 'follow-ups'}`}
                            >
                              {followUpsCount}
                            </span>
                          )}
                          {todosCount > 0 && (
                            <span
                              className="cal-count-chip is-todo"
                              title={`${todosCount} ${todosCount === 1 ? 'to-do' : 'to-dos'}`}
                            >
                              {todosCount}
                            </span>
                          )}
                          {completedCount > 0 && (
                            <span
                              className="cal-count-chip is-completed"
                              title={`${completedCount} completed`}
                            >
                              {completedCount}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              {renderLegend()}
            </div>

            {renderAgendaPane()}
          </div>
        )}

        {scheduleView === 'week' && (
          <div className="cal-day-layout">
            {renderTimeGrid(weekDays, { compactMode: true })}
            {renderAgendaPane()}
          </div>
        )}

        {scheduleView === 'day' && (
          <div className="cal-day-layout">
            {renderTimeGrid(
              [
                {
                  dateKey: selectedDateKey,
                  day: parseDateKey(selectedDateKey)?.getDate() || today.getDate(),
                  weekday: WEEKDAYS[parseDateKey(selectedDateKey)?.getDay() || 0]
                }
              ],
              { compactMode: false }
            )}
            {renderAgendaPane()}
          </div>
        )}
      </div>
    </div>
  );
}
