import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Bell, Check, Flame, Monitor, Moon, Smartphone, Sun, Zap } from 'lucide-react';
import { getHotLeadSettings, saveHotLeadSettings } from '../lib/hotLeadSettings';
import { getReducedAnimations, saveReducedAnimations } from '../lib/motionSettings';
import { getThemeMode, switchThemeWithBlinds } from '../lib/themeSettings';
import { getGeneralSettings, saveGeneralSettings } from '../lib/generalSettings';
import { pushUserPreferences } from '../lib/userPreferences';
import {
  BROWSER_NOTIFICATION_CATEGORIES,
  getAppNotificationSettings,
  getBrowserNotificationPermission,
  getBrowserNotificationSettings,
  isBrowserNotificationSupported,
  requestBrowserNotificationPermission,
  saveAppNotificationSettings,
  saveBrowserNotificationSettings,
  showBrowserNotification
} from '../lib/browserNotifications';
import {
  getMobileNotificationPermissionState,
  requestOrOpenNotificationSettings,
  showInstantLocalNotification
} from '../lib/mobileNotifications';
import '../styles/leads.css';

const PRESET_WINDOWS = [
  { label: '12h', title: '12 hours', hours: 12 },
  { label: '24h', title: '24 hours', hours: 24 },
  { label: '48h', title: '48 hours', hours: 48 }
];

