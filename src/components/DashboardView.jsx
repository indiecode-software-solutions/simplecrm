import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  LayoutDashboard,
  BarChart3,
  UserCheck,
  UserPlus,
  Briefcase,
  Users,
  Calendar,
  CalendarCheck,
  GitFork,
  Settings,
  ShieldCheck,
  User,
  Bell,
  Plus,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LogOut,
  Check,
  Activity,
  PhoneCall,
  FileChartPie,
  FileText,
  Mail,
  IndianRupee,
  X,
  Plug,
  GitBranch,
  UploadCloud,
  Zap,
  Database,
  ListTodo,
  MessageSquare,
  Layers,
  CalendarClock,
  ChevronUp,
  AlertTriangle,
  RefreshCw,
  Wallet,
  CreditCard,
  Compass,
  Route,
  Headset,
  Workflow,
  ClipboardCheck,
  TrendingUp,
  ClipboardList,
  Ticket,
  Store,
  QrCode,
  GraduationCap,
  Megaphone,
  Trash2,
  Sun,
  Moon,
  Inbox,
  Link2
} from 'lucide-react';
import OperationsRootView, { OPERATIONS_SUBTABS } from './operations/OperationsRootView';
import { checkAndRunDiscoveryAutopilot } from '../lib/coldDiscoveryScraper';
import { supabase } from '../lib/supabase';
import { getActiveCompany, getActiveCompanyId, tenantStorageKey, readTenantCache, writeTenantCache, readTenantString, writeTenantString } from '../lib/tenant';
import { DEFAULT_BRANDING } from '../lib/branding';
import { getThemeMode, resolveEffectiveTheme, switchThemeWithBlinds } from '../lib/themeSettings';
import { getTrialDaysRemaining, isWithinRenewalGrace, getRenewalGraceDaysLeft } from '../lib/billing';
import BillingSeatsView from './billing/BillingSeatsView';
import '../styles/billing.css';
import { hasPermission, getDashboardScope, getAnalyticsScope, canUserManageBilling, getFollowUpScope, getMessagesScope, isLeadAssignedToUser, isUserInSalesLeaderboard } from '../lib/permissions';
import { getStoredActivities } from '../lib/activities';
import { fetchFollowUps, getStoredFollowUps, getFollowUpUrgency } from '../lib/followups';
import { fetchWhatsAppMessages, getStoredWhatsAppMessages } from '../lib/whatsapp';
import { isRewindLiveWindow, shouldAutoOpenRewind, getRewindSeenStorageKey } from '../lib/wrappedStats';
import {
  doesPipelineTrackRevenue,
  formatMoney,
  getLeadDisplayValue,
  isPipelineStageWon
} from '../lib/revenue';
import LeadsView from './LeadsView';
import MessagesView from './MessagesView';
import TodosView from './TodosView';
import LaterOnView from './LaterOnView';
import AdminUsersView from './AdminUsersView';
import MetaIntegrationView from './MetaIntegrationView';
import PipelineSettingsView from './PipelineSettingsView';
import SettingsTemplatesView from './SettingsTemplatesView';
import SettingsBookingView from './SettingsBookingView';
import SettingsProfileView from './SettingsProfileView';
import SettingsGeneralView from './SettingsGeneralView';
import SettingsSecurityView from './SettingsSecurityView';
import SettingsDailyReportView from './SettingsDailyReportView';
import SettingsRecycleBinView from './SettingsRecycleBinView';
import CsvImportView from './CsvImportView';
import BackupsView from './BackupsView';
import AnalyticsView from './AnalyticsView';
import NotificationDrawer from './NotificationDrawer';
import SupportDrawer from './SupportDrawer';
import AiAssistantWidget from './AiAssistantWidget';
import WrappedModal from './WrappedModal';
import CalendarView from './CalendarView';
import GuidedTourOverlay from './tour/GuidedTourOverlay';
import { createAcmeDemoData } from '../lib/tourDemoData';
import { getPhase1TourSteps } from '../lib/tourSteps';
import {
  getTourState,
  isTourDesktopEligible,
  mergeRemoteTourState,
  saveTourState,
  shouldAutoPromptTour
} from '../lib/tourSettings';
import PullToRefresh from './common/PullToRefresh';
import {
  getStoredNotifications,
  clearAllNotifications,
  markAllNotificationsRead,
  addNotification,
  mergeRemoteNotifications,
  upsertRemoteNotification
} from '../lib/notifications';
import {
  getMobileNotificationPermissionState,
  initMobileNotifications,
  notifyAdminsBudgetAlert,
  requestOrOpenNotificationSettings,
  showInstantLocalNotification,
  syncFollowUpLocalNotifications,
  unregisterMobilePushToken
} from '../lib/mobileNotifications';
import { fetchAdAccountBudget } from '../lib/metaSdk';
import { checkAndRunDailyAutoBackup } from '../lib/backups';
import { haptic } from '../lib/haptics';
import {
  hydrateUserPreferences,
  pushUserPreferences,
  applyRemoteWaReadMap
} from '../lib/userPreferences';
import { registerBackHandler } from '../lib/backButton';
import Skeleton from './common/Skeleton';
import '../styles/dashboard.css';
import '../styles/analytics.css';

