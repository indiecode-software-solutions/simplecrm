/**
 * Meta (Facebook) JavaScript SDK & Graph API Helper
 */

import { supabase } from './supabase';
import { getActiveCompanyId, readTenantString } from './tenant';

const DEFAULT_APP_ID = import.meta.env.VITE_META_APP_ID || '977193864751819';
const API_VERSION = 'v20.0';
const OAUTH_BROKER_ORIGIN = import.meta.env.VITE_META_OAUTH_ORIGIN || 'https://crm.indiecode.in';

const getOAuthBrokerOrigin = () => {
  if (import.meta.env.VITE_META_OAUTH_ORIGIN) {
    return import.meta.env.VITE_META_OAUTH_ORIGIN;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = (window.location.hostname || '').toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'simplecrm.capoasis.com'
    ) {
      return window.location.origin;
    }
  }
  return OAUTH_BROKER_ORIGIN;
};

const openMetaOAuthPopup = ({ appId = DEFAULT_APP_ID, scope, forceReauth = false, authType = '' }) => {
  return new Promise((resolve, reject) => {
    const brokerOrigin = getOAuthBrokerOrigin();
    const redirectUri = `${brokerOrigin}/meta-oauth-callback.html`;
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const state = btoa(JSON.stringify({ origin: window.location.origin, nonce }));
    const effectiveAuthType = authType || (forceReauth ? 'reauthorize' : '');

    const authUrl =
      `https://www.facebook.com/${API_VERSION}/dialog/oauth` +
      `?client_id=${encodeURIComponent(appId || DEFAULT_APP_ID)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&response_type=token` +
      `&scope=${encodeURIComponent(scope)}` +
      `&state=${encodeURIComponent(state)}` +
      (effectiveAuthType ? `&auth_type=${encodeURIComponent(effectiveAuthType)}` : '');

    const width = 600;
    const height = 700;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));

    const popup = window.open(
      authUrl,
      'meta_oauth_popup',
      `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
    );

    if (!popup) {
      reject(new Error('Popup blocked. Please allow popups for this site and try again.'));
      return;
    }

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(closeTimer);
    };

    const onMessage = (event) => {
      if (event.origin !== brokerOrigin) return;
      const data = event.data;
      if (!data || data.type !== 'META_OAUTH_RESULT' || data.nonce !== nonce) return;
      settled = true;
      cleanup();
      if (data.accessToken) {
        resolve({ accessToken: data.accessToken, expiresIn: data.expiresIn });
      } else {
        reject(new Error(data.errorDescription || data.error || 'Facebook login was cancelled.'));
      }
    };

    const closeTimer = setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error('Facebook login was cancelled.'));
      }
    }, 400);

    window.addEventListener('message', onMessage);
  });
};

let isSdkLoading = false;
let sdkPromise = null;

export const loadMetaSdk = (appId = DEFAULT_APP_ID) => {
  if (window.FB) {
    return Promise.resolve(window.FB);
  }

  if (sdkPromise) {
    return sdkPromise;
  }

  sdkPromise = new Promise((resolve, reject) => {
    window.fbAsyncInit = function () {
      window.FB.init({
        appId: appId || DEFAULT_APP_ID,
        cookie: true,
        xfbml: true,
        version: API_VERSION
      });
      resolve(window.FB);
    };

    if (document.getElementById('facebook-jssdk')) {
      return;
    }

    const js = document.createElement('script');
    js.id = 'facebook-jssdk';
    js.src = 'https://connect.facebook.net/en_US/sdk.js';
    js.async = true;
    js.defer = true;
    js.onerror = (err) => reject(new Error('Failed to load Facebook SDK. Check your internet or ad-blocker.'));
    document.body.appendChild(js);
  });

  return sdkPromise;
};

/**
 * Trigger Facebook Login for Business dialog requesting lead retrieval permissions.
 * Uses central OAuth redirect broker so white-labeled custom domains work without per-domain Meta whitelist.
 */
export const loginWithMeta = async (appId = DEFAULT_APP_ID, { rerequest = false } = {}) => {
  return openMetaOAuthPopup({
    appId,
    scope: 'pages_show_list,pages_read_engagement,pages_manage_ads,leads_retrieval,pages_manage_metadata,ads_read',
    authType: rerequest ? 'rerequest' : ''
  });
};

/**
 * Resolve a fresh Page access token from a User access token
 */
const resolveFreshPageTokenFromUser = async (pageId, userAccessToken) => {
  if (!pageId || !userAccessToken) return '';
  try {
    const res = await fetch(
      `https://graph.facebook.com/${API_VERSION}/${encodeURIComponent(pageId)}?fields=access_token&access_token=${encodeURIComponent(userAccessToken.trim())}`
    );
    const data = await res.json();
    return data?.access_token ? String(data.access_token).trim() : '';
  } catch {
    return '';
  }
};

/**
 * Discover Facebook Pages granted to this token server-side via debug_token granular_scopes
 * and lightweight /me/accounts (catches Business Portfolio Pages omitted by client /me/accounts).
 */
