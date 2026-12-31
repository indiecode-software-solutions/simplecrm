import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { initCapacitor } from './lib/capacitor.js';
import { installGlobalHaptics } from './lib/haptics.js';
import { applyReducedAnimationsClass } from './lib/motionSettings.js';
import { initThemeListener } from './lib/themeSettings.js';

export function mountCrmApp(rootEl) {
  initThemeListener();
  applyReducedAnimationsClass();
  initCapacitor();
  installGlobalHaptics();

  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
