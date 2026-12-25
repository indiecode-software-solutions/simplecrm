import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { initCapacitor } from './lib/capacitor.js'
import { installGlobalHaptics } from './lib/haptics.js'
import { applyReducedAnimationsClass } from './lib/motionSettings.js'
import { initThemeListener } from './lib/themeSettings.js'

initThemeListener();
applyReducedAnimationsClass();
initCapacitor();
installGlobalHaptics();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
