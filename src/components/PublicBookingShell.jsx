import { useCallback, useEffect, useState } from 'react';
import PublicBookingView from './PublicBookingView';

function parseBookPath(pathname) {
  const raw = String(pathname || '');
  if (!raw.startsWith('/book/')) return null;
  const segments = raw
    .replace(/^\/book\//, '')
    .split('/')
    .map((s) => {
      try {
        return decodeURIComponent(s || '').trim();
      } catch {
        return String(s || '').trim();
      }
    })
    .filter(Boolean);
  if (segments.length === 0) return null;
  return {
    handle: segments[0],
    slug: segments[1] || ''
  };
}

export default function PublicBookingShell() {
  const [pathname, setPathname] = useState(() => window.location.pathname || '/');

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback((nextPath) => {
    const target = String(nextPath || '/');
    if (!parseBookPath(target)) {
      window.location.assign(target);
      return;
    }
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    setPathname(target);
    window.scrollTo(0, 0);
  }, []);

  const parsed = parseBookPath(pathname);
  if (!parsed) {
    return null;
  }

  return (
    <PublicBookingView
      handle={parsed.handle}
      slug={parsed.slug}
      onNavigate={navigateTo}
    />
  );
}
