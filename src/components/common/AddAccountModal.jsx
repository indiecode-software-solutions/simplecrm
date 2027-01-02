import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Eye, EyeOff, RefreshCw, X } from 'lucide-react';
import { verifyUserCredentials } from '../../lib/auth';
import '../../styles/leads.css';

export default function AddAccountModal({
  isOpen,
  initialEmail = '',
  notice = '',
  onClose,
  onBeforeLogin,
  onSuccess,
  onRemoveAccount
}) {
  const [email, setEmail] = useState(initialEmail || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setEmail(initialEmail || '');
    setPassword('');
    setShowPassword(false);
    setError('');
    setIsSubmitting(false);
  }, [isOpen, initialEmail]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPassword = password.trim();

    if (!trimmedEmail || !trimmedPassword) {
      setError('Please enter both your work email and password.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      if (typeof onBeforeLogin === 'function') {
        await onBeforeLogin();
      }

      const res = await verifyUserCredentials(trimmedEmail, trimmedPassword, {
        attachSession: true
      });

      if (!res.success) {
        setError(res.error || 'Incorrect email or password.');
        setIsSubmitting(false);
        return;
      }

      if (typeof onSuccess === 'function') {
        await onSuccess(res.user, {
          company: res.company,
          session: res.session,
          needsPasswordSetup: res.needsPasswordSetup
        });
      }
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Unable to sign in right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="lead-modal-backdrop"
      onClick={() => !isSubmitting && onClose?.()}
    >
      <div
        className="lead-modal-container lead-properties-modal add-account-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-account-modal-title"
      >
        <div className="lead-modal-header lead-properties-header">
          <div className="lead-properties-header-content">
            <div className="lead-properties-header-left">
              <h2 id="add-account-modal-title" className="lead-properties-modal-title">
                {initialEmail ? 'Reconnect Account' : 'Add Account'}
              </h2>
              <div className="lead-properties-modal-subtitle">
                <span>Sign in to switch between workspaces without logging out.</span>
              </div>
            </div>
            <div className="lead-properties-header-right">
              <button
                type="button"
                className="lead-properties-close-btn"
                onClick={() => !isSubmitting && onClose?.()}
                disabled={isSubmitting}
                aria-label="Close"
              >
                <X size={18} strokeWidth={2} />
              </button>
            </div>
          </div>
        </div>

        <form className="lead-create-modal-form" onSubmit={handleSubmit}>
          <div className="lead-properties-body">
            {notice && (
              <div className="add-account-notice" role="status">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{notice}</span>
              </div>
            )}

            <div className="lead-admin-panel">
              <div className="lead-admin-panel-head">
                <span className="lead-admin-panel-title">Account Credentials</span>
              </div>
              <div className="lead-admin-rows">
                <div className="lead-admin-row">
                  <label htmlFor="add-account-email" className="lead-admin-field">
                    Work Email
                  </label>
                  <div className="lead-admin-val">
                    <input
                      id="add-account-email"
                      type="email"
                      autoComplete="email"
                      autoFocus={!initialEmail}
                      className="lead-prop-custom-input lead-inline-full-input"
                      placeholder="name@company.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (error) setError('');
                      }}
                      disabled={isSubmitting}
                      required
                    />
                  </div>
                </div>

                <div className="lead-admin-row">
                  <label htmlFor="add-account-password" className="lead-admin-field">
                    Password
                  </label>
                  <div className="lead-admin-val">
                    <div className="add-account-pwd-wrap">
                      <input
                        id="add-account-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        autoFocus={Boolean(initialEmail)}
                        className="lead-prop-custom-input lead-inline-full-input add-account-pwd-input"
                        placeholder="Enter password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (error) setError('');
                        }}
                        disabled={isSubmitting}
                        required
                      />
                      <button
                        type="button"
                        className="add-account-pwd-toggle"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        tabIndex={-1}
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {error && (
              <div className="add-account-error" role="alert">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{error}</span>
              </div>
            )}
          </div>

          <div className="lead-modal-footer lead-properties-footer">
            <div className="lead-properties-footer-left">
              {typeof onRemoveAccount === 'function' && (
                <button
                  type="button"
                  className="add-account-remove-btn"
                  onClick={() => {
                    onRemoveAccount();
                    onClose?.();
                  }}
                  disabled={isSubmitting}
                >
                  Remove from device
                </button>
              )}
            </div>
            <div className="add-account-footer-actions">
              <button
                type="button"
                className="lead-modal-cancel-btn"
                onClick={() => onClose?.()}
                disabled={isSubmitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="lead-modal-submit-btn add-account-submit-btn"
                disabled={isSubmitting || !email.trim() || !password.trim()}
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw size={13} className="meta-spin" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <span>Sign In &amp; Switch</span>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
