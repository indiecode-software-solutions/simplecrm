import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { processBackButton } from './backButton';

const NativeAppUpdate = registerPlugin('NativeAppUpdate');

export const initCapacitor = async () => {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  const applyStatusBarTheme = async () => {
    try {
      await StatusBar.setOverlaysWebView({ overlay: false });
      // The CRM chrome is always light, so always use dark status-bar icons/text.
      // In Capacitor, Style.Light means "dark text for light backgrounds".
      await StatusBar.setStyle({ style: Style.Light });
      await StatusBar.setBackgroundColor({ color: '#f3f4f4' });
    } catch (err) {
      console.warn('StatusBar theme update error:', err);
    }
  };

  await applyStatusBarTheme();

  try {
    // Hide splash screen after initialization
    await SplashScreen.hide();
  } catch (err) {
    console.warn('SplashScreen hide skipped:', err);
  }

  if (Capacitor.getPlatform() === 'android') {
    NativeAppUpdate.checkAndPrompt().catch(() => {});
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
