import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { isReducedMotionActive } from '../lib/motionSettings';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  AlertCircle,
  Plus,
  Trash2,
  X,
  Layers,
  ChevronDown,
  Check,
  Search,
  FileText,
  Eye,
  EyeOff,
  AlertTriangle,
  Key,
  ShieldCheck,
  Unlink,
  MessageCircle,
  Send,
  Phone,
  Zap,
  Mail,
  Globe,
  Monitor,
  ArrowUpRight,
  Activity,
  Database,
  CheckCheck,
  Download,
  ArrowLeft,
  ExternalLink,
  Table2
} from 'lucide-react';
import EmailIntegrationView from './EmailIntegrationView';
import WebsiteFormsView from './WebsiteFormsView';
import WebsitePixelView from './WebsitePixelView';
import GoogleSheetsIntegrationView from './GoogleSheetsIntegrationView';
import { fetchEmailConfig } from '../lib/email';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId, readTenantCache, writeTenantCache, removeTenantCache, readTenantString, writeTenantString } from '../lib/tenant';
import {
  fetchAdAccountDatasets,
  sendMetaCapiTestEvent,
  fetchMetaCapiLogs,
  parseDatasetConfig,
  serializeDatasetConfig
} from '../lib/metaCapi';
import {
  loginWithMeta,
  fetchUserPages,
  fetchAdAccountPromotedPages,
  diagnoseEmptyMetaPages,
  fetchUserAdAccounts,
  checkPageWebhookSubscription,
  subscribePageWebhook,
  fetchPageLeadForms,
  fetchFormLeadsByDateRange,
  validateMetaToken,
  exchangeForLongLivedUserToken,
  loginWithWhatsApp,
  fetchUserWhatsAppAccounts,
  subscribeWhatsAppWebhook,
  fetchAdAccountBudget
} from '../lib/metaSdk';
import {
  testWhatsAppCredentials,
  fetchWhatsAppTemplates,
  sendWhatsAppMessage
} from '../lib/whatsapp';
import {
  analyzeMetaLeadsForImport,
  executeMetaLeadsImport
} from '../lib/metaFormImport';
import Skeleton from './common/Skeleton';
import CustomSelect from './common/CustomSelect';
import '../styles/pipeline.css';
import '../styles/meta.css';

function MorphCollapse({ isOpen, children, className = '', collapseMarginTop = 0 }) {
  const containerRef = useRef(null);
  const didMountRef = useRef(false);
  const prevOpenRef = useRef(isOpen);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const marginVal = collapseMarginTop ? `${collapseMarginTop}px` : '0px';

    if (!didMountRef.current) {
      didMountRef.current = true;
      prevOpenRef.current = isOpen;
      el.style.height = isOpen ? 'auto' : '0px';
      el.style.opacity = isOpen ? '1' : '0';
      el.style.marginTop = isOpen ? marginVal : '0px';
      el.style.overflow = isOpen ? '' : 'hidden';
      el.style.pointerEvents = isOpen ? 'auto' : 'none';
      return;
    }

    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (wasOpen === isOpen) return;

    const prefersReduced = isReducedMotionActive();

    if (prefersReduced) {
      el.style.transition = 'none';
      el.style.height = isOpen ? 'auto' : '0px';
      el.style.opacity = isOpen ? '1' : '0';
      el.style.marginTop = isOpen ? marginVal : '0px';
      el.style.overflow = isOpen ? '' : 'hidden';
      el.style.pointerEvents = isOpen ? 'auto' : 'none';
      return;
    }

    if (isOpen) {
      const targetHeight = el.scrollHeight;
      el.style.transition = 'none';
      el.style.height = '0px';
      el.style.opacity = '0';
      el.style.marginTop = '0px';
      el.style.overflow = 'hidden';
      el.style.pointerEvents = 'auto';
      void el.offsetHeight;
      el.style.transition =
        'height 0.55s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.42s ease, margin-top 0.55s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.height = `${targetHeight}px`;
      el.style.opacity = '1';
      el.style.marginTop = marginVal;
    } else {
      const currentHeight = el.scrollHeight;
      el.style.transition = 'none';
      el.style.height = `${currentHeight}px`;
      el.style.opacity = '1';
      el.style.marginTop = marginVal;
      el.style.overflow = 'hidden';
      el.style.pointerEvents = 'none';
      void el.offsetHeight;
      el.style.transition =
        'height 0.55s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.42s ease, margin-top 0.55s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.height = '0px';
      el.style.opacity = '0';
      el.style.marginTop = '0px';
    }
  }, [isOpen, collapseMarginTop]);

  const handleTransitionEnd = (e) => {
    if (e.target !== containerRef.current || e.propertyName !== 'height') return;
    const el = containerRef.current;
    if (prevOpenRef.current) {
      el.style.height = 'auto';
      el.style.overflow = '';
    }
  };

  return (
    <div
      ref={containerRef}
      className={`fb-morph-collapse ${isOpen ? 'is-open' : ''} ${className}`}
      onTransitionEnd={handleTransitionEnd}
    >
      {children}
    </div>
  );
}

