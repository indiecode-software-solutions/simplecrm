import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe,
  Video
} from 'lucide-react';
import Skeleton from './common/Skeleton';
import {
  buildGoogleCalendarUrl,
  detectMeetingProvider,
  fetchPublicBookingProfile,
  fetchPublicBookingSlots,
  getDefaultTimezone,
  submitPublicBooking
} from '../lib/publicBookingApi';
import '../styles/booking.css';

const PROFILE_CACHE_TTL_MS = 5 * 60 * 1000;

function readCachedProfile(handle) {
  try {
    const key = `pbk_profile_${String(handle || '').toLowerCase().trim()}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.ts || Date.now() - parsed.ts > PROFILE_CACHE_TTL_MS) return null;
    if (!parsed?.profile) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedProfile(handle, profile, links) {
  try {
    const key = `pbk_profile_${String(handle || '').toLowerCase().trim()}`;
    sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), profile, links }));
  } catch {
    // ignore storage errors
  }
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'H';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function buildMonthGrid(year, month) {
  const first = new Date(year, month, 1);
  const startOffset = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(new Date(year, month, day));
  }
  return cells;
}

function PhoneDigitBoxes({ value, onChange }) {
  const inputRef = useRef(null);
  const [isFocused, setIsFocused] = useState(false);
  const [caretIdx, setCaretIdx] = useState(0);

  const digits = String(value || '').replace(/\D/g, '').slice(0, 10);
  const slots = Array.from({ length: 10 }, (_, i) => digits[i] || '');
  const activeIdx = Math.min(caretIdx, 9);

  const syncCaret = () => {
    const el = inputRef.current;
    if (!el) return;
    const pos = typeof el.selectionStart === 'number' ? el.selectionStart : digits.length;
    setCaretIdx(Math.max(0, Math.min(9, pos)));
  };

  const handleChange = (e) => {
    const raw = String(e.target.value || '').replace(/\D/g, '');
    const next =
      raw.length > 10
        ? raw.length - digits.length > 1
          ? raw.slice(-10)
          : raw.slice(0, 10)
        : raw;
    onChange(next);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      const pos = typeof el.selectionStart === 'number' ? el.selectionStart : next.length;
      const clamped = Math.max(0, Math.min(next.length, pos));
      setCaretIdx(Math.min(9, clamped));
    });
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '');
    if (!pasted) return;
    const normalized = pasted.length > 10 ? pasted.slice(-10) : pasted;
    onChange(normalized);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        const end = normalized.length;
        el.setSelectionRange(end, end);
      }
      setCaretIdx(Math.min(9, normalized.length));
    });
  };

  const handleBoxClick = (idx) => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (idx < digits.length) {
      el.setSelectionRange(idx, idx + 1);
      setCaretIdx(idx);
    } else {
      const end = digits.length;
      el.setSelectionRange(end, end);
      setCaretIdx(Math.min(9, end));
    }
  };

  return (
    <div
      className="pbk-phone-row"
      role="group"
      aria-label="10-digit phone number"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleBoxClick(digits.length);
      }}
    >
      <input
        ref={inputRef}
        type="tel"
        name="phone"
        inputMode="numeric"
        autoComplete="tel-national"
        data-1p-ignore="true"
        data-lpignore="true"
        data-bwignore="true"
        aria-label="10-digit phone number"
        className="pbk-phone-hidden-input"
        value={digits}
        onChange={handleChange}
        onPaste={handlePaste}
        onFocus={() => {
          setIsFocused(true);
          requestAnimationFrame(syncCaret);
        }}
        onBlur={() => setIsFocused(false)}
        onKeyUp={syncCaret}
        onSelect={syncCaret}
      />
      <div className="pbk-phone-boxes">
        {slots.map((ch, idx) => {
          const isActive = isFocused && idx === activeIdx;
          return (
            <div
              key={idx}
              aria-hidden="true"
              className={`pbk-phone-box${ch ? ' is-filled' : ''}${isActive ? ' is-active' : ''}${idx === 4 ? ' is-mid-gap' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                handleBoxClick(idx);
              }}
            >
              {ch || (isActive ? <span className="pbk-phone-caret" /> : '')}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function PublicBookingView({ handle, slug = '', onNavigate }) {
  const visitorTz = useMemo(() => getDefaultTimezone(), []);
  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const initialCache = useMemo(() => readCachedProfile(handle), [handle]);
  const latestSlugRef = useRef(slug || '');
  latestSlugRef.current = slug || '';
  const slotsCacheRef = useRef(new Map());

  const [loading, setLoading] = useState(!initialCache);
  const [notFoundError, setNotFoundError] = useState('');
  const [profile, setProfile] = useState(() => initialCache?.profile || null);
  const [links, setLinks] = useState(() => (Array.isArray(initialCache?.links) ? initialCache.links : []));
  const [selectedSlug, setSelectedSlug] = useState(slug || '');

  // Calendar state
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState('');
  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);

  // Step state: 'pick' | 'form' | 'confirmed'
  const [step, setStep] = useState('pick');
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestNotes, setGuestNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  useEffect(() => {
    setSelectedSlug(slug || '');
    setStep('pick');
    setSelectedSlot(null);
    setConfirmedBooking(null);
  }, [handle, slug]);

  useEffect(() => {
    let active = true;
    slotsCacheRef.current = new Map();
    const cached = readCachedProfile(handle);
    if (cached) {
      setProfile(cached.profile);
      setLinks(Array.isArray(cached.links) ? cached.links : []);
      setLoading(false);
    } else {
      setProfile(null);
      setLinks([]);
      setLoading(true);
    }
    setNotFoundError('');

    const slugForInitialFetch = latestSlugRef.current || '';
    async function load() {
      try {
        const res = await fetchPublicBookingProfile(handle, slugForInitialFetch);
        if (!active) return;
        const nextLinks = Array.isArray(res.links) ? res.links : [];
        setProfile(res.profile);
        setLinks(nextLinks);
        writeCachedProfile(handle, res.profile, nextLinks);

        if (res.initial_slots?.date && slugForInitialFetch) {
          const cacheKey = `${slugForInitialFetch}:${res.initial_slots.date}`;
          const preloaded = Array.isArray(res.initial_slots.slots) ? res.initial_slots.slots : [];
          slotsCacheRef.current.set(cacheKey, preloaded);
          setSelectedDateKey((prev) => prev || res.initial_slots.date);
          setSlots(preloaded);
          setLoadingSlots(false);
        }
      } catch (err) {
        if (active && !cached) {
          setNotFoundError(err?.message || 'This booking link is not available.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [handle]);

  const activeLink = useMemo(() => {
    if (!selectedSlug) return null;
    return links.find((l) => l.slug === selectedSlug) || null;
  }, [links, selectedSlug]);

  // Auto-select first available date once profile & active link are ready
  useEffect(() => {
    if (!profile || !activeLink || selectedDateKey) return;
    const avail = Array.isArray(profile.available_days) ? profile.available_days.map(Number) : [1, 2, 3, 4, 5];
    const cursor = new Date();
    for (let i = 0; i < 60; i++) {
      if (avail.includes(cursor.getDay())) {
        setSelectedDateKey(toDateKey(cursor));
        setViewYear(cursor.getFullYear());
        setViewMonth(cursor.getMonth());
        return;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  }, [profile, activeLink, selectedDateKey]);

  // Load slots for selectedDateKey (with in-memory cache per slug:date)
  useEffect(() => {
    if (!profile || !activeLink || !selectedDateKey) return;
    const cacheKey = `${activeLink.slug}:${selectedDateKey}`;
    if (slotsCacheRef.current.has(cacheKey)) {
      setSlots(slotsCacheRef.current.get(cacheKey));
      setLoadingSlots(false);
      return;
    }

    let active = true;
    async function loadSlots() {
      setLoadingSlots(true);
      try {
        const list = await fetchPublicBookingSlots(profile.handle, activeLink.slug, selectedDateKey);
        slotsCacheRef.current.set(cacheKey, list);
        if (active) setSlots(list);
      } catch {
        if (active) setSlots([]);
      } finally {
        if (active) setLoadingSlots(false);
      }
    }
    loadSlots();
    return () => {
      active = false;
    };
  }, [profile, activeLink, selectedDateKey]);

  const selectMeetingLink = (nextSlug) => {
    setSelectedSlug(nextSlug);
    setSelectedDateKey('');
    setSelectedSlot(null);
    setStep('pick');
    setSubmitError('');
    if (onNavigate) {
      onNavigate(`/book/${encodeURIComponent(handle)}/${encodeURIComponent(nextSlug)}`);
    }
  };

  const goToHub = () => {
    setSelectedSlug('');
    setSelectedSlot(null);
    setStep('pick');
    setSubmitError('');
    if (onNavigate) {
      onNavigate(`/book/${encodeURIComponent(handle)}`);
    }
  };

  const monthCells = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const monthLabel = useMemo(
    () => new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    [viewYear, viewMonth]
  );

  const availDaysSet = useMemo(() => {
    const list = Array.isArray(profile?.available_days) ? profile.available_days.map(Number) : [1, 2, 3, 4, 5];
    return new Set(list);
  }, [profile]);

  const isPrevMonthDisabled =
    viewYear < now.getFullYear() || (viewYear === now.getFullYear() && viewMonth <= now.getMonth());

  const handleMonthShift = (delta) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (!selectedSlot || !activeLink || !profile) return;
    const cleanDigits = String(guestPhone || '').replace(/\D/g, '').slice(0, 10);
    if (cleanDigits.length !== 10) {
      setSubmitError('Please enter a valid 10-digit phone number.');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const booking = await submitPublicBooking({
        handle: profile.handle,
        slug: activeLink.slug,
        start_time: selectedSlot.start,
        guest_name: guestName.trim(),
        guest_email: guestEmail.trim(),
        guest_phone: cleanDigits,
        guest_notes: guestNotes.trim(),
        guest_timezone: visitorTz
      });
      setConfirmedBooking(booking);
      setStep('confirmed');
    } catch (err) {
      setSubmitError(err?.message || 'Could not confirm booking.');
      if (err?.status === 409) {
        const refreshed = await fetchPublicBookingSlots(profile.handle, activeLink.slug, selectedDateKey).catch(() => []);
        setSlots(refreshed);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const formatSlotTime = (iso) =>
    new Date(iso).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: visitorTz
    });

  const formatFullDateTime = (startIso, endIso) => {
    const start = new Date(startIso);
    const datePart = start.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: visitorTz
    });
    const timePart = `${formatSlotTime(startIso)} – ${formatSlotTime(endIso)}`;
    return `${datePart} · ${timePart}`;
  };

  if (loading && !profile) {
    if (selectedSlug) {
      return (
        <div className="pbk-page">
          <div className="pbk-card" aria-busy="true" aria-label="Loading booking page">
            <div className="pbk-grid">
              <div className="pbk-info-col">
                <div className="pbk-host-row" style={{ marginTop: 8 }}>
                  <Skeleton width="36px" height="36px" circle />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                    <Skeleton width="120px" height="14px" />
                    <Skeleton width="76px" height="11px" />
                  </div>
                </div>
                <Skeleton width="75%" height="20px" style={{ marginTop: 10 }} />
                <Skeleton width="100%" height="12px" />
                <Skeleton width="68%" height="12px" />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
                  <Skeleton width="90px" height="13px" />
                  <Skeleton width="110px" height="13px" />
                </div>
              </div>

              <div className="pbk-cal-col">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
                  <Skeleton width="130px" height="18px" />
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Skeleton width="30px" height="30px" borderRadius="8px" />
                    <Skeleton width="30px" height="30px" borderRadius="8px" />
                  </div>
                </div>
                <div className="pbk-skeleton-cal-grid">
                  {Array.from({ length: 28 }).map((_, i) => (
                    <Skeleton key={i} width="100%" height="36px" borderRadius="8px" />
                  ))}
                </div>
              </div>

              <div className="pbk-slots-col">
                <Skeleton width="110px" height="14px" style={{ marginBottom: 14 }} />
                <div className="pbk-slots-list">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                    <Skeleton key={i} width="100%" height="40px" borderRadius="8px" />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="pbk-footer">Powered by simplecrm</div>
        </div>
      );
    }

    return (
      <div className="pbk-page">
        <div className="pbk-card is-hub" aria-busy="true" aria-label="Loading booking profile">
          <div className="pbk-hub-head">
            <Skeleton width="48px" height="48px" circle />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, flex: 1 }}>
              <Skeleton width="145px" height="18px" />
              <Skeleton width="88px" height="12px" />
            </div>
          </div>
          <div className="pbk-hub-list">
            {[1, 2].map((i) => (
              <div key={i} className="pbk-skeleton-row">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                  <Skeleton width={i === 1 ? '48%' : '62%'} height="15px" />
                  <Skeleton width="140px" height="12px" />
                </div>
                <Skeleton width="14px" height="14px" borderRadius="4px" />
              </div>
            ))}
          </div>
        </div>
        <div className="pbk-footer">Powered by simplecrm</div>
      </div>
    );
  }

  if (notFoundError || !profile) {
    return (
      <div className="pbk-page">
        <div className="pbk-card is-hub" style={{ padding: '44px 32px', textAlign: 'center' }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 600, color: '#09090b' }}>
            Booking link unavailable
          </h2>
          <p style={{ margin: 0, fontSize: 14, color: '#71717a' }}>
            {notFoundError || "This booking link doesn't exist or has been paused."}
          </p>
        </div>
      </div>
    );
  }

  // Confirmed Screen
  if (step === 'confirmed' && confirmedBooking) {
    return (
      <div className="pbk-page">
        <div className="pbk-card is-confirmed">
          <div className="pbk-confirm-badge">
            <Check size={24} strokeWidth={2.5} />
          </div>
          <h1 className="pbk-confirm-title">You&apos;re booked</h1>
          <p className="pbk-confirm-sub">
            Your online meeting with {confirmedBooking.host_name || profile.display_name} is confirmed.
          </p>

          <div className="pbk-confirm-box">
            <div style={{ fontWeight: 600, fontSize: 14.5, color: '#09090b' }}>
              {confirmedBooking.link_title}
            </div>
            <div className="pbk-meta-row">
              <Calendar size={14} />
              <span>{formatFullDateTime(confirmedBooking.start_time, confirmedBooking.end_time)}</span>
            </div>
            <div className="pbk-meta-row">
              <Globe size={14} />
              <span>{visitorTz.replace(/_/g, ' ')}</span>
            </div>
            <div className="pbk-meta-row">
              <Video size={14} />
              <span>{detectMeetingProvider(confirmedBooking.meeting_url)}</span>
            </div>
          </div>

          <div className="pbk-confirm-actions">
            {confirmedBooking.meeting_url && (
              <a
                href={confirmedBooking.meeting_url}
                target="_blank"
                rel="noreferrer"
                className="pbk-btn-primary"
              >
                <span>Join Meeting</span>
                <ExternalLink size={14} />
              </a>
            )}
            <a
              href={buildGoogleCalendarUrl(confirmedBooking)}
              target="_blank"
              rel="noreferrer"
              className="pbk-btn-secondary"
            >
              <Calendar size={14} />
              <span>Add to Calendar</span>
            </a>
          </div>
        </div>
        <div className="pbk-footer">Powered by simplecrm</div>
      </div>
    );
  }

  // Hub View (/book/:handle)
  if (!activeLink) {
    return (
      <div className="pbk-page">
        <div className="pbk-card is-hub">
          <div className="pbk-hub-head">
            <div className="pbk-avatar">
              {profile.avatar_url ? (
                <img src={profile.avatar_url} alt={profile.display_name} />
              ) : (
                getInitials(profile.display_name)
              )}
            </div>
            <div>
              <h1 className="pbk-hub-name">{profile.display_name}</h1>
              {profile.headline && <p className="pbk-hub-headline">{profile.headline}</p>}
            </div>
          </div>

          {links.length === 0 ? (
            <div style={{ padding: '36px 28px', textAlign: 'center', fontSize: 14, color: '#71717a' }}>
              No meeting types are currently available.
            </div>
          ) : (
            <div className="pbk-hub-list">
              {links.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className="pbk-hub-item"
                  onClick={() => selectMeetingLink(l.slug)}
                >
                  <div>
                    <div className="pbk-hub-item-title">{l.title}</div>
                    {l.description && <div className="pbk-hub-item-desc">{l.description}</div>}
                    <div className="pbk-hub-meta">
                      <span>
                        <Clock size={12} />
                        {l.duration_minutes} min
                      </span>
                      <span>
                        <Video size={12} />
                        {detectMeetingProvider(l.meeting_url)}
                      </span>
                    </div>
                  </div>
                  <ChevronRight size={18} color="#a1a1aa" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="pbk-footer">Powered by simplecrm</div>
      </div>
    );
  }

  // Direct Booking View (/book/:handle/:slug)
  const selectedDateLabel = selectedDateKey
    ? new Date(`${selectedDateKey}T12:00:00`).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric'
      })
    : 'Select a date';

  return (
    <div className="pbk-page">
      <div className={`pbk-card${step === 'form' ? ' is-form-card' : ''}`}>
        <div className={`pbk-grid ${step === 'form' ? 'is-form' : ''}`}>
          {/* Left Info Column */}
          <div className="pbk-info-col">
            {links.length > 1 && step === 'pick' && (
              <button type="button" className="pbk-back-btn" onClick={goToHub}>
                <ArrowLeft size={13} />
                <span>All meetings</span>
              </button>
            )}
            <div className="pbk-host-row">
              <div className="pbk-avatar is-sm">
                {profile.avatar_url ? (
                  <img src={profile.avatar_url} alt={profile.display_name} />
                ) : (
                  getInitials(profile.display_name)
                )}
              </div>
              <span className="pbk-host-name">{profile.display_name}</span>
            </div>

            <h1 className="pbk-link-title">{activeLink.title}</h1>
            {activeLink.description && <p className="pbk-link-desc">{activeLink.description}</p>}

            <div className="pbk-meta-list">
              <div className="pbk-meta-row">
                <Clock size={14} />
                <span>{activeLink.duration_minutes} minutes</span>
              </div>
              <div className="pbk-meta-row">
                <Video size={14} />
                <span>{detectMeetingProvider(activeLink.meeting_url)}</span>
              </div>
              <div className="pbk-meta-row">
                <Globe size={14} />
                <span>{visitorTz.replace(/_/g, ' ')}</span>
              </div>
              {step === 'form' && selectedSlot && (
                <div className="pbk-meta-row" style={{ marginTop: 4, color: '#09090b', fontWeight: 500 }}>
                  <Calendar size={14} />
                  <span>{formatFullDateTime(selectedSlot.start, selectedSlot.end)}</span>
                </div>
              )}
            </div>
          </div>

          {step === 'pick' ? (
            <>
              {/* Center Calendar */}
              <div className="pbk-cal-col">
                <div className="pbk-cal-head">
                  <span className="pbk-cal-month">{monthLabel}</span>
                  <div className="pbk-cal-nav">
                    <button
                      type="button"
                      className="pbk-icon-btn"
                      onClick={() => handleMonthShift(-1)}
                      disabled={isPrevMonthDisabled}
                      aria-label="Previous month"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button
                      type="button"
                      className="pbk-icon-btn"
                      onClick={() => handleMonthShift(1)}
                      aria-label="Next month"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>

                <div className="pbk-weekdays">
                  {WEEKDAYS.map((wd) => (
                    <div key={wd} className="pbk-weekday">{wd}</div>
                  ))}
                </div>

                <div className="pbk-days-grid">
                  {monthCells.map((dateObj, idx) => {
                    if (!dateObj) return <div key={`empty-${idx}`} />;
                    const key = toDateKey(dateObj);
                    const isPast = key < todayKey;
                    const isUnavailableDay = !availDaysSet.has(dateObj.getDay());
                    const isSelected = key === selectedDateKey;
                    const isToday = key === todayKey;
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={isPast || isUnavailableDay}
                        className={`pbk-day-btn ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`}
                        onClick={() => {
                          setSelectedDateKey(key);
                          setSelectedSlot(null);
                        }}
                      >
                        {dateObj.getDate()}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Slots */}
              <div className="pbk-slots-col">
                <div className="pbk-slots-date">{selectedDateLabel}</div>
                {loadingSlots ? (
                  <div className="pbk-slots-list" aria-busy="true" aria-label="Loading available times">
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                      <Skeleton key={i} width="100%" height="40px" borderRadius="8px" />
                    ))}
                  </div>
                ) : slots.length === 0 ? (
                  <div className="pbk-slots-empty">
                    No open slots on this date. Please pick another day.
                  </div>
                ) : (
                  <div className="pbk-slots-list">
                    {slots.map((slot) => (
                      <button
                        key={slot.start}
                        type="button"
                        className="pbk-slot-btn"
                        onClick={() => {
                          setSelectedSlot(slot);
                          setSubmitError('');
                          setStep('form');
                        }}
                      >
                        {formatSlotTime(slot.start)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="pbk-form-col">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
                <h2 className="pbk-form-title" style={{ margin: 0 }}>Enter your details</h2>
                <button type="button" className="pbk-back-btn" onClick={() => setStep('pick')}>
                  Change time
                </button>
              </div>

              <form className="pbk-form" onSubmit={handleConfirm}>
                <label className="pbk-field">
                  <span>Your Name *</span>
                  <input
                    type="text"
                    name="guest_name"
                    autoComplete="name"
                    data-1p-ignore="true"
                    data-lpignore="true"
                    required
                    className="pbk-input"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Full name"
                  />
                </label>

                <label className="pbk-field">
                  <span>Email Address *</span>
                  <input
                    type="email"
                    name="guest_email"
                    autoComplete="email"
                    data-1p-ignore="true"
                    data-lpignore="true"
                    required
                    className="pbk-input"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="you@company.com"
                  />
                </label>

                <div className="pbk-field">
                  <span>Phone Number *</span>
                  <PhoneDigitBoxes
                    value={guestPhone}
                    onChange={(nextDigits) => {
                      setGuestPhone(nextDigits);
                      if (submitError) setSubmitError('');
                    }}
                  />
                </div>

                <label className="pbk-field">
                  <span>Notes (optional)</span>
                  <textarea
                    rows={2}
                    className="pbk-input pbk-textarea"
                    value={guestNotes}
                    onChange={(e) => setGuestNotes(e.target.value)}
                    placeholder="Anything you'd like us to prepare before the call?"
                  />
                </label>

                {submitError && <div className="pbk-error">{submitError}</div>}

                <div className="pbk-form-actions">
                  <button
                    type="button"
                    className="pbk-btn-secondary"
                    onClick={() => setStep('pick')}
                    disabled={submitting}
                  >
                    Back
                  </button>
                  <button type="submit" className="pbk-btn-primary" disabled={submitting}>
                    {submitting ? 'Booking...' : 'Confirm Booking'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
      <div className="pbk-footer">Powered by simplecrm</div>
    </div>
  );
}
