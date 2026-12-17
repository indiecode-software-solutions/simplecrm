import { Capacitor, registerPlugin } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

// Reference custom native Android vibration fallback plugin.
const NativeVibration = registerPlugin('NativeVibration');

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

/**
 * Native phone haptics service.
 * Prioritizes system haptics with strong impact styles; falls back to
 * direct Android Vibrator / VibratorManager access when needed.
 */
export const haptic = {
  selection: () =>
    systemFirst(() => Haptics.impact({ style: ImpactStyle.Medium }), 'selection'),

  light: () =>
    systemFirst(() => Haptics.impact({ style: ImpactStyle.Medium }), 'light'),

  medium: () =>
    systemFirst(() => Haptics.impact({ style: ImpactStyle.Heavy }), 'medium'),

  heavy: () =>
    systemFirst(() => Haptics.impact({ style: ImpactStyle.Heavy }), 'heavy'),

  success: () =>
    systemFirst(() => Haptics.notification({ type: NotificationType.Success }), 'success'),

  error: () =>
    systemFirst(() => Haptics.notification({ type: NotificationType.Error }), 'error')
};

// Standalone helper functions kept for callers importing them directly.
export const triggerLight = () => haptic.light();
export const triggerMedium = () => haptic.medium();
export const triggerHeavy = () => haptic.heavy();
export const triggerSuccess = () => haptic.success();
export const triggerError = () => haptic.error();
export const triggerSelection = () => haptic.selection();

export default haptic;