const discoverFacebookPagesViaServer = async (userAccessToken, appId = DEFAULT_APP_ID) => {
  if (!userAccessToken) return [];
  try {
    const { data, error } = await supabase.functions.invoke('meta-webhook', {
      body: {
        action: 'discover_facebook_pages',
        access_token: userAccessToken,
        app_id: appId || DEFAULT_APP_ID
      }
    });
    if (error || !Array.isArray(data?.pages)) {
      return [];
    }
    return data.pages;
  } catch (err) {
    console.warn('Server Facebook Pages discovery skipped:', err);
    return [];
  }
};

/**
 * Fetch Pages promoted by each Ad Account (using ads_read).
 * Also returns a map of adAccountId -> promoted Page IDs so the UI can sync the dropdowns.
 */
export const fetchAdAccountPromotedPages = async (adAccounts = [], userAccessToken) => {
  const adAccountPageIds = {};
  const pagesById = new Map();
  if (!userAccessToken || !Array.isArray(adAccounts) || adAccounts.length === 0) {
    return { pages: [], adAccountPageIds };
  }

  const targets = adAccounts.slice(0, 25);
  await Promise.allSettled(
    targets.map(async (acc) => {
      const rawId = String(acc?.account_id || acc?.id || '').replace(/^act_/, '').trim();
      if (!rawId) return;

      const tryFields = async (fields) => {
        const res = await fetch(
          `https://graph.facebook.com/${API_VERSION}/act_${encodeURIComponent(rawId)}/promote_pages?fields=${fields}&limit=100&access_token=${encodeURIComponent(userAccessToken)}`
        );
        return res.json().catch(() => ({}));
      };

      let data = await tryFields('id,name,access_token,category');
      if (data?.error) {
        data = await tryFields('id,name,category');
      }

      if (Array.isArray(data?.data) && data.data.length > 0) {
        const ids = [];
        data.data.forEach((page) => {
          const pid = String(page?.id || '').trim();
          if (!pid) return;
          ids.push(pid);
          const existing = pagesById.get(pid);
          const hasBetterToken =
            page.access_token && page.access_token !== userAccessToken;
          if (!existing || (hasBetterToken && (!existing.access_token || existing.access_token === userAccessToken))) {
            pagesById.set(pid, {
              ...existing,
              ...page,
              id: pid
            });
          }
        });
        if (ids.length > 0) {
          adAccountPageIds[rawId] = Array.from(new Set(ids));
        }
      }
    })
  );

  return {
    pages: Array.from(pagesById.values()),
    adAccountPageIds
  };
};

/**
 * Fetch Facebook Pages managed by the authenticated user from all available Meta discovery paths:
 * 1) /me/accounts (paginated)
 * 2) /me/businesses owned_pages & client_pages
 * 3) Server-side debug_token granular_scopes + lightweight /me/accounts
 * 4) Ad account promote_pages (via extraPages or adAccounts)
 */
export const fetchUserPages = async (
  userAccessToken,
  { appId = DEFAULT_APP_ID, adAccounts = [], extraPages = null } = {}
) => {
  const pagesById = new Map();
  let accountsError = null;

  const mergePage = (page) => {
    if (!page?.id) return;
    const id = String(page.id);
    const existing = pagesById.get(id);
    const incomingToken = page.access_token && page.access_token !== userAccessToken ? page.access_token : '';
    const existingToken = existing?.access_token && existing.access_token !== userAccessToken ? existing.access_token : '';
    if (!existing) {
      pagesById.set(id, {
        ...page,
        id,
        access_token: incomingToken || ''
      });
      return;
    }
    pagesById.set(id, {
      ...existing,
      ...page,
      id,
      name: existing.name || page.name,
      category: existing.category || page.category || '',
      access_token: existingToken || incomingToken || ''
    });
  };

  let url = `https://graph.facebook.com/${API_VERSION}/me/accounts?fields=id,name,access_token,category&limit=100&access_token=${encodeURIComponent(userAccessToken)}`;
  while (url && pagesById.size < 500) {
    const res = await fetch(url);
    const data = await res.json();
    if (data.error) {
      accountsError = new Error(data.error.message || 'Failed to fetch Facebook Pages.');
      break;
    }
    if (Array.isArray(data.data)) {
      data.data.forEach(mergePage);
    }
    url = data.paging?.next || null;
  }

  // Run Business Portfolio, Server debug_token, and promote_pages discovery in parallel
  const [bizResSettled, serverPagesSettled, promotedSettled] = await Promise.allSettled([
    (async () => {
      const bizRes = await fetch(
        `https://graph.facebook.com/${API_VERSION}/me/businesses?fields=id,name,owned_pages{id,name,access_token,category},client_pages{id,name,access_token,category}&limit=50&access_token=${encodeURIComponent(userAccessToken)}`
      );
      const bizData = await bizRes.json().catch(() => ({}));
      const list = [];
      if (Array.isArray(bizData?.data)) {
        bizData.data.forEach((biz) => {
          list.push(...(biz.owned_pages?.data || []));
          list.push(...(biz.client_pages?.data || []));
        });
      }
      return list;
    })(),
    discoverFacebookPagesViaServer(userAccessToken, appId),
    Array.isArray(extraPages)
      ? Promise.resolve(extraPages)
      : fetchAdAccountPromotedPages(adAccounts, userAccessToken).then((r) => r.pages)
  ]);

  if (bizResSettled.status === 'fulfilled') {
    bizResSettled.value.forEach(mergePage);
  }
  if (serverPagesSettled.status === 'fulfilled') {
    serverPagesSettled.value.forEach(mergePage);
  }
  if (promotedSettled.status === 'fulfilled') {
    promotedSettled.value.forEach(mergePage);
  }

  if (pagesById.size === 0 && accountsError) {
    throw accountsError;
  }

  // Try to obtain a dedicated Page access token for any merged Page lacking one
  const missingTokenPages = Array.from(pagesById.values()).filter((p) => !p.access_token);
  if (missingTokenPages.length > 0) {
    await Promise.allSettled(
      missingTokenPages.map(async (page) => {
        const freshToken = await resolveFreshPageTokenFromUser(page.id, userAccessToken);
        const existing = pagesById.get(page.id);
        if (!existing) return;
        pagesById.set(page.id, {
          ...existing,
          access_token: freshToken || '',
          hasPageToken: Boolean(freshToken)
        });
      })
    );
  }

  return Array.from(pagesById.values()).map((page) => ({
    ...page,
    hasPageToken: Boolean(page.access_token)
  }));
};

