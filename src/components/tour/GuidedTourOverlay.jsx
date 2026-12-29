import { useEffect, useState, useCallback, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Check, X } from 'lucide-react';
import '../../styles/tour.css';

const SPOTLIGHT_PAD = 0;
const SPOTLIGHT_RADIUS = 10;
const CARD_GAP = 24;
const VIEWPORT_MARGIN = 20;
const MIN_SIDE_WIDTH = 240;
const MAX_NOTE_WIDTH = 400;

function isElementVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  return true;
}

function measureElementRect(el, flushEdge = null) {
  const r = el.getBoundingClientRect();
  if (flushEdge === 'left') {
    return {
      top: 0,
      left: 0,
      width: r.right,
      height: window.innerHeight,
      radius: 0,
      flushEdge: 'left'
    };
  }
  if (flushEdge === 'right') {
    return {
      top: r.top,
      left: r.left,
      width: window.innerWidth - r.left,
      height: window.innerHeight - r.top,
      radius: 0,
      flushEdge: 'right'
    };
  }
  const computedRadius = parseFloat(window.getComputedStyle(el).borderTopLeftRadius) || 0;
  const radius = Math.min(computedRadius, r.width / 2, r.height / 2);
  return {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    radius,
    flushEdge: null
  };
}

function computeUnionRect(rects) {
  if (!Array.isArray(rects) || rects.length === 0) return null;
  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  for (const r of rects) {
    if (r.left < minLeft) minLeft = r.left;
    if (r.top < minTop) minTop = r.top;
    if (r.left + r.width > maxRight) maxRight = r.left + r.width;
    if (r.top + r.height > maxBottom) maxBottom = r.top + r.height;
  }
  if (!Number.isFinite(minLeft) || !Number.isFinite(minTop)) return null;
  return {
    top: minTop,
    left: minLeft,
    width: Math.max(0, maxRight - minLeft),
    height: Math.max(0, maxBottom - minTop)
  };
}

function rectsOverlap(a, b, buffer = 4) {
  if (!a || !b) return false;
  return (
    a.left < b.left + b.width + buffer &&
    a.left + a.width + buffer > b.left &&
    a.top < b.top + b.height + buffer &&
    a.top + a.height + buffer > b.top
  );
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function ensureHorizontalVisibility(el) {
  if (!el || typeof window === 'undefined') return false;
  let parent = el.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = window.getComputedStyle(parent);
    const canScrollX =
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      parent.scrollWidth > parent.clientWidth + 2;
    if (canScrollX) {
      const elRect = el.getBoundingClientRect();
      const parentRect = parent.getBoundingClientRect();
      if (elRect.right > parentRect.right - 2) {
        const nextLeft = parent.scrollLeft + (elRect.right - parentRect.right) + 16;
        parent.scrollTo({ left: nextLeft, behavior: 'smooth' });
        return true;
      }
      if (elRect.left < parentRect.left + 2) {
        const nextLeft = Math.max(0, parent.scrollLeft - (parentRect.left - elRect.left) - 16);
        parent.scrollTo({ left: nextLeft, behavior: 'smooth' });
        return true;
      }
      return false;
    }
    parent = parent.parentElement;
  }
  return false;
}