function SquareSwitch({ checked, onClick, ariaLabel }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onClick}
      style={{
        width: 44,
        height: 24,
        borderRadius: 6,
        border: checked ? '1px solid var(--accent-solid)' : '1px solid var(--border-strong)',
        background: checked ? 'var(--accent-solid)' : 'var(--surface-chip)',
        position: 'relative',
        cursor: 'pointer',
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

export default function SettingsGeneralView({ currentUser, isTourDemo = false }) {
  const isNative = Capacitor.isNativePlatform();
  const [settings, setSettings] = useState(() => getHotLeadSettings());
  const [reducedAnimations, setReducedAnimations] = useState(() => getReducedAnimations());
  const [themeMode, setThemeMode] = useState(() => getThemeMode());
  const [generalSettings, setGeneralSettings] = useState(() => getGeneralSettings());
  const [notifSettings, setNotifSettings] = useState(() =>
    isNative ? getAppNotificationSettings() : getBrowserNotificationSettings()
  );
  const [notifPerm, setNotifPerm] = useState(() =>
    isNative ? 'prompt' : getBrowserNotificationPermission()
  );
  const [testSent, setTestSent] = useState(false);
  const [savedSection, setSavedSection] = useState(null);
  const notifSupported = isNative || isBrowserNotificationSupported();

  // Refresh local state if settings are hydrated from the user's synced profile
  useEffect(() => {
    const refreshSettings = () => {
      setSettings(getHotLeadSettings());
      setReducedAnimations(getReducedAnimations());
      setThemeMode(getThemeMode());
      setGeneralSettings(getGeneralSettings());
      setNotifSettings(isNative ? getAppNotificationSettings() : getBrowserNotificationSettings());
    };
    const events = [
      'hotLeadSettingsChanged',
      'reducedAnimationsChanged',
      'themeModeChanged',
      'generalSettingsChanged',
      'browserNotificationSettingsChanged',
      'appNotificationSettingsChanged',
      'crm-preferences-hydrated'
    ];
    events.forEach((name) => window.addEventListener(name, refreshSettings));
    return () => {
      events.forEach((name) => window.removeEventListener(name, refreshSettings));
    };
  }, [isNative]);

  useEffect(() => {
    if (!isNative) return undefined;
    let active = true;
    getMobileNotificationPermissionState().then((state) => {
      if (active) setNotifPerm(state);
    });
    const handlePermChanged = (e) => {
      const nextStatus = e?.detail?.status;
      if (nextStatus) setNotifPerm(nextStatus);
    };
    window.addEventListener('crm-notification-permission-changed', handlePermChanged);
    return () => {
      active = false;
      window.removeEventListener('crm-notification-permission-changed', handlePermChanged);
    };
  }, [isNative]);

  const flashSaved = (section) => {
    setSavedSection(section);
    setTimeout(() => {
      setSavedSection((prev) => (prev === section ? null : prev));
    }, 1800);
  };

  const syncToProfile = () => {
    if (currentUser?.id) pushUserPreferences(currentUser.id);
  };

  const updateSettings = (patch) => {
    if (isTourDemo) return;
    const next = saveHotLeadSettings({ ...settings, ...patch });
    setSettings(next);
    flashSaved('lead-cards');
    syncToProfile();
  };

  const updateGeneralSettings = (patch, section = 'lead-cards') => {
    if (isTourDemo) return;
    const next = saveGeneralSettings({ ...generalSettings, ...patch });
    setGeneralSettings(next);
    flashSaved(section);
    syncToProfile();
  };

  const handleSelectTheme = (mode) => {
    if (isTourDemo) return;
    switchThemeWithBlinds(mode, {
      onApplied: (next) => {
        setThemeMode(next);
        flashSaved('appearance');
        syncToProfile();
      },
    });
  };

  const toggleReducedAnimations = () => {
    if (isTourDemo) return;
    const next = saveReducedAnimations(!reducedAnimations);
    setReducedAnimations(next);
    flashSaved('performance');
    syncToProfile();
  };

  const persistNotifSettings = (next) => {
    if (isTourDemo) return next;
    const saved = isNative ? saveAppNotificationSettings(next) : saveBrowserNotificationSettings(next);
    syncToProfile();
    return saved;
  };

  const handleToggleNotifications = async () => {
    if (isTourDemo) return;
    if (notifSettings.enabled && notifPerm === 'granted') {
      const next = persistNotifSettings({ ...notifSettings, enabled: false });
      setNotifSettings(next);
      flashSaved('notifications');
      return;
    }

    const perm = isNative
      ? await requestOrOpenNotificationSettings()
      : await requestBrowserNotificationPermission();
    setNotifPerm(perm);

    if (perm === 'granted') {
      const next = persistNotifSettings({ ...notifSettings, enabled: true });
      setNotifSettings(next);
      flashSaved('notifications');
    } else {
      const next = persistNotifSettings({ ...notifSettings, enabled: false });
      setNotifSettings(next);
    }
  };

  const handleToggleCategory = (categoryKey) => {
    if (isTourDemo) return;
    const nextCategories = {
      ...notifSettings.categories,
      [categoryKey]: !notifSettings.categories[categoryKey]
    };
    const next = persistNotifSettings({
      ...notifSettings,
      categories: nextCategories
    });
    setNotifSettings(next);
    flashSaved('notifications');
  };

  const handleSendTest = async () => {
    if (isNative) {
      await showInstantLocalNotification({
        title: 'Notifications Active',
        body: 'App alerts are enabled for your selected CRM events.',
        bypassSettings: true
      });
    } else {
      showBrowserNotification({
        title: 'Notifications Active',
        body: 'Browser alerts are enabled for your selected CRM events.',
        bypassSettings: true
      });
    }
    setTestSent(true);
    setTimeout(() => setTestSent(false), 1600);
  };

  const notifsActive = notifSettings.enabled && notifPerm === 'granted';

  return (
    <div className="admin-view-container">
      <div className="admin-view-inner" style={{ maxWidth: 820 }}>
        {/* Appearance Section */}
        <div className="lead-admin-panel" data-tour="settings-general-appearance">
          <div
            className="lead-admin-list-head"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span className="lead-admin-list-head-cell" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {themeMode === 'dark' ? (
                <Moon size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
              ) : themeMode === 'system' ? (
                <Monitor size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
              ) : (
                <Sun size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
              )}
              Appearance
            </span>
            <span
              className="lead-admin-list-head-cell"
              style={{
                minWidth: 80,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                lineHeight: 1
              }}
            >
              {savedSection === 'appearance' ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--status-success-text-green)', fontWeight: 600 }}>
                  <Check size={13} strokeWidth={2.5} />
                  Saved
                </span>
              ) : (
                'Theme'
              )}
            </span>
          </div>

          <div className="lead-admin-rows profile-table-rows">
            <div className="lead-admin-row">
              <div className="lead-admin-field">Color Mode</div>
              <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                  Choose how simplecrm looks across web and mobile
                </span>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 2,
                    padding: 3,
                    borderRadius: 8,
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border-default)',
                    flexShrink: 0
                  }}
                >
                  {[
                    { key: 'light', label: 'Light', Icon: Sun },
                    { key: 'dark', label: 'Dark', Icon: Moon },
                    { key: 'system', label: 'System', Icon: Monitor }
                  ].map(({ key, label, Icon }) => {
                    const active = themeMode === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleSelectTheme(key)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '5px 10px',
                          borderRadius: 6,
                          border: 'none',
                          fontSize: 12.5,
                          fontWeight: 500,
                          cursor: 'pointer',
                          background: active ? 'var(--accent-solid)' : 'transparent',
                          color: active ? 'var(--accent-on-solid)' : 'var(--ink-secondary)',
                          transition: 'background-color 0.15s ease, color 0.15s ease'
                        }}
                      >
                        <Icon size={13} strokeWidth={2} />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Lead Cards Section */}
        <div className="lead-admin-panel" data-tour="settings-general-cards">
          <div
            className="lead-admin-list-head"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span className="lead-admin-list-head-cell" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Flame size={14} strokeWidth={2.2} style={{ color: 'var(--status-hot-solid)' }} />
              Lead Cards
            </span>
            <span
              className="lead-admin-list-head-cell"
              style={{
                minWidth: 80,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                lineHeight: 1
              }}
            >
              {savedSection === 'lead-cards' ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--status-success-text-green)', fontWeight: 600 }}>
                  <Check size={13} strokeWidth={2.5} />
                  Saved
                </span>
              ) : (
                'Display'
              )}
            </span>
          </div>

          <div className="lead-admin-rows profile-table-rows">
            <div className="lead-admin-row">
              <div className="lead-admin-field">Hot Lead Indicator</div>
              <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                  Show a flame icon on newly created leads in the entry stage
                </span>
                <div style={{ width: 170, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
                  <SquareSwitch
                    checked={settings.enabled}
                    onClick={() => updateSettings({ enabled: !settings.enabled })}
                    ariaLabel="Toggle hot lead indicator"
                  />
                </div>
              </div>
            </div>

            {settings.enabled && (
              <div className="lead-admin-row">
                <div className="lead-admin-field">Freshness Window</div>
                <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                  <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                    Leads created within this window show the flame
                  </span>
                  <div style={{ width: 170, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
                    <div
                      style={{
                        display: 'inline-flex',
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-default)',
                        padding: 3,
                        borderRadius: 7,
                        gap: 3,
                        flexShrink: 0
                      }}
                    >
                      {PRESET_WINDOWS.map((preset) => {
                        const active = settings.hours === preset.hours;
                        return (
                          <button
                            key={preset.hours}
                            type="button"
                            title={preset.title}
                            onClick={() => updateSettings({ hours: preset.hours })}
                            style={{
                              padding: '5px 12px',
                              fontSize: 12,
                              fontWeight: active ? 600 : 500,
                              borderRadius: 5,
                              border: 'none',
                              background: active ? 'var(--accent-solid)' : 'transparent',
                              color: active ? 'var(--accent-on-solid)' : 'var(--ink-secondary)',
                              cursor: 'pointer',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="lead-admin-row">
              <div className="lead-admin-field">Compact Cards</div>
              <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                  Tighter spacing and smaller text so more leads fit on each board column
                </span>
                <div style={{ width: 170, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
                  <SquareSwitch
                    checked={generalSettings.compactCards}
                    onClick={() => updateGeneralSettings({ compactCards: !generalSettings.compactCards })}
                    ariaLabel="Toggle compact lead cards"
                  />
                </div>
              </div>
            </div>

            <div className="lead-admin-row">
              <div className="lead-admin-field">Card Timestamps</div>
              <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                  Show the created date and time in the card footer
                </span>
                <div style={{ width: 170, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
                  <SquareSwitch
                    checked={generalSettings.showCardTimestamps}
                    onClick={() => updateGeneralSettings({ showCardTimestamps: !generalSettings.showCardTimestamps })}
                    ariaLabel="Toggle card timestamps"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Performance Section */}
        <div className="lead-admin-panel" style={{ marginTop: 18 }}>
          <div
            className="lead-admin-list-head"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span className="lead-admin-list-head-cell" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Zap size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
              Performance
            </span>
            <span
              className="lead-admin-list-head-cell"
              style={{
                minWidth: 80,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                lineHeight: 1
              }}
            >
              {savedSection === 'performance' ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--status-success-text-green)', fontWeight: 600 }}>
                  <Check size={13} strokeWidth={2.5} />
                  Saved
                </span>
              ) : (
                'Motion'
              )}
            </span>
          </div>

          <div className="lead-admin-rows profile-table-rows">
            <div className="lead-admin-row">
              <div className="lead-admin-field">Reduced Animations</div>
              <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                  Stop UI animations and transitions for smoother performance on low-end devices
                </span>
                <div style={{ width: 170, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
                  <SquareSwitch
                    checked={reducedAnimations}
                    onClick={toggleReducedAnimations}
                    ariaLabel="Toggle reduced animations"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile Feedback Section (Native only) */}
        {isNative && (
          <div className="lead-admin-panel" style={{ marginTop: 18 }}>
            <div
              className="lead-admin-list-head"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span className="lead-admin-list-head-cell" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Smartphone size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
                Mobile Feedback
              </span>
              <span
                className="lead-admin-list-head-cell"
                style={{
                  minWidth: 80,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  lineHeight: 1
                }}
              >
                {savedSection === 'feedback' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--status-success-text-green)', fontWeight: 600 }}>
                    <Check size={13} strokeWidth={2.5} />
                    Saved
                  </span>
                ) : (
                  'Device'
                )}
              </span>
            </div>

            <div className="lead-admin-rows profile-table-rows">
              <div className="lead-admin-row">
                <div className="lead-admin-field">Haptic Feedback</div>
                <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                  <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                    Vibrate when tapping buttons and actions
                  </span>
                  <div style={{ width: 170, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
                    <SquareSwitch
                      checked={generalSettings.hapticsEnabled}
                      onClick={() => updateGeneralSettings({ hapticsEnabled: !generalSettings.hapticsEnabled }, 'feedback')}
                      ariaLabel="Toggle haptic feedback"
                    />
                  </div>
                </div>
              </div>

              <div className="lead-admin-row">
                <div className="lead-admin-field">Tap Sounds</div>
                <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                  <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                    Play a click sound when tapping buttons and actions
                  </span>
                  <div style={{ width: 170, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
                    <SquareSwitch
                      checked={generalSettings.tapSoundsEnabled}
                      onClick={() => updateGeneralSettings({ tapSoundsEnabled: !generalSettings.tapSoundsEnabled }, 'feedback')}
                      ariaLabel="Toggle tap sounds"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Notifications Section (Browser on web, App Notifications on mobile) */}
        {notifSupported && (
          <div className="lead-admin-panel" style={{ marginTop: 18 }}>
            <div
              className="lead-admin-list-head"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span className="lead-admin-list-head-cell" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Bell size={14} strokeWidth={2.2} style={{ color: 'var(--ink-primary)' }} />
                Notifications
              </span>
              <span
                className="lead-admin-list-head-cell"
                style={{
                  minWidth: 80,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  lineHeight: 1
                }}
              >
                {savedSection === 'notifications' ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--status-success-text-green)', fontWeight: 600 }}>
                    <Check size={13} strokeWidth={2.5} />
                    Saved
                  </span>
                ) : (
                  isNative ? 'Mobile' : 'Browser'
                )}
              </span>
            </div>

            <div className="lead-admin-rows profile-table-rows">
              <div className="lead-admin-row">
                <div className="lead-admin-field">
                  {isNative ? 'App Notifications' : 'Browser Notifications'}
                </div>
                <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 16 }}>
                  <div>
                    <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                      {isNative
                        ? 'Push and reminder alerts on this device'
                        : 'Desktop alerts while this tab is open'}
                    </div>
                    {notifPerm === 'denied' && (
                      <div style={{ fontSize: 12, color: 'var(--status-danger-text)', marginTop: 3 }}>
                        {isNative
                          ? 'Blocked in Android settings.'
                          : 'Blocked by browser — allow in site settings.'}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, flexShrink: 0 }}>
                    {isNative && notifPerm === 'denied' && (
                      <button
                        type="button"
                        className="general-test-btn"
                        onClick={handleToggleNotifications}
                      >
                        Open Settings
                      </button>
                    )}
                    {notifsActive && (
                      <button
                        type="button"
                        className={`general-test-btn ${testSent ? 'is-sent' : ''}`}
                        onClick={handleSendTest}
                      >
                        {testSent ? (
                          <>
                            <Check size={12} strokeWidth={2.5} />
                            <span>Sent</span>
                          </>
                        ) : (
                          'Test'
                        )}
                      </button>
                    )}
                    <SquareSwitch
                      checked={notifsActive}
                      onClick={handleToggleNotifications}
                      ariaLabel={isNative ? 'Toggle app notifications' : 'Toggle browser notifications'}
                    />
                  </div>
                </div>
              </div>

              {notifsActive && (
                <div className="lead-admin-row general-subrows-row">
                  <div className="lead-admin-field is-top">Notify Me About</div>
                  <div className="lead-admin-val">
                    {BROWSER_NOTIFICATION_CATEGORIES.map((cat) => {
                      const isChecked = notifSettings.categories[cat.key] !== false;
                      return (
                        <div
                          key={cat.key}
                          className="general-subrow"
                          onClick={() => handleToggleCategory(cat.key)}
                        >
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-primary)' }}>
                              {cat.label}
                            </div>
                            <div style={{ fontSize: 12, fontWeight: 400, color: 'var(--ink-muted)', marginTop: 1 }}>
                              {cat.description}
                            </div>
                          </div>
                          <div
                            style={{ width: 170, display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <SquareSwitch
                              checked={isChecked}
                              onClick={() => handleToggleCategory(cat.key)}
                              ariaLabel={`Toggle ${cat.label} notifications`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div style={{ margin: '14px 4px 0', fontSize: 12, color: 'var(--ink-subtle)', lineHeight: 1.5 }}>
          General settings sync to your profile and apply across signed-in devices.
        </div>
      </div>
    </div>
  );
}