/**
 * Inspect connected user, granted permissions, and lightweight /me/accounts fallback
 * when fetchUserPages returns no pages so we can report the exact cause.
 */
export const diagnoseEmptyMetaPages = async (userAccessToken) => {
  const result = {
    user: null,
    grantedPermissions: [],
    declinedPermissions: [],
    pagesWithoutToken: []
  };

  try {
    const [meRes, permRes, litePagesRes] = await Promise.all([
      fetch(`https://graph.facebook.com/${API_VERSION}/me?fields=id,name&access_token=${userAccessToken}`),
      fetch(`https://graph.facebook.com/${API_VERSION}/me/permissions?access_token=${userAccessToken}`),
      fetch(`https://graph.facebook.com/${API_VERSION}/me/accounts?fields=id,name,category&limit=25&access_token=${userAccessToken}`)
    ]);

    const [meData, permData, liteData] = await Promise.all([
      meRes.json().catch(() => ({})),
      permRes.json().catch(() => ({})),
      litePagesRes.json().catch(() => ({}))
    ]);

    if (meData && !meData.error) {
      result.user = meData;
    }
    if (Array.isArray(permData?.data)) {
      permData.data.forEach((entry) => {
        if (entry.status === 'granted') result.grantedPermissions.push(entry.permission);
        else result.declinedPermissions.push(`${entry.permission} (${entry.status})`);
      });
    }
    if (Array.isArray(liteData?.data)) {
      result.pagesWithoutToken = liteData.data;
    }
  } catch (err) {
    console.warn('Meta page diagnostics failed:', err);
  }

  return result;
};

/**
 * Inspect whether the CRM webhook is currently subscribed to leadgen events for this Page
 */
export const checkPageWebhookSubscription = async (
  pageId,
  pageAccessToken,
  userAccessToken = '',
  appId = DEFAULT_APP_ID
) => {
  if (!pageId) {
    return {
      subscribed: false,
      leadgenEnabled: false,
      apps: [],
      resolvedPageToken: null,
      error: 'Missing Facebook Page ID.'
    };
  }

  const runCheck = async (tok) => {
    const res = await fetch(
      `https://graph.facebook.com/${API_VERSION}/${encodeURIComponent(pageId)}/subscribed_apps?access_token=${encodeURIComponent(tok)}`
    );
    return await res.json();
  };

  let effectiveToken = (pageAccessToken || '').trim();
  let resolvedPageToken = null;
  if (!effectiveToken && userAccessToken) {
    effectiveToken = await resolveFreshPageTokenFromUser(pageId, userAccessToken);
    if (effectiveToken) resolvedPageToken = effectiveToken;
  }

  if (!effectiveToken) {
    return {
      subscribed: false,
      leadgenEnabled: false,
      apps: [],
      resolvedPageToken: null,
      error: 'Missing Page access token.'
    };
  }

  try {
    let data = await runCheck(effectiveToken);
    if (data?.error && userAccessToken) {
      const freshTok = await resolveFreshPageTokenFromUser(pageId, userAccessToken);
      if (freshTok && freshTok !== effectiveToken) {
        const retryData = await runCheck(freshTok);
        if (!retryData?.error) {
          data = retryData;
          resolvedPageToken = freshTok;
        }
      }
    }

    if (data?.error) {
      return {
        subscribed: false,
        leadgenEnabled: false,
        apps: [],
        resolvedPageToken,
        error: data.error.message || 'Could not inspect Page webhook subscriptions.'
      };
    }

    const apps = Array.isArray(data?.data) ? data.data : [];
    const targetAppId = String(appId || DEFAULT_APP_ID || '').trim();
    const matchedApp =
      apps.find((a) => targetAppId && String(a?.id) === targetAppId) || apps[0] || null;
    const leadgenEnabled = Boolean(
      matchedApp &&
        Array.isArray(matchedApp.subscribed_fields) &&
        matchedApp.subscribed_fields.includes('leadgen')
    );

    return {
      subscribed: apps.length > 0,
      leadgenEnabled,
      apps,
      resolvedPageToken,
      error: leadgenEnabled
        ? null
        : apps.length === 0
        ? 'This Facebook Page is not subscribed to the CRM webhook app.'
        : 'Page app subscription is missing the "leadgen" webhook field.'
    };
  } catch (err) {
    return {
      subscribed: false,
      leadgenEnabled: false,
      apps: [],
      resolvedPageToken,
      error: err?.message || 'Failed to check Page webhook status.'
    };
  }
};

