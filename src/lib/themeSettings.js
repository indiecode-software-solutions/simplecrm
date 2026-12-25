import { Capacitor } from '@capacitor/core';
import { isDirectPortalDomain } from './domainRouting';
import { syncCapacitorStatusBar } from './capacitor';
import { isReducedMotionActive } from './motionSettings';

const STORAGE_KEY = 'crm_theme_mode';
const VALID_MODES = new Set(['light', 'dark', 'system']);

let activeBlindsCleanup = null;

const LIGHT_ONLY_PATHS = new Set([
  '/',
  '/home',
  '/landing',
  '/pricing',
  '/trial',
  '/free-trial',
  '/download',
]);

let systemListenerAttached = false;

export function normalizeThemeMode(mode) {
  return VALID_MODES.has(mode) ? mode : 'light';
}

export function getThemeMode() {
  if (typeof localStorage === 'undefined') return 'light';
  try {
    return normalizeThemeMode(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'light';
  }
}

export function isLightOnlyPath(pathname = typeof window !== 'undefined' ? window.location.pathname : '/') {
  const isNative = typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  if (isNative || isDirectPortalDomain()) return false;
  const raw = String(pathname || '/').replace(/\/+$/, '') || '/';
  return LIGHT_ONLY_PATHS.has(raw);
}

export function resolveEffectiveTheme(mode = getThemeMode()) {
  const normalized = normalizeThemeMode(mode);
  if (normalized === 'dark') return 'dark';
  if (normalized === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches) {
    return 'dark';
  }
  return 'light';
}

function updateThemeColorMeta(effective) {
  if (typeof document === 'undefined') return;
  const color = effective === 'dark' ? '#0c0d10' : '#f3f4f4';
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', color);
}

export function applyTheme(mode = getThemeMode(), { forceLight = false } = {}) {
  if (typeof document === 'undefined') return 'light';
  const normalized = normalizeThemeMode(mode);
  const effective = forceLight ? 'light' : resolveEffectiveTheme(normalized);
  const root = document.documentElement;
  root.setAttribute('data-theme', effective);
  root.dataset.themeMode = normalized;
  updateThemeColorMeta(effective);
  syncCapacitorStatusBar(effective);
  return effective;
}

export function saveThemeMode(mode) {
  const normalized = normalizeThemeMode(mode);
  try {
    localStorage.setItem(STORAGE_KEY, normalized);
  } catch {
    // Ignore storage quota errors
  }
  const hasSession = (() => {
    try {
      return Boolean(localStorage.getItem('simplecrm_user_session'));
    } catch {
      return false;
    }
  })();
  const forceLight = !hasSession && isLightOnlyPath();
  const effective = applyTheme(normalized, { forceLight });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('themeModeChanged', { detail: { mode: normalized, effective } }));
  }
  return normalized;
}

