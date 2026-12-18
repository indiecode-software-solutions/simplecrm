const STORAGE_KEY = 'crm_reduced_animations';

export function getReducedAnimations() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function applyReducedAnimationsClass(enabled = getReducedAnimations()) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (enabled) {
    root.classList.add('reduced-animations');
    root.setAttribute('data-reduced-motion', 'true');
  } else {
    root.classList.remove('reduced-animations');
    root.removeAttribute('data-reduced-motion');
  }
}

export function saveReducedAnimations(enabled) {
  const normalized = Boolean(enabled);
  try {
    localStorage.setItem(STORAGE_KEY, normalized ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
  applyReducedAnimationsClass(normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('reducedAnimationsChanged', { detail: normalized }));
  }
  return normalized;
}

export function isReducedMotionActive() {
  if (getReducedAnimations()) return true;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
    return true;
  }
  return false;
}
