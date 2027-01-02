export const SAVED_ACCOUNTS_KEY = 'simplecrm_saved_accounts_v1';
const MAX_SAVED_ACCOUNTS = 10;

function emitAccountsChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event('crm-accounts-changed'));
  }
}

function normalizeEntry(raw) {
  if (!raw || !raw.userId || !raw.email) return null;
  return {
    userId: String(raw.userId),
    email: String(raw.email).trim().toLowerCase(),
    name: String(raw.name || raw.user?.name || '').trim(),
    role: String(raw.role || raw.user?.role || '').trim(),
    companyId: raw.companyId ? String(raw.companyId) : (raw.company?.id ? String(raw.company.id) : null),
    companyName: String(raw.companyName || raw.company?.name || '').trim(),
    user: raw.user && typeof raw.user === 'object' ? raw.user : null,
    company: raw.company && typeof raw.company === 'object' ? raw.company : null,
    session:
      raw.session?.access_token && raw.session?.refresh_token
        ? {
            access_token: String(raw.session.access_token),
            refresh_token: String(raw.session.refresh_token)
          }
        : null,
    lastUsedAt: Number(raw.lastUsedAt) || 0
  };
}

function writeRawAccounts(list) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Returns all saved accounts from localStorage sorted by most recently used.
 */
export function getSavedAccounts() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeEntry)
      .filter(Boolean)
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  } catch {
    return [];
  }
}

/**
 * Upserts a signed-in account (preserving existing session/company when omitted in partial updates).
 */
export function upsertSavedAccount({ user, company = null, session = null }) {
  if (!user?.id || !user?.email) return getSavedAccounts();

  const userId = String(user.id);
  const current = getSavedAccounts();
  const existing = current.find((entry) => entry.userId === userId) || null;

  const mergedCompany =
    company && company.id
      ? (existing?.company?.id === company.id
          ? { ...existing.company, ...company }
          : company)
      : (existing?.company || null);

  const mergedSession =
    session?.access_token && session?.refresh_token
      ? {
          access_token: String(session.access_token),
          refresh_token: String(session.refresh_token)
        }
      : (existing?.session || null);

  const mergedUser = existing?.user ? { ...existing.user, ...user } : user;

  const nextEntry = {
    userId,
    email: String(user.email).trim().toLowerCase(),
    name: String(mergedUser.name || existing?.name || '').trim(),
    role: String(mergedUser.role || existing?.role || '').trim(),
    companyId: mergedCompany?.id ? String(mergedCompany.id) : (mergedUser.company_id ? String(mergedUser.company_id) : existing?.companyId || null),
    companyName: String(mergedCompany?.name || existing?.companyName || '').trim(),
    user: mergedUser,
    company: mergedCompany,
    session: mergedSession,
    lastUsedAt: Date.now()
  };

  const nextList = [nextEntry, ...current.filter((entry) => entry.userId !== userId)].slice(
    0,
    MAX_SAVED_ACCOUNTS
  );

  writeRawAccounts(nextList);
  emitAccountsChanged();
  return nextList;
}

/**
 * Silently updates stored rotating tokens for an existing account without reordering lastUsedAt.
 */
export function updateSavedAccountSession(userId, session) {
  if (!userId || !session?.access_token || !session?.refresh_token) return;
  const targetId = String(userId);
  const current = getSavedAccounts();
  const idx = current.findIndex((entry) => entry.userId === targetId);
  if (idx === -1) return;

  const existing = current[idx];
  if (
    existing.session?.access_token === session.access_token &&
    existing.session?.refresh_token === session.refresh_token
  ) {
    return;
  }

  const nextList = current.slice();
  nextList[idx] = {
    ...existing,
    session: {
      access_token: String(session.access_token),
      refresh_token: String(session.refresh_token)
    }
  };
  writeRawAccounts(nextList);
}

/**
 * Removes a saved account from this device.
 */
export function removeSavedAccount(userId) {
  const targetId = String(userId || '');
  if (!targetId) return getSavedAccounts();
  const nextList = getSavedAccounts().filter((entry) => entry.userId !== targetId);
  writeRawAccounts(nextList);
  emitAccountsChanged();
  return nextList;
}
