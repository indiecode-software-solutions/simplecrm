import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Mail } from 'lucide-react';
import { requestPasswordResetCode, resetPasswordWithCode } from '../lib/auth';
import { canUserManageBilling } from '../lib/permissions';
import { supabase } from '../lib/supabase';
import '../styles/leads.css';

export default function SettingsSecurityView({ currentUser, company, isTourDemo = false }) {
  const email = (currentUser?.email || '').trim();
  const userHasBilling = canUserManageBilling(currentUser, company);
  const accessLabel = currentUser?.role === 'admin'
    ? (userHasBilling ? 'Admin + Billing' : 'Admin access')
    : (userHasBilling ? 'Custom access · Billing' : 'Custom access');

  const [otpSent, setOtpSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [lastSignIn, setLastSignIn] = useState(() => (isTourDemo ? 'Today, 09:30' : ''));

  useEffect(() => {
    if (isTourDemo) return undefined;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const ts = data?.session?.user?.last_sign_in_at;
      if (ts) {
        const d = new Date(ts);
        if (!isNaN(d.getTime())) {
          setLastSignIn(
            d.toLocaleString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            })
          );
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSendOtp = async () => {
    if (isTourDemo || sendingOtp || !email) return;
    setSendingOtp(true);
    setError('');
    setSaved(false);
    try {
      const res = await requestPasswordResetCode(email);
      if (!res?.success) {
        setError(res?.error || 'Failed to send verification code.');
        return;
      }
      setOtpSent(true);
    } catch (err) {
      setError(err?.message || 'Failed to send verification code.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isTourDemo || saving || !email) return;
    setError('');
    setSaved(false);

    if (otpCode.trim().replace(/\D/g, '').length !== 6) {
      setError('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const res = await resetPasswordWithCode(email, otpCode, newPassword);
      if (!res?.success) {
        setError(res?.error || 'Failed to update password.');
        return;
      }
      setOtpCode('');
      setNewPassword('');
      setConfirmPassword('');
      setOtpSent(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 3500);
    } catch (err) {
      setError(err?.message || 'Failed to update password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-view-container">
      <div className="admin-view-inner" style={{ maxWidth: 820 }}>
        {error && (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--status-danger-bg)', color: 'var(--status-danger-text-strong)', fontSize: 13 }}>
            {error}
          </div>
        )}

        {saved && (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--status-wa-bg)', color: 'var(--status-success-text-green)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Check size={15} />
            <span>Password updated successfully.</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="lead-admin-panel lead-admin-panel-overflow security-admin-panel" data-tour="settings-security-panel">
            <div
              className="lead-admin-list-head"
              style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) 1fr' }}
              aria-hidden="true"
            >
              <span className="lead-admin-list-head-cell">Password</span>
              <span className="lead-admin-list-head-cell" style={{ textAlign: 'right' }}>Verification</span>
            </div>

            {!otpSent ? (
              <div className="lead-admin-rows profile-table-rows">
                <div className="lead-admin-row">
                  <div className="lead-admin-field">Change Password</div>
                  <div className="lead-admin-val" style={{ justifyContent: 'flex-end', padding: '12px 22px' }}>
                    <button
                      type="button"
                      className="admin-add-user-btn"
                      disabled={sendingOtp || !email}
                      onClick={handleSendOtp}
                      style={{
                        flexShrink: 0,
                        cursor: sendingOtp || !email ? 'not-allowed' : 'pointer',
                        opacity: sendingOtp || !email ? 0.75 : 1
                      }}
                    >
                      <Mail size={14} />
                      <span>{sendingOtp ? 'Sending...' : 'Send OTP'}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="lead-admin-rows profile-table-rows">
                  <div className="lead-admin-row">
                    <div className="lead-admin-field">6-Digit OTP</div>
                    <div className="lead-admin-val" style={{ paddingRight: 0, justifyContent: 'space-between', gap: 12 }}>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        className="profile-inline-input"
                        value={otpCode}
                        onChange={(e) => {
                          setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                          if (error) setError('');
                        }}
                        placeholder={`Enter code sent to ${email}`}
                        required
                      />
                      <button
                        type="button"
                        className="profile-date-picker-btn"
                        disabled={sendingOtp}
                        onClick={handleSendOtp}
                        style={{ minWidth: 84, fontSize: 12, fontWeight: 500 }}
                      >
                        {sendingOtp ? 'Sending...' : 'Resend'}
                      </button>
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">New Password</div>
                    <div className="lead-admin-val" style={{ paddingRight: 0, justifyContent: 'space-between', gap: 12 }}>
                      <input
                        type={showNew ? 'text' : 'password'}
                        className="profile-inline-input"
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          if (error) setError('');
                        }}
                        placeholder="Enter new password"
                        autoComplete="new-password"
                        required
                      />
                      <button
                        type="button"
                        className="profile-date-picker-btn"
                        onClick={() => setShowNew((prev) => !prev)}
                        aria-label={showNew ? 'Hide password' : 'Show password'}
                      >
                        {showNew ? <EyeOff size={16} strokeWidth={1.85} /> : <Eye size={16} strokeWidth={1.85} />}
                      </button>
                    </div>
                  </div>

                  <div className="lead-admin-row">
                    <div className="lead-admin-field">Confirm Password</div>
                    <div className="lead-admin-val" style={{ paddingRight: 0, justifyContent: 'space-between', gap: 12 }}>
                      <input
                        type={showConfirm ? 'text' : 'password'}
                        className="profile-inline-input"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (error) setError('');
                        }}
                        placeholder="Re-enter new password"
                        autoComplete="new-password"
                        required
                      />
                      <button
                        type="button"
                        className="profile-date-picker-btn"
                        onClick={() => setShowConfirm((prev) => !prev)}
                        aria-label={showConfirm ? 'Hide password' : 'Show password'}
                      >
                        {showConfirm ? <EyeOff size={16} strokeWidth={1.85} /> : <Eye size={16} strokeWidth={1.85} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="profile-card-footer" style={{ borderBottomLeftRadius: 13, borderBottomRightRadius: 13, justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="profile-secondary-btn"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpCode('');
                      setNewPassword('');
                      setConfirmPassword('');
                      setError('');
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="admin-add-user-btn"
                    style={{
                      cursor: saving ? 'not-allowed' : 'pointer',
                      opacity: saving ? 0.75 : 1
                    }}
                  >
                    <span>{saving ? 'Verifying...' : 'Verify & update password'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </form>

        <div className="lead-admin-panel lead-admin-panel-overflow">
          <div
            className="lead-admin-list-head"
            style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) 1fr' }}
            aria-hidden="true"
          >
            <span className="lead-admin-list-head-cell">Session</span>
            <span className="lead-admin-list-head-cell">Details</span>
          </div>
          <div className="lead-admin-rows profile-table-rows">
            <div className="lead-admin-row">
              <div className="lead-admin-field">Account Email</div>
              <div className="lead-admin-val" style={{ color: 'var(--ink-muted)', padding: '16px 22px' }}>
                {email || '—'}
              </div>
            </div>
            <div className="lead-admin-row">
              <div className="lead-admin-field">Access Role</div>
              <div className="lead-admin-val" style={{ color: 'var(--ink-muted)', padding: '16px 22px' }}>
                {accessLabel}
              </div>
            </div>
            <div className="lead-admin-row">
              <div className="lead-admin-field">Last Sign-in</div>
              <div className="lead-admin-val" style={{ color: 'var(--ink-muted)', padding: '16px 22px' }}>
                {lastSignIn || 'Current session'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