export function switchThemeWithBlinds(mode, { onApplied } = {}) {
  const normalized = normalizeThemeMode(mode);

  // Ignore re-entrant clicks while a blinds sweep is already in progress
  if (activeBlindsCleanup) {
    return getThemeMode();
  }

  const hasSession = (() => {
    try {
      return Boolean(localStorage.getItem('simplecrm_user_session'));
    } catch {
      return false;
    }
  })();
  const forceLight = !hasSession && isLightOnlyPath();
  const nextEffective = forceLight ? 'light' : resolveEffectiveTheme(normalized);
  const currentEffective =
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-theme') || resolveEffectiveTheme(getThemeMode())
      : nextEffective;

  let applied = false;
  const applyOnce = () => {
    if (applied) return;
    applied = true;
    saveThemeMode(normalized);
    if (typeof onApplied === 'function') {
      onApplied(normalized);
    }
  };

  if (
    typeof document === 'undefined' ||
    typeof window === 'undefined' ||
    !document.body ||
    isReducedMotionActive() ||
    nextEffective === currentEffective
  ) {
    applyOnce();
    return normalized;
  }

  const stripCount = window.innerWidth <= 768 ? 4 : 5;
  const staggerMs = 42;
  const enterMs = 300;
  const holdMs = 220;
  const exitMs = 340;

  const isGoingDark = nextEffective === 'dark';
  const overlay = document.createElement('div');
  overlay.className = 'theme-blinds-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.setProperty('--blinds-color', isGoingDark ? '#232733' : '#d4d9e2');
  overlay.style.setProperty('--blinds-seam', isGoingDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.16)');
  overlay.style.setProperty('--blinds-edge', isGoingDark ? 'rgba(255, 255, 255, 0.42)' : 'rgba(15, 23, 42, 0.38)');
  overlay.style.setProperty('--blinds-ink', isGoingDark ? '#f3f4f6' : '#0f172a');
  overlay.style.setProperty('--blinds-accent-ink', isGoingDark ? '#a8b1c2' : '#475569');
  overlay.style.setProperty('--blinds-muted', isGoingDark ? '#8b94a5' : '#475569');
  overlay.style.setProperty('--blinds-rule', isGoingDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(15, 23, 42, 0.2)');

  const strips = [];
  for (let i = 0; i < stripCount; i++) {
    const strip = document.createElement('div');
    strip.className = 'theme-blinds-strip';
    overlay.appendChild(strip);
    strips.push(strip);
  }

  const center = document.createElement('div');
  center.className = 'theme-blinds-center';
  const iconSvg = isGoingDark
    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
  const mainWord = isGoingDark ? 'Dark' : 'Light';
  center.innerHTML = [
    `<div class="theme-blinds-title"><span class="theme-blinds-title-main">${mainWord}</span><span class="theme-blinds-title-accent">mode</span></div>`,
    '<div class="theme-blinds-rule"></div>',
    `<div class="theme-blinds-meta">${iconSvg}<span>simplecrm</span></div>`,
  ].join('');
  overlay.appendChild(center);

  document.body.appendChild(overlay);

  const animations = [];
  const rafIds = new Set();
  let holdTimer = 0;
  let safetyTimer = 0;
  let cleaned = false;

  const track = (anim) => {
    if (anim) animations.push(anim);
    return anim;
  };

  const cancelAnimList = (list) => {
    list.forEach((anim) => {
      try {
        anim.cancel();
      } catch {
        // Ignore already-cancelled animations
      }
    });
  };

  const nextFrame = (cb) => {
    const id = window.requestAnimationFrame(() => {
      rafIds.delete(id);
      if (!cleaned) cb();
    });
    rafIds.add(id);
    return id;
  };

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(holdTimer);
    clearTimeout(safetyTimer);
    rafIds.forEach((id) => window.cancelAnimationFrame(id));
    rafIds.clear();
    cancelAnimList(animations);
    if (overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
    if (activeBlindsCleanup === cleanup) {
      activeBlindsCleanup = null;
    }
  };

  activeBlindsCleanup = cleanup;

  // Fallback without WAAPI support (defensive guard for very old WebViews)
  if (typeof overlay.animate !== 'function') {
    applyOnce();
    cleanup();
    return normalized;
  }

  // Safety timeout so a backgrounded tab or interrupted promise can never strand the overlay
  safetyTimer = window.setTimeout(() => {
    applyOnce();
    cleanup();
  }, 3200);

  // Double rAF commits off-screen strips before starting animations so frame 0 never skips
  nextFrame(() => {
    nextFrame(() => {
      const enterAnims = strips.map((strip, i) =>
        track(
          strip.animate(
            [
              { transform: 'translate3d(0, 102%, 0)' },
              { transform: 'translate3d(0, 0%, 0)' },
            ],
            {
              duration: enterMs,
              delay: i * staggerMs,
              easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
              fill: 'both',
            }
          )
        )
      );

      Promise.all(enterAnims.map((a) => a.finished.catch(() => {}))).then(() => {
        if (cleaned) return;

        // Lock strips covered and cancel enter animations so nothing competes on transform
        strips.forEach((strip) => {
          strip.style.transform = 'translate3d(0, 0%, 0)';
        });
        cancelAnimList(enterAnims);

        center.classList.add('is-visible');

        // Apply the new theme while completely hidden behind the blinds
        applyOnce();

        // Let the new theme's CSS variable recalc, React sync, and paint settle before exit
        nextFrame(() => {
          nextFrame(() => {
            holdTimer = window.setTimeout(() => {
              if (cleaned) return;
              center.classList.remove('is-visible');
              nextFrame(() => {
                const exitAnims = strips.map((strip, i) =>
                  track(
                    strip.animate(
                      [
                        { transform: 'translate3d(0, 0%, 0)' },
                        { transform: 'translate3d(0, -102%, 0)' },
                      ],
                      {
                        duration: exitMs,
                        delay: i * staggerMs,
                        easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
                        fill: 'both',
                      }
                    )
                  )
                );

                Promise.all(exitAnims.map((a) => a.finished.catch(() => {}))).then(() => {
                  cleanup();
                });
              });
            }, holdMs);
          });
        });
      });
    });
  });

  return normalized;
}

export function initThemeListener() {
  if (typeof window === 'undefined') return;
  const hasSession = (() => {
    try {
      return Boolean(localStorage.getItem('simplecrm_user_session'));
    } catch {
      return false;
    }
  })();
  applyTheme(getThemeMode(), { forceLight: !hasSession && isLightOnlyPath() });

  if (systemListenerAttached || !window.matchMedia) return;
  systemListenerAttached = true;

  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (getThemeMode() !== 'system') return;
    const loggedIn = (() => {
      try {
        return Boolean(localStorage.getItem('simplecrm_user_session'));
      } catch {
        return false;
      }
    })();
    const effective = applyTheme('system', { forceLight: !loggedIn && isLightOnlyPath() });
    window.dispatchEvent(new CustomEvent('themeModeChanged', { detail: { mode: 'system', effective } }));
  };

  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
  } else if (typeof mq.addListener === 'function') {
    mq.addListener(onChange);
  }
}