/**
 * Automatically subscribe the CRM Webhook to the Facebook Page for leadgen events
 */
export const subscribePageWebhook = async (pageId, pageAccessToken, userAccessToken = '') => {
  if (!pageId) {
    return { ok: false, error: 'Missing Facebook Page ID.', resolvedPageToken: null };
  }

  const runSubscribe = async (tok) => {
    const res = await fetch(
      `https://graph.facebook.com/${API_VERSION}/${encodeURIComponent(pageId)}/subscribed_apps?subscribed_fields=leadgen&access_token=${encodeURIComponent(tok)}`,
      { method: 'POST' }
    );
    return await res.json();
  };

  let effectiveToken = (pageAccessToken || '').trim();
  let resolvedPageToken = null;
  if (!effectiveToken && userAccessToken) {
    effectiveToken = await resolveFreshPageTokenFromUser(pageId, userAccessToken);
    if (effectiveToken) resolvedPageToken = effectiveToken;
  }

  if (!effectiveToken) {
    return { ok: false, error: 'Missing Page access token.', resolvedPageToken: null };
  }

  try {
    let data = await runSubscribe(effectiveToken);
    if ((data?.error || !data?.success) && userAccessToken) {
      const freshTok = await resolveFreshPageTokenFromUser(pageId, userAccessToken);
      if (freshTok && freshTok !== effectiveToken) {
        const retryData = await runSubscribe(freshTok);
        if (retryData?.success) {
          data = retryData;
          resolvedPageToken = freshTok;
        }
      }
    }

    if (data?.success) {
      return { ok: true, error: null, resolvedPageToken };
    }
    return {
      ok: false,
      error: data?.error?.message || 'Meta rejected webhook subscription on this Page.',
      resolvedPageToken
    };
  } catch (err) {
    console.warn('Webhook auto-subscription notice:', err);
    return {
      ok: false,
      error: err?.message || 'Failed to subscribe Page webhook.',
      resolvedPageToken
    };
  }
};

/**
 * Subscribe the CRM Meta app to a WhatsApp Business Account so inbound
 * `messages` webhook events (replies + delivery statuses) are delivered.
 */
