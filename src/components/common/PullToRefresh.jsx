import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RefreshCw, ArrowDown } from 'lucide-react';
import { haptic } from '../../lib/haptics';

const THRESHOLD_PX = 68;
const MAX_PULL_PX = 104;

function isInsideBlockedOverlay(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(
    target.closest(
      '.lead-modal-backdrop, .lead-properties-modal, .leads-mobile-drawer, .notif-drawer, .notif-backdrop, .messages-modal-backdrop, .messages-drawer, .mobile-more-sheet, .crm-ai-command-modal, [role="dialog"], input, textarea, select'
    )
  );
}

function isScrollableAncestorScrolled(target) {
  let el = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollTop > 1) return true;
    const style = window.getComputedStyle(el);
    const overflowY = style?.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2 && el.scrollTop > 1) {
      return true;
    }
    el = el.parentElement;
  }
  return (window.scrollY || document.documentElement.scrollTop || 0) > 1;
}

export default function PullToRefresh({ onRefresh }) {
  const [pullDistance, setPullDistance] = useState(0);
  const [status, setStatus] = useState('idle'); // 'idle' | 'pulling' | 'ready' | 'refreshing'
  const gestureRef = useRef({
    active: false,
    locked: null, // null | 'vertical' | 'horizontal'
    startX: 0,
    startY: 0,
    didVibrate: false
  });
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    const isMobileEnv = () =>
      Capacitor.isNativePlatform() ||
      (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 900px)')?.matches);

    const handleTouchStart = (e) => {
      if (status === 'refreshing') return;
      if (!isMobileEnv()) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (isInsideBlockedOverlay(e.target)) return;
      if (isScrollableAncestorScrolled(e.target)) return;

      gestureRef.current = {
        active: true,
        locked: null,
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        didVibrate: false
      };
    };

    const handleTouchMove = (e) => {
      const g = gestureRef.current;
      if (!g.active || !e.touches || e.touches.length !== 1) return;

      const dx = e.touches[0].clientX - g.startX;
      const dy = e.touches[0].clientY - g.startY;

      if (!g.locked) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (dy > 0 && dy > Math.abs(dx) * 1.35) {
          if (isScrollableAncestorScrolled(e.target)) {
            g.active = false;
            return;
          }
          g.locked = 'vertical';
        } else {
          g.locked = 'horizontal';
          g.active = false;
          return;
        }
      }

      if (g.locked !== 'vertical') return;
      if (dy <= 0) {
        setPullDistance(0);
        setStatus('idle');
        return;
      }

      // Rubber-band damping for natural iOS/Android pull feel
      const damped = Math.min(MAX_PULL_PX, Math.round(dy * 0.48));
      setPullDistance(damped);

      if (damped >= THRESHOLD_PX) {
        setStatus('ready');
        if (!g.didVibrate) {
          g.didVibrate = true;
          haptic.light();
        }
      } else {
        setStatus('pulling');
        g.didVibrate = false;
      }
    };

    const finishGesture = async () => {
      const g = gestureRef.current;
      if (!g.active) return;
      const shouldRefresh = g.locked === 'vertical' && g.didVibrate;
      gestureRef.current = { active: false, locked: null, startX: 0, startY: 0, didVibrate: false };

      if (!shouldRefresh) {
        setPullDistance(0);
        setStatus('idle');
        return;
      }

      setStatus('refreshing');
      setPullDistance(58);
      haptic.selection();

      const minDelay = new Promise((resolve) => setTimeout(resolve, 650));
      try {
        window.dispatchEvent(new CustomEvent('crm-pull-refresh'));
        const task = typeof onRefreshRef.current === 'function' ? Promise.resolve(onRefreshRef.current()) : Promise.resolve();
        await Promise.all([task.catch(() => {}), minDelay]);
      } finally {
        setPullDistance(0);
        setStatus('idle');
      }
    };

    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchmove', handleTouchMove, { passive: true });
    document.addEventListener('touchend', finishGesture, { passive: true });
    document.addEventListener('touchcancel', finishGesture, { passive: true });

    return () => {
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', finishGesture);
      document.removeEventListener('touchcancel', finishGesture);
    };
  }, [status]);

  const visible = pullDistance > 6 || status === 'refreshing';
  if (!visible) return null;

  const progress = Math.min(1, pullDistance / THRESHOLD_PX);

  return (
    <div
      className={`crm-ptr-indicator ${status === 'refreshing' ? 'is-refreshing' : ''} ${status === 'ready' ? 'is-ready' : ''}`}
      style={{
        transform: `translate3d(-50%, ${Math.max(8, pullDistance - 10)}px, 0)`,
        opacity: status === 'refreshing' ? 1 : Math.min(1, progress * 1.15)
      }}
      aria-live="polite"
    >
      <div className="crm-ptr-pill">
        {status === 'refreshing' ? (
          <RefreshCw size={14} strokeWidth={2.3} className="crm-ptr-spinner" />
        ) : (
          <ArrowDown
            size={14}
            strokeWidth={2.3}
            className="crm-ptr-arrow"
            style={{
              transform: `rotate(${status === 'ready' ? 180 : Math.round(progress * 120)}deg)`
            }}
          />
        )}
        <span>
          {status === 'refreshing'
            ? 'Refreshing...'
            : status === 'ready'
              ? 'Release to refresh'
              : 'Pull to refresh'}
        </span>
      </div>
    </div>
  );
}
