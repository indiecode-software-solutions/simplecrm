import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { requestPasswordResetCode, resetPasswordWithCode, validatePasswordStrength } from '../../lib/auth.js';
import '../../styles/securityModal.css';

export default function ForgotPasswordModal({ isOpen, initialEmail = '', onClose, onSuccess }) {
  const [step, setStep] = useState(1); // 1 = enter email, 2 = enter OTP + new password, 3 = success
  const [email, setEmail] = useState(initialEmail || '');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [adminContact, setAdminContact] = useState(null);

  if (!isOpen) return null;

  // Step 1: Request 6-digit OTP code
  const handleRequestCode = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setAdminContact(null);

    const trimmed = (email || '').trim().toLowerCase();
    if (!trimmed) {
      setErrorMessage('Please enter your work account email.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await requestPasswordResetCode(trimmed);

      if (!res.success) {
        setIsLoading(false);
        if (res.error === 'EMAIL_SERVICE_NOT_CONNECTED') {
          setAdminContact(res.adminContact || { name: 'CRM Administrator' });
        } else {
          setErrorMessage(res.error || 'Failed to request reset code. Please try again.');
        }
        return;
      }

      setIsLoading(false);
      setStep(2);
    } catch (err) {
      console.error('Error requesting reset code:', err);
      setIsLoading(false);
      setErrorMessage('An unexpected error occurred. Please try again.');
    }
  };

  // Step 2: Validate OTP and update password
  const handleResetPassword = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    const trimmedCode = (code || '').trim().replace(/\D/g, '');
    if (trimmedCode.length !== 6) {
      setErrorMessage('Please enter the full 6-digit verification code.');
      return;
    }

    const val = validatePasswordStrength(newPassword);
    if (!val.isValid) {
      setErrorMessage(val.message);
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please verify and re-enter.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await resetPasswordWithCode(email, trimmedCode, newPassword);

      if (!res.success) {
        setIsLoading(false);
        setErrorMessage(res.error || 'Failed to reset password. Please check your code.');
        return;
      }

      setIsLoading(false);
      setStep(3);

      setTimeout(() => {
        if (onSuccess) onSuccess();
        if (onClose) onClose();
      }, 1500);
    } catch (err) {
      console.error('Error resetting password:', err);
      setIsLoading(false);
      setErrorMessage('Failed to reset password. Please try again.');
    }
  };

  const handleClose = () => {
    if (isLoading) return;
    setStep(1);
    setErrorMessage('');
    setCode('');
    setNewPassword('');
    setConfirmPassword('');
    setAdminContact(null);
    if (onClose) onClose();
  };

  return createPortal(
    <div className="forgot-password-backdrop" onClick={handleClose}>
      <div
        className="forgot-password-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="forgot-password-title"
      >
        <div className="forgot-password-header">
          <div className="forgot-password-heading">
            <h2 id="forgot-password-title" className="forgot-password-title">
              {step === 3 ? 'Password reset' : 'Reset your password'}
            </h2>
            {step !== 3 && (
              <p className="forgot-password-subtitle">
                {step === 1 && "We'll email you a 6-digit code."}
                {step === 2 && `Code sent to ${email}`}
              </p>
            )}
          </div>
          <button
            type="button"
            className="forgot-password-close-btn"
            onClick={handleClose}
            aria-label="Close"
          >
            <X size={18} strokeWidth={1.8} />
          </button>
        </div>

        {step === 3 ? (
          <div className="forgot-success">
            <CheckCircle2 size={38} strokeWidth={1.6} className="forgot-success-icon" />
            <h3>Password reset</h3>
            <p>Returning to sign in...</p>
          </div>
        ) : step === 1 ? (
          <form onSubmit={handleRequestCode} className="forgot-password-form">
            <div className="forgot-password-body">
              {errorMessage && (
                <div className="forgot-error-banner" role="alert">
                  {errorMessage}
                </div>
              )}

              {adminContact && (
                <div className="forgot-admin-notice">
                  <div className="forgot-admin-notice-title">Contact your administrator</div>
                  <p className="forgot-admin-notice-text">
                    Automated email delivery is currently not connected. Please contact your CRM administrator to reset your password directly from the Admin panel:
                  </p>
                  <div className="forgot-admin-contact">
                    <strong>{adminContact.name}</strong>
                    {adminContact.email && <span>({adminContact.email})</span>}
                  </div>
                </div>
              )}

              <div className="forgot-field">
                <label className="forgot-label" htmlFor="forgot-email-input">Work account email</label>
                <input
                  id="forgot-email-input"
                  type="email"
                  className="forgot-input"
                  placeholder="e.g. rahul@company.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  autoFocus
                  required
                  disabled={isLoading}
                />
              </div>
            </div>

            <div className="forgot-actions">
              <button
                type="button"
                className="forgot-btn-secondary"
                onClick={handleClose}
                disabled={isLoading}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="forgot-btn-primary"
                disabled={isLoading || !email}
              >
                {isLoading ? (
                  <>
                    <Loader2 size={15} strokeWidth={2} className="forgot-spinner" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <span>Send reset code</span>
                )}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} className="forgot-password-form">
            <div className="forgot-password-body">
              {errorMessage && (
                <div className="forgot-error-banner" role="alert">
                  {errorMessage}
                </div>
              )}

              <div className="forgot-field">
                <div className="forgot-label-row">
                  <label className="forgot-label" htmlFor="forgot-code-input">6-digit code</label>
                  <button
                    type="button"
                    className="forgot-resend-btn"
                    onClick={handleRequestCode}
                    disabled={isLoading}
                  >
                    Resend code
                  </button>
                </div>
                <input
                  id="forgot-code-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="forgot-input forgot-code-input"
                  placeholder="000000"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (errorMessage) setErrorMessage('');
                  }}
                  autoFocus
                  required
                  disabled={isLoading}
                />
              </div>

              <div className="forgot-field">
                <label className="forgot-label" htmlFor="forgot-new-password">New password</label>
                <div className="forgot-input-wrap">
                  <input
                    id="forgot-new-password"
                    type={showPassword ? 'text' : 'password'}
                    className="forgot-input"
                    placeholder="At least 6 characters"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    autoComplete="new-password"
                    disabled={isLoading}
                    required
                  />
                  <button
                    type="button"
                    className="forgot-eye-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={17} strokeWidth={1.7} /> : <Eye size={17} strokeWidth={1.7} />}
                  </button>
                </div>
              </div>

              <div className="forgot-field">
                <label className="forgot-label" htmlFor="forgot-confirm-password">Confirm new password</label>
                <input
                  id="forgot-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  className="forgot-input"
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  autoComplete="new-password"
                  disabled={isLoading}
                  required
                />
              </div>
            </div>

            <div className="forgot-actions">
              <button
                type="button"
                className="forgot-btn-secondary"
                onClick={() => setStep(1)}
                disabled={isLoading}
              >
                <ArrowLeft size={14} strokeWidth={2} />
                <span>Back</span>
              </button>
              <button
                type="submit"
                className="forgot-btn-primary"
                disabled={isLoading || code.length !== 6 || !newPassword}
              >
                {isLoading ? (
                  <>
                    <Loader2 size={15} strokeWidth={2} className="forgot-spinner" />
                    <span>Resetting...</span>
                  </>
                ) : (
                  <span>Reset password</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