function CustomDropdown({
  value,
  onChange,
  options = [],
  placeholder = 'Select option...',
  searchable = false,
  searchPlaceholder = 'Search...',
  className = ''
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  const selectedOption = options.find(o => String(o.value) === String(value));

  const filteredOptions = searchable && search.trim()
    ? options.filter(o =>
      (o.label || '').toLowerCase().includes(search.toLowerCase()) ||
      (o.sublabel || '').toLowerCase().includes(search.toLowerCase())
    )
    : options;

  return (
    <div className={`meta-custom-select-wrap ${className}`} ref={dropdownRef}>
      <button
        type="button"
        className={`meta-custom-select-trigger ${isOpen ? 'active' : ''}`}
        onClick={() => setIsOpen(s => !s)}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
          {selectedOption ? (
            <>
              {selectedOption.badge}
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {selectedOption.label}
              </span>
              {selectedOption.sublabel && (
                <span className="meta-custom-select-sublabel">
                  {selectedOption.sublabel}
                </span>
              )}
            </>
          ) : (
            <span style={{ color: 'var(--ink-subtle)' }}>{placeholder}</span>
          )}
        </span>
        <ChevronDown size={14} className={`meta-custom-select-arrow ${isOpen ? 'open' : ''}`} />
      </button>

      {isOpen && (
        <div className="meta-custom-select-menu">
          {searchable && (
            <div className="meta-custom-select-search">
              <input
                type="text"
                className="meta-custom-select-search-input"
                placeholder={searchPlaceholder}
                value={search}
                onChange={e => setSearch(e.target.value)}
                autoFocus
              />
            </div>
          )}
          {filteredOptions.length === 0 ? (
            <div style={{ padding: '8px', textAlign: 'center', fontSize: '12px', color: 'var(--ink-subtle)' }}>
              No matches found
            </div>
          ) : (
            filteredOptions.map(opt => {
              const isSelected = String(opt.value) === String(value);
              return (
                <div
                  key={opt.value}
                  className={`meta-custom-select-option ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                    setSearch('');
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    {opt.badge}
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {opt.label}
                    </span>
                    {opt.sublabel && (
                      <span className="meta-custom-select-sublabel">
                        {opt.sublabel}
                      </span>
                    )}
                  </span>
                  {isSelected && <Check size={13} color="var(--brand-meta)" style={{ flexShrink: 0 }} />}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

const INTEGRATION_CHANNELS = [
  {
    id: 'facebook',
    label: 'Facebook Ads',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0 }}>
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
      </svg>
    )
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp API',
    icon: <MessageCircle size={20} strokeWidth={1.75} style={{ flexShrink: 0 }} />
  },
  {
    id: 'email',
    label: 'Email',
    icon: <Mail size={20} strokeWidth={1.75} style={{ flexShrink: 0 }} />
  },
  {
    id: 'website',
    label: 'Website Forms',
    icon: <FileText size={20} strokeWidth={1.75} style={{ flexShrink: 0 }} />
  },
  {
    id: 'sheets',
    label: 'Google Sheets',
    icon: <Table2 size={20} strokeWidth={1.75} style={{ flexShrink: 0 }} />
  },
  {
    id: 'pixel',
    label: 'Website Pixel',
    icon: <Activity size={20} strokeWidth={1.75} style={{ flexShrink: 0 }} />
  }
];

export default function MetaIntegrationView({ currentUser, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  const demoMeta = isTourDemo ? tourDemoData?.adminDemo?.metaConfig || null : null;
  const demoWa = isTourDemo ? tourDemoData?.adminDemo?.whatsappConfig || null : null;
  const activeCompanyId = getActiveCompanyId() || currentUser?.company_id || null;
  const [config, setConfig] = useState(() => {
    if (demoMeta) return demoMeta;
    const parsed = readTenantCache('crm_cached_meta_config', null, activeCompanyId);
    if (parsed && typeof parsed === 'object') return parsed;
    return {
      app_id: import.meta.env.VITE_META_APP_ID || '',
      app_secret: '',
      access_token: '',
      verify_token: '',
      ad_account_id: '',
      lead_form_ids: '',
      page_id: '',
      is_connected: false,
      connected_page_name: '',
      connected_account_name: '',
      dataset_id: '',
      capi_enabled: false,
      test_event_code: ''
    };
  });

  const [rowId, setRowId] = useState(null);
  const [isLoading, setIsLoading] = useState(() => !isTourDemo);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);
  const [saveError, setSaveError] = useState('');

  // Lead Forms State
  const [forms, setForms] = useState(() => {
    if (isTourDemo && Array.isArray(tourDemoData?.adminDemo?.connectedForms)) {
      return tourDemoData.adminDemo.connectedForms;
    }
    const parsed = readTenantCache('crm_cached_connected_forms', [], activeCompanyId);
    return Array.isArray(parsed) ? parsed : [];
  });
  const [pipelines, setPipelines] = useState(() => {
    if (isTourDemo && Array.isArray(tourDemoData?.pipelinesList)) {
      return tourDemoData.pipelinesList;
    }
    const parsed = readTenantCache('crm_cached_pipelines', [], activeCompanyId);
    return Array.isArray(parsed) ? parsed : [];
  });
  const [crmUsers, setCrmUsers] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.usersList) ? tourDemoData.usersList : []
  );

  // 1-Click Facebook OAuth States
  const [isConnectingFb, setIsConnectingFb] = useState(false);
  const [showSystemTokenBox, setShowSystemTokenBox] = useState(false);
  const [showTokenGuide, setShowTokenGuide] = useState(false);
  const [systemTokenInput, setSystemTokenInput] = useState('');
  const [expandedRuleFormId, setExpandedRuleFormId] = useState(null);
  const [savingFormRuleId, setSavingFormRuleId] = useState(null);
  const [fbConnectError, setFbConnectError] = useState('');
  const [fbSuccessBanner, setFbSuccessBanner] = useState('');

  // Token Health & Diagnostics
  const [tokenHealth, setTokenHealth] = useState(() =>
    isTourDemo
      ? { status: 'valid', message: 'Connected', code: null, name: 'Acme Marketing Page' }
      : { status: 'idle', message: '', code: null, name: '' }
  );
  const [isHealthBannerDismissed, setIsHealthBannerDismissed] = useState(false);

  // Page Leadgen Webhook Subscription Diagnostics
  const [webhookStatus, setWebhookStatus] = useState(() =>
    isTourDemo
      ? { status: 'subscribed', message: 'Active', isResubscribing: false }
      : { status: 'idle', message: '', isResubscribing: false }
  );
  const [isSyncingLeads, setIsSyncingLeads] = useState(false);

  // Manual Credentials Drawer/Card
  const [showManualConfig, setShowManualConfig] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [isTokenFocused, setIsTokenFocused] = useState(false);
  const [isSecretFocused, setIsSecretFocused] = useState(false);
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [manualFeedback, setManualFeedback] = useState(null);

  const formatTokenDisplay = (val, isFocused, isRevealed) => {
    if (!val) return '';
    if (isRevealed || isFocused) return val;
    if (val.startsWith('EAA')) {
      return `${val.slice(0, 4)} ••••••••••••••••`;
    }
    return '••••••••••••••••';
  };

  const formatSecretDisplay = (val, isFocused, isRevealed) => {
    if (!val) return '';
    if (isRevealed || isFocused) return val;
    return '••••••••••••••••';
  };

  // Asset Selection Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [discoveredPages, setDiscoveredPages] = useState([]);
  const [discoveredAdAccounts, setDiscoveredAdAccounts] = useState(() => {
    const parsed = readTenantCache('crm_cached_discovered_ad_accounts', [], activeCompanyId);
    return Array.isArray(parsed) ? parsed : [];
  });
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);
  const [selectedPageId, setSelectedPageId] = useState('');
  const [selectedAdAccountId, setSelectedAdAccountId] = useState('');
  const [discoveredForms, setDiscoveredForms] = useState([]);
  const [selectedFormIds, setSelectedFormIds] = useState([]);
  const [isLoadingForms, setIsLoadingForms] = useState(false);
  const [isSubmittingSelection, setIsSubmittingSelection] = useState(false);
  const [fbUserToken, setFbUserToken] = useState('');
  const [pageFormsCache, setPageFormsCache] = useState({});
  const [pageFormsErrorCache, setPageFormsErrorCache] = useState({});
  const [adAccountPageIdsMap, setAdAccountPageIdsMap] = useState({});
  const [isScanningPages, setIsScanningPages] = useState(false);

  const [testFeedback, setTestFeedback] = useState(null);
  const feedbackTimerRef = useRef(null);

  // Ad Account Budget & Health State
  const [adBudget, setAdBudget] = useState(() => {
    return readTenantCache('crm_cached_ad_budget', null, activeCompanyId);
  });
  const [isLoadingAdBudget, setIsLoadingAdBudget] = useState(false);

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

  const loadAdBudget = async () => {
    if (!config.ad_account_id) return;
    setIsLoadingAdBudget(true);
    try {
      const userTok = fbUserToken || config.user_access_token || readTenantString('crm_meta_user_token', null, activeCompanyId);
      const waAccess = config.whatsapp_access_token;
      const b = await fetchAdAccountBudget(
        config.ad_account_id,
        userTok || waAccess || config.access_token,
        [waAccess, config.access_token, userTok]
      );
      if (b) {
        setAdBudget(b);
        writeTenantCache('crm_cached_ad_budget', b, activeCompanyId);
      }
    } catch (err) {
      console.warn('Could not fetch ad budget in MetaIntegrationView:', err);
    } finally {
      setIsLoadingAdBudget(false);
    }
  };

  useEffect(() => {
    if (config.is_connected && config.ad_account_id) {
      loadAdBudget();
    }
  }, [config.is_connected, config.ad_account_id, config.user_access_token]);

  // Auto-fetch accessible Ad Accounts when connected so switcher is always populated
  useEffect(() => {
    const fetchAccounts = async () => {
      const userTok = fbUserToken || config.user_access_token || readTenantString('crm_meta_user_token', null, activeCompanyId);
      const waAccess = config.whatsapp_access_token;
      const pageTok = config.access_token;
      try {
        const accounts = await fetchUserAdAccounts(userTok, [waAccess, pageTok]);
        if (accounts && accounts.length > 0) {
          setDiscoveredAdAccounts(accounts);
          writeTenantCache('crm_cached_discovered_ad_accounts', accounts, activeCompanyId);
        }
      } catch (e) {
        console.warn('Could not auto-fetch ad accounts:', e);
      }
    };
    if (config.is_connected) {
      fetchAccounts();
    }
  }, [config.is_connected, config.whatsapp_access_token, config.access_token, config.user_access_token, fbUserToken]);

  const handleSwitchAdAccount = async (newAccountId) => {
    if (!newAccountId) return;
    const cleanId = `act_${String(newAccountId).replace(/^act_/, '')}`;
    if (cleanId === config.ad_account_id) return;

    setIsSwitchingAccount(true);
    const matched = discoveredAdAccounts.find(
      a => String(a.account_id || a.id).replace(/^act_/, '') === String(newAccountId).replace(/^act_/, '')
    );
    const newAccountName = matched?.name || cleanId;

    const updatedConfig = {
      ...config,
      ad_account_id: cleanId,
      connected_account_name: newAccountName
    };
    setConfig(updatedConfig);
    writeTenantCache('crm_cached_meta_config', updatedConfig, activeCompanyId);

    if (rowId && activeCompanyId) {
      try {
        await supabase
          .from('meta_config')
          .update({
            ad_account_id: cleanId,
            connected_account_name: newAccountName,
            updated_at: new Date().toISOString()
          })
          .eq('id', rowId)
          .eq('company_id', activeCompanyId);
      } catch (err) {
        console.error('Error switching ad account in DB:', err);
      }
    }

    setFbSuccessBanner(`Switched Ad Budget tracking to "${newAccountName}"!`);
    setTimeout(() => setFbSuccessBanner(''), 4000);

    // Refresh budget for this newly selected ad account
    setIsLoadingAdBudget(true);
    try {
      const userTok = fbUserToken || config.user_access_token || readTenantString('crm_meta_user_token', null, activeCompanyId);
      const waAccess = config.whatsapp_access_token;
      const b = await fetchAdAccountBudget(
        cleanId,
        userTok || waAccess || config.access_token,
        [waAccess, config.access_token, userTok]
      );
      if (b) {
        setAdBudget(b);
        writeTenantCache('crm_cached_ad_budget', b, activeCompanyId);
      }
      loadDatasets(cleanId, userTok || waAccess || config.access_token);
    } catch (err) {
      console.warn('Could not fetch budget after switching ad account:', err);
    } finally {
      setIsLoadingAdBudget(false);
      setIsSwitchingAccount(false);
    }
  };

  // Channel Tab State ('facebook' | 'whatsapp' | 'email' | 'website' | 'pixel')
  const [activeChannel, setActiveChannel] = useState('facebook');
  const [hoveredChannelIdx, setHoveredChannelIdx] = useState(null);
  const [channelHoverPosIdx, setChannelHoverPosIdx] = useState(0);
  const [canSlideChannelHover, setCanSlideChannelHover] = useState(false);
  const [visitedChannels, setVisitedChannels] = useState(() => ({
    facebook: true,
    whatsapp: false,
    email: false,
    website: false,
    sheets: false,
    pixel: false
  }));

  useEffect(() => {
    setVisitedChannels(prev => prev[activeChannel] ? prev : { ...prev, [activeChannel]: true });
  }, [activeChannel]);

  // Switch integration channel previews automatically during the Guided Tour
  useEffect(() => {
    if (!isTourDemo) return undefined;
    const handleTourStep = (e) => {
      const { active, stepId } = e?.detail || {};
      if (!active) return;
      if (stepId === 'admin-meta-preview') setActiveChannel('facebook');
      else if (stepId === 'admin-whatsapp-preview') setActiveChannel('whatsapp');
      else if (stepId === 'admin-email-preview') setActiveChannel('email');
    };
    window.addEventListener('crm-tour-step-change', handleTourStep);
    return () => window.removeEventListener('crm-tour-step-change', handleTourStep);
  }, [isTourDemo]);

  const [isMobileChannelOpen, setIsMobileChannelOpen] = useState(false);
  const mobileChannelRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (mobileChannelRef.current && !mobileChannelRef.current.contains(e.target)) {
        setIsMobileChannelOpen(false);
      }
    };
    if (isMobileChannelOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('touchstart', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isMobileChannelOpen]);

  // WhatsApp Cloud API States
  const [waIsConnected, setWaIsConnected] = useState(() => Boolean(demoWa?.is_connected));
  const [waAccountName, setWaAccountName] = useState(() => demoWa?.account_name || '');
  const [waDisplayNumber, setWaDisplayNumber] = useState(() => demoWa?.display_number || '');
  const [waPhoneId, setWaPhoneId] = useState(() => demoWa?.phone_id || '');
  const [waWabaId, setWaWabaId] = useState(() => demoWa?.waba_id || '');
  const [waToken, setWaToken] = useState(() => demoWa?.token || '');
  const [waTemplates, setWaTemplates] = useState(() =>
    Array.isArray(demoWa?.templates) ? demoWa.templates : []
  );
  const [previewingWaTemplate, setPreviewingWaTemplate] = useState(null);
  const [isSavingWa, setIsSavingWa] = useState(false);
  const [isTestingWa, setIsTestingWa] = useState(false);
  const [isSyncingWa, setIsSyncingWa] = useState(false);
  const [isConnectingWa, setIsConnectingWa] = useState(false);
  const [waFeedback, setWaFeedback] = useState(null);
  const [waVerifiedInfo, setWaVerifiedInfo] = useState(null);

  // WhatsApp Multi-Account Asset Selection Modal
  const [isWaAssetModalOpen, setIsWaAssetModalOpen] = useState(false);
  const [discoveredWaAccounts, setDiscoveredWaAccounts] = useState([]);
  const [selectedWaAccountKey, setSelectedWaAccountKey] = useState('');
  const [tempWaToken, setTempWaToken] = useState('');

  // WhatsApp Test Message Modal
  const [isTestModalOpen, setIsTestModalOpen] = useState(false);
  const [emailConfig, setEmailConfig] = useState(null);
  const [googleSheetConnections, setGoogleSheetConnections] = useState([]);
  const [testRecipientPhone, setTestRecipientPhone] = useState('');
  const [testLeadName, setTestLeadName] = useState(() => currentUser?.name || currentUser?.full_name || 'Admin');
  const [testTemplateName, setTestTemplateName] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testModalFeedback, setTestModalFeedback] = useState(null);

  // Meta Conversions API (CAPI) States
  const [capiEnabled, setCapiEnabled] = useState(false);
  const [datasetId, setDatasetId] = useState('');
  const [pipelineDatasets, setPipelineDatasets] = useState({});
  const [testEventCode, setTestEventCode] = useState('');
  const [availableDatasets, setAvailableDatasets] = useState([]);
  const [isLoadingDatasets, setIsLoadingDatasets] = useState(false);
  const [isSavingCapi, setIsSavingCapi] = useState(false);
  const [isTestingCapi, setIsTestingCapi] = useState(false);
  const [showCapiTestBox, setShowCapiTestBox] = useState(false);
  const [capiTestFeedback, setCapiTestFeedback] = useState(null);
  const [capiLogs, setCapiLogs] = useState([]);
  const [isLoadingCapiLogs, setIsLoadingCapiLogs] = useState(false);

  // Meta Form Date-Range Lead Importer Modal States
  const [importModalForm, setImportModalForm] = useState(null);
  const [importDatePreset, setImportDatePreset] = useState('7d');
  const [importSinceDate, setImportSinceDate] = useState('');
  const [importUntilDate, setImportUntilDate] = useState('');
  const [importDuplicateMode, setImportDuplicateMode] = useState('enrich'); // 'enrich' | 'skip' | 'import_all'
  const [isFetchingFormLeads, setIsFetchingFormLeads] = useState(false);
  const [isExecutingFormImport, setIsExecutingFormImport] = useState(false);
  const [formImportProgress, setFormImportProgress] = useState(0);
  const [formImportRawLeads, setFormImportRawLeads] = useState(null);
  const [formImportMetaInfo, setFormImportMetaInfo] = useState(null);
  const [formImportExistingLeads, setFormImportExistingLeads] = useState([]);
  const [formImportError, setFormImportError] = useState('');
  const [formImportResult, setFormImportResult] = useState(null);

  const loadCapiLogs = async () => {
    setIsLoadingCapiLogs(true);
    try {
      const logs = await fetchMetaCapiLogs(25);
      setCapiLogs(logs);
    } catch (e) {
      console.warn('Error loading CAPI logs:', e);
    } finally {
      setIsLoadingCapiLogs(false);
    }
  };

  const loadDatasets = async (actId, token, isUserAction = false) => {
    const userTok = fbUserToken || config.user_access_token || readTenantString('crm_meta_user_token', null, activeCompanyId);
    const primaryTok = userTok || token || config.whatsapp_access_token || config.access_token;
    if (!actId || !primaryTok) {
      if (isUserAction) {
        setCapiTestFeedback({ type: 'error', message: 'No Ad Account ID or Access Token configured yet.' });
      }
      return;
    }
    setIsLoadingDatasets(true);
    if (isUserAction) setCapiTestFeedback(null);
    try {
      const dsets = await fetchAdAccountDatasets(actId, primaryTok, [
        token,
        config.whatsapp_access_token,
        config.access_token
      ]);
      setAvailableDatasets(dsets);
      if (isUserAction) {
        if (dsets.length > 0) {
          setCapiTestFeedback({ type: 'success', message: `Found ${dsets.length} Dataset / Pixel in your Meta Ad Account!` });
        } else {
          setCapiTestFeedback({
            type: 'info',
            message: 'No Datasets or Pixels were returned by Graph API for this Ad Account. You can still paste your Dataset / Pixel ID directly below.'
          });
        }
      }
    } catch (e) {
      console.warn('Error loading datasets:', e);
      if (isUserAction) {
        setCapiTestFeedback({ type: 'error', message: e.message || 'Failed to query Datasets from Meta.' });
      }
    } finally {
      setIsLoadingDatasets(false);
    }
  };

  const handleSaveCapiSettings = async (overridePayload = {}, { silent = false } = {}) => {
    setIsSavingCapi(true);
    try {
      const hasPerPipe = pipelines.length > 1;
      const serializedDataset = serializeDatasetConfig({
        default: hasPerPipe ? '' : datasetId,
        byPipeline: pipelineDatasets
      });
      const payload = {
        dataset_id: serializedDataset,
        capi_enabled: capiEnabled,
        test_event_code: testEventCode.trim(),
        updated_at: new Date().toISOString(),
        ...overridePayload
      };

      if (!activeCompanyId) throw new Error('No active workspace selected.');
      if (rowId) {
        await supabase.from('meta_config').update(payload).eq('id', rowId).eq('company_id', activeCompanyId);
      } else {
        const { data: newRow } = await supabase.from('meta_config').insert([{ ...payload, company_id: activeCompanyId }]).select().single();
        if (newRow?.id) setRowId(newRow.id);
      }

      setConfig(prev => ({ ...prev, ...payload }));
      if (!silent) {
        setCapiTestFeedback({ type: 'success', message: 'Settings saved.' });
        setTimeout(() => setCapiTestFeedback(null), 2500);
      }
    } catch (err) {
      console.error('Save CAPI error:', err);
      setCapiTestFeedback({ type: 'error', message: err.message || 'Failed to save CAPI settings.' });
    } finally {
      setIsSavingCapi(false);
    }
  };

  const effectiveTestDatasetId =
    datasetId.trim() ||
    Object.values(pipelineDatasets).find((v) => String(v || '').trim()) ||
    '';

  const handleSendCapiTest = async () => {
    if (!effectiveTestDatasetId) {
      setCapiTestFeedback({ type: 'error', message: 'Please enter or select a Dataset / Pixel ID first.' });
      return;
    }
    const token = config.access_token?.trim();
    if (!token) {
      setCapiTestFeedback({ type: 'error', message: 'Meta Access Token is missing. Connect your account first.' });
      return;
    }

    setIsTestingCapi(true);
    setCapiTestFeedback(null);
    try {
      const result = await sendMetaCapiTestEvent({
        datasetId: effectiveTestDatasetId,
        accessToken: token,
        testEventCode: testEventCode.trim(),
        eventName: 'QualifiedLead'
      });

      setCapiTestFeedback({
        type: 'success',
        message: `Test event sent! Meta accepted ${result.events_received || 1} event. fbtrace_id: ${result.fbtrace_id || 'N/A'}`
      });
      loadCapiLogs();
    } catch (err) {
      console.error('CAPI Test Error:', err);
      setCapiTestFeedback({
        type: 'error',
        message: err.message || 'Meta Graph API rejected the test event. Check your Dataset ID and Token.'
      });
    } finally {
      setIsTestingCapi(false);
    }
  };

  const checkTokenHealth = async (tokenOverride, isManualTest = false) => {
    const targetToken = tokenOverride !== undefined ? tokenOverride : config.access_token;
    if (!targetToken || !targetToken.trim()) {
      setTokenHealth({
        status: 'missing',
        message: 'No access token found. Reconnect with Facebook or paste a token below.',
        code: null,
        name: ''
      });
      if (isManualTest) {
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        setTestFeedback({ type: 'error', text: 'No token found' });
        feedbackTimerRef.current = setTimeout(() => setTestFeedback(null), 4000);
      }
      return;
    }
    setTokenHealth(prev => ({ ...prev, status: 'checking' }));
    if (isManualTest) {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      setTestFeedback({ type: 'testing', text: 'Testing token...' });
    }
    const res = await validateMetaToken(targetToken.trim());
    if (res.isValid) {
      setIsHealthBannerDismissed(false);
      setTokenHealth({
        status: 'valid',
        message: `Token is active and verified for "${res.name || 'Meta Account'}".`,
        code: null,
        name: res.name || ''
      });
      if (isManualTest) {
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        setTestFeedback({ type: 'success', text: `Valid for ${res.name || 'Account'}` });
        feedbackTimerRef.current = setTimeout(() => setTestFeedback(null), 4000);
      }
    } else {
      setTokenHealth({
        status: 'expired',
        message: res.message || 'Token is expired or invalid.',
        code: res.code || 190,
        name: ''
      });
      if (isManualTest) {
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        setTestFeedback({ type: 'error', text: 'Token expired' });
        feedbackTimerRef.current = setTimeout(() => setTestFeedback(null), 4000);
      }
    }
  };

  // Resolves a human-readable WhatsApp number (e.g. "+91 98765 43210")
  // from Meta's Graph API when we only have the internal Phone Number ID.
  const resolveWaDisplayNumber = async ({ phoneId, token }) => {
    if (!phoneId || !token) return '';
    try {
      const info = await testWhatsAppCredentials({ phoneId, token });
      const number = info?.phoneNumber || '';
      return number && number !== phoneId ? number : '';
    } catch (err) {
      console.warn('Could not resolve WhatsApp display number:', err);
      return '';
    }
  };

  const persistWaDisplayNumber = async (displayNumber, targetRowId, companyId) => {
    if (!displayNumber || !targetRowId || !companyId) return;
    try {
      const { error } = await supabase
        .from('meta_config')
        .update({ whatsapp_display_phone_number: displayNumber })
        .eq('id', targetRowId)
        .eq('company_id', companyId);
      if (error) console.warn('Could not persist WhatsApp display number:', error.message);
    } catch (err) {
      console.warn('Could not persist WhatsApp display number:', err);
    }
  };

  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) {
      setIsLoading(false);
      return;
    }

    const fetchConfig = async () => {
      const loadStartedAt = Date.now();
      try {
        const { data, error } = await supabase
          .from('meta_config')
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();

        if (!error && data && isMounted) {
          setRowId(data.id);
          const newConf = {
            app_id: data.app_id || import.meta.env.VITE_META_APP_ID || '',
            app_secret: data.app_secret || '',
            access_token: data.access_token || '',
            verify_token: data.verify_token || '',
            ad_account_id: data.ad_account_id || '',
            lead_form_ids: (data.lead_form_ids || []).join(', '),
            page_id: data.page_id || '',
            is_connected: data.is_connected || false,
            connected_page_name: data.connected_page_name || '',
            connected_account_name: data.connected_account_name || '',
            whatsapp_access_token: data.whatsapp_access_token || '',
            user_access_token: data.user_access_token || '',
            dataset_id: data.dataset_id || '',
            capi_enabled: Boolean(data.capi_enabled),
            test_event_code: data.test_event_code || ''
          };

          const localUserTok = readTenantString('crm_meta_user_token', null, companyId);
          if (data.user_access_token) {
            setFbUserToken(data.user_access_token);
            writeTenantString('crm_meta_user_token', data.user_access_token, companyId);
          } else if (localUserTok && data.id) {
            // Backfill existing localStorage user token into Supabase so all users/origins sync
            newConf.user_access_token = localUserTok;
            supabase
              .from('meta_config')
              .update({ user_access_token: localUserTok, updated_at: new Date().toISOString() })
              .eq('id', data.id)
              .eq('company_id', companyId)
              .then(() => {})
              .catch(() => {});
          }

          setConfig(newConf);
          writeTenantCache('crm_cached_meta_config', newConf, companyId);

          // Populate CAPI State
          const parsedDs = parseDatasetConfig(data.dataset_id || '');
          setDatasetId(parsedDs.default);
          setPipelineDatasets(parsedDs.byPipeline);
          setCapiEnabled(Boolean(data.capi_enabled));
          setTestEventCode(data.test_event_code || '');

          if (data.ad_account_id && (newConf.user_access_token || data.access_token)) {
            loadDatasets(data.ad_account_id, newConf.user_access_token || data.access_token);
          }
          loadCapiLogs();

          // Populate WhatsApp Cloud API state
          setWaIsConnected(Boolean(data.whatsapp_is_connected || (data.whatsapp_phone_number_id && data.whatsapp_access_token)));
          setWaAccountName(data.whatsapp_account_name || '');
          setWaDisplayNumber(data.whatsapp_display_phone_number || '');
          setWaPhoneId(data.whatsapp_phone_number_id || '');
          setWaWabaId(data.whatsapp_business_account_id || '');
          setWaToken(data.whatsapp_access_token || '');
          if (Array.isArray(data.whatsapp_templates)) {
            setWaTemplates(data.whatsapp_templates);
          }

          // Backfill the readable phone number for connections saved before we
          // started storing it, so we never have to surface the raw Phone ID.
          if (!data.whatsapp_display_phone_number && data.whatsapp_phone_number_id && data.whatsapp_access_token) {
            resolveWaDisplayNumber({
              phoneId: data.whatsapp_phone_number_id,
              token: data.whatsapp_access_token
            }).then((displayNumber) => {
              if (!isMounted || !displayNumber) return;
              setWaDisplayNumber(displayNumber);
              persistWaDisplayNumber(displayNumber, data.id, companyId);
            });
          }

          if (newConf.access_token) {
            checkTokenHealth(newConf.access_token);
          } else {
            setTokenHealth({ status: 'missing', message: 'No access token configured.', code: null, name: '' });
          }
        }
      } catch (err) {
        console.warn('Error fetching meta_config:', err);
      } finally {
        const elapsed = Date.now() - loadStartedAt;
        const remaining = Math.max(0, 350 - elapsed);
        setTimeout(() => {
          requestAnimationFrame(() => {
            if (isMounted) setIsLoading(false);
          });
        }, remaining);
      }
    };

    const fetchConnectedForms = async () => {
      try {
        const { data, error } = await supabase
          .from('connected_forms')
          .select('*')
          .eq('company_id', companyId)
          .neq('source', 'website')
          .order('created_at', { ascending: false });
        if (!error && data && isMounted) {
          setForms(data);
          writeTenantCache('crm_cached_connected_forms', data, companyId);
        }
      } catch (err) {
        console.warn('Error fetching connected_forms:', err);
      }
    };

    const fetchPipelines = async () => {
      try {
        const { data, error } = await supabase
          .from('pipelines')
          .select('*')
          .eq('company_id', companyId)
          .order('is_default', { ascending: false });
        if (!error && data && isMounted) {
          const salesPipelines = data.filter((p) => p.pipeline_type !== 'cold');
          const usable = salesPipelines.length > 0 ? salesPipelines : data;
          setPipelines(usable);
          writeTenantCache('crm_cached_pipelines', data, companyId);
        }
      } catch (err) {
        console.warn('Error fetching pipelines:', err);
      }
    };

    const fetchUsers = async () => {
      try {
        const { data, error } = await supabase
          .from('crm_users')
          .select('id, name, email, role')
          .eq('company_id', companyId)
          .order('name', { ascending: true });
        if (!error && data && isMounted) {
          setCrmUsers(data);
        }
      } catch (err) {
        console.warn('Error fetching users:', err);
      }
    };

    const fetchGoogleSheets = async () => {
      if (!companyId) return;
      try {
        const { data, error } = await supabase
          .from('google_sheet_connections')
          .select('id, name, is_active')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false });
        if (!error && Array.isArray(data) && isMounted) {
          setGoogleSheetConnections(data);
        }
      } catch {
        // ignore if table not deployed
      }
    };

    fetchConfig();
    fetchConnectedForms();
    fetchPipelines();
    fetchUsers();
    fetchGoogleSheets();
    fetchEmailConfig().then(cfg => {
      if (cfg && isMounted) setEmailConfig(cfg);
    }).catch(() => {});

    // Subscribe to realtime updates for connected_forms and google_sheet_connections
    const formsChannel = supabase
      .channel('connected-forms-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'connected_forms', filter: `company_id=eq.${companyId}` },
        () => {
          fetchConnectedForms();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'google_sheet_connections', filter: `company_id=eq.${companyId}` },
        () => {
          fetchGoogleSheets();
        }
      )
      .subscribe();

    // Subscribe to realtime updates for meta_capi_logs
    const capiChannel = supabase
      .channel('meta-capi-logs-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meta_capi_logs', filter: `company_id=eq.${companyId}` },
        () => {
          loadCapiLogs();
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(formsChannel);
      supabase.removeChannel(capiChannel);
    };
  }, []);

  const handleSaveRouting = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setIsSaving(true);
    setSaveStatus(null);
    setSaveError('');

    const validForms = forms.filter(f => f.form_id && f.form_id.trim() !== '');
    const formIdsList = validForms.map(f => f.form_id.trim());

    try {
      const companyId = activeCompanyId;
      if (!companyId) throw new Error('No active workspace selected.');
      if (rowId) {
        await supabase
          .from('meta_config')
          .update({
            lead_form_ids: formIdsList,
            updated_at: new Date().toISOString()
          })
          .eq('id', rowId)
          .eq('company_id', companyId);
      }

      // Persist connected_forms
      for (const form of validForms) {
        const defaultPipe = pipelines.find(p => p.is_default) || pipelines[0];
        const formPayload = {
          company_id: companyId,
          source: 'meta',
          form_id: form.form_id.trim(),
          form_name: (form.form_name || '').trim() || `Form ${form.form_id.trim()}`,
          pipeline_id: form.pipeline_id || defaultPipe?.id || null,
          entry_stage_id: 'new',
          allocation_mode: form.allocation_mode || 'round_robin',
          assigned_to: form.allocation_mode === 'specific_user' ? form.assigned_to : null,
          updated_at: new Date().toISOString()
        };

        if (form.id) {
          await supabase.from('connected_forms').update(formPayload).eq('id', form.id).eq('company_id', companyId);
        } else {
          const { data: newRow } = await supabase.from('connected_forms').insert([formPayload]).select().single();
          if (newRow) form.id = newRow.id;
        }
      }

      setSaveStatus('success');
    } catch (err) {
      console.error('Error saving form routing:', err);
      setSaveStatus('error');
      setSaveError(err.message || 'Failed to save routing. Please try again.');
    } finally {
      setIsSaving(false);
      setTimeout(() => setSaveStatus(null), 4000);
    }
  };

  const handleDisconnect = async () => {
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    if (!rowId) return;
    setIsSaving(true);
    try {
      await supabase
        .from('meta_config')
        .update({
          is_connected: false,
          page_id: null,
          connected_page_name: null,
          connected_account_name: null,
          access_token: '',
          user_access_token: '',
          ad_account_id: '',
          lead_form_ids: []
        })
        .eq('id', rowId)
        .eq('company_id', companyId);

      await supabase.from('connected_forms').delete().eq('company_id', companyId).eq('source', 'meta');

      setConfig(prev => ({
        ...prev,
        is_connected: false,
        page_id: '',
        connected_page_name: '',
        connected_account_name: '',
        access_token: '',
        user_access_token: '',
        ad_account_id: '',
        lead_form_ids: ''
      }));
      setFbUserToken('');
      writeTenantString('crm_meta_user_token', '', companyId);
      setForms([]);
      setTokenHealth({ status: 'missing', message: 'No access token configured.', code: null, name: '' });
      setIsHealthBannerDismissed(false);
      setFbConnectError('');
      removeTenantCache('crm_cached_connected_forms', companyId);
      removeTenantCache('crm_cached_meta_config', companyId);
    } catch (err) {
      console.warn('Error disconnecting:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveManualCredentials = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setIsSavingManual(true);
    setManualFeedback(null);

    const token = config.access_token?.trim() || '';
    const verifyToken = config.verify_token?.trim() || '';
    const appId = config.app_id?.trim() || '';
    const appSecret = config.app_secret?.trim() || '';
    const adAccountId = config.ad_account_id?.trim() || '';

    try {
      const companyId = activeCompanyId;
      if (!companyId) throw new Error('No active workspace selected.');
      const dbPayload = {
        company_id: companyId,
        app_id: appId,
        app_secret: appSecret,
        access_token: token,
        verify_token: verifyToken,
        ad_account_id: adAccountId,
        is_connected: Boolean(token),
        updated_at: new Date().toISOString()
      };

      if (rowId) {
        await supabase.from('meta_config').update(dbPayload).eq('id', rowId).eq('company_id', companyId);
      } else {
        const { data: newRow } = await supabase.from('meta_config').insert([dbPayload]).select().single();
        if (newRow) setRowId(newRow.id);
      }

      setManualFeedback({ type: 'success', message: 'API credentials saved successfully!' });
      await checkTokenHealth(token);
      setTimeout(() => setManualFeedback(null), 4000);
    } catch (err) {
      setManualFeedback({ type: 'error', message: err.message || 'Failed to save credentials.' });
    } finally {
      setIsSavingManual(false);
    }
  };

  const completeMetaConnectionWithToken = async (rawToken, { skipLongLivedExchange = false } = {}) => {
    setIsConnectingFb(true);
    setFbConnectError('');
    setFbSuccessBanner('');

    try {
      const targetAppId = config.app_id?.trim() || import.meta.env.VITE_META_APP_ID || '977193864751819';
      const effectiveUserToken = skipLongLivedExchange
        ? rawToken
        : await exchangeForLongLivedUserToken(rawToken, targetAppId, config.app_secret);

      setFbUserToken(effectiveUserToken);
      writeTenantString('crm_meta_user_token', effectiveUserToken, activeCompanyId);
      if (rowId && activeCompanyId && effectiveUserToken) {
        supabase
          .from('meta_config')
          .update({ user_access_token: effectiveUserToken, updated_at: new Date().toISOString() })
          .eq('id', rowId)
          .eq('company_id', activeCompanyId)
          .then(() => {})
          .catch(() => {});
      }

      // Fetch Ad Accounts first, then promoted Pages + all Facebook Page discovery sources
      const adAccounts = await fetchUserAdAccounts(effectiveUserToken);
      const promotedRes = await fetchAdAccountPromotedPages(adAccounts, effectiveUserToken);
      setAdAccountPageIdsMap(promotedRes.adAccountPageIds || {});

      const pages = await fetchUserPages(effectiveUserToken, {
        appId: targetAppId,
        adAccounts,
        extraPages: promotedRes.pages
      });

      if (!pages || pages.length === 0) {
        const diag = await diagnoseEmptyMetaPages(effectiveUserToken);
        console.warn('Meta Empty Pages Diagnostics:', diag);

        const who = diag.user?.name ? ` as ${diag.user.name}` : '';
        const hasShowList = diag.grantedPermissions.includes('pages_show_list');
        const grantedText = diag.grantedPermissions.length > 0 ? diag.grantedPermissions.join(', ') : 'none';

        if (!hasShowList) {
          const declinedText = diag.declinedPermissions.length > 0
            ? ` Declined: ${diag.declinedPermissions.join(', ')}.`
            : '';
          throw new Error(
            `Connected${who}, but Meta withheld "pages_show_list" permission (Granted: ${grantedText}).${declinedText} Remove SimpleCRM in facebook.com/settings?tab=business_tools and reconnect.`
          );
        }

        if (diag.pagesWithoutToken.length > 0) {
          const pageNames = diag.pagesWithoutToken.map((p) => p.name || p.id).join(', ');
          throw new Error(
            `Meta sees Page(s) (${pageNames}) for${who || ' this account'}, but did not issue a Page access token. Grant Full Control (Manage) access on the Page in Meta Business Settings.`
          );
        }

        throw new Error(
          `Connected${who} with pages_show_list granted (Granted: ${grantedText}), but Meta returned 0 Pages (Ad Accounts found: ${adAccounts?.length || 0}).`
        );
      }

      setIsScanningPages(true);
      const formsMap = {};
      const formsErrorMap = {};
      const scanResults = await Promise.allSettled(
        pages.map(async (page) => {
          const pageToken = page.access_token || effectiveUserToken;
          try {
            const pForms = await fetchPageLeadForms(page.id, pageToken);
            return { pageId: page.id, forms: pForms, error: '' };
          } catch (err) {
            return {
              pageId: page.id,
              forms: [],
              error: err?.message || 'Unable to read lead forms for this Page.'
            };
          }
        })
      );

      scanResults.forEach((res) => {
        if (res.status === 'fulfilled') {
          formsMap[res.value.pageId] = res.value.forms;
          if (res.value.error) {
            formsErrorMap[res.value.pageId] = res.value.error;
          }
        }
      });
      setPageFormsCache(formsMap);
      setPageFormsErrorCache(formsErrorMap);

      // Enhance pages with form count and sort pages with active forms to the very top!
      const enhancedPages = pages.map((page) => ({
        ...page,
        formCount: (formsMap[page.id] || []).length,
        formError: formsErrorMap[page.id] || ''
      })).sort((a, b) => b.formCount - a.formCount);

      setDiscoveredPages(enhancedPages);
      setDiscoveredAdAccounts(adAccounts);

      // Default selection to page with the most forms (or first page)
      const defaultPage = enhancedPages[0] || pages[0];
      setSelectedPageId(defaultPage.id);

      // Default ad account if available
      const defaultAdAccount = adAccounts.length > 0 ? (adAccounts[0].account_id || adAccounts[0].id) : '';
      setSelectedAdAccountId(defaultAdAccount);

      // Load forms for default page from cache (start unselected by default)
      const initialForms = formsMap[defaultPage.id] || [];
      setDiscoveredForms(initialForms);
      setSelectedFormIds([]);

      setShowSystemTokenBox(false);
      setSystemTokenInput('');
      setIsModalOpen(true);
    } catch (err) {
      console.error('Facebook connect error:', err);
      setFbConnectError(err.message || 'Failed to connect with Facebook.');
    } finally {
      setIsConnectingFb(false);
      setIsScanningPages(false);
      setIsLoadingForms(false);
    }
  };

  const syncFreshPageTokenToDb = async (freshPageToken, pageIdOverride = config.page_id, pageNameOverride = config.connected_page_name) => {
    const companyId = activeCompanyId;
    if (!companyId || !freshPageToken) return;
    const nowIso = new Date().toISOString();
    try {
      if (rowId) {
        await supabase
          .from('meta_config')
          .update({
            access_token: freshPageToken,
            is_connected: true,
            updated_at: nowIso
          })
          .eq('id', rowId)
          .eq('company_id', companyId);
      }
      await supabase
        .from('connected_forms')
        .update({
          access_token: freshPageToken,
          ...(pageIdOverride ? { page_id: String(pageIdOverride) } : {}),
          ...(pageNameOverride ? { page_name: pageNameOverride } : {}),
          is_active: true,
          updated_at: nowIso
        })
        .eq('company_id', companyId)
        .eq('source', 'meta');

      setConfig((prev) => {
        const next = { ...prev, access_token: freshPageToken, is_connected: true };
        writeTenantCache('crm_cached_meta_config', next, companyId);
        return next;
      });
      setForms((prev) => {
        const next = prev.map((f) =>
          f.source === 'meta' || !f.source
            ? { ...f, access_token: freshPageToken, is_active: true }
            : f
        );
        writeTenantCache('crm_cached_connected_forms', next, companyId);
        return next;
      });
    } catch (err) {
      console.warn('Could not sync refreshed Page token:', err);
    }
  };

  const verifyPageWebhookStatus = async (pageIdArg, pageTokenArg, userTokenArg) => {
    const targetPageId = pageIdArg || config.page_id;
    const targetPageToken = pageTokenArg !== undefined ? pageTokenArg : config.access_token;
    const targetUserToken =
      userTokenArg ||
      fbUserToken ||
      config.user_access_token ||
      readTenantString('crm_meta_user_token', null, activeCompanyId) ||
      '';

    if (!targetPageId || (!targetPageToken && !targetUserToken)) {
      setWebhookStatus({
        status: 'error',
        message: 'Connect a Facebook Page to verify live leadgen webhook delivery.',
        isResubscribing: false
      });
      return;
    }

    setWebhookStatus((prev) => ({ ...prev, status: 'checking', message: '' }));
    const res = await checkPageWebhookSubscription(
      targetPageId,
      targetPageToken,
      targetUserToken,
      config.app_id?.trim() || import.meta.env.VITE_META_APP_ID || '977193864751819'
    );

    if (res.resolvedPageToken && res.resolvedPageToken !== config.access_token) {
      await syncFreshPageTokenToDb(res.resolvedPageToken, targetPageId, config.connected_page_name);
    }

    if (res.leadgenEnabled) {
      setWebhookStatus({
        status: 'subscribed',
        message: 'Live leadgen webhook is subscribed for this Page.',
        isResubscribing: false
      });
    } else {
      setWebhookStatus({
        status: res.error && !res.apps?.length ? 'not_subscribed' : 'error',
        message: res.error || 'Page webhook subscription is not active for leadgen.',
        isResubscribing: false
      });
    }
  };

  const handleResubscribeWebhook = async () => {
    if (!config.page_id) return;
    const effectiveUserToken =
      fbUserToken ||
      config.user_access_token ||
      readTenantString('crm_meta_user_token', null, activeCompanyId) ||
      '';

    setWebhookStatus((prev) => ({ ...prev, isResubscribing: true }));
    const res = await subscribePageWebhook(
      config.page_id,
      config.access_token,
      effectiveUserToken
    );

    if (res.ok) {
      const tokenToSync = res.resolvedPageToken || config.access_token;
      if (tokenToSync) {
        await syncFreshPageTokenToDb(tokenToSync, config.page_id, config.connected_page_name);
      }
      setWebhookStatus({
        status: 'subscribed',
        message: 'Live leadgen webhook re-subscribed for this Page.',
        isResubscribing: false
      });
      setFbSuccessBanner(`Webhook re-subscribed for "${config.connected_page_name || 'your Page'}"!`);
      setTimeout(() => setFbSuccessBanner(''), 5000);
    } else {
      setWebhookStatus({
        status: res.error && !res.apps?.length ? 'not_subscribed' : 'error',
        message: res.error || 'Could not subscribe webhook. Ensure pages_manage_metadata permission is granted.',
        isResubscribing: false
      });
    }
  };

  const handleSyncAllFormsNow = async () => {
    if (isSyncingLeads) return;
    setIsSyncingLeads(true);
    setFbConnectError('');
    try {
      const { data, error } = await supabase.functions.invoke('meta-webhook', {
        body: { action: 'sync_recent_leads', lookback_hours: 72 }
      });
      if (error || !data?.ok) {
        throw new Error(error?.message || data?.error || 'Could not sync Meta leads.');
      }
      const synced = Number(data.synced || 0);
      setFbSuccessBanner(
        synced > 0
          ? `Synced ${synced} new lead${synced === 1 ? '' : 's'} into your pipelines!`
          : 'All Meta forms are up to date — no new leads found.'
      );
      setTimeout(() => setFbSuccessBanner(''), 5000);
    } catch (err) {
      setFbConnectError(err?.message || 'Failed to sync Meta leads.');
    } finally {
      setIsSyncingLeads(false);
    }
  };

  useEffect(() => {
    if (!config.is_connected || !config.page_id) {
      setWebhookStatus({ status: 'idle', message: '', isResubscribing: false });
      return;
    }
    const userTok =
      fbUserToken ||
      config.user_access_token ||
      readTenantString('crm_meta_user_token', null, activeCompanyId) ||
      '';
    if (!config.access_token && !userTok) return;
    verifyPageWebhookStatus(config.page_id, config.access_token, userTok);
  }, [config.is_connected, config.page_id, config.access_token, config.user_access_token, fbUserToken, activeCompanyId]);

  const handleConnectWithFacebook = async (options) => {
    const rerequest = Boolean(options && options.rerequest === true);
    setIsConnectingFb(true);
    setFbConnectError('');
    setFbSuccessBanner('');

    try {
      const targetAppId = config.app_id?.trim() || import.meta.env.VITE_META_APP_ID || '977193864751819';
      const auth = await loginWithMeta(targetAppId, { rerequest });
      await completeMetaConnectionWithToken(auth.accessToken);
    } catch (err) {
      console.error('Facebook connect error:', err);
      setFbConnectError(err.message || 'Failed to connect with Facebook.');
      setIsConnectingFb(false);
    }
  };

  const handleConnectWithSystemToken = async (e) => {
    e?.preventDefault();
    const cleaned = systemTokenInput.trim();
    if (!cleaned) {
      setFbConnectError('Please paste a Meta System User Token.');
      return;
    }
    await completeMetaConnectionWithToken(cleaned, { skipLongLivedExchange: true });
  };

  const handleSelectPageChange = (newPageId) => {
    setSelectedPageId(newPageId);
    const cachedForms = pageFormsCache[newPageId] || [];
    setDiscoveredForms(cachedForms);
    setSelectedFormIds([]);
  };

  const handleSelectAdAccountChange = (nextAdAccountId) => {
    setSelectedAdAccountId(nextAdAccountId);
    const cleanId = String(nextAdAccountId || '').replace(/^act_/, '').trim();
    if (!cleanId) return;
    const promotedIds = adAccountPageIdsMap[cleanId] || [];
    if (promotedIds.length === 0 || promotedIds.includes(String(selectedPageId))) return;
    const matchingPages = discoveredPages
      .filter((p) => promotedIds.includes(String(p.id)))
      .sort((a, b) => (b.formCount || 0) - (a.formCount || 0));
    if (matchingPages.length > 0) {
      handleSelectPageChange(matchingPages[0].id);
    }
  };

  const handleToggleFormCheck = (formId) => {
    setSelectedFormIds(prev =>
      prev.includes(formId) ? prev.filter(id => id !== formId) : [...prev, formId]
    );
  };

  const handleSelectAllForms = (e) => {
    if (e.target.checked) {
      setSelectedFormIds(discoveredForms.map(f => f.id));
    } else {
      setSelectedFormIds([]);
    }
  };

  const handleConfirmAssetSelection = async () => {
    const selectedPage = discoveredPages.find(p => String(p.id) === String(selectedPageId));
    if (!selectedPage) return;

    setIsSubmittingSelection(true);
    try {
      const targetAppId = config.app_id?.trim() || import.meta.env.VITE_META_APP_ID || '977193864751819';
      const resolvedUserToken = fbUserToken || readTenantString('crm_meta_user_token', null, activeCompanyId) || config.user_access_token || '';
      const rawPageToken = selectedPage.access_token || fbUserToken;

      // 1. Subscribe selected page to Leadgen Webhook
      const subResult = await subscribePageWebhook(selectedPage.id, rawPageToken, resolvedUserToken);
      const pageToken = subResult.resolvedPageToken || rawPageToken;

      // 2. Filter chosen forms
      const chosenForms = discoveredForms.filter(f => selectedFormIds.includes(f.id));

      const companyId = activeCompanyId;
      if (!companyId) throw new Error('No active workspace selected.');

      // 3. Smart Merge forms: preserve existing routing for already configured forms
      const defaultPipe = pipelines.find(p => p.is_default) || pipelines[0];
      const newConnectedForms = [];

      // Delete forms that were unchecked (only Meta forms for this company, never website forms)
      const existingInDb = await supabase
        .from('connected_forms')
        .select('*')
        .eq('company_id', companyId)
        .eq('source', 'meta');
      if (existingInDb.data) {
        for (const ef of existingInDb.data) {
          if (!selectedFormIds.includes(String(ef.form_id))) {
            await supabase
              .from('connected_forms')
              .delete()
              .eq('id', ef.id)
              .eq('company_id', companyId)
              .eq('source', 'meta');
          }
        }
      }

      for (const rf of chosenForms) {
        const existing = forms.find(f => String(f.form_id) === String(rf.id));
        const payload = {
          company_id: companyId,
          source: 'meta',
          form_id: rf.id,
          form_name: rf.name || existing?.form_name || `Form ${rf.id}`,
          page_id: String(selectedPage.id),
          page_name: selectedPage.name || null,
          access_token: pageToken || null,
          is_active: true,
          pipeline_id: existing?.pipeline_id || defaultPipe?.id || null,
          entry_stage_id: 'new',
          allocation_mode: existing?.allocation_mode || 'round_robin',
          assigned_to: existing?.assigned_to || null,
          updated_at: new Date().toISOString()
        };
        if (existing?.id) {
          await supabase.from('connected_forms').update(payload).eq('id', existing.id).eq('company_id', companyId);
          newConnectedForms.push({ ...existing, ...payload });
        } else {
          const { data: ins } = await supabase.from('connected_forms').insert([payload]).select().single();
          if (ins) newConnectedForms.push(ins);
        }
      }

      setForms(newConnectedForms);
      writeTenantCache('crm_cached_connected_forms', newConnectedForms, companyId);

      // 4. Update meta_config with selected Page & Ad Account
      const chosenAdAccount = discoveredAdAccounts.find(
        a => String(a.account_id || a.id) === String(selectedAdAccountId)
      );

      const formIds = chosenForms.map(f => f.id);
      const updatedConfig = {
        ...config,
        app_id: targetAppId,
        access_token: pageToken,
        user_access_token: resolvedUserToken,
        is_connected: true,
        page_id: String(selectedPage.id),
        connected_page_name: selectedPage.name,
        connected_account_name: chosenAdAccount?.name || 'Meta Ads',
        ad_account_id: selectedAdAccountId ? `act_${selectedAdAccountId.replace(/^act_/, '')}` : '',
        lead_form_ids: formIds.join(', ')
      };
      setConfig(updatedConfig);

      const dbConfigPayload = {
        company_id: companyId,
        app_id: targetAppId,
        access_token: pageToken,
        user_access_token: resolvedUserToken,
        is_connected: true,
        page_id: String(selectedPage.id),
        connected_page_name: selectedPage.name,
        connected_account_name: chosenAdAccount?.name || 'Meta Ads',
        ad_account_id: selectedAdAccountId ? `act_${selectedAdAccountId.replace(/^act_/, '')}` : '',
        lead_form_ids: formIds,
        updated_at: new Date().toISOString()
      };

      if (rowId) {
        await supabase.from('meta_config').update(dbConfigPayload).eq('id', rowId).eq('company_id', companyId);
      } else {
        const { data: newRow } = await supabase.from('meta_config').insert(dbConfigPayload).select().single();
        if (newRow) setRowId(newRow.id);
      }

      writeTenantCache('crm_cached_meta_config', updatedConfig, companyId);

      setIsModalOpen(false);
      setFbConnectError('');
      setIsHealthBannerDismissed(false);
      setTokenHealth({
        status: 'valid',
        message: `Token is active and verified for "${selectedPage.name}".`,
        name: selectedPage.name,
        code: null
      });
      setWebhookStatus(
        subResult.ok
          ? {
              status: 'subscribed',
              message: 'Live leadgen webhook is subscribed for this Page.',
              isResubscribing: false
            }
          : {
              status: 'not_subscribed',
              message: subResult.error || 'Page webhook subscription could not be verified.',
              isResubscribing: false
            }
      );
      setFbSuccessBanner(
        subResult.ok
          ? `Connected successfully to "${selectedPage.name}" with ${chosenForms.length} form(s)!`
          : `Connected to "${selectedPage.name}" (${chosenForms.length} form(s)), but webhook auto-subscribe failed — click Re-subscribe below.`
      );
      setTimeout(() => setFbSuccessBanner(''), 6000);

      // Re-verify in background to confirm live token health & discover datasets
      checkTokenHealth(pageToken);
      verifyPageWebhookStatus(String(selectedPage.id), pageToken, resolvedUserToken);
      if (updatedConfig.ad_account_id) {
        loadDatasets(updatedConfig.ad_account_id, fbUserToken || pageToken);
      }
    } catch (err) {
      console.error('Error confirming asset selection:', err);
      setFbConnectError(err.message || 'Failed to complete connection.');
    } finally {
      setIsSubmittingSelection(false);
    }
  };


  const handleOpenAssetModal = () => {
    const currentFormIds = forms.map(f => String(f.form_id)).filter(Boolean);
    setSelectedFormIds(currentFormIds);

    if (discoveredPages.length > 0 && fbUserToken) {
      const matchingPage = discoveredPages.find(p => p.name === config.connected_page_name);
      if (matchingPage) {
        setSelectedPageId(matchingPage.id);
        const pForms = pageFormsCache[matchingPage.id] || [];
        setDiscoveredForms(pForms);
      }
      setIsModalOpen(true);
    } else {
      handleConnectWithFacebook();
    }
  };

  const handleFormRowChange = (index, field, value) => {
    setForms(prev => {
      const updated = [...prev];
      const item = { ...updated[index] };
      if (field === 'assigned_to_select') {
        if (value === 'round_robin') {
          item.allocation_mode = 'round_robin';
          item.assigned_to = null;
        } else if (value === 'unassigned') {
          item.allocation_mode = 'unassigned';
          item.assigned_to = null;
        } else {
          item.allocation_mode = 'specific_user';
          item.assigned_to = value;
        }
      } else {
        item[field] = value;
      }
      updated[index] = item;
      return updated;
    });
  };

  const persistFormCampaignRules = async (formIndex, nextRules) => {
    const targetForm = forms[formIndex];
    if (!targetForm) return;
    const updatedForms = forms.map((f, idx) =>
      idx === formIndex ? { ...f, campaign_rules: nextRules } : f
    );
    setForms(updatedForms);

    if (!targetForm.id || !activeCompanyId) return;
    setSavingFormRuleId(targetForm.id);
    try {
      await supabase
        .from('connected_forms')
        .update({ campaign_rules: nextRules, updated_at: new Date().toISOString() })
        .eq('id', targetForm.id)
        .eq('company_id', activeCompanyId);
      writeTenantCache('crm_cached_connected_forms', updatedForms, activeCompanyId);
    } catch (err) {
      console.warn('Failed to save campaign rules:', err);
    } finally {
      setSavingFormRuleId(null);
    }
  };

  const handleAddCampaignRule = (formIndex) => {
    const targetForm = forms[formIndex];
    const currentRules = Array.isArray(targetForm?.campaign_rules) ? targetForm.campaign_rules : [];
    const defaultPipe = pipelines.find((p) => p.is_default) || pipelines[0];
    const nextRules = [
      ...currentRules,
      {
        id: `rule-${Date.now()}`,
        match_type: 'contains',
        pattern: '',
        pipeline_id: defaultPipe?.id || targetForm?.pipeline_id || ''
      }
    ];
    persistFormCampaignRules(formIndex, nextRules);
  };

  const handleUpdateCampaignRule = (formIndex, ruleIdx, patch) => {
    const targetForm = forms[formIndex];
    const currentRules = Array.isArray(targetForm?.campaign_rules) ? targetForm.campaign_rules : [];
    const nextRules = currentRules.map((r, idx) => (idx === ruleIdx ? { ...r, ...patch } : r));
    persistFormCampaignRules(formIndex, nextRules);
  };

  const handleDeleteCampaignRule = (formIndex, ruleIdx) => {
    const targetForm = forms[formIndex];
    const currentRules = Array.isArray(targetForm?.campaign_rules) ? targetForm.campaign_rules : [];
    const nextRules = currentRules.filter((_, idx) => idx !== ruleIdx);
    persistFormCampaignRules(formIndex, nextRules);
  };

  const handleRemoveFormRow = async (index) => {
    const target = forms[index];
    const updated = forms.filter((_, i) => i !== index);
    setForms(updated);

    writeTenantCache('crm_cached_connected_forms', updated, activeCompanyId);

    if (target?.id && activeCompanyId) {
      try {
        await supabase.from('connected_forms').delete().eq('id', target.id).eq('company_id', activeCompanyId);
      } catch (err) {
        console.error('Error deleting form:', err);
      }
    }

    if (rowId && activeCompanyId) {
      const remainingIds = updated.map(f => f.form_id).filter(Boolean);
      try {
        await supabase.from('meta_config').update({
          lead_form_ids: remainingIds,
          updated_at: new Date().toISOString()
        }).eq('id', rowId).eq('company_id', activeCompanyId);
      } catch (err) {
        console.error('Error updating meta_config:', err);
      }
    }
  };

  // =========================================================================
  // Meta Lead Form Date-Range Backfill Handlers
  // =========================================================================

  const formatIsoYmd = (dateObj) => {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const computePresetDateRange = (presetKey) => {
    const end = new Date();
    const start = new Date();
    if (presetKey === 'today') {
      // same day
    } else if (presetKey === '7d') {
      start.setDate(end.getDate() - 6);
    } else if (presetKey === '30d') {
      start.setDate(end.getDate() - 29);
    } else if (presetKey === 'month') {
      start.setDate(1);
    }
    return { since: formatIsoYmd(start), until: formatIsoYmd(end) };
  };

  const handleOpenFormImportModal = (form) => {
    const range = computePresetDateRange('7d');

    setImportModalForm(form);
    setImportDatePreset('7d');
    setImportSinceDate(range.since);
    setImportUntilDate(range.until);
    setImportDuplicateMode('enrich');
    setIsFetchingFormLeads(false);
    setIsExecutingFormImport(false);
    setFormImportProgress(0);
    setFormImportRawLeads(null);
    setFormImportMetaInfo(null);
    setFormImportExistingLeads([]);
    setFormImportError('');
    setFormImportResult(null);
  };

  const handleCloseFormImportModal = () => {
    if (isFetchingFormLeads || isExecutingFormImport) return;
    setImportModalForm(null);
  };

  const handleSelectImportPreset = (presetKey) => {
    const range = computePresetDateRange(presetKey);
    setImportDatePreset(presetKey);
    setImportSinceDate(range.since);
    setImportUntilDate(range.until);
    setFormImportRawLeads(null);
    setFormImportMetaInfo(null);
    setFormImportResult(null);
    setFormImportError('');
  };

  const handleCustomImportDateChange = (field, value) => {
    setImportDatePreset('custom');
    if (field === 'since') setImportSinceDate(value);
    else setImportUntilDate(value);
    setFormImportRawLeads(null);
    setFormImportMetaInfo(null);
    setFormImportResult(null);
    setFormImportError('');
  };

  const handleFetchFormLeadsForRange = async () => {
    if (!importModalForm?.form_id) return;
    if (!importSinceDate || !importUntilDate) {
      setFormImportError('Please select both From and To dates.');
      return;
    }

    setIsFetchingFormLeads(true);
    setFormImportError('');
    setFormImportResult(null);
    setFormImportMetaInfo(null);

    try {
      const companyId = activeCompanyId;
      if (!companyId) throw new Error('No active workspace selected.');

      const userTok = fbUserToken || readTenantString('crm_meta_user_token', null, companyId) || '';
      const result = await fetchFormLeadsByDateRange({
        formId: importModalForm.form_id,
        accessToken: config.access_token || userTok,
        userToken: userTok,
        pageId: config.page_id,
        sinceDate: importSinceDate,
        untilDate: importUntilDate
      });

      const rawLeads = Array.isArray(result) ? result : (result?.leads || []);
      const metaInfo = Array.isArray(result) ? null : {
        totalSeen: result?.totalSeen ?? rawLeads.length,
        latestCreatedTime: result?.latestCreatedTime || null,
        leadsCount: result?.leadsCount ?? null
      };

      if (metaInfo?.totalSeen === 0 && Number(metaInfo?.leadsCount) > 0) {
        setFormImportMetaInfo(metaInfo);
        setFormImportRawLeads(null);
        setFormImportError(
          `Meta reports ${metaInfo.leadsCount} lead(s) on this form, but Graph API returned 0. Open Meta Business Settings → Integrations → Leads Access for this Page and ensure SimpleCRM & your account have CRM access.`
        );
        return;
      }

      const { data: existingLeads, error: leadsErr } = await supabase
        .from('leads')
        .select('id, leadgen_id, name, phone, email, city, notes, custom_fields')
        .eq('company_id', companyId);
      if (leadsErr) throw leadsErr;

      setFormImportMetaInfo(metaInfo);
      setFormImportExistingLeads(existingLeads || []);
      setFormImportRawLeads(rawLeads);
    } catch (err) {
      console.error('Error fetching Meta form leads:', err);
      setFormImportError(err.message || 'Failed to fetch leads for this date range.');
    } finally {
      setIsFetchingFormLeads(false);
    }
  };

  const formImportAnalysis = useMemo(() => {
    if (!importModalForm || !Array.isArray(formImportRawLeads)) return null;
    const skipDuplicates = importDuplicateMode !== 'import_all';
    const enrichDuplicates = importDuplicateMode === 'enrich';
    return analyzeMetaLeadsForImport({
      rawLeads: formImportRawLeads,
      form: importModalForm,
      existingLeads: formImportExistingLeads,
      fallbackPipelineId: importModalForm.pipeline_id,
      pipelines,
      skipDuplicates,
      enrichDuplicates
    });
  }, [
    importModalForm,
    formImportRawLeads,
    formImportExistingLeads,
    pipelines,
    importDuplicateMode
  ]);

  const handleExecuteFormLeadsImport = async () => {
    if (!importModalForm || !formImportAnalysis) return;
    const actionable = formImportAnalysis.stats.ready + formImportAnalysis.stats.enrich;
    if (actionable === 0) return;

    setIsExecutingFormImport(true);
    setFormImportError('');
    setFormImportProgress(0);

    try {
      const result = await executeMetaLeadsImport({
        companyId: activeCompanyId,
        form: importModalForm,
        analyzedRows: formImportAnalysis.rows,
        pipelines,
        currentUser,
        onProgress: setFormImportProgress
      });
      setFormImportResult(result);
    } catch (err) {
      console.error('Error importing Meta form leads:', err);
      setFormImportError(err.message || 'Failed to import leads into CRM.');
    } finally {
      setIsExecutingFormImport(false);
    }
  };

  // =========================================================================
  // WhatsApp Cloud API Handlers
  // =========================================================================

  const handleConnectWithWhatsApp = async () => {
    setIsConnectingWa(true);
    setWaFeedback(null);

    try {
      const targetAppId = config.app_id?.trim() || import.meta.env.VITE_META_APP_ID || '977193864751819';
      const authResult = await loginWithWhatsApp(targetAppId);
      const userToken = authResult.accessToken;

      // Exchange for long-lived token
      const effectiveToken = await exchangeForLongLivedUserToken(userToken, targetAppId, config.app_secret);
      setTempWaToken(effectiveToken);

      // Check if Meta's Embedded Signup returned the WABA ID & Phone Number ID directly
      if (authResult.embeddedData?.waba_id && authResult.embeddedData?.phone_number_id) {
        await finalizeWhatsAppConnection({
          wabaId: authResult.embeddedData.waba_id,
          phoneId: authResult.embeddedData.phone_number_id,
          verifiedName: 'WhatsApp Business'
        }, effectiveToken);
        return;
      }

      // Otherwise discover WhatsApp Business accounts & phone numbers via Meta Graph API
      const accounts = await fetchUserWhatsAppAccounts(effectiveToken);

      if (accounts.length === 0) {
        setWaFeedback({
          type: 'error',
          text: 'Connected with Meta, but no WhatsApp numbers were found. Make sure you are an admin of the Meta Business Portfolio that owns the WhatsApp Business Account, approve all requested permissions, and add or verify a phone number in WhatsApp Manager.',
          actionUrl: 'https://business.facebook.com/latest/whatsapp_manager/phone_numbers',
          actionLabel: 'Open WhatsApp Manager'
        });
        return;
      }

      if (accounts.length === 1 && !waIsConnected) {
        await finalizeWhatsAppConnection(accounts[0], effectiveToken);
      } else {
        setDiscoveredWaAccounts(accounts);
        // Don't preselect anything: the user must explicitly choose which
        // number to connect, so the old/test number can't be re-saved by accident.
        setSelectedWaAccountKey('');
        setIsWaAssetModalOpen(true);
      }
    } catch (err) {
      console.error('WhatsApp connect error:', err);
      setWaFeedback({
        type: 'error',
        text: err.message || 'Failed to connect with WhatsApp.'
      });
    } finally {
      setIsConnectingWa(false);
    }
  };

  const finalizeWhatsAppConnection = async (account, token) => {
    try {
      const companyId = activeCompanyId;
      if (!companyId) throw new Error('No active workspace selected.');
      let name = account.verifiedName || account.wabaName || 'WhatsApp Business';
      let displayNumber =
        account.displayNumber && account.displayNumber !== account.phoneId
          ? account.displayNumber
          : '';

      // Embedded Signup only returns IDs, so fetch the readable number before saving.
      if (!displayNumber) {
        try {
          const details = await testWhatsAppCredentials({ phoneId: account.phoneId, token });
          displayNumber = details.phoneNumber && details.phoneNumber !== account.phoneId
            ? details.phoneNumber
            : '';
          if ((!account.verifiedName || account.verifiedName === 'WhatsApp Business') && details.displayName) {
            name = details.displayName;
          }
        } catch (detailsErr) {
          console.warn('Could not resolve WhatsApp number details:', detailsErr);
        }
      }

      setWaIsConnected(true);
      setWaAccountName(name);
      setWaDisplayNumber(displayNumber);
      setWaPhoneId(account.phoneId);
      setWaWabaId(account.wabaId);
      setWaToken(token);

      const dbPayload = {
        whatsapp_is_connected: true,
        whatsapp_account_name: name,
        whatsapp_phone_number_id: account.phoneId,
        whatsapp_business_account_id: account.wabaId,
        whatsapp_access_token: token,
        updated_at: new Date().toISOString()
      };

      let targetRowId = rowId;
      if (targetRowId) {
        await supabase.from('meta_config').update(dbPayload).eq('id', targetRowId).eq('company_id', companyId);
      } else {
        const { data: newRow } = await supabase.from('meta_config').insert([{ ...dbPayload, company_id: companyId }]).select().single();
        if (newRow) {
          targetRowId = newRow.id;
          setRowId(newRow.id);
        }
      }

      await persistWaDisplayNumber(displayNumber, targetRowId, companyId);

      // Subscribe WABA for inbound messages/status callbacks, then auto-sync templates.
      let webhookNote = '';
      try {
        const subRes = await subscribeWhatsAppWebhook(account.wabaId, token, config.app_id?.trim() || undefined);
        if (!subRes.ok && subRes.error) {
          webhookNote = ` Inbound webhook subscription failed: ${subRes.error}`;
        }
      } catch (subErr) {
        console.warn('Initial WhatsApp webhook subscribe error:', subErr);
      }

      try {
        const templates = await fetchWhatsAppTemplates({ wabaId: account.wabaId, token });
        setWaTemplates(templates);
        if (targetRowId) {
          await supabase.from('meta_config').update({ whatsapp_templates: templates }).eq('id', targetRowId).eq('company_id', companyId);
        }
      } catch (syncErr) {
        console.warn('Initial template sync error:', syncErr);
      }

      setIsWaAssetModalOpen(false);
      setWaFeedback({
        type: webhookNote ? 'error' : 'success',
        text: `Connected successfully to "${name}"${displayNumber ? ` (${displayNumber})` : ''}!${webhookNote}`
      });
      setTimeout(() => setWaFeedback(null), 5000);
    } catch (err) {
      setWaFeedback({ type: 'error', text: err.message || 'Failed to finalize WhatsApp connection.' });
    }
  };

  const handleDisconnectWhatsApp = async () => {
    if (!window.confirm('Are you sure you want to disconnect WhatsApp Cloud API? Automated pipeline messages will be paused.')) {
      return;
    }

    setWaIsConnected(false);
    setWaAccountName('');
    setWaDisplayNumber('');
    setWaPhoneId('');
    setWaWabaId('');
    setWaToken('');
    setWaTemplates([]);
    setWaVerifiedInfo(null);

    try {
      if (rowId && activeCompanyId) {
        await supabase.from('meta_config').update({
          whatsapp_is_connected: false,
          whatsapp_account_name: '',
          whatsapp_phone_number_id: '',
          whatsapp_business_account_id: '',
          whatsapp_access_token: '',
          whatsapp_templates: [],
          updated_at: new Date().toISOString()
        }).eq('id', rowId).eq('company_id', activeCompanyId);
      }
      setWaFeedback({ type: 'success', text: 'WhatsApp disconnected successfully.' });
      setTimeout(() => setWaFeedback(null), 4000);
    } catch (err) {
      console.error('Error disconnecting WhatsApp:', err);
    }
  };

  const handleSaveWhatsAppCredentials = async () => {
    setIsSavingWa(true);
    setWaFeedback(null);

    try {
      const companyId = activeCompanyId;
      if (!companyId) throw new Error('No active workspace selected.');
      const isConnected = Boolean(waPhoneId.trim() && waToken.trim());
      const accountName = waVerifiedInfo?.displayName || waAccountName || 'WhatsApp Business';
      let displayNumber =
        waVerifiedInfo?.phoneNumber && waVerifiedInfo.phoneNumber !== waPhoneId.trim()
          ? waVerifiedInfo.phoneNumber
          : waDisplayNumber;
      if (isConnected && !displayNumber) {
        displayNumber = await resolveWaDisplayNumber({ phoneId: waPhoneId.trim(), token: waToken.trim() });
      }
      const dbPayload = {
        whatsapp_is_connected: isConnected,
        whatsapp_account_name: accountName,
        whatsapp_phone_number_id: waPhoneId.trim(),
        whatsapp_business_account_id: waWabaId.trim(),
        whatsapp_access_token: waToken.trim(),
        updated_at: new Date().toISOString()
      };

      let targetRowId = rowId;
      if (targetRowId) {
        const { error } = await supabase.from('meta_config').update(dbPayload).eq('id', targetRowId).eq('company_id', companyId);
        if (error) throw error;
      } else {
        const { data: newRow, error } = await supabase.from('meta_config').insert([{ ...dbPayload, company_id: companyId }]).select().single();
        if (error) throw error;
        if (newRow) {
          targetRowId = newRow.id;
          setRowId(newRow.id);
        }
      }

      setWaIsConnected(isConnected);
      setWaAccountName(accountName);
      setWaDisplayNumber(displayNumber || '');
      await persistWaDisplayNumber(displayNumber, targetRowId, companyId);

      // If WABA ID is provided, subscribe webhook and auto-sync templates
      let webhookNote = '';
      if (waWabaId.trim() && waToken.trim()) {
        try {
          const subRes = await subscribeWhatsAppWebhook(waWabaId.trim(), waToken.trim(), config.app_id?.trim() || undefined);
          if (!subRes.ok && subRes.error) {
            webhookNote = ` Inbound webhook subscription failed: ${subRes.error}`;
          }
        } catch (subErr) {
          console.warn('WhatsApp webhook subscribe error:', subErr);
        }
        try {
          const templates = await fetchWhatsAppTemplates({ wabaId: waWabaId.trim(), token: waToken.trim() });
          setWaTemplates(templates);
          if (targetRowId) {
            await supabase.from('meta_config').update({ whatsapp_templates: templates }).eq('id', targetRowId).eq('company_id', companyId);
          }
        } catch (syncErr) {
          console.warn('Auto template sync error:', syncErr);
        }
      }

      setWaFeedback({
        type: webhookNote ? 'error' : 'success',
        text: `WhatsApp Cloud API credentials saved successfully for "${accountName}"!${webhookNote}`
      });
      setTimeout(() => setWaFeedback(null), 4000);
    } catch (err) {
      setWaFeedback({ type: 'error', text: err.message || 'Failed to save WhatsApp credentials.' });
    } finally {
      setIsSavingWa(false);
    }
  };

  const handleTestWhatsAppConnection = async () => {
    setIsTestingWa(true);
    setWaFeedback(null);
    setWaVerifiedInfo(null);

    try {
      const result = await testWhatsAppCredentials({ phoneId: waPhoneId, token: waToken });
      setWaVerifiedInfo(result);
      if (result.phoneNumber && result.phoneNumber !== waPhoneId.trim()) {
        setWaDisplayNumber(result.phoneNumber);
        await persistWaDisplayNumber(result.phoneNumber, rowId, activeCompanyId);
      }
      setWaFeedback({
        type: 'success',
        text: `Connection verified! Name: ${result.displayName} • Phone: ${result.phoneNumber} • Status: ${result.status}`
      });
    } catch (err) {
      setWaFeedback({
        type: 'error',
        text: `Verification failed: ${err.message}`
      });
    } finally {
      setIsTestingWa(false);
    }
  };

  const handleSyncTemplates = async () => {
    setIsSyncingWa(true);
    setWaFeedback(null);

    try {
      let webhookNote = '';
      try {
        const subRes = await subscribeWhatsAppWebhook(waWabaId, waToken, config.app_id?.trim() || undefined);
        if (!subRes.ok && subRes.error) {
          webhookNote = ` Inbound webhook subscription failed: ${subRes.error}`;
        }
      } catch (subErr) {
        console.warn('WhatsApp webhook subscribe error:', subErr);
      }

      const templates = await fetchWhatsAppTemplates({ wabaId: waWabaId, token: waToken });
      setWaTemplates(templates);

      // Persist templates to database
      if (rowId && activeCompanyId) {
        await supabase.from('meta_config').update({
          whatsapp_templates: templates,
          updated_at: new Date().toISOString()
        }).eq('id', rowId).eq('company_id', activeCompanyId);
      } else if (activeCompanyId) {
        const { data: newRow } = await supabase.from('meta_config').insert([{
          company_id: activeCompanyId,
          whatsapp_phone_number_id: waPhoneId.trim(),
          whatsapp_business_account_id: waWabaId.trim(),
          whatsapp_access_token: waToken.trim(),
          whatsapp_templates: templates,
          updated_at: new Date().toISOString()
        }]).select().single();
        if (newRow) setRowId(newRow.id);
      }

      setWaFeedback({
        type: webhookNote ? 'error' : 'success',
        text: `Successfully synced ${templates.length} message template${templates.length === 1 ? '' : 's'} from Meta!${webhookNote}`
      });
      setTimeout(() => setWaFeedback(null), 5000);
    } catch (err) {
      setWaFeedback({
        type: 'error',
        text: `Template sync failed: ${err.message}`
      });
    } finally {
      setIsSyncingWa(false);
    }
  };

  const handleOpenTestModal = () => {
    setTestModalFeedback(null);
    setTestRecipientPhone('');
    setTestLeadName(currentUser?.name || currentUser?.full_name || 'Admin');
    setTestTemplateName(approvedWaTemplates[0]?.name || '');
    setIsTestModalOpen(true);
  };

  const handleSendTestMessage = async () => {
    setIsSendingTest(true);
    setTestModalFeedback(null);

    try {
      if (!testTemplateName.trim()) {
        throw new Error('No approved WhatsApp template selected. Create or approve a template in Meta, then sync templates.');
      }
      if (!approvedWaTemplates.some(t => t.name === testTemplateName)) {
        throw new Error('The selected template is no longer approved. Sync templates and choose another one.');
      }

      await sendWhatsAppMessage({
        to: testRecipientPhone,
        leadName: testLeadName,
        templateName: testTemplateName,
        overrideConfig: {
          whatsapp_phone_number_id: waPhoneId,
          whatsapp_access_token: waToken,
          whatsapp_templates: waTemplates
        }
      });

      setTestModalFeedback({
        type: 'success',
        text: `Test message dispatched successfully to ${testRecipientPhone}!`
      });
      setTimeout(() => {
        setTestModalFeedback(null);
        setIsTestModalOpen(false);
      }, 2500);
    } catch (err) {
      setTestModalFeedback({
        type: 'error',
        text: err.message || 'Failed to send WhatsApp message.'
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  if (isLoading && activeChannel !== 'facebook' && activeChannel !== 'whatsapp' && activeChannel !== 'email' && activeChannel !== 'website' && activeChannel !== 'sheets' && activeChannel !== 'pixel') {
    return (
      <div className="meta-container">
        {/* Mobile Skeleton View (<= 900px) */}
        <div className="meta-mobile-status-view">
          <div className="meta-mobile-status-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <Skeleton width="100%" height="48px" borderRadius="8px" />
            <Skeleton width="100%" height="48px" borderRadius="8px" />
            <Skeleton width="100%" height="48px" borderRadius="8px" />
            <Skeleton width="100%" height="48px" borderRadius="8px" />
          </div>
        </div>

        {/* Desktop Full-Featured Skeleton View */}
        <div className="meta-desktop-full-view">
          {/* Left Vertical Channels Sidebar */}
          <aside className="meta-sidebar-pane" aria-label="Integration Channels">
            {(() => {
              const activeSkelIdx = INTEGRATION_CHANNELS.findIndex((c) => c.id === activeChannel);
              return (
                <ul className="meta-sidebar-list">
                  <li
                    className="nav-active-pill"
                    aria-hidden="true"
                    style={{
                      transform: `translateY(${Math.max(0, activeSkelIdx) * 56}px)`,
                      opacity: activeSkelIdx >= 0 ? 1 : 0
                    }}
                  />
                  {INTEGRATION_CHANNELS.map((ch) => {
                    const isActive = activeChannel === ch.id;
                    return (
                      <li key={ch.id}>
                        <button
                          type="button"
                          className={`meta-sidebar-btn ${isActive ? 'active' : ''}`}
                          onClick={() => setActiveChannel(ch.id)}
                        >
                          {ch.icon}
                          <span>{ch.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              );
            })()}
          </aside>

          {/* Right Content Pane Skeleton */}
          <div className={`meta-content-pane ${activeChannel === 'facebook' || activeChannel === 'whatsapp' || activeChannel === 'email' || activeChannel === 'website' || activeChannel === 'sheets' || activeChannel === 'pixel' ? 'fb-ads-pane' : ''}`}>
            <div className={`meta-inner ${activeChannel === 'facebook' || activeChannel === 'whatsapp' || activeChannel === 'email' || activeChannel === 'website' || activeChannel === 'sheets' || activeChannel === 'pixel' ? 'fb-ads-inner' : ''}`}>
              {/* Master Header Skeleton */}
              <div className="fb-master-header">
                <div className="fb-master-title-group">
                  <div className="fb-master-title-row">
                    <h1 className="meta-master-title">
                      {INTEGRATION_CHANNELS.find((ch) => ch.id === activeChannel)?.label || 'Integrations'}
                    </h1>
                  </div>
                </div>
                <Skeleton width="108px" height="36px" borderRadius="8px" />
              </div>

              {/* Panel 1: Account & Ad Spend Skeleton */}
              <div className="fb-panel">
                <div className="fb-panel-head">
                  <span className="fb-panel-title">Account &amp; Ad Spend</span>
                  <div className="fb-panel-head-actions">
                    <Skeleton width="62px" height="24px" borderRadius="6px" />
                    <Skeleton width="28px" height="28px" borderRadius="6px" />
                  </div>
                </div>

                <div className="fb-account-strip">
                  <div className="fb-account-identity">
                    <Skeleton width="36px" height="36px" borderRadius="9px" />
                    <div className="fb-account-meta">
                      <Skeleton width="120px" height="15px" borderRadius="4px" />
                      <Skeleton width="155px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                    </div>
                  </div>
                  <Skeleton width="240px" height="36px" borderRadius="6px" />
                </div>

                <div className="fb-metrics-grid">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="fb-metric-cell">
                      <Skeleton width="76px" height="20px" borderRadius="4px" />
                      <Skeleton width="92px" height="12px" borderRadius="3px" />
                    </div>
                  ))}
                </div>
              </div>

              {/* Panel 2: Connected Lead Forms Skeleton */}
              <div className="fb-panel">
                <div className="fb-panel-head">
                  <div className="fb-panel-head-left">
                    <span className="fb-panel-title">Connected Lead Forms</span>
                    <Skeleton width="22px" height="20px" borderRadius="6px" />
                  </div>
                  <div className="fb-panel-head-actions">
                    <Skeleton width="78px" height="24px" borderRadius="6px" />
                    <Skeleton width="92px" height="32px" borderRadius="8px" />
                  </div>
                </div>

                <div className="fb-rows-list">
                  {[1, 2].map((i) => (
                    <div key={i} className="fb-row-wrap">
                      <div className="fb-form-row">
                        <div className="fb-account-identity">
                          <Skeleton width="34px" height="34px" borderRadius="8px" />
                          <div className="fb-account-meta">
                            <Skeleton width={i === 1 ? '165px' : '195px'} height="14px" borderRadius="4px" />
                            <Skeleton width="135px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                          </div>
                        </div>
                        <div className="fb-form-actions">
                          <Skeleton width="104px" height="32px" borderRadius="8px" />
                          <Skeleton width="122px" height="32px" borderRadius="8px" />
                          <Skeleton width="32px" height="32px" borderRadius="8px" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Panel 3: Conversions API (CAPI) Skeleton */}
              <div className="fb-panel">
                <div className="fb-panel-head">
                  <span className="fb-panel-title">Conversions API (CAPI)</span>
                  <Skeleton width="38px" height="22px" borderRadius="22px" />
                </div>
                <div className="fb-capi-collapsed-body">
                  <Skeleton width="68%" height="13px" borderRadius="4px" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const websiteFormsCount = forms.filter(f => f.source === 'website').length;
  const isFbConnected = Boolean(config.is_connected && config.access_token);
  const isWaConnected = Boolean(waIsConnected || (waPhoneId.trim() && waToken.trim()));
  const approvedWaTemplates = waTemplates.filter(
    (t) => (t.status || 'APPROVED').toUpperCase() === 'APPROVED'
  );
  const isEmailConnected = Boolean(emailConfig?.is_connected || (emailConfig?.api_key && emailConfig.api_key.trim()));
  const isWebsiteActive = websiteFormsCount > 0;
  const totalSheetsCount = googleSheetConnections.length;
  const activeSheetsCount = googleSheetConnections.filter((s) => s.is_active !== false).length;
  const isSheetsConnected = totalSheetsCount > 0;

  const mobileServices = [
    {
      id: 'facebook',
      name: 'Facebook Lead Ads',
      sub: isFbConnected ? (capiEnabled ? `${config.connected_page_name || 'Connected'} • CAPI Active` : (config.connected_page_name || 'Account Connected')) : 'Lead Ads sync',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="#1877F2">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
        </svg>
      ),
      iconBg: 'var(--status-info-bg)',
      iconBorder: 'var(--status-info-border)',
      isConnected: isFbConnected,
      statusLabel: isFbConnected ? 'Connected' : 'Not Connected'
    },
    {
      id: 'whatsapp',
      name: 'WhatsApp Cloud API',
      sub: isWaConnected ? (waAccountName || `${waTemplates.length} templates synced`) : 'Cloud API messaging',
      icon: <MessageCircle size={18} style={{ color: 'var(--brand-wa)' }} />,
      iconBg: 'var(--status-wa-bg)',
      iconBorder: 'var(--status-wa-border)',
      isConnected: isWaConnected,
      statusLabel: isWaConnected ? 'Connected' : 'Not Connected'
    },
    {
      id: 'email',
      name: 'Email Integration',
      sub: isEmailConnected ? (emailConfig?.from_email || 'Resend connected') : 'SMTP / Resend API',
      icon: <Mail size={18} style={{ color: 'var(--status-sky-accent)' }} />,
      iconBg: 'var(--surface-sky-faint)',
      iconBorder: 'var(--status-sky-bg-strong)',
      isConnected: isEmailConnected,
      statusLabel: isEmailConnected ? 'Connected' : 'Not Connected'
    },
    {
      id: 'website',
      name: 'Website Forms',
      sub: isWebsiteActive ? `${websiteFormsCount} active ${websiteFormsCount === 1 ? 'form' : 'forms'}` : 'Universal embed script',
      icon: <FileText size={18} style={{ color: 'var(--status-indigo-dot)' }} />,
      iconBg: 'var(--status-indigo-bg)',
      iconBorder: 'var(--status-indigo-border-200)',
      isConnected: isWebsiteActive,
      statusLabel: isWebsiteActive ? `${websiteFormsCount} Active` : 'Not Set'
    },
    {
      id: 'sheets',
      name: 'Google Sheets',
      sub: isSheetsConnected
        ? (totalSheetsCount === 1
            ? (googleSheetConnections[0]?.name || '1 sheet connected')
            : `${activeSheetsCount} of ${totalSheetsCount} sheets syncing`)
        : 'Auto-sync rows every 2m',
      icon: <Table2 size={18} style={{ color: 'var(--status-success-text)' }} />,
      iconBg: 'var(--status-success-bg)',
      iconBorder: 'var(--status-success-border)',
      isConnected: activeSheetsCount > 0,
      statusLabel: activeSheetsCount > 0
        ? 'Connected'
        : isSheetsConnected
          ? 'Paused'
          : 'Not Connected'
    },
    {
      id: 'pixel',
      name: 'Website Pixel',
      sub: 'Real-time activity monitor',
      icon: <Activity size={18} style={{ color: 'var(--ink-primary)' }} />,
      iconBg: 'var(--surface-subtle)',
      iconBorder: 'var(--border-strong)',
      isConnected: true,
      statusLabel: 'Active'
    }
  ];

  return (
    <div className="meta-container">
      {/* Mobile 2-Column Status View (Strictly visible on mobile <= 900px) */}
      <div className="meta-mobile-status-view">
        <div className="meta-mobile-status-card">
          <div className="meta-mobile-status-table-header">
            <span className="meta-status-th-service">Service</span>
            <span className="meta-status-th-status">Status</span>
          </div>

          <div className="meta-mobile-status-table-body">
            {mobileServices.map((svc) => (
              <div key={svc.id} className="meta-mobile-status-row">
                <div className="meta-mobile-status-left">
                  <div className="meta-mobile-status-icon-box" style={{ background: svc.iconBg, borderColor: svc.iconBorder }}>
                    {svc.icon}
                  </div>
                  <div className="meta-mobile-status-info">
                    <span className="meta-mobile-status-name">{svc.name}</span>
                    <span className="meta-mobile-status-sub">{svc.sub}</span>
                  </div>
                </div>

                <div className="meta-mobile-status-right">
                  <span className={`meta-mobile-status-badge ${svc.isConnected ? 'is-connected' : 'is-disconnected'}`}>
                    {svc.statusLabel}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Clean Desktop Notice Banner */}
        <div className="meta-mobile-desktop-notice">
          <div className="meta-notice-icon-box">
            <Monitor size={17} strokeWidth={1.75} />
          </div>
          <div className="meta-notice-text-col">
            <span className="meta-notice-title">Desktop Management</span>
            <span className="meta-notice-desc">
              To connect new accounts, configure webhooks, or copy integration scripts, open simplecrm on your computer.
            </span>
          </div>
        </div>
      </div>

      {/* Desktop Full-Featured View (Hidden on mobile <= 900px) */}
      <div className="meta-desktop-full-view">
        {/* Left Vertical Channels Sidebar (Desktop) */}
        <aside className="meta-sidebar-pane" data-tour="admin-integrations-sidebar" aria-label="Integration Channels">
          {(() => {
            const activeChIdx = INTEGRATION_CHANNELS.findIndex((c) => c.id === activeChannel);
            return (
              <ul
                className="meta-sidebar-list"
                onMouseLeave={() => {
                  setHoveredChannelIdx(null);
                  setCanSlideChannelHover(false);
                }}
              >
                <li
                  className={`nav-hover-pill ${canSlideChannelHover ? '' : 'is-idle'}`}
                  aria-hidden="true"
                  style={{
                    transform: `translateY(${channelHoverPosIdx * 56}px)`,
                    opacity: hoveredChannelIdx !== null && hoveredChannelIdx !== activeChIdx ? 1 : 0
                  }}
                />
                <li
                  className="nav-active-pill"
                  aria-hidden="true"
                  style={{
                    transform: `translateY(${Math.max(0, activeChIdx) * 56}px)`,
                    opacity: activeChIdx >= 0 ? 1 : 0
                  }}
                />
                {INTEGRATION_CHANNELS.map((ch, idx) => {
                  const isActive = activeChannel === ch.id;
                  return (
                    <li key={ch.id}>
                      <button
                        type="button"
                        className={`meta-sidebar-btn ${isActive ? 'active' : ''}`}
                        onMouseEnter={() => {
                          setChannelHoverPosIdx(idx);
                          if (hoveredChannelIdx === null) {
                            setCanSlideChannelHover(false);
                            setHoveredChannelIdx(idx);
                            setTimeout(() => setCanSlideChannelHover(true), 20);
                          } else {
                            setHoveredChannelIdx(idx);
                          }
                        }}
                        onClick={() => setActiveChannel(ch.id)}
                      >
                        {ch.icon}
                        <span>{ch.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            );
          })()}
        </aside>

        {/* Channels Content Pane */}
        <div className={`meta-content-pane ${activeChannel === 'facebook' || activeChannel === 'whatsapp' || activeChannel === 'email' || activeChannel === 'website' || activeChannel === 'sheets' || activeChannel === 'pixel' ? 'fb-ads-pane' : ''}`}>
          <div
            data-tour={
              activeChannel === 'facebook'
                ? 'admin-meta-preview'
                : activeChannel === 'whatsapp'
                  ? 'admin-whatsapp-preview'
                  : activeChannel === 'email'
                    ? 'admin-email-preview'
                    : undefined
            }
            className={`meta-inner ${activeChannel === 'facebook' || activeChannel === 'whatsapp' || activeChannel === 'email' || activeChannel === 'website' || activeChannel === 'sheets' || activeChannel === 'pixel' ? 'fb-ads-inner' : ''}`}
          >
        {activeChannel === 'facebook' && (
          <>
            {/* Master Header */}
            <div className="fb-master-header">
              <div className="fb-master-title-group">
                <div className="fb-master-title-row">
                  <h1 className="meta-master-title">Facebook Ads</h1>
                </div>
              </div>

              {isLoading ? (
                <Skeleton width="108px" height="36px" borderRadius="8px" />
              ) : config.is_connected ? (
                <div className="fb-header-actions">
                  <button
                    type="button"
                    className="fb-btn-danger-ghost"
                    onClick={handleDisconnect}
                    disabled={isSaving}
                  >
                    <Unlink size={13} />
                    <span>Disconnect</span>
                  </button>
                </div>
              ) : null}
            </div>

            {/* Success / Error Banners */}
            {fbSuccessBanner && (
              <div className="meta-sync-banner success">
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <div>{fbSuccessBanner}</div>
              </div>
            )}

            {fbConnectError && (
              <div className="meta-sync-banner error fb-error-banner" role="alert">
                <AlertCircle size={16} className="fb-error-icon" />
                <span className="fb-error-text">{fbConnectError}</span>
                <button
                  type="button"
                  className="fb-error-close"
                  onClick={() => setFbConnectError('')}
                  aria-label="Dismiss error"
                  title="Dismiss"
                >
                  <X size={14} strokeWidth={2} />
                </button>
              </div>
            )}

            {/* Token Expired Warning Banner */}
            {tokenHealth.status === 'expired' && !isHealthBannerDismissed && (
              <div className="meta-sync-banner error" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', borderRadius: '8px', border: '1px solid var(--status-danger-border)', backgroundColor: 'var(--status-danger-bg)' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                  <AlertCircle size={18} style={{ color: 'var(--status-danger-text)', marginTop: '2px', flexShrink: 0 }} />
                  <div>
                    <strong style={{ display: 'block', fontSize: '13px', color: 'var(--status-danger-text-deep)', fontWeight: 500 }}>
                      Meta Access Token Expired (Code {tokenHealth.code || 190})
                    </strong>
                    <span style={{ fontSize: '12px', color: 'var(--status-danger-text-strong)', display: 'block', marginTop: '2px' }}>
                      {tokenHealth.message || 'Your Meta session has expired. Inbound leads cannot be retrieved until you reconnect or update your token.'}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  <button
                    type="button"
                    className="meta-btn-secondary"
                    onClick={handleConnectWithFacebook}
                    style={{ fontSize: '12px', padding: '6px 12px', backgroundColor: 'var(--surface-card)', color: 'var(--status-danger-text-deep)', borderColor: 'var(--status-danger-border-strong)' }}
                  >
                    Reconnect with Facebook
                  </button>
                  <button
                    type="button"
                    className="meta-btn-secondary"
                    onClick={() => setShowManualConfig(true)}
                    style={{ fontSize: '12px', padding: '6px 12px', backgroundColor: 'var(--surface-card)', color: 'var(--ink-secondary)' }}
                  >
                    Paste Token
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsHealthBannerDismissed(true)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--status-danger-text-deep)', display: 'flex', alignItems: 'center', padding: '4px' }}
                    title="Dismiss warning"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            )}

            <div className="fb-panels-group">
            {/* Section 1: Account & Ad Spend Panel */}
            <div className="fb-panel fb-panel-overflow">
              <div className={`fb-panel-head${!isLoading && config.is_connected && config.ad_account_id ? ' fb-panel-head--flush' : ''}`}>
                <span className="fb-panel-title">
                  {isLoading || config.is_connected ? 'Account & Ad Spend' : 'Facebook Connection'}
                </span>
                {isLoading ? (
                  <div className="fb-panel-head-actions">
                    <Skeleton width="62px" height="24px" borderRadius="6px" />
                    <Skeleton width="28px" height="28px" borderRadius="6px" />
                  </div>
                ) : config.is_connected && config.ad_account_id ? (
                  <div className="fb-panel-head-actions fb-panel-head-actions--flush">
                    <a
                      href={`https://adsmanager.facebook.com/billing_hub/payment_settings?act=${config.ad_account_id.replace(/^act_/, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="fb-head-cell"
                    >
                      <span>Top Up</span>
                      <ArrowUpRight size={12} />
                    </a>
                    <button
                      type="button"
                      className="fb-head-cell fb-head-cell--icon"
                      onClick={loadAdBudget}
                      disabled={isLoadingAdBudget || isSwitchingAccount}
                      title="Refresh live ad spend"
                      aria-label="Refresh live ad spend"
                    >
                      <RefreshCw size={13} className={isLoadingAdBudget || isSwitchingAccount ? 'meta-spin' : ''} />
                    </button>
                  </div>
                ) : null}
              </div>

              {isLoading ? (
                <div className="fb-account-strip">
                  <div className="fb-account-identity">
                    <Skeleton width="36px" height="36px" borderRadius="9px" />
                    <div className="fb-account-meta">
                      <Skeleton width="120px" height="15px" borderRadius="4px" />
                      <Skeleton width="155px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                    </div>
                  </div>
                  <Skeleton width="240px" height="36px" borderRadius="6px" />
                </div>
              ) : config.is_connected ? (
                <>
                  <div className="fb-account-strip">
                    <div className="fb-account-identity">
                      <div className="fb-brand-tile">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="var(--ink-heading)">
                          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                        </svg>
                      </div>
                      <div className="fb-account-meta">
                        <span className="fb-account-name">{config.connected_page_name || 'Connected Page'}</span>
                        <span className="fb-account-sub">Connected Facebook Page</span>
                      </div>
                    </div>

                    {config.ad_account_id && (() => {
                      const currentCleanId = config.ad_account_id?.replace(/^act_/, '') || '';
                      const options = discoveredAdAccounts.map((acc) => ({
                        value: String(acc.account_id || acc.id).replace(/^act_/, ''),
                        label: acc.name,
                        sublabel: `ID: ${acc.account_id || acc.id}`
                      }));
                      if (currentCleanId && !options.some((o) => o.value === currentCleanId)) {
                        options.unshift({
                          value: currentCleanId,
                          label: config.connected_account_name || currentCleanId,
                          sublabel: `ID: ${currentCleanId}`
                        });
                      }
                      return options.length > 0 ? (
                        <div className="fb-ad-account-select">
                          <CustomSelect
                            className="fb-ad-select"
                            value={currentCleanId}
                            onChange={handleSwitchAdAccount}
                            options={options}
                            placeholder="Select Ad Account..."
                          />
                        </div>
                      ) : null;
                    })()}
                  </div>
                </>
              ) : (
                <>
                  <div className="fb-account-strip">
                    <div className="fb-account-identity">
                      <div className="fb-brand-tile is-muted">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="var(--ink-subtle)">
                          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                        </svg>
                      </div>
                      <div className="fb-account-meta">
                        <span className="fb-account-name">Connect with Facebook</span>
                        <button
                          type="button"
                          className="meta-token-toggle-link"
                          onClick={() => {
                            setShowSystemTokenBox((v) => !v);
                            setFbConnectError('');
                          }}
                        >
                          {showSystemTokenBox ? 'Hide System User Token' : 'Or connect using System User Token'}
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="fb-btn-primary"
                      onClick={handleConnectWithFacebook}
                      disabled={isConnectingFb}
                    >
                      {isConnectingFb ? 'Connecting...' : 'Connect Facebook'}
                    </button>
                  </div>

                  {showSystemTokenBox && (
                    <form className="meta-token-fallback-form" onSubmit={handleConnectWithSystemToken}>
                      <div className="meta-token-fallback-row">
                        <input
                          type="password"
                          className="meta-token-fallback-input"
                          placeholder="Paste Meta System User Token (EAA...)"
                          value={systemTokenInput}
                          onChange={(e) => setSystemTokenInput(e.target.value)}
                          disabled={isConnectingFb}
                          autoComplete="off"
                        />
                        <button
                          type="submit"
                          className="fb-btn-primary"
                          disabled={isConnectingFb || !systemTokenInput.trim()}
                        >
                          {isConnectingFb ? 'Connecting...' : 'Connect'}
                        </button>
                      </div>
                      <div className="meta-token-guide-bar">
                        <button
                          type="button"
                          className="meta-token-guide-toggle"
                          onClick={() => setShowTokenGuide((v) => !v)}
                        >
                          {showTokenGuide ? 'Hide setup steps' : 'How to get a System User Token?'}
                        </button>
                      </div>
                      {showTokenGuide && (
                        <ol className="meta-token-steps">
                          <li>Open Meta Business Settings (business.facebook.com/settings) and select your Business portfolio in the top-left.</li>
                          <li>In the left sidebar, go to Accounts → Apps → Add → Create a new app ID.</li>
                          <li>In the Meta app wizard: enter an App name and contact email → Next → under Use cases, check &ldquo;Create &amp; manage ads with Marketing API&rdquo; → Next → select your Business portfolio → Create app.</li>
                          <li>Return to Meta Business Settings → Users → System users, click Add, enter a name, set Role to Admin, and click Create system user.</li>
                          <li>On that System User, click Assign assets → select your Pages (enable Manage leads / Full control), Ad accounts (Full control), and the new App (Full control) → Save changes.</li>
                          <li>Click Generate token → choose your new app → Next → set Expiry to Never → Next → check pages_show_list, pages_read_engagement, pages_manage_ads, and leads_retrieval → Generate token.</li>
                          <li>Copy the generated token (starts with EAA...), paste it in the field above, and click Connect.</li>
                        </ol>
                      )}
                    </form>
                  )}
                </>
              )}

              {/* Metrics grid morphs/collapses smoothly when not connected */}
              <MorphCollapse isOpen={isLoading || (config.is_connected && Boolean(config.ad_account_id))}>
                <div className="fb-morph-collapse-inner">
                  {(isLoading || !config.is_connected || !config.ad_account_id || (isLoadingAdBudget && !adBudget)) ? (
                    <div className="fb-metrics-grid">
                      {[1, 2, 3, 4].map((n) => (
                        <div key={n} className="fb-metric-cell">
                          <Skeleton width="84px" height="20px" borderRadius="4px" />
                          <Skeleton width="96px" height="12px" borderRadius="3px" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="fb-metrics-grid">
                      <div className="fb-metric-cell">
                        <span className="fb-metric-val">
                          {adBudget
                            ? formatCurrency(adBudget.prepaidBalance ?? adBudget.remainingSpendCap ?? 0, adBudget.currency)
                            : '—'}
                        </span>
                        <span className="fb-metric-lbl">
                          {adBudget?.fundingSourceDisplay ? 'Prepaid Balance' : 'Current Balance'}
                        </span>
                      </div>
                      <div className="fb-metric-cell">
                        <span className="fb-metric-val">
                          {formatCurrency(adBudget?.todayInsights?.spend || 0, adBudget?.currency || 'INR')}
                        </span>
                        <span className="fb-metric-lbl">Today&apos;s Spend</span>
                      </div>
                      <div
                        className="fb-metric-cell"
                        data-tooltip={adBudget?.amountSpent ? `Lifetime: ₹${Math.round(adBudget.amountSpent).toLocaleString('en-IN')}` : undefined}
                      >
                        <span className="fb-metric-val">
                          {formatCompactCurrency(adBudget?.amountSpent || 0, adBudget?.currency || 'INR')}
                        </span>
                        <span className="fb-metric-lbl">Lifetime Spend</span>
                      </div>
                      <div className="fb-metric-cell">
                        <span className={`fb-metric-val ${adBudget?.accountStatus === 1 ? 'is-active' : 'is-warn'}`}>
                          {adBudget?.accountStatus === 1 ? 'Active' : adBudget?.accountStatus === 3 ? 'Unsettled' : 'Disabled'}
                        </span>
                        <span className="fb-metric-lbl">Account Status</span>
                      </div>
                    </div>
                  )}
                </div>
              </MorphCollapse>
            </div>

            {/* Sections 2 & 3 morph-collapse smoothly when not connected */}
            <MorphCollapse isOpen={isLoading || Boolean(config.is_connected)} collapseMarginTop={24}>
              <div className="fb-morph-collapse-inner fb-morph-stack">
            {/* Section 2: Connected Lead Forms Panel */}
            {(isLoading || !config.is_connected) ? (
              <div className="fb-panel">
                <div className="fb-panel-head">
                  <div className="fb-panel-head-left">
                    <span className="fb-panel-title">Connected Lead Forms</span>
                    <Skeleton width="22px" height="20px" borderRadius="6px" />
                  </div>
                  <div className="fb-panel-head-actions">
                    <Skeleton width="78px" height="24px" borderRadius="6px" />
                    <Skeleton width="92px" height="32px" borderRadius="8px" />
                  </div>
                </div>

                <div className="fb-rows-list">
                  {[1, 2].map((i) => (
                    <div key={i} className="fb-row-wrap">
                      <div className="fb-form-row">
                        <div className="fb-account-identity">
                          <Skeleton width="34px" height="34px" borderRadius="8px" />
                          <div className="fb-account-meta">
                            <Skeleton width={i === 1 ? '165px' : '195px'} height="14px" borderRadius="4px" />
                            <Skeleton width="135px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                          </div>
                        </div>
                        <div className="fb-form-actions">
                          <Skeleton width="104px" height="32px" borderRadius="8px" />
                          <Skeleton width="122px" height="32px" borderRadius="8px" />
                          <Skeleton width="32px" height="32px" borderRadius="8px" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="fb-panel fb-panel-overflow">
                <div className="fb-panel-head fb-panel-head--flush">
                  <div className="fb-panel-head-left">
                    <span className="fb-panel-title">Connected Lead Forms</span>
                    <span className="fb-panel-count">{forms.length}</span>
                    {webhookStatus.status === 'checking' && (
                      <span className="fb-webhook-pill is-checking" title="Verifying Meta Page webhook subscription">
                        <RefreshCw size={11} className="spin" />
                        <span>Checking webhook…</span>
                      </span>
                    )}
                    {webhookStatus.status === 'subscribed' && (
                      <button
                        type="button"
                        className="fb-webhook-pill is-live"
                        onClick={() => verifyPageWebhookStatus()}
                        title="Live leadgen webhook is active for this Page — click to re-verify"
                      >
                        <span className="fb-webhook-dot" />
                        <span>Webhook Live</span>
                      </button>
                    )}
                    {(webhookStatus.status === 'not_subscribed' || webhookStatus.status === 'error') && (
                      <button
                        type="button"
                        className="fb-webhook-pill is-warn"
                        onClick={() => verifyPageWebhookStatus()}
                        title={webhookStatus.message || 'Leadgen webhook is inactive — click to re-check'}
                      >
                        <AlertTriangle size={11} />
                        <span>Webhook Inactive</span>
                      </button>
                    )}
                  </div>
                  <div className="fb-panel-head-actions fb-panel-head-actions--flush">
                    <a
                      href="https://developers.facebook.com/tools/lead-ads-testing"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="fb-head-cell"
                      title="Open Meta Lead Ads Testing Tool"
                    >
                      <span>Test Form</span>
                      <ArrowUpRight size={12} />
                    </a>
                    {forms.length > 0 && (
                      <button
                        type="button"
                        className="fb-head-cell"
                        onClick={handleSyncAllFormsNow}
                        disabled={isSyncingLeads}
                        title="Fetch any missed leads from connected Meta forms (last 72h)"
                      >
                        <RefreshCw size={12} className={isSyncingLeads ? 'spin' : ''} />
                        <span>{isSyncingLeads ? 'Syncing…' : 'Sync Leads'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="fb-head-cell fb-head-cell--primary"
                      onClick={handleOpenAssetModal}
                    >
                      <Plus size={13} />
                      <span>Add Form</span>
                    </button>
                  </div>
                </div>

                {(webhookStatus.status === 'not_subscribed' || webhookStatus.status === 'error') && (
                  <div className="fb-webhook-alert" role="alert">
                    <div className="fb-webhook-alert-copy">
                      <AlertTriangle size={15} strokeWidth={2} />
                      <span>{webhookStatus.message || 'Page leadgen webhook is not active. Live leads will not arrive automatically.'}</span>
                    </div>
                    <button
                      type="button"
                      className="fb-btn-secondary fb-btn-sm"
                      onClick={handleResubscribeWebhook}
                      disabled={webhookStatus.isResubscribing}
                    >
                      <RefreshCw size={12} className={webhookStatus.isResubscribing ? 'spin' : ''} />
                      <span>{webhookStatus.isResubscribing ? 'Subscribing…' : 'Re-subscribe Webhook'}</span>
                    </button>
                  </div>
                )}

                {forms.length === 0 ? (
                  <div className="fb-empty-state">
                    <FileText size={22} color="var(--ink-subtle)" />
                    <p className="fb-empty-text">No lead forms connected</p>
                    <button
                      type="button"
                      className="fb-btn-secondary fb-btn-sm"
                      onClick={handleOpenAssetModal}
                    >
                      <Plus size={13} />
                      <span>Select Forms</span>
                    </button>
                  </div>
                ) : (
                  <div className="fb-rows-list">
                    {forms.map((form, index) => {
                      const formKey = form.id || form.form_id || `form-${index}`;
                      const campaignRules = Array.isArray(form.campaign_rules) ? form.campaign_rules : [];
                      const isExpanded = expandedRuleFormId === formKey;
                      return (
                        <div key={formKey} className="fb-row-wrap">
                          <div className="fb-form-row">
                            <div className="fb-account-identity">
                              <div className="fb-doc-tile">
                                <FileText size={15} color="var(--ink-secondary)" />
                              </div>
                              <div className="fb-account-meta">
                                <span className="fb-form-name">{form.form_name || `Form ${form.form_id}`}</span>
                                <span className="fb-form-id">ID: {form.form_id}</span>
                              </div>
                            </div>

                            <div className="fb-form-actions">
                              <button
                                type="button"
                                className="fb-btn-secondary fb-btn-sm"
                                onClick={() => handleOpenFormImportModal(form)}
                                title="Import past leads from this form by date range"
                              >
                                <Download size={13} />
                                <span>Import Leads</span>
                              </button>
                              {pipelines.length > 0 && (
                                <button
                                  type="button"
                                  className={`fb-btn-secondary fb-btn-sm ${campaignRules.length > 0 ? 'has-rules' : ''}`}
                                  onClick={() => setExpandedRuleFormId(isExpanded ? null : formKey)}
                                >
                                  {campaignRules.length > 0
                                    ? `${campaignRules.length} Campaign ${campaignRules.length === 1 ? 'Rule' : 'Rules'}`
                                    : 'Route by Campaign'}
                                </button>
                              )}
                              <button
                                type="button"
                                className="fb-btn-icon-trash"
                                onClick={() => handleRemoveFormRow(index)}
                                data-tooltip="Remove form"
                                data-tooltip-pos="right-edge"
                                aria-label="Remove form"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="fb-campaign-rules-panel">
                              <div className="fb-campaign-rules-header">
                                <span>
                                  Route submissions from this form to a pipeline based on Meta Campaign Name or ID.
                                </span>
                                {savingFormRuleId === form.id && (
                                  <span className="fb-campaign-saving">Saving…</span>
                                )}
                              </div>

                              {campaignRules.map((rule, ruleIdx) => (
                                <div key={rule.id || ruleIdx} className="fb-campaign-rule-row">
                                  <span className="fb-campaign-rule-label">If campaign</span>
                                  <div className="fb-campaign-match-select">
                                    <CustomSelect
                                      className="fb-ad-select"
                                      value={rule.match_type || 'contains'}
                                      onChange={(val) =>
                                        handleUpdateCampaignRule(index, ruleIdx, { match_type: val })
                                      }
                                      options={[
                                        { value: 'contains', label: 'contains' },
                                        { value: 'exact', label: 'equals' }
                                      ]}
                                    />
                                  </div>
                                  <input
                                    type="text"
                                    className="fb-input fb-campaign-input"
                                    placeholder="e.g. HRMS"
                                    value={rule.pattern || ''}
                                    onChange={(e) =>
                                      handleUpdateCampaignRule(index, ruleIdx, { pattern: e.target.value })
                                    }
                                  />
                                  <span className="fb-campaign-rule-arrow">→</span>
                                  <div className="fb-campaign-pipe-select">
                                    <CustomSelect
                                      className="fb-ad-select"
                                      value={rule.pipeline_id || ''}
                                      onChange={(val) =>
                                        handleUpdateCampaignRule(index, ruleIdx, { pipeline_id: val })
                                      }
                                      options={pipelines.map((p) => ({
                                        value: p.id,
                                        label: p.name
                                      }))}
                                      placeholder="Select pipeline..."
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    className="fb-btn-icon-trash"
                                    onClick={() => handleDeleteCampaignRule(index, ruleIdx)}
                                    title="Delete rule"
                                    aria-label="Delete rule"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              ))}

                              <div className="fb-campaign-footer">
                                <button
                                  type="button"
                                  className="fb-btn-secondary fb-btn-sm"
                                  onClick={() => handleAddCampaignRule(index)}
                                >
                                  <Plus size={13} />
                                  <span>Add Campaign Rule</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Section 3: Meta Conversions API (CAPI) */}
            {(isLoading || !config.is_connected) ? (
              <div className="fb-panel">
                <div className="fb-panel-head">
                  <span className="fb-panel-title">Conversions API (CAPI)</span>
                  <Skeleton width="38px" height="22px" borderRadius="22px" />
                </div>
                <div className="fb-capi-collapsed-body">
                  <Skeleton width="68%" height="13px" borderRadius="4px" />
                </div>
              </div>
            ) : (
            <div className={`fb-panel ${capiEnabled ? 'fb-panel-overflow' : ''}`}>
              <div className="fb-panel-head fb-panel-head--flush">
                <div className="fb-panel-head-left">
                  <span className="fb-panel-title">Conversions API (CAPI)</span>
                </div>
                <div className="fb-panel-head-actions fb-panel-head-actions--flush">
                  {capiEnabled && (
                    <button
                      type="button"
                      className="fb-head-cell"
                      onClick={() => setShowCapiTestBox((v) => !v)}
                    >
                      <Send size={12} />
                      <span>Test Event</span>
                    </button>
                  )}
                  <div className="fb-head-cell fb-head-cell--static">
                    <label className="fb-switch" title={capiEnabled ? 'Disable CAPI' : 'Enable CAPI'}>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label="Enable Meta Conversions API"
                        aria-checked={capiEnabled}
                        checked={capiEnabled}
                        onChange={() => {
                          const next = !capiEnabled;
                          setCapiEnabled(next);
                          setCapiTestFeedback(null);
                          handleSaveCapiSettings({ capi_enabled: next }, { silent: true });
                        }}
                      />
                      <span className="fb-slider" />
                    </label>
                  </div>
                </div>
              </div>

              {!capiEnabled ? (
                <div className="fb-capi-collapsed-body">
                  <p className="fb-capi-desc">
                    Send qualified lead stages back to Meta to optimize ad delivery for paying customers.
                  </p>
                </div>
              ) : (
                <>
                  {capiTestFeedback && (
                    <div className="fb-capi-feedback-wrap">
                      <div
                        className={`meta-sync-banner ${
                          capiTestFeedback.type === 'error'
                            ? 'error'
                            : capiTestFeedback.type === 'info'
                              ? 'info'
                              : 'success'
                        }`}
                        style={{ margin: 0, alignItems: 'center' }}
                      >
                        {capiTestFeedback.type === 'error' || capiTestFeedback.type === 'info' ? (
                          <AlertCircle size={15} style={{ flexShrink: 0 }} />
                        ) : (
                          <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
                        )}
                        <div style={{ flex: 1 }}>{capiTestFeedback.message}</div>
                        <button
                          type="button"
                          className="fb-btn-ghost"
                          onClick={() => setCapiTestFeedback(null)}
                          aria-label="Dismiss message"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="fb-capi-rows">
                    {showCapiTestBox && (
                      <div className="fb-setting-row fb-capi-test-row">
                        <div className="fb-setting-info">
                          <span className="fb-setting-title">Test Event Code</span>
                          <span className="fb-setting-desc">
                            Optional code from Events Manager &gt; Test Events.
                          </span>
                        </div>
                        <div className="fb-setting-control fb-input-row">
                          <input
                            type="text"
                            className="fb-input"
                            value={testEventCode}
                            onChange={(e) => setTestEventCode(e.target.value)}
                            placeholder="e.g. TEST12345"
                            aria-label="Test Event Code"
                          />
                          <button
                            type="button"
                            className="fb-btn-primary fb-btn-sm"
                            onClick={handleSendCapiTest}
                            disabled={isTestingCapi || !effectiveTestDatasetId}
                          >
                            {isTestingCapi ? <RefreshCw size={12} className="meta-loading-spinner" /> : <Send size={12} />}
                            <span>Send</span>
                          </button>
                          <button
                            type="button"
                            className="fb-btn-ghost"
                            onClick={() => setShowCapiTestBox(false)}
                            title="Close"
                            aria-label="Close test event"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    )}
                    {pipelines.length > 1 ? (
                      pipelines.map((pipe) => {
                        const pipeDsVal = Object.prototype.hasOwnProperty.call(pipelineDatasets, pipe.id)
                          ? pipelineDatasets[pipe.id]
                          : '';
                        return (
                          <div key={pipe.id} className="fb-setting-row">
                            <div className="fb-setting-info">
                              <span className="fb-setting-title">{pipe.name} — Dataset / Pixel</span>
                              <span className="fb-setting-desc">
                                Meta Dataset or Pixel for leads in the {pipe.name} pipeline.
                              </span>
                            </div>
                            <div className="fb-setting-control">
                              {availableDatasets.length > 0 ? (
                                <CustomSelect
                                  className="fb-ad-select"
                                  value={pipeDsVal}
                                  onChange={(val) => {
                                    const nextMap = { ...pipelineDatasets, [pipe.id]: val };
                                    setPipelineDatasets(nextMap);
                                    handleSaveCapiSettings(
                                      { dataset_id: serializeDatasetConfig({ default: '', byPipeline: nextMap }) },
                                      { silent: true }
                                    );
                                  }}
                                  options={[
                                    { value: '', label: 'None (Do not sync)' },
                                    ...(pipeDsVal && !availableDatasets.some((d) => String(d.id) === String(pipeDsVal))
                                      ? [{ value: pipeDsVal, label: `Saved ID (${pipeDsVal})`, sublabel: 'Configured manually' }]
                                      : []),
                                    ...availableDatasets.map((d) => ({
                                      value: d.id,
                                      label: d.name,
                                      sublabel: `ID: ${d.id}`
                                    }))
                                  ]}
                                  placeholder="Select Dataset or Pixel..."
                                />
                              ) : (
                                <div className="fb-input-row">
                                  <input
                                    type="text"
                                    className="fb-input"
                                    value={pipeDsVal}
                                    onChange={(e) =>
                                      setPipelineDatasets((prev) => ({ ...prev, [pipe.id]: e.target.value }))
                                    }
                                    onBlur={() =>
                                      handleSaveCapiSettings(
                                        { dataset_id: serializeDatasetConfig({ default: '', byPipeline: pipelineDatasets }) },
                                        { silent: true }
                                      )
                                    }
                                    placeholder="e.g. 104829103948572"
                                  />
                                  {config.ad_account_id && config.access_token && (
                                    <button
                                      type="button"
                                      className="fb-btn-secondary"
                                      onClick={() => loadDatasets(config.ad_account_id, config.access_token, true)}
                                      disabled={isLoadingDatasets}
                                      title="Fetch datasets from Meta Ad Account"
                                    >
                                      <RefreshCw size={13} className={isLoadingDatasets ? 'meta-loading-spinner' : ''} />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="fb-setting-row">
                        <div className="fb-setting-info">
                          <span className="fb-setting-title">Meta Dataset / Pixel ID</span>
                          <span className="fb-setting-desc">
                            Select the Pixel or Dataset from{' '}
                            <a
                              href="https://adsmanager.facebook.com/events_manager2"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="fb-link"
                            >
                              Events Manager
                            </a>
                            .
                          </span>
                        </div>
                        <div className="fb-setting-control">
                          {availableDatasets.length > 0 ? (
                            <CustomSelect
                              className="fb-ad-select"
                              value={datasetId}
                              onChange={(val) => {
                                setDatasetId(val);
                                handleSaveCapiSettings(
                                  { dataset_id: serializeDatasetConfig({ default: val, byPipeline: pipelineDatasets }) },
                                  { silent: true }
                                );
                              }}
                              options={[
                                { value: '', label: 'None (Do not sync)' },
                                ...(datasetId && !availableDatasets.some((d) => String(d.id) === String(datasetId))
                                  ? [{ value: datasetId, label: `Saved ID (${datasetId})`, sublabel: 'Configured manually' }]
                                  : []),
                                ...availableDatasets.map((d) => ({
                                  value: d.id,
                                  label: d.name,
                                  sublabel: `ID: ${d.id}`
                                }))
                              ]}
                              placeholder="Select Dataset or Pixel..."
                            />
                          ) : (
                            <div className="fb-input-row">
                              <input
                                type="text"
                                className="fb-input"
                                value={datasetId}
                                onChange={(e) => setDatasetId(e.target.value)}
                                onBlur={() =>
                                  handleSaveCapiSettings(
                                    { dataset_id: serializeDatasetConfig({ default: datasetId, byPipeline: pipelineDatasets }) },
                                    { silent: true }
                                  )
                                }
                                placeholder="e.g. 104829103948572"
                              />
                              {config.ad_account_id && config.access_token && (
                                <button
                                  type="button"
                                  className="fb-btn-secondary"
                                  onClick={() => loadDatasets(config.ad_account_id, config.access_token, true)}
                                  disabled={isLoadingDatasets}
                                  title="Fetch datasets from Meta Ad Account"
                                >
                                  <RefreshCw size={13} className={isLoadingDatasets ? 'meta-loading-spinner' : ''} />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              {capiEnabled && (
                <details className="fb-capi-log-section">
                  <summary className="fb-capi-log-head">
                    <div className="fb-panel-head-left">
                      <Database size={14} color="var(--ink-gray-600)" />
                      <span className="fb-capi-log-title">Recent Conversions API Activity</span>
                      <span className="fb-panel-count">{capiLogs.length}</span>
                    </div>
                    <button
                      type="button"
                      className="fb-head-cell"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        loadCapiLogs();
                      }}
                      disabled={isLoadingCapiLogs}
                    >
                      <RefreshCw size={12} className={isLoadingCapiLogs ? 'meta-loading-spinner' : ''} />
                      <span>Refresh</span>
                    </button>
                  </summary>

                  {capiLogs.length === 0 ? (
                    <div className="fb-empty-state">
                      <p className="fb-empty-text">
                        No conversion events dispatched yet.
                      </p>
                    </div>
                  ) : (
                    <div className="fb-capi-logs-list">
                      {capiLogs.map((log) => (
                        <div key={log.id} className="fb-form-row">
                          <div className="fb-account-identity">
                            <div className={`fb-doc-tile ${log.status === 'sent' ? 'is-sent' : 'is-failed'}`}>
                              {log.status === 'sent' ? <CheckCheck size={15} /> : <AlertCircle size={15} />}
                            </div>
                            <div className="fb-account-meta">
                              <div className="fb-log-title-row">
                                <span className="fb-form-name">{log.event_name}</span>
                                {log.is_test && <span className="fb-test-tag">TEST</span>}
                              </div>
                              <span className="fb-form-id">
                                Lead: {log.lead_name || 'Anonymous'} {log.leadgen_id ? `(Meta Lead ID: ${log.leadgen_id})` : ''}
                              </span>
                            </div>
                          </div>

                          <div className="fb-log-status-col">
                            <span className={`fb-status-pill ${log.status === 'sent' ? 'is-connected' : 'is-expired'}`}>
                              {log.status === 'sent' ? 'Delivered' : 'Failed'}
                            </span>
                            <span className="fb-form-id">
                              {new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </details>
              )}
            </div>
            )}
              </div>
            </MorphCollapse>
            </div>
          </>
        )}

        {/* =========================================================================
            WhatsApp Cloud API Channel Content
            ========================================================================= */}
        {activeChannel === 'whatsapp' && (
          <>
            {/* Master Header */}
            <div className="fb-master-header">
              <div className="fb-master-title-group">
                <div className="fb-master-title-row">
                  <h1 className="meta-master-title">WhatsApp API</h1>
                </div>
              </div>

              {isLoading ? (
                <Skeleton width="108px" height="36px" borderRadius="8px" />
              ) : waIsConnected ? (
                <div className="fb-header-actions">
                  <button
                    type="button"
                    className="fb-btn-danger-ghost"
                    onClick={handleDisconnectWhatsApp}
                  >
                    <Unlink size={13} />
                    <span>Disconnect</span>
                  </button>
                </div>
              ) : null}
            </div>

            {/* Feedback Banner */}
            {waFeedback && (
              <div
                className={`meta-sync-banner ${waFeedback.type === 'error' ? 'error fb-error-banner' : 'success fb-error-banner'}`}
                role={waFeedback.type === 'error' ? 'alert' : 'status'}
              >
                {waFeedback.type === 'error' ? (
                  <AlertCircle size={16} className="fb-error-icon" />
                ) : (
                  <CheckCircle2 size={16} className="fb-error-icon" />
                )}
                <span className="fb-error-text">
                  {waFeedback.text}
                  {waFeedback.actionUrl && (
                    <a
                      href={waFeedback.actionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        marginLeft: '8px',
                        fontWeight: 600,
                        textDecoration: 'underline',
                        color: 'inherit',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      <span>{waFeedback.actionLabel || 'Open link'}</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </span>
                <button
                  type="button"
                  className="fb-error-close"
                  onClick={() => setWaFeedback(null)}
                  aria-label="Dismiss message"
                  title="Dismiss"
                >
                  <X size={14} strokeWidth={2} />
                </button>
              </div>
            )}

            <div className="fb-panels-group">
              {/* Section 1: WhatsApp Account / Connection Panel */}
              <div className="fb-panel">
                <div className={`fb-panel-head${!isLoading && waIsConnected ? ' fb-panel-head--flush' : ''}`}>
                  <span className="fb-panel-title">
                    {isLoading || waIsConnected ? 'WhatsApp Account' : 'WhatsApp Connection'}
                  </span>
                  {!isLoading && waIsConnected && (
                    <div className="fb-panel-head-actions fb-panel-head-actions--flush">
                      <a
                        href={
                          waWabaId?.trim()
                            ? `https://business.facebook.com/latest/whatsapp_manager/phone_numbers/?asset_id=${encodeURIComponent(waWabaId.trim())}`
                            : 'https://business.facebook.com/latest/whatsapp_manager/phone_numbers/'
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="fb-head-cell"
                        title="Open Meta WhatsApp Manager to manage this phone number"
                      >
                        <span>Manage in Meta</span>
                        <ArrowUpRight size={13} />
                      </a>
                      <button
                        type="button"
                        className="fb-head-cell"
                        onClick={handleTestWhatsAppConnection}
                        disabled={isTestingWa}
                      >
                        <RefreshCw size={12} className={isTestingWa ? 'meta-spin' : ''} />
                        <span>{isTestingWa ? 'Testing...' : 'Test Connection'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {isLoading ? (
                  <div className="fb-account-strip is-solo">
                    <div className="fb-account-identity">
                      <Skeleton width="36px" height="36px" borderRadius="9px" />
                      <div className="fb-account-meta">
                        <Skeleton width="135px" height="15px" borderRadius="4px" />
                        <Skeleton width="170px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                      </div>
                    </div>
                    <Skeleton width="118px" height="32px" borderRadius="8px" />
                  </div>
                ) : waIsConnected ? (
                  <div className="fb-account-strip is-solo">
                    <div className="fb-account-identity">
                      <div className="fb-brand-tile">
                        <MessageCircle size={18} color="var(--ink-heading)" />
                      </div>
                      <div className="fb-account-meta">
                        <span className="fb-account-name">{waAccountName || 'WhatsApp Business'}</span>
                        <span className="fb-account-sub">
                          {waDisplayNumber || 'Connected via WhatsApp Cloud API'}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="fb-btn-secondary fb-btn-sm"
                      onClick={handleConnectWithWhatsApp}
                      disabled={isConnectingWa}
                    >
                      <Layers size={13} />
                      <span>{isConnectingWa ? 'Connecting...' : 'Switch Number'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="fb-account-strip is-solo">
                    <div className="fb-account-identity">
                      <div className="fb-brand-tile is-muted">
                        <MessageCircle size={18} color="var(--ink-subtle)" />
                      </div>
                      <div className="fb-account-meta">
                        <span className="fb-account-name">Connect with WhatsApp</span>
                        <span className="fb-account-sub">
                          Sync approved templates and send automated WhatsApp messages.
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="fb-btn-primary"
                      onClick={handleConnectWithWhatsApp}
                      disabled={isConnectingWa}
                    >
                      {isConnectingWa ? 'Connecting...' : 'Connect WhatsApp'}
                    </button>
                  </div>
                )}
              </div>

              {/* Section 2: Approved Message Templates (Morphs smoothly when disconnected) */}
              <MorphCollapse isOpen={isLoading || waIsConnected} collapseMarginTop={24}>
                <div className="fb-morph-collapse-inner">
                  <div className="fb-panel">
                    <div className={`fb-panel-head${!isLoading ? ' fb-panel-head--flush' : ''}`}>
                      <div className="fb-panel-head-left">
                        <span className="fb-panel-title">Approved Message Templates</span>
                        {isLoading ? (
                          <Skeleton width="22px" height="20px" borderRadius="6px" />
                        ) : (
                          <span className="fb-panel-count">{waTemplates.length}</span>
                        )}
                      </div>

                      {isLoading ? (
                        <div className="fb-panel-head-actions">
                          <Skeleton width="88px" height="24px" borderRadius="6px" />
                          <Skeleton width="114px" height="32px" borderRadius="8px" />
                        </div>
                      ) : (
                        <div className="fb-panel-head-actions fb-panel-head-actions--flush">
                          <button
                            type="button"
                            className="fb-head-cell"
                            onClick={handleOpenTestModal}
                            disabled={!waPhoneId.trim() || !waToken.trim()}
                          >
                            <Send size={12} />
                            <span>Test Message</span>
                          </button>

                          <button
                            type="button"
                            className="fb-head-cell fb-head-cell--primary"
                            onClick={handleSyncTemplates}
                            disabled={isSyncingWa || !waWabaId.trim() || !waToken.trim()}
                          >
                            <RefreshCw size={12} className={isSyncingWa ? 'meta-spin' : ''} />
                            <span>{isSyncingWa ? 'Syncing...' : 'Sync Templates'}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {(isLoading || !waIsConnected) ? (
                      <div className="fb-rows-list">
                        {[1, 2].map((i) => (
                          <div key={i} className="fb-row-wrap">
                            <div className="fb-form-row">
                              <div className="fb-account-identity">
                                <Skeleton width="34px" height="34px" borderRadius="8px" />
                                <div className="fb-account-meta">
                                  <Skeleton width={i === 1 ? '160px' : '195px'} height="14px" borderRadius="4px" />
                                  <Skeleton width="95px" height="12px" borderRadius="3px" style={{ marginTop: 4 }} />
                                </div>
                              </div>
                              <div className="fb-form-actions">
                                <Skeleton width="76px" height="22px" borderRadius="6px" />
                                <Skeleton width="32px" height="32px" borderRadius="8px" />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : waTemplates.length === 0 ? (
                      <div className="fb-empty-state">
                        <MessageCircle size={22} color="var(--ink-subtle)" />
                        <p className="fb-empty-text">
                          No message templates synced yet. Click Sync Templates to fetch your approved WhatsApp templates.
                        </p>
                        <button
                          type="button"
                          className="fb-btn-secondary fb-btn-sm"
                          onClick={handleSyncTemplates}
                          disabled={isSyncingWa || !waWabaId.trim() || !waToken.trim()}
                        >
                          <RefreshCw size={13} className={isSyncingWa ? 'meta-spin' : ''} />
                          <span>Sync Templates</span>
                        </button>
                      </div>
                    ) : (
                      <div className="fb-rows-list">
                        {waTemplates.map((tmpl) => {
                          const rawStatus = (tmpl.status || 'APPROVED').toUpperCase();
                          const statusKey = rawStatus.toLowerCase();
                          const pillClass =
                            statusKey === 'approved'
                              ? 'is-connected'
                              : statusKey === 'rejected'
                              ? 'is-expired'
                              : 'is-pending';
                          return (
                            <div key={tmpl.id || tmpl.name} className="fb-row-wrap">
                              <div className="fb-form-row">
                                <div className="fb-account-identity">
                                  <div className="fb-doc-tile">
                                    <MessageCircle size={15} color="var(--ink-secondary)" />
                                  </div>
                                  <div className="fb-account-meta">
                                    <span className="fb-form-name">{tmpl.name}</span>
                                    {(tmpl.category || tmpl.language) && (
                                      <span className="fb-form-id">
                                        {[tmpl.category?.toLowerCase(), tmpl.language].filter(Boolean).join(' · ')}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="fb-form-actions">
                                  <span className={`fb-status-pill ${pillClass}`}>
                                    {statusKey === 'approved'
                                      ? 'Approved'
                                      : statusKey === 'rejected'
                                      ? 'Rejected'
                                      : 'Pending'}
                                  </span>
                                  <button
                                    type="button"
                                    className="fb-btn-icon-view"
                                    onClick={() => setPreviewingWaTemplate(tmpl)}
                                    data-tooltip="View template"
                                    data-tooltip-pos="right-edge"
                                    aria-label={`View ${tmpl.name}`}
                                  >
                                    <Eye size={15} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </MorphCollapse>
            </div>
          </>
        )}

        {/* Email Integration Channel Content (persisted once visited for instant switching) */}
        {visitedChannels.email && (
          <div style={{ display: activeChannel === 'email' ? 'block' : 'none', width: '100%' }}>
            <EmailIntegrationView currentUser={currentUser} tourDemoData={tourDemoData} />
          </div>
        )}

        {/* Website Forms Channel Content (persisted once visited for instant switching) */}
        {visitedChannels.website && (
          <div style={{ display: activeChannel === 'website' ? 'block' : 'none', width: '100%' }}>
            <WebsiteFormsView currentUser={currentUser} />
          </div>
        )}

        {/* Google Sheets Channel Content (persisted once visited for instant switching) */}
        {visitedChannels.sheets && (
          <div style={{ display: activeChannel === 'sheets' ? 'block' : 'none', width: '100%' }}>
            <GoogleSheetsIntegrationView currentUser={currentUser} isTourDemo={isTourDemo} />
          </div>
        )}

        {/* Website Pixel Channel Content (persisted once visited for instant switching) */}
        {visitedChannels.pixel && (
          <div style={{ display: activeChannel === 'pixel' ? 'block' : 'none', width: '100%' }}>
            <WebsitePixelView />
          </div>
        )}

        {/* End of Main Content */}
          </div>
        </div>
      </div>

      {/* Asset Selection Modal */}
      {isModalOpen && createPortal(
        <div className="meta-modal-backdrop" onClick={() => !isSubmittingSelection && setIsModalOpen(false)}>
          <div className="meta-modal" onClick={e => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div>
                <h3 className="meta-modal-title">Select Facebook Assets</h3>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => !isSubmittingSelection && setIsModalOpen(false)}
                disabled={isSubmittingSelection}
              >
                <X size={18} />
              </button>
            </div>

            <div className="meta-modal-body">
              {/* Select Page Custom Dropdown */}
              <div className="meta-modal-field">
                <label className="meta-modal-label">Facebook Page</label>
                <CustomDropdown
                  value={selectedPageId}
                  onChange={handleSelectPageChange}
                  options={discoveredPages.map(page => ({
                    value: page.id,
                    label: page.name,
                    badge: page.formCount > 0 ? (
                      <span className="meta-forms-badge-pill">
                        {page.formCount} form{page.formCount > 1 ? 's' : ''}
                      </span>
                    ) : page.formError ? (
                      <span
                        className="meta-zero-forms-badge"
                        style={{
                          color: 'var(--status-warning-text, #92400e)',
                          background: 'var(--status-warning-bg, #fffbeb)',
                          borderColor: 'var(--status-warning-border, #fde68a)'
                        }}
                      >
                        Access needed
                      </span>
                    ) : (
                      <span className="meta-zero-forms-badge">0 forms</span>
                    )
                  }))}
                  searchable={true}
                  searchPlaceholder="Search 25+ Facebook Pages..."
                  placeholder="Select a Facebook Page..."
                />
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--ink-muted)',
                    marginTop: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexWrap: 'wrap'
                  }}
                >
                  <span>Missing a Facebook Page?</span>
                  <button
                    type="button"
                    onClick={() => handleConnectWithFacebook({ rerequest: true })}
                    disabled={isConnectingFb || isSubmittingSelection}
                    style={{
                      color: 'var(--brand-meta)',
                      fontWeight: 500,
                      fontSize: '12px',
                      cursor: isConnectingFb || isSubmittingSelection ? 'not-allowed' : 'pointer',
                      opacity: isConnectingFb || isSubmittingSelection ? 0.6 : 1,
                      background: 'none',
                      border: 'none',
                      padding: 0
                    }}
                  >
                    {isConnectingFb ? 'Reconnecting...' : 'Edit Facebook Page access'}
                  </button>
                </div>
              </div>

              {/* Select Ad Account Custom Dropdown */}
              <div className="meta-modal-field">
                <label className="meta-modal-label">Ad Account (for Budget & Spend Tracking)</label>
                <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginBottom: '6px' }}>
                  Select the account where you fund your ad campaigns. Your Facebook Page forms are imported below.
                </div>
                <CustomDropdown
                  value={selectedAdAccountId}
                  onChange={handleSelectAdAccountChange}
                  options={[
                    { value: '', label: '-- No Ad Account (Organic / Manual) --' },
                    ...discoveredAdAccounts.map(acc => ({
                      value: acc.account_id || acc.id,
                      label: acc.name,
                      sublabel: `(${acc.account_id || acc.id})`
                    }))
                  ]}
                  searchable={true}
                  searchPlaceholder="Search Ad Accounts..."
                  placeholder="Select an Ad Account..."
                />
              </div>

              {/* Discovered Lead Forms */}
              <div className="meta-modal-field">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '2px' }}>
                  <label className="meta-modal-label">
                    Lead Forms to Import ({selectedFormIds.length}/{discoveredForms.length})
                  </label>
                  {discoveredForms.length > 0 && (
                    <label style={{ fontSize: '12px', color: 'var(--brand-meta)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 500 }}>
                      <input
                        type="checkbox"
                        checked={selectedFormIds.length === discoveredForms.length && discoveredForms.length > 0}
                        onChange={handleSelectAllForms}
                        style={{ cursor: 'pointer', accentColor: 'var(--brand-meta)' }}
                      />
                      Select All
                    </label>
                  )}
                </div>

                {isLoadingForms ? (
                  <div style={{ padding: '20px', textAlign: 'center', fontSize: '12px', color: 'var(--ink-muted)' }}>
                    <RefreshCw size={14} className="meta-spin" style={{ display: 'inline', marginRight: '6px' }} />
                    Loading lead forms from Facebook...
                  </div>
                ) : discoveredForms.length === 0 ? (
                  pageFormsErrorCache[selectedPageId] ? (
                    <div
                      style={{
                        padding: '14px 16px',
                        fontSize: '12px',
                        lineHeight: 1.5,
                        color: 'var(--status-warning-text, #92400e)',
                        background: 'var(--status-warning-bg, #fffbeb)',
                        borderRadius: '8px',
                        border: '1px solid var(--status-warning-border, #fde68a)'
                      }}
                    >
                      <div style={{ fontWeight: 600, marginBottom: '4px' }}>
                        Meta blocked reading lead forms for this Page
                      </div>
                      <div style={{ marginBottom: '6px' }}>{pageFormsErrorCache[selectedPageId]}</div>
                      <div style={{ color: 'var(--ink-secondary)' }}>
                        Check that your account has <strong>Full Control</strong> and <strong>Leads Access</strong> assigned for this Page in Meta Business Settings.
                      </div>
                    </div>
                  ) : (
                    <div style={{ padding: '18px', textAlign: 'center', fontSize: '12px', color: 'var(--ink-muted)', background: 'var(--surface-subtle)', borderRadius: '8px', border: '1px dashed var(--border-strong)' }}>
                      No lead forms found on this Page. You can still connect and create forms later in Meta Ads Manager.
                    </div>
                  )
                ) : (
                  <div className="meta-modal-forms-box">
                    {discoveredForms.map(form => {
                      const isChecked = selectedFormIds.includes(form.id);
                      return (
                        <label key={form.id} className={`meta-modal-form-item ${isChecked ? 'checked' : ''}`}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleFormCheck(form.id)}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--ink-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {form.name || `Form ${form.id}`}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span>ID: {form.id}</span>
                              {form.status && (
                                <span className="meta-status-pill">
                                  {form.status}
                                </span>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {fbConnectError && (
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--status-danger-text, #dc2626)',
                    background: 'var(--status-danger-bg, #fef2f2)',
                    border: '1px solid var(--status-danger-border, #fecaca)',
                    borderRadius: '8px',
                    padding: '9px 12px'
                  }}
                >
                  {fbConnectError}
                </div>
              )}
            </div>

            <div className="meta-modal-footer">
              <button
                type="button"
                className="meta-modal-btn-cancel"
                onClick={() => setIsModalOpen(false)}
                disabled={isSubmittingSelection}
              >
                Cancel
              </button>
              <button
                type="button"
                className="meta-modal-btn-confirm"
                onClick={handleConfirmAssetSelection}
                disabled={isSubmittingSelection || !selectedPageId || (discoveredForms.length > 0 && selectedFormIds.length === 0)}
              >
                {isSubmittingSelection
                  ? 'Connecting Selected Page...'
                  : selectedFormIds.length > 0
                    ? `Connect (${selectedFormIds.length} Form${selectedFormIds.length > 1 ? 's' : ''})`
                    : 'Select at least 1 Form'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* WhatsApp Multi-Account Asset Selection Modal */}
      {isWaAssetModalOpen && createPortal(
        <div className="meta-modal-backdrop" onClick={() => setIsWaAssetModalOpen(false)}>
          <div className="meta-modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <MessageCircle size={18} color="var(--brand-wa)" />
                <h3 className="meta-modal-title">Select WhatsApp Number</h3>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => setIsWaAssetModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="meta-modal-body">
              <p style={{ fontSize: '13px', color: 'var(--ink-muted)', marginBottom: '14px', lineHeight: 1.4 }}>
                We discovered multiple WhatsApp Business numbers on your Meta account. Select the phone number to connect to this CRM:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '55vh', overflowY: 'auto' }}>
                {discoveredWaAccounts.map((acc) => {
                  const key = `${acc.wabaId}:::${acc.phoneId}`;
                  const isSelected = selectedWaAccountKey === key;
                  const isCurrent = acc.phoneId === waPhoneId;
                  return (
                    <label
                      key={key}
                      className={`meta-modal-form-item ${isSelected ? 'checked' : ''}`}
                      onClick={() => setSelectedWaAccountKey(key)}
                      style={{ cursor: 'pointer' }}
                    >
                      <input
                        type="radio"
                        name="wa-account-choice"
                        checked={isSelected}
                        onChange={() => setSelectedWaAccountKey(key)}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--ink-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span>{acc.verifiedName || acc.wabaName || 'WhatsApp Number'}</span>
                          {isCurrent && (
                            <span style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', padding: '2px 6px', borderRadius: '999px', background: 'var(--surface-chip)', color: 'var(--ink-secondary)' }}>
                              Current
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span>Phone: {acc.displayNumber}</span>
                          <span>•</span>
                          <span>WABA ID: {acc.wabaId}</span>
                          {acc.status && acc.status !== 'VERIFIED' && (
                            <>
                              <span>•</span>
                              <span style={{ color: 'var(--status-warning-accent)' }}>{acc.status}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="meta-modal-footer">
              <button
                type="button"
                className="meta-modal-btn-cancel"
                onClick={() => setIsWaAssetModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="meta-modal-btn-confirm"
                disabled={!selectedWaAccountKey}
                onClick={() => {
                  const chosen = discoveredWaAccounts.find(
                    a => `${a.wabaId}:::${a.phoneId}` === selectedWaAccountKey
                  );
                  if (chosen) finalizeWhatsAppConnection(chosen, tempWaToken);
                }}
                style={{
                  backgroundColor: selectedWaAccountKey ? 'var(--brand-wa)' : 'var(--border-strong)',
                  borderColor: selectedWaAccountKey ? 'var(--brand-wa)' : 'var(--border-strong)',
                  cursor: selectedWaAccountKey ? 'pointer' : 'not-allowed'
                }}
              >
                Connect Selected Number
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* WhatsApp Live Test Message Modal */}
      {isTestModalOpen && createPortal(
        <div className="meta-modal-backdrop" onClick={() => !isSendingTest && setIsTestModalOpen(false)}>
          <div className="meta-modal meta-test-modal" onClick={e => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MessageCircle size={20} color="var(--status-wa-accent)" />
                  <h3 className="meta-modal-title">Send WhatsApp Test Message</h3>
                </div>
                <p className="meta-modal-subtitle" style={{ marginTop: '4px' }}>
                  Send a live test message to verify delivery, phone formatting, and template placeholders.
                </p>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => !isSendingTest && setIsTestModalOpen(false)}
                disabled={isSendingTest}
              >
                <X size={18} />
              </button>
            </div>

            <div className="meta-modal-body">
              {testModalFeedback && (
                <div className={`meta-sync-banner ${testModalFeedback.type === 'error' ? 'error' : 'success'}`} style={{ margin: 0 }}>
                  {testModalFeedback.type === 'error' ? (
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  ) : (
                    <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                  )}
                  <div style={{ flex: 1, fontSize: '13px' }}>{testModalFeedback.text}</div>
                </div>
              )}

              {approvedWaTemplates.length === 0 ? (
                <div className="meta-sync-banner error" style={{ margin: 0 }}>
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <div style={{ flex: 1, fontSize: '13px', lineHeight: 1.5 }}>
                    No approved WhatsApp templates found on this WABA. Create or approve a template in Meta, then click <strong>Sync Templates</strong> before sending a test message.
                  </div>
                </div>
              ) : (
                <>
                  <div className="meta-modal-field">
                    <label className="meta-modal-label">Template</label>
                    <CustomDropdown
                      value={testTemplateName}
                      onChange={setTestTemplateName}
                      searchable={true}
                      searchPlaceholder="Search approved templates..."
                      options={approvedWaTemplates.map(t => ({
                        value: t.name,
                        label: t.name,
                        sublabel: t.language || ''
                      }))}
                    />
                  </div>

                  <div className="meta-modal-field">
                    <label className="meta-modal-label">
                      Lead Name <span style={{ fontWeight: 400, color: 'var(--ink-muted)' }}>(for <code>&#123;&#123;1&#125;&#125;</code> placeholder)</span>
                    </label>
                    <input
                      type="text"
                      className="meta-wa-input"
                      placeholder={currentUser?.name || 'Enter name...'}
                      value={testLeadName}
                      onChange={e => setTestLeadName(e.target.value)}
                    />
                  </div>

                  {/* Live WhatsApp Template Preview */}
                  {(() => {
                    const currentTemplate = waTemplates.find(t => t.name === testTemplateName);
                    if (!currentTemplate || !currentTemplate.bodyText) return null;
                    const previewBody = currentTemplate.bodyText.replace(/\{\{1\}\}/g, testLeadName.trim() || currentUser?.name || 'John Doe');
                    return (
                      <div className="meta-wa-template-preview-bubble">
                        <div className="meta-wa-bubble-label">
                          <MessageCircle size={13} color="var(--status-success-text-dark)" />
                          Template Preview
                        </div>
                        <div className="meta-wa-bubble-text">{previewBody}</div>
                      </div>
                    );
                  })()}

                  <div className="meta-modal-field">
                    <label className="meta-modal-label">
                      Recipient Phone Number <span style={{ color: 'var(--status-danger-solid)' }}>*</span>
                    </label>
                    <input
                      type="text"
                      className="meta-wa-input"
                      placeholder="e.g. 919876543210 or +91 98765 43210"
                      value={testRecipientPhone}
                      onChange={e => setTestRecipientPhone(e.target.value)}
                    />
                    <span className="meta-wa-hint">Include country code (e.g. 91 for India, 1 for US) with no symbols.</span>
                  </div>
                </>
              )}
            </div>

            <div className="meta-modal-footer">
              <button
                type="button"
                className="meta-modal-btn-cancel"
                onClick={() => setIsTestModalOpen(false)}
                disabled={isSendingTest}
              >
                Close
              </button>
              {approvedWaTemplates.length > 0 && (
                <button
                  type="button"
                  className="btn-send-wa-test"
                  onClick={handleSendTestMessage}
                  disabled={isSendingTest || !testRecipientPhone.trim() || !testTemplateName.trim()}
                >
                  {isSendingTest ? (
                    <>
                      <RefreshCw size={15} className="meta-spin" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send size={15} />
                      Send Test Message
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* WhatsApp Template Message Preview Modal */}
      {previewingWaTemplate && createPortal(
        <div className="meta-modal-backdrop" onClick={() => setPreviewingWaTemplate(null)}>
          <div className="meta-modal" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header">
              <div>
                <h3 className="meta-modal-title">{previewingWaTemplate.name}</h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                  {previewingWaTemplate.category && (
                    <span className="meta-id-tag" style={{ textTransform: 'lowercase' }}>{previewingWaTemplate.category}</span>
                  )}
                  {previewingWaTemplate.language && (
                    <span className="meta-id-tag">{previewingWaTemplate.language}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={() => setPreviewingWaTemplate(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="meta-modal-body" style={{ padding: '20px' }}>
              <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '8px' }}>
                Template Content
              </div>
              <div style={{ background: 'var(--surface-subtle)', border: '1px solid var(--border-default)', borderRadius: '8px', padding: '14px', fontSize: '13px', lineHeight: 1.6, color: 'var(--ink-primary)', whiteSpace: 'pre-wrap' }}>
                {previewingWaTemplate.bodyText || '(No body text defined for this template)'}
              </div>
            </div>

            <div className="meta-modal-footer" style={{ padding: '12px 20px', display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-faint)' }}>
              <button
                type="button"
                className="btn-meta-clean"
                onClick={() => setPreviewingWaTemplate(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Meta Lead Form Date-Range Import Modal */}
      {importModalForm && createPortal(
        <div className="meta-modal-backdrop" onClick={handleCloseFormImportModal}>
          <div className="meta-modal fb-import-modal" onClick={(e) => e.stopPropagation()}>
            <div className="meta-modal-header fb-import-modal-head">
              <div className="fb-import-modal-title-wrap">
                <h3 className="meta-modal-title">Import Leads</h3>
                <p className="meta-modal-subtitle">
                  {importModalForm.form_name || `Form ${importModalForm.form_id}`}
                </p>
              </div>
              <button
                type="button"
                className="meta-modal-close-btn"
                onClick={handleCloseFormImportModal}
                disabled={isFetchingFormLeads || isExecutingFormImport}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="meta-modal-body">
              {formImportError && (
                <div className="meta-sync-banner error" style={{ margin: 0, alignItems: 'center' }}>
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>{formImportError}</div>
                </div>
              )}

              {formImportResult ? (
                <div className="fb-import-result-box">
                  <CheckCircle2 size={18} color="var(--status-success-text-dark)" style={{ flexShrink: 0, marginTop: 1 }} />
                  <div className="fb-import-result-copy">
                    <span className="fb-import-result-title">Import Complete</span>
                    <span className="fb-import-result-desc">
                      Imported {formImportResult.imported} new {formImportResult.imported === 1 ? 'lead' : 'leads'}
                      {formImportResult.enriched > 0
                        ? `, enriched ${formImportResult.enriched} existing ${formImportResult.enriched === 1 ? 'lead' : 'leads'}`
                        : ''}
                      {formImportResult.skippedDuplicates > 0
                        ? `, skipped ${formImportResult.skippedDuplicates} ${formImportResult.skippedDuplicates === 1 ? 'duplicate' : 'duplicates'}`
                        : ''}.
                    </span>
                  </div>
                </div>
              ) : formImportAnalysis && formImportAnalysis.rows.length > 0 ? (
                <>
                  <div className="fb-panel fb-import-table-card">
                    <div className="fb-panel-head fb-import-preview-head">
                      <div className="fb-panel-head-left">
                        <span className="fb-panel-title">Fetched Leads</span>
                        <span className="fb-panel-count">{formImportAnalysis.stats.total}</span>
                      </div>
                      <span className="fb-import-summary-inline">
                        {[
                          formImportAnalysis.stats.ready > 0 ? `${formImportAnalysis.stats.ready} new` : null,
                          formImportAnalysis.stats.enrich > 0 ? `${formImportAnalysis.stats.enrich} enrich` : null,
                          formImportAnalysis.stats.duplicate > 0 ? `${formImportAnalysis.stats.duplicate} skipped` : null
                        ]
                          .filter(Boolean)
                          .join(' · ') || '0 leads'}
                      </span>
                    </div>

                    <div className="fb-import-table-scroll">
                      <table className="fb-import-table">
                        <thead>
                          <tr>
                            <th>Lead</th>
                            <th>Contact</th>
                            <th>Date</th>
                            <th style={{ textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {formImportAnalysis.rows.map((row) => (
                            <tr key={row.leadgenId || row.rowNum}>
                              <td>
                                <div className="fb-import-cell-name">{row.name}</div>
                                {row.campaignName && (
                                  <div className="fb-import-cell-sub">{row.campaignName}</div>
                                )}
                              </td>
                              <td>
                                <div className="fb-import-cell-contact">{row.phone || row.email || '—'}</div>
                                {row.phone && row.email && (
                                  <div className="fb-import-cell-sub">{row.email}</div>
                                )}
                              </td>
                              <td className="fb-import-cell-date">{row.date}</td>
                              <td style={{ textAlign: 'right' }}>
                                <span className={`fb-import-row-badge is-${row.status}`} title={row.reason}>
                                  {row.status === 'ready'
                                    ? 'New'
                                    : row.status === 'enrich'
                                      ? 'Enrich'
                                      : 'Skip'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {isExecutingFormImport && (
                    <div className="fb-import-progress-wrap">
                      <div className="fb-import-progress-track">
                        <div
                          className="fb-import-progress-fill"
                          style={{ width: `${formImportProgress}%` }}
                        />
                      </div>
                      <span className="fb-import-progress-text">Importing... {formImportProgress}%</span>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {formImportAnalysis && formImportAnalysis.rows.length === 0 && (
                    <div className="meta-sync-banner info" style={{ margin: 0, alignItems: 'center' }}>
                      <AlertCircle size={15} style={{ flexShrink: 0 }} />
                      <div style={{ flex: 1 }}>
                        {formImportMetaInfo?.totalSeen > 0
                          ? `No leads found between ${importSinceDate} and ${importUntilDate} (${formImportMetaInfo.totalSeen} found on Meta; latest is from ${String(formImportMetaInfo.latestCreatedTime || '').slice(0, 10)}).`
                          : formImportMetaInfo?.leadsCount === 0
                            ? 'Meta Graph API returned 0 total leads on this form (leads older than 90 days are purged by Meta).'
                            : `No leads found between ${importSinceDate} and ${importUntilDate}.`}
                      </div>
                    </div>
                  )}

                  {/* Date Range Card */}
                  <div className="fb-panel fb-import-section-card">
                    <div className="fb-panel-head fb-import-card-head">
                      <span className="fb-panel-title">Date Range</span>
                      <div className="fb-import-presets">
                        {[
                          { key: 'today', label: 'Today' },
                          { key: '7d', label: '7 days' },
                          { key: '30d', label: '30 days' },
                          { key: 'month', label: 'This month' }
                        ].map((preset) => (
                          <button
                            key={preset.key}
                            type="button"
                            className={`fb-import-preset-btn ${importDatePreset === preset.key ? 'active' : ''}`}
                            onClick={() => handleSelectImportPreset(preset.key)}
                            disabled={isFetchingFormLeads || isExecutingFormImport}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="fb-import-date-row">
                      <div className="fb-import-date-cell">
                        <span className="fb-import-cell-label">From</span>
                        <input
                          type="date"
                          className="fb-input fb-import-date-input"
                          value={importSinceDate}
                          max={importUntilDate || undefined}
                          onChange={(e) => handleCustomImportDateChange('since', e.target.value)}
                          disabled={isFetchingFormLeads || isExecutingFormImport}
                          aria-label="From date"
                        />
                      </div>
                      <div className="fb-import-date-cell">
                        <span className="fb-import-cell-label">To</span>
                        <input
                          type="date"
                          className="fb-input fb-import-date-input"
                          value={importUntilDate}
                          min={importSinceDate || undefined}
                          onChange={(e) => handleCustomImportDateChange('until', e.target.value)}
                          disabled={isFetchingFormLeads || isExecutingFormImport}
                          aria-label="To date"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Duplicate Handling Card */}
                  <div className="fb-panel fb-import-section-card" role="radiogroup" aria-label="Duplicate handling">
                    <div className="fb-panel-head fb-import-card-head">
                      <span className="fb-panel-title">Duplicate Handling</span>
                    </div>
                    {[
                      {
                        value: 'enrich',
                        title: 'Enrich duplicate leads',
                        desc: 'Fill empty fields on existing matched CRM leads.'
                      },
                      {
                        value: 'skip',
                        title: 'Skip duplicate leads',
                        desc: 'Ignore leads matching existing Meta ID, phone, or email.'
                      },
                      {
                        value: 'import_all',
                        title: 'Import all leads',
                        desc: 'Create leads for every submission without duplicate checks.'
                      }
                    ].map((opt) => {
                      const isSelected = importDuplicateMode === opt.value;
                      return (
                        <label
                          key={opt.value}
                          className={`fb-import-option-row is-radio ${isSelected ? 'is-selected' : ''}`}
                        >
                          <div className="fb-setting-info">
                            <span className="fb-setting-title">{opt.title}</span>
                            <span className="fb-setting-desc">{opt.desc}</span>
                          </div>
                          <input
                            type="radio"
                            name="fb-import-duplicate-mode"
                            value={opt.value}
                            checked={isSelected}
                            onChange={() => setImportDuplicateMode(opt.value)}
                            disabled={isFetchingFormLeads || isExecutingFormImport}
                            className="fb-import-radio-native"
                          />
                          <span className={`fb-import-radio-dot ${isSelected ? 'is-selected' : ''}`} aria-hidden="true" />
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className={`meta-modal-footer fb-import-modal-foot ${formImportAnalysis && formImportAnalysis.rows.length > 0 && !formImportResult ? 'has-back' : ''}`}>
              {formImportResult ? (
                <button
                  type="button"
                  className="fb-btn-primary fb-btn-sm"
                  onClick={handleCloseFormImportModal}
                >
                  Done
                </button>
              ) : (
                <>
                  {formImportAnalysis && formImportAnalysis.rows.length > 0 && (
                    <button
                      type="button"
                      className="fb-btn-secondary fb-btn-sm"
                      onClick={() => {
                        setFormImportRawLeads(null);
                        setFormImportMetaInfo(null);
                        setFormImportError('');
                      }}
                      disabled={isExecutingFormImport}
                    >
                      <ArrowLeft size={13} />
                      <span>Back</span>
                    </button>
                  )}
                  <div className="fb-import-foot-right">
                    <button
                      type="button"
                      className="fb-btn-secondary fb-btn-sm"
                      onClick={handleCloseFormImportModal}
                      disabled={isFetchingFormLeads || isExecutingFormImport}
                    >
                      Cancel
                    </button>
                    {!formImportAnalysis || formImportAnalysis.rows.length === 0 ? (
                      <button
                        type="button"
                        className="fb-btn-primary fb-btn-sm"
                        onClick={handleFetchFormLeadsForRange}
                        disabled={isFetchingFormLeads || !importSinceDate || !importUntilDate}
                      >
                        {isFetchingFormLeads ? (
                          <>
                            <RefreshCw size={13} className="meta-loading-spinner" />
                            <span>Fetching Leads...</span>
                          </>
                        ) : (
                          <>
                            <Download size={13} />
                            <span>Fetch Leads</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="fb-btn-primary fb-btn-sm"
                        onClick={handleExecuteFormLeadsImport}
                        disabled={
                          isExecutingFormImport ||
                          formImportAnalysis.stats.ready + formImportAnalysis.stats.enrich === 0
                        }
                      >
                        {isExecutingFormImport ? (
                          <>
                            <RefreshCw size={13} className="meta-loading-spinner" />
                            <span>Importing...</span>
                          </>
                        ) : (
                          <>
                            <Download size={13} />
                            <span>
                              {formImportAnalysis.stats.ready + formImportAnalysis.stats.enrich > 0
                                ? `Import ${formImportAnalysis.stats.ready + formImportAnalysis.stats.enrich} Lead${formImportAnalysis.stats.ready + formImportAnalysis.stats.enrich === 1 ? '' : 's'}`
                                : 'Nothing to Import'}
                            </span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
