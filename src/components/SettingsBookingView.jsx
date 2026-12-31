import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  Trash2,
  Video,
  X
} from 'lucide-react';
import Skeleton from './common/Skeleton';
import {
  BOOKING_BUFFERS,
  BOOKING_DURATIONS,
  COMMON_TIMEZONES,
  createBookingLink,
  deleteBookingLink,
  detectMeetingProvider,
  fetchBookingPipelines,
  fetchMyBookingSetup,
  getBookingPublicUrl,
  getDefaultTimezone,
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

  const browserTz = getDefaultTimezone();
  const timezoneChoices = COMMON_TIMEZONES.includes(browserTz)
    ? COMMON_TIMEZONES
    : [browserTz, ...COMMON_TIMEZONES];

  const [loading, setLoading] = useState(!isTourDemo);
  const [missingTable, setMissingTable] = useState(false);

  // Profile state
  const [savedProfile, setSavedProfile] = useState(null);
  const [handle, setHandle] = useState(() => slugifyHandle(currentUser?.name || currentUser?.email?.split('@')[0] || ''));
  const [displayName, setDisplayName] = useState(() => currentUser?.name || '');
  const [headline, setHeadline] = useState(() => currentUser?.job_title || '');
  const [timezone, setTimezone] = useState(() => currentUser?.timezone || browserTz);
  const [availableDays, setAvailableDays] = useState([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('18:00');
  const [bufferMinutes, setBufferMinutes] = useState(15);
  const [isAccepting, setIsAccepting] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedFlash, setProfileSavedFlash] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Links state
  const [links, setLinks] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [copiedId, setCopiedId] = useState(null);
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState(null);
  const [linkForm, setLinkForm] = useState(EMPTY_LINK_FORM);
  const [savingLink, setSavingLink] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (isTourDemo) {
      const demoHandle = slugifyHandle(currentUser?.name || 'alex-mehta') || 'alex-mehta';
      setSavedProfile({
        id: 'demo-prof',
        handle: demoHandle,
        display_name: currentUser?.name || 'Alex Mehta',
        headline: 'Product Specialist',
        timezone: browserTz,
        available_days: [1, 2, 3, 4, 5],
        start_time: '10:00',
        end_time: '18:00',
        buffer_minutes: 15,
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
        const [res, pipeList] = await Promise.all([
          fetchMyBookingSetup(userId, companyId),
          fetchBookingPipelines(companyId)
        ]);
        if (!active) return;
        setPipelines(Array.isArray(pipeList) ? pipeList : []);
        setMissingTable(Boolean(res.missingTable));
        if (res.profile) {
          setSavedProfile(res.profile);
          setHandle(res.profile.handle || '');
          setDisplayName(res.profile.display_name || currentUser?.name || '');
          setHeadline(res.profile.headline || '');
          setTimezone(res.profile.timezone || browserTz);
          setAvailableDays(
            Array.isArray(res.profile.available_days) && res.profile.available_days.length > 0
              ? res.profile.available_days.map(Number)
              : [1, 2, 3, 4, 5]
          );
          setStartTime(res.profile.start_time || '10:00');
          setEndTime(res.profile.end_time || '18:00');
          setBufferMinutes(Number(res.profile.buffer_minutes) || 0);
          setIsAccepting(res.profile.is_active !== false);
        }
        setLinks(Array.isArray(res.links) ? res.links : []);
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
        buffer_minutes: bufferMinutes,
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

  const openCreateLink = () => {
    setEditingLink(null);
    setLinkForm({ ...EMPTY_LINK_FORM });
    setLinkError('');
    setIsLinkModalOpen(true);
  };

  const openEditLink = (link) => {
    setEditingLink(link);
    setLinkForm({
      title: link.title || '',
      duration_minutes: Number(link.duration_minutes) || 30,
      meeting_url: link.meeting_url || '',
      description: link.description || '',
      pipeline_id: link.pipeline_id || '',
      create_lead_and_followup: link.create_lead_and_followup !== false
    });
    setLinkError('');
    setIsLinkModalOpen(true);
  };

  const handleSaveLink = async (e) => {
    e.preventDefault();
    const derivedSlug = slugifyLink(linkForm.title);
    if (!linkForm.title.trim() || !derivedSlug) {
      setLinkError('Please enter a meeting title.');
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
      const payload = { ...linkForm, slug: derivedSlug };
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
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span
              className="lead-admin-list-head-cell"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Link2 size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
              Booking Profile
            </span>
            <span
              className="lead-admin-list-head-cell"
              style={{
                minWidth: 80,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'flex-end'
              }}
            >
              {profileSavedFlash ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    color: 'var(--status-success-text-green)',
                    fontWeight: 600
                  }}
                >
                  <Check size={13} strokeWidth={2.5} />
                  Saved
                </span>
              ) : (
                'Availability'
              )}
            </span>
          </div>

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
                    onChange={(e) => setHandle(e.target.value)}
                    onBlur={() => setHandle((h) => slugifyHandle(h))}
                    placeholder="your-name"
                    aria-label="Booking handle"
                  />
                </div>
                {activeProfileUrl && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="booking-outline-btn"
                      onClick={() => handleCopy(activeProfileUrl, 'profile')}
                    >
                      {copiedId === 'profile' ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedId === 'profile' ? 'Copied' : 'Copy'}</span>
                    </button>
                    <a
                      href={activeProfileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="booking-icon-btn"
                      title="Open booking page"
                    >
                      <ExternalLink size={13} />
                    </a>
                  </div>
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

            {/* Headline */}
            <div className="lead-admin-row">
              <div className="lead-admin-field">Headline</div>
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
            <div className="lead-admin-row">
              <div className="lead-admin-field">Working Hours</div>
              <div className="lead-admin-val booking-inline-row-pad" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <div className="booking-settings-select-wrap">
                  <select
                    className="booking-settings-select"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    aria-label="Start time"
                    style={{ width: 118 }}
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} className="booking-settings-select-chevron" />
                </div>
                <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>to</span>
                <div className="booking-settings-select-wrap">
                  <select
                    className="booking-settings-select"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    aria-label="End time"
                    style={{ width: 118 }}
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} className="booking-settings-select-chevron" />
                </div>
              </div>
            </div>

            {/* Buffer Time */}
            <div className="lead-admin-row">
              <div className="lead-admin-field">Buffer Time</div>
              <div className="lead-admin-val booking-inline-row-pad" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {BOOKING_BUFFERS.map((buf) => {
                  const active = bufferMinutes === buf;
                  return (
                    <button
                      key={buf}
                      type="button"
                      className={`booking-buffer-btn ${active ? 'is-active' : ''}`}
                      onClick={() => setBufferMinutes(buf)}
                    >
                      {buf}m
                    </button>
                  );
                })}
                <span style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginLeft: 6 }}>
                  between meetings
                </span>
              </div>
            </div>

            {/* Timezone */}
            <div className="lead-admin-row">
              <div className="lead-admin-field">Timezone</div>
              <div className="lead-admin-val booking-inline-row-pad">
                <div className="booking-settings-select-wrap">
                  <select
                    className="booking-settings-select"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    aria-label="Timezone"
                    style={{ minWidth: 220 }}
                  >
                    {timezoneChoices.map((tz) => (
                      <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} className="booking-settings-select-chevron" />
                </div>
              </div>
            </div>

            {/* Accepting Bookings */}
            <div className="lead-admin-row" style={{ borderBottom: 'none' }}>
              <div className="lead-admin-field">Accepting Bookings</div>
              <div className="lead-admin-val booking-inline-row-pad" style={{ gap: 10 }}>
                <SquareSwitch
                  checked={isAccepting}
                  onClick={() => setIsAccepting((prev) => !prev)}
                  ariaLabel="Accepting bookings"
                />
                <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                  {isAccepting ? 'Public booking page is live' : 'Public booking page is paused'}
                </span>
              </div>
            </div>
          </div>

          <div className="profile-card-footer">
            <div style={{ fontSize: 12.5, color: profileError ? 'var(--status-danger-text, #dc2626)' : 'var(--ink-muted)' }}>
              {profileError || 'Guests only see slots during your available hours.'}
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

        {/* Panel 2: Online Meeting Links */}
        <div className="lead-admin-panel" style={{ marginTop: 18 }}>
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
                return (
                  <div
                    key={link.id}
                    className="booking-link-row"
                    style={{ opacity: isActive ? 1 : 0.65 }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 240px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-primary)' }}>
                          {link.title}
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11.5,
                            fontWeight: 500,
                            padding: '2px 7px',
                            borderRadius: 6,
                            background: 'var(--surface-subtle)',
                            border: '1px solid var(--border-default)',
                            color: 'var(--ink-secondary)'
                          }}
                        >
                          <Clock size={11} />
                          {link.duration_minutes}m
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11.5,
                            color: 'var(--ink-muted)'
                          }}
                        >
                          <Video size={11} />
                          {provider}
                        </span>
                        {link.create_lead_and_followup !== false && (
                          <span
                            style={{
                              fontSize: 11,
                              color: 'var(--ink-muted)',
                              padding: '1px 6px',
                              borderRadius: 5,
                              border: '1px solid var(--border-subtle)'
                            }}
                          >
                            {(() => {
                              const targetPipe = link.pipeline_id
                                ? pipelines.find((p) => p.id === link.pipeline_id)
                                : null;
                              return targetPipe ? `Auto-Lead · ${targetPipe.name}` : 'Auto-Lead';
                            })()}
                          </span>
                        )}
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        /book/{savedProfile?.handle}/{link.slug}
                      </span>
                    </div>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      <SquareSwitch
                        checked={isActive}
                        onClick={() => handleToggleLinkActive(link)}
                        ariaLabel={`Toggle ${link.title}`}
                      />
                      {url && (
                        <>
                          <button
                            type="button"
                            className="booking-outline-btn"
                            onClick={() => handleCopy(url, link.id)}
                            title="Copy booking link"
                          >
                            {copiedId === link.id ? <Check size={13} /> : <Copy size={13} />}
                            <span>{copiedId === link.id ? 'Copied' : 'Copy'}</span>
                          </button>
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="booking-icon-btn"
                            title="Open link"
                          >
                            <ExternalLink size={13} />
                          </a>
                        </>
                      )}
                      <button
                        type="button"
                        className="booking-icon-btn"
                        onClick={() => openEditLink(link)}
                        title="Edit link"
                        aria-label={`Edit ${link.title}`}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="booking-icon-btn is-danger"
                        onClick={() => setDeleteTarget(link)}
                        title="Delete link"
                        aria-label={`Delete ${link.title}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Meeting Link Modal */}
      {isLinkModalOpen &&
        createPortal(
          <div className="meta-modal-backdrop" onClick={() => !savingLink && setIsLinkModalOpen(false)}>
            <div className="meta-modal" style={{ maxWidth: 440, width: '100%' }} onClick={(e) => e.stopPropagation()}>
              <div className="meta-modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 20px' }}>
                <h3 className="meta-modal-title" style={{ margin: 0, fontSize: 16 }}>
                  {editingLink ? 'Edit Meeting Link' : 'New Meeting Link'}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsLinkModalOpen(false)}
                  aria-label="Close modal"
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--ink-muted)', padding: 4 }}
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveLink} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '16px 20px 18px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 500, color: 'var(--ink-primary)' }}>
                  <span>Title</span>
                  <input
                    type="text"
                    required
                    className="booking-modal-input"
                    value={linkForm.title}
                    onChange={(e) => setLinkForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="e.g. 30 Min Product Demo"
                  />
                  <span style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--ink-muted)' }}>
                    /book/{savedProfile?.handle || 'your-handle'}/{slugifyLink(linkForm.title) || 'meeting'}
                  </span>
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 500, color: 'var(--ink-primary)' }}>
                  <span>Duration</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {BOOKING_DURATIONS.map((mins) => {
                      const active = Number(linkForm.duration_minutes) === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setLinkForm((prev) => ({ ...prev, duration_minutes: mins }))}
                          style={{
                            flex: 1,
                            height: 34,
                            borderRadius: 7,
                            border: active ? '1px solid var(--accent-solid)' : '1px solid var(--border-default)',
                            background: active ? 'var(--accent-solid)' : 'var(--surface-card)',
                            color: active ? 'var(--accent-on-solid)' : 'var(--ink-secondary)',
                            fontSize: 12.5,
                            fontWeight: 500,
                            cursor: 'pointer',
                            fontFamily: 'inherit'
                          }}
                        >
                          {mins}m
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 500, color: 'var(--ink-primary)' }}>
                  <span>Meeting URL</span>
                  <input
                    type="url"
                    className="booking-modal-input"
                    value={linkForm.meeting_url}
                    onChange={(e) => setLinkForm((prev) => ({ ...prev, meeting_url: e.target.value }))}
                    placeholder="https://meet.google.com/... or Zoom link"
                  />
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 500, color: 'var(--ink-primary)' }}>
                  <span>Note (optional)</span>
                  <input
                    type="text"
                    className="booking-modal-input"
                    value={linkForm.description}
                    onChange={(e) => setLinkForm((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="Short note shown to guests (optional)"
                  />
                </label>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    paddingTop: 4,
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <SquareSwitch
                      checked={linkForm.create_lead_and_followup}
                      onClick={() =>
                        setLinkForm((prev) => ({
                          ...prev,
                          create_lead_and_followup: !prev.create_lead_and_followup
                        }))
                      }
                      ariaLabel="Auto-create Lead"
                    />
                    <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--ink-primary)' }}>
                      Auto-create Lead
                    </span>
                  </div>

                  {linkForm.create_lead_and_followup && pipelines.length > 0 && (
                    <div className="booking-settings-select-wrap" style={{ maxWidth: 190, flex: '0 1 190px' }}>
                      <select
                        className="booking-settings-select"
                        value={linkForm.pipeline_id || ''}
                        onChange={(e) => setLinkForm((prev) => ({ ...prev, pipeline_id: e.target.value }))}
                        aria-label="Target Pipeline"
                        style={{ height: 32, width: '100%' }}
                      >
                        <option value="">Default Pipeline</option>
                        {pipelines.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}{p.is_default ? ' (Default)' : ''}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={13} className="booking-settings-select-chevron" />
                    </div>
                  )}
                </div>

                {linkError && (
                  <div style={{ fontSize: 12.5, color: 'var(--status-danger-text, #dc2626)' }}>
                    {linkError}
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    gap: 8,
                    marginTop: 4,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border-panel-soft)'
                  }}
                >
                  <button
                    type="button"
                    className="booking-outline-btn"
                    onClick={() => setIsLinkModalOpen(false)}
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
    </div>
  );
}
