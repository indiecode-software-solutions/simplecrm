import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { processBackButton } from './backButton';

const NativeAppUpdate = registerPlugin('NativeAppUpdate');

export const openNativePlayStore = async (url) => {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  try {
    const res = await NativeAppUpdate.openPlayStore({ url: url || '' });
    return Boolean(res?.opened);
  } catch {
    return false;
  }
};

export const syncCapacitorStatusBar = async (effectiveTheme = 'light') => {
  if (!Capacitor.isNativePlatform()) {
    return;
  }
  try {
    // In Capacitor, Style.Dark means "light icons for dark backgrounds",
    // and Style.Light means "dark icons for light backgrounds".
    if (effectiveTheme === 'dark') {
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#0c0d10' });
    } else {
      await StatusBar.setStyle({ style: Style.Light });
      await StatusBar.setBackgroundColor({ color: '#f3f4f4' });
    }
  } catch (err) {
    console.warn('StatusBar theme update error:', err);
  }
};

export const initCapacitor = async () => {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch (err) {
    console.warn('StatusBar overlay config error:', err);
  }

  const currentTheme =
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : 'light';
  await syncCapacitorStatusBar(currentTheme);

  try {
    // Hide splash screen after initialization
    await SplashScreen.hide();
  } catch (err) {
    console.warn('SplashScreen hide skipped:', err);
  }

  try {
    // Handle hardware & gesture back button on Android
    CapApp.addListener('backButton', () => {
      processBackButton();
    });
  } catch (err) {
    console.warn('App backButton listener setup skipped:', err);
  }
};