export const subscribeWhatsAppWebhook = async (wabaId, accessToken, appId = DEFAULT_APP_ID) => {
  const cleanWaba = String(wabaId || '').trim();
  const cleanToken = String(accessToken || '').trim();
  const targetAppId = String(appId || DEFAULT_APP_ID).trim();
  if (!cleanWaba || !cleanToken) {
    return { ok: false, error: 'Missing WhatsApp Business Account ID or access token.' };
  }
  const url = `https://graph.facebook.com/${API_VERSION}/${encodeURIComponent(cleanWaba)}/subscribed_apps`;
  try {
    // Check existing subscriptions first so already-subscribed WABAs don't
    // trigger a spurious (#200) Permissions error on POST.
    try {
      const checkRes = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cleanToken}`
        }
      });
      const checkData = await checkRes.json().catch(() => ({}));
      if (checkRes.ok && Array.isArray(checkData?.data)) {
        const isAlreadySubscribed = checkData.data.some(
          (entry) => String(entry?.whatsapp_business_api_data?.id || entry?.id || '').trim() === targetAppId
        );
        if (isAlreadySubscribed) {
          return { ok: true, alreadySubscribed: true, error: null };
        }
      }
    } catch {
      // Fall through to POST if GET check fails.
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        'Content-Type': 'application/json'
      }
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success !== false && !data?.error) {
      return { ok: true, error: null };
    }
    return {
      ok: false,
      error: data?.error?.message || `Meta rejected WhatsApp webhook subscription (HTTP ${res.status}).`
    };
  } catch (err) {
    return { ok: false, error: err?.message || 'Failed to subscribe WhatsApp webhook.' };
  }
};

/**
 * Fetch all lead forms for a given Page from Meta Graph API (with pagination up to 500 forms)
 */
export const fetchPageLeadForms = async (pageId, pageAccessToken) => {
  let allForms = [];
  let url = `https://graph.facebook.com/${API_VERSION}/${encodeURIComponent(pageId)}/leadgen_forms?fields=id,name,status,created_time&limit=100&access_token=${encodeURIComponent(pageAccessToken)}`;

  while (url && allForms.length < 500) {
    const res = await fetch(url);
    const data = await res.json();
    if (data.error) {
      if (allForms.length > 0) break;
      throw new Error(data.error.message || 'Failed to fetch Lead Forms from Meta.');
    }
    if (Array.isArray(data.data)) {
      allForms = allForms.concat(data.data);
    }
    url = data.paging?.next || null;
  }

  return allForms;
};

/**
 * Fetch leads submitted on a specific Facebook Lead Form within an inclusive date range (YYYY-MM-DD).
 * Queries Meta /{formId}/leads newest-first (without Meta's flaky time_created filtering),
 * resolves a fresh Page token if needed, and inspects leads_count for diagnostics when empty.
 */
export const fetchFormLeadsByDateRange = async ({
  formId,
  accessToken,
  userToken = '',
  pageId = '',
  sinceDate,
  untilDate,
  maxLeads = 2500
}) => {
  if (!formId) {
    throw new Error('Missing Facebook Lead Form ID.');
  }

  const parseMetaTime = (isoStr) => {
    if (!isoStr) return 0;
    const normalized = String(isoStr).trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    const ms = new Date(normalized).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  };

  const startMs = sinceDate ? new Date(`${sinceDate}T00:00:00`).getTime() : 0;
  const endMs = untilDate ? new Date(`${untilDate}T23:59:59.999`).getTime() : Date.now();
  if (sinceDate && untilDate && startMs > endMs) {
    throw new Error('"From" date cannot be after "To" date.');
  }

  const resolvePageToken = async (uTok) => {
    if (!uTok || !pageId) return '';
    try {
      const pRes = await fetch(
        `https://graph.facebook.com/${API_VERSION}/${encodeURIComponent(pageId)}?fields=access_token&access_token=${encodeURIComponent(uTok.trim())}`
      );
      const pData = await pRes.json();
      return pData?.access_token || '';
    } catch {
      return '';
    }
  };

  let effectiveToken = (accessToken || '').trim();
  if (!effectiveToken && userToken && pageId) {
    effectiveToken = await resolvePageToken(userToken);
  }
  if (!effectiveToken) {
    throw new Error('Missing Meta access token. Reconnect Facebook first.');
  }

  const runUnfilteredFetch = async (tok) => {
    const params = new URLSearchParams({
      fields: 'id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name',
      limit: '100',
      access_token: tok
    });

    let url = `https://graph.facebook.com/${API_VERSION}/${encodeURIComponent(formId)}/leads?${params.toString()}`;
    const matched = [];
    let totalSeen = 0;
    let latestCreatedTime = null;
    let pageCount = 0;

    while (url && matched.length < maxLeads && pageCount < 30) {
      pageCount++;
      const res = await fetch(url);
      const data = await res.json();
      if (data.error) {
        const err = new Error(data.error.message || 'Failed to fetch leads from Meta.');
        err.code = data.error.code;
        throw err;
      }

      const batch = Array.isArray(data.data) ? data.data : [];
      if (batch.length === 0) break;

      let allOlderThanStart = true;
      for (const item of batch) {
        totalSeen++;
        if (!latestCreatedTime && item.created_time) {
          latestCreatedTime = item.created_time;
        }
        const createdMs = parseMetaTime(item.created_time);
        if (!createdMs || !sinceDate || createdMs >= startMs) {
          allOlderThanStart = false;
        }
        if ((!sinceDate || !createdMs || createdMs >= startMs) && (!untilDate || !createdMs || createdMs <= endMs)) {
          matched.push(item);
        }
      }

      // Meta returns leads newest-first; stop once an entire page predates the range start
      if (sinceDate && allOlderThanStart) break;
      url = data.paging?.next || null;
    }

    return { leads: matched, totalSeen, latestCreatedTime };
  };

  let outcome;
  try {
    outcome = await runUnfilteredFetch(effectiveToken);
  } catch (err) {
    const freshPageTok = await resolvePageToken(userToken);
    if (freshPageTok && freshPageTok !== effectiveToken) {
      effectiveToken = freshPageTok;
      outcome = await runUnfilteredFetch(freshPageTok);
    } else {
      throw err;
    }
  }

  // If 0 total leads came back on the current token, also try a fresh Page token once
  if (outcome.totalSeen === 0 && userToken && pageId) {
    const freshPageTok = await resolvePageToken(userToken);
    if (freshPageTok && freshPageTok !== effectiveToken) {
      effectiveToken = freshPageTok;
      const retryOutcome = await runUnfilteredFetch(freshPageTok);
      if (retryOutcome.totalSeen > 0) {
        outcome = retryOutcome;
      }
    }
  }

  // Inspect form leads_count if Graph API returned 0 leads total
  let leadsCount = null;
  if (outcome.totalSeen === 0) {
    try {
      const fRes = await fetch(
        `https://graph.facebook.com/${API_VERSION}/${encodeURIComponent(formId)}?fields=id,name,leads_count&access_token=${encodeURIComponent(effectiveToken)}`
      );
      const fData = await fRes.json();
      if (typeof fData?.leads_count === 'number') {
        leadsCount = fData.leads_count;
      }
    } catch {
      // Ignore diagnostic lookup failures
    }
  }

  return {
    ...outcome,
    leadsCount
  };
};

/**
 * Fetch Ad Accounts accessible to the authenticated user
 */
export const fetchUserAdAccounts = async (primaryToken, fallbackTokens = []) => {
  const candidateTokens = Array.from(
    new Set(
      [
        primaryToken,
        ...(Array.isArray(fallbackTokens) ? fallbackTokens : [fallbackTokens]),
        typeof localStorage !== 'undefined' ? readTenantString('crm_meta_user_token') : null
      ].filter((t) => t && typeof t === 'string' && t.trim().length > 15)
    )
  );

  for (const token of candidateTokens) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/${API_VERSION}/me/adaccounts?fields=id,name,account_id&limit=100&access_token=${token.trim()}`
      );
      const data = await res.json();
      if (Array.isArray(data?.data) && data.data.length > 0) {
        return data.data;
      }
    } catch (err) {
      console.warn('Could not fetch ad accounts with token:', err);
    }
  }
  return [];
};

/**
 * Validate an access token against Meta Graph API
 */
export const validateMetaToken = async (token) => {
  if (!token || typeof token !== 'string' || !token.trim()) {
    return { isValid: false, message: 'No access token configured.' };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${API_VERSION}/me?fields=id,name&access_token=${token.trim()}`
    );
    const data = await res.json();
    if (data.error) {
      return {
        isValid: false,
        code: data.error.code,
        subcode: data.error.error_subcode,
        message: data.error.message || 'Token is invalid or expired.'
      };
    }
    return {
      isValid: true,
      id: data.id,
      name: data.name
    };
  } catch (err) {
    return {
      isValid: false,
      message: err.message || 'Failed to connect to Meta Graph API.'
    };
  }
};

