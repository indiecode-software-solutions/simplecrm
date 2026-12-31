import { useState, useEffect, lazy, Suspense } from 'react';
import { Capacitor } from '@capacitor/core';
import LoginView from './components/LoginView';
import DashboardView from './components/DashboardView';
import DownloadView from './components/DownloadView';
import LandingView from './components/landing/LandingView';
import PricingView from './components/landing/PricingView';
import LegalView from './components/landing/LegalView';
const PublicBookingView = lazy(() => import('./components/PublicBookingView'));
import SecurityUpgradeModal from './components/common/SecurityUpgradeModal';
import MemberTrialSurveyView from './components/billing/MemberTrialSurveyView';
import MasterAdminRoot from './components/master/MasterAdminRoot';
import AppUpdateGate from './components/common/AppUpdateGate';
import { fetchAuthenticatedProfile, clearAuthSessionStorage, setActiveCompanyCache } from './lib/auth';
import { attachSupabaseSession } from './lib/supabase';
import { consumeSupportHandoff } from './lib/masterAdmin';
import { getActiveCompany } from './lib/tenant';
import { isCompanyAccessLocked } from './lib/billing';
import { canUserManageBilling } from './lib/permissions';
import { isDirectPortalDomain } from './lib/domainRouting';
import { initMetaPixel, trackPageView } from './lib/metaPixel';
import { clearActiveBranding } from './lib/branding';
import { applyTheme, getThemeMode } from './lib/themeSettings';

const SESSION_STORAGE_KEY = 'simplecrm_user_session';

