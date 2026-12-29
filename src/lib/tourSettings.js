import { Capacitor } from '@capacitor/core';

const TOUR_STORAGE_PREFIX = 'crm_onboarding_tour_v1_';
export const TOUR_DESKTOP_MIN_WIDTH = 901;

const STATUS_RANK = {
  pending: 0,
  dismissed: 1,
  completed: 2
};

function getStorageKey(userId) {
  return `${TOUR_STORAGE_PREFIX}${userId || 'anon'}`;
}

export function isTourDesktopEligible() {
  if (typeof window === 'undefined') return false;
  if (typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform()) return false;
  return window.innerWidth >= TOUR_DESKTOP_MIN_WIDTH;
}

export function getTourState(userId) {
  if (typeof window === 'undefined') {
    return { status: 'pending', updatedAt: 0 };
  }
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return { status: 'pending', updatedAt: 0 };
    const parsed = JSON.parse(raw);
    const status =
      parsed?.status === 'completed' || parsed?.status === 'dismissed'
        ? parsed.status
        : 'pending';
    const updatedAt = Number(parsed?.updatedAt) || 0;
    return { status, updatedAt };
  } catch {
    return { status: 'pending', updatedAt: 0 };
  }
}

export function saveTourState(userId, nextState) {
  if (typeof window === 'undefined' || !nextState) return null;
  const current = getTourState(userId);
  const requestedStatus =
    nextState.status === 'completed' || nextState.status === 'dismissed'
      ? nextState.status
      : 'pending';
  const currentRank = STATUS_RANK[current.status] ?? 0;
  const requestedRank = STATUS_RANK[requestedStatus] ?? 0;
  const status = requestedRank >= currentRank ? requestedStatus : current.status;
  const requestedUpdatedAt = Number(nextState.updatedAt) || Date.now();
  const normalized = {
    status,
    updatedAt: Math.max(current.updatedAt, requestedUpdatedAt)
  };
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function mergeRemoteTourState(userId, remoteTour) {
  if (!userId || !remoteTour || typeof remoteTour !== 'object') return false;
  if (remoteTour.status !== 'completed' && remoteTour.status !== 'dismissed') return false;
  const local = getTourState(userId);
  const remoteRank = STATUS_RANK[remoteTour.status] ?? 0;
  const localRank = STATUS_RANK[local.status] ?? 0;
  const remoteUpdatedAt = Number(remoteTour.updatedAt) || 0;
  if (
    remoteRank > localRank ||
    (remoteRank === localRank && remoteUpdatedAt > local.updatedAt)
  ) {
    saveTourState(userId, remoteTour);
    return true;
  }
  return false;
}

export function shouldAutoPromptTour(
  userId,
  { isConversionMode = false, isSecurityUpgradeOpen = false } = {}
) {
  if (!userId) return false;
  if (isConversionMode || isSecurityUpgradeOpen) return false;
  if (!isTourDesktopEligible()) return false;
  return getTourState(userId).status === 'pending';
}
