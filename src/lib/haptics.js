import { Capacitor, registerPlugin } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { getGeneralSettings } from './generalSettings';

// Reference custom native Android vibration & tap sound plugins.
const NativeVibration = registerPlugin('NativeVibration');
const NativeTapSound = registerPlugin('NativeTapSound');

const isNative = () => Capacitor.isNativePlatform();

// Strong fallback pulse settings used only when the system haptics API fails.
const FALLBACK_PULSES = {
  selection: { duration: 45, amplitude: 180 },
  light: { duration: 75, amplitude: 200 },
  medium: { duration: 150, amplitude: 255 },
  heavy: { duration: 300, amplitude: 255 },
  success: { duration: 160, amplitude: 255 },
  error: { duration: 300, amplitude: 255 }
};

const vibrateFallback = async (duration, amplitude) => {
  if (!isNative()) return;
  try {
    if (NativeVibration && NativeVibration.vibrate) {
      await NativeVibration.vibrate({ duration, amplitude });
      return;
    }
    if (NativeVibration && NativeVibration.impact) {
      const style = duration >= 250 ? 'HEAVY' : duration >= 120 ? 'MEDIUM' : 'LIGHT';
      await NativeVibration.impact({ style });
      return;
    }
    await Haptics.vibrate({ duration });
  } catch (e) {
    console.warn('[Haptics] native vibration fallback failed', e);
  }
};

/**
 * Run the device's system haptics first, and only fall back to raw
 * vibration-motor pulses if the system haptics call is unavailable or fails.
 */
const systemFirst = async (systemCall, fallbackKey) => {
  if (!isNative()) return;
  try {
    await systemCall();
    return;
  } catch {
    // Fall through to the vibration-based fallback below.
  }
  const pulse = FALLBACK_PULSES[fallbackKey] || FALLBACK_PULSES.medium;
  await vibrateFallback(pulse.duration, pulse.amplitude);
};

const TAP_SOUND_KEYS = new Set(['selection', 'light', 'medium', 'heavy']);

const playNativeTapSound = () => {
  if (!isNative()) return;
  try {
    if (NativeTapSound && NativeTapSound.playClick) {
      NativeTapSound.playClick().catch(() => {});
    }
  } catch {
    // Safe no-op
  }
};

// Prevent duplicate pulses when a global click listener and an explicit
// component handler both fire for the same tap.
let lastHapticAt = 0;

// Cache the feedback toggles so taps don't re-parse localStorage every time.
let cachedFeedbackSettings = getGeneralSettings();
if (typeof window !== 'undefined') {
  const refreshFeedbackSettings = () => {
    cachedFeedbackSettings = getGeneralSettings();
  };
  window.addEventListener('generalSettingsChanged', refreshFeedbackSettings);
  window.addEventListener('crm-preferences-hydrated', refreshFeedbackSettings);
}

const fire = (runner, fallbackKey, minInterval = 45) => {
  const now = Date.now();
  if (now - lastHapticAt < minInterval) return Promise.resolve();
  const { hapticsEnabled, tapSoundsEnabled } = cachedFeedbackSettings;
  if (!hapticsEnabled && !tapSoundsEnabled) return Promise.resolve();
  lastHapticAt = now;
  if (tapSoundsEnabled && TAP_SOUND_KEYS.has(fallbackKey)) {
    playNativeTapSound();
  }
  if (!hapticsEnabled) return Promise.resolve();
  return systemFirst(runner, fallbackKey);
};

/**
 * Native phone haptics service.
 * Prioritizes system haptics with strong impact styles; falls back to
 * direct Android Vibrator / VibratorManager access when needed.
 */
export const haptic = {
  selection: () =>
    fire(() => Haptics.impact({ style: ImpactStyle.Medium }), 'selection'),

  light: () =>
    fire(() => Haptics.impact({ style: ImpactStyle.Medium }), 'light'),

  medium: () =>
    fire(() => Haptics.impact({ style: ImpactStyle.Heavy }), 'medium'),

  heavy: () =>
    fire(() => Haptics.impact({ style: ImpactStyle.Heavy }), 'heavy'),

  success: () =>
    fire(() => Haptics.notification({ type: NotificationType.Success }), 'success'),

  error: () =>
    fire(() => Haptics.notification({ type: NotificationType.Error }), 'error')
};

const INTERACTIVE_HAPTIC_SELECTOR = [
  'button',
  'a[href]',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="switch"]',
  'summary',
  'input[type="checkbox"]',
  'input[type="radio"]',
  'select'
].join(', ');

/**
 * Install one delegated listener so every button / CTA / nav item in the
 * native app gets tactile feedback without wiring each component by hand.
 */
export const installGlobalHaptics = () => {
  if (typeof document === 'undefined' || !isNative()) return () => {};
  if (window.__crmGlobalHapticsInstalled) return window.__crmGlobalHapticsCleanup || (() => {});

  const handleClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const interactive = target.closest(INTERACTIVE_HAPTIC_SELECTOR);
    if (!interactive) return;
    if (interactive.disabled || interactive.getAttribute('aria-disabled') === 'true') return;
    if (interactive.closest('[data-no-haptic]')) return;

    const requested = interactive.getAttribute('data-haptic');
    if (requested && typeof haptic[requested] === 'function') {
      haptic[requested]();
      return;
    }

    if (interactive.matches('button, a[href], [role="button"], [role="tab"], [role="menuitem"]')) {
      haptic.selection();
    } else {
      haptic.light();
    }
  };

  document.addEventListener('click', handleClick, true);
  const cleanup = () => document.removeEventListener('click', handleClick, true);
  window.__crmGlobalHapticsInstalled = true;
  window.__crmGlobalHapticsCleanup = cleanup;
  return cleanup;
};

// Standalone helper functions kept for callers importing them directly.
export const triggerLight = () => haptic.light();
export const triggerMedium = () => haptic.medium();
export const triggerHeavy = () => haptic.heavy();
export const triggerSuccess = () => haptic.success();
export const triggerError = () => haptic.error();
export const triggerSelection = () => haptic.selection();

export default haptic;