export default function App() {
  const isNativeApp = typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  const isDirectPortal = isDirectPortalDomain();
  const isPortalMode = isNativeApp || isDirectPortal;

  const [currentPath, setCurrentPath] = useState(() => {
    const p = window.location.pathname;
    const isRoot = p === '/' || !p || p === '/home' || p === '/landing';
    if (isPortalMode && isRoot) {
      try {
        const saved = localStorage.getItem(SESSION_STORAGE_KEY);
        const target = saved ? '/dashboard' : '/login';
        if (typeof window !== 'undefined' && window.location.pathname !== target) {
          window.history.replaceState({}, '', target);
        }
        return target;
      } catch {
        return '/login';
      }
    }
    return p;
  });

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = localStorage.getItem(SESSION_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [activeCompany, setActiveCompany] = useState(() => getActiveCompany());
  const [prefillLoginEmail, setPrefillLoginEmail] = useState('');
  const [showSecurityUpgrade, setShowSecurityUpgrade] = useState(false);
  const [isAttachingSupportHandoff, setIsAttachingSupportHandoff] = useState(() => {
    try {
      return window.location.search.includes('support=1') && !window.location.pathname.startsWith('/master');
    } catch {
      return false;
    }
  });

  const navigateTo = (targetUrl) => {
    const [rawPath, hashPart] = String(targetUrl || '/').split('#');
    const pathnameOnly = rawPath.split('?')[0] || '/';
    const currentFull = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentFull !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    setCurrentPath(pathnameOnly);
    if (!hashPart) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handleLocationChange);
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  // Initialize Meta Pixel (VITE_META_PIXEL_ID) and track SPA PageView transitions
  useEffect(() => {
    if (isNativeApp) return;
    initMetaPixel();
    trackPageView(currentPath);
  }, [currentPath, isNativeApp]);

  const handleLoginSuccess = (user, authMeta = {}) => {
    const nextCompany = authMeta.company || (user?.company_id ? { id: user.company_id } : null);
    if (nextCompany) {
      setActiveCompanyCache(nextCompany);
    }
    setActiveCompany(nextCompany || null);
    setPrefillLoginEmail('');
    setCurrentUser(user);
    navigateTo('/dashboard');
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(user));
    } catch (e) {
      console.warn('Could not save session to localStorage:', e);
    }

    // Prompt users who must change a temporary password or do not have a password configured yet
    const isPasswordMissing = !user.is_secured && !user.password_hash;
    if (authMeta.needsPasswordSetup || user.must_change_password || isPasswordMissing) {
      if (user.must_change_password) {
        setShowSecurityUpgrade(true);
      } else {
        try {
          const skipped = sessionStorage.getItem('crm_skipped_pwd_upgrade');
          if (skipped !== 'true') {
            setShowSecurityUpgrade(true);
          }
        } catch {}
      }
    }
  };

  const handleLogout = async () => {
    setCurrentUser(null);
    setActiveCompany(null);
    setShowSecurityUpgrade(false);
    clearActiveBranding();
    navigateTo(isPortalMode ? '/login' : '/');
    await clearAuthSessionStorage();
  };

  // Load and enable the CRM Website Pixel ONLY on public marketing pages (Landing & Pricing),
  // never inside the authenticated CRM app, /login, /master, or white-label portal domains.
  useEffect(() => {
    const publicMarketingPaths = new Set([
      '/',
      '/home',
      '/landing',
      '/pricing',
      '/pricing/',
      '/trial',
      '/trial/',
      '/free-trial',
      '/free-trial/',
    ]);
    const isPublicMarketingPage =
      !isPortalMode && !currentUser && publicMarketingPaths.has(currentPath);

    window.__CRM_PIXEL_ENABLED = isPublicMarketingPage;

    const isLightOnlyRoute =
      isPublicMarketingPage ||
      currentPath.startsWith('/book/') ||
      currentPath === '/book' ||
      (!isPortalMode && !currentUser && (currentPath === '/download' || currentPath === '/download/'));
    applyTheme(getThemeMode(), { forceLight: isLightOnlyRoute });

    if (isPublicMarketingPage && !document.getElementById('crm-website-pixel-script')) {
      const s = document.createElement('script');
      s.id = 'crm-website-pixel-script';
      s.src = 'https://xrnawvpypkggpjervppb.supabase.co/functions/v1/website-pixel?script=1&pid=px_1c8e45584f3440a3';
      s.async = true;
      document.head.appendChild(s);
    }
  }, [currentPath, currentUser, isPortalMode]);

  // If user is already logged in and visits /login or marketing route on portal domain, redirect to /dashboard
  useEffect(() => {
    if (currentUser) {
      if (currentPath === '/login' || (isPortalMode && (currentPath === '/' || currentPath === '/home' || currentPath === '/landing' || currentPath === '/pricing'))) {
        navigateTo('/dashboard');
      }
    }
  }, [currentUser, currentPath, isPortalMode]);

  // Prompt users who must change their temporary password or set an initial password
  useEffect(() => {
    if (currentUser) {
      const isPasswordMissing = !currentUser.is_secured && !currentUser.password_hash;
      if (currentUser.must_change_password) {
        setShowSecurityUpgrade(true);
      } else if (!currentUser.password_updated_at && isPasswordMissing) {
        try {
          const skipped = sessionStorage.getItem('crm_skipped_pwd_upgrade');
          if (skipped !== 'true') {
            setShowSecurityUpgrade(true);
          }
        } catch {}
      }
    }
  }, [currentUser?.id, currentUser?.password_updated_at, currentUser?.password_hash, currentUser?.is_secured, currentUser?.must_change_password]);

  // Support Session Handoff from /master console (?support=1)
  useEffect(() => {
    if (!isAttachingSupportHandoff) return undefined;
    let active = true;
    const applyHandoff = async () => {
      try {
        const handoff = consumeSupportHandoff();
        if (handoff?.user && handoff?.session) {
          await attachSupabaseSession(handoff.session);
          const supportUser = { ...handoff.user, must_change_password: false };
          if (handoff.company) {
            setActiveCompanyCache(handoff.company);
            if (active) setActiveCompany(handoff.company);
          }
          try {
            localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(supportUser));
          } catch {}
          if (active) {
            setCurrentUser(supportUser);
            setShowSecurityUpgrade(false);
          }
        }
      } finally {
        try {
          if (window.location.search.includes('support=1')) {
            window.history.replaceState({}, '', '/dashboard');
          }
        } catch {}
        if (active) setIsAttachingSupportHandoff(false);
      }
    };
    applyHandoff();
    return () => {
      active = false;
    };
  }, [isAttachingSupportHandoff]);

  // Verify the logged-in user holds a valid server JWT and refresh profile + company state
  useEffect(() => {
    if (!currentUser || isAttachingSupportHandoff) return;

    let isMounted = true;
    const verifyUserExists = async () => {
      try {
        const res = await fetchAuthenticatedProfile();

        if (!isMounted) return;

        if (!res.success && (res.error === 'NO_AUTH_SESSION' || res.error === 'INVALID_SESSION')) {
          console.info('Session token missing or expired. Signing out to acquire fresh tenant JWT.');
          await handleLogout();
          return;
        }

        if (res.success && res.user) {
          setCurrentUser(res.user);
          if (res.company) {
            setActiveCompanyCache(res.company);
            setActiveCompany(res.company);
          }
          try {
            localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(res.user));
          } catch {}
        }
      } catch (err) {
        console.warn('Error verifying session user:', err);
      }
    };

    verifyUserExists();

    return () => {
      isMounted = false;
    };
  }, [currentUser?.id, isAttachingSupportHandoff]);

  // 0. Public Online Booking Pages (/book/:handle and /book/:handle/:slug)
  if (currentPath.startsWith('/book/')) {
    const segments = currentPath
      .replace(/^\/book\//, '')
      .split('/')
      .map((s) => decodeURIComponent(s || '').trim())
      .filter(Boolean);
    if (segments.length >= 1) {
      return (
        <Suspense fallback={null}>
          <PublicBookingView
            handle={segments[0]}
            slug={segments[1] || ''}
            onNavigate={navigateTo}
          />
        </Suspense>
      );
    }
  }

  // 1. Android APK Download Page
  if (currentPath === '/download' || currentPath === '/download/') {
    return (
      <DownloadView />
    );
  }

  // 1.25. Channel-Aware Legal Policy Pages (available on all domains & auth states)
  const normalizedPath = currentPath.replace(/\/+$/, '') || '/';
  if (normalizedPath === '/terms' || normalizedPath === '/terms-of-service') {
    return (
      <LegalView
        docType="terms"
        onNavigate={navigateTo}
        onGoToHome={() => navigateTo(isPortalMode ? '/login' : '/')}
      />
    );
  }
  if (normalizedPath === '/privacy' || normalizedPath === '/privacy-policy') {
    return (
      <LegalView
        docType="privacy"
        onNavigate={navigateTo}
        onGoToHome={() => navigateTo(isPortalMode ? '/login' : '/')}
      />
    );
  }
  if (
    normalizedPath === '/refunds' ||
    normalizedPath === '/refund-policy' ||
    normalizedPath === '/cancellation-policy'
  ) {
    return (
      <LegalView
        docType="refunds"
        onNavigate={navigateTo}
        onGoToHome={() => navigateTo(isPortalMode ? '/login' : '/')}
      />
    );
  }

  // 1.5. Pricing & Free Trial Enrollment Page
  if (
    currentPath === '/pricing' ||
    currentPath === '/pricing/' ||
    currentPath === '/trial' ||
    currentPath === '/trial/' ||
    currentPath === '/free-trial' ||
    currentPath === '/free-trial/'
  ) {
    if (isPortalMode) {
      if (currentUser) {
        return (
          <DashboardView
            currentUser={currentUser}
            company={activeCompany || getActiveCompany()}
            onCompanyUpdated={(updatedCompany) => {
              if (updatedCompany) {
                setActiveCompanyCache(updatedCompany);
                setActiveCompany(updatedCompany);
              }
            }}
            onUserUpdated={(updatedUser) => {
              if (!updatedUser) return;
              setCurrentUser((prev) => {
                const merged = prev ? { ...prev, ...updatedUser } : updatedUser;
                try {
                  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(merged));
                } catch {}
                return merged;
              });
            }}
            onLogout={handleLogout}
          />
        );
      }
      return (
        <LoginView
          onLoginSuccess={handleLoginSuccess}
          initialEmail={prefillLoginEmail}
        />
      );
    }
    return (
      <PricingView
        onGoToHome={() => navigateTo('/')}
        onGoToLogin={(email) => {
          setPrefillLoginEmail(typeof email === 'string' ? email : '');
          navigateTo('/login');
        }}
        onNavigate={navigateTo}
      />
    );
  }

  // 1.75. Platform Master Admin Console (isolated founder session)
  if (currentPath === '/master' || currentPath.startsWith('/master/')) {
    return <MasterAdminRoot />;
  }

  if (isAttachingSupportHandoff) {
    return <div style={{ minHeight: '100vh', background: '#ffffff' }} />;
  }

  // 2. Authenticated Dashboard Session
  if (currentUser) {
    // If logged in user explicitly wants to preview the landing page (only allowed on marketing domains)
    if (!isPortalMode && (currentPath === '/home' || currentPath === '/landing')) {
      return (
        <LandingView
          currentUser={currentUser}
          onGoToDashboard={() => navigateTo('/dashboard')}
          onGoToDownload={() => navigateTo('/download')}
          onGoToPricing={() => navigateTo('/pricing')}
          onGoToTrial={() => navigateTo('/pricing#trial-form')}
          onGoToLogin={() => navigateTo('/dashboard')}
          onNavigate={navigateTo}
        />
      );
    }

    const effectiveCompany = activeCompany || getActiveCompany();
    const isLocked = Boolean(effectiveCompany && isCompanyAccessLocked(effectiveCompany));
    const canManageUsersOrAdmin =
      currentUser?.role === 'admin' ||
      currentUser?.permissions?.admin?.manage_users === true;
    const isAdminOrBillingUser =
      canUserManageBilling(currentUser, effectiveCompany) || canManageUsersOrAdmin;

    if (isLocked && !isAdminOrBillingUser) {
      return (
        <MemberTrialSurveyView
          currentUser={currentUser}
          company={effectiveCompany}
          onActivated={(updatedCompany) => {
            if (updatedCompany) {
              setActiveCompanyCache(updatedCompany);
              setActiveCompany(updatedCompany);
            }
          }}
          onLogout={handleLogout}
        />
      );
    }

    return (
      <>
        <DashboardView
          currentUser={currentUser}
          company={effectiveCompany}
          isConversionMode={isLocked && isAdminOrBillingUser}
          isSecurityUpgradeOpen={showSecurityUpgrade}
          onCompanyUpdated={(updatedCompany) => {
            if (updatedCompany) {
              setActiveCompanyCache(updatedCompany);
              setActiveCompany(updatedCompany);
            }
          }}
          onUserUpdated={(updatedUser) => {
            if (!updatedUser) return;
            setCurrentUser((prev) => {
              const merged = prev ? { ...prev, ...updatedUser } : updatedUser;
              try {
                localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(merged));
              } catch {}
              return merged;
            });
          }}
          onLogout={handleLogout}
        />
        <SecurityUpgradeModal
          isOpen={showSecurityUpgrade}
          user={currentUser}
          onClose={() => setShowSecurityUpgrade(false)}
          onSuccess={(updatedUser) => {
            setCurrentUser(updatedUser);
            try {
              localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updatedUser));
            } catch {}
            setShowSecurityUpgrade(false);
          }}
        />
        <AppUpdateGate />
      </>
    );
  }

  // 3. Unauthenticated Login Route (or native mobile app or direct portal domain)
  if (currentPath === '/login' || currentPath === '/login/' || isPortalMode) {
    return (
      <>
        <LoginView
          onLoginSuccess={handleLoginSuccess}
          initialEmail={prefillLoginEmail}
        />
        <AppUpdateGate />
      </>
    );
  }

  // 4. Default Web Landing / Homepage (Primary marketing domain only)
  return (
    <LandingView
      currentUser={null}
      onGoToLogin={() => navigateTo('/login')}
      onGoToDownload={() => navigateTo('/download')}
      onGoToPricing={() => navigateTo('/pricing')}
      onGoToTrial={() => navigateTo('/pricing#trial-form')}
      onGoToDashboard={() => navigateTo('/dashboard')}
      onNavigate={navigateTo}
    />
  );
}