/**
 * Exchange short-lived token (1-2 hr OAuth token) for a 60-day long-lived user token.
 * Fetching /me/accounts with a long-lived user token then issues a never-expiring Page access token.
 * Uses the Supabase Edge Function securely when no client-side appSecret is stored.
 */
export const exchangeForLongLivedUserToken = async (shortUserToken, appId = DEFAULT_APP_ID, appSecret = '') => {
  if (!shortUserToken) return shortUserToken;

  if (appSecret) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/${API_VERSION}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&fb_exchange_token=${encodeURIComponent(shortUserToken)}`
      );
      const data = await res.json();
      if (data.access_token) {
        return data.access_token;
      }
    } catch (e) {
      console.warn('Could not exchange with client appSecret, trying server exchange:', e);
    }
  }

  try {
    const { data, error } = await supabase.functions.invoke('meta-webhook', {
      body: {
        action: 'exchange_long_lived_token',
        short_token: shortUserToken,
        app_id: appId || DEFAULT_APP_ID
      }
    });
    if (!error && data?.access_token) {
      return data.access_token;
    }
    if (error || data?.error) {
      console.warn('Server long-lived Meta token exchange notice:', error?.message || data?.error);
    }
  } catch (err) {
    console.warn('Could not exchange token via Edge Function:', err);
  }
  return shortUserToken;
};

/**
 * Trigger Facebook / Meta Login requesting WhatsApp Business Management permissions
 * (WhatsApp Embedded Signup / Onboarding flow)
 */
export const loginWithWhatsApp = async (appId = DEFAULT_APP_ID) => {
  const auth = await openMetaOAuthPopup({
    appId,
    // WABA discovery uses debug_token granular_scopes server-side, so only
    // approved WhatsApp scopes are needed in Live mode.
    scope: 'whatsapp_business_management,whatsapp_business_messaging',
    // Force Meta to re-ask for permissions instead of reusing previous
    // settings (which can silently omit newly added scopes).
    forceReauth: true
  });
  return {
    authResponse: auth,
    accessToken: auth.accessToken,
    embeddedData: null
  };
};

const WA_PHONE_FIELDS =
  'phone_numbers{id,display_phone_number,verified_name,code_verification_status,quality_rating}';

const mapWabaPhones = (accounts, waba, business = null) => {
  const phones = waba?.phone_numbers?.data || [];
  phones.forEach((phone) => {
    accounts.push({
      businessId: business?.id || waba.id,
      businessName: business?.name || waba.name,
      wabaId: waba.id,
      wabaName: waba.name || business?.name || 'WhatsApp Business',
      phoneId: phone.id,
      displayNumber: phone.display_phone_number || phone.id,
      verifiedName: phone.verified_name || waba.name || business?.name || 'WhatsApp Business',
      status: phone.code_verification_status || 'VERIFIED',
      qualityRating: phone.quality_rating || 'UNKNOWN'
    });
  });
};

/**
 * Fetch WhatsApp Business Accounts (WABAs) and phone numbers accessible by the authenticated user
 */
export const fetchUserWhatsAppAccounts = async (userAccessToken, appId = DEFAULT_APP_ID) => {
  const accounts = [];
  const seenPhoneIds = new Set();
  const addWaba = (waba, business = null) => {
    const before = accounts.length;
    mapWabaPhones(accounts, waba, business);
    for (let i = before; i < accounts.length; i += 1) {
      const phoneId = accounts[i].phoneId;
      if (seenPhoneIds.has(phoneId)) {
        accounts.splice(i, 1);
        i -= 1;
      } else {
        seenPhoneIds.add(phoneId);
      }
    }
  };

  // Primary: inspect debug_token granular_scopes via Edge Function (works with
  // whatsapp_business_management alone — no business_management needed).
  try {
    const { data, error } = await supabase.functions.invoke('meta-webhook', {
      body: {
        action: 'discover_whatsapp_wabas',
        access_token: userAccessToken,
        app_id: appId || DEFAULT_APP_ID
      }
    });
    if (!error && Array.isArray(data?.wabas)) {
      data.wabas.forEach((waba) => addWaba(waba));
    } else if (error || data?.error) {
      console.warn('Server WhatsApp WABA discovery notice:', error?.message || data?.error);
    }
  } catch (err) {
    console.warn('Error invoking server WhatsApp WABA discovery:', err);
  }

  // Fallback 1: check WABAs shared directly with the user (partners / client accounts)
  if (accounts.length === 0) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/${API_VERSION}/me/client_whatsapp_business_accounts?fields=id,name,${WA_PHONE_FIELDS}&limit=50&access_token=${encodeURIComponent(userAccessToken)}`
      );
      const data = await res.json();
      if (data?.error) {
        console.warn('Meta client WhatsApp accounts error:', data.error.message || data.error);
      }
      (data?.data || []).forEach((waba) => addWaba(waba));
    } catch (err) {
      console.warn('Error querying client WhatsApp accounts:', err);
    }
  }

  // Fallback 2: silent /me/businesses lookup (only returns results if account already has access)
  if (accounts.length === 0) {
    try {
      const bizRes = await fetch(
        `https://graph.facebook.com/${API_VERSION}/me/businesses?fields=id,name&limit=50&access_token=${encodeURIComponent(userAccessToken)}`
      );
      const bizData = await bizRes.json();
      const businesses = Array.isArray(bizData?.data) ? bizData.data : [];
      for (const biz of businesses) {
        for (const edge of ['owned_whatsapp_business_accounts', 'client_whatsapp_business_accounts']) {
          try {
            const res = await fetch(
              `https://graph.facebook.com/${API_VERSION}/${biz.id}/${edge}?fields=id,name,${WA_PHONE_FIELDS}&limit=50&access_token=${encodeURIComponent(userAccessToken)}`
            );
            const data = await res.json();
            if (data?.error) continue;
            (data?.data || []).forEach((waba) => addWaba(waba, biz));
          } catch {
            // Silent fallback
          }
        }
      }
    } catch {
      // Silent fallback
    }
  }

  console.info(`[WhatsApp] Discovered ${accounts.length} phone number(s):`, accounts.map((a) => `${a.verifiedName} ${a.displayNumber} (${a.phoneId})`));
  return accounts;
};