export default function DashboardView({
  currentUser,
  onLogout,
  company: activeCompanyProp = null,
  onCompanyUpdated,
  onUserUpdated,
  isConversionMode = false,
  isSecurityUpgradeOpen = false,
  savedAccounts = [],
  switchingAccountId = null,
  onSwitchAccount,
  onOpenAddAccount
}) {
  const user = currentUser || {
    name: 'Admin',
    email: 'admin@simplecrm.com',
    role: 'admin'
  };

  const handleCurrentUserUpdated = (updates) => {
    if (!updates || typeof onUserUpdated !== 'function') return;
    onUserUpdated(updates);
  };

  const activeCompanyMeta = activeCompanyProp || getActiveCompany();
  const isAdmin = user.role === 'admin' || hasPermission(user, 'admin', 'manage_users');
  const canViewDashboard = hasPermission(user, 'dashboard', 'view');
  const canViewDashboardDeals = hasPermission(user, 'dashboard', 'view_deals');
  const canViewDashboardActivity = hasPermission(user, 'dashboard', 'view_activity');
  const dashboardScope = getDashboardScope(user);
  const isDashboardGlobal = isAdmin || dashboardScope === 'all';
  const canViewAnalytics = hasPermission(user, 'analytics', 'view');
  const analyticsScope = getAnalyticsScope(user);
  const isAnalyticsGlobal = isAdmin || analyticsScope === 'all';
  const canViewLeads = hasPermission(user, 'leads', 'view');
  const canViewFollowUps = hasPermission(user, 'followups', 'view');
  const followUpScope = getFollowUpScope(user);
  const canViewMessages = hasPermission(user, 'messages', 'view');
  const canViewAllMessages = getMessagesScope(user) === 'all';
  const canViewPipelines = hasPermission(user, 'pipeline', 'view');
  const canManageUsers = hasPermission(user, 'admin', 'manage_users');
  const canManageRouting = hasPermission(user, 'admin', 'manage_routing');
  const canManageMeta = hasPermission(user, 'admin', 'manage_meta');
  const canManageBilling = canUserManageBilling(user, activeCompanyMeta);
  const canViewAdBudget = user.role === 'admin' || hasPermission(user, 'admin', 'view_ad_budget') || canManageMeta;
  const hasAdminAccess = user.role === 'admin' || canManageUsers || canManageRouting || canManageMeta || canViewPipelines;
  const toolsList = [];

  const showMobileThreeDots = true; // LaterOn + AI Assistant (+ Admin if permitted)

  // URL Routing Helpers
  const TAB_ROUTES = {
    dashboard: 'Dashboard',
    analytics: 'Analytics',
    leads: 'Leads',
    followups: 'FollowUps',
    'follow-ups': 'FollowUps',
    calendar: 'Calendar',
    prospecting: 'Leads',
    coldleads: 'Leads',
    discovery: 'Leads',
    messages: 'Messages',
    todos: 'Todos',
    tasks: 'Todos',
    settings: 'Settings',
    lateron: 'LaterOn',
    billing: 'Billing',
    admin: 'Admin',
    operations: 'Operations'
  };

  const getRouteForTab = (tab, adminSub = 'users') => {
    if (tab === 'Billing') {
      return '/billing';
    }
    if (tab === 'Admin') {
      if (adminSub === 'discovery' || adminSub === 'cold_engine') return '/admin/discovery';
      return adminSub === 'users' ? '/admin' : `/admin/${adminSub}`;
    }
    if (tab === 'Operations') {
      const sub = adminSub;
      return sub && sub !== 'overview' && sub !== 'users' ? `/operations/${sub}` : '/operations';
    }
    if (tab === 'Messages') {
      return '/messages';
    }
    if (tab === 'Todos') {
      return '/todos';
    }
    if (tab === 'Settings') {
      return '/settings';
    }
    if (tab === 'FollowUps') {
      return '/follow-ups';
    }
    if (tab === 'Calendar') {
      return '/calendar';
    }
    if (tab === 'Dashboard') {
      return '/dashboard';
    }
    if (tab === 'Analytics') {
      return '/analytics';
    }
    if (tab === 'LaterOn') {
      return '/lateron';
    }
    return `/${tab.toLowerCase()}`;
  };

  const parseLocation = () => {
    const path = window.location.pathname.toLowerCase().replace(/\/$/, '') || '/';
    if (path === '' || path === '/' || path === '/dashboard' || path === '/index.html') {
      const saved = readTenantCache('simplecrm_last_active_tab', null);
      if (saved && saved.tab) {
        return { tab: saved.tab, adminSub: saved.adminSub || 'users', operationsSub: saved.operationsSub || 'overview' };
      }
      return { tab: 'Dashboard', adminSub: 'users', operationsSub: 'overview' };
    }
    if (path === '/dashboard/analytics' || path === '/analytics') {
      return { tab: 'Analytics', adminSub: 'users', operationsSub: 'overview' };
    }
    if (path === '/operations' || path.startsWith('/operations/')) {
      const parts = path.split('/').filter(Boolean);
      let sub = parts[1] || 'overview';
      if (sub === 'vm') sub = 'merchandising';
      if (sub === 'tickets') sub = 'issues';
      if (sub === 'communications') sub = 'broadcasts';
      if (sub === 'aiinsights' || sub === 'ai_insights') sub = 'ai-insights';
      return { tab: 'Operations', operationsSub: sub, adminSub: sub };
    }
    if (path.startsWith('/admin')) {
      const parts = path.split('/').filter(Boolean);
      let sub = parts[1] || 'users';
      if (sub === 'billing') return { tab: 'Billing', adminSub: 'users' };
      if (sub === 'routing' || sub === 'automations' || sub === 'meta') sub = 'integrations';
      if (sub === 'discovery' || sub === 'cold-engine' || sub === 'cold_engine' || sub === 'coldengine' || sub === 'cold-pipelines' || sub === 'coldpipelines') sub = 'discovery';
      return { tab: 'Admin', adminSub: sub };
    }
    const clean = path.replace(/^\//, '');
    if (clean === 'pipelines') {
      return { tab: 'Admin', adminSub: 'stages' };
    }
    const matched = TAB_ROUTES[clean];
    if (matched) {
      return { tab: matched, adminSub: 'users' };
    }
    return { tab: 'Dashboard', adminSub: 'users' };
  };

  const initialLoc = parseLocation();
  const conversionFallbackTab = canManageBilling
    ? 'Billing'
    : (canManageUsers || user.role === 'admin' ? 'Admin' : 'Billing');

  const validInitialTab = (() => {
    const requested = initialLoc.tab;
    if (isConversionMode) {
      if (requested === 'Admin' && (canManageUsers || user.role === 'admin')) return 'Admin';
      if (requested === 'Billing' && canManageBilling) return 'Billing';
      return conversionFallbackTab;
    }
    if (requested === 'Billing' && !canManageBilling) return canViewDashboard ? 'Dashboard' : canViewLeads ? 'Leads' : 'Admin';
    if (requested === 'FollowUps' && !canViewFollowUps) return canViewLeads ? 'Leads' : canViewDashboard ? 'Dashboard' : 'Admin';
    if (requested === 'Pipelines' && !canViewPipelines) return canViewLeads ? 'Leads' : 'Dashboard';
    if (requested === 'Admin' && !hasAdminAccess) return canViewLeads ? 'Leads' : 'Dashboard';
    if (requested === 'Dashboard' && !canViewDashboard) return canViewLeads ? 'Leads' : 'Admin';
    if (requested === 'Analytics' && !canViewAnalytics) return canViewLeads ? 'Leads' : 'Admin';
    if (requested === 'Operations' || requested === 'LaterOn') return canViewDashboard ? 'Dashboard' : canViewLeads ? 'Leads' : 'Admin';
    return requested || (canViewDashboard ? 'Dashboard' : canViewLeads ? 'Leads' : 'Admin');
  })();

  const [activeTab, setActiveTab] = useState(validInitialTab);
  const [hoveredNavIdx, setHoveredNavIdx] = useState(null);
  const [hoverPosIdx, setHoverPosIdx] = useState(0);
  const [canSlideHover, setCanSlideHover] = useState(false);
  const lastActiveNavIdxRef = useRef(0);

  // Leads full-screen focus mode (hides header + sidebar; sidebar peeks on left-edge hover)
  const [isLeadsMaximized, setIsLeadsMaximizedState] = useState(() => {
    try {
      return window.localStorage.getItem('crm_leads_fullscreen_pref') === '1';
    } catch {
      return false;
    }
  });
  const setIsLeadsMaximized = (valueOrUpdater) => {
    setIsLeadsMaximizedState((prev) => {
      const next = typeof valueOrUpdater === 'function' ? valueOrUpdater(prev) : valueOrUpdater;
      try {
        window.localStorage.setItem('crm_leads_fullscreen_pref', next ? '1' : '0');
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };
  const [isFocusPeekOpen, setIsFocusPeekOpen] = useState(false);
  const focusPeekOpenTimerRef = useRef(null);
  const focusPeekCloseTimerRef = useRef(null);
  const isFocusMode = isLeadsMaximized && (activeTab === 'Leads' || activeTab === 'FollowUps');

  const clearFocusPeekTimers = () => {
    if (focusPeekOpenTimerRef.current) {
      clearTimeout(focusPeekOpenTimerRef.current);
      focusPeekOpenTimerRef.current = null;
    }
    if (focusPeekCloseTimerRef.current) {
      clearTimeout(focusPeekCloseTimerRef.current);
      focusPeekCloseTimerRef.current = null;
    }
  };

  const handleFocusEdgeEnter = () => {
    clearFocusPeekTimers();
    focusPeekOpenTimerRef.current = setTimeout(() => {
      setIsFocusPeekOpen(true);
    }, 180);
  };

  const handleFocusEdgeLeave = () => {
    if (focusPeekOpenTimerRef.current) {
      clearTimeout(focusPeekOpenTimerRef.current);
      focusPeekOpenTimerRef.current = null;
    }
  };

  const handleFocusSidebarEnter = () => {
    if (focusPeekCloseTimerRef.current) {
      clearTimeout(focusPeekCloseTimerRef.current);
      focusPeekCloseTimerRef.current = null;
    }
  };

  const handleFocusSidebarLeave = () => {
    if (!isFocusMode) return;
    if (focusPeekCloseTimerRef.current) clearTimeout(focusPeekCloseTimerRef.current);
    focusPeekCloseTimerRef.current = setTimeout(() => {
      setIsFocusPeekOpen(false);
    }, 220);
  };

  // Close peek whenever focus mode ends (focus mode only applies on the Leads tab;
  // the saved preference re-applies automatically when returning to Leads)
  useEffect(() => {
    if (!isFocusMode) {
      clearFocusPeekTimers();
      setIsFocusPeekOpen(false);
    }
    return () => clearFocusPeekTimers();
  }, [isFocusMode]);

  // Esc exits focus mode (unless a modal is open)
  useEffect(() => {
    if (!isFocusMode) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.lead-modal-backdrop, .messages-modal-backdrop, .lead-delete-confirm-modal')) return;
      setIsLeadsMaximized(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFocusMode]);
  const [hoveredSubNavIdx, setHoveredSubNavIdx] = useState(null);
  const [subHoverPosIdx, setSubHoverPosIdx] = useState(0);
  const [canSlideSubHover, setCanSlideSubHover] = useState(false);
  const [settingsSubTab, setSettingsSubTab] = useState('profile');
  const [adminSubTab, setAdminSubTab] = useState(
    isConversionMode
      ? 'users'
      : (initialLoc.adminSub === 'routing' || initialLoc.adminSub === 'automations' || initialLoc.adminSub === 'meta')
        ? 'integrations'
        : (initialLoc.adminSub && initialLoc.adminSub !== 'billing'
          ? initialLoc.adminSub
          : (canManageUsers ? 'users' : 'integrations'))
  );
  const [operationsSubTab, setOperationsSubTab] = useState(
    initialLoc.operationsSub || 'overview'
  );

  const [isWrappedOpen, setIsWrappedOpen] = useState(false);
  const rewindLive = isRewindLiveWindow();
  const [isPipelineConfiguring, setIsPipelineConfiguring] = useState(false);
  const [laterOnPrefill, setLaterOnPrefill] = useState(null);
  const [hasVisitedLaterOn, setHasVisitedLaterOn] = useState(validInitialTab === 'LaterOn');
  const [hasVisitedLeads, setHasVisitedLeads] = useState(validInitialTab === 'Leads');
  const [hasVisitedFollowUps, setHasVisitedFollowUps] = useState(validInitialTab === 'FollowUps');

  useEffect(() => {
    if (activeTab === 'Leads' && canViewLeads) setHasVisitedLeads(true);
    if (activeTab === 'FollowUps' && canViewFollowUps) setHasVisitedFollowUps(true);
  }, [activeTab, canViewLeads, canViewFollowUps]);
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 4500);
  };

  const handleScheduleWithLaterOn = (lead, channel = 'whatsapp') => {
    if (!lead) return;
    setHasVisitedLaterOn(true);
    const cleanPhone = (lead.phone || '').trim();
    const cleanEmail = (lead.email || '').trim();
    const cleanName = (lead.name || '').trim();
    const prefill = {
      channel,
      phone: cleanPhone,
      email: cleanEmail,
      name: cleanName,
      subject: channel === 'email' ? `Follow-up: ${cleanName || 'Discussion'}` : undefined,
      message: channel === 'email'
        ? `Hi ${cleanName || 'there'},\n\nI wanted to follow up regarding our recent discussion.`
        : `Hi ${cleanName || 'there'}, `
    };

    try {
      sessionStorage.setItem('lateron_prefill', JSON.stringify(prefill));
    } catch (e) { }

    setLaterOnPrefill(prefill);
    navigateTo('LaterOn');

    // Also dispatch directly to iframe if it's already mounted in DOM
    setTimeout(() => {
      const lateronIframe = document.getElementById('lateron-iframe');
      if (lateronIframe?.contentWindow) {
        lateronIframe.contentWindow.postMessage({
          type: 'LATERON_PREFILL',
          ...prefill
        }, '*');
      }
    }, 150);
  };

  useEffect(() => {
    if (isConversionMode) {
      const targetTab =
        activeTab === 'Admin' && (canManageUsers || user.role === 'admin')
          ? 'Admin'
          : canManageBilling
            ? 'Billing'
            : conversionFallbackTab;
      if (activeTab !== targetTab || (targetTab === 'Admin' && adminSubTab !== 'users')) {
        navigateTo(targetTab, 'users');
      }
      return;
    }
    if (activeTab === 'Billing' && !canManageBilling) {
      navigateTo(canViewDashboard ? 'Dashboard' : canViewLeads ? 'Leads' : 'Admin');
    }
    if (activeTab === 'FollowUps' && !canViewFollowUps) {
      navigateTo(canViewLeads ? 'Leads' : canViewDashboard ? 'Dashboard' : 'Admin');
    }
  }, [activeTab, adminSubTab, canManageBilling, canManageUsers, canViewFollowUps, isConversionMode, user?.role]);

  const navigateTo = (tabName, subTab = 'users') => {
    haptic.selection();
    let targetTab = tabName;
    let effectiveSub = (subTab === 'meta' || subTab === 'routing' || subTab === 'automations') ? 'integrations' : subTab;

    if (isConversionMode) {
      if (targetTab === 'Admin' && (canManageUsers || user.role === 'admin')) {
        effectiveSub = 'users';
      } else if (canManageBilling) {
        targetTab = 'Billing';
      } else {
        targetTab = conversionFallbackTab;
        effectiveSub = 'users';
      }
    }

    setActiveTab(targetTab);
    if (targetTab === 'LaterOn') {
      setHasVisitedLaterOn(true);
    }
    if (targetTab === 'Admin') {
      setAdminSubTab(effectiveSub);
      if (effectiveSub !== 'stages') {
        setIsPipelineConfiguring(false);
      }
    } else if (targetTab === 'Operations') {
      const opSub = (subTab && subTab !== 'users') ? subTab : (operationsSubTab || 'overview');
      setOperationsSubTab(opSub);
      effectiveSub = opSub;
      setIsPipelineConfiguring(false);
    } else {
      setIsPipelineConfiguring(false);
    }
    const path = getRouteForTab(targetTab, effectiveSub);
    if (window.location.pathname !== path) {
      const currentDepth = Number(window.history.state?.navDepth) || 0;
      window.history.pushState(
        {
          tab: targetTab,
          adminSub: effectiveSub,
          operationsSub: effectiveSub,
          navDepth: currentDepth + 1
        },
        '',
        path
      );
    } else {
      const currentDepth = Number(window.history.state?.navDepth) || 0;
      window.history.replaceState(
        {
          tab: targetTab,
          adminSub: effectiveSub,
          operationsSub: effectiveSub,
          navDepth: currentDepth
        },
        '',
        path
      );
    }
    writeTenantCache('simplecrm_last_active_tab', { tab: targetTab, adminSub: effectiveSub, operationsSub: effectiveSub });
  };

  // Stable callback references so memoized keep-alive Leads/Follow-ups boards never re-render on unrelated Dashboard state changes
  const navigateToRef = useRef(navigateTo);
  navigateToRef.current = navigateTo;
  const stableNavigateTo = useCallback((...args) => navigateToRef.current(...args), []);

  const scheduleLaterOnRef = useRef(handleScheduleWithLaterOn);
  scheduleLaterOnRef.current = handleScheduleWithLaterOn;
  const stableScheduleLaterOn = useCallback((...args) => scheduleLaterOnRef.current(...args), []);

  const stableToggleLeadsMaximize = useCallback(() => setIsLeadsMaximized((prev) => !prev), []);

  useEffect(() => {
    const initialEffectiveSub = validInitialTab === 'Operations' ? (initialLoc.operationsSub || 'overview') : adminSubTab;
    const initialPath = getRouteForTab(validInitialTab, initialEffectiveSub);
    // Always sync the URL + in-app depth so system back can walk the real navigation history
    window.history.replaceState(
      { tab: validInitialTab, adminSub: adminSubTab, operationsSub: operationsSubTab, navDepth: 0 },
      '',
      initialPath
    );
    writeTenantCache('simplecrm_last_active_tab', { tab: validInitialTab, adminSub: adminSubTab, operationsSub: operationsSubTab });

    const handlePopState = () => {
      const state = window.history.state;
      const current = state && state.tab
        ? {
          tab: state.tab,
          adminSub: state.adminSub || 'users',
          operationsSub: state.operationsSub || 'overview'
        }
        : parseLocation();
      if (isConversionMode) {
        const clampedTab =
          current.tab === 'Admin' && (canManageUsers || user.role === 'admin')
            ? 'Admin'
            : conversionFallbackTab;
        setActiveTab(clampedTab);
        setAdminSubTab('users');
        writeTenantCache('simplecrm_last_active_tab', { tab: clampedTab, adminSub: 'users' });
        return;
      }
      setActiveTab(current.tab);
      if (current.tab === 'LaterOn') {
        setHasVisitedLaterOn(true);
      }
      if (current.tab === 'Operations') {
        setOperationsSubTab(current.operationsSub || 'overview');
      }
      setAdminSubTab(current.adminSub);
      writeTenantCache('simplecrm_last_active_tab', { tab: current.tab, adminSub: current.adminSub, operationsSub: current.operationsSub });
    };

    const handleScheduleEvent = (e) => {
      if (e.detail?.lead) {
        handleScheduleWithLaterOn(e.detail.lead, e.detail.channel || 'whatsapp');
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('crm-schedule-lateron', handleScheduleEvent);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('crm-schedule-lateron', handleScheduleEvent);
    };
  }, []);

  const [dealFilter, setDealFilter] = useState('Today');
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [effectiveTheme, setEffectiveTheme] = useState(() => resolveEffectiveTheme(getThemeMode()));

  useEffect(() => {
    const syncTheme = (e) => {
      if (e?.detail?.effective) {
        setEffectiveTheme(e.detail.effective);
      } else {
        setEffectiveTheme(resolveEffectiveTheme(getThemeMode()));
      }
    };
    window.addEventListener('themeModeChanged', syncTheme);
    window.addEventListener('crm-preferences-hydrated', syncTheme);
    return () => {
      window.removeEventListener('themeModeChanged', syncTheme);
      window.removeEventListener('crm-preferences-hydrated', syncTheme);
    };
  }, []);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isMobileActivityOpen, setIsMobileActivityOpen] = useState(false);
  const userMenuRef = useRef(null);

  // In-app Notifications State
  const [isNotifDrawerOpen, setIsNotifDrawerOpen] = useState(false);
  const [notifications, setNotifications] = useState(() => getStoredNotifications());
  const [mobileNotifPermission, setMobileNotifPermission] = useState('granted');

  // In-app Support & Help Hub State
  const [isSupportDrawerOpen, setIsSupportDrawerOpen] = useState(false);

  // Handle in-app back navigation event dispatched by hardware/gesture back button
  useEffect(() => {
    const handleInAppBack = (e) => {
      // 1. Close open mobile more sheet
      if (isMobileMoreOpen) {
        setIsMobileMoreOpen(false);
        e.detail?.handled?.();
        return;
      }
      // 2. Close open mobile activity drawer
      if (isMobileActivityOpen) {
        setIsMobileActivityOpen(false);
        e.detail?.handled?.();
        return;
      }
      // 3. Close open notifications drawer
      if (isNotifDrawerOpen) {
        setIsNotifDrawerOpen(false);
        e.detail?.handled?.();
        return;
      }
      // 3b. Close open support drawer
      if (isSupportDrawerOpen) {
        setIsSupportDrawerOpen(false);
        e.detail?.handled?.();
        return;
      }
      // 4. Close user dropdown menu
      if (showUserMenu) {
        setShowUserMenu(false);
        e.detail?.handled?.();
        return;
      }
      // 5. If pipeline configuring sub-screen is open in Admin
      if (activeTab === 'Admin' && isPipelineConfiguring) {
        setIsPipelineConfiguring(false);
        e.detail?.handled?.();
        return;
      }

      // 6. Walk back through the actual in-app navigation history (previous screen)
      const navDepth = Number(window.history.state?.navDepth) || 0;
      if (navDepth > 0) {
        window.history.back();
        e.detail?.handled?.();
        return;
      }

      // 7. No in-app history left: fall back to default screens without pushing new history
      const replaceRoute = (targetTab, targetSub = 'users') => {
        setActiveTab(targetTab);
        if (targetTab === 'Admin') {
          setAdminSubTab(targetSub);
        } else if (targetTab === 'Operations') {
          setOperationsSubTab(targetSub);
        }
        const path = getRouteForTab(targetTab, targetSub);
        window.history.replaceState(
          { tab: targetTab, adminSub: targetSub, operationsSub: targetSub, navDepth: 0 },
          '',
          path
        );
        writeTenantCache('simplecrm_last_active_tab', {
          tab: targetTab,
          adminSub: targetSub,
          operationsSub: targetSub
        });
      };

      if (activeTab === 'Admin' && adminSubTab !== 'users') {
        replaceRoute('Admin', 'users');
        e.detail?.handled?.();
        return;
      }
      if (activeTab === 'Operations' && operationsSubTab !== 'overview') {
        replaceRoute('Operations', 'overview');
        e.detail?.handled?.();
        return;
      }
      if (activeTab !== 'Dashboard' && !isConversionMode) {
        replaceRoute('Dashboard', 'users');
        e.detail?.handled?.();
        return;
      }
    };

    window.addEventListener('crm-in-app-back', handleInAppBack);
    return () => {
      window.removeEventListener('crm-in-app-back', handleInAppBack);
    };
  }, [activeTab, adminSubTab, operationsSubTab, isPipelineConfiguring, isMobileMoreOpen, isMobileActivityOpen, isNotifDrawerOpen, isSupportDrawerOpen, showUserMenu]);

  // Register specific back handlers when sheets/drawers are open
  useEffect(() => {
    if (isMobileMoreOpen) {
      return registerBackHandler(() => {
        setIsMobileMoreOpen(false);
        return true;
      });
    }
  }, [isMobileMoreOpen]);

  useEffect(() => {
    if (isMobileActivityOpen) {
      return registerBackHandler(() => {
        setIsMobileActivityOpen(false);
        return true;
      });
    }
  }, [isMobileActivityOpen]);

  useEffect(() => {
    if (isNotifDrawerOpen) {
      return registerBackHandler(() => {
        setIsNotifDrawerOpen(false);
        return true;
      });
    }
  }, [isNotifDrawerOpen]);

  useEffect(() => {
    if (isSupportDrawerOpen) {
      return registerBackHandler(() => {
        setIsSupportDrawerOpen(false);
        return true;
      });
    }
  }, [isSupportDrawerOpen]);

  useEffect(() => {
    if (showUserMenu) {
      return registerBackHandler(() => {
        setShowUserMenu(false);
        return true;
      });
    }
  }, [showUserMenu]);

  useEffect(() => {
    const handleNotifAdded = () => {
      setNotifications(getStoredNotifications());
    };
    const handleNotifsUpdated = (e) => {
      setNotifications(e.detail || getStoredNotifications());
    };
    const handleNotifNavigate = (e) => {
      const { actionTab, leadId, lead_id, phone } = e?.detail || {};
      const targetLeadId = leadId || lead_id || null;
      if (actionTab === 'messages') {
        try {
          localStorage.setItem(
            'crm_pending_message_focus',
            JSON.stringify({ phone: phone || null, leadId: targetLeadId })
          );
        } catch {
          // ignore storage errors
        }
        navigateTo('Messages');
        window.dispatchEvent(
          new CustomEvent('crm-open-whatsapp-conversation', {
            detail: { phone: phone || null, leadId: targetLeadId }
          })
        );
        return;
      }
      if (actionTab === 'followups') {
        navigateTo('FollowUps');
      } else if (actionTab === 'calendar') {
        navigateTo('Calendar');
      } else if (actionTab === 'meta') {
        navigateTo('Admin', 'integrations');
      } else {
        navigateTo('Leads');
      }
      if (targetLeadId) {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent('crm-open-lead-detail', {
              detail: { leadId: targetLeadId }
            })
          );
        }, 120);
      }
    };

    const handlePermChanged = (e) => {
      if (e?.detail?.status) {
        setMobileNotifPermission(e.detail.status);
      }
    };

    window.addEventListener('crm-notification-added', handleNotifAdded);
    window.addEventListener('crm-notifications-updated', handleNotifsUpdated);
    window.addEventListener('crm-notification-navigate', handleNotifNavigate);
    window.addEventListener('crm-notification-permission-changed', handlePermChanged);

    getMobileNotificationPermissionState().then((status) => {
      if (status && status !== 'unsupported') {
        setMobileNotifPermission(status);
      }
    });

    return () => {
      window.removeEventListener('crm-notification-added', handleNotifAdded);
      window.removeEventListener('crm-notifications-updated', handleNotifsUpdated);
      window.removeEventListener('crm-notification-navigate', handleNotifNavigate);
      window.removeEventListener('crm-notification-permission-changed', handlePermChanged);
    };
  }, []);

  // Daily Automated Backup Check for Admin
  useEffect(() => {
    if (user?.role === 'admin') {
      checkAndRunDailyAutoBackup(user);
    }
  }, [user?.role]);

  // Dynamic Supabase data states
  const [leads, setLeads] = useState([]);
  const [sidebarFollowUps, setSidebarFollowUps] = useState(() => getStoredFollowUps());
  const [followUpNowTick, setFollowUpNowTick] = useState(0);
  const [deals, setDeals] = useState([]);
  const [pipelinesList, setPipelinesList] = useState([]);
  const [usersList, setUsersList] = useState(() => {
    const parsed = readTenantCache('crm_cached_users', []);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
  });
  const [activities, setActivities] = useState(() => getStoredActivities());
  const [dashboardWaMessages, setDashboardWaMessages] = useState(() => getStoredWhatsAppMessages());
  const [waReadMap, setWaReadMap] = useState(() => readTenantCache('simplecrm_wa_read_map', {}));
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isLoadingUnreadMessages, setIsLoadingUnreadMessages] = useState(true);
  const unreadLoadedCompanyRef = useRef(null);
  const [isDealModalOpen, setIsDealModalOpen] = useState(false);
  const [isSubmittingDeal, setIsSubmittingDeal] = useState(false);
  const [tourPhase, setTourPhase] = useState(null); // null | 'welcome' | 'intro' | 'active' | 'complete'
  const [isDesktopTourEligible, setIsDesktopTourEligible] = useState(() => isTourDesktopEligible());
  const [tourPrefsReady, setTourPrefsReady] = useState(false);
  const tourAutoPromptedRef = useRef(false);
  const isTourDemoActive =
    isDesktopTourEligible &&
    (tourPhase === 'intro' || tourPhase === 'active' || tourPhase === 'complete');

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleResize = () => setIsDesktopTourEligible(isTourDesktopEligible());
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!isDesktopTourEligible && tourPhase) {
      setTourPhase(null);
    }
  }, [isDesktopTourEligible, tourPhase]);

  // New Deal form states
  const [dealCompany, setDealCompany] = useState('');
  const [dealStage, setDealStage] = useState('Discovery');
  const [dealValue, setDealValue] = useState('');
  const [dealPeriod, setDealPeriod] = useState('Today');

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch live leads & deals & users & pipelines from Supabase + subscribe to realtime
  const activeCompanyId = getActiveCompanyId() || user?.company_id || null;

  // Hydrate synced General settings & read states from the signed-in user's profile + realtime
  useEffect(() => {
    if (!user?.id) return;
    let isMounted = true;
    setTourPrefsReady(false);
    tourAutoPromptedRef.current = false;

    hydrateUserPreferences(user.id).then((res) => {
      if (isMounted && res?.ok) {
        setTourPrefsReady(true);
      }
    });

    const prefsChannel = supabase
      .channel(`user-prefs-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'crm_users',
          filter: `id=eq.${user.id}`
        },
        (payload) => {
          const prefs = payload?.new?.preferences;
          if (prefs?.waReadMap) {
            applyRemoteWaReadMap(prefs.waReadMap);
          }
          if (prefs?.onboardingTour) {
            mergeRemoteTourState(user.id, prefs.onboardingTour);
            if (getTourState(user.id).status !== 'pending') {
              setTourPhase((prev) => (prev === 'welcome' ? null : prev));
            }
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(prefsChannel);
    };
  }, [user?.id]);

  // Mobile Push + Persistent Notification Inbox Sync (Supabase user_notifications)
  useEffect(() => {
    if (!activeCompanyId || !user?.id) return;
    let isMounted = true;

    initMobileNotifications(user);

    supabase
      .from('user_notifications')
      .select('*')
      .eq('company_id', activeCompanyId)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (isMounted && !error && Array.isArray(data)) {
          mergeRemoteNotifications(data);
        }
      })
      .catch(() => { });

    const notifChannel = supabase
      .channel(`user-notifs-${activeCompanyId}-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${user.id}`
        },
        (payload) => {
          if (!isMounted || !payload?.new) return;
          const row = payload.new;
          if (row.company_id && row.company_id !== activeCompanyId) return;
          upsertRemoteNotification(row);
          showInstantLocalNotification({
            idKey: row.id ? `notif_${row.id}` : undefined,
            title: row.title || 'Notification',
            body: row.message || '',
            eventType: row.event_type || 'info',
            extra: {
              ...(row.metadata || {}),
              leadId: row.lead_id || row.metadata?.lead_id || '',
              actionTab:
                row.metadata?.action_tab ||
                (String(row.event_type || '').startsWith('followup') ? 'followups' : 'leads')
            }
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${user.id}`
        },
        (payload) => {
          if (!isMounted || !payload?.new) return;
          const row = payload.new;
          if (row.company_id && row.company_id !== activeCompanyId) return;
          const current = getStoredNotifications();
          const updated = current.map((n) =>
            String(n.id) === String(row.id) ? { ...n, read: Boolean(row.read) } : n
          );
          try {
            writeTenantCache('simplecrm_notifications', updated.slice(0, 50));
          } catch { }
          window.dispatchEvent(new CustomEvent('crm-notifications-updated', { detail: updated }));
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'user_notifications',
          filter: `user_id=eq.${user.id}`
        },
        (payload) => {
          if (!isMounted || !payload?.old?.id) return;
          const deletedId = String(payload.old.id);
          const remaining = getStoredNotifications().filter((n) => String(n.id) !== deletedId);
          try {
            writeTenantCache('simplecrm_notifications', remaining.slice(0, 50));
          } catch { }
          window.dispatchEvent(new CustomEvent('crm-notifications-updated', { detail: remaining }));
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(notifChannel);
    };
  }, [activeCompanyId, user?.id]);

  // Schedule on-device Android follow-up reminders when follow-ups or leads sync
  useEffect(() => {
    if (!canViewFollowUps || !user?.id) return;
    syncFollowUpLocalNotifications(sidebarFollowUps, leads, user);
  }, [canViewFollowUps, sidebarFollowUps, leads, user?.id]);

  useEffect(() => {
    if (!canViewFollowUps || !activeCompanyId) return;
    let isMounted = true;

    fetchFollowUps().then((data) => {
      if (isMounted && Array.isArray(data)) setSidebarFollowUps(data);
    });

    const handleFollowUpsUpdated = (e) => {
      if (e?.detail?.deleted && e?.detail?.id) {
        setSidebarFollowUps((prev) => prev.filter((f) => f.id !== e.detail.id));
      } else {
        setSidebarFollowUps(getStoredFollowUps());
      }
      fetchFollowUps().then((data) => {
        if (isMounted && Array.isArray(data)) {
          const result =
            e?.detail?.deleted && e?.detail?.id
              ? data.filter((f) => f.id !== e.detail.id)
              : data;
          setSidebarFollowUps(result);
        }
      });
    };

    window.addEventListener('crm-followups-updated', handleFollowUpsUpdated);

    const followUpsChannel = supabase
      .channel(`follow-ups-${activeCompanyId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'follow_ups',
          filter: `company_id=eq.${activeCompanyId}`
        },
        (payload) => {
          if (payload?.eventType === 'DELETE' && payload?.old?.id) {
            const deletedId = String(payload.old.id);
            setSidebarFollowUps((prev) => prev.filter((f) => String(f.id) !== deletedId));
          }
          fetchFollowUps().then((data) => {
            if (isMounted && Array.isArray(data)) {
              setSidebarFollowUps(data);
            }
          });
        }
      )
      .subscribe();

    const tickInterval = setInterval(() => {
      setFollowUpNowTick((t) => t + 1);
    }, 60000);
    return () => {
      isMounted = false;
      clearInterval(tickInterval);
      supabase.removeChannel(followUpsChannel);
      window.removeEventListener('crm-followups-updated', handleFollowUpsUpdated);
    };
  }, [canViewFollowUps, activeCompanyId]);

  const [followUpBadgeFilter, setFollowUpBadgeFilter] = useState(() => {
    const userKey = String(user?.id || user?.email || 'anon').toLowerCase().trim();
    const isRep = isUserInSalesLeaderboard(user);
    const defaultOwner = (followUpScope === 'all' && !isRep) ? 'all' : 'my';
    if (followUpScope !== 'all') return { followUpOwnerFilter: 'my', selectedFilterUser: null };
    const saved = readTenantCache(`crm_leads_filters_v1_${userKey}_followups`, null, activeCompanyId);
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const owner = saved.followUpOwnerFilter;
      if (owner === 'all' || owner === 'my' || (owner === 'by_user' && saved.selectedFilterUser)) {
        return {
          followUpOwnerFilter: owner,
          selectedFilterUser: owner === 'by_user' ? saved.selectedFilterUser : null
        };
      }
    }
    return { followUpOwnerFilter: defaultOwner, selectedFilterUser: null };
  });

  useEffect(() => {
    const userKey = String(user?.id || user?.email || 'anon').toLowerCase().trim();
    const isRep = isUserInSalesLeaderboard(user);
    const defaultOwner = (followUpScope === 'all' && !isRep) ? 'all' : 'my';
    const syncFromCache = (payload) => {
      if (followUpScope !== 'all') {
        setFollowUpBadgeFilter({ followUpOwnerFilter: 'my', selectedFilterUser: null });
        return;
      }
      const saved =
        payload && typeof payload === 'object'
          ? payload
          : readTenantCache(`crm_leads_filters_v1_${userKey}_followups`, null, activeCompanyId);
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        const owner = saved.followUpOwnerFilter;
        if (owner === 'all' || owner === 'my' || (owner === 'by_user' && saved.selectedFilterUser)) {
          setFollowUpBadgeFilter({
            followUpOwnerFilter: owner,
            selectedFilterUser: owner === 'by_user' ? saved.selectedFilterUser : null
          });
          return;
        }
      }
      setFollowUpBadgeFilter({ followUpOwnerFilter: defaultOwner, selectedFilterUser: null });
    };

    syncFromCache();
    const handleFilterUpdated = (e) => syncFromCache(e?.detail);
    window.addEventListener('crm-followup-filter-updated', handleFilterUpdated);
    return () => window.removeEventListener('crm-followup-filter-updated', handleFilterUpdated);
  }, [user?.id, user?.email, followUpScope, activeCompanyId]);

  const { dueFollowUpsCount, overdueFollowUpsCount } = useMemo(() => {
    if (!canViewFollowUps || !Array.isArray(sidebarFollowUps)) {
      return { dueFollowUpsCount: 0, overdueFollowUpsCount: 0 };
    }
    const targetOwner =
      followUpScope === 'self'
        ? user
        : followUpBadgeFilter.followUpOwnerFilter === 'my'
          ? user
          : followUpBadgeFilter.followUpOwnerFilter === 'by_user' && followUpBadgeFilter.selectedFilterUser
            ? followUpBadgeFilter.selectedFilterUser
            : null;
    const targetName = (targetOwner?.name || '').trim().toLowerCase();
    let overdue = 0;
    let today = 0;

    sidebarFollowUps.forEach((item) => {
      if (!item || item.status === 'completed') return;
      if (targetOwner) {
        const isCreatedByTarget =
          item.created_by &&
          targetName &&
          item.created_by.trim().toLowerCase() === targetName;
        const matchedLead = item.lead_id
          ? leads.find((l) => String(l.id) === String(item.lead_id))
          : item.lead_name
            ? leads.find((l) => l.name?.toLowerCase() === item.lead_name?.toLowerCase())
            : null;
        const isAssignedLead = matchedLead ? isLeadAssignedToUser(matchedLead, targetOwner) : false;
        if (!isCreatedByTarget && !isAssignedLead) return;
      }
      const urgency = getFollowUpUrgency(item.due_date);
      if (urgency === 'overdue') overdue += 1;
      else if (urgency === 'today') today += 1;
    });

    return { dueFollowUpsCount: overdue + today, overdueFollowUpsCount: overdue };
  }, [sidebarFollowUps, leads, followUpScope, followUpBadgeFilter, canViewFollowUps, user, followUpNowTick]);

  useEffect(() => {
    if (!shouldAutoOpenRewind() || !user) return;
    const key = getRewindSeenStorageKey(user, activeCompanyId);
    try {
      if (!localStorage.getItem(key)) {
        setIsWrappedOpen(true);
      }
    } catch (e) {
      // ignore storage errors
    }
  }, [rewindLive, user?.id, activeCompanyId]);

  const handleCloseWrapped = () => {
    if (user) {
      const key = getRewindSeenStorageKey(user, activeCompanyId);
      try {
        localStorage.setItem(key, '1');
      } catch (e) {
        // ignore storage errors
      }
    }
    setIsWrappedOpen(false);
  };

  useEffect(() => {
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) {
      setIsLoadingData(false);
      return;
    }

    const fetchDashboardData = async () => {
      try {
        const [leadsRes, dealsRes, usersRes, pipesRes] = await Promise.all([
          supabase.from('leads').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
          supabase.from('deals').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
          supabase.from('crm_users').select('id, name, email, role, permissions, created_at').eq('company_id', companyId).order('created_at', { ascending: true }),
          supabase.from('pipelines').select('*').eq('company_id', companyId).order('is_default', { ascending: false })
        ]);

        if (isMounted) {
          if (leadsRes.data) setLeads(leadsRes.data);
          if (dealsRes.data) setDeals(dealsRes.data);
          if (pipesRes.data) setPipelinesList(pipesRes.data);
          if (usersRes.data) {
            setUsersList(usersRes.data);
            writeTenantCache('crm_cached_users', usersRes.data, companyId);
          }
        }
      } catch (err) {
        console.warn('Dashboard data fetch note:', err);
      } finally {
        if (isMounted) {
          setIsLoadingData(false);
        }
      }
    };

    fetchDashboardData();

    // Subscribe to realtime database changes
    const channel = supabase
      .channel('dashboard-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads', filter: `company_id=eq.${companyId}` }, (payload) => {
        if (!isMounted) return;
        if (payload.eventType === 'INSERT') {
          setLeads((prev) => prev.some((l) => l.id === payload.new.id) ? prev : [payload.new, ...prev]);
        } else if (payload.eventType === 'DELETE') {
          setLeads((prev) => prev.filter((l) => l.id !== payload.old.id));
        } else if (payload.eventType === 'UPDATE') {
          setLeads((prev) => prev.map((l) => (l.id === payload.new.id ? payload.new : l)));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deals', filter: `company_id=eq.${companyId}` }, (payload) => {
        if (!isMounted) return;
        if (payload.eventType === 'INSERT') {
          setDeals((prev) => prev.some((d) => d.id === payload.new.id) ? prev : [payload.new, ...prev]);
        } else if (payload.eventType === 'DELETE') {
          setDeals((prev) => prev.filter((d) => d.id !== payload.old.id));
        } else if (payload.eventType === 'UPDATE') {
          setDeals((prev) => prev.map((d) => (d.id === payload.new.id ? payload.new : d)));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_users', filter: `company_id=eq.${companyId}` }, (payload) => {
        if (!isMounted) return;
        if (payload.eventType === 'INSERT') {
          setUsersList((prev) => prev.some((u) => u.id === payload.new.id) ? prev : [...prev, payload.new]);
        } else if (payload.eventType === 'DELETE') {
          setUsersList((prev) => prev.filter((u) => u.id !== payload.old.id));
        } else if (payload.eventType === 'UPDATE') {
          setUsersList((prev) => prev.map((u) => (u.id === payload.new.id ? payload.new : u)));
          if (payload.new.id === user?.id) {
            handleCurrentUserUpdated({ role: payload.new.role, permissions: payload.new.permissions });
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pipelines', filter: `company_id=eq.${companyId}` }, (payload) => {
        if (!isMounted) return;
        if (payload.eventType === 'INSERT') {
          setPipelinesList((prev) => prev.some((p) => p.id === payload.new.id) ? prev : [...prev, payload.new]);
        } else if (payload.eventType === 'DELETE') {
          setPipelinesList((prev) => prev.filter((p) => p.id !== payload.old.id));
        } else if (payload.eventType === 'UPDATE') {
          setPipelinesList((prev) => prev.map((p) => (p.id === payload.new.id ? payload.new : p)));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follow_ups', filter: `company_id=eq.${companyId}` }, (payload) => {
        if (!isMounted) return;
        if (payload.eventType === 'INSERT') {
          setSidebarFollowUps((prev) => prev.some((f) => f.id === payload.new.id) ? prev : [payload.new, ...prev]);
        } else if (payload.eventType === 'DELETE') {
          setSidebarFollowUps((prev) => prev.filter((f) => f.id !== payload.old.id));
        } else if (payload.eventType === 'UPDATE') {
          setSidebarFollowUps((prev) => prev.map((f) => (f.id === payload.new.id ? payload.new : f)));
        }
      })
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [activeCompanyId]);

  // Load WhatsApp messages & keep unread state live on Dashboard
  useEffect(() => {
    if (!canViewMessages || !activeCompanyId) {
      setIsLoadingUnreadMessages(false);
      return;
    }
    let isMounted = true;

    const refreshReadMap = () => {
      const stored = readTenantCache('simplecrm_wa_read_map', {}, activeCompanyId);
      if (isMounted) setWaReadMap(stored && typeof stored === 'object' ? stored : {});
    };

    if (activeTab === 'Dashboard') {
      refreshReadMap();
    }

    const isInitialCompanyLoad = unreadLoadedCompanyRef.current !== activeCompanyId;
    if (isInitialCompanyLoad) {
      setIsLoadingUnreadMessages(true);
    }

    (async () => {
      try {
        const fetched = await fetchWhatsAppMessages();
        if (isMounted && Array.isArray(fetched)) {
          setDashboardWaMessages(fetched);
        }
      } finally {
        if (isMounted && isInitialCompanyLoad) {
          unreadLoadedCompanyRef.current = activeCompanyId;
          setIsLoadingUnreadMessages(false);
        }
      }
    })();

    const handleReadMapUpdated = (e) => {
      if (!isMounted) return;
      if (e?.detail && typeof e.detail === 'object') {
        setWaReadMap(e.detail);
      } else {
        refreshReadMap();
      }
    };
    window.addEventListener('crm-wa-read-map-updated', handleReadMapUpdated);

    const waChannel = supabase
      .channel(`dashboard-wa-${activeCompanyId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'whatsapp_messages', filter: `company_id=eq.${activeCompanyId}` },
        (payload) => {
          if (!isMounted || !payload?.new) return;
          setDashboardWaMessages((prev) =>
            prev.some((m) => m.id === payload.new.id) ? prev : [payload.new, ...prev]
          );
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      window.removeEventListener('crm-wa-read-map-updated', handleReadMapUpdated);
      supabase.removeChannel(waChannel);
    };
  }, [canViewMessages, activeCompanyId, activeTab]);

  // Background Meta Lead Sync bridge (delivers new leads every 2 min while App Review / webhook queue is pending)
  useEffect(() => {
    if (isConversionMode || !activeCompanyId) return;
    let isDisposed = false;
    let inFlight = false;

    const runSilentMetaSync = async () => {
      if (isDisposed || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      const metaCached = readTenantCache('crm_cached_meta_config', null, activeCompanyId);
      if (metaCached && metaCached.is_connected === false && !metaCached.page_id) {
        return;
      }

      const executeSync = async () => {
        if (isDisposed) return;
        const syncStampKey = tenantStorageKey('crm_meta_last_lead_sync_at', activeCompanyId);
        try {
          const lastRun = Number(localStorage.getItem(syncStampKey) || '0');
          if (lastRun && Date.now() - lastRun < 110000) return;
          localStorage.setItem(syncStampKey, String(Date.now()));
        } catch (e) { }

        await supabase.functions.invoke('meta-webhook', {
          body: { action: 'sync_recent_leads', lookback_hours: 48 }
        });
      };

      inFlight = true;
      try {
        if (typeof navigator !== 'undefined' && navigator.locks?.request) {
          await navigator.locks.request(
            `crm_meta_lead_sync_${activeCompanyId}`,
            { ifAvailable: true },
            async (lock) => {
              if (!lock) return;
              await executeSync();
            }
          );
        } else {
          await executeSync();
        }
      } catch (err) {
        // Silent background fallback
      } finally {
        inFlight = false;
      }
    };

    const bootTimer = setTimeout(runSilentMetaSync, 2500);
    const pollTimer = setInterval(runSilentMetaSync, 120000);

    return () => {
      isDisposed = true;
      clearTimeout(bootTimer);
      clearInterval(pollTimer);
    };
  }, [activeCompanyId, isConversionMode]);

  // Subscribe to real-time activity events & pipeline creation
  useEffect(() => {
    const handlePipelineCreated = (e) => {
      const pipe = e.detail?.pipeline || e.detail;
      if (pipe && pipe.id) {
        setPipelinesList((prev) => [pipe, ...prev.filter(p => p.id !== pipe.id)]);
      }
    };
    window.addEventListener('crm:pipeline_created', handlePipelineCreated);

    const handleActivityLogged = (e) => {
      if (e.detail) {
        setActivities((prev) => [e.detail, ...prev.filter((a) => a.id !== e.detail.id)].slice(0, 50));
      }
    };
    window.addEventListener('crm-activity-logged', handleActivityLogged);

    const handleLeadUpdated = (e) => {
      const { leadId, patch } = e.detail || {};
      if (!leadId || !patch) return;
      setLeads((prev) =>
        prev.map((l) => (String(l.id) === String(leadId) ? { ...l, ...patch } : l))
      );
    };
    window.addEventListener('crm-lead-updated', handleLeadUpdated);

    const handleStorage = (e) => {
      const scopedActivitiesKey = tenantStorageKey('crm_lead_activities');
      if (scopedActivitiesKey && e.key === scopedActivitiesKey) {
        setActivities(getStoredActivities());
      }
    };
    window.addEventListener('storage', handleStorage);

    // Optional: fetch recent activities from Supabase
    (async () => {
      try {
        const companyId = getActiveCompanyId();
        if (companyId) {
          const { data } = await supabase
            .from('lead_activities')
            .select('*')
            .eq('company_id', companyId)
            .order('created_at', { ascending: false })
            .limit(30);
          if (data && data.length > 0) {
            setActivities((prev) => {
              const map = new Map();
              [...prev, ...data].forEach((item) => {
                if (item.id) map.set(item.id, item);
              });
              return Array.from(map.values()).sort(
                (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
              );
            });
          }
        }
      } catch (err) {
        // Table might not exist yet
      }
    })();

    return () => {
      window.removeEventListener('crm:pipeline_created', handlePipelineCreated);
      window.removeEventListener('crm-activity-logged', handleActivityLogged);
      window.removeEventListener('crm-lead-updated', handleLeadUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Format relative time for activities
  const formatRelativeTime = (timestamp) => {
    if (!timestamp) return 'Recently';
    const diff = Date.now() - new Date(timestamp).getTime();
    if (isNaN(diff) || diff < 0) return 'Recently';
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  // Format INR currency values
  const formatINR = (val) => {
    const num = Number(val);
    if (!num || num === 0) return '₹0';
    if (num >= 10000000) {
      return `₹${(num / 10000000).toFixed(2)} Cr`;
    }
    if (num >= 100000) {
      return `₹${(num / 100000).toFixed(1)} L`;
    }
    return `₹${num.toLocaleString('en-IN')}`;
  };

  // Virtual "Acme" demo sandbox data (in-memory only, never touches Supabase)
  const acmeDemoData = useMemo(
    () => (isTourDemoActive ? createAcmeDemoData(user) : null),
    [isTourDemoActive, user?.id, user?.name, user?.email, user?.role]
  );

  const effectiveLeads = acmeDemoData ? acmeDemoData.leads : leads;
  const effectiveDeals = acmeDemoData ? acmeDemoData.deals : deals;
  const effectivePipelines = acmeDemoData ? acmeDemoData.pipelinesList : pipelinesList;
  const effectiveActivities = acmeDemoData ? acmeDemoData.activities : activities;
  const effectiveFollowUps = acmeDemoData ? acmeDemoData.followUps : sidebarFollowUps;
  const effectiveWaMessages = acmeDemoData ? acmeDemoData.waMessages : dashboardWaMessages;
  const effectiveWaReadMap = acmeDemoData ? acmeDemoData.waReadMap : waReadMap;
  const effectiveUsers = acmeDemoData ? acmeDemoData.usersList : usersList;
  const effectiveLoadingData = isTourDemoActive ? false : isLoadingData;
  const effectiveUnreadLoading = isTourDemoActive ? false : (isLoadingData || isLoadingUnreadMessages);

  const canViewWorkReports = hasPermission(user, 'work_reports', 'view');
  const tourSteps = useMemo(
    () =>
      getPhase1TourSteps({
        isMobile: !isDesktopTourEligible,
        canViewDashboard,
        canViewLeads,
        canViewFollowUps,
        canViewMessages,
        canViewAnalytics,
        isAnalyticsGlobal,
        canViewAdBudget,
        canViewDashboardDeals,
        canViewDashboardActivity,
        canViewWorkReports,
        hasAdminAccess,
        isAdmin: user?.role === 'admin',
        canViewPipelines,
        canManageBilling,
        canManageUsers,
        canManageMeta
      }),
    [
      isDesktopTourEligible,
      tourPhase,
      canViewDashboard,
      canViewLeads,
      canViewFollowUps,
      canViewMessages,
      canViewAnalytics,
      isAnalyticsGlobal,
      canViewAdBudget,
      canViewDashboardDeals,
      canViewDashboardActivity,
      canViewWorkReports,
      hasAdminAccess,
      user?.role,
      canViewPipelines,
      canManageBilling,
      canManageUsers,
      canManageMeta
    ]
  );

  const startGuidedTour = useCallback(() => {
    if (!isDesktopTourEligible) return;
    setShowUserMenu(false);
    setIsNotifDrawerOpen(false);
    setIsSupportDrawerOpen(false);
    if (user?.id && getTourState(user.id).status === 'pending') {
      saveTourState(user.id, { status: 'dismissed' });
      pushUserPreferences(user.id);
    }
    if (canViewDashboard) {
      navigateTo('Dashboard');
    }
    setTourPhase('intro');
  }, [isDesktopTourEligible, user?.id, canViewDashboard]);

  const handleDismissTourWelcome = useCallback(() => {
    saveTourState(user?.id, { status: 'dismissed' });
    if (user?.id) pushUserPreferences(user.id);
    setTourPhase(null);
  }, [user?.id]);

  const handleCompleteTour = useCallback(() => {
    saveTourState(user?.id, { status: 'completed' });
    if (user?.id) pushUserPreferences(user.id);
    setTourPhase('complete');
  }, [user?.id]);

  const handleExitTour = useCallback(() => {
    if (tourPhase === 'intro' || tourPhase === 'active') {
      saveTourState(user?.id, { status: 'dismissed' });
      if (user?.id) pushUserPreferences(user.id);
    }
    setTourPhase(null);
    if (canViewDashboard) {
      navigateTo('Dashboard');
    }
  }, [tourPhase, user?.id, canViewDashboard]);

  // Auto-prompt first-login Guided Tour on desktop web once remote prefs have hydrated
  useEffect(() => {
    if (
      !isDesktopTourEligible ||
      !tourPrefsReady ||
      isLoadingData ||
      isSecurityUpgradeOpen ||
      tourAutoPromptedRef.current ||
      tourPhase ||
      tourSteps.length === 0
    ) {
      return;
    }
    if (shouldAutoPromptTour(user?.id, { isConversionMode, isSecurityUpgradeOpen })) {
      tourAutoPromptedRef.current = true;
      setTourPhase('welcome');
    }
  }, [
    isDesktopTourEligible,
    tourPrefsReady,
    isLoadingData,
    isSecurityUpgradeOpen,
    user?.id,
    isConversionMode,
    tourPhase,
    tourSteps.length
  ]);

  // Exclude discovery/cold leads from all dashboard & analytics data measurements
  const coldPipelineIds = useMemo(() => {
    const set = new Set();
    (effectivePipelines || []).forEach((p) => {
      if (p.pipeline_type === 'cold' && p.id) set.add(p.id);
    });
    return set;
  }, [effectivePipelines]);

  const measuredLeads = useMemo(
    () => (effectiveLeads || []).filter((l) => l.pipeline_type !== 'cold' && !coldPipelineIds.has(l.pipeline_id)),
    [effectiveLeads, coldPipelineIds]
  );

  // Scoped leads & deals based on user permissions
  const scopedLeads = useMemo(() => {
    if (isDashboardGlobal) return measuredLeads;
    const userName = (user.name || '').toLowerCase().trim();
    const userEmail = (user.email || '').toLowerCase().trim();
    const userId = (user.id || '').toLowerCase().trim();
    return measuredLeads.filter((l) => {
      const assigned = (l.assigned_to || l.assignedTo || '').toLowerCase().trim();
      return assigned && (assigned === userName || assigned === userEmail || (userId && assigned === userId));
    });
  }, [measuredLeads, isDashboardGlobal, user]);

  const scopedDeals = useMemo(() => {
    if (isDashboardGlobal) return effectiveDeals;
    const userName = (user.name || '').toLowerCase().trim();
    const userEmail = (user.email || '').toLowerCase().trim();
    const userId = (user.id || '').toLowerCase().trim();
    return effectiveDeals.filter((d) => {
      const assigned = (d.assigned_to || d.assignedTo || d.owner || '').toLowerCase().trim();
      return assigned && (assigned === userName || assigned === userEmail || (userId && assigned === userId));
    });
  }, [effectiveDeals, isDashboardGlobal, user]);

  // Analytics leads & deals based on analytics permission scope
  const analyticsLeads = useMemo(() => {
    if (isAnalyticsGlobal) return measuredLeads;
    return scopedLeads;
  }, [measuredLeads, scopedLeads, isAnalyticsGlobal]);

  const analyticsDeals = useMemo(() => {
    if (isAnalyticsGlobal) return effectiveDeals;
    return scopedDeals;
  }, [effectiveDeals, scopedDeals, isAnalyticsGlobal]);

  // Pipeline metrics computed dynamically from scoped deals and leads with pipeline stage triggers
  const pipelineMetrics = useMemo(() => {
    const wonStageSet = new Set();
    const lostStageSet = new Set();
    (effectivePipelines || []).forEach((p) => {
      (p.stages || []).forEach((st) => {
        if (!st) return;
        const sId = String(st.id || '').trim().toLowerCase();
        const sLabel = String(st.label || st.name || '').trim().toLowerCase();
        if (st.is_won || /(won|onboarded|converted|partner onboarded)/i.test(sLabel)) {
          if (sId) wonStageSet.add(sId);
          if (sLabel) wonStageSet.add(sLabel);
        }
        if (st.is_lost || /(lost|not interested|disqualified|rejected)/i.test(sLabel)) {
          if (sId) lostStageSet.add(sId);
          if (sLabel) lostStageSet.add(sLabel);
        }
      });
    });

    const isWon = (item) => {
      const st = String(item.stage || '').toLowerCase().trim();
      const status = String(item.status || '').toLowerCase().trim();
      return status === 'won' || st === 'closed won' || st === 'won' || wonStageSet.has(st);
    };

    const isLost = (item) => {
      const st = String(item.stage || '').toLowerCase().trim();
      const status = String(item.status || '').toLowerCase().trim();
      return status === 'lost' || st === 'closed lost' || st === 'lost' || lostStageSet.has(st);
    };

    // Use leads as single source of truth for revenue/pipeline value (legacy deals table deprecated)
    const pipeById = new Map((effectivePipelines || []).map((p) => [p.id, p]));
    const totalVal = scopedLeads
      .filter((l) => !isLost(l))
      .reduce((sum, l) => {
        const pipe = pipeById.get(l.pipeline_id) || null;
        if (pipe && doesPipelineTrackRevenue(pipe)) {
          return sum + getLeadDisplayValue(l, pipe);
        }
        return sum + (Number(l.closed_value ?? l.deal_value ?? l.value) || 0);
      }, 0);

    const wonCount = scopedLeads.filter(isWon).length;
    const lostCount = scopedLeads.filter(isLost).length;
    const totalClosed = wonCount + lostCount;
    const winRate =
      totalClosed > 0
        ? Math.round((wonCount / totalClosed) * 100)
        : scopedLeads.length > 0
          ? Math.round((wonCount / scopedLeads.length) * 100)
          : 0;

    const activeCount = scopedLeads.filter((l) => !isLost(l) && !isWon(l)).length;
    const companyCurrency = activeCompanyProp?.currency || 'INR';

    return {
      totalValFormatted: formatMoney(totalVal, companyCurrency),
      activeDealsCount: activeCount > 0 ? activeCount : scopedLeads.length,
      winRateFormatted: `${winRate}%`
    };
  }, [scopedLeads, effectivePipelines, activeCompanyProp?.currency]);

  // Lead conversion metrics computed dynamically from scoped leads
  const conversionMetrics = useMemo(() => {
    const totalLeads = scopedLeads.length;
    const contactedCount = scopedLeads.filter((l) => l.stage === 'contacted').length;
    const qualifiedCount = scopedLeads.filter((l) => l.stage === 'qualified').length;
    const proposalCount = scopedLeads.filter((l) => l.stage === 'proposal').length;

    return [
      {
        label: isDashboardGlobal ? 'Inbound Leads' : 'My Leads',
        count: totalLeads,
        sub: totalLeads > 0 ? (isDashboardGlobal ? '100% total pool' : '100% assigned') : '0 leads'
      },
      {
        label: 'Contacted',
        count: contactedCount,
        sub: totalLeads > 0 ? `${Math.round((contactedCount / totalLeads) * 100)}% reached` : '0% reached'
      },
      {
        label: 'Qualified',
        count: qualifiedCount,
        sub: totalLeads > 0 ? `${Math.round((qualifiedCount / totalLeads) * 100)}% qualified` : '0% qualified'
      },
      {
        label: 'Proposals Out',
        count: proposalCount,
        sub: totalLeads > 0 ? `${Math.round((proposalCount / totalLeads) * 100)}% converted` : '0% converted'
      }
    ];
  }, [scopedLeads, isDashboardGlobal]);

  // Filtered deals for current tab ('Today', 'This Week', 'This Month')
  const filteredDeals = useMemo(() => {
    return scopedDeals.filter((d) => (d.period || 'Today') === dealFilter);
  }, [scopedDeals, dealFilter]);

  // Recent dynamic activity feed from scoped activities, leads, and deals
  const dynamicActivities = useMemo(() => {
    const items = [];
    const userName = (user.name || '').toLowerCase().trim();
    const userEmail = (user.email || '').toLowerCase().trim();
    const userId = (user.id || '').toLowerCase().trim();

    // 1. Pipeline Stage Change Activities
    const scopedActivities = isDashboardGlobal
      ? effectiveActivities
      : effectiveActivities.filter((act) => {
        const assigned = (act.assigned_to || '').toLowerCase().trim();
        return !assigned || assigned === userName || assigned === userEmail || (userId && assigned === userId);
      });

    scopedActivities.forEach((act) => {
      items.push({
        id: act.id,
        icon: GitBranch,
        sortTime: new Date(act.created_at || Date.now()).getTime(),
        text: (
          <>
            Stage changed: <strong>{act.lead_name}</strong> moved to <strong>{act.to_stage}</strong>
          </>
        ),
        time: formatRelativeTime(act.created_at)
      });
    });

    // 2. Deals Activities
    scopedDeals.slice(0, 3).forEach((d) => {
      items.push({
        id: `deal-${d.id}`,
        icon: Briefcase,
        sortTime: new Date(d.created_at || Date.now()).getTime() - 60000,
        text: (
          <>
            Deal in {d.stage}: <strong>{d.company}</strong> for {formatINR(d.value)}
          </>
        ),
        time: d.created_at ? formatRelativeTime(d.created_at) : 'Recently'
      });
    });

    // 3. Inbound Leads Assigned Activities
    scopedLeads.slice(0, 3).forEach((l) => {
      let sortTime = Date.now() - 120000;
      let formattedTime = 'Recently';
      if (l.created_at) {
        sortTime = new Date(l.created_at).getTime();
        formattedTime = formatRelativeTime(l.created_at);
      } else if (l.date) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(l.date)) {
          const [y, m, d] = l.date.split('-');
          formattedTime = `${d}/${m}/${y}`;
          sortTime = new Date(l.date).getTime();
        } else {
          formattedTime = l.date;
        }
      }

      items.push({
        id: `lead-${l.id}`,
        icon: UserCheck,
        sortTime,
        text: (
          <>
            Inbound lead assigned: <strong>{l.name}</strong>
          </>
        ),
        time: formattedTime
      });
    });

    // Sort newest first and limit to top 6
    return items.sort((a, b) => b.sortTime - a.sortTime).slice(0, 6);
  }, [scopedLeads, scopedDeals, effectiveActivities, isDashboardGlobal, user]);

  // Lead source label matching AnalyticsView categorization
  const getLeadSourceLabel = useCallback((lead) => {
    const src = (lead?.source || '').toLowerCase();
    const form = (lead?.form_name || '').toLowerCase();
    const ch = (lead?.channel || '').toLowerCase();
    if (
      lead?.form_id ||
      /meta|facebook|fb|instagram|ig|ad/i.test(src) ||
      /meta|facebook|instagram/i.test(ch) ||
      (form && !form.includes('csv') && !form.includes('web'))
    ) {
      return 'Meta Ads';
    }
    if (/whatsapp|wa/i.test(src) || /whatsapp|wa/i.test(ch)) return 'WhatsApp';
    if (/web|site|form/i.test(src) || /web/i.test(ch)) return 'Website';
    if (/csv|bulk|import/i.test(src) || form.includes('csv')) return 'CSV Import';
    return 'Direct';
  }, []);

  // Live list of leads created today within the user's dashboard scope
  const incomingLeadsToday = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const startMs = startOfToday.getTime();
    const endMs = startMs + 86400000;
    const todayStr = `${startOfToday.getFullYear()}-${String(startOfToday.getMonth() + 1).padStart(2, '0')}-${String(startOfToday.getDate()).padStart(2, '0')}`;

    return (scopedLeads || [])
      .filter((l) => {
        if (l.created_at) {
          const ts = new Date(l.created_at).getTime();
          return Number.isFinite(ts) && ts >= startMs && ts < endMs;
        }
        if (l.date) {
          return String(l.date).slice(0, 10) === todayStr;
        }
        return false;
      })
      .sort((a, b) => new Date(b.created_at || b.date || 0).getTime() - new Date(a.created_at || a.date || 0).getTime());
  }, [scopedLeads]);

  // Live unread inbound WhatsApp conversations matching MessagesView read tracking
  const unreadMessageData = useMemo(() => {
    if (!canViewMessages) return { threads: [], totalUnread: 0 };

    const byId = new Map();
    const byPhone = new Map();
    const byEmail = new Map();
    const emailToPhone = new Map();

    (effectiveLeads || []).forEach((l) => {
      if (l.id) byId.set(String(l.id), l);
      const cleanP = l.phone ? String(l.phone).replace(/\D/g, '') : '';
      const pKey = cleanP.length >= 10 ? cleanP.slice(-10) : cleanP;
      if (pKey && !byPhone.has(pKey)) byPhone.set(pKey, l);
      const cleanE = l.email ? String(l.email).toLowerCase().trim() : '';
      if (cleanE) {
        if (!byEmail.has(cleanE)) byEmail.set(cleanE, l);
        if (pKey && !emailToPhone.has(cleanE)) emailToPhone.set(cleanE, pKey);
      }
    });

    const userId = user?.id || user?.email || 'anon';
    const groups = new Map();

    (effectiveWaMessages || []).forEach((msg) => {
      if (String(msg?.direction || '').toLowerCase() !== 'inbound') return;

      let lead = null;
      if (msg.lead_id && byId.has(String(msg.lead_id))) {
        lead = byId.get(String(msg.lead_id));
      } else if (msg.phone) {
        const cleanP = String(msg.phone).replace(/\D/g, '');
        const pKey = cleanP.length >= 10 ? cleanP.slice(-10) : cleanP;
        if (pKey && byPhone.has(pKey)) lead = byPhone.get(pKey);
      } else if (msg.email) {
        const cleanE = String(msg.email).toLowerCase().trim();
        if (cleanE && byEmail.has(cleanE)) lead = byEmail.get(cleanE);
      }

      if (!canViewAllMessages) {
        if (!lead || !isLeadAssignedToUser(lead, user)) return;
      }

      const rawPhone = lead?.phone || msg.phone;
      const cleanPhoneDigits = rawPhone ? String(rawPhone).replace(/\D/g, '') : '';
      let phoneKey = cleanPhoneDigits.length >= 10 ? cleanPhoneDigits.slice(-10) : cleanPhoneDigits;

      const rawEmail = lead?.email || msg.email;
      const emailKey = rawEmail ? String(rawEmail).toLowerCase().trim() : '';
      if (!phoneKey && emailKey && emailToPhone.has(emailKey)) {
        phoneKey = emailToPhone.get(emailKey);
      }

      let groupKey = '';
      if (phoneKey) {
        groupKey = `phone_${phoneKey}`;
      } else if (emailKey) {
        groupKey = `email_${emailKey}`;
      } else if (lead?.id || msg.lead_id) {
        groupKey = `lead_${lead?.id || msg.lead_id}`;
      } else {
        groupKey = `msg_${msg.id}`;
      }

      const readAtKey = effectiveWaReadMap?.[`${userId}:${groupKey}`];
      const readAtMs = readAtKey ? new Date(readAtKey).getTime() : 0;
      const ts = new Date(msg.created_at || 0).getTime();
      if (!Number.isFinite(ts) || ts <= (Number.isFinite(readAtMs) ? readAtMs : 0)) return;

      const existing = groups.get(groupKey);
      const previewText = String(msg.message_body || msg.body || 'New message').trim();
      if (!existing) {
        groups.set(groupKey, {
          id: groupKey,
          leadId: lead?.id || msg.lead_id || null,
          leadName: lead?.name || msg.lead_name || msg.phone || 'Contact',
          phone: lead?.phone || msg.phone || '',
          unreadCount: 1,
          latestText: previewText,
          latestAt: msg.created_at || null,
          latestTs: ts
        });
      } else {
        existing.unreadCount += 1;
        if (ts >= existing.latestTs) {
          existing.latestTs = ts;
          existing.latestAt = msg.created_at || existing.latestAt;
          existing.latestText = previewText;
        }
      }
    });

    const threads = Array.from(groups.values()).sort((a, b) => b.latestTs - a.latestTs);
    const totalUnread = threads.reduce((sum, t) => sum + t.unreadCount, 0);
    return { threads, totalUnread };
  }, [canViewMessages, canViewAllMessages, effectiveWaMessages, effectiveLeads, effectiveWaReadMap, user]);

  const handleOpenLeadFromDashboard = (leadId) => {
    if (!leadId) return;
    navigateTo('Leads');
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('crm-open-lead-detail', { detail: { leadId } }));
    }, 90);
  };

  const handleOpenMessageFromDashboard = (thread) => {
    if (!thread) return;
    const focusPayload = { leadId: thread.leadId || null, phone: thread.phone || '' };
    try {
      localStorage.setItem('crm_pending_message_focus', JSON.stringify(focusPayload));
    } catch (e) {
      // ignore storage errors
    }
    navigateTo('Messages');
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('crm-open-whatsapp-conversation', { detail: focusPayload }));
    }, 60);
  };

  // Create new deal in Supabase
  const handleCreateDeal = async (e) => {
    e.preventDefault();
    if (!dealCompany.trim() || isSubmittingDeal) return;

    const companyId = getActiveCompanyId() || user?.company_id;
    if (!companyId) return;

    setIsSubmittingDeal(true);
    const parsedValue = parseFloat(dealValue) || 0;

    const newDealPayload = {
      company_id: companyId,
      company: dealCompany.trim(),
      stage: dealStage,
      value: parsedValue,
      period: dealPeriod
    };

    const tempId = `temp-${Date.now()}`;
    setDeals((prev) => [{ id: tempId, ...newDealPayload }, ...prev]);
    setDealCompany('');
    setDealValue('');
    setIsDealModalOpen(false);

    try {
      const { data, error } = await supabase
        .from('deals')
        .insert([newDealPayload])
        .select()
        .single();

      if (data) {
        setDeals((prev) => prev.map((d) => (d.id === tempId ? data : d)));
      } else if (error) {
        console.warn('Supabase insert deal note:', error.message);
      }
    } catch (err) {
      console.warn('Error inserting deal:', err);
    } finally {
      setIsSubmittingDeal(false);
    }
  };

  // Meta Ad Account Budget & Health State
  const [adBudget, setAdBudget] = useState(() => {
    return readTenantCache('crm_cached_ad_budget', null);
  });
  const [hasConfiguredAdAccount, setHasConfiguredAdAccount] = useState(() => {
    return Boolean(readTenantCache('crm_cached_meta_config', null)?.ad_account_id);
  });
  const [isLoadingAdBudget, setIsLoadingAdBudget] = useState(true);
  const [adBudgetError, setAdBudgetError] = useState('');
  const isBudgetLoading = isLoadingAdBudget || isLoadingData;
  const effectiveAdBudget = acmeDemoData ? acmeDemoData.adBudget : adBudget;
  const effectiveBudgetLoading = isTourDemoActive ? false : isBudgetLoading;

  const formatCurrency = (val, curr = 'INR') => {
    if (val === null || val === undefined || isNaN(val)) return '—';
    try {
      return new Intl.NumberFormat(curr === 'INR' ? 'en-IN' : 'en-US', {
        style: 'currency',
        currency: curr,
        maximumFractionDigits: 0,
        minimumFractionDigits: 0
      }).format(Math.round(Number(val)));
    } catch {
      return `${curr} ${Math.round(Number(val)).toLocaleString(curr === 'INR' ? 'en-IN' : 'en-US')}`;
    }
  };

  const formatCompactCurrency = (val, curr = 'INR') => {
    if (val === null || val === undefined || isNaN(val)) return '—';
    const num = Number(val);
    if (curr === 'INR') {
      if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`;
      if (num >= 100000) return `₹${(num / 100000).toFixed(2)} L`;
      return `₹${Math.round(num).toLocaleString('en-IN')}`;
    }
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: curr,
      notation: 'compact',
      maximumFractionDigits: 1
    }).format(num);
  };

  const loadAdAccountBudget = async (isManual = false) => {
    try {
      if (isManual) {
        haptic.selection();
      }
      setIsLoadingAdBudget(true);
      setAdBudgetError('');

      // 1. Fetch meta_config from Supabase
      const companyId = getActiveCompanyId() || user?.company_id;
      let metaConf = null;
      if (companyId) {
        try {
          const { data } = await supabase
            .from('meta_config')
            .select('*')
            .eq('company_id', companyId)
            .order('created_at', { ascending: true })
            .limit(1)
            .maybeSingle();
          if (data) metaConf = data;
        } catch (err) {
          console.warn('Could not read meta_config from Supabase:', err);
        }
      }

      if (!metaConf) {
        metaConf = readTenantCache('crm_cached_meta_config', null, companyId);
      }

      const adAccountId = metaConf?.ad_account_id;
      if (!adAccountId) {
        setHasConfiguredAdAccount(false);
        setAdBudget(null);
        setIsLoadingAdBudget(false);
        return;
      }
      setHasConfiguredAdAccount(true);

      const dbUserToken = metaConf?.user_access_token;
      const cachedUserToken = readTenantString('crm_meta_user_token', null, companyId);
      const waToken = metaConf?.whatsapp_access_token;
      const pageToken = metaConf?.access_token;

      if (dbUserToken && dbUserToken !== cachedUserToken) {
        writeTenantString('crm_meta_user_token', dbUserToken, companyId);
      }

      const budget = await fetchAdAccountBudget(
        adAccountId,
        dbUserToken || cachedUserToken || waToken || pageToken,
        [cachedUserToken, waToken, pageToken]
      );

      if (budget) {
        setAdBudget(budget);
        writeTenantCache('crm_cached_ad_budget', budget, companyId);

        // If low or exhausted, notify admins (in-app + mobile push)
        if (budget.isExhausted || budget.statusBadge === 'warning') {
          const currentNotifs = getStoredNotifications();
          const alertId = budget.isExhausted
            ? `meta_budget_alert_${budget.accountId}`
            : `meta_budget_low_${budget.accountId}`;
          const alreadyNotified = currentNotifs.some((n) => n.id === alertId);
          if (!alreadyNotified) {
            addNotification({
              id: alertId,
              type: 'warning',
              title: budget.isExhausted ? 'Meta Ad Budget Exhausted!' : 'Meta Ad Budget Running Low',
              message: budget.isExhausted
                ? `Ad account "${budget.name || budget.accountId}" has reached its budget limit (${budget.fundingSourceDisplay || '₹0.00 available'}). Inbound leads are paused until balance is topped up.`
                : `Ad account "${budget.name || budget.accountId}" budget is about to finish (${budget.fundingSourceDisplay || 'low balance remaining'}). Top up soon to avoid campaign pauses.`,
              openDrawer: false
            });
          }
          notifyAdminsBudgetAlert(budget);
        }
      } else {
        setAdBudgetError('Unable to sync Meta Ad Budget right now');
      }
    } catch (err) {
      console.warn('Error loading ad account budget:', err);
      setAdBudgetError(err.message || 'Failed to fetch ad budget');
    } finally {
      setIsLoadingAdBudget(false);
    }
  };

  useEffect(() => {
    if (canViewAdBudget) {
      loadAdAccountBudget(false);
    } else {
      setIsLoadingAdBudget(false);
    }
  }, [canViewAdBudget, user?.company_id]);

  const renewalGraceCompany = activeCompanyProp || getActiveCompany();
  const showRenewalGraceBanner =
    (user?.role === 'admin' || canManageBilling) &&
    activeTab !== 'Billing' &&
    !isConversionMode &&
    isWithinRenewalGrace(renewalGraceCompany);
  const renewalGraceDaysLeft = showRenewalGraceBanner ? getRenewalGraceDaysLeft(renewalGraceCompany) : 0;

  const headerBrandName = DEFAULT_BRANDING.brand_name;
  const headerBrandLogo = '';

  const mobileBottomNavItems = [
    { key: 'Dashboard', active: !isMobileMoreOpen && (activeTab === 'Dashboard' || activeTab === 'Analytics') },
    canViewLeads && { key: 'Leads', active: !isMobileMoreOpen && activeTab === 'Leads' },
    canViewFollowUps && { key: 'FollowUps', active: !isMobileMoreOpen && activeTab === 'FollowUps' },
    { key: 'Todos', active: !isMobileMoreOpen && activeTab === 'Todos' },
    showMobileThreeDots
      ? {
        key: 'More',
        active:
          isMobileMoreOpen ||
          activeTab === 'Settings' ||
          activeTab === 'Admin' ||
          activeTab === 'Billing' ||
          activeTab === 'Messages' ||
          activeTab === 'Operations' ||
          toolsList.some((t) => t.name === activeTab)
      }
      : toolsList.length === 1
        ? { key: 'SingleTool', active: !isMobileMoreOpen && activeTab === toolsList[0].name }
        : null
  ].filter(Boolean);
  const mobileBottomNavCount = mobileBottomNavItems.length;
  const mobileBottomNavActiveIndex = mobileBottomNavItems.findIndex((item) => item.active);

  const mobileSectionTabs = [
    canViewDashboard && { key: 'Dashboard' },
    canViewAnalytics && { key: 'Analytics' },
    canViewDashboardActivity && { key: 'Activity' }
  ].filter(Boolean);
  const mobileSectionTabCount = mobileSectionTabs.length;
  const mobileSectionActiveKey = isMobileActivityOpen
    ? 'Activity'
    : activeTab === 'Dashboard' || activeTab === 'Analytics'
      ? activeTab
      : '';
  const mobileSectionActiveIndex = mobileSectionTabs.findIndex((tab) => tab.key === mobileSectionActiveKey);

  const mobileWorkspaceMenuItems = [
    canViewMessages && {
      key: 'messages',
      label: 'Messages',
      icon: MessageSquare,
      active: activeTab === 'Messages',
      onSelect: () => navigateTo('Messages')
    },
    {
      key: 'calendar',
      label: 'Calendar',
      icon: Calendar,
      active: activeTab === 'Calendar',
      onSelect: () => navigateTo('Calendar')
    },
    ...toolsList.map((tool) => ({
      key: `tool-${tool.name}`,
      label: tool.label,
      icon: tool.icon,
      active: activeTab === tool.name,
      onSelect: () => navigateTo(tool.name)
    })),
    {
      key: 'ai-assistant',
      label: 'AI Assistant',
      icon: Zap,
      onSelect: () => window.dispatchEvent(new CustomEvent('crm-open-ai-assistant'))
    },
    {
      key: 'help-support',
      label: 'Help & Support',
      icon: Headset,
      onSelect: () => setIsSupportDrawerOpen(true)
    },
    {
      key: 'settings',
      label: 'Settings',
      icon: Settings,
      active: activeTab === 'Settings',
      onSelect: () => navigateTo('Settings', settingsSubTab || 'profile')
    },
    { key: 'divider', divider: true },
    canManageBilling && {
      key: 'billing',
      label: 'Billing',
      icon: CreditCard,
      active: activeTab === 'Billing',
      onSelect: () => navigateTo('Billing')
    },
    hasAdminAccess && {
      key: 'admin',
      label: 'Admin Settings',
      icon: Settings,
      active: activeTab === 'Admin',
      onSelect: () => navigateTo('Admin', adminSubTab || 'users')
    },
    rewindLive && {
      key: 'simply-rewind',
      label: 'Simply Rewind',
      icon: TrendingUp,
      variant: 'rewind',
      onSelect: () => setIsWrappedOpen(true)
    }
  ].filter(Boolean);

  return (
    <div className={`dashboard-root ${showRenewalGraceBanner ? 'has-top-banner' : ''} ${isFocusMode ? 'is-focus-mode' : ''} ${isFocusMode && isFocusPeekOpen ? 'is-focus-peek' : ''}`}>
      {/* Full-width Renewal Grace Top Banner */}
      {showRenewalGraceBanner && (
        <div className="renewal-grace-banner" role="alert">
          <div className="renewal-grace-banner-content">
            <AlertTriangle size={14} strokeWidth={2.2} />
            <span>
              Renewal grace period: <strong>{renewalGraceDaysLeft} {renewalGraceDaysLeft === 1 ? 'day' : 'days'} left</strong> before workspace access is paused.
              {canManageBilling ? ' Open Billing below to renew.' : ' Contact a billing manager to renew.'}
            </span>
          </div>
        </div>
      )}

      {/* Top Header */}
      <header className="dashboard-header" data-tour="header-bar">
        <div className="header-left-cluster">
          <div
            className="header-brand-wrap"
            onClick={() => navigateTo('Dashboard')}
            title="Go to Dashboard"
          >
            {headerBrandLogo && (
              <img src={headerBrandLogo} alt={`${headerBrandName} Logo`} className="header-brand-logo" />
            )}
            {!headerBrandLogo && (
              <span className="header-brand">{headerBrandName}</span>
            )}
          </div>
        </div>

        <div className="header-right-cluster">
          {(() => {
            const canSeeTrialChip = user?.role === 'admin' || canManageBilling;
            if (!canSeeTrialChip || activeTab === 'Billing') return null;
            const comp = activeCompanyProp || getActiveCompany();
            if (!comp || comp.is_billing_exempt) return null;
            const status = String(comp.subscription_status || '').toLowerCase();
            let chipLabel = null;
            let isUrgent = false;

            if (isConversionMode) {
              chipLabel = comp.current_period_end ? 'Renewal Required' : 'Trial Ended';
              isUrgent = true;
            } else if (status === 'trialing' || status === 'pilot_extended') {
              const daysLeft = getTrialDaysRemaining(comp);
              if (daysLeft <= 0) return null;
              chipLabel = `${status === 'pilot_extended' ? 'Pilot' : 'Trial'}: ${daysLeft}d left`;
              isUrgent = daysLeft <= 3;
            } else {
              return null;
            }

            if (canManageBilling) {
              return (
                <button
                  type="button"
                  className={`header-trial-chip ${isUrgent ? 'urgent' : ''}`}
                  onClick={() => navigateTo('Billing')}
                  title="Manage billing & active users"
                >
                  <span>{chipLabel}</span>
                </button>
              );
            }

            return (
              <span
                className={`header-trial-chip readonly ${isUrgent ? 'urgent' : ''}`}
                title="Contact a workspace billing manager to activate or renew billing"
              >
                <span>{chipLabel}</span>
              </span>
            );
          })()}
          {canViewAdBudget && (
            effectiveAdBudget ? (
              <div
                data-tour="header-ad-budget"
                className={`header-meta-budget-chip ${effectiveAdBudget.statusBadge}`}
                onClick={() => {
                  if (effectiveAdBudget.isExhausted) {
                    window.open(
                      `https://adsmanager.facebook.com/billing_hub/payment_settings?act=${effectiveAdBudget.accountId.replace(/^act_/, '')}`,
                      '_blank'
                    );
                  } else if (hasAdminAccess) {
                    navigateTo('Admin', 'integrations');
                  }
                }}
                title={
                  effectiveAdBudget.isExhausted
                    ? 'Meta Ad Budget Exhausted! Click to top up in Ads Manager'
                    : `Meta Ad Budget: ${formatCurrency(effectiveAdBudget.prepaidBalance ?? effectiveAdBudget.remainingSpendCap ?? effectiveAdBudget.amountSpent, effectiveAdBudget.currency)}`
                }
              >
                <span className="chip-dot" />
                <span className="chip-label-prefix">Ad Budget:</span>
                <strong>
                  {formatCurrency(effectiveAdBudget.prepaidBalance ?? effectiveAdBudget.remainingSpendCap ?? 0, effectiveAdBudget.currency)}
                </strong>
              </div>
            ) : null
          )}
          {canManageBilling && (
            <button
              type="button"
              data-tour="header-billing"
              className={`header-icon-btn header-billing-btn ${activeTab === 'Billing' ? 'active' : ''}`}
              aria-label="Billing"
              onClick={() => navigateTo('Billing')}
              title="Billing & Active Users"
            >
              <CreditCard size={18} strokeWidth={1.5} />
              <span>Billing</span>
            </button>
          )}
          <button
            type="button"
            data-tour="header-help"
            className="header-icon-btn header-help-btn"
            aria-label="Help & Support"
            onClick={() => setIsSupportDrawerOpen(true)}
            title="Help, Suggestions & Support"
          >
            <Headset size={18} strokeWidth={1.5} />
          </button>

          <button
            type="button"
            data-tour="header-theme"
            className={`header-icon-btn header-theme-toggle-btn ${effectiveTheme === 'dark' ? 'is-dark' : ''}`}
            aria-label={effectiveTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={effectiveTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            onClick={() => {
              const nextMode = effectiveTheme === 'dark' ? 'light' : 'dark';
              switchThemeWithBlinds(nextMode, {
                onApplied: () => {
                  if (user?.id) pushUserPreferences(user.id);
                },
              });
            }}
          >
            <span className="header-theme-icon-stack" aria-hidden="true">
              <Moon size={18} strokeWidth={1.5} className="header-theme-icon header-theme-icon-moon" />
              <Sun size={18} strokeWidth={1.5} className="header-theme-icon header-theme-icon-sun" />
            </span>
          </button>

          <button
            type="button"
            data-tour="header-notifications"
            className="header-icon-btn"
            aria-label="Notifications"
            onClick={() => {
              setIsNotifDrawerOpen((prev) => !prev);
              if (!isNotifDrawerOpen) {
                markAllNotificationsRead(user?.id);
              }
            }}
            title="Notifications & Alerts"
          >
            <Bell size={18} strokeWidth={1.5} />
            {notifications.filter((n) => !n.read).length > 0 && (
              <span className="header-icon-badge">
                {notifications.filter((n) => !n.read).length}
              </span>
            )}
          </button>

          <div className="header-user-menu-wrapper" ref={userMenuRef}>
            {(() => {
              const rawName = String(user?.name || user?.email || '').trim();
              const parts = rawName.split(/\s+/).filter(Boolean);
              const userInitials =
                parts.length >= 2
                  ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
                  : (rawName.slice(0, 2) || 'U').toUpperCase();
              return (
                <>
                  <button
                    type="button"
                    data-tour="header-user-menu"
                    className={`header-user-name-btn${showUserMenu ? ' is-open' : ''}`}
                    aria-label={user.name || 'Account menu'}
                    title={user.name || undefined}
                    onClick={() => setShowUserMenu(!showUserMenu)}
                    aria-expanded={showUserMenu}
                    aria-haspopup="true"
                  >
                    <span className="user-display-name">{user.name}</span>
                    <span className="user-display-initials" aria-hidden="true">{userInitials}</span>
                    <ChevronDown size={14} strokeWidth={1.75} className={`user-chevron ${showUserMenu ? 'open' : ''}`} />
                  </button>

                  {showUserMenu && (() => {
                    const otherAccounts = Array.isArray(savedAccounts)
                      ? savedAccounts.filter((acc) => String(acc.userId) !== String(user?.id))
                      : [];
                    return (
                      <div className="header-user-dropdown" role="menu">
                        <div className="dropdown-account-item is-active">
                          <div className="dropdown-account-top-row">
                            <span className="dropdown-account-name">
                              {activeCompanyMeta?.name || user.name || user.email}
                            </span>
                          </div>
                          <div className="dropdown-account-email">{user.email}</div>
                        </div>

                        {(otherAccounts.length > 0 || typeof onOpenAddAccount === 'function') && (
                          <div className="dropdown-menu-group">
                            {otherAccounts.length > 0 && (
                              <div className="dropdown-accounts-list">
                                {otherAccounts.map((acc) => {
                                  const isSwitching = String(switchingAccountId) === String(acc.userId);
                                  return (
                                    <button
                                      key={acc.userId}
                                      type="button"
                                      role="menuitem"
                                      className="dropdown-account-btn"
                                      disabled={Boolean(switchingAccountId)}
                                      onClick={() => {
                                        if (typeof onSwitchAccount === 'function') {
                                          onSwitchAccount(acc.userId);
                                        }
                                      }}
                                    >
                                      <div className="dropdown-account-top-row">
                                        <span className="dropdown-account-name">
                                          {acc.companyName || acc.name || acc.email}
                                        </span>
                                        {isSwitching && (
                                          <RefreshCw size={12} strokeWidth={2} className="meta-spin dropdown-account-spin" />
                                        )}
                                      </div>
                                      <div className="dropdown-account-email">{acc.email}</div>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            {typeof onOpenAddAccount === 'function' && (
                              <button
                                type="button"
                                className="dropdown-signout-btn"
                                onClick={() => {
                                  setShowUserMenu(false);
                                  onOpenAddAccount();
                                }}
                                role="menuitem"
                              >
                                <UserPlus size={14} strokeWidth={1.75} />
                                <span>Add Account</span>
                              </button>
                            )}
                          </div>
                        )}

                        <div className="dropdown-menu-group">
                          {isDesktopTourEligible && (
                            <button
                              type="button"
                              className="dropdown-signout-btn"
                              onClick={startGuidedTour}
                              role="menuitem"
                            >
                              <Route size={14} strokeWidth={1.75} />
                              <span>Guided Tour</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="dropdown-signout-btn is-danger"
                            onClick={async () => {
                              setShowUserMenu(false);
                              await unregisterMobilePushToken();
                              onLogout();
                            }}
                            role="menuitem"
                          >
                            <LogOut size={14} strokeWidth={1.75} />
                            <span>Sign Out</span>
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </>
              );
            })()}
          </div>
        </div>
      </header>

      {/* Main 3-Column Workspace */}
      <div className="dashboard-workspace">
        {/* Left-edge hover trigger: slides the sidebar in while in Leads full-screen mode */}
        {isFocusMode && !isFocusPeekOpen && (
          <div
            className="focus-edge-trigger"
            aria-hidden="true"
            onMouseEnter={handleFocusEdgeEnter}
            onMouseLeave={handleFocusEdgeLeave}
          />
        )}

        {/* Left Sidebar */}
        <aside
          data-tour="nav-sidebar"
          className={`dashboard-sidebar-left ${activeTab === 'Admin' || activeTab === 'Operations' || activeTab === 'Settings' ? 'collapsed' : ''}`}
          aria-label="Main Navigation"
          onMouseEnter={isFocusMode ? handleFocusSidebarEnter : undefined}
          onMouseLeave={isFocusMode ? handleFocusSidebarLeave : undefined}
        >
          <div>
            <div className="nav-section">
              {(() => {
                const navItems = [
                  canViewDashboard && { name: 'Dashboard', label: 'Dashboard', icon: LayoutDashboard },
                  canViewAnalytics && { name: 'Analytics', label: 'Analytics', icon: BarChart3 },
                  canViewLeads && { name: 'Leads', label: 'Leads', icon: Users },
                  canViewFollowUps && {
                    name: 'FollowUps',
                    label: 'Follow-ups',
                    icon: CalendarClock,
                    badgeCount: dueFollowUpsCount,
                    badgeUrgent: overdueFollowUpsCount > 0
                  },
                  { name: 'Calendar', label: 'Calendar', icon: Calendar },
                  canViewMessages && { name: 'Messages', label: 'Messages', icon: MessageSquare },
                  { name: 'Todos', label: "To-Do's", icon: ListTodo },
                  { name: 'Settings', label: 'Settings', icon: Settings }
                ].filter(Boolean);
                const activeIdx = navItems.findIndex((item) => item.name === activeTab);
                if (activeIdx >= 0) {
                  lastActiveNavIdxRef.current = activeIdx;
                }

                return (
                  <ul
                    className="nav-list"
                    onMouseLeave={() => {
                      setHoveredNavIdx(null);
                      setCanSlideHover(false);
                    }}
                  >
                    <li
                      className={`nav-hover-pill ${canSlideHover ? '' : 'is-idle'}`}
                      aria-hidden="true"
                      style={{
                        transform: `translateY(${hoverPosIdx * 56}px)`,
                        opacity: hoveredNavIdx !== null && hoveredNavIdx !== activeIdx ? 1 : 0
                      }}
                    />
                    <li
                      className="nav-active-pill"
                      aria-hidden="true"
                      style={{
                        transform: `translateY(${lastActiveNavIdxRef.current * 56}px)`,
                        opacity: activeIdx >= 0 ? 1 : 0
                      }}
                    />
                    {navItems.map((item, idx) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.name;
                      return (
                        <li key={item.name}>
                          <button
                            type="button"
                            data-tour={`nav-tab-${item.name}`}
                            className={`nav-item-btn ${isActive ? 'active' : ''}`}
                            onMouseEnter={() => {
                              setHoverPosIdx(idx);
                              if (hoveredNavIdx === null) {
                                setCanSlideHover(false);
                                setHoveredNavIdx(idx);
                                setTimeout(() => setCanSlideHover(true), 20);
                              } else {
                                setHoveredNavIdx(idx);
                              }
                            }}
                            onClick={() => navigateTo(item.name, item.name === 'Operations' ? (operationsSubTab || 'overview') : 'users')}
                            disabled={isConversionMode}
                            style={isConversionMode ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                          >
                            <Icon size={20} strokeWidth={1.75} />
                            <span>{item.label || item.name}</span>
                            {item.badgeCount > 0 && (
                              <span
                                className={`nav-item-badge ${item.badgeUrgent ? 'urgent' : ''}`}
                                aria-label={`${item.badgeCount} due follow-ups`}
                              >
                                {item.badgeCount > 99 ? '99+' : item.badgeCount}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                );
              })()}
            </div>
          </div>

          <div className="sidebar-bottom-group">
            {/* Tools / Ecosystem Section */}
            {toolsList.length > 0 && (
              <div className="nav-section" style={{ marginBottom: 8 }}>
                <div className="nav-section-title">Tools</div>
                <ul className="nav-list">
                  {toolsList.map((tool) => {
                    const ToolIcon = tool.icon;
                    return (
                      <li key={tool.name}>
                        <button
                          type="button"
                          className={`nav-item-btn ${activeTab === tool.name ? 'active' : ''}`}
                          onClick={() => navigateTo(tool.name)}
                          disabled={isConversionMode}
                          style={isConversionMode ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                        >
                          <ToolIcon size={20} strokeWidth={1.75} />
                          <span>{tool.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {hasAdminAccess && (
              <div className="sidebar-bottom-item">
                <button
                  type="button"
                  data-tour="nav-tab-Admin"
                  className={`nav-item-btn ${activeTab === 'Admin' ? 'active' : ''}`}
                  onClick={() => navigateTo('Admin', adminSubTab || 'users')}
                >
                  <Settings size={20} strokeWidth={1.75} />
                  <span>Admin</span>
                </button>
              </div>
            )}

            {rewindLive && (
              <div className="sidebar-rewind-wrap">
                <button
                  type="button"
                  className="sidebar-rewind-card"
                  onClick={() => setIsWrappedOpen(true)}
                  title="Open Simply Rewind"
                  disabled={isConversionMode}
                >
                  <span className="sidebar-rewind-glow" aria-hidden="true" />
                  <span className="sidebar-rewind-glow is-secondary" aria-hidden="true" />
                  <div className="sidebar-rewind-row">
                    <div className="sidebar-rewind-text">
                      <span className="sidebar-rewind-title">Simply Rewind</span>
                      <span className="sidebar-rewind-sub">Your year in review</span>
                    </div>
                    <span className="sidebar-rewind-arrow-wrap" aria-hidden="true">
                      <ArrowUpRight size={15} strokeWidth={2.1} className="sidebar-rewind-arrow" />
                    </span>
                  </div>
                  <TrendingUp size={18} strokeWidth={2.1} className="sidebar-rewind-collapsed-icon" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Center Main Section */}
        <main
          className={`dashboard-main-section ${activeTab === 'Dashboard' || activeTab === 'Analytics' ? 'is-dashboard' : 'is-other-section'} ${activeTab !== 'Dashboard' && activeTab !== 'Analytics' ? 'full-width' : ''} ${activeTab === 'Dashboard' && canViewDashboardActivity ? 'has-activity-sidebar' : ''}`}
          aria-label="Dashboard Content Area"
        >
          {/* Mobile Section Tabs (Dashboard, Analytics, Activity) */}
          {(canViewDashboard || canViewAnalytics || canViewDashboardActivity) && (activeTab === 'Dashboard' || activeTab === 'Analytics') && (
            <div
              className="mobile-section-tabs-bar"
              role="tablist"
              aria-label="Dashboard Section Tabs"
              style={{
                '--tab-count': mobileSectionTabCount,
                '--active-index': Math.max(0, mobileSectionActiveIndex)
              }}
            >
              {mobileSectionActiveIndex >= 0 && (
                <span className="mobile-section-tabs-pill" aria-hidden="true" />
              )}
              {canViewDashboard && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'Dashboard' && !isMobileActivityOpen}
                  className={`mobile-section-tab-btn ${activeTab === 'Dashboard' && !isMobileActivityOpen ? 'active' : ''}`}
                  onClick={() => {
                    setIsMobileActivityOpen(false);
                    navigateTo('Dashboard');
                  }}
                >
                  <LayoutDashboard size={16} strokeWidth={1.75} />
                  <span>Dashboard</span>
                </button>
              )}
              {canViewAnalytics && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'Analytics' && !isMobileActivityOpen}
                  className={`mobile-section-tab-btn ${activeTab === 'Analytics' && !isMobileActivityOpen ? 'active' : ''}`}
                  onClick={() => {
                    setIsMobileActivityOpen(false);
                    navigateTo('Analytics');
                  }}
                >
                  <BarChart3 size={16} strokeWidth={1.75} />
                  <span>Analytics</span>
                </button>
              )}
              {canViewDashboardActivity && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={isMobileActivityOpen}
                  className={`mobile-section-tab-btn ${isMobileActivityOpen ? 'active' : ''}`}
                  onClick={() => {
                    haptic.selection();
                    setIsMobileActivityOpen((prev) => !prev);
                  }}
                >
                  <Activity size={16} strokeWidth={1.75} />
                  <span>Activity</span>
                </button>
              )}
            </div>
          )}

          {activeTab !== 'LaterOn' && activeTab !== 'Leads' && activeTab !== 'FollowUps' && (
            <div key={activeTab} className="tab-pane-animated">
              {activeTab === 'Dashboard' && (
                <div className="dashboard-with-activity">
                  <div className="dashboard-main-scroll">
                    <div className="dashboard-columns-container">
                      {/* Left Column (Pipeline Overview, Lead Conversion, Incoming Leads Today) */}
                      <div className="dashboard-column">
                        {/* Card 1: Pipeline Overview (Dynamic) */}
                        <section className="dashboard-card dash-card-pipeline" data-tour="dash-pipeline" aria-label="Pipeline Overview">
                          <div className="card-header-row">
                            <div className="card-title-group">
                              <IndianRupee size={18} strokeWidth={1.5} />
                              <h2 className="card-title">Pipeline Overview</h2>
                            </div>
                            <button type="button" className="card-action-link">Quarter Q4</button>
                          </div>

                          <div className="metric-tiles-row">
                            <div className="metric-tile">
                              <div className="metric-tile-val">
                                {isLoadingData ? (
                                  <Skeleton width="75px" height="22px" />
                                ) : (
                                  <span className="fade-in-value">{pipelineMetrics.totalValFormatted}</span>
                                )}
                              </div>
                              <div className="metric-tile-lbl">Total Value</div>
                            </div>
                            <div className="metric-tile">
                              <div className="metric-tile-val">
                                {isLoadingData ? (
                                  <Skeleton width="38px" height="22px" />
                                ) : (
                                  <span className="fade-in-value">{pipelineMetrics.activeDealsCount}</span>
                                )}
                              </div>
                              <div className="metric-tile-lbl">Active Deals</div>
                            </div>
                            <div className="metric-tile">
                              <div className="metric-tile-val">
                                {isLoadingData ? (
                                  <Skeleton width="48px" height="22px" />
                                ) : (
                                  <span className="fade-in-value">{pipelineMetrics.winRateFormatted}</span>
                                )}
                              </div>
                              <div className="metric-tile-lbl">Win Rate</div>
                            </div>
                          </div>

                          <div className="card-buttons-row">
                            <button
                              type="button"
                              className="card-btn-primary"
                              onClick={() => setIsDealModalOpen(true)}
                            >
                              <Plus size={15} strokeWidth={1.5} />
                              <span>New Deal</span>
                            </button>
                            <button
                              type="button"
                              className="card-btn-secondary"
                              onClick={() => navigateTo('Leads')}
                            >
                              <span>View Pipeline</span>
                            </button>
                          </div>
                        </section>

                        {/* Card 2: Lead Conversion (Dynamic from Supabase leads) */}
                        <section className="dashboard-card dash-card-conversion" data-tour="dash-conversion" aria-label="Lead Conversion">
                          <div className="card-header-row">
                            <div className="card-title-group">
                              <UserCheck size={18} strokeWidth={1.5} />
                              <h2 className="card-title">Lead Conversion</h2>
                            </div>
                            <button type="button" className="card-action-link">
                              {isDashboardGlobal ? 'Company wide' : 'Assigned to me'}
                            </button>
                          </div>

                          <div className="conversion-tiles-grid">
                            {conversionMetrics.map((item) => (
                              <div key={item.label} className="conversion-tile">
                                <span className="conversion-tile-lbl">{item.label}</span>
                                <span className="conversion-tile-val">
                                  {isLoadingData ? (
                                    <Skeleton width="32px" height="20px" />
                                  ) : (
                                    <span className="fade-in-value">{item.count}</span>
                                  )}
                                </span>
                                <span className="conversion-tile-sub">{item.sub}</span>
                              </div>
                            ))}
                          </div>
                        </section>

                        {/* Card 3: Incoming Leads Today (Live) */}
                        {canViewLeads && (
                          <section className="dashboard-card dash-card-incoming" data-tour="dash-incoming-leads" aria-label="Incoming Leads Today">
                            <div className="card-header-row">
                              <div className="card-title-group">
                                <Inbox size={18} strokeWidth={1.5} />
                                <h2 className="card-title">Incoming Leads Today</h2>
                              </div>
                              <span className={`dash-card-count-pill ${!isLoadingData && incomingLeadsToday.length > 0 ? 'is-accent' : ''}`}>
                                {isLoadingData ? '—' : incomingLeadsToday.length}
                              </span>
                            </div>

                            <div className="deals-list dash-incoming-leads-list">
                              {isLoadingData ? (
                                [1, 2, 3].map((i) => (
                                  <div key={i} className="deal-row-skeleton">
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                      <Skeleton width="130px" height="15px" />
                                      <Skeleton width="75px" height="11px" />
                                    </div>
                                    <Skeleton width="52px" height="14px" borderRadius="6px" />
                                  </div>
                                ))
                              ) : incomingLeadsToday.length > 0 ? (
                                <>
                                  {incomingLeadsToday.slice(0, 3).map((lead) => (
                                    <button
                                      key={lead.id}
                                      type="button"
                                      className="dash-live-row fade-in-row"
                                      onClick={() => handleOpenLeadFromDashboard(lead.id)}
                                    >
                                      <div className="dash-live-row-main">
                                        <div className="deal-company">{lead.name || 'Unnamed Lead'}</div>
                                        <div className="deal-stage">{getLeadSourceLabel(lead)}</div>
                                      </div>
                                      <div className="dash-live-row-right">
                                        <span className="dash-live-time">
                                          {lead.created_at ? formatRelativeTime(lead.created_at) : 'Today'}
                                        </span>
                                        <ChevronRight size={14} className="dash-live-chevron" />
                                      </div>
                                    </button>
                                  ))}
                                  {incomingLeadsToday.length > 3 && (
                                    <button
                                      type="button"
                                      className="dash-more-link"
                                      onClick={() => navigateTo('Leads')}
                                    >
                                      +{incomingLeadsToday.length - 3} more today
                                    </button>
                                  )}
                                </>
                              ) : (
                                <div className="deals-empty-state dash-incoming-leads-empty">
                                  No new leads today
                                </div>
                              )}
                            </div>
                          </section>
                        )}
                      </div>

                      {/* Right Column (Meta Ad Budget, Unread Messages, Recent Deals) */}
                      <div className="dashboard-column">
                        {/* Card 1: Meta Ad Account Budget & Health */}
                        {canViewAdBudget && (
                          <section className="dashboard-card dash-card-budget" data-tour="dash-ad-budget" aria-label="Meta Ad Budget & Status">
                            <div className="card-header-row">
                              <div className="card-title-group" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="#1877F2">
                                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                                </svg>
                                <h2 className="card-title">Meta Ad Budget</h2>
                              </div>

                              {(hasConfiguredAdAccount || isBudgetLoading) && (
                                <button
                                  type="button"
                                  className="card-action-link"
                                  onClick={() => loadAdAccountBudget(true)}
                                  disabled={isLoadingAdBudget}
                                >
                                  {isLoadingAdBudget ? 'Syncing...' : 'Refresh'}
                                </button>
                              )}
                            </div>

                            {effectiveBudgetLoading ? (
                              <>
                                <div className="metric-tiles-row">
                                  <div className="metric-tile">
                                    <div className="metric-tile-val">
                                      <Skeleton width="65px" height="22px" />
                                    </div>
                                    <div className="metric-tile-lbl" title="Available Balance">Balance</div>
                                  </div>

                                  <div className="metric-tile">
                                    <div className="metric-tile-val">
                                      <Skeleton width="55px" height="22px" />
                                    </div>
                                    <div className="metric-tile-lbl" title="Today's Spend">Today</div>
                                  </div>

                                  <div className="metric-tile">
                                    <div className="metric-tile-val">
                                      <Skeleton width="65px" height="22px" />
                                    </div>
                                    <div className="metric-tile-lbl" title="Lifetime Spent">Lifetime</div>
                                  </div>
                                </div>

                                <div className="card-buttons-row">
                                  {(hasConfiguredAdAccount || effectiveAdBudget) ? (
                                    <>
                                      <a
                                        href={
                                          effectiveAdBudget?.accountId
                                            ? `https://adsmanager.facebook.com/billing_hub/payment_settings?act=${effectiveAdBudget.accountId.replace(/^act_/, '')}`
                                            : 'https://adsmanager.facebook.com/'
                                        }
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="card-btn-primary"
                                        style={{ textDecoration: 'none' }}
                                      >
                                        <span>Top Up</span>
                                        <ArrowUpRight size={14} />
                                      </a>
                                      {hasAdminAccess && (
                                        <button
                                          type="button"
                                          className="card-btn-secondary"
                                          onClick={() => navigateTo('Admin', 'integrations')}
                                        >
                                          <span>Meta Settings</span>
                                        </button>
                                      )}
                                    </>
                                  ) : (
                                    <>
                                      <Skeleton width="86px" height="34px" borderRadius="8px" />
                                      {hasAdminAccess && <Skeleton width="115px" height="34px" borderRadius="8px" />}
                                    </>
                                  )}
                                </div>
                              </>
                            ) : !effectiveAdBudget ? (
                              <>
                                <div
                                  className="deals-empty-state"
                                  style={{ marginBottom: hasAdminAccess || hasConfiguredAdAccount ? 'var(--spacing-md)' : 0 }}
                                >
                                  {hasConfiguredAdAccount
                                    ? (adBudgetError || 'Unable to sync Meta Ad Budget right now')
                                    : 'No Meta Ad Account connected yet'}
                                </div>
                                {(hasAdminAccess || hasConfiguredAdAccount) && (
                                  <div className="card-buttons-row">
                                    {hasConfiguredAdAccount ? (
                                      <button
                                        type="button"
                                        className="card-btn-primary"
                                        onClick={() => loadAdAccountBudget(true)}
                                        disabled={isLoadingAdBudget}
                                      >
                                        <span>Retry Sync</span>
                                      </button>
                                    ) : (
                                      hasAdminAccess && (
                                        <button
                                          type="button"
                                          className="card-btn-primary"
                                          onClick={() => navigateTo('Admin', 'integrations')}
                                        >
                                          <span>Connect Meta Ads</span>
                                        </button>
                                      )
                                    )}
                                    {hasConfiguredAdAccount && hasAdminAccess && (
                                      <button
                                        type="button"
                                        className="card-btn-secondary"
                                        onClick={() => navigateTo('Admin', 'integrations')}
                                      >
                                        <span>Meta Settings</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <>
                                <div className="metric-tiles-row">
                                  <div className="metric-tile">
                                    <div className="metric-tile-val">
                                      <span className="fade-in-value">
                                        {formatCurrency(effectiveAdBudget?.prepaidBalance ?? effectiveAdBudget?.remainingSpendCap ?? 0, effectiveAdBudget?.currency || 'INR')}
                                      </span>
                                    </div>
                                    <div className="metric-tile-lbl" title="Available Balance">Balance</div>
                                  </div>

                                  <div className="metric-tile">
                                    <div className="metric-tile-val">
                                      <span className="fade-in-value">
                                        {formatCurrency(effectiveAdBudget?.todayInsights?.spend || 0, effectiveAdBudget?.currency || 'INR')}
                                      </span>
                                    </div>
                                    <div className="metric-tile-lbl" title="Today's Spend">Today</div>
                                  </div>

                                  <div
                                    className="metric-tile"
                                    data-tooltip={effectiveAdBudget?.amountSpent ? `Lifetime: ₹${Math.round(effectiveAdBudget.amountSpent).toLocaleString('en-IN')}` : undefined}
                                  >
                                    <div className="metric-tile-val">
                                      <span className="fade-in-value">
                                        {formatCompactCurrency(effectiveAdBudget?.amountSpent || 0, effectiveAdBudget?.currency || 'INR')}
                                      </span>
                                    </div>
                                    <div className="metric-tile-lbl" title="Lifetime Spent">Lifetime</div>
                                  </div>
                                </div>

                                <div className="card-buttons-row">
                                  <a
                                    href={
                                      adBudget?.accountId
                                        ? `https://adsmanager.facebook.com/billing_hub/payment_settings?act=${adBudget.accountId.replace(/^act_/, '')}`
                                        : 'https://adsmanager.facebook.com/'
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="card-btn-primary"
                                    style={{ textDecoration: 'none' }}
                                  >
                                    <span>Top Up</span>
                                    <ArrowUpRight size={14} />
                                  </a>
                                  {hasAdminAccess && (
                                    <button
                                      type="button"
                                      className="card-btn-secondary"
                                      onClick={() => navigateTo('Admin', 'integrations')}
                                    >
                                      <span>Meta Settings</span>
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </section>
                        )}

                        {/* Card 2: Unread Messages (Live) */}
                        {canViewMessages && (
                          <section className="dashboard-card dash-card-unread" data-tour="dash-unread-messages" aria-label="Unread Messages">
                            <div className="card-header-row">
                              <div className="card-title-group">
                                <MessageSquare size={18} strokeWidth={1.5} />
                                <h2 className="card-title">Unread Messages</h2>
                              </div>
                              <span className={`dash-card-count-pill ${!effectiveUnreadLoading && unreadMessageData.totalUnread > 0 ? 'is-accent' : ''}`}>
                                {effectiveUnreadLoading ? '—' : unreadMessageData.totalUnread}
                              </span>
                            </div>

                            <div className="deals-list">
                              {effectiveUnreadLoading ? (
                                [1, 2, 3].map((i) => (
                                  <div key={i} className="deal-row-skeleton">
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                      <Skeleton width="120px" height="15px" />
                                      <Skeleton width="160px" height="11px" />
                                    </div>
                                    <Skeleton width="42px" height="18px" borderRadius="10px" />
                                  </div>
                                ))
                              ) : unreadMessageData.threads.length > 0 ? (
                                <>
                                  {unreadMessageData.threads.slice(0, 3).map((thread) => (
                                    <button
                                      key={thread.id}
                                      type="button"
                                      className="dash-live-row fade-in-row"
                                      onClick={() => handleOpenMessageFromDashboard(thread)}
                                    >
                                      <div className="dash-live-row-main">
                                        <div className="deal-company">{thread.leadName}</div>
                                        <div className="dash-msg-preview">{thread.latestText}</div>
                                      </div>
                                      <div className="dash-live-row-right">
                                        <span className="dash-live-time">
                                          {thread.latestAt ? formatRelativeTime(thread.latestAt) : 'New'}
                                        </span>
                                        <span className="dash-unread-badge">{thread.unreadCount}</span>
                                      </div>
                                    </button>
                                  ))}
                                  {unreadMessageData.threads.length > 3 && (
                                    <button
                                      type="button"
                                      className="dash-more-link"
                                      onClick={() => navigateTo('Messages')}
                                    >
                                      +{unreadMessageData.threads.length - 3} more unread
                                    </button>
                                  )}
                                </>
                              ) : (
                                <div className="deals-empty-state">
                                  All caught up — no unread messages
                                </div>
                              )}
                            </div>
                          </section>
                        )}

                        {/* Card 3: Recent Deals (Dynamic) */}
                        {canViewDashboardDeals && (
                          <section className="dashboard-card dash-card-deals" data-tour="dash-recent-deals" aria-label="Recent Deals">
                            <div className="card-header-row">
                              <div className="card-title-group">
                                <Briefcase size={18} strokeWidth={1.5} />
                                <h2 className="card-title">Recent Deals</h2>
                              </div>
                              <span className="card-action-link" style={{ cursor: 'default' }}>
                                {isDashboardGlobal ? 'Company wide' : 'Assigned to me'}
                              </span>
                            </div>

                            <div className="filter-tabs-row" role="tablist">
                              {['Today', 'This Week', 'This Month'].map((tab) => (
                                <button
                                  key={tab}
                                  type="button"
                                  role="tab"
                                  className={`filter-tab-btn ${dealFilter === tab ? 'active' : ''}`}
                                  onClick={() => setDealFilter(tab)}
                                >
                                  {tab}
                                </button>
                              ))}
                            </div>

                            <div className="deals-list">
                              {isLoadingData ? (
                                [1, 2, 3].map((i) => (
                                  <div key={i} className="deal-row-skeleton">
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                      <Skeleton width="130px" height="15px" />
                                      <Skeleton width="75px" height="11px" />
                                    </div>
                                    <Skeleton width="68px" height="20px" borderRadius="10px" />
                                  </div>
                                ))
                              ) : filteredDeals.length > 0 ? (
                                filteredDeals.map((deal) => (
                                  <div key={deal.id || deal.company} className="deal-row fade-in-row">
                                    <div>
                                      <div className="deal-company">{deal.company}</div>
                                      <div className="deal-stage">{deal.stage}</div>
                                    </div>
                                    <div className="deal-value">{formatINR(deal.value)}</div>
                                  </div>
                                ))
                              ) : (
                                <div className="deals-empty-state">
                                  No deals recorded for {dealFilter.toLowerCase()}
                                </div>
                              )}
                            </div>
                          </section>
                        )}
                      </div>
                    </div>
                  </div>
                  {canViewDashboardActivity && (
                    <aside className="dashboard-sidebar-right" data-tour="dash-activity" aria-label="Recent CRM Activity Feed">
                      <div className="right-sidebar-title-row">
                        <Activity size={18} strokeWidth={1.5} />
                        <h2 className="right-sidebar-title">Recent Activity</h2>
                      </div>

                      <div className="activity-feed-list">
                        {isLoadingData ? (
                          [1, 2, 3].map((i) => (
                            <div key={i} className="activity-item-skeleton">
                              <Skeleton width="28px" height="28px" circle />
                              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                <Skeleton width="85%" height="13px" />
                                <Skeleton width="45%" height="10px" />
                              </div>
                            </div>
                          ))
                        ) : dynamicActivities.length > 0 ? (
                          dynamicActivities.map((act) => {
                            const Icon = act.icon;
                            return (
                              <div key={act.id} className="activity-item fade-in-item">
                                <div className="activity-icon-wrap">
                                  <Icon size={14} strokeWidth={1.5} />
                                </div>
                                <div className="activity-content">
                                  <p className="activity-text">{act.text}</p>
                                  <span className="activity-timestamp">{act.time}</span>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="activity-empty-state">
                            No recent activity recorded
                          </div>
                        )}
                      </div>
                    </aside>
                  )}
                </div>
              )}

              {activeTab === 'Analytics' && (
                <AnalyticsView
                  leads={analyticsLeads}
                  deals={analyticsDeals}
                  users={effectiveUsers}
                  pipelines={effectivePipelines}
                  activities={effectiveActivities}
                  isLoading={effectiveLoadingData}
                  isGlobal={isAnalyticsGlobal}
                  currentUser={user}
                  canViewAdBudget={canViewAdBudget}
                  adBudget={effectiveAdBudget}
                  isLoadingAdBudget={effectiveBudgetLoading}
                  onNavigate={navigateTo}
                />
              )}
              {activeTab === 'Messages' && (
                <MessagesView
                  key={isTourDemoActive ? 'tour-demo-messages' : 'live-messages'}
                  currentUser={user}
                  usersList={effectiveUsers}
                  tourDemoData={acmeDemoData}
                  onNavigateToLead={(leadId) => {
                    navigateTo('Leads');
                    setTimeout(() => {
                      window.dispatchEvent(
                        new CustomEvent('crm-open-lead-detail', {
                          detail: { leadId }
                        })
                      );
                    }, 80);
                  }}
                />
              )}
              {activeTab === 'Calendar' && (
                <CalendarView
                  user={user}
                  activeCompanyId={activeCompanyId}
                  followUps={effectiveFollowUps}
                  leads={effectiveLeads}
                  canViewFollowUps={canViewFollowUps}
                  followUpScope={followUpScope}
                  followUpBadgeFilter={followUpBadgeFilter}
                  demoTasks={acmeDemoData?.todos || null}
                  onOpenBookingSettings={() => {
                    navigateTo('Settings');
                    setSettingsSubTab('booking');
                  }}
                />
              )}
              {activeTab === 'Todos' && (
                <TodosView
                  key={isTourDemoActive ? 'tour-demo-todos' : 'live-todos'}
                  currentUser={user}
                  tourDemoData={acmeDemoData}
                />
              )}
              {activeTab === 'Settings' && (
                <div className="settings-workspace-layout">
                  <div className="settings-subnav-pane" data-tour="settings-subnav">
                    {(() => {
                      const isNativeMobile = Capacitor.isNativePlatform();
                      const settingsItems = [
                        { id: 'general', label: 'General', icon: Settings },
                        { id: 'profile', label: 'Profile', icon: User },
                        { id: 'templates', label: 'Templates', icon: FileText },
                        { id: 'booking', label: 'Booking Links', icon: Link2 },
                        ...(hasPermission(user, 'work_reports', 'view')
                          ? [{ id: 'daily-report', label: 'Work Reports', icon: FileChartPie }]
                          : []),
                        { id: 'security', label: 'Security', icon: ShieldCheck },
                        ...(!isNativeMobile
                          ? [{ id: 'recycle-bin', label: 'Recycle Bin', icon: Trash2, desktopOnly: true }]
                          : [])
                      ];
                      const activeSettingsIdx = settingsItems.findIndex((s) => s.id === settingsSubTab);
                      return (
                        <ul
                          className="settings-subnav-list"
                          onMouseLeave={() => {
                            setHoveredSubNavIdx(null);
                            setCanSlideSubHover(false);
                          }}
                        >
                          <li
                            className={`nav-hover-pill ${canSlideSubHover ? '' : 'is-idle'}`}
                            aria-hidden="true"
                            style={{
                              transform: `translateY(${subHoverPosIdx * 56}px)`,
                              opacity: hoveredSubNavIdx !== null && hoveredSubNavIdx !== activeSettingsIdx ? 1 : 0
                            }}
                          />
                          <li
                            className="nav-active-pill"
                            aria-hidden="true"
                            style={{
                              transform: `translateY(${Math.max(0, activeSettingsIdx) * 56}px)`,
                              opacity: 1
                            }}
                          />
                          {settingsItems.map((sub, idx) => {
                            const SubIcon = sub.icon;
                            return (
                              <li key={sub.id} className={`settings-subnav-item ${sub.desktopOnly ? 'is-desktop-only' : ''}`}>
                                <button
                                  type="button"
                                  data-tour={`settings-tab-${sub.id}`}
                                  className={`settings-subnav-btn ${settingsSubTab === sub.id ? 'active' : ''}`}
                                  onMouseEnter={() => {
                                    setSubHoverPosIdx(idx);
                                    if (hoveredSubNavIdx === null) {
                                      setCanSlideSubHover(false);
                                      setHoveredSubNavIdx(idx);
                                      setTimeout(() => setCanSlideSubHover(true), 20);
                                    } else {
                                      setHoveredSubNavIdx(idx);
                                    }
                                  }}
                                  onClick={() => setSettingsSubTab(sub.id)}
                                >
                                  <SubIcon size={16} strokeWidth={1.75} />
                                  <span>{sub.label}</span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      );
                    })()}
                  </div>
                  <div key={settingsSubTab} className="settings-content-pane tab-pane-animated">
                    {settingsSubTab === 'general' ? (
                      <SettingsGeneralView
                        key={isTourDemoActive ? 'tour-demo-settings-general' : 'live-settings-general'}
                        currentUser={user}
                        isTourDemo={isTourDemoActive}
                      />
                    ) : settingsSubTab === 'profile' ? (
                      <SettingsProfileView
                        key={isTourDemoActive ? 'tour-demo-settings-profile' : 'live-settings-profile'}
                        currentUser={user}
                        companyName={isTourDemoActive ? 'Acme' : activeCompanyProp?.name}
                        tourDemoData={acmeDemoData}
                      />
                    ) : settingsSubTab === 'templates' ? (
                      <SettingsTemplatesView
                        key={isTourDemoActive ? 'tour-demo-settings-templates' : 'live-settings-templates'}
                        currentUser={user}
                        tourDemoData={acmeDemoData}
                      />
                    ) : settingsSubTab === 'booking' ? (
                      <SettingsBookingView
                        key={isTourDemoActive ? 'tour-demo-settings-booking' : 'live-settings-booking'}
                        currentUser={user}
                        isTourDemo={isTourDemoActive}
                      />
                    ) : settingsSubTab === 'security' ? (
                      <SettingsSecurityView
                        key={isTourDemoActive ? 'tour-demo-settings-security' : 'live-settings-security'}
                        currentUser={user}
                        company={isTourDemoActive ? acmeDemoData.company : activeCompanyProp}
                        isTourDemo={isTourDemoActive}
                      />
                    ) : settingsSubTab === 'recycle-bin' ? (
                      Capacitor.isNativePlatform() ? (
                        <SettingsProfileView
                          key={isTourDemoActive ? 'tour-demo-settings-profile-fb' : 'live-settings-profile-fb'}
                          currentUser={user}
                          companyName={isTourDemoActive ? 'Acme' : activeCompanyProp?.name}
                          tourDemoData={acmeDemoData}
                        />
                      ) : (
                        <SettingsRecycleBinView
                          key={isTourDemoActive ? 'tour-demo-settings-recycle' : 'live-settings-recycle'}
                          currentUser={user}
                          tourDemoData={acmeDemoData}
                        />
                      )
                    ) : (
                      <SettingsDailyReportView
                        key={isTourDemoActive ? 'tour-demo-settings-reports' : 'live-settings-reports'}
                        currentUser={user}
                        tourDemoData={acmeDemoData}
                      />
                    )}
                  </div>
                </div>
              )}
              {activeTab === 'Admin' && (
                <div className="settings-workspace-layout">
                  {/* Secondary Settings Sub-navigation inside Settings Main Section */}
                  {(() => {
                    const isSettingsSubnavCollapsed = ((adminSubTab === 'stages' || adminSubTab === 'discovery' || adminSubTab === 'cold_engine') && isPipelineConfiguring) || adminSubTab === 'integrations' || adminSubTab === 'meta';
                    return (
                      <div
                        data-tour="admin-subnav"
                        className={`settings-subnav-pane ${isSettingsSubnavCollapsed ? 'settings-subnav-collapsed' : ''}`}
                      >
                        {(() => {
                          const subItems = [
                            ...(canManageUsers || user.role === 'admin' ? [{ id: 'users', label: 'Users', icon: Users }] : []),
                            ...(user.role === 'admin' ? [{ id: 'import', label: 'Import Leads', icon: UploadCloud }] : []),
                            ...(canManageMeta || user.role === 'admin' ? [{ id: 'integrations', label: 'Integrations', icon: Plug }] : []),
                            ...(canViewPipelines ? [{ id: 'stages', label: 'Pipeline', icon: GitFork }] : []),
                            ...(canViewPipelines || user.role === 'admin' ? [{ id: 'discovery', label: 'Discovery', icon: Compass }] : []),
                            ...(user.role === 'admin' ? [{ id: 'backups', label: 'Backups', icon: Database }] : [])
                          ];
                          const activeSubIdx = subItems.findIndex(
                            (sub) => adminSubTab === sub.id || (sub.id === 'discovery' && adminSubTab === 'cold_engine')
                          );

                          return (
                            <ul
                              className="settings-subnav-list"
                              onMouseLeave={() => {
                                setHoveredSubNavIdx(null);
                                setCanSlideSubHover(false);
                              }}
                            >
                              <li
                                className={`nav-hover-pill ${canSlideSubHover ? '' : 'is-idle'}`}
                                aria-hidden="true"
                                style={{
                                  transform: `translateY(${subHoverPosIdx * 56}px)`,
                                  opacity: hoveredSubNavIdx !== null && hoveredSubNavIdx !== activeSubIdx ? 1 : 0
                                }}
                              />
                              <li
                                className="nav-active-pill"
                                aria-hidden="true"
                                style={{
                                  transform: `translateY(${Math.max(0, activeSubIdx) * 56}px)`,
                                  opacity: activeSubIdx >= 0 ? 1 : 0
                                }}
                              />
                              {subItems.map((sub, idx) => {
                                const SubIcon = sub.icon;
                                const subDisabled = isConversionMode && sub.id !== 'users';
                                const showTooltip = !isSettingsSubnavCollapsed && !subDisabled;
                                return (
                                  <li key={sub.id}>
                                    <button
                                      type="button"
                                      data-tour={`admin-tab-${sub.id}`}
                                      className={`settings-subnav-btn ${(adminSubTab === sub.id || (sub.id === 'discovery' && adminSubTab === 'cold_engine')) ? 'active' : ''}`}
                                      onMouseEnter={() => {
                                        if (subDisabled) return;
                                        setSubHoverPosIdx(idx);
                                        if (hoveredSubNavIdx === null) {
                                          setCanSlideSubHover(false);
                                          setHoveredSubNavIdx(idx);
                                          setTimeout(() => setCanSlideSubHover(true), 20);
                                        } else {
                                          setHoveredSubNavIdx(idx);
                                        }
                                      }}
                                      onClick={() => navigateTo('Admin', sub.id)}
                                      disabled={subDisabled}
                                      style={subDisabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                                    >
                                      <SubIcon size={20} strokeWidth={1.75} />
                                      <span>{sub.label}</span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          );
                        })()}
                      </div>
                    );
                  })()}

                  {/* Settings Content Pane */}
                  <div key={adminSubTab} className="settings-content-pane tab-pane-animated">
                    {adminSubTab === 'users' && (canManageUsers || user.role === 'admin') && (
                      <AdminUsersView
                        key={isTourDemoActive ? 'tour-demo-admin-users' : 'live-admin-users'}
                        currentUser={user}
                        tourDemoData={acmeDemoData}
                        onLogout={onLogout}
                        onNavigateToBilling={canManageBilling ? () => navigateTo('Billing') : undefined}
                        onCurrentUserUpdated={handleCurrentUserUpdated}
                      />
                    )}
                    {adminSubTab === 'import' && user.role === 'admin' && (
                      <CsvImportView
                        key={isTourDemoActive ? 'tour-demo-admin-import' : 'live-admin-import'}
                        currentUser={user}
                        tourDemoData={acmeDemoData}
                        onNavigate={navigateTo}
                      />
                    )}
                    {(adminSubTab === 'integrations' || adminSubTab === 'meta') && (canManageMeta || user.role === 'admin') && (
                      <MetaIntegrationView
                        key={isTourDemoActive ? 'tour-demo-admin-integrations' : 'live-admin-integrations'}
                        currentUser={user}
                        tourDemoData={acmeDemoData}
                      />
                    )}
                    {adminSubTab === 'stages' && (
                      <PipelineSettingsView
                        key={isTourDemoActive ? 'tour-demo-admin-pipelines' : 'live-admin-pipelines'}
                        currentUser={user}
                        tourDemoData={acmeDemoData}
                        pipelineType="sales"
                        onConfigureStateChange={setIsPipelineConfiguring}
                      />
                    )}
                    {(adminSubTab === 'discovery' || adminSubTab === 'cold_engine') && (
                      <PipelineSettingsView
                        key={isTourDemoActive ? 'tour-demo-admin-discovery' : 'live-admin-discovery'}
                        currentUser={user}
                        tourDemoData={acmeDemoData}
                        pipelineType="cold"
                        onConfigureStateChange={setIsPipelineConfiguring}
                      />
                    )}
                    {adminSubTab === 'backups' && user.role === 'admin' && (
                      <BackupsView
                        key={isTourDemoActive ? 'tour-demo-admin-backups' : 'live-admin-backups'}
                        currentUser={user}
                        tourDemoData={acmeDemoData}
                      />
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'Billing' && canManageBilling && (
                <BillingSeatsView
                  key={isTourDemoActive ? 'tour-demo-billing' : 'live-billing'}
                  currentUser={user}
                  tourDemoData={acmeDemoData}
                  isConversionMode={isConversionMode}
                  onNavigateToUsers={(canManageUsers || user.role === 'admin') ? () => navigateTo('Admin', 'users') : undefined}
                  onCompanyUpdated={onCompanyUpdated}
                  onCurrentUserUpdated={handleCurrentUserUpdated}
                />
              )}

              {/* Operations Module - Two-Pane Workspace */}
              {activeTab === 'Operations' && (
                <OperationsRootView
                  subTab={operationsSubTab}
                  onNavigate={(targetSub) => navigateTo('Operations', targetSub)}
                />
              )}
            </div>
          )}

          {/* Persistent Leads Tab: keeps board mounted once visited for instant 0ms switching + live Realtime */}
          {canViewLeads && (hasVisitedLeads || activeTab === 'Leads') && (
            <div
              className="leads-keepalive-pane"
              aria-hidden={activeTab !== 'Leads' || isTourDemoActive}
              style={{
                display: activeTab === 'Leads' && !isTourDemoActive ? 'flex' : 'none',
                width: '100%',
                height: '100%',
                flex: 1,
                minHeight: 0,
                flexDirection: 'column'
              }}
            >
              <LeadsView
                key={`leads-view-${activeCompanyId || 'default'}`}
                isActive={activeTab === 'Leads' && !isTourDemoActive}
                currentUser={user}
                onNavigate={stableNavigateTo}
                onScheduleLaterOn={stableScheduleLaterOn}
                viewMode="leads"
                isMaximized={isLeadsMaximized}
                onToggleMaximize={stableToggleLeadsMaximize}
              />
            </div>
          )}

          {/* Read-safe Demo Leads View during Guided Tour */}
          {isTourDemoActive && canViewLeads && activeTab === 'Leads' && (
            <div
              className="leads-keepalive-pane"
              style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                flex: 1,
                minHeight: 0,
                flexDirection: 'column'
              }}
            >
              <LeadsView
                key="tour-demo-leads"
                isActive
                currentUser={user}
                viewMode="leads"
                tourDemoData={acmeDemoData}
              />
            </div>
          )}

          {/* Persistent Follow-ups Tab: keeps board mounted once visited for instant 0ms switching + live Realtime */}
          {canViewFollowUps && (hasVisitedFollowUps || activeTab === 'FollowUps') && (
            <div
              className="leads-keepalive-pane"
              aria-hidden={activeTab !== 'FollowUps' || isTourDemoActive}
              style={{
                display: activeTab === 'FollowUps' && !isTourDemoActive ? 'flex' : 'none',
                width: '100%',
                height: '100%',
                flex: 1,
                minHeight: 0,
                flexDirection: 'column'
              }}
            >
              <LeadsView
                key={`followups-view-${activeCompanyId || 'default'}`}
                isActive={activeTab === 'FollowUps' && !isTourDemoActive}
                currentUser={user}
                onNavigate={stableNavigateTo}
                onScheduleLaterOn={stableScheduleLaterOn}
                viewMode="followups"
                isMaximized={isLeadsMaximized}
                onToggleMaximize={stableToggleLeadsMaximize}
              />
            </div>
          )}

          {/* Read-safe Demo Follow-ups View during Guided Tour */}
          {isTourDemoActive && canViewFollowUps && activeTab === 'FollowUps' && (
            <div
              className="leads-keepalive-pane"
              style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                flex: 1,
                minHeight: 0,
                flexDirection: 'column'
              }}
            >
              <LeadsView
                key="tour-demo-followups"
                isActive
                currentUser={user}
                viewMode="followups"
                tourDemoData={acmeDemoData}
              />
            </div>
          )}

          {/* Persistent LaterOn Tab: Keeps iframe alive in DOM, never reloads on tab switches */}
          {hasVisitedLaterOn && (
            <div
              className="tab-pane-animated"
              style={{
                display: activeTab === 'LaterOn' ? 'flex' : 'none',
                width: '100%',
                height: '100%',
                flexDirection: 'column'
              }}
            >
              <LaterOnView prefillData={laterOnPrefill} />
            </div>
          )}
        </main>
      </div>

      {/* Quick Add Deal Modal */}
      {isDealModalOpen && (
        <div className="lead-modal-backdrop" onClick={() => setIsDealModalOpen(false)}>
          <div
            className="lead-modal-container"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="lead-modal-header">
              <h2 className="lead-modal-title">Create New Deal</h2>
              <button
                type="button"
                className="lead-modal-close-btn"
                onClick={() => setIsDealModalOpen(false)}
                aria-label="Close"
              >
                <X size={18} strokeWidth={1.5} />
              </button>
            </div>

            <form onSubmit={handleCreateDeal}>
              <div className="lead-modal-body">
                <div className="lead-field-group">
                  <label className="lead-field-label">Company Name</label>
                  <input
                    type="text"
                    className="lead-field-input"
                    placeholder="e.g. Tata Motors"
                    value={dealCompany}
                    onChange={(e) => setDealCompany(e.target.value)}
                    autoFocus
                    required
                  />
                </div>

                <div className="lead-field-group">
                  <label className="lead-field-label">Deal Value (₹ in INR)</label>
                  <input
                    type="number"
                    className="lead-field-input"
                    placeholder="e.g. 4500000"
                    value={dealValue}
                    onChange={(e) => setDealValue(e.target.value)}
                    required
                  />
                </div>

                <div className="lead-field-group">
                  <label className="lead-field-label">Stage</label>
                  <select
                    className="lead-field-input"
                    value={dealStage}
                    onChange={(e) => setDealStage(e.target.value)}
                  >
                    <option value="Discovery">Discovery</option>
                    <option value="Contacted">Contacted</option>
                    <option value="Qualified">Qualified</option>
                    <option value="Proposal Sent">Proposal Sent</option>
                    <option value="Negotiation">Negotiation</option>
                    <option value="Closed Won">Closed Won</option>
                    <option value="Closed Lost">Closed Lost</option>
                  </select>
                </div>

                <div className="lead-field-group">
                  <label className="lead-field-label">Period</label>
                  <select
                    className="lead-field-input"
                    value={dealPeriod}
                    onChange={(e) => setDealPeriod(e.target.value)}
                  >
                    <option value="Today">Today</option>
                    <option value="This Week">This Week</option>
                    <option value="This Month">This Month</option>
                  </select>
                </div>
              </div>

              <div className="lead-modal-footer">
                <button
                  type="button"
                  className="lead-modal-cancel-btn"
                  onClick={() => setIsDealModalOpen(false)}
                  disabled={isSubmittingDeal}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="lead-modal-submit-btn"
                  disabled={isSubmittingDeal}
                >
                  {isSubmittingDeal ? 'Creating...' : 'Create Deal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CRM Wrapped Interactive Story Modal */}
      <WrappedModal
        isOpen={isWrappedOpen}
        onClose={handleCloseWrapped}
        leads={leads}
        deals={deals}
        activities={activities}
        users={usersList}
        pipelines={pipelinesList}
        adBudget={canViewAdBudget ? adBudget : null}
        companyName={activeCompanyMeta?.name || 'Your Workspace'}
        currentUser={user}
      />

      {/* Slide-in Notifications Drawer */}
      <NotificationDrawer
        isOpen={isNotifDrawerOpen}
        onClose={() => setIsNotifDrawerOpen(false)}
        notifications={notifications}
        mobileNotifPermission={mobileNotifPermission}
        onEnableMobileNotifications={() => requestOrOpenNotificationSettings(user)}
        onClearAll={() => {
          clearAllNotifications(user?.id);
          setNotifications([]);
        }}
        onOpenFollowUps={() => navigateTo('FollowUps')}
        onViewLead={(leadId, lead) => {
          navigateTo('Leads');
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('crm-open-lead-detail', {
                detail: { leadId, lead }
              })
            );
          }, 80);
        }}
      />

      <PullToRefresh
        onRefresh={async () => {
          if (!activeCompanyId || !user?.id) return;
          try {
            await Promise.allSettled([
              hydrateUserPreferences(user.id),
              supabase
                .from('user_notifications')
                .select('*')
                .eq('company_id', activeCompanyId)
                .eq('user_id', user.id)
                .order('created_at', { ascending: false })
                .limit(50)
                .then(({ data, error }) => {
                  if (!error && Array.isArray(data)) {
                    mergeRemoteNotifications(data);
                  }
                }),
              fetchFollowUps().then((fus) => {
                if (Array.isArray(fus)) setSidebarFollowUps(fus);
              })
            ]);
          } catch {
            // Soft refresh only
          }
        }}
      />

      {/* Slide-in Support & Help Hub */}
      <SupportDrawer
        isOpen={isSupportDrawerOpen}
        onClose={() => setIsSupportDrawerOpen(false)}
        currentUser={user}
      />

      {/* 3D Floating AI Assistant Widget (orb hidden on Messages inside widget; modal stays available) */}
      <AiAssistantWidget
        leads={leads}
        deals={deals}
        pipelinesList={pipelinesList}
        usersList={usersList}
        currentUser={user}
        activities={activities}
        activeTab={activeTab}
        adminSubTab={adminSubTab}
        adBudget={adBudget}
        canViewAdBudget={canViewAdBudget}
        onNavigate={navigateTo}
      />

      {/* Mobile Activity Bottom Sheet (Up to 70% of screen) */}
      {isMobileActivityOpen && (
        <>
          <div
            className="mobile-activity-backdrop"
            onClick={() => setIsMobileActivityOpen(false)}
          />
          <div className="mobile-activity-sheet" role="dialog" aria-modal="true" aria-label="Recent CRM Activity">
            <div className="mobile-activity-sheet-handle" />
            <div className="mobile-activity-sheet-header">
              <div className="mobile-activity-sheet-title">
                <Activity size={18} strokeWidth={1.75} />
                <span>Recent Activity</span>
              </div>
              <button
                type="button"
                className="mobile-activity-sheet-close"
                onClick={() => setIsMobileActivityOpen(false)}
                aria-label="Close activity panel"
              >
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>

            <div className="mobile-activity-sheet-body">
              <div className="activity-feed-list" style={{ maxHeight: 'none' }}>
                {isLoadingData ? (
                  [1, 2, 3, 4].map((i) => (
                    <div key={i} className="activity-item-skeleton">
                      <Skeleton width="28px" height="28px" circle />
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <Skeleton width="85%" height="13px" />
                        <Skeleton width="45%" height="10px" />
                      </div>
                    </div>
                  ))
                ) : dynamicActivities.length > 0 ? (
                  dynamicActivities.map((act) => {
                    const Icon = act.icon;
                    return (
                      <div key={act.id} className="activity-item fade-in-item">
                        <div className="activity-icon-wrap">
                          <Icon size={14} strokeWidth={1.5} />
                        </div>
                        <div className="activity-content">
                          <p className="activity-text">{act.text}</p>
                          <span className="activity-timestamp">{act.time}</span>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="activity-empty-state">
                    No recent activity recorded
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Tap outside the expanded navbar to collapse it */}
      {isMobileMoreOpen && (
        <div
          className="mobile-more-backdrop"
          onClick={() => setIsMobileMoreOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Fixed Mobile Bottom Navigation Bar (Icons Only, Full-Cell Hit Area) */}
      <nav
        className={`mobile-bottom-navbar ${isMobileMoreOpen ? 'is-expanded' : ''}`}
        aria-label="Mobile Navigation"
      >
        <div
          className="mobile-nav-row"
          style={{
            '--nav-count': mobileBottomNavCount,
            '--nav-active-index': Math.max(0, mobileBottomNavActiveIndex)
          }}
        >
          {mobileBottomNavActiveIndex >= 0 && (
            <span className="mobile-nav-active-pill" aria-hidden="true" />
          )}
          {/* 1. Dashboard */}
          <button
            type="button"
            aria-label="Dashboard"
            disabled={isConversionMode}
            style={isConversionMode ? { opacity: 0.35 } : undefined}
            className={`mobile-nav-cell ${!isMobileMoreOpen && (activeTab === 'Dashboard' || activeTab === 'Analytics') ? 'active' : ''}`}
            onClick={() => {
              setIsMobileActivityOpen(false);
              setIsMobileMoreOpen(false);
              navigateTo('Dashboard');
            }}
          >
            <div className="mobile-nav-icon-wrap">
              <LayoutDashboard size={22} strokeWidth={1.75} fill={!isMobileMoreOpen && (activeTab === 'Dashboard' || activeTab === 'Analytics') ? 'currentColor' : 'none'} />
            </div>
          </button>

          {/* 2. Leads */}
          {canViewLeads && (
            <button
              type="button"
              aria-label="Leads"
              disabled={isConversionMode}
              style={isConversionMode ? { opacity: 0.35 } : undefined}
              className={`mobile-nav-cell ${!isMobileMoreOpen && activeTab === 'Leads' ? 'active' : ''}`}
              onClick={() => {
                setIsMobileActivityOpen(false);
                setIsMobileMoreOpen(false);
                navigateTo('Leads');
              }}
            >
              <div className="mobile-nav-icon-wrap">
                <Users size={22} strokeWidth={1.75} fill={!isMobileMoreOpen && activeTab === 'Leads' ? 'currentColor' : 'none'} />
              </div>
            </button>
          )}

          {/* 3. Follow-ups */}
          {canViewFollowUps && (
            <button
              type="button"
              aria-label="Follow-ups"
              disabled={isConversionMode}
              style={isConversionMode ? { opacity: 0.35 } : undefined}
              className={`mobile-nav-cell ${!isMobileMoreOpen && activeTab === 'FollowUps' ? 'active' : ''}`}
              onClick={() => {
                setIsMobileActivityOpen(false);
                setIsMobileMoreOpen(false);
                navigateTo('FollowUps');
              }}
            >
              <div className="mobile-nav-icon-wrap">
                <CalendarClock
                  size={22}
                  strokeWidth={!isMobileMoreOpen && activeTab === 'FollowUps' ? 2.1 : 1.75}
                  className="is-outline-active"
                />
                {dueFollowUpsCount > 0 && (
                  <span className={`mobile-nav-badge ${overdueFollowUpsCount > 0 ? 'urgent' : ''}`}>
                    {dueFollowUpsCount > 99 ? '99+' : dueFollowUpsCount}
                  </span>
                )}
              </div>
            </button>
          )}

          {/* 4. To-Do's */}
          <button
            type="button"
            aria-label="To-Do's"
            disabled={isConversionMode}
            style={isConversionMode ? { opacity: 0.35 } : undefined}
            className={`mobile-nav-cell ${!isMobileMoreOpen && activeTab === 'Todos' ? 'active' : ''}`}
            onClick={() => {
              setIsMobileActivityOpen(false);
              setIsMobileMoreOpen(false);
              navigateTo('Todos');
            }}
          >
            <div className="mobile-nav-icon-wrap">
              <ListTodo size={22} strokeWidth={1.75} fill={!isMobileMoreOpen && activeTab === 'Todos' ? 'currentColor' : 'none'} />
            </div>
          </button>

          {/* 5. More / Workspace Menu */}
          {showMobileThreeDots ? (
            <button
              type="button"
              aria-label="Workspace Menu"
              aria-expanded={isMobileMoreOpen}
              aria-controls="mobile-workspace-menu"
              className={`mobile-nav-cell ${isMobileMoreOpen || activeTab === 'Settings' || activeTab === 'Admin' || activeTab === 'Billing' || activeTab === 'Messages' || activeTab === 'Operations' || toolsList.some((t) => t.name === activeTab) ? 'active' : ''}`}
              onClick={() => {
                haptic.selection();
                setIsMobileActivityOpen(false);
                setIsMobileMoreOpen((prev) => !prev);
              }}
            >
              <div className="mobile-nav-icon-wrap">
                <ChevronUp
                  size={22}
                  strokeWidth={1.75}
                  className={`is-outline-active mobile-nav-chevron ${isMobileMoreOpen ? 'is-open' : ''}`}
                />
              </div>
            </button>
          ) : toolsList.length === 1 ? (
            (() => {
              const singleTool = toolsList[0];
              const SingleToolIcon = singleTool.icon;
              return (
                <button
                  type="button"
                  aria-label={singleTool.label}
                  className={`mobile-nav-cell ${!isMobileMoreOpen && activeTab === singleTool.name ? 'active' : ''}`}
                  onClick={() => {
                    setIsMobileActivityOpen(false);
                    setIsMobileMoreOpen(false);
                    navigateTo(singleTool.name);
                  }}
                >
                  <div className="mobile-nav-icon-wrap">
                    <SingleToolIcon size={22} strokeWidth={1.75} fill={!isMobileMoreOpen && activeTab === singleTool.name ? 'currentColor' : 'none'} />
                  </div>
                </button>
              );
            })()
          ) : null}
        </div>

        <div
          id="mobile-workspace-menu"
          className="mobile-nav-expand-panel"
          aria-hidden={!isMobileMoreOpen}
        >
          <div className="mobile-nav-expand-inner">
            <div className="mobile-more-header">Workspace</div>
            <div className="mobile-more-grid" role="menu" aria-label="Workspace menu">
              {mobileWorkspaceMenuItems.map((item) => {
                if (item.divider) {
                  return (
                    <div
                      key={item.key}
                      className="mobile-more-divider"
                      aria-hidden="true"
                    />
                  );
                }
                if (item.variant === 'rewind') {
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className="mobile-more-item mobile-more-rewind-item"
                      onClick={() => {
                        setIsMobileMoreOpen(false);
                        item.onSelect();
                      }}
                      role="menuitem"
                    >
                      <span className="mobile-more-rewind-glow" aria-hidden="true" />
                      <span className="mobile-more-rewind-glow is-secondary" aria-hidden="true" />
                      <span className="mobile-more-rewind-text">
                        <span className="mobile-more-rewind-title">{item.label}</span>
                        <span className="mobile-more-rewind-sub">Your year in review</span>
                      </span>
                      <span className="mobile-more-rewind-arrow-wrap" aria-hidden="true">
                        <ArrowUpRight
                          size={15}
                          strokeWidth={2.1}
                          className="mobile-more-rewind-arrow"
                        />
                      </span>
                    </button>
                  );
                }
                const ItemIcon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`mobile-more-item ${item.active ? 'active' : ''}`}
                    onClick={() => {
                      setIsMobileMoreOpen(false);
                      item.onSelect();
                    }}
                    role="menuitem"
                  >
                    <div className="mobile-more-icon-wrap">
                      <ItemIcon size={18} strokeWidth={1.75} />
                    </div>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </nav>

      {/* Discovery Autopilot Notification Toast */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            background: 'var(--accent-solid)',
            color: 'var(--accent-on-solid)',
            padding: '12px 20px',
            borderRadius: '10px',
            boxShadow: 'var(--shadow-toast)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 14,
            fontWeight: 500,
            pointerEvents: 'none'
          }}
        >
          <Zap size={16} style={{ color: 'var(--status-info-sky)', flexShrink: 0 }} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* First-Login Guided Tour & Demo Workspace Sandbox (Desktop Web Only) */}
      {isDesktopTourEligible && (
        <GuidedTourOverlay
          phase={tourPhase}
          steps={tourSteps}
          onStartTour={startGuidedTour}
          onIntroComplete={() => setTourPhase('active')}
          onDismissWelcome={handleDismissTourWelcome}
          onExitTour={handleExitTour}
          onCompleteTour={handleCompleteTour}
          onEnsureTab={(tabName, subTab) => {
            if (tabName === 'Settings') {
              if (activeTab !== 'Settings') navigateTo('Settings');
              if (subTab && settingsSubTab !== subTab) setSettingsSubTab(subTab);
              return;
            }
            if (tabName === 'Admin') {
              const firstAdminSub = (canManageUsers || user?.role === 'admin')
                ? 'users'
                : (canManageMeta || user?.role === 'admin')
                  ? 'integrations'
                  : 'stages';
              const targetSub = subTab || adminSubTab || firstAdminSub;
              const resolvedSub =
                targetSub === 'users' && !(canManageUsers || user?.role === 'admin')
                  ? firstAdminSub
                  : targetSub;
              if (activeTab !== 'Admin' || adminSubTab !== resolvedSub) {
                navigateTo('Admin', resolvedSub);
              }
              return;
            }
            if (activeTab !== tabName) navigateTo(tabName);
          }}
        />
      )}
    </div>
  );
}
