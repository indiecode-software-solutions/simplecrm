import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const rootEl = document.getElementById('root');
const path = window.location.pathname || '/';

if (/^\/book\/[^/]+/.test(path)) {
  import('./components/PublicBookingShell.jsx').then(({ default: PublicBookingShell }) => {
    createRoot(rootEl).render(
      <StrictMode>
        <PublicBookingShell />
      </StrictMode>
    );
  });
} else {
  const mountGate = window.__CRM_SPLASH_MOUNT_GATE || Promise.resolve();
  Promise.resolve(mountGate).then(() => {
    import('./bootstrapCrm.jsx')
      .then(({ mountCrmApp }) => {
        mountCrmApp(rootEl);
        if (typeof window.__CRM_MARK_APP_MOUNTED === 'function') {
          window.__CRM_MARK_APP_MOUNTED();
        }
      })
      .catch((err) => {
        if (typeof window.__CRM_MARK_APP_MOUNTED === 'function') {
          window.__CRM_MARK_APP_MOUNTED();
        }
        throw err;
      });
  });
}