function computeCardPosition(rect, targetRects, placement, cardWidth, cardHeight, vw, vh) {
  if (vw <= 768 || !rect) {
    return null; // CSS handles bottom-docked layout on mobile
  }

  const rectRight = rect.left + rect.width;
  const rectBottom = rect.top + rect.height;
  const safeTargets = Array.isArray(targetRects) && targetRects.length > 0 ? targetRects : [rect];
  const minVertHeight = Math.min(cardHeight, 150);

  const order = [placement || 'right', 'right', 'left', 'bottom', 'top'];
  const uniqueOrder = Array.from(new Set(order));

  const trySide = (side) => {
    if (side === 'right') {
      const availW = vw - rectRight - CARD_GAP - VIEWPORT_MARGIN;
      if (availW < MIN_SIDE_WIDTH) return null;
      const width = Math.min(MAX_NOTE_WIDTH, Math.floor(availW));
      const left = clamp(
        rectRight + CARD_GAP,
        VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN)
      );
      const top = clamp(
        rect.top + rect.height / 2 - cardHeight / 2,
        VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, vh - cardHeight - VIEWPORT_MARGIN)
      );
      const box = { left, top, width, height: cardHeight };
      if (!safeTargets.some((t) => rectsOverlap(box, t))) {
        return { left, top, maxWidth: width, overlapsTarget: false };
      }
      return null;
    }

    if (side === 'left') {
      const availW = rect.left - CARD_GAP - VIEWPORT_MARGIN;
      if (availW < MIN_SIDE_WIDTH) return null;
      const width = Math.min(MAX_NOTE_WIDTH, Math.floor(availW));
      const left = clamp(
        rect.left - CARD_GAP - width,
        VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN)
      );
      const top = clamp(
        rect.top + rect.height / 2 - cardHeight / 2,
        VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, vh - cardHeight - VIEWPORT_MARGIN)
      );
      const box = { left, top, width, height: cardHeight };
      if (!safeTargets.some((t) => rectsOverlap(box, t))) {
        return { left, top, maxWidth: width, overlapsTarget: false };
      }
      return null;
    }

    if (side === 'bottom') {
      const availH = vh - rectBottom - CARD_GAP - VIEWPORT_MARGIN;
      if (availH < minVertHeight) return null;
      const width = Math.min(MAX_NOTE_WIDTH, vw - VIEWPORT_MARGIN * 2);
      const preferredLeft =
        rect.width >= width
          ? rect.left + rect.width / 2 - width / 2
          : rect.left + width <= vw - VIEWPORT_MARGIN
            ? rect.left
            : rectRight - width;
      const left = clamp(
        preferredLeft,
        VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN)
      );
      const top = rectBottom + CARD_GAP;
      const box = { left, top, width, height: cardHeight };
      if (!safeTargets.some((t) => rectsOverlap(box, t))) {
        return { left, top, maxWidth: width, overlapsTarget: false };
      }
      return null;
    }

    if (side === 'top') {
      const availH = rect.top - CARD_GAP - VIEWPORT_MARGIN;
      if (availH < minVertHeight) return null;
      const width = Math.min(MAX_NOTE_WIDTH, vw - VIEWPORT_MARGIN * 2);
      const preferredLeft =
        rect.width >= width
          ? rect.left + rect.width / 2 - width / 2
          : rect.left + width <= vw - VIEWPORT_MARGIN
            ? rect.left
            : rectRight - width;
      const left = clamp(
        preferredLeft,
        VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN)
      );
      const top = Math.max(VIEWPORT_MARGIN, rect.top - CARD_GAP - cardHeight);
      const box = { left, top, width, height: cardHeight };
      if (!safeTargets.some((t) => rectsOverlap(box, t))) {
        return { left, top, maxWidth: width, overlapsTarget: false };
      }
      return null;
    }

    return null;
  };

  for (const side of uniqueOrder) {
    const res = trySide(side);
    if (res) return res;
  }

  // Fallback: pick largest open space on screen and flag overlap if unavoidable
  const spaces = [
    { side: 'right', area: Math.max(0, vw - rectRight - CARD_GAP - VIEWPORT_MARGIN) * vh },
    { side: 'left', area: Math.max(0, rect.left - CARD_GAP - VIEWPORT_MARGIN) * vh },
    { side: 'bottom', area: Math.max(0, vh - rectBottom - CARD_GAP - VIEWPORT_MARGIN) * vw },
    { side: 'top', area: Math.max(0, rect.top - CARD_GAP - VIEWPORT_MARGIN) * vw }
  ].sort((a, b) => b.area - a.area);

  const width = Math.min(MAX_NOTE_WIDTH, vw - VIEWPORT_MARGIN * 2);
  const best = spaces[0]?.side || 'right';
  let left = VIEWPORT_MARGIN;
  let top = clamp(
    rect.top + rect.height / 2 - cardHeight / 2,
    VIEWPORT_MARGIN,
    Math.max(VIEWPORT_MARGIN, vh - cardHeight - VIEWPORT_MARGIN)
  );

  if (best === 'right') {
    left = clamp(vw - width - VIEWPORT_MARGIN, VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN);
  } else if (best === 'left') {
    left = VIEWPORT_MARGIN;
  } else if (best === 'bottom') {
    left = clamp(rect.left + rect.width / 2 - width / 2, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN));
    top = clamp(vh - cardHeight - VIEWPORT_MARGIN, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, vh - cardHeight - VIEWPORT_MARGIN));
  } else if (best === 'top') {
    left = clamp(rect.left + rect.width / 2 - width / 2, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN));
    top = VIEWPORT_MARGIN;
  }

  const candidate = { left, top, width, height: cardHeight };
  const overlapsTarget = safeTargets.some((t) => rectsOverlap(candidate, t));
  return { left, top, maxWidth: width, overlapsTarget };
}

