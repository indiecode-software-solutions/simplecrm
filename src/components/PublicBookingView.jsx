import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Globe,
  Video
} from 'lucide-react';
import {
  detectMeetingProvider,
  downloadBookingIcs,
  fetchPublicBookingProfile,
  fetchPublicBookingSlots,
  getDefaultTimezone,
  submitPublicBooking
} from '../lib/bookings';
import '../styles/booking.css';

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

export default function PublicBookingView({ handle, slug = '', onNavigate }) {
  const visitorTz = useMemo(() => getDefaultTimezone(), []);
  const todayKey = useMemo(() => toDateKey(new Date()), []);

  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState('');
  const [profile, setProfile] = useState(null);
  const [links, setLinks] = useState([]);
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
    async function load() {
      setLoading(true);
      setNotFoundError('');
      try {
        const res = await fetchPublicBookingProfile(handle, slug);
        if (!active) return;
        setProfile(res.profile);
        setLinks(Array.isArray(res.links) ? res.links : []);
      } catch (err) {
        if (active) setNotFoundError(err?.message || 'This booking link is not available.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [handle, slug]);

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

  // Load slots for selectedDateKey
  useEffect(() => {
    if (!profile || !activeLink || !selectedDateKey) return;
    let active = true;
    async function loadSlots() {
      setLoadingSlots(true);
      try {
        const list = await fetchPublicBookingSlots(profile.handle, activeLink.slug, selectedDateKey);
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
    setSubmitting(true);
    setSubmitError('');
    try {
      const booking = await submitPublicBooking({
        handle: profile.handle,
        slug: activeLink.slug,
        start_time: selectedSlot.start,
        guest_name: guestName.trim(),
        guest_email: guestEmail.trim(),
        guest_phone: guestPhone.trim(),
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

  if (loading) {
    return (
      <div className="pbk-page">
        <div className="pbk-card is-hub" style={{ padding: 36, textAlign: 'center', color: '#71717a', fontSize: 14 }}>
          Loading availability...
        </div>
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
            <button
              type="button"
              className="pbk-btn-secondary"
              onClick={() => downloadBookingIcs(confirmedBooking)}
            >
              <Download size={14} />
              <span>Add to Calendar (.ics)</span>
            </button>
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
      <div className="pbk-card">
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
                  <div className="pbk-slots-empty">Loading times...</div>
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
                    required
                    className="pbk-input"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="you@company.com"
                  />
                </label>

                <label className="pbk-field">
                  <span>Phone (optional)</span>
                  <input
                    type="tel"
                    className="pbk-input"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                  />
                </label>

                <label className="pbk-field">
                  <span>Notes (optional)</span>
                  <textarea
                    rows={3}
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