/**
 * Fetch Ad Account budget, balance, spend cap, account status, and today's insights
 * Supports automatic fallback across available tokens (user token, WhatsApp token, page token)
 */
export const fetchAdAccountBudget = async (adAccountId, primaryToken, fallbackTokens = []) => {
  if (!adAccountId || typeof adAccountId !== 'string' || !adAccountId.trim()) {
    return null;
  }

  const cleanNumeric = adAccountId.replace(/^act_/, '').trim();
  const actId = `act_${cleanNumeric}`;

  // Gather candidate tokens to try (removing duplicates and blanks)
  const candidateTokens = Array.from(
    new Set(
      [
        primaryToken,
        ...fallbackTokens,
        typeof localStorage !== 'undefined' ? readTenantString('crm_meta_user_token') : null
      ].filter((t) => t && typeof t === 'string' && t.trim().length > 15)
    )
  );

  let accountData = null;
  let activeToken = null;
  let lastError = null;

  for (const token of candidateTokens) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/${API_VERSION}/${actId}?fields=name,account_id,account_status,disable_reason,currency,amount_spent,spend_cap,balance,funding_source_details&access_token=${token.trim()}`
      );
      const data = await res.json();
      if (data && !data.error && data.account_id) {
        accountData = data;
        activeToken = token.trim();
        break;
      } else if (data.error) {
        lastError = data.error;
      }
    } catch (err) {
      lastError = err;
    }
  }

  // If candidate tokens were page tokens or failed, try fetching user_access_token / whatsapp_access_token from Supabase
  if (!accountData) {
    try {
      const companyId = getActiveCompanyId();
      const { data: dbConf } = companyId
        ? await supabase
            .from('meta_config')
            .select('user_access_token, whatsapp_access_token')
            .eq('company_id', companyId)
            .limit(1)
            .maybeSingle()
        : { data: null };

      const dbTokens = [dbConf?.user_access_token, dbConf?.whatsapp_access_token].filter(
        (t) => t && typeof t === 'string' && t.trim().length > 15 && !candidateTokens.includes(t.trim())
      );
      for (const dbToken of dbTokens) {
        const res = await fetch(
          `https://graph.facebook.com/${API_VERSION}/${actId}?fields=name,account_id,account_status,disable_reason,currency,amount_spent,spend_cap,balance,funding_source_details&access_token=${dbToken.trim()}`
        );
        const data = await res.json();
        if (data && !data.error && data.account_id) {
          accountData = data;
          activeToken = dbToken.trim();
          break;
        } else if (data.error) {
          lastError = data.error;
        }
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (!accountData) {
    console.warn(
      `Could not fetch ad account (${actId}):`,
      lastError?.message || 'Check your Meta permissions.'
    );
    return null;
  }

  // Fetch today's insights using the validated working token
  let todayInsights = { spend: 0, impressions: 0, clicks: 0 };
  try {
    const insRes = await fetch(
      `https://graph.facebook.com/${API_VERSION}/${actId}/insights?date_preset=today&fields=spend,impressions,clicks&access_token=${activeToken}`
    );
    const insData = await insRes.json();
    if (insData?.data && insData.data.length > 0) {
      const first = insData.data[0];
      todayInsights = {
        spend: parseFloat(first.spend || 0),
        impressions: parseInt(first.impressions || 0, 10),
        clicks: parseInt(first.clicks || 0, 10)
      };
    }
  } catch (err) {
    console.warn('Could not fetch today ad insights:', err);
  }

  // Fetch daily breakdown for the last 30 days to power timeline charts
  let dailyInsights = [];
  try {
    const dailyRes = await fetch(
      `https://graph.facebook.com/${API_VERSION}/${actId}/insights?date_preset=last_30d&time_increment=1&fields=spend,impressions,clicks,date_start&access_token=${activeToken}`
    );
    const dailyData = await dailyRes.json();
    if (dailyData?.data && Array.isArray(dailyData.data)) {
      dailyInsights = dailyData.data.map((d) => ({
        date: d.date_start,
        spend: parseFloat(d.spend || 0),
        impressions: parseInt(d.impressions || 0, 10),
        clicks: parseInt(d.clicks || 0, 10)
      }));
    }
  } catch (err) {
    console.warn('Could not fetch 30-day daily insights:', err);
  }

  // Currency & Amounts (Meta returns monetary amounts in basic units / cents)
  const currency = accountData.currency || 'INR';
  const amountSpent = accountData.amount_spent ? parseFloat(accountData.amount_spent) / 100 : 0;
  const rawSpendCap =
    accountData.spend_cap && accountData.spend_cap !== '0'
      ? parseFloat(accountData.spend_cap) / 100
      : null;
  const rawBalance = accountData.balance ? parseFloat(accountData.balance) / 100 : 0;

  // Remaining spend cap
  const remainingSpendCap =
    rawSpendCap !== null ? Math.max(0, rawSpendCap - amountSpent) : null;

  // Parse available prepaid balance from funding_source_details if available
  let prepaidBalance = null;
  const fundingSourceDisplay = accountData.funding_source_details?.display_string || '';
  if (fundingSourceDisplay) {
    const match = fundingSourceDisplay.match(/[\d,.]+/);
    if (match) {
      const parsed = parseFloat(match[0].replace(/,/g, ''));
      if (!isNaN(parsed)) prepaidBalance = parsed;
    }
  }

  // Account status: 1 = ACTIVE, 2 = DISABLED, 3 = UNSETTLED (Billing/payment exhausted)
  const accountStatus = accountData.account_status;
  const isCapExhausted = remainingSpendCap !== null && remainingSpendCap <= 0.05;
  const isPrepaidExhausted = prepaidBalance !== null && prepaidBalance <= 0;
  const isUnsettled = accountStatus === 3 || accountStatus === 2;
  const isExhausted = isCapExhausted || isPrepaidExhausted || isUnsettled;

  // Status text & badge
  let statusText = 'Active';
  let statusBadge = 'active'; // 'active' | 'warning' | 'exhausted'

  if (accountStatus === 2) {
    statusText = 'Disabled';
    statusBadge = 'exhausted';
  } else if (accountStatus === 3) {
    statusText = 'Unsettled';
    statusBadge = 'exhausted';
  } else if (isPrepaidExhausted || isCapExhausted) {
    statusText = 'Top-up Needed';
    statusBadge = 'exhausted';
  } else if (
    (remainingSpendCap !== null && remainingSpendCap < 1500) ||
    (prepaidBalance !== null && prepaidBalance < 1500)
  ) {
    statusText = 'Low Balance';
    statusBadge = 'warning';
  }

  return {
    accountId: actId,
    name: accountData.name || actId,
    currency,
    accountStatus,
    amountSpent,
    spendCap: rawSpendCap,
    remainingSpendCap,
    balance: rawBalance,
    prepaidBalance,
    fundingSourceDisplay,
    isExhausted,
    statusText,
    statusBadge,
    todayInsights,
    dailyInsights,
    activeToken,
    lastUpdated: new Date().toISOString()
  };
};



