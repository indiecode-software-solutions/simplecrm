import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { ArrowRight, Download, RefreshCw, X } from 'lucide-react';
import {
  checkAppReleaseStatus,
  dismissSoftNudge,
  isSoftNudgeDismissed,
  openStoreForUpdate,
} from '../../lib/appVersionGate';
import { registerBackHandler } from '../../lib/backButton';
import '../../styles/appUpdate.css';

const DEFAULT_PREVIEW_CONFIG = {
  min_version_code: 36,
  latest_version_code: 36,
  latest_version_name: '1.0.36',
  title: 'Update to the latest version',
  message: 'An update is required to continue using simplecrm. Please update to the latest version.',
  soft_title: 'Update available',
  soft_message: 'A newer version of simplecrm is available with the latest improvements and fixes.',
  store_url: 'https://play.google.com/store/apps/details?id=com.capoasis.crm',
};

function getInitialDevPreviewMode() {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  try {
    const param = new URLSearchParams(window.location.search).get('previewUpdate');
    if (param === 'hard' || param === 'soft') return param;
  } catch {
    // ignore URL parsing errors
  }
  return null;
}

export default function AppUpdateGate({
  previewMode = null,
  previewConfig = null,
  onClosePreview = null,
}) {
  const isNative = typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  const [devPreviewMode, setDevPreviewMode] = useState(getInitialDevPreviewMode);
  const [status, setStatus] = useState({ mode: 'ok' });
  const [isChecking, setIsChecking] = useState(false);

  const activePreviewMode = previewMode || devPreviewMode;
  const isPreview = Boolean(activePreviewMode);

  const closePreview = useCallback(() => {
    if (previewMode && typeof onClosePreview === 'function') {
      onClosePreview();
    }
    if (devPreviewMode) {
      setDevPreviewMode(null);
      if (typeof window !== 'undefined') {
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete('previewUpdate');
          window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
        } catch {
          // ignore history errors
        }
      }
    }
  }, [previewMode, onClosePreview, devPreviewMode]);

  const runCheck = useCallback(async () => {
    if (!isNative || isPreview) return;
    setIsChecking(true);
    try {
      const next = await checkAppReleaseStatus();
      if (next.mode === 'soft' && isSoftNudgeDismissed(next.config?.latest_version_code)) {
        setStatus({ ...next, mode: 'ok' });
      } else {
        setStatus(next);
      }
    } finally {
      setIsChecking(false);
    }
  }, [isNative, isPreview]);

  useEffect(() => {
    if (!isNative || isPreview) return;
    runCheck();

    let handle;
    try {
      handle = CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          runCheck();
        }
      });
    } catch {
      // Safe no-op if listener is unavailable
    }

    return () => {
      if (handle && typeof handle.then === 'function') {
        handle.then((listener) => listener?.remove?.()).catch(() => {});
      } else if (handle && typeof handle.remove === 'function') {
        handle.remove();
      }
    };
  }, [isNative, isPreview, runCheck]);

  useEffect(() => {
    if (!isPreview || typeof window === 'undefined') return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closePreview();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPreview, closePreview]);

  const handleDismissSoft = useCallback(() => {
    if (isPreview) {
      closePreview();
      return;
    }
    const code = status?.config?.latest_version_code;
    if (code) dismissSoftNudge(code);
    setStatus((prev) => ({ ...prev, mode: 'ok' }));
  }, [isPreview, closePreview, status]);

  useEffect(() => {
    if (!isNative || isPreview) return;
    if (status.mode === 'hard') {
      // Prevent Android hardware/gesture Back button from bypassing the hard gate
      return registerBackHandler(() => true);
    }
    if (status.mode === 'soft') {
      return registerBackHandler(() => {
        handleDismissSoft();
        return true;
      });
    }
  }, [isNative, isPreview, status.mode, handleDismissSoft]);

  const effectiveMode = isPreview ? activePreviewMode : status.mode;
  const effectiveConfig = isPreview
    ? { ...DEFAULT_PREVIEW_CONFIG, ...(previewConfig || {}) }
    : status.config;

  if (!effectiveMode || effectiveMode === 'ok' || !effectiveConfig) {
    return null;
  }

  const installedVersion = isPreview ? '1.0.35' : status.installedVersion;
  const installedCode = isPreview ? 35 : status.installedCode;
  const storeUrl =
    effectiveConfig.store_url || 'https://play.google.com/store/apps/details?id=com.capoasis.crm';
  const latestLabel = effectiveConfig.latest_version_name
    ? `v${String(effectiveConfig.latest_version_name).replace(/^v/i, '')}`
    : `Build ${effectiveConfig.latest_version_code}`;
  const currentLabel = installedVersion ? `v${installedVersion}` : `Build ${installedCode}`;

  if (effectiveMode === 'hard') {
    return (
      <div
        className="app-update-hard-overlay"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="app-update-hard-title"
      >
        <div className="app-update-hard-top">
          <h1 id="app-update-hard-title" className="app-update-hard-title">
            {effectiveConfig.title || 'Update to the latest version'}
          </h1>
          <p className="app-update-hard-message">
            {effectiveConfig.message ||
              'An update is required to continue using simplecrm. Please update to the latest version.'}
          </p>
          <span className="app-update-version-pill">
            <span>{currentLabel}</span>
            <ArrowRight size={12} strokeWidth={2} />
            <span>{latestLabel}</span>
          </span>
        </div>

        <div className="app-update-hard-center" aria-hidden="true">
          <div className="app-update-icon-circle">
            <Download size={40} strokeWidth={1.7} />
          </div>
        </div>

        <div className="app-update-hard-actions">
          <button
            type="button"
            className="app-update-primary-btn"
            onClick={() => openStoreForUpdate(storeUrl)}
          >
            <span>Update App</span>
          </button>
          <button
            type="button"
            className="app-update-ghost-btn"
            onClick={isPreview ? closePreview : runCheck}
            disabled={!isPreview && isChecking}
          >
            {isPreview ? (
              <>
                <X size={14} strokeWidth={1.8} />
                <span>Close preview</span>
              </>
            ) : (
              <>
                <RefreshCw size={14} strokeWidth={1.8} className={isChecking ? 'animate-spin' : ''} />
                <span>{isChecking ? 'Checking…' : 'Check again'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-update-soft-backdrop" onClick={handleDismissSoft}>
      <div
        className="app-update-soft-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-update-soft-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="app-update-soft-head">
          <div className="app-update-soft-icon" aria-hidden="true">
            <Download size={20} strokeWidth={1.9} />
          </div>
          <div className="app-update-soft-meta">
            <div className="app-update-soft-title-row">
              <h2 id="app-update-soft-title" className="app-update-soft-title">
                {effectiveConfig.soft_title || 'Update available'}
              </h2>
              <span className="app-update-soft-version">{latestLabel}</span>
            </div>
            <p className="app-update-soft-message">
              {effectiveConfig.soft_message ||
                'A newer version of simplecrm is available with the latest improvements and fixes.'}
            </p>
          </div>
        </div>

        <div className="app-update-soft-actions">
          <button
            type="button"
            className="app-update-secondary-btn"
            onClick={handleDismissSoft}
          >
            Later
          </button>
          <button
            type="button"
            className="app-update-primary-btn"
            onClick={() => openStoreForUpdate(storeUrl)}
          >
            Update App
          </button>
        </div>
      </div>
    </div>
  );
}