export default function GuidedTourOverlay({
  phase, // null | 'welcome' | 'intro' | 'active' | 'complete'
  steps = [],
  onStartTour,
  onIntroComplete,
  onDismissWelcome,
  onExitTour,
  onCompleteTour,
  onEnsureTab
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRects, setTargetRects] = useState([]);
  const [isTransitioning, setIsTransitioning] = useState(true);
  const [isCloseMenuOpen, setIsCloseMenuOpen] = useState(false);
  const [introExiting, setIntroExiting] = useState(false);
  const [completeExiting, setCompleteExiting] = useState(false);
  const completeExitTimerRef = useRef(null);
  const [typedChars, setTypedChars] = useState(0);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800
  }));
  const [cardSize, setCardSize] = useState({ width: 400, height: 210 });
  const cardRef = useRef(null);
  const skipDirectionRef = useRef(1);
  const switchTimerRef = useRef(null);
  const prevPhaseRef = useRef(phase);
  const onEnsureTabRef = useRef(onEnsureTab);
  const onCompleteTourRef = useRef(onCompleteTour);
  onEnsureTabRef.current = onEnsureTab;
  onCompleteTourRef.current = onCompleteTour;

  const isSpotlightPhase = phase === 'intro' || phase === 'active';
  const currentStep = isSpotlightPhase ? steps[stepIndex] || null : null;

  // Reset step index only when starting a fresh tour (never when intro -> active)
  useEffect(() => {
    if (switchTimerRef.current) {
      clearTimeout(switchTimerRef.current);
      switchTimerRef.current = null;
    }
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = phase;

    if (phase === 'intro' || (phase === 'active' && prevPhase !== 'intro')) {
      setStepIndex(0);
      setTargetRects([]);
      setIsTransitioning(true);
      setIsCloseMenuOpen(false);
      skipDirectionRef.current = 1;
    } else if (phase !== 'active') {
      setIsCloseMenuOpen(false);
    }
    return () => {
      if (switchTimerRef.current) {
        clearTimeout(switchTimerRef.current);
        switchTimerRef.current = null;
      }
    };
  }, [phase]);

  // Full-screen "demo workspace" intro sequence
  useEffect(() => {
    if (phase !== 'intro') {
      setIntroExiting(false);
      return;
    }

    const exitTimer = setTimeout(() => {
      setIntroExiting(true);
    }, 1050);

    const doneTimer = setTimeout(() => {
      onIntroComplete?.();
    }, 1370);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExitTour?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [phase, onIntroComplete, onExitTour]);

  const handleFinishExit = useCallback(() => {
    if (completeExitTimerRef.current) return;
    setCompleteExiting(true);
    completeExitTimerRef.current = setTimeout(() => {
      completeExitTimerRef.current = null;
      onExitTour?.();
    }, 280);
  }, [onExitTour]);

  useEffect(() => {
    if (phase !== 'complete') {
      setCompleteExiting(false);
      if (completeExitTimerRef.current) {
        clearTimeout(completeExitTimerRef.current);
        completeExitTimerRef.current = null;
      }
      return undefined;
    }

    const onKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        handleFinishExit();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (completeExitTimerRef.current) {
        clearTimeout(completeExitTimerRef.current);
        completeExitTimerRef.current = null;
      }
    };
  }, [phase, handleFinishExit]);

  // Smooth typewriter reveal for active step body text
  useEffect(() => {
    const fullText = currentStep?.body || '';
    if (phase !== 'active' || isTransitioning || !fullText) {
      setTypedChars(0);
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    ) {
      setTypedChars(fullText.length);
      return;
    }

    setTypedChars(0);
    let idx = 0;
    const timer = setInterval(() => {
      idx += 2;
      if (idx >= fullText.length) {
        setTypedChars(fullText.length);
        clearInterval(timer);
      } else {
        setTypedChars(idx);
      }
    }, 18);

    return () => clearInterval(timer);
  }, [phase, isTransitioning, stepIndex, currentStep?.body]);

  useEffect(() => {
    setIsCloseMenuOpen(false);
  }, [stepIndex]);

  // Measure tooltip card dimensions
  useLayoutEffect(() => {
    if (!isSpotlightPhase || !cardRef.current) return;
    const r = cardRef.current.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      setCardSize((prev) =>
        Math.abs(prev.width - r.width) > 2 || Math.abs(prev.height - r.height) > 2
          ? { width: r.width, height: r.height }
          : prev
      );
    }
  }, [isSpotlightPhase, stepIndex, isCloseMenuOpen, currentStep?.title, currentStep?.body, targetRects]);

  // Notify views (e.g. LeadsView demo modal) when the active tour step changes
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.dispatchEvent(
      new CustomEvent('crm-tour-step-change', {
        detail: {
          stepId: isSpotlightPhase && currentStep ? currentStep.id : null,
          active: isSpotlightPhase
        }
      })
    );
    return undefined;
  }, [isSpotlightPhase, currentStep?.id]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('crm-tour-step-change', {
            detail: { stepId: null, active: false }
          })
        );
      }
    };
  }, []);

  // Ensure tab matches step and track target spotlight rect (pre-measured during intro)
  useEffect(() => {
    if (!isSpotlightPhase) {
      setTargetRects([]);
      return;
    }
    if (!currentStep) {
      if (phase === 'active') onCompleteTourRef.current?.();
      return;
    }

    if (currentStep.tab && typeof onEnsureTabRef.current === 'function') {
      onEnsureTabRef.current(currentStep.tab, currentStep.subTab);
    }

    let cancelled = false;
    let scrollTimer = null;
    let settleTimer = null;
    let fadeRaf = null;
    let resizeObserver = null;

    setIsTransitioning(true);

    const findContainer = () => {
      const matches = document.querySelectorAll(`[data-tour="${currentStep.target}"]`);
      for (const el of matches) {
        if (isElementVisible(el)) return el;
      }
      return matches[0] || null;
    };

    const findTargetElements = (container) => {
      if (!container) return [];
      if (currentStep.itemSelector) {
        const items = Array.from(container.querySelectorAll(currentStep.itemSelector)).filter(isElementVisible);
        if (items.length > 0) return items;
      }
      return isElementVisible(container) ? [container] : [];
    };

    const updateRect = () => {
      if (cancelled) return;
      const container = findContainer();
      const elements = findTargetElements(container);
      if (elements.length > 0) {
        const flushEdge = currentStep.itemSelector ? null : (currentStep.flushEdge || null);
        setTargetRects(elements.map((el) => measureElementRect(el, flushEdge)));
      }
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };

    const runMeasure = () => {
      if (cancelled) return;
      const el = findContainer();
      if (!isElementVisible(el)) {
        // Skip hidden/unrendered step cleanly
        const dir = skipDirectionRef.current || 1;
        const nextIdx = stepIndex + dir;
        if (nextIdx >= 0 && nextIdx < steps.length) {
          setStepIndex(nextIdx);
        } else if (dir > 0 && phase === 'active') {
          onCompleteTourRef.current?.();
        } else {
          setStepIndex(0);
        }
        return;
      }

      const didScrollX = ensureHorizontalVisibility(el);

      if (
        !String(currentStep.target || '').startsWith('nav-tab-') &&
        !String(currentStep.target || '').startsWith('settings-tab-') &&
        !String(currentStep.target || '').startsWith('admin-tab-') &&
        !String(currentStep.target || '').startsWith('header-') &&
        currentStep.target !== 'ai-orb' &&
        currentStep.target !== 'nav-sidebar' &&
        currentStep.target !== 'settings-subnav' &&
        currentStep.target !== 'admin-subnav' &&
        currentStep.target !== 'admin-users-header' &&
        currentStep.target !== 'admin-users-list' &&
        currentStep.target !== 'admin-import-steps' &&
        currentStep.target !== 'admin-integrations-sidebar' &&
        currentStep.target !== 'admin-meta-preview' &&
        currentStep.target !== 'admin-whatsapp-preview' &&
        currentStep.target !== 'admin-email-preview' &&
        currentStep.target !== 'admin-pipelines-list' &&
        currentStep.target !== 'admin-pipe-config-nav' &&
        currentStep.target !== 'admin-pipe-stages' &&
        currentStep.target !== 'admin-pipe-fields' &&
        currentStep.target !== 'admin-pipe-distribution' &&
        currentStep.target !== 'admin-pipe-automations' &&
        currentStep.target !== 'admin-backups-header' &&
        currentStep.target !== 'admin-backups-list' &&
        currentStep.target !== 'billing-plan-card' &&
        currentStep.target !== 'settings-general-appearance' &&
        currentStep.target !== 'settings-profile-id' &&
        currentStep.target !== 'settings-templates-panel' &&
        currentStep.target !== 'settings-reports-controls' &&
        currentStep.target !== 'settings-security-panel' &&
        currentStep.target !== 'settings-recycle-panel' &&
        currentStep.target !== 'cal-grid' &&
        currentStep.target !== 'cal-agenda' &&
        currentStep.target !== 'leads-pipeline-switcher' &&
        currentStep.target !== 'leads-toolbar' &&
        currentStep.target !== 'leads-owner-filter' &&
        currentStep.target !== 'leads-search' &&
        currentStep.target !== 'leads-date-filter' &&
        currentStep.target !== 'leads-export' &&
        currentStep.target !== 'leads-add-btn' &&
        currentStep.target !== 'leads-first-column' &&
        currentStep.target !== 'leads-first-card' &&
        currentStep.target !== 'leads-card-stage' &&
        currentStep.target !== 'leads-detail-modal' &&
        currentStep.target !== 'followups-toolbar' &&
        currentStep.target !== 'followups-owner-filter' &&
        currentStep.target !== 'followups-search' &&
        currentStep.target !== 'followups-add-btn' &&
        !String(currentStep.target || '').startsWith('followups-col-') &&
        currentStep.target !== 'followups-first-card' &&
        currentStep.target !== 'followups-card-actions' &&
        currentStep.target !== 'messages-toolbar' &&
        currentStep.target !== 'messages-channel-switcher' &&
        currentStep.target !== 'messages-toolbar-filters' &&
        currentStep.target !== 'messages-list' &&
        currentStep.target !== 'messages-thread' &&
        currentStep.target !== 'todos-toolbar' &&
        currentStep.target !== 'todos-search' &&
        currentStep.target !== 'todos-add-btn' &&
        currentStep.target !== 'todos-quick-add' &&
        currentStep.target !== 'todos-first-column' &&
        currentStep.target !== 'todos-first-card' &&
        currentStep.target !== 'analytics-kpis'
      ) {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: currentStep.scrollBlock || 'center', inline: 'nearest' });
        } catch {
          el.scrollIntoView();
        }
      }

      if (didScrollX) {
        scrollTimer = setTimeout(() => {
          if (cancelled) return;
          updateRect();
          setIsTransitioning(false);
        }, 280);
        settleTimer = setTimeout(updateRect, 450);
      } else {
        updateRect();
        fadeRaf = requestAnimationFrame(() => {
          if (!cancelled) setIsTransitioning(false);
        });
        scrollTimer = setTimeout(updateRect, 320);
      }

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(updateRect);
        resizeObserver.observe(el);
        for (const itemEl of findTargetElements(el)) {
          if (itemEl !== el) resizeObserver.observe(itemEl);
        }
      }
    };

    const immediateEl = findContainer();
    let mountTimer = null;
    if (isElementVisible(immediateEl)) {
      fadeRaf = requestAnimationFrame(runMeasure);
    } else {
      let attempts = 0;
      const maxAttempts = 10;
      const pollForTarget = () => {
        if (cancelled) return;
        const candidate = findContainer();
        attempts += 1;
        if (isElementVisible(candidate) || attempts >= maxAttempts) {
          runMeasure();
          return;
        }
        mountTimer = setTimeout(pollForTarget, 60);
      };
      mountTimer = setTimeout(pollForTarget, 60);
    }

    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);

    return () => {
      cancelled = true;
      if (mountTimer) clearTimeout(mountTimer);
      if (scrollTimer) clearTimeout(scrollTimer);
      if (settleTimer) clearTimeout(settleTimer);
      if (fadeRaf) cancelAnimationFrame(fadeRaf);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [isSpotlightPhase, phase, currentStep, stepIndex, steps.length]);

  const transitionToStep = useCallback(
    (action) => {
      if (switchTimerRef.current) return;
      setIsTransitioning(true);
      switchTimerRef.current = setTimeout(() => {
        switchTimerRef.current = null;
        action();
      }, 160);
    },
    []
  );

  const handleNext = useCallback(() => {
    skipDirectionRef.current = 1;
    transitionToStep(() => {
      if (stepIndex + 1 < steps.length) {
        setStepIndex((i) => i + 1);
      } else {
        onCompleteTour?.();
      }
    });
  }, [stepIndex, steps.length, onCompleteTour, transitionToStep]);

  const handleBack = useCallback(() => {
    skipDirectionRef.current = -1;
    if (stepIndex > 0) {
      transitionToStep(() => {
        setStepIndex((i) => i - 1);
      });
    }
  }, [stepIndex, transitionToStep]);

  const nextSectionIndex = currentStep
    ? steps.findIndex((s, i) => i > stepIndex && s.section !== currentStep.section)
    : -1;
  const nextSectionLabel = nextSectionIndex >= 0 ? steps[nextSectionIndex]?.section : null;

  const handleSkipSection = useCallback(() => {
    if (nextSectionIndex < 0) return;
    setIsCloseMenuOpen(false);
    skipDirectionRef.current = 1;
    transitionToStep(() => {
      setStepIndex(nextSectionIndex);
    });
  }, [nextSectionIndex, transitionToStep]);

  // Keyboard shortcuts during welcome screen
  useEffect(() => {
    if (phase !== 'welcome') return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onStartTour?.();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onDismissWelcome?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, onStartTour, onDismissWelcome]);

  // Keyboard shortcuts during active tour
  useEffect(() => {
    if (phase !== 'active') return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsCloseMenuOpen((prev) => !prev);
      } else if (isCloseMenuOpen) {
        return;
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, isCloseMenuOpen, handleNext, handleBack]);

  if (!phase || typeof document === 'undefined') return null;

  if (phase === 'welcome') {
    return createPortal(
      <div
        className="tour-complete-screen"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-welcome-title"
      >
        <div className="tour-editorial-shell">
          <h2 id="tour-welcome-title" className="tour-editorial-title">
            Welcome to simplecrm
          </h2>
          <div className="tour-editorial-actions">
            <button type="button" className="tour-editorial-btn-primary" onClick={onStartTour}>
              <span>Start Tour</span>
              <ChevronRight size={17} strokeWidth={2} />
            </button>
            <button type="button" className="tour-editorial-btn-secondary" onClick={onDismissWelcome}>
              Skip for now
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  if (phase === 'complete') {
    return createPortal(
      <div
        className={`tour-complete-screen ${completeExiting ? 'is-exiting' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-complete-title"
      >
        <div className="tour-editorial-shell">
          <h2 id="tour-complete-title" className="tour-editorial-title">
            You&apos;re all set
          </h2>
          <div className="tour-editorial-actions">
            <button type="button" className="tour-editorial-btn-primary" onClick={handleFinishExit}>
              <span>Enter Workspace</span>
              <ChevronRight size={17} strokeWidth={2} />
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  if (!currentStep) return null;

  const anchorRect = computeUnionRect(targetRects);
  const isMobile = viewport.width <= 768;
  const mobilePlaceTop =
    isMobile &&
    anchorRect &&
    anchorRect.top + anchorRect.height / 2 > viewport.height / 2;

  const cardPos = computeCardPosition(
    anchorRect,
    targetRects,
    currentStep.placement,
    cardSize.width,
    cardSize.height,
    viewport.width,
    viewport.height
  );

  const mobileNoteBox =
    isMobile && anchorRect
      ? {
          left: 20,
          width: Math.max(0, viewport.width - 40),
          top: mobilePlaceTop ? 64 : viewport.height - 28 - cardSize.height,
          height: cardSize.height
        }
      : null;

  const isOverSpotlight = isMobile
    ? Boolean(mobileNoteBox && targetRects.some((r) => rectsOverlap(mobileNoteBox, r)))
    : Boolean(cardPos?.overlapsTarget);

  const isLastStep = stepIndex === steps.length - 1;

  return createPortal(
    <div className="tour-overlay-root" role="dialog" aria-modal="true" aria-labelledby="tour-step-title">
      {/* Dimmed SVG Spotlight Mask (blocks background clicks) */}
      <svg
        className="tour-spotlight-svg"
        width={viewport.width}
        height={viewport.height}
        viewBox={`0 0 ${viewport.width} ${viewport.height}`}
        aria-hidden="true"
      >
        <defs>
          <mask id="crm-tour-spotlight-mask">
            <rect x="0" y="0" width={viewport.width} height={viewport.height} fill="white" />
            {targetRects.map((rect, idx) => (
              <rect
                key={`cutout-${idx}`}
                className={`tour-spotlight-cutout ${isTransitioning ? 'is-fading' : ''}`}
                x={rect.left}
                y={rect.top}
                width={rect.width}
                height={rect.height}
                rx={rect.radius ?? SPOTLIGHT_RADIUS}
                ry={rect.radius ?? SPOTLIGHT_RADIUS}
                fill="black"
              />
            ))}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={viewport.width}
          height={viewport.height}
          fill="rgba(9, 9, 11, 0.88)"
          mask="url(#crm-tour-spotlight-mask)"
        />
      </svg>

      {/* Crisp Highlight Ring / Flush Vertical Bar */}
      {targetRects.map((rect, idx) => (
        <div
          key={`ring-${idx}`}
          className={`tour-spotlight-ring ${
            rect.flushEdge === 'left'
              ? 'is-flush-left'
              : rect.flushEdge === 'right'
                ? 'is-flush-right'
                : ''
          } ${isTransitioning ? 'is-fading' : ''}`}
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            borderRadius: rect.radius ?? SPOTLIGHT_RADIUS
          }}
          aria-hidden="true"
        />
      ))}

      {/* Direct-on-canvas Explanatory Text (only rendered once positioned, never flashes at top-left) */}
      {anchorRect && (isMobile || cardPos) && (
        <div
          ref={cardRef}
          className={`tour-canvas-note ${isMobile ? 'is-mobile' : ''} ${mobilePlaceTop ? 'is-mobile-top' : ''} ${isOverSpotlight ? 'is-over-spotlight' : ''} ${isTransitioning ? 'is-fading' : ''}`}
          style={
            !isMobile && cardPos
              ? { top: cardPos.top, left: cardPos.left, width: cardPos.maxWidth }
              : undefined
          }
        >
          {isCloseMenuOpen ? (
            <>
              <div className="tour-canvas-head">
                <h3 id="tour-step-title" className="tour-canvas-title">
                  Skip or exit?
                </h3>
              </div>
              <p className="tour-canvas-body" style={{ marginBottom: 22 }}>
                {nextSectionLabel
                  ? `Skip ${currentStep.section} to jump straight to ${nextSectionLabel}, or exit the demo workspace.`
                  : 'Exit the demo workspace and return to your CRM.'}
              </p>
              <div className="tour-canvas-close-actions">
                {nextSectionIndex >= 0 && (
                  <button type="button" className="tour-canvas-btn-primary" onClick={handleSkipSection}>
                    Skip Section
                  </button>
                )}
                <button
                  type="button"
                  className="tour-canvas-btn-danger"
                  onClick={() => {
                    setIsCloseMenuOpen(false);
                    onExitTour?.();
                  }}
                >
                  Exit Tour
                </button>
                <button
                  type="button"
                  className="tour-canvas-btn-ghost"
                  onClick={() => setIsCloseMenuOpen(false)}
                >
                  Continue
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="tour-canvas-head">
                <h3 id="tour-step-title" className="tour-canvas-title">
                  {currentStep.title}
                </h3>
                <button
                  type="button"
                  className="tour-canvas-close-btn"
                  onClick={() => setIsCloseMenuOpen(true)}
                  aria-label="Tour options"
                  title="Skip section or exit tour (Esc)"
                >
                  <X size={20} strokeWidth={1.8} />
                </button>
              </div>
              <div className="tour-canvas-body-wrap">
                <p className="tour-canvas-body tour-canvas-body-ghost" aria-hidden="true">
                  {currentStep.body}
                </p>
                <p className="tour-canvas-body tour-canvas-body-live">
                  {(currentStep.body || '').slice(0, typedChars)}
                  {typedChars < (currentStep.body || '').length && (
                    <span className="tour-type-caret" aria-hidden="true" />
                  )}
                </p>
              </div>

              <div className="tour-canvas-actions">
                {stepIndex > 0 && (
                  <button type="button" className="tour-canvas-btn-ghost" onClick={handleBack}>
                    <ChevronLeft size={15} strokeWidth={2} />
                    <span>Back</span>
                  </button>
                )}
                <button type="button" className="tour-canvas-btn-primary" onClick={handleNext}>
                  <span>{isLastStep ? 'Finish' : 'Next'}</span>
                  {isLastStep ? <Check size={15} strokeWidth={2.2} /> : <ChevronRight size={15} strokeWidth={2} />}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Full-screen "demo workspace" intro cross-fading cleanly into pre-positioned Step 1 */}
      {phase === 'intro' && (
        <div
          className={`tour-intro-screen ${introExiting ? 'is-exiting' : ''}`}
          role="status"
          aria-live="polite"
        >
          <div className="tour-intro-center">
            <div className="tour-intro-title">
              <span className="tour-intro-title-main">demo</span>
              <span className="tour-intro-title-accent">workspace</span>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
