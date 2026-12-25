import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, Camera, Check, ChevronDown, RotateCw, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import Skeleton from './common/Skeleton';
import { fetchUserProfile, updateUserAvatar, updateUserProfile } from '../lib/userProfile';
import { registerBackHandler } from '../lib/backButton';
import '../styles/leads.css';

const TIMEZONE_OPTIONS = [
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST)' },
  { value: 'America/New_York', label: 'America/New_York (EST/EDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PST/PDT)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'Europe/Paris', label: 'Europe/Paris (CET/CEST)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (GST)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT)' },
  { value: 'UTC', label: 'UTC' }
];

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const formatDob = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const PREVIEW_SIZE = 240;
const EXPORT_SIZE = 256;

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImageMeta(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height });
    img.onerror = reject;
    img.src = src;
  });
}

export default function SettingsProfileView({ currentUser, companyName }) {
  const userId = currentUser?.id;
  const fileInputRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState(currentUser?.name || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [personalEmail, setPersonalEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [personalPhone, setPersonalPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [isTzOpen, setIsTzOpen] = useState(false);
  const [isBgOpen, setIsBgOpen] = useState(false);
  const [isFlipped, setIsFlipped] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const tzMenuRef = useRef(null);
  const bgMenuRef = useRef(null);
  const dobInputRef = useRef(null);

  const [cropSource, setCropSource] = useState(null);
  const [cropMeta, setCropMeta] = useState(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const [savingPhoto, setSavingPhoto] = useState(false);
  const dragStateRef = useRef(null);

  useEffect(() => {
    if (!cropSource || !cropMeta) return;
    return registerBackHandler(() => {
      setCropSource(null);
      setCropMeta(null);
      return true;
    });
  }, [cropSource, cropMeta]);

  useEffect(() => {
    if (!isTzOpen && !isBgOpen) return;
    const handleOutside = (e) => {
      if (isTzOpen && tzMenuRef.current && !tzMenuRef.current.contains(e.target)) {
        setIsTzOpen(false);
      }
      if (isBgOpen && bgMenuRef.current && !bgMenuRef.current.contains(e.target)) {
        setIsBgOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    const hasUnsavedChanges = Boolean(
      savedSnapshot && (
        name !== savedSnapshot.name ||
        personalEmail !== savedSnapshot.personalEmail ||
        phone !== savedSnapshot.phone ||
        personalPhone !== savedSnapshot.personalPhone ||
        jobTitle !== savedSnapshot.jobTitle ||
        timezone !== savedSnapshot.timezone ||
        dateOfBirth !== savedSnapshot.dateOfBirth ||
        bloodGroup !== savedSnapshot.bloodGroup ||
        city !== savedSnapshot.city ||
        stateName !== savedSnapshot.stateName ||
        pincode !== savedSnapshot.pincode ||
        bio !== savedSnapshot.bio
      )
    );

    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isTzOpen, isBgOpen]);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!userId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const profile = await fetchUserProfile(userId);
        if (!active || !profile) return;
        const snapshot = {
          name: profile.name || '',
          personalEmail: profile.personal_email || '',
          phone: profile.phone || '',
          personalPhone: profile.personal_phone || '',
          jobTitle: profile.job_title || '',
          timezone: profile.timezone || 'Asia/Kolkata',
          dateOfBirth: profile.date_of_birth || '',
          bloodGroup: profile.blood_group || '',
          city: profile.city || '',
          stateName: profile.state || '',
          pincode: profile.pincode || '',
          bio: profile.bio || ''
        };
        setName(snapshot.name);
        setEmail(profile.email || '');
        setPersonalEmail(snapshot.personalEmail);
        setPhone(snapshot.phone);
        setPersonalPhone(snapshot.personalPhone);
        setJobTitle(snapshot.jobTitle);
        setTimezone(snapshot.timezone);
        setDateOfBirth(snapshot.dateOfBirth);
        setBloodGroup(snapshot.bloodGroup);
        setCity(snapshot.city);
        setStateName(snapshot.stateName);
        setPincode(snapshot.pincode);
        setBio(snapshot.bio);
        setAvatarUrl(profile.avatar_url || '');
        setSavedSnapshot(snapshot);
      } catch (err) {
        if (active) setError(err?.message || 'Failed to load profile.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    const hasUnsavedChanges = Boolean(
      savedSnapshot && (
        name !== savedSnapshot.name ||
        personalEmail !== savedSnapshot.personalEmail ||
        phone !== savedSnapshot.phone ||
        personalPhone !== savedSnapshot.personalPhone ||
        jobTitle !== savedSnapshot.jobTitle ||
        timezone !== savedSnapshot.timezone ||
        dateOfBirth !== savedSnapshot.dateOfBirth ||
        bloodGroup !== savedSnapshot.bloodGroup ||
        city !== savedSnapshot.city ||
        stateName !== savedSnapshot.stateName ||
        pincode !== savedSnapshot.pincode ||
        bio !== savedSnapshot.bio
      )
    );

    return () => {
      active = false;
    };
  }, [userId]);

  const clampOffset = (nextX, nextY, zoomVal, meta = cropMeta) => {
    if (!meta) return { x: 0, y: 0 };
    const baseScale = PREVIEW_SIZE / Math.min(meta.width, meta.height);
    const dispW = meta.width * baseScale * zoomVal;
    const dispH = meta.height * baseScale * zoomVal;
    const maxX = Math.max(0, (dispW - PREVIEW_SIZE) / 2);
    const maxY = Math.max(0, (dispH - PREVIEW_SIZE) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, nextX)),
      y: Math.min(maxY, Math.max(-maxY, nextY))
    };
  };

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawUrl = await readFileAsDataUrl(file);
      const meta = await loadImageMeta(rawUrl);
      setCropSource(rawUrl);
      setCropMeta(meta);
      setCropZoom(1);
      setCropOffset({ x: 0, y: 0 });
    } catch {
      setError('Could not process selected image.');
    }
    e.target.value = '';
  };

  const handleCropPointerDown = (e) => {
    e.preventDefault();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    dragStateRef.current = {
      startX: clientX,
      startY: clientY,
      originX: cropOffset.x,
      originY: cropOffset.y
    };
  };

  useEffect(() => {
    if (!cropSource) return;
    const handleMove = (e) => {
      if (!dragStateRef.current) return;
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      const dx = clientX - dragStateRef.current.startX;
      const dy = clientY - dragStateRef.current.startY;
      setCropOffset(clampOffset(dragStateRef.current.originX + dx, dragStateRef.current.originY + dy, cropZoom));
    };
    const handleUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('touchmove', handleMove, { passive: false });
    window.addEventListener('touchend', handleUp);
    const hasUnsavedChanges = Boolean(
      savedSnapshot && (
        name !== savedSnapshot.name ||
        personalEmail !== savedSnapshot.personalEmail ||
        phone !== savedSnapshot.phone ||
        personalPhone !== savedSnapshot.personalPhone ||
        jobTitle !== savedSnapshot.jobTitle ||
        timezone !== savedSnapshot.timezone ||
        dateOfBirth !== savedSnapshot.dateOfBirth ||
        bloodGroup !== savedSnapshot.bloodGroup ||
        city !== savedSnapshot.city ||
        stateName !== savedSnapshot.stateName ||
        pincode !== savedSnapshot.pincode ||
        bio !== savedSnapshot.bio
      )
    );

    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleUp);
    };
  }, [cropSource, cropZoom, cropMeta]);

  const handleZoomChange = (nextZoom) => {
    const clampedZoom = Math.min(3, Math.max(1, Number(nextZoom) || 1));
    setCropZoom(clampedZoom);
    setCropOffset((prev) => clampOffset(prev.x, prev.y, clampedZoom));
  };

  const handleApplyCrop = async () => {
    if (!cropMeta || savingPhoto) return;
    const canvas = document.createElement('canvas');
    canvas.width = EXPORT_SIZE;
    canvas.height = EXPORT_SIZE;
    const ctx = canvas.getContext('2d');
    const baseScale = PREVIEW_SIZE / Math.min(cropMeta.width, cropMeta.height);
    const dispW = cropMeta.width * baseScale * cropZoom;
    const dispH = cropMeta.height * baseScale * cropZoom;
    const drawX = (PREVIEW_SIZE - dispW) / 2 + cropOffset.x;
    const drawY = (PREVIEW_SIZE - dispH) / 2 + cropOffset.y;
    const ratio = EXPORT_SIZE / PREVIEW_SIZE;
    ctx.drawImage(cropMeta.img, drawX * ratio, drawY * ratio, dispW * ratio, dispH * ratio);
    const croppedDataUrl = canvas.toDataURL('image/jpeg', 0.88);

    setSavingPhoto(true);
    setError('');
    try {
      await updateUserAvatar(userId, croppedDataUrl);
      setAvatarUrl(croppedDataUrl);
      setCropSource(null);
      setCropMeta(null);
    } catch (err) {
      setError(err?.message || 'Failed to save profile photo.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (savingPhoto) return;
    setSavingPhoto(true);
    setError('');
    try {
      await updateUserAvatar(userId, null);
      setAvatarUrl('');
    } catch (err) {
      setError(err?.message || 'Failed to remove profile photo.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await updateUserProfile(userId, {
        name,
        phone,
        personal_phone: personalPhone,
        personal_email: personalEmail,
        job_title: jobTitle,
        timezone,
        date_of_birth: dateOfBirth,
        blood_group: bloodGroup,
        city,
        state: stateName,
        pincode,
        bio,
        avatar_url: avatarUrl
      });
      setSavedSnapshot({
        name,
        personalEmail,
        phone,
        personalPhone,
        jobTitle,
        timezone,
        dateOfBirth,
        bloodGroup,
        city,
        stateName,
        pincode,
        bio
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err?.message || 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const initials = (name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'U';

  const companyLabel = companyName || currentUser?.company_name || currentUser?.companyName || '—';

  const hasUnsavedChanges = Boolean(
    savedSnapshot && (
      name !== savedSnapshot.name ||
      personalEmail !== savedSnapshot.personalEmail ||
      phone !== savedSnapshot.phone ||
      personalPhone !== savedSnapshot.personalPhone ||
      jobTitle !== savedSnapshot.jobTitle ||
      timezone !== savedSnapshot.timezone ||
      dateOfBirth !== savedSnapshot.dateOfBirth ||
      bloodGroup !== savedSnapshot.bloodGroup ||
      city !== savedSnapshot.city ||
      stateName !== savedSnapshot.stateName ||
      pincode !== savedSnapshot.pincode ||
      bio !== savedSnapshot.bio
    )
  );

  return (
    <div className="admin-view-container">
      <div className="admin-view-inner" style={{ maxWidth: 1100 }}>
        {error && (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--status-danger-bg)', color: 'var(--status-danger-text-strong)', fontSize: 13 }}>
            {error}
          </div>
        )}

        {loading ? (
          <div className="profile-split-layout" style={{ pointerEvents: 'none' }}>
            <div className="lead-admin-panel lead-admin-panel-overflow">
              <div
                className="lead-admin-list-head"
                style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) 1fr' }}
                aria-hidden="true"
              >
                <span className="lead-admin-list-head-cell">Field</span>
                <span className="lead-admin-list-head-cell">Value</span>
              </div>
              <div className="lead-admin-rows profile-table-rows">
                {[
                  { label: 'Full Name', width: '150px' },
                  { label: 'Official Email Address', width: '210px' },
                  { label: 'Personal Email Address', width: '195px' },
                  { label: 'Official Phone Number', width: '145px' },
                  { label: 'Personal Phone Number', width: '145px' },
                  { label: 'Job Title', width: '165px' },
                  { label: 'Timezone', width: '175px' },
                  { label: 'Date of Birth', width: '125px', hasPicker: true },
                  { label: 'Blood Group', width: '75px' },
                  { label: 'City', width: '115px' },
                  { label: 'State', width: '125px' },
                  { label: 'Pin Code', width: '95px' }
                ].map((row) => (
                  <div key={row.label} className="lead-admin-row">
                    <div className="lead-admin-field">{row.label}</div>
                    <div
                      className="lead-admin-val"
                      style={
                        row.hasPicker
                          ? { paddingRight: 0, justifyContent: 'space-between', gap: 12, minHeight: 54 }
                          : { padding: '0 22px', minHeight: 54 }
                      }
                    >
                      <Skeleton width={row.width} height="14px" borderRadius="4px" />
                      {row.hasPicker && <Skeleton width="56px" height="54px" borderRadius="0px" />}
                    </div>
                  </div>
                ))}
                <div className="lead-admin-row">
                  <div className="lead-admin-field is-top">Additional Info</div>
                  <div
                    className="lead-admin-val"
                    style={{ flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', gap: 8, padding: '16px 22px', minHeight: 138, boxSizing: 'border-box' }}
                  >
                    <Skeleton width="92%" height="14px" borderRadius="4px" />
                    <Skeleton width="78%" height="14px" borderRadius="4px" />
                    <Skeleton width="45%" height="14px" borderRadius="4px" />
                  </div>
                </div>
              </div>
            </div>

            <div className="profile-id-wrapper">
              <div className="profile-id-scene">
                <div className="profile-id-card-3d">
                  <div className="profile-id-lanyard-rig" aria-hidden="true">
                    <div className="profile-id-strap" />
                    <div className="profile-id-clip" />
                  </div>
                  <div className="profile-id-face">
                    <div className="profile-id-slot" />
                    <div className="profile-id-inner">
                      <div className="profile-id-top-ribbon">
                        <div className="profile-id-avatar-ring" style={{ cursor: 'default' }}>
                          <Skeleton width="84px" height="84px" borderRadius="50%" />
                        </div>
                      </div>
                      <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: '100%' }}>
                        <Skeleton width="150px" height="17px" borderRadius="4px" />
                        <Skeleton width="96px" height="12px" borderRadius="4px" />
                      </div>
                      <div className="profile-id-meta-grid">
                        {['Org', 'Email', 'Phone', 'Zone', 'City'].map((k) => (
                          <React.Fragment key={k}>
                            <span className="profile-id-meta-key">{k}</span>
                            <span className="profile-id-meta-sep">:</span>
                            <Skeleton width={k === 'Email' ? '155px' : k === 'City' ? '125px' : '105px'} height="13px" borderRadius="4px" />
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="profile-id-actions-row">
                <Skeleton width="96px" height="34px" borderRadius="8px" />
                <Skeleton width="118px" height="34px" borderRadius="8px" />
              </div>
            </div>
          </div>
        ) : (
          <div className="profile-split-layout">
            {/* Left Side: Profile Details Table */}
            <form onSubmit={handleSave}>
              <div className="lead-admin-panel lead-admin-panel-overflow">
                <div
                  className="lead-admin-list-head"
                  style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) 1fr' }}
                  aria-hidden="true"
                >
                  <span className="lead-admin-list-head-cell">Field</span>
                  <span className="lead-admin-list-head-cell">Value</span>
                </div>
                <div className="lead-admin-rows profile-table-rows">
                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Full Name</div>
                    <div className="lead-admin-val">
                      <input
                        type="text"
                        className="profile-inline-input"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your full name"
                        required
                      />
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Official Email Address</div>
                    <div className="lead-admin-val" style={{ color: 'var(--ink-muted)', padding: '16px 22px' }}>
                      {email || '—'}
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Personal Email Address</div>
                    <div className="lead-admin-val">
                      <input
                        type="email"
                        className="profile-inline-input"
                        value={personalEmail}
                        onChange={(e) => setPersonalEmail(e.target.value)}
                        placeholder="e.g. name@gmail.com"
                      />
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Official Phone Number</div>
                    <div className="lead-admin-val">
                      <input
                        type="tel"
                        className="profile-inline-input"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="e.g. +91 98201 44582"
                      />
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Personal Phone Number</div>
                    <div className="lead-admin-val">
                      <input
                        type="tel"
                        className="profile-inline-input"
                        value={personalPhone}
                        onChange={(e) => setPersonalPhone(e.target.value)}
                        placeholder="e.g. +91 98201 44582"
                      />
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Job Title</div>
                    <div className="lead-admin-val">
                      <input
                        type="text"
                        className="profile-inline-input"
                        value={jobTitle}
                        onChange={(e) => setJobTitle(e.target.value)}
                        placeholder="e.g. Senior Sales Executive"
                      />
                    </div>
                  </div>

                  <div className="lead-admin-row" style={{ zIndex: isTzOpen ? 40 : undefined }}>
                    <div className="lead-admin-field">Timezone</div>
                    <div className="lead-admin-val">
                      <div ref={tzMenuRef} style={{ position: 'relative', width: '100%' }}>
                        <button
                          type="button"
                          className="profile-inline-input"
                          onClick={() => setIsTzOpen((prev) => !prev)}
                          aria-expanded={isTzOpen}
                          aria-haspopup="listbox"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            cursor: 'pointer',
                            textAlign: 'left'
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {TIMEZONE_OPTIONS.find((opt) => opt.value === timezone)?.label || timezone}
                          </span>
                          <ChevronDown
                            size={14}
                            style={{
                              flexShrink: 0,
                              color: 'var(--ink-muted)',
                              transform: isTzOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                              transition: 'transform 0.15s ease'
                            }}
                          />
                        </button>

                        {isTzOpen && (
                          <div
                            role="listbox"
                            style={{
                              position: 'absolute',
                              top: 'calc(100% + 10px)',
                              left: -8,
                              width: '100%',
                              maxWidth: 320,
                              maxHeight: 240,
                              overflowY: 'auto',
                              background: 'var(--surface-card)',
                              border: '1px solid var(--border-default)',
                              borderRadius: 10,
                              boxShadow: 'var(--shadow-popover-menu)',
                              padding: 4,
                              zIndex: 50,
                              boxSizing: 'border-box'
                            }}
                          >
                            {TIMEZONE_OPTIONS.map((opt) => {
                              const isSelected = opt.value === timezone;
                              const hasUnsavedChanges = Boolean(
                                savedSnapshot && (
                                  name !== savedSnapshot.name ||
                                  personalEmail !== savedSnapshot.personalEmail ||
                                  phone !== savedSnapshot.phone ||
                                  personalPhone !== savedSnapshot.personalPhone ||
                                  jobTitle !== savedSnapshot.jobTitle ||
                                  timezone !== savedSnapshot.timezone ||
                                  dateOfBirth !== savedSnapshot.dateOfBirth ||
                                  bloodGroup !== savedSnapshot.bloodGroup ||
                                  city !== savedSnapshot.city ||
                                  stateName !== savedSnapshot.stateName ||
                                  pincode !== savedSnapshot.pincode ||
                                  bio !== savedSnapshot.bio
                                )
                              );

                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  className="template-dropdown-item"
                                  onClick={() => {
                                    setTimezone(opt.value);
                                    setIsTzOpen(false);
                                  }}
                                  style={{
                                    width: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    padding: '8px 10px',
                                    borderRadius: 7,
                                    border: 'none',
                                    background: isSelected ? 'var(--surface-subtle)' : 'transparent',
                                    color: 'var(--ink-primary)',
                                    fontSize: 13,
                                    fontWeight: isSelected ? 500 : 400,
                                    fontFamily: 'inherit',
                                    cursor: 'pointer',
                                    textAlign: 'left'
                                  }}
                                >
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {opt.label}
                                  </span>
                                  {isSelected && <Check size={14} style={{ flexShrink: 0, color: 'var(--ink-primary)' }} />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Date of Birth</div>
                    <div className="lead-admin-val" style={{ paddingRight: 0, justifyContent: 'space-between', gap: 12 }}>
                      <input
                        ref={dobInputRef}
                        type="date"
                        className="profile-inline-input profile-date-input"
                        value={dateOfBirth}
                        onChange={(e) => setDateOfBirth(e.target.value)}
                      />
                      <button
                        type="button"
                        className="profile-date-picker-btn"
                        aria-label="Open date picker"
                        onClick={() => {
                          if (dobInputRef.current?.showPicker) {
                            dobInputRef.current.showPicker();
                          } else {
                            dobInputRef.current?.focus();
                          }
                        }}
                      >
                        <Calendar size={17} strokeWidth={1.85} />
                      </button>
                    </div>
                  </div>

                  <div className="lead-admin-row" style={{ zIndex: isBgOpen ? 40 : undefined }}>
                    <div className="lead-admin-field">Blood Group</div>
                    <div className="lead-admin-val">
                      <div ref={bgMenuRef} style={{ position: 'relative', width: '100%' }}>
                        <button
                          type="button"
                          className="profile-inline-input"
                          onClick={() => setIsBgOpen((prev) => !prev)}
                          aria-expanded={isBgOpen}
                          aria-haspopup="listbox"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            cursor: 'pointer',
                            textAlign: 'left',
                            color: bloodGroup ? 'var(--ink-heading)' : 'var(--ink-placeholder-gray)'
                          }}
                        >
                          <span>{bloodGroup || 'Select blood group'}</span>
                          <ChevronDown
                            size={14}
                            style={{
                              flexShrink: 0,
                              color: 'var(--ink-muted)',
                              transform: isBgOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                              transition: 'transform 0.15s ease'
                            }}
                          />
                        </button>

                        {isBgOpen && (
                          <div
                            role="listbox"
                            style={{
                              position: 'absolute',
                              top: 'calc(100% + 10px)',
                              left: -8,
                              width: 180,
                              background: 'var(--surface-card)',
                              border: '1px solid var(--border-default)',
                              borderRadius: 10,
                              boxShadow: 'var(--shadow-popover-menu)',
                              padding: 4,
                              zIndex: 50,
                              boxSizing: 'border-box'
                            }}
                          >
                            {BLOOD_GROUPS.map((bg) => {
                              const isSelected = bg === bloodGroup;
                              const hasUnsavedChanges = Boolean(
                                savedSnapshot && (
                                  name !== savedSnapshot.name ||
                                  personalEmail !== savedSnapshot.personalEmail ||
                                  phone !== savedSnapshot.phone ||
                                  personalPhone !== savedSnapshot.personalPhone ||
                                  jobTitle !== savedSnapshot.jobTitle ||
                                  timezone !== savedSnapshot.timezone ||
                                  dateOfBirth !== savedSnapshot.dateOfBirth ||
                                  bloodGroup !== savedSnapshot.bloodGroup ||
                                  city !== savedSnapshot.city ||
                                  stateName !== savedSnapshot.stateName ||
                                  pincode !== savedSnapshot.pincode ||
                                  bio !== savedSnapshot.bio
                                )
                              );

                              return (
                                <button
                                  key={bg}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  className="template-dropdown-item"
                                  onClick={() => {
                                    setBloodGroup(bg);
                                    setIsBgOpen(false);
                                  }}
                                  style={{
                                    width: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    padding: '8px 10px',
                                    borderRadius: 7,
                                    border: 'none',
                                    background: isSelected ? 'var(--surface-subtle)' : 'transparent',
                                    color: 'var(--ink-primary)',
                                    fontSize: 13,
                                    fontWeight: isSelected ? 500 : 400,
                                    fontFamily: 'inherit',
                                    cursor: 'pointer',
                                    textAlign: 'left'
                                  }}
                                >
                                  <span>{bg}</span>
                                  {isSelected && <Check size={14} style={{ flexShrink: 0, color: 'var(--ink-primary)' }} />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">City</div>
                    <div className="lead-admin-val">
                      <input
                        type="text"
                        className="profile-inline-input"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="e.g. Bengaluru"
                      />
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">State</div>
                    <div className="lead-admin-val">
                      <input
                        type="text"
                        className="profile-inline-input"
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        placeholder="e.g. Karnataka"
                      />
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Pin Code</div>
                    <div className="lead-admin-val">
                      <input
                        type="text"
                        inputMode="numeric"
                        className="profile-inline-input"
                        value={pincode}
                        onChange={(e) => setPincode(e.target.value)}
                        placeholder="e.g. 560001"
                      />
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field is-top">Additional Info</div>
                    <div className="lead-admin-val" style={{ flexDirection: 'column', alignItems: 'stretch', paddingTop: 14, paddingBottom: 12 }}>
                      <textarea
                        className="profile-inline-textarea"
                        style={{ padding: 0 }}
                        value={bio}
                        onChange={(e) => setBio(e.target.value.slice(0, 200))}
                        maxLength={200}
                        placeholder="Share a short bio, working hours, or role notes..."
                        rows={5}
                      />
                      <span style={{ fontSize: 11, color: 'var(--ink-subtle)', textAlign: 'right', marginTop: 6 }}>
                        {bio.length}/200
                      </span>
                    </div>
                  </div>
                </div>

                {(hasUnsavedChanges || saved) && (
                  <div className="profile-card-footer" style={{ borderBottomLeftRadius: 13, borderBottomRightRadius: 13, justifyContent: 'flex-end' }}>
                    <button
                      type="submit"
                      disabled={saving}
                      className="admin-add-user-btn"
                      style={{
                        cursor: saving ? 'not-allowed' : 'pointer',
                        opacity: saving ? 0.75 : 1
                      }}
                    >
                      {saved ? (
                        <>
                          <Check size={15} />
                          <span>Saved</span>
                        </>
                      ) : (
                        <span>{saving ? 'Saving...' : 'Save changes'}</span>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </form>

            {/* Right Side: 3D Flippable ID Card */}
            <div className="profile-id-wrapper">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                style={{ display: 'none' }}
              />

              <div
                className="profile-id-scene"
                onClick={() => setIsFlipped((prev) => !prev)}
                role="button"
                tabIndex={0}
                aria-label="Flip ID card"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setIsFlipped((prev) => !prev);
                  }
                }}
              >
                <div className={`profile-id-card-3d ${isFlipped ? 'is-flipped' : ''}`}>
                  <div className="profile-id-lanyard-rig" aria-hidden="true">
                    <div className="profile-id-strap" />
                    <div className="profile-id-clip" />
                  </div>

                  {/* Front Face */}
                  <div className="profile-id-face">
                    <div className="profile-id-slot" />
                    <div className="profile-id-inner">
                      <div className="profile-id-top-ribbon">
                        <button
                          type="button"
                          className="profile-id-avatar-ring"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                          aria-label="Upload profile photo"
                        >
                          {avatarUrl ? (
                            <img src={avatarUrl} alt={name || 'Profile'} />
                          ) : (
                            initials
                          )}
                          <span className="profile-id-avatar-overlay">
                            <Camera size={18} strokeWidth={1.85} />
                          </span>
                        </button>
                      </div>

                      <div className="profile-id-name">{name.trim() || 'Your Name'}</div>
                      <div className="profile-id-role">
                        {jobTitle.trim() || 'Job Title'}
                      </div>

                      <div className="profile-id-meta-grid">
                        <span className="profile-id-meta-key">Org</span>
                        <span className="profile-id-meta-sep">:</span>
                        <span className="profile-id-meta-val">{companyLabel}</span>

                        <span className="profile-id-meta-key">Email</span>
                        <span className="profile-id-meta-sep">:</span>
                        <span className="profile-id-meta-val">{email || '—'}</span>

                        <span className="profile-id-meta-key">Phone</span>
                        <span className="profile-id-meta-sep">:</span>
                        <span className="profile-id-meta-val">{phone.trim() || '—'}</span>

                        <span className="profile-id-meta-key">Zone</span>
                        <span className="profile-id-meta-sep">:</span>
                        <span className="profile-id-meta-val">{timezone}</span>

                        <span className="profile-id-meta-key">City</span>
                        <span className="profile-id-meta-sep">:</span>
                        <span className="profile-id-meta-val">{[city.trim(), stateName.trim()].filter(Boolean).join(', ') || '—'}</span>
                      </div>

                      <div className="profile-id-waves" aria-hidden="true">
                        <svg viewBox="0 24 150 28" preserveAspectRatio="none">
                          <defs>
                            <path
                              id="profile-id-gentle-wave"
                              d="M-160 44c30 0 58-18 88-18s 58 18 88 18 58-18 88-18 58 18 88 18 v44h-352z"
                            />
                          </defs>
                          <g className="profile-id-wave-parallax">
                            <use href="#profile-id-gentle-wave" x="0" y="0" fill="var(--profile-wave-1)" />
                            <use href="#profile-id-gentle-wave" x="42" y="3" fill="var(--profile-wave-2)" />
                            <use href="#profile-id-gentle-wave" x="86" y="5" fill="var(--profile-wave-3)" />
                            <use href="#profile-id-gentle-wave" x="24" y="7" fill="var(--profile-wave-4)" />
                          </g>
                        </svg>
                      </div>
                    </div>
                  </div>

                  {/* Back Face */}
                  <div className="profile-id-face profile-id-face-back">
                    <div className="profile-id-slot" />
                    <div className="profile-id-inner profile-id-back-body">
                      <div style={{ width: '100%', paddingBottom: 24 }}>
                        <p
                          style={{
                            margin: 0,
                            fontSize: 12.5,
                            lineHeight: 1.5,
                            color: 'var(--ink-secondary)',
                            textAlign: bio.trim() ? 'left' : 'center',
                            overflowWrap: 'break-word'
                          }}
                        >
                          {bio.trim() || 'Add additional info on the left to display it here.'}
                        </p>

                        <div
                          style={{
                            marginTop: 14,
                            paddingTop: 12,
                            borderTop: '1px solid var(--border-faint)',
                            fontSize: 13,
                            color: 'var(--ink-secondary)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                            textAlign: 'left'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13 }}>
                            <span style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>Date of Birth</span>
                            <span style={{ color: 'var(--ink-subtle)' }}>:</span>
                            <span style={{ color: 'var(--ink-muted)' }}>{formatDob(dateOfBirth)}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13 }}>
                            <span style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>Blood Group</span>
                            <span style={{ color: 'var(--ink-subtle)' }}>:</span>
                            <span style={{ color: 'var(--ink-muted)' }}>{bloodGroup || '—'}</span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <span style={{ fontWeight: 500, color: 'var(--ink-primary)', fontSize: 12.5 }}>Personal Email</span>
                            <span style={{ color: 'var(--ink-muted)', wordBreak: 'break-word' }}>
                              {personalEmail.trim() || '—'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <span style={{ fontWeight: 500, color: 'var(--ink-primary)', fontSize: 12.5 }}>Personal Phone</span>
                            <span style={{ color: 'var(--ink-muted)', wordBreak: 'break-word' }}>
                              {personalPhone.trim() || '—'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <span style={{ fontWeight: 500, color: 'var(--ink-primary)', fontSize: 12.5 }}>Address</span>
                            <span style={{ color: 'var(--ink-muted)', wordBreak: 'break-word' }}>
                              {(() => {
                                const loc = [city.trim(), stateName.trim()].filter(Boolean).join(', ');
                                if (loc && pincode.trim()) return `${loc} - ${pincode.trim()}`;
                                return loc || pincode.trim() || '—';
                              })()}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="profile-id-actions-row">
                <button
                  type="button"
                  className="profile-secondary-btn"
                  onClick={() => setIsFlipped((prev) => !prev)}
                >
                  <RotateCw size={13} strokeWidth={1.85} />
                  <span>Flip card</span>
                </button>
                <button
                  type="button"
                  className="profile-secondary-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={13} strokeWidth={1.85} />
                  <span>{avatarUrl ? 'Change photo' : 'Upload photo'}</span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    className="profile-remove-photo-btn"
                    disabled={savingPhoto}
                    onClick={handleRemovePhoto}
                    aria-label="Remove photo"
                  >
                    <Trash2 size={14} strokeWidth={1.85} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {cropSource && cropMeta && createPortal(
          <div
            className="admin-modal-backdrop"
            onClick={() => {
              setCropSource(null);
              setCropMeta(null);
            }}
          >
            <div
              className="admin-modal-card"
              style={{ maxWidth: 420, width: '100%', borderRadius: 14, overflow: 'hidden' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="admin-modal-header">
                <h3 className="admin-modal-title">Adjust Profile Photo</h3>
                <button
                  type="button"
                  className="admin-modal-close-btn"
                  onClick={() => {
                    setCropSource(null);
                    setCropMeta(null);
                  }}
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '24px 24px 18px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
                <div
                  onMouseDown={handleCropPointerDown}
                  onTouchStart={handleCropPointerDown}
                  onWheel={(e) => {
                    e.preventDefault();
                    handleZoomChange(cropZoom + (e.deltaY < 0 ? 0.12 : -0.12));
                  }}
                  style={{
                    position: 'relative',
                    width: PREVIEW_SIZE,
                    height: PREVIEW_SIZE,
                    borderRadius: 14,
                    overflow: 'hidden',
                    background: 'var(--accent-solid)',
                    cursor: 'grab',
                    userSelect: 'none',
                    touchAction: 'none'
                  }}
                >
                  {(() => {
                    const baseScale = PREVIEW_SIZE / Math.min(cropMeta.width, cropMeta.height);
                    const dispW = cropMeta.width * baseScale * cropZoom;
                    const dispH = cropMeta.height * baseScale * cropZoom;
                    const left = (PREVIEW_SIZE - dispW) / 2 + cropOffset.x;
                    const top = (PREVIEW_SIZE - dispH) / 2 + cropOffset.y;
                    const hasUnsavedChanges = Boolean(
                      savedSnapshot && (
                        name !== savedSnapshot.name ||
                        personalEmail !== savedSnapshot.personalEmail ||
                        phone !== savedSnapshot.phone ||
                        personalPhone !== savedSnapshot.personalPhone ||
                        jobTitle !== savedSnapshot.jobTitle ||
                        timezone !== savedSnapshot.timezone ||
                        dateOfBirth !== savedSnapshot.dateOfBirth ||
                        bloodGroup !== savedSnapshot.bloodGroup ||
                        city !== savedSnapshot.city ||
                        stateName !== savedSnapshot.stateName ||
                        pincode !== savedSnapshot.pincode ||
                        bio !== savedSnapshot.bio
                      )
                    );

                    return (
                      <img
                        src={cropSource}
                        alt="Crop preview"
                        draggable={false}
                        style={{
                          position: 'absolute',
                          left,
                          top,
                          width: dispW,
                          height: dispH,
                          maxWidth: 'none',
                          pointerEvents: 'none'
                        }}
                      />
                    );
                  })()}
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: '50%',
                      boxShadow: 'var(--crop-mask-shadow)',
                      border: '2px solid var(--crop-mask-border)',
                      pointerEvents: 'none'
                    }}
                  />
                </div>

                <div style={{ width: '100%', maxWidth: 280, display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => handleZoomChange(cropZoom - 0.15)}
                    aria-label="Zoom out"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 6,
                      border: '1px solid var(--border-default)',
                      background: 'var(--surface-card)',
                      color: 'var(--ink-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer'
                    }}
                  >
                    <ZoomOut size={14} />
                  </button>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.02}
                    value={cropZoom}
                    onChange={(e) => handleZoomChange(e.target.value)}
                    aria-label="Zoom level"
                    style={{ flex: 1, accentColor: 'var(--accent-solid)', cursor: 'pointer' }}
                  />
                  <button
                    type="button"
                    onClick={() => handleZoomChange(cropZoom + 0.15)}
                    aria-label="Zoom in"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 6,
                      border: '1px solid var(--border-default)',
                      background: 'var(--surface-card)',
                      color: 'var(--ink-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer'
                    }}
                  >
                    <ZoomIn size={14} />
                  </button>
                </div>
                <span style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: -8 }}>
                  Drag to reposition · Scroll or slide to zoom
                </span>
              </div>

              <div
                style={{
                  padding: '14px 24px',
                  borderTop: '1px solid var(--border-default)',
                  background: 'var(--surface-subtle)',
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 8
                }}
              >
                <button
                  type="button"
                  className="profile-secondary-btn"
                  onClick={() => {
                    setCropSource(null);
                    setCropMeta(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="admin-add-user-btn"
                  disabled={savingPhoto}
                  onClick={handleApplyCrop}
                  style={{ cursor: savingPhoto ? 'not-allowed' : 'pointer', opacity: savingPhoto ? 0.75 : 1 }}
                >
                  {savingPhoto ? 'Saving...' : 'Apply photo'}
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
