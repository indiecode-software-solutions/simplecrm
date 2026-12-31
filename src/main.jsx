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
  import('./bootstrapCrm.jsx').then(({ mountCrmApp }) => {
    mountCrmApp(rootEl);
  });
}
