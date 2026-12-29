import { memo, useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, Plus, X, Phone, Mail, Trash2, AlertCircle, MessageSquare, MapPin, Calendar, ChevronDown, ChevronRight, Check, User, Copy, Clock, UploadCloud, Ghost, Activity, ArrowRight, ArrowDownLeft, ArrowUpRight, UserCheck, CalendarClock, RotateCcw, Download, GitFork, FolderInput, Menu, Compass, Loader2, Share2, Send, Video, Maximize2, Minimize2, Flame } from 'lucide-react';
import { getHotLeadSettings } from '../lib/hotLeadSettings';
import { getGeneralSettings } from '../lib/generalSettings';
import { isReducedMotionActive } from '../lib/motionSettings';
import {
  doesPipelineTrackRevenue,
  formatMoneyCompact,
  formatMoney,
  getLeadDisplayValue,
  getRepIncentivePercent,
  isMissingRevenueSchemaError,
  isPipelineStageWon,
  resolveLeadOwnerUser
} from '../lib/revenue';
import { getActiveCompany } from '../lib/tenant';
import LeadInlineAiPrep from './LeadInlineAiPrep';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId, readTenantCache, writeTenantCache, readTenantString, writeTenantString } from '../lib/tenant';
import { hasPermission, getLeadScope, getFollowUpScope, canDeleteFollowUp, isLeadAssignedToUser, isUserAssignedToPipeline, isUserInSalesLeaderboard } from '../lib/permissions';
import { recordActivity, fetchLeadActivities } from '../lib/activities';
import { fetchFollowUps, getStoredFollowUps, getFollowUpUrgency, formatFollowUpTime, formatFollowUpLateLabel, toLocalDateTimeInput, createFollowUp, completeFollowUp, reopenFollowUp, rescheduleFollowUp, deleteFollowUp } from '../lib/followups';
import { addNotification } from '../lib/notifications';
import { sendWhatsAppMessage } from '../lib/whatsapp';
import { sendEmailViaResend, fetchEmailTemplates } from '../lib/email';
import { sendMetaCapiEvent } from '../lib/metaCapi';
import { getLeadReassignmentChain } from '../lib/leadReassignment';
import { archiveLeadsToRecycleBin } from '../lib/recycleBin';
import ScheduleFollowUpModal from './common/ScheduleFollowUpModal';
import CustomSelect from './common/CustomSelect';
import CustomDateTimePicker from './common/CustomDateTimePicker';
import LeadDetailsModal from './common/LeadDetailsModal';
import Skeleton from './common/Skeleton';
import ExportReportModal from './ExportReportModal';
import {
  getPipelineFields,
  getLeadFieldValue,
  resolveLeadEmail,
  resolveLeadPhone
} from '../lib/pipelineFields';
import { haptic } from '../lib/haptics';
import { registerBackHandler } from '../lib/backButton';
import '../styles/leads.css';



const getInitials = (name) => {
  if (!name) return 'L';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const formatDate = (dateStr) => {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  }
  return dateStr;
};

const formatTime = (dateStr) => {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
};

const formatActivityTimestamp = (dateStr) => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) {
    const match = String(dateStr).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (match) {
      const parsed = new Date(`${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}T00:00:00`);
      if (!isNaN(parsed.getTime())) {
        return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
    return dateStr;
  }

  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

  if (isToday) {
    return `Today, ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();

  if (isYesterday) {
    return `Yesterday, ${timeStr}`;
  }

  const dateStrFormatted = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${dateStrFormatted}, ${timeStr}`;
};

const formatPhoneNumber = (phone) => {
  if (!phone) return '';
  const trimmed = phone.trim();

  // If already has space after country code (e.g. "+91 9700087502"), return as is
  if (/^\+\d{1,4}\s/.test(trimmed)) {
    return trimmed;
  }

  // +91 (India)
  if (trimmed.startsWith('+91')) {
    return `+91 ${trimmed.slice(3).trim()}`;
  }

  // Generic international with + (e.g. +1, +44, +971)
  const match = trimmed.match(/^(\+\d{1,3})(\d+)$/);
  if (match) {
    return `${match[1]} ${match[2]}`;
  }

  // 12-digit Indian number without + (e.g. 919700087502)
  if (/^91\d{10}$/.test(trimmed)) {
    return `+91 ${trimmed.slice(2)}`;
  }

  return trimmed;
};

const LEADS_PAGE_SIZE = 25;

const escapePostgrestQuoted = (val) => String(val ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const escapeIlikeExact = (val) => String(val ?? '').replace(/[%_]/g, '\\$&');
const sanitizeSearchTerm = (val) => String(val ?? '').trim().replace(/[(),\"*]/g, ' ').replace(/[%_]/g, '\\$&').trim();

const buildLeadSearchOrClause = (rawSearch) => {
  const clean = sanitizeSearchTerm(rawSearch);
  if (!clean) return '';

  const clauses = new Set([
    `name.ilike.%${clean}%`,
    `email.ilike.%${clean}%`,
    `phone.ilike.%${clean}%`,
    `city.ilike.%${clean}%`
  ]);

  const digits = String(rawSearch || '').replace(/\D/g, '');
  if (digits.length >= 4) {
    clauses.add(`phone.ilike.%${digits}%`);
    if (digits.length >= 10) {
      const last10 = digits.slice(-10);
      clauses.add(`phone.ilike.%${last10}%`);
      clauses.add(`phone.ilike.%${last10.slice(0, 5)}%${last10.slice(5)}%`);
    } else if (digits.length >= 6) {
      clauses.add(`phone.ilike.%${digits.slice(0, 3)}%${digits.slice(3)}%`);
    }
  }

  return Array.from(clauses).join(',');
};

const leadMatchesSearchQuery = (lead, rawSearch) => {
  const trimmed = String(rawSearch || '').trim();
  if (!trimmed) return true;
  const q = trimmed.toLowerCase();
  if ((lead?.name || '').toLowerCase().includes(q)) return true;
  if ((lead?.email || '').toLowerCase().includes(q)) return true;
  if ((lead?.city || '').toLowerCase().includes(q)) return true;
  if ((lead?.phone || '').toLowerCase().includes(q)) return true;

  const qDigits = trimmed.replace(/\D/g, '');
  if (qDigits.length >= 3) {
    const pDigits = String(lead?.phone || '').replace(/\D/g, '');
    if (pDigits.includes(qDigits)) return true;
    if (qDigits.length >= 10 && pDigits.endsWith(qDigits.slice(-10))) return true;
  }
  return false;
};

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const renderHighlightedText = (text, query) => {
  if (text === null || text === undefined || text === '') return text;
  const str = String(text);
  const trimmed = String(query || '').trim();
  if (!trimmed) return str;
  const parts = str.split(new RegExp(`(${escapeRegex(trimmed)})`, 'gi'));
  if (parts.length <= 1) return str;
  const lowerQ = trimmed.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerQ ? (
      <mark key={idx} className="lead-search-mark">{part}</mark>
    ) : (
      part
    )
  );
};

const renderHighlightedPhone = (formattedPhone, query) => {
  if (!formattedPhone) return formattedPhone;
  const str = String(formattedPhone);
  const trimmed = String(query || '').trim();
  if (!trimmed) return str;
  if (str.toLowerCase().includes(trimmed.toLowerCase())) {
    return renderHighlightedText(str, trimmed);
  }
  const qDigits = trimmed.replace(/\D/g, '');
  if (qDigits.length < 4) return str;
  const targetDigits = qDigits.length >= 10 ? qDigits.slice(-10) : qDigits;
  const digitIndices = [];
  let phoneDigits = '';
  for (let i = 0; i < str.length; i++) {
    if (/\d/.test(str[i])) {
      digitIndices.push(i);
      phoneDigits += str[i];
    }
  }
  const matchPos = phoneDigits.indexOf(targetDigits);
  if (matchPos === -1) return str;
  const startChar = digitIndices[matchPos];
  const endChar = digitIndices[matchPos + targetDigits.length - 1] + 1;
  return (
    <>
      {str.slice(0, startChar)}
      <mark className="lead-search-mark">{str.slice(startChar, endChar)}</mark>
      {str.slice(endChar)}
    </>
  );
};

const getDateFilterLabel = (dateFilter) => {
  switch (dateFilter) {
    case 'today': return 'Today';
    case 'yesterday': return 'Yesterday';
    case '7days': return 'Last 7 Days';
    case '30days': return 'Last 30 Days';
    case 'this_month': return 'This Month';
    case 'custom': return 'Custom Range';
    default: return '';
  }
};

const getAssigneeFilterTerms = (user) => {
  if (!user) return [];
  const raw = [
    user.name?.trim(),
    user.name?.trim().split(/\s+/)[0],
    user.email?.trim(),
    user.id ? String(user.id).trim() : ''
  ].filter(Boolean);
  const seen = new Set();
  return raw.filter((item) => {
    const key = item.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const resolveColumnBucketId = (stage, cols) => {
  if (!Array.isArray(cols) || cols.length === 0) return stage;
  if (cols.some((c) => c.id === stage)) return stage;
  const entryCol = cols.find((c) => c.is_entry);
  return entryCol ? entryCol.id : stage;
};

const getDateRangeBounds = (dateFilter, customStartDate, customEndDate) => {
  if (!dateFilter || dateFilter === 'all') return { startIso: null, endIso: null };
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (dateFilter === 'today') {
    return { startIso: startOfToday.toISOString(), endIso: null };
  }
  if (dateFilter === 'yesterday') {
    const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
    return { startIso: startOfYesterday.toISOString(), endIso: startOfToday.toISOString() };
  }
  if (dateFilter === '7days') {
    return { startIso: new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString(), endIso: null };
  }
  if (dateFilter === '30days') {
    return { startIso: new Date(startOfToday.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString(), endIso: null };
  }
  if (dateFilter === 'this_month') {
    return { startIso: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), endIso: null };
  }
  if (dateFilter === 'custom') {
    const start = customStartDate ? new Date(`${customStartDate}T00:00:00`) : null;
    const end = customEndDate ? new Date(`${customEndDate}T23:59:59.999`) : null;
    return {
      startIso: start && !isNaN(start.getTime()) ? start.toISOString() : null,
      endIso: end && !isNaN(end.getTime()) ? end.toISOString() : null
    };
  }
  return { startIso: null, endIso: null };
};

const hasReassignedFromMeta = (lead) =>
  Boolean(String(lead?.custom_fields?.reassigned_meta?.from_name || '').trim());

const REASSIGNED_EXCLUDE_OR =
  'custom_fields.is.null,custom_fields->reassigned_meta->>from_name.is.null,custom_fields->reassigned_meta->>from_name.eq.""';

const UNASSIGNED_ASSIGNEE_OR =
  'assigned_to.is.null,assigned_to.eq."",assigned_to.ilike."unassigned",assigned_to.ilike."none",assigned_to.ilike."unassigned pool"';

const buildColumnLeadsQuery = ({
  column,
  allColumns,
  companyId,
  pipelineType,
  activePipelineId,
  activePipeline,
  pipelineForms,
  canViewAllLeads,
  filterType,
  currentUser,
  selectedFilterUser,
  reassignedFromFilter,
  reassignedOwnerFilter,
  dateFilter,
  customStartDate,
  customEndDate,
  searchQuery
}) => {
  let query = supabase
    .from('leads')
    .select('*', { count: 'exact' })
    .eq('company_id', companyId);

  // Pipeline filter matching client-side filteredLeads semantics
  if (pipelineType === 'cold') {
    query = query.eq('pipeline_id', activePipelineId);
  } else if (activePipelineId) {
    const mappedFormsForActive = (pipelineForms || [])
      .filter((f) => f.pipeline_id === activePipelineId && f.form_id)
      .map((f) => `"${escapePostgrestQuoted(f.form_id)}"`);
    const quotedPipe = `"${escapePostgrestQuoted(activePipelineId)}"`;

    if (activePipeline?.is_default && pipelineType !== 'cold') {
      query = query.or(`pipeline_id.eq.${quotedPipe},pipeline_id.is.null`);
    } else if (mappedFormsForActive.length > 0) {
      query = query.or(
        `pipeline_id.eq.${quotedPipe},and(pipeline_id.is.null,form_id.in.(${mappedFormsForActive.join(',')}))`
      );
    } else {
      query = query.eq('pipeline_id', activePipelineId);
    }
  }

  // Stage filter per column (Entry column also captures null/unmapped stages)
  if (column.is_entry) {
    const otherIds = (allColumns || []).filter((c) => c.id !== column.id).map((c) => c.id);
    if (otherIds.length > 0) {
      const quotedCol = `"${escapePostgrestQuoted(column.id)}"`;
      const quotedOthers = otherIds.map((id) => `"${escapePostgrestQuoted(id)}"`).join(',');
      query = query.or(`stage.eq.${quotedCol},stage.is.null,stage.not.in.(${quotedOthers})`);
    }
  } else {
    query = query.eq('stage', column.id);
  }

  // Scope / Assignee filter (permanently separates reassigned leads out of My Leads and By User)
  const applyAssigneeEq = (userObj) => {
    const terms = getAssigneeFilterTerms(userObj);
    if (terms.length > 0) {
      const orClauses = terms
        .map((term) => `assigned_to.ilike."${escapePostgrestQuoted(escapeIlikeExact(term))}"`)
        .join(',');
      query = query.or(orClauses);
    }
  };

  if (filterType === 'reassigned') {
    if (reassignedFromFilter && reassignedFromFilter !== 'all') {
      query = query.ilike(
        'custom_fields->reassigned_meta->>from_name',
        escapeIlikeExact(reassignedFromFilter)
      );
    } else {
      query = query
        .not('custom_fields->reassigned_meta->>from_name', 'is', null)
        .neq('custom_fields->reassigned_meta->>from_name', '');
    }

    if (!canViewAllLeads) {
      applyAssigneeEq(currentUser);
    } else if (reassignedOwnerFilter === 'unassigned') {
      query = query.or(UNASSIGNED_ASSIGNEE_OR);
    } else if (reassignedOwnerFilter && reassignedOwnerFilter !== 'all') {
      applyAssigneeEq(reassignedOwnerFilter);
    }
  } else {
    const targetUser = !canViewAllLeads
      ? currentUser
      : filterType === 'my'
        ? currentUser
        : filterType === 'by_user'
          ? selectedFilterUser
          : null;

    if (targetUser) {
      applyAssigneeEq(targetUser);
      query = query.or(REASSIGNED_EXCLUDE_OR);
    } else if (canViewAllLeads && filterType === 'unassigned') {
      query = query.or(UNASSIGNED_ASSIGNEE_OR);
    }
  }

  // Date filter
  const { startIso, endIso } = getDateRangeBounds(dateFilter, customStartDate, customEndDate);
  if (startIso) query = query.gte('created_at', startIso);
  if (endIso) {
    query = dateFilter === 'yesterday'
      ? query.lt('created_at', endIso)
      : query.lte('created_at', endIso);
  }

  // Search filter across name, email, phone (digit-normalized), city
  const searchOrClause = buildLeadSearchOrClause(searchQuery);
  if (searchOrClause) {
    query = query.or(searchOrClause);
  }

  return query.order('created_at', { ascending: false });
};

const LeadsView = memo(function LeadsView({ currentUser, onNavigate, onScheduleLaterOn, pipelineType = 'sales', viewMode = 'leads', isMaximized = false, onToggleMaximize = null, isActive = true, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  const isFollowUpsView = viewMode === 'followups';
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const [generalSettings, setGeneralSettings] = useState(() => getGeneralSettings());

  useEffect(() => {
    const syncGeneralSettings = () => setGeneralSettings(getGeneralSettings());
    window.addEventListener('generalSettingsChanged', syncGeneralSettings);
    window.addEventListener('crm-preferences-hydrated', syncGeneralSettings);
    return () => {
      window.removeEventListener('generalSettingsChanged', syncGeneralSettings);
      window.removeEventListener('crm-preferences-hydrated', syncGeneralSettings);
    };
  }, []);
  const activeCompanyId = getActiveCompanyId() || currentUser?.company_id || null;
  const activePipelineIdKey = pipelineType === 'cold' ? 'crm_active_cold_pipeline_id' : 'crm_active_pipeline_id';
  const cachedPipelinesKey = pipelineType === 'cold' ? 'crm_cached_pipelines_cold' : 'crm_cached_pipelines';
  const pipelineColumnsKey = pipelineType === 'cold' ? 'crm_cold_pipeline_columns' : 'crm_pipeline_columns';
  const cachedLeadsKey = pipelineType === 'cold' ? 'crm_cached_cold_leads' : 'crm_cached_leads';

  const [leads, setLeads] = useState(() => {
    if (isTourDemo && Array.isArray(tourDemoData.leads)) return tourDemoData.leads;
    const parsed = readTenantCache(cachedLeadsKey, [], activeCompanyId);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
  });
  const [columns, setColumns] = useState(() => {
    if (isTourDemo && Array.isArray(tourDemoData.pipelinesList?.[0]?.stages)) {
      return [...tourDemoData.pipelinesList[0].stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    const parsed = readTenantCache(pipelineColumnsKey, [], activeCompanyId);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
  });
  const leadScope = getLeadScope(currentUser);
  const canViewAllLeads = currentUser?.role === 'admin' || leadScope === 'all';
  const canEditLead = hasPermission(currentUser, 'leads', 'edit');
  const canDeleteLead = hasPermission(currentUser, 'leads', 'delete');
  const followUpScope = getFollowUpScope(currentUser);
  const canViewFollowUps = hasPermission(currentUser, 'followups', 'view');
  const isSalesRep = isUserInSalesLeaderboard(currentUser);
  const defaultLeadFilter = (canViewAllLeads && !isSalesRep) ? 'all' : 'my';
  const defaultFollowUpFilter = (followUpScope === 'all' && !isSalesRep) ? 'all' : 'my';
  const defaultReassignedOwnerFilter =
    canViewAllLeads && isSalesRep && currentUser && (currentUser.id || currentUser.name || currentUser.email)
      ? {
          id: currentUser.id || null,
          name: currentUser.name || '',
          email: currentUser.email || '',
          role: currentUser.role || ''
        }
      : 'all';

  const filterUserKey = String(currentUser?.id || currentUser?.email || 'anon').toLowerCase().trim();
  const filterViewKey = isFollowUpsView ? 'followups' : pipelineType;
  const savedFiltersCacheKey = `crm_leads_filters_v1_${filterUserKey}_${filterViewKey}`;

  const readInitialSavedFilters = () => {
    if (isTourDemo) return {};
    const saved = readTenantCache(savedFiltersCacheKey, null, activeCompanyId);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return saved;
  };
  const validLeadFilterTypes = new Set(['all', 'my', 'unassigned', 'reassigned', 'by_user']);
  const validFollowUpFilters = new Set(['all', 'my', 'by_user']);
  const validDateFilters = new Set(['all', 'today', 'yesterday', '7days', '30days', 'this_month', 'custom']);
  const normalizeSavedUser = (u) => {
    if (!u || typeof u !== 'object' || (!u.id && !u.name && !u.email)) return null;
    return {
      id: u.id || null,
      name: u.name || '',
      email: u.email || '',
      role: u.role || ''
    };
  };

  const [isLoading, setIsLoading] = useState(() => !isTourDemo);
  const [skeletonCounts, setSkeletonCounts] = useState(() => Array.from({ length: 4 }, () => Math.floor(Math.random() * 3) + 2));
  const [tableMissing, setTableMissing] = useState(false);
  const [filterType, setFilterType] = useState(() => {
    if (isFollowUpsView) return 'followups';
    if (isTourDemo) return canViewAllLeads ? 'all' : 'my';
    const saved = readInitialSavedFilters();
    const candidate = saved.filterType;
    if (!canViewAllLeads) {
      return candidate === 'reassigned' ? 'reassigned' : 'my';
    }
    if (candidate === 'by_user' && !normalizeSavedUser(saved.selectedFilterUser)) {
      return defaultLeadFilter;
    }
    if (validLeadFilterTypes.has(candidate)) return candidate;
    return defaultLeadFilter;
  }); // 'all' | 'my' | 'unassigned' | 'reassigned' | 'by_user' | 'followups'
  const [reassignedFromFilter, setReassignedFromFilter] = useState(() => {
    if (isFollowUpsView) return 'all';
    const saved = readInitialSavedFilters();
    return typeof saved.reassignedFromFilter === 'string' && saved.reassignedFromFilter.trim()
      ? saved.reassignedFromFilter.trim()
      : 'all';
  });
  const [reassignedOwnerFilter, setReassignedOwnerFilter] = useState(() => {
    if (isFollowUpsView || !canViewAllLeads) return 'all';
    const saved = readInitialSavedFilters();
    if (saved.filterType === 'reassigned') {
      if (saved.reassignedOwnerFilter === 'unassigned') return 'unassigned';
      if (saved.reassignedOwnerFilter === 'all') return 'all';
      const norm = normalizeSavedUser(saved.reassignedOwnerFilter);
      if (norm) return norm;
    }
    return defaultReassignedOwnerFilter;
  });
  const [reassignedSources, setReassignedSources] = useState([]);
  const [isReassignedMenuOpen, setIsReassignedMenuOpen] = useState(false);
  const [isReassignedOwnerOpen, setIsReassignedOwnerOpen] = useState(false);
  const reassignedCloseTimerRef = useRef(null);
  const reassignedSubmenuRef = useRef(null);
  const reassignedOwnerDropdownRef = useRef(null);
  const [followUpOwnerFilter, setFollowUpOwnerFilter] = useState(() => {
    if (followUpScope !== 'all') return 'my';
    if (isTourDemo) return 'all';
    const saved = readInitialSavedFilters();
    const candidate = saved.followUpOwnerFilter;
    if (candidate === 'by_user' && !normalizeSavedUser(saved.selectedFilterUser)) {
      return defaultFollowUpFilter;
    }
    if (validFollowUpFilters.has(candidate)) return candidate;
    return defaultFollowUpFilter;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [crossSearchResults, setCrossSearchResults] = useState([]);
  const [isCrossSearching, setIsCrossSearching] = useState(false);
  const [isSearchRefreshing, setIsSearchRefreshing] = useState(false);
  const [focusedLeadId, setFocusedLeadId] = useState(null);
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false);
  const [highlightedSearchIdx, setHighlightedSearchIdx] = useState(-1);
  const searchWrapperRef = useRef(null);
  const crossSearchSeqRef = useRef(0);
  const lastBoardContextKeyRef = useRef('');
  const pendingFocusLeadIdRef = useRef(null);
  const focusClearTimerRef = useRef(null);
  const [columnPagination, setColumnPagination] = useState({});
  const [followUpLimits, setFollowUpLimits] = useState({});
  const [memberPipelineHintLeads, setMemberPipelineHintLeads] = useState([]);
  const fetchSeqRef = useRef(0);
  const loadingMoreColsRef = useRef(new Set());
  const pipelinesLoadedRef = useRef(false);
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const [selectedFilterUser, setSelectedFilterUser] = useState(() => {
    const allowed = isFollowUpsView ? followUpScope === 'all' : canViewAllLeads;
    if (!allowed) return null;
    const saved = readInitialSavedFilters();
    const activeMode = isFollowUpsView ? saved.followUpOwnerFilter : saved.filterType;
    if (activeMode !== 'by_user') return null;
    return normalizeSavedUser(saved.selectedFilterUser);
  });
  const [isByUserMenuOpen, setIsByUserMenuOpen] = useState(false);
  const byUserCloseTimerRef = useRef(null);
  const byUserSubmenuRef = useRef(null);
  const filterMenuCursorRef = useRef({ x: 0, y: 0 });

  const isPointInTriangle = (px, py, ax, ay, bx, by, cx, cy) => {
    const sign = (x1, y1, x2, y2, x3, y3) =>
      (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
    const d1 = sign(px, py, ax, ay, bx, by);
    const d2 = sign(px, py, bx, by, cx, cy);
    const d3 = sign(px, py, cx, cy, ax, ay);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  };

  const isInByUserSafeTriangle = (clientX, clientY) => {
    const submenuEl = byUserSubmenuRef.current;
    if (!submenuEl) return false;
    const rect = submenuEl.getBoundingClientRect();
    const { x: ax, y: ay } = filterMenuCursorRef.current;
    // Triangle from cursor's previous position to top-left and bottom-left of submenu
    return isPointInTriangle(
      clientX,
      clientY,
      ax,
      ay,
      rect.left,
      rect.top - 6,
      rect.left,
      rect.bottom + 6
    );
  };

  const openByUserMenu = () => {
    if (byUserCloseTimerRef.current) {
      clearTimeout(byUserCloseTimerRef.current);
      byUserCloseTimerRef.current = null;
    }
    setIsByUserMenuOpen(true);
  };

  const handleLeaveByUserMenu = (e) => {
    if (byUserCloseTimerRef.current) clearTimeout(byUserCloseTimerRef.current);
    if (e && isInByUserSafeTriangle(e.clientX, e.clientY)) {
      byUserCloseTimerRef.current = setTimeout(() => {
        setIsByUserMenuOpen(false);
      }, 220);
      return;
    }
    setIsByUserMenuOpen(false);
  };

  const isInReassignedSafeTriangle = (clientX, clientY) => {
    const submenuEl = reassignedSubmenuRef.current;
    if (!submenuEl) return false;
    const rect = submenuEl.getBoundingClientRect();
    const { x: ax, y: ay } = filterMenuCursorRef.current;
    return isPointInTriangle(
      clientX,
      clientY,
      ax,
      ay,
      rect.left,
      rect.top - 6,
      rect.left,
      rect.bottom + 6
    );
  };

  const openReassignedMenu = () => {
    if (reassignedCloseTimerRef.current) {
      clearTimeout(reassignedCloseTimerRef.current);
      reassignedCloseTimerRef.current = null;
    }
    setIsByUserMenuOpen(false);
    setIsReassignedMenuOpen(true);
  };

  const handleLeaveReassignedMenu = (e) => {
    if (reassignedCloseTimerRef.current) clearTimeout(reassignedCloseTimerRef.current);
    if (e && isInReassignedSafeTriangle(e.clientX, e.clientY)) {
      reassignedCloseTimerRef.current = setTimeout(() => {
        setIsReassignedMenuOpen(false);
      }, 220);
      return;
    }
    setIsReassignedMenuOpen(false);
  };
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [openDrawerDropdown, setOpenDrawerDropdown] = useState(null); // null | 'scope' | 'date'
  const [isMobileDrawerClosing, setIsMobileDrawerClosing] = useState(false);
  const mobileDrawerCloseTimerRef = useRef(null);
  const filterDropdownRef = useRef(null);

  const openMobileDrawer = useCallback(() => {
    if (mobileDrawerCloseTimerRef.current) {
      clearTimeout(mobileDrawerCloseTimerRef.current);
      mobileDrawerCloseTimerRef.current = null;
    }
    setIsMobileDrawerClosing(false);
    setIsMobileDrawerOpen(true);
  }, []);

  const closeMobileDrawer = useCallback(() => {
    if (mobileDrawerCloseTimerRef.current) return;
    setIsMobileDrawerClosing(true);
    mobileDrawerCloseTimerRef.current = setTimeout(() => {
      mobileDrawerCloseTimerRef.current = null;
      setIsMobileDrawerOpen(false);
      setIsMobileDrawerClosing(false);
    }, 240);
  }, []);

  useEffect(() => () => {
    if (mobileDrawerCloseTimerRef.current) {
      clearTimeout(mobileDrawerCloseTimerRef.current);
    }
  }, []);

  // Screen size tracking to disable card drag-and-drop on mobile/touch devices
  const [isMobileScreen, setIsMobileScreen] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth <= 768 || ('ontouchstart' in window && window.innerWidth <= 1024);
    }
    return false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsMobileScreen(window.innerWidth <= 768 || ('ontouchstart' in window && window.innerWidth <= 1024));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // LaterOn Context Menu & Prefill Scheduling
  const [contextMenu, setContextMenu] = useState(null);

  const handleScheduleWithLaterOn = (lead, channel = 'whatsapp') => {
    if (!lead) return;
    const prefillPayload = {
      channel,
      phone: lead.phone || '',
      email: lead.email || '',
      name: lead.name || '',
      subject: channel === 'email' ? `Follow-up: ${lead.name || 'Discussion'}` : undefined,
      message: channel === 'email'
        ? `Hi ${lead.name || 'there'},\n\nI wanted to follow up regarding our recent discussion.`
        : `Hi ${lead.name || 'there'}, `
    };

    try {
      sessionStorage.setItem('lateron_prefill', JSON.stringify(prefillPayload));
    } catch (e) { }

    if (onScheduleLaterOn) {
      onScheduleLaterOn(lead, channel);
    } else {
      window.dispatchEvent(
        new CustomEvent('crm-schedule-lateron', {
          detail: { lead, channel }
        })
      );
      if (onNavigate) {
        onNavigate('LaterOn');
      }
    }
  };

  useEffect(() => {
    const handleCloseMenu = () => setContextMenu(null);
    window.addEventListener('click', handleCloseMenu);
    window.addEventListener('scroll', handleCloseMenu, true);
    return () => {
      window.removeEventListener('click', handleCloseMenu);
      window.removeEventListener('scroll', handleCloseMenu, true);
    };
  }, []);

  const baseFilterOptions = canViewAllLeads
    ? [
      { value: 'all', label: 'All Leads' },
      { value: 'my', label: 'My Leads' },
      { value: 'unassigned', label: 'Unassigned' }
    ]
    : [
      { value: 'my', label: 'My Assigned Leads' }
    ];

  const userFilterOptions = baseFilterOptions;

  const followUpFilterOptions = followUpScope === 'all'
    ? [
      { value: 'all', label: 'All Follow-ups' },
      { value: 'my', label: 'My Follow-ups' }
    ]
    : [{ value: 'my', label: 'My Follow-ups' }];

  const activeFollowUpFilterLabel =
    followUpOwnerFilter === 'by_user' && selectedFilterUser
      ? `User: ${selectedFilterUser.name}`
      : followUpFilterOptions.find((o) => o.value === followUpOwnerFilter)?.label || (followUpScope === 'all' ? 'All Follow-ups' : 'My Follow-ups');

  const activeFilterLabel =
    filterType === 'by_user' && selectedFilterUser
      ? `User: ${selectedFilterUser.name}`
      : filterType === 'reassigned'
        ? (reassignedFromFilter && reassignedFromFilter !== 'all'
            ? `From: ${reassignedFromFilter}`
            : 'Reassigned')
        : userFilterOptions.find((o) => o.value === filterType)?.label || (canViewAllLeads ? 'All Leads' : 'My Assigned Leads');

  const activeReassignedOwnerLabel =
    reassignedOwnerFilter === 'unassigned'
      ? 'Owner: Unassigned'
      : reassignedOwnerFilter && reassignedOwnerFilter !== 'all'
        ? `Owner: ${reassignedOwnerFilter.name}`
        : 'Owner: All';

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(e.target)) {
        setIsFilterDropdownOpen(false);
        setIsByUserMenuOpen(false);
        setIsReassignedMenuOpen(false);
      }
      if (reassignedOwnerDropdownRef.current && !reassignedOwnerDropdownRef.current.contains(e.target)) {
        setIsReassignedOwnerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [duplicateLeadWarning, setDuplicateLeadWarning] = useState(null);

  // Date Filter State
  const [dateFilter, setDateFilter] = useState(() => {
    const saved = readInitialSavedFilters();
    return validDateFilters.has(saved.dateFilter) ? saved.dateFilter : 'all';
  }); // 'all', 'today', 'yesterday', '7days', '30days', 'this_month', 'custom'
  const [customStartDate, setCustomStartDate] = useState(() => {
    const saved = readInitialSavedFilters();
    return typeof saved.customStartDate === 'string' ? saved.customStartDate : '';
  });
  const [customEndDate, setCustomEndDate] = useState(() => {
    const saved = readInitialSavedFilters();
    return typeof saved.customEndDate === 'string' ? saved.customEndDate : '';
  });
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
  const dateDropdownRef = useRef(null);

  // Persist user filter selections per company, user, and view tab (leads / cold / followups)
  useEffect(() => {
    if (isTourDemo || !activeCompanyId) return;
    const compactUser =
      selectedFilterUser && (selectedFilterUser.id || selectedFilterUser.name || selectedFilterUser.email)
        ? {
            id: selectedFilterUser.id || null,
            name: selectedFilterUser.name || '',
            email: selectedFilterUser.email || '',
            role: selectedFilterUser.role || ''
          }
        : null;
    const payload = isFollowUpsView
      ? {
          followUpOwnerFilter: followUpScope === 'all' ? followUpOwnerFilter : 'my',
          selectedFilterUser: followUpOwnerFilter === 'by_user' ? compactUser : null,
          dateFilter,
          customStartDate,
          customEndDate
        }
      : {
          filterType: canViewAllLeads
            ? (filterType === 'followups' ? defaultLeadFilter : filterType)
            : (filterType === 'reassigned' ? 'reassigned' : 'my'),
          selectedFilterUser: filterType === 'by_user' ? compactUser : null,
          reassignedFromFilter: filterType === 'reassigned' ? reassignedFromFilter : 'all',
          reassignedOwnerFilter:
            canViewAllLeads && filterType === 'reassigned'
              ? (reassignedOwnerFilter === 'unassigned'
                  ? 'unassigned'
                  : (reassignedOwnerFilter && typeof reassignedOwnerFilter === 'object'
                      ? {
                          id: reassignedOwnerFilter.id || null,
                          name: reassignedOwnerFilter.name || '',
                          email: reassignedOwnerFilter.email || '',
                          role: reassignedOwnerFilter.role || ''
                        }
                      : 'all'))
              : 'all',
          dateFilter,
          customStartDate,
          customEndDate
        };
    writeTenantCache(savedFiltersCacheKey, payload, activeCompanyId);
    if (isFollowUpsView && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm-followup-filter-updated', { detail: payload }));
    }
  }, [
    activeCompanyId,
    savedFiltersCacheKey,
    isFollowUpsView,
    canViewAllLeads,
    followUpScope,
    defaultLeadFilter,
    filterType,
    followUpOwnerFilter,
    selectedFilterUser,
    reassignedFromFilter,
    reassignedOwnerFilter,
    dateFilter,
    customStartDate,
    customEndDate
  ]);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (dateDropdownRef.current && !dateDropdownRef.current.contains(e.target)) {
        setIsDateDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const getDateFilterLabel = () => {
    switch (dateFilter) {
      case 'today': return 'Today';
      case 'yesterday': return 'Yesterday';
      case '7days': return 'Last 7 Days';
      case '30days': return 'Last 30 Days';
      case 'this_month': return 'This Month';
      case 'custom': return customStartDate || customEndDate ? 'Custom Date' : 'Custom Range';
      default: return 'Date';
    }
  };

  useEffect(() => {
    if (isFollowUpsView) {
      if (filterType !== 'followups') {
        setFilterType('followups');
      }
      if (followUpScope !== 'all' && followUpOwnerFilter !== 'my') {
        setFollowUpOwnerFilter('my');
      }
      return;
    }
    if (filterType === 'followups') {
      setFilterType(defaultLeadFilter);
      return;
    }
    if (!canViewAllLeads && filterType !== 'my' && filterType !== 'reassigned') {
      setFilterType('my');
    }
  }, [isFollowUpsView, canViewAllLeads, followUpScope, followUpOwnerFilter, filterType, defaultLeadFilter]);

  // Selected Lead Details Modal State
  const [selectedLead, setSelectedLead] = useState(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [copiedField, setCopiedField] = useState(null);
  const [leadToDelete, setLeadToDelete] = useState(null);
  const [followUpToDelete, setFollowUpToDelete] = useState(null);
  const [isDeletingFollowUp, setIsDeletingFollowUp] = useState(false);
  const [followUpNowTick, setFollowUpNowTick] = useState(0);
  const [pullRefreshTick, setPullRefreshTick] = useState(0);

  // Load distinct former owners from reassigned leads (scoped strictly to what the caller can see)
  useEffect(() => {
    if (isFollowUpsView || !activeCompanyId) return;
    let isMounted = true;
    const loadReassignedSources = async () => {
      try {
        const countsByKey = new Map();
        const PAGE_SIZE = 1000;
        let from = 0;

        while (true) {
          let q = supabase
            .from('leads')
            .select('id, assigned_to, reassigned_meta:custom_fields->reassigned_meta')
            .eq('company_id', activeCompanyId)
            .not('custom_fields->reassigned_meta->>from_name', 'is', null)
            .neq('custom_fields->reassigned_meta->>from_name', '')
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

          if (!canViewAllLeads && currentUser) {
            const terms = getAssigneeFilterTerms(currentUser);
            if (terms.length > 0) {
              q = q.or(
                terms.map((term) => `assigned_to.ilike."${escapePostgrestQuoted(escapeIlikeExact(term))}"`).join(',')
              );
            }
          }

          const { data, error } = await q;
          if (error || !Array.isArray(data) || data.length === 0) break;

          for (const row of data) {
            const rawName = String(row?.reassigned_meta?.from_name || '').trim();
            if (!rawName) continue;
            const key = rawName.toLowerCase();
            const existing = countsByKey.get(key);
            if (existing) {
              existing.count += 1;
            } else {
              countsByKey.set(key, { name: rawName, count: 1 });
            }
          }

          if (data.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
        }

        if (!isMounted) return;
        const sorted = Array.from(countsByKey.values()).sort((a, b) => {
          if (b.count !== a.count) return b.count - a.count;
          return a.name.localeCompare(b.name);
        });
        setReassignedSources(sorted);
      } catch (err) {
        console.warn('Could not load reassigned lead sources:', err);
      }
    };

    loadReassignedSources();
    return () => {
      isMounted = false;
    };
  }, [isFollowUpsView, activeCompanyId, canViewAllLeads, currentUser?.id, currentUser?.name, pullRefreshTick]);

  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [rescheduleDueDate, setRescheduleDueDate] = useState('');
  const [rescheduleError, setRescheduleError] = useState('');
  const [isSubmittingReschedule, setIsSubmittingReschedule] = useState(false);

  // Deal Won / Reopen Value Integrity Modals
  const [winDealModal, setWinDealModal] = useState(null); // { lead, targetStage, pipeline, closedValue, error, saving }
  const [reopenDealModal, setReopenDealModal] = useState(null); // { lead, targetStage, pipeline, saving }
  const activeCurrency = getActiveCompany()?.currency || 'INR';

  // Bulk Lead Actions State (Shift+Click Multi-select)
  const [selectedLeadIds, setSelectedLeadIds] = useState(() => new Set());
  const [lastSelectedLeadId, setLastSelectedLeadId] = useState(null);
  const [isBulkStageMenuOpen, setIsBulkStageMenuOpen] = useState(false);
  const [isBulkAssigneeMenuOpen, setIsBulkAssigneeMenuOpen] = useState(false);
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);
  const bulkStageDropdownRef = useRef(null);
  const bulkAssigneeDropdownRef = useRef(null);

  // New Lead Custom Fields State
  const [newLeadCustomFields, setNewLeadCustomFields] = useState({});
  const [newLeadExtraFields, setNewLeadExtraFields] = useState([]);

  // Active Tab inside Lead Details Modal ('details' | 'activity')
  const [leadDetailTab, setLeadDetailTab] = useState('details');
  const [leadActivities, setLeadActivities] = useState([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);

  // Follow-ups State
  const [followUps, setFollowUps] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData.followUps)
      ? tourDemoData.followUps
      : isFollowUpsView
        ? []
        : getStoredFollowUps()
  );
  const [isFollowUpsInitialLoading, setIsFollowUpsInitialLoading] = useState(() => !isTourDemo && isFollowUpsView);
  const [isScheduleFollowUpOpen, setIsScheduleFollowUpOpen] = useState(false);
  const [followUpTargetLead, setFollowUpTargetLead] = useState(null);
  const [isInlineFollowUpOpen, setIsInlineFollowUpOpen] = useState(false);
  const [isInlineMeetOpen, setIsInlineMeetOpen] = useState(false);
  const [isInlineAiPrepOpen, setIsInlineAiPrepOpen] = useState(false);
  const [inlineMeetTitle, setInlineMeetTitle] = useState('');
  const [inlineMeetDue, setInlineMeetDue] = useState('');
  const [inlineMeetDuration, setInlineMeetDuration] = useState(30);
  const [inlineMeetNotes, setInlineMeetNotes] = useState('');
  const [inlineMeetSaveFollowUp, setInlineMeetSaveFollowUp] = useState(true);
  const [inlineMeetError, setInlineMeetError] = useState('');
  const [isSubmittingInlineMeet, setIsSubmittingInlineMeet] = useState(false);
  const [inlineFollowUpTitle, setInlineFollowUpTitle] = useState('');
  const [inlineFollowUpDesc, setInlineFollowUpDesc] = useState('');
  const [inlineFollowUpDue, setInlineFollowUpDue] = useState('');
  const [inlineFollowUpError, setInlineFollowUpError] = useState('');
  const [isSubmittingInlineFollowUp, setIsSubmittingInlineFollowUp] = useState(false);
  const detailModalRef = useRef(null);
  const detailBackdropRef = useRef(null);
  const prevModalHeightRef = useRef(null);
  const morphOriginRectRef = useRef(null);
  const morphCloseTimerRef = useRef(null);
  const isDetailClosingRef = useRef(false);
  const [isDetailClosing, setIsDetailClosing] = useState(false);
  const [morphHasOrigin, setMorphHasOrigin] = useState(false);

  const openLeadDetailWithMorph = useCallback((lead, triggerEl) => {
    if (!lead) return;
    if (morphCloseTimerRef.current) {
      clearTimeout(morphCloseTimerRef.current);
      morphCloseTimerRef.current = null;
    }
    isDetailClosingRef.current = false;
    setIsDetailClosing(false);

    const cardEl = triggerEl?.closest?.('.lead-card-item') || (
      lead.id
        ? document.querySelector(`.leads-board .lead-card-item[data-lead-id="${String(lead.id).replace(/"/g, '\\"')}"]`)
        : null
    );
    const rect = cardEl?.getBoundingClientRect?.();
    const canMorph = Boolean(
      rect &&
      rect.width > 0 &&
      rect.height > 0 &&
      !isMobileScreen &&
      !isReducedMotionActive()
    );

    if (canMorph) {
      morphOriginRectRef.current = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      };
      setMorphHasOrigin(true);
    } else {
      morphOriginRectRef.current = null;
      setMorphHasOrigin(false);
    }

    if (lead?.id) {
      suppressEntranceRef.current.add(lead.id);
    }
    setSelectedLead(lead);
    setLeadDetailTab('details');
    setIsDetailOpen(true);
  }, [isMobileScreen]);

  const closeDetailModal = useCallback((immediate = false) => {
    if (!isDetailOpen) return;
    if (isDetailClosingRef.current && !immediate) return;

    const modalEl = detailModalRef.current;
    const backdropEl = detailBackdropRef.current;
    const reducedMotion = isReducedMotionActive();

    if (immediate || reducedMotion || !modalEl) {
      if (morphCloseTimerRef.current) {
        clearTimeout(morphCloseTimerRef.current);
        morphCloseTimerRef.current = null;
      }
      isDetailClosingRef.current = false;
      morphOriginRectRef.current = null;
      setMorphHasOrigin(false);
      setIsDetailClosing(false);
      setIsDetailOpen(false);
      return;
    }

    if (isMobileScreen) {
      isDetailClosingRef.current = true;
      setIsDetailClosing(true);
      morphCloseTimerRef.current = setTimeout(() => {
        morphCloseTimerRef.current = null;
        isDetailClosingRef.current = false;
        morphOriginRectRef.current = null;
        setMorphHasOrigin(false);
        setIsDetailClosing(false);
        setIsDetailOpen(false);
      }, 260);
      return;
    }

    isDetailClosingRef.current = true;
    setIsDetailClosing(true);

    // Find live card rect on screen (handles stage moves or scrolls while modal was open)
    const targetLeadId = selectedLead?.id;
    const cardEl = targetLeadId
      ? document.querySelector(`.leads-board .lead-card-item[data-lead-id="${String(targetLeadId).replace(/"/g, '\\"')}"]`)
      : null;
    const liveRect = cardEl?.getBoundingClientRect?.();
    const isCardVisible = Boolean(
      liveRect &&
      liveRect.width > 20 &&
      liveRect.height > 20 &&
      liveRect.bottom > 56 &&
      liveRect.top < window.innerHeight &&
      liveRect.right > 0 &&
      liveRect.left < window.innerWidth
    );

    const destRect = isCardVisible ? liveRect : morphOriginRectRef.current;
    const modalRect = modalEl.getBoundingClientRect();

    if (backdropEl) {
      backdropEl.style.transition = 'opacity 220ms ease';
      backdropEl.style.opacity = '0';
    }

    if (destRect && modalRect.width > 0 && modalRect.height > 0 && isCardVisible) {
      const cardCenterX = destRect.left + destRect.width / 2;
      const cardCenterY = destRect.top + destRect.height / 2;
      const modalCenterX = modalRect.left + modalRect.width / 2;
      const modalCenterY = modalRect.top + modalRect.height / 2;
      const dx = cardCenterX - modalCenterX;
      const dy = cardCenterY - modalCenterY;
      const sx = Math.max(0.18, destRect.width / modalRect.width);
      const sy = Math.max(0.14, destRect.height / modalRect.height);

      modalEl.style.transformOrigin = 'center center';
      modalEl.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 190ms ease 50ms';
      modalEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      modalEl.style.opacity = '0.15';
    } else {
      modalEl.style.transition = 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1), opacity 170ms ease';
      modalEl.style.transform = 'translate3d(0, 8px, 0) scale(0.96)';
      modalEl.style.opacity = '0';
    }

    morphCloseTimerRef.current = setTimeout(() => {
      if (targetLeadId) {
        suppressEntranceRef.current.add(targetLeadId);
      }
      morphCloseTimerRef.current = null;
      isDetailClosingRef.current = false;
      morphOriginRectRef.current = null;
      setMorphHasOrigin(false);
      setIsDetailClosing(false);
      setIsDetailOpen(false);
    }, isCardVisible ? 235 : 175);
  }, [isDetailOpen, isMobileScreen, selectedLead?.id]);

  useLayoutEffect(() => {
    if (!isDetailOpen || isMobileScreen) return;
    const originRect = morphOriginRectRef.current;
    const modalEl = detailModalRef.current;
    const backdropEl = detailBackdropRef.current;
    if (!originRect || !modalEl) return;

    const modalRect = modalEl.getBoundingClientRect();
    if (modalRect.width <= 0 || modalRect.height <= 0) return;

    const cardCenterX = originRect.left + originRect.width / 2;
    const cardCenterY = originRect.top + originRect.height / 2;
    const modalCenterX = modalRect.left + modalRect.width / 2;
    const modalCenterY = modalRect.top + modalRect.height / 2;
    const dx = cardCenterX - modalCenterX;
    const dy = cardCenterY - modalCenterY;
    const sx = Math.max(0.18, originRect.width / modalRect.width);
    const sy = Math.max(0.14, originRect.height / modalRect.height);

    modalEl.classList.add('is-morph-content-hidden');
    modalEl.style.transformOrigin = 'center center';
    modalEl.style.transition = 'none';
    modalEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
    modalEl.style.opacity = '0.88';

    if (backdropEl) {
      backdropEl.style.transition = 'none';
      backdropEl.style.opacity = '0';
    }

    // Force layout flush before transitioning to final centered modal
    void modalEl.offsetHeight;

    modalEl.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease';
    modalEl.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
    modalEl.style.opacity = '1';
    modalEl.classList.remove('is-morph-content-hidden');

    if (backdropEl) {
      backdropEl.style.transition = 'opacity 220ms ease';
      backdropEl.style.opacity = '1';
    }

    const cleanupTimer = setTimeout(() => {
      if (detailModalRef.current && !isDetailClosingRef.current) {
        detailModalRef.current.style.transition = '';
        detailModalRef.current.style.transform = '';
        detailModalRef.current.style.opacity = '';
        detailModalRef.current.style.transformOrigin = '';
      }
      if (detailBackdropRef.current && !isDetailClosingRef.current) {
        detailBackdropRef.current.style.transition = '';
        detailBackdropRef.current.style.opacity = '';
      }
    }, 280);

    return () => clearTimeout(cleanupTimer);
  }, [isDetailOpen, isMobileScreen]);

  useEffect(() => {
    if (!isDetailOpen || !isActive) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !leadToDelete && !followUpToDelete) {
        closeDetailModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDetailOpen, isActive, leadToDelete, followUpToDelete, closeDetailModal]);

  const switchDetailFollowUpMode = (nextOpen) => {
    const modalEl = detailModalRef.current;
    if (modalEl && !isMobileScreen) {
      prevModalHeightRef.current = modalEl.getBoundingClientRect().height;
    } else {
      prevModalHeightRef.current = null;
    }
    if (nextOpen) {
      setIsInlineAiPrepOpen(false);
      setIsInlineMeetOpen(false);
    }
    setIsInlineFollowUpOpen(nextOpen);
    setInlineFollowUpError('');
    if (nextOpen) {
      setLeadDetailTab('details');
    }
  };

  const switchDetailMeetMode = (nextOpen) => {
    const modalEl = detailModalRef.current;
    if (modalEl && !isMobileScreen) {
      prevModalHeightRef.current = modalEl.getBoundingClientRect().height;
    } else {
      prevModalHeightRef.current = null;
    }
    if (nextOpen) {
      setIsInlineFollowUpOpen(false);
      setIsInlineAiPrepOpen(false);
      setInlineMeetTitle(`Google Meet — ${selectedLead?.name || 'Lead'}`);
      const hasPendingFollowUp = Boolean(
        selectedLeadFollowUp && selectedLeadFollowUp.status !== 'completed'
      );
      setInlineMeetSaveFollowUp(!hasPendingFollowUp);
      setInlineMeetError('');
      setLeadDetailTab('details');
    }
    setIsInlineMeetOpen(nextOpen);
  };

  const switchDetailAiPrepMode = (nextOpen) => {
    const modalEl = detailModalRef.current;
    if (modalEl && !isMobileScreen) {
      prevModalHeightRef.current = modalEl.getBoundingClientRect().height;
    } else {
      prevModalHeightRef.current = null;
    }
    if (nextOpen) {
      setIsInlineFollowUpOpen(false);
      setIsInlineMeetOpen(false);
    }
    setIsInlineAiPrepOpen(nextOpen);
  };

  useLayoutEffect(() => {
    const modalEl = detailModalRef.current;
    const prevH = prevModalHeightRef.current;
    if (!modalEl || prevH === null || isMobileScreen) return;
    prevModalHeightRef.current = null;

    modalEl.style.transition = 'none';
    modalEl.style.height = 'auto';
    const targetH = modalEl.getBoundingClientRect().height;

    modalEl.style.height = `${prevH}px`;
    void modalEl.offsetHeight;
    modalEl.style.transition = '';
    modalEl.style.height = `${targetH}px`;

    const cleanup = (e) => {
      if (e && e.target !== modalEl) return;
      if (e && e.propertyName !== 'height') return;
      modalEl.style.height = '';
      modalEl.removeEventListener('transitionend', cleanup);
    };
    modalEl.addEventListener('transitionend', cleanup);
    const fallback = setTimeout(() => {
      if (modalEl) modalEl.style.height = '';
    }, 420);
    return () => {
      clearTimeout(fallback);
      modalEl.removeEventListener('transitionend', cleanup);
    };
  }, [isInlineFollowUpOpen, isInlineMeetOpen, isInlineAiPrepOpen, isMobileScreen]);

  useEffect(() => {
    setIsInlineFollowUpOpen(false);
    setIsInlineMeetOpen(false);
    setIsInlineAiPrepOpen(false);
    setInlineFollowUpTitle('');
    setInlineFollowUpDesc('');
    setInlineFollowUpDue('');
    setInlineFollowUpError('');
    setInlineMeetTitle('');
    setInlineMeetDue('');
    setInlineMeetDuration(30);
    setInlineMeetNotes('');
    setInlineMeetSaveFollowUp(true);
    setInlineMeetError('');
    prevModalHeightRef.current = null;
  }, [isDetailOpen, selectedLead?.id]);

  const handleInlineMeetSubmit = async (e) => {
    e.preventDefault();
    if (!selectedLead || isSubmittingInlineMeet) return;
    if (!inlineMeetTitle.trim()) {
      setInlineMeetError('Meeting Title is required.');
      return;
    }
    if (!inlineMeetDue) {
      setInlineMeetError('Please select a Date & Time.');
      return;
    }
    const startDt = new Date(inlineMeetDue);
    if (isNaN(startDt.getTime())) {
      setInlineMeetError('Invalid Date & Time.');
      return;
    }
    setIsSubmittingInlineMeet(true);
    const endDt = new Date(startDt.getTime() + Number(inlineMeetDuration || 30) * 60000);
    const toGCalUtc = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const detailsLines = [
      inlineMeetNotes.trim(),
      selectedLead.phone ? `Phone: ${selectedLead.phone}` : '',
      selectedLead.email ? `Email: ${selectedLead.email}` : ''
    ].filter(Boolean);

    const gcalParams = new URLSearchParams({
      action: 'TEMPLATE',
      text: inlineMeetTitle.trim(),
      dates: `${toGCalUtc(startDt)}/${toGCalUtc(endDt)}`,
      details: detailsLines.join('\n')
    });
    if (selectedLead.email) {
      gcalParams.set('add', selectedLead.email.trim());
    }

    const gcalUrl = `https://calendar.google.com/calendar/render?${gcalParams.toString()}`;
    window.open(gcalUrl, '_blank', 'noopener,noreferrer');

    setIsSubmittingInlineMeet(true);
    try {
      const hasPendingFollowUp = Boolean(
        selectedLeadFollowUp && selectedLeadFollowUp.status !== 'completed'
      );
      if (inlineMeetSaveFollowUp && !hasPendingFollowUp) {
        await createFollowUp({
          leadId: selectedLead.id || null,
          leadName: selectedLead.name || 'Prospect',
          leadPhone: selectedLead.phone || '',
          leadEmail: selectedLead.email || '',
          title: inlineMeetTitle.trim(),
          description: inlineMeetNotes.trim() || 'Google Meet scheduled via Google Calendar',
          dueDate: inlineMeetDue,
          userName: currentUser?.name || 'Sales Rep'
        });
        const updated = await fetchFollowUps({ includeLead: isFollowUpsView });
        setFollowUps(updated);
      } else {
        recordActivity({
          type: 'meeting_scheduled',
          leadId: selectedLead.id,
          leadName: selectedLead.name,
          userName: currentUser?.name,
          details: `Opened Google Calendar to schedule "${inlineMeetTitle.trim()}" for ${startDt.toLocaleString()}`
        });
      }
      switchDetailMeetMode(false);
    } catch (err) {
      console.warn('Error saving meeting follow-up:', err);
      switchDetailMeetMode(false);
    } finally {
      setIsSubmittingInlineMeet(false);
    }
  };

  const handleInlineFollowUpSubmit = async (e) => {
    e.preventDefault();
    if (!selectedLead) return;
    if (!inlineFollowUpTitle.trim()) {
      setInlineFollowUpError('Follow-up Title is required.');
      return;
    }
    if (!inlineFollowUpDue) {
      setInlineFollowUpError('Please select a Due Date & Time.');
      return;
    }
    setIsSubmittingInlineFollowUp(true);
    try {
      await createFollowUp({
        leadId: selectedLead.id || null,
        leadName: selectedLead.name || 'Prospect',
        leadPhone: selectedLead.phone || '',
        leadEmail: selectedLead.email || '',
        title: inlineFollowUpTitle.trim(),
        description: inlineFollowUpDesc.trim(),
        dueDate: inlineFollowUpDue,
        userName: currentUser?.name || 'Sales Rep'
      });
      const updated = await fetchFollowUps({ includeLead: isFollowUpsView });
      setFollowUps(updated);
      setInlineFollowUpTitle('');
      setInlineFollowUpDesc('');
      setInlineFollowUpDue('');
      setInlineFollowUpError('');
      switchDetailFollowUpMode(false);
    } catch (err) {
      console.error('Failed to schedule follow-up:', err);
      setInlineFollowUpError('Failed to schedule follow-up. Please try again.');
    } finally {
      setIsSubmittingInlineFollowUp(false);
    }
  };

  // Custom Report & Export Modal State
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // Listen for open lead detail event from notification drawer or elsewhere
  useEffect(() => {
    const handleOpenDetail = async (e) => {
      if (!isActiveRef.current) return;
      const { leadId, lead } = e.detail || {};
      let target = lead || leads.find((l) => l.id === leadId);
      if (!target && leadId && activeCompanyId) {
        try {
          const { data } = await supabase
            .from('leads')
            .select('*')
            .eq('id', leadId)
            .eq('company_id', activeCompanyId)
            .maybeSingle();
          if (data) target = data;
        } catch {
          // ignore fetch failure
        }
      }
      if (target) {
        morphOriginRectRef.current = null;
        setMorphHasOrigin(false);
        setSelectedLead(target);
        setIsDetailOpen(true);
      }
    };

    window.addEventListener('crm-open-lead-detail', handleOpenDetail);
    return () => window.removeEventListener('crm-open-lead-detail', handleOpenDetail);
  }, [leads, activeCompanyId]);

  // Sync leads and active selectedLead immediately when AI Co-Pilot applies stage/note/assignee edits
  useEffect(() => {
    const handleAiLeadUpdated = (e) => {
      const { leadId, patch } = e.detail || {};
      if (!leadId || !patch) return;
      setLeads((prev) =>
        prev.map((l) => (String(l.id) === String(leadId) ? { ...l, ...patch } : l))
      );
      setSelectedLead((prev) =>
        prev && String(prev.id) === String(leadId) ? { ...prev, ...patch } : prev
      );
    };

    window.addEventListener('crm-lead-updated', handleAiLeadUpdated);
    return () => window.removeEventListener('crm-lead-updated', handleAiLeadUpdated);
  }, []);

  // Native back button integration: close sheets/modals when Android back is pressed (only when tab is active)
  useEffect(() => {
    if (isActive && isDetailOpen) {
      return registerBackHandler(() => {
        closeDetailModal();
        return true;
      });
    }
  }, [isActive, isDetailOpen, closeDetailModal]);

  useEffect(() => {
    if (isActive && selectedLead && !isDetailOpen) {
      return registerBackHandler(() => {
        setSelectedLead(null);
        return true;
      });
    }
  }, [isActive, selectedLead, isDetailOpen]);

  useEffect(() => {
    if (isActive && isMobileDrawerOpen && !isMobileDrawerClosing) {
      return registerBackHandler(() => {
        closeMobileDrawer();
        return true;
      });
    }
  }, [isActive, isMobileDrawerOpen, isMobileDrawerClosing, closeMobileDrawer]);

  useEffect(() => {
    if (isActive && isModalOpen) {
      return registerBackHandler(() => {
        setIsModalOpen(false);
        return true;
      });
    }
  }, [isActive, isModalOpen]);

  const hydrateFollowUpLeadsData = useCallback(async (fuList, companyId) => {
    if (!companyId || !Array.isArray(fuList) || fuList.length === 0) return [];
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const byId = new Map();
    const missingIds = [];
    const missingNames = [];
    const seenMissingIds = new Set();
    const seenMissingNames = new Set();

    fuList.forEach((f) => {
      if (f?.lead && f.lead.id) {
        byId.set(f.lead.id, f.lead);
        return;
      }
      const hasValidId = f?.lead_id && uuidRegex.test(f.lead_id);
      if (hasValidId) {
        if (!seenMissingIds.has(f.lead_id)) {
          seenMissingIds.add(f.lead_id);
          missingIds.push(f.lead_id);
        }
      } else {
        const n = String(f?.lead_name || '').trim();
        const key = n.toLowerCase();
        if (n && !seenMissingNames.has(key)) {
          seenMissingNames.add(key);
          missingNames.push(n);
        }
      }
    });

    const queries = [];
    if (missingIds.length > 0) {
      queries.push(
        supabase
          .from('leads')
          .select('*')
          .eq('company_id', companyId)
          .in('id', missingIds.slice(0, 200))
      );
    }
    if (missingNames.length > 0) {
      queries.push(
        supabase
          .from('leads')
          .select('*')
          .eq('company_id', companyId)
          .in('name', missingNames.slice(0, 100))
      );
    }

    if (queries.length > 0) {
      const results = await Promise.all(queries);
      results.forEach(({ data, error }) => {
        if (!error && Array.isArray(data)) {
          data.forEach((row) => {
            if (row?.id && !byId.has(row.id)) {
              byId.set(row.id, row);
            }
          });
        }
      });
    }

    return Array.from(byId.values());
  }, []);

  const mergeHydratedLeads = useCallback((fetchedLeads) => {
    if (!Array.isArray(fetchedLeads) || fetchedLeads.length === 0) return;
    fetchedLeads.forEach((row) => {
      if (row?.id) suppressEntranceRef.current?.add(row.id);
    });
    setLeads((prev) => {
      const byId = new Map(prev.map((l) => [l.id, l]));
      let changed = false;
      fetchedLeads.forEach((row) => {
        if (!row?.id) return;
        const existing = byId.get(row.id);
        if (!existing) {
          byId.set(row.id, row);
          changed = true;
        } else if (existing !== row) {
          byId.set(row.id, { ...existing, ...row });
          changed = true;
        }
      });
      return changed ? Array.from(byId.values()) : prev;
    });
  }, []);

  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;

    const loadFollowUps = async (isInitial = false, deletedId = null) => {
      try {
        const data = await fetchFollowUps({ includeLead: isFollowUpsView });
        if (!isMounted) return;
        const filtered = deletedId ? data.filter((f) => f.id !== deletedId) : data;
        if (isFollowUpsView) {
          const hydratedLeads = await hydrateFollowUpLeadsData(filtered, activeCompanyId);
          if (!isMounted) return;
          mergeHydratedLeads(hydratedLeads);
          setFollowUps(filtered);
        } else {
          setFollowUps(filtered);
        }
      } finally {
        if (isMounted && isInitial && isFollowUpsView) {
          setIsFollowUpsInitialLoading(false);
        }
      }
    };

    loadFollowUps(true);

    const handleFollowUpsUpdated = (e) => {
      const deletedId = e?.detail?.deleted && e?.detail?.id ? e.detail.id : null;
      if (deletedId) {
        setFollowUps((prev) => prev.filter((f) => f.id !== deletedId));
      }
      loadFollowUps(false, deletedId);
    };

    window.addEventListener('crm-followups-updated', handleFollowUpsUpdated);
    const handlePullRefresh = () => {
      if (!isActiveRef.current) return;
      setPullRefreshTick((t) => t + 1);
      setFollowUpNowTick((t) => t + 1);
      loadFollowUps(false);
    };
    window.addEventListener('crm-pull-refresh', handlePullRefresh);

    const handleLeadsRestored = () => {
      setPullRefreshTick((t) => t + 1);
      loadFollowUps(false);
    };
    window.addEventListener('crm-leads-restored', handleLeadsRestored);

    // Supabase Realtime channel for multi-window / multi-device sync
    const companyId = activeCompanyId;
    const fuChannel = companyId
      ? supabase
        .channel(`followups-realtime-channel-${pipelineType}-${viewMode}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'follow_ups', filter: `company_id=eq.${companyId}` },
          (payload) => {
            const deletedId = payload.eventType === 'DELETE' && payload.old?.id ? payload.old.id : null;
            if (deletedId) {
              setFollowUps((prev) => prev.filter((f) => f.id !== deletedId));
            }
            loadFollowUps(false, deletedId);
          }
        )
        .subscribe()
      : null;

    return () => {
      isMounted = false;
      window.removeEventListener('crm-followups-updated', handleFollowUpsUpdated);
      window.removeEventListener('crm-pull-refresh', handlePullRefresh);
      window.removeEventListener('crm-leads-restored', handleLeadsRestored);
      if (fuChannel) supabase.removeChannel(fuChannel);
    };
  }, [activeCompanyId, isFollowUpsView, hydrateFollowUpLeadsData, mergeHydratedLeads]);

  // Keep follow-up urgency & Missed bucket fresh every 60s without requiring a refresh
  useEffect(() => {
    const interval = setInterval(() => {
      setFollowUpNowTick((t) => t + 1);
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  // Helper to get active follow-up for a lead (strict lead_id match; fallback to lead_name only for legacy rows without lead_id)
  const getLeadFollowUp = (leadId, leadName, includeCompleted = false) => {
    if (!followUps || followUps.length === 0) return null;
    const leadNameLower = leadName?.toLowerCase();
    const matched = followUps.filter((f) => {
      if (!includeCompleted && f.status !== 'pending') return false;
      if (f.lead_id && leadId) return String(f.lead_id) === String(leadId);
      if (!f.lead_id && leadNameLower && f.lead_name) {
        return f.lead_name.toLowerCase() === leadNameLower;
      }
      return false;
    });
    if (matched.length === 0) return null;
    return matched.sort((a, b) => new Date(a.due_date) - new Date(b.due_date))[0];
  };

  const followUpColumnsData = useMemo(() => {
    if (!followUps || !Array.isArray(followUps) || !canViewFollowUps) {
      return { missed: [], today: [], upcoming: [], done: [] };
    }

    let items = [...followUps];

    const matchesOwnerUser = (f, targetUser) => {
      if (!targetUser) return true;
      const targetName = (targetUser?.name || '').trim().toLowerCase();
      const isCreatedByTarget =
        f.created_by &&
        targetName &&
        f.created_by.trim().toLowerCase() === targetName;

      const matchedLead = f.lead_id
        ? leads.find((l) => String(l.id) === String(f.lead_id))
        : f.lead_name
          ? leads.find((l) => l.name?.toLowerCase() === f.lead_name?.toLowerCase())
          : null;
      const isAssignedLead = matchedLead ? isLeadAssignedToUser(matchedLead, targetUser) : false;
      return isCreatedByTarget || isAssignedLead;
    };

    // Filter by scope ('self' always restricted to currentUser; 'all' supports toolbar owner filter)
    if (followUpScope === 'self') {
      items = items.filter((f) => matchesOwnerUser(f, currentUser));
    } else if (followUpOwnerFilter === 'my') {
      items = items.filter((f) => matchesOwnerUser(f, currentUser));
    } else if (followUpOwnerFilter === 'by_user' && selectedFilterUser) {
      items = items.filter((f) => matchesOwnerUser(f, selectedFilterUser));
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const qDigits = searchQuery.replace(/\D/g, '');
      items = items.filter((f) => {
        if (
          (f.lead_name || '').toLowerCase().includes(q) ||
          (f.title || '').toLowerCase().includes(q) ||
          (f.description || '').toLowerCase().includes(q) ||
          (f.lead_city || '').toLowerCase().includes(q) ||
          (f.lead_phone || '').toLowerCase().includes(q)
        ) {
          return true;
        }
        if (qDigits.length >= 3) {
          const pDigits = String(f.lead_phone || '').replace(/\D/g, '');
          if (pDigits.includes(qDigits)) return true;
          if (qDigits.length >= 10 && pDigits.endsWith(qDigits.slice(-10))) return true;
        }
        const linkedLead = f.lead_id ? leads.find((l) => l.id === f.lead_id) : null;
        if (linkedLead && leadMatchesSearchQuery(linkedLead, searchQuery)) return true;
        return false;
      });
    }

    const missedItems = [];
    const todayItems = [];
    const upcomingItems = [];
    const doneItems = [];

    items.forEach((item) => {
      if (item.status === 'completed') {
        doneItems.push(item);
      } else {
        const urgency = getFollowUpUrgency(item.due_date);
        if (urgency === 'overdue') {
          missedItems.push(item);
        } else if (urgency === 'today') {
          todayItems.push(item);
        } else {
          upcomingItems.push(item);
        }
      }
    });

    missedItems.sort((a, b) => new Date(a.due_date) - new Date(b.due_date));
    todayItems.sort((a, b) => new Date(a.due_date) - new Date(b.due_date));
    upcomingItems.sort((a, b) => new Date(a.due_date) - new Date(b.due_date));
    doneItems.sort((a, b) => new Date(b.completed_at || b.due_date) - new Date(a.completed_at || a.due_date));

    const resolveToLead = (item) => {
      const matched = item.lead_id
        ? leads.find((l) => String(l.id) === String(item.lead_id))
        : item.lead_name
          ? leads.find((l) => l.name?.toLowerCase() === item.lead_name?.toLowerCase())
          : null;
      if (matched) return matched;
      if (item.lead && item.lead.id) return item.lead;
      return {
        id: item.lead_id || item.id,
        name: item.lead_name || 'Prospect',
        phone: item.lead_phone || '',
        email: item.lead_email || '',
        city: '',
        stage: columns[0]?.id || 'new',
        assigned_to: item.created_by || '',
        created_at: item.created_at || item.due_date,
        date: item.created_at || item.due_date
      };
    };

    const mapFollowUpCards = (itemList) =>
      itemList.map((item) => ({ ...resolveToLead(item), _followUp: item }));

    return {
      missed: mapFollowUpCards(missedItems),
      today: mapFollowUpCards(todayItems),
      upcoming: mapFollowUpCards(upcomingItems),
      done: mapFollowUpCards(doneItems)
    };
  }, [followUps, leads, searchQuery, columns, followUpScope, followUpOwnerFilter, selectedFilterUser, canViewFollowUps, currentUser, followUpNowTick]);

  const followUpColumns = useMemo(() => [
    { id: 'missed', label: 'Missed', items: followUpColumnsData.missed, isMissed: true },
    { id: 'today', label: 'Today', items: followUpColumnsData.today },
    { id: 'upcoming', label: 'Upcoming', items: followUpColumnsData.upcoming },
    { id: 'done', label: 'Done', items: followUpColumnsData.done, isDone: true }
  ], [followUpColumnsData]);

  useEffect(() => {
    if (!isDetailOpen || !selectedLead) return;

    if (isTourDemo) {
      const demoActs = Array.isArray(tourDemoData?.activities) ? tourDemoData.activities : [];
      const matching = demoActs.filter(
        (a) =>
          (selectedLead.name && String(a.lead_name || '').toLowerCase() === String(selectedLead.name).toLowerCase()) ||
          (selectedLead.id && a.lead_id === selectedLead.id)
      );
      setLeadActivities(
        matching.length > 0
          ? matching
          : [
              {
                id: `demo-act-open-${selectedLead.id}`,
                lead_id: selectedLead.id,
                lead_name: selectedLead.name,
                type: 'lead_created',
                to_stage: columns.find((c) => c.id === selectedLead.stage)?.label || 'New Leads',
                description: `Lead added via ${selectedLead.source || 'Direct'}`,
                created_at: selectedLead.created_at || new Date().toISOString()
              }
            ]
      );
      setIsLoadingActivities(false);
      return undefined;
    }

    let isMounted = true;
    setIsLoadingActivities(true);

    const loadActivities = async () => {
      try {
        const acts = await fetchLeadActivities(selectedLead);
        if (isMounted) {
          setLeadActivities(acts);
          setIsLoadingActivities(false);
        }
      } catch (err) {
        if (isMounted) setIsLoadingActivities(false);
      }
    };

    loadActivities();

    const handleLogged = (e) => {
      const newAct = e.detail;
      if (
        newAct &&
        ((selectedLead.id && newAct.lead_id === selectedLead.id) ||
          (selectedLead.name && newAct.lead_name === selectedLead.name))
      ) {
        setLeadActivities((prev) => [newAct, ...prev.filter((a) => a.id !== newAct.id)]);
      }
    };

    window.addEventListener('crm-activity-logged', handleLogged);
    return () => {
      isMounted = false;
      window.removeEventListener('crm-activity-logged', handleLogged);
    };
  }, [isDetailOpen, selectedLead]);

  const copyToClipboard = (text, fieldName) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  // Animated Column Shifting State
  const [animatingLeads, setAnimatingLeads] = useState({});
  const suppressAllEntranceRef = useRef(false);
  const suppressEntranceRef = useRef(new Set());

  // Custom Stage Dropdown Open State (by Lead ID)
  const [openDropdownLeadId, setOpenDropdownLeadId] = useState(null);
  const [dropdownDirection, setDropdownDirection] = useState('down');

  // Custom Assignee Dropdown Open State (by Lead ID)
  const [openAssigneeLeadId, setOpenAssigneeLeadId] = useState(null);
  const [assigneeDirection, setAssigneeDirection] = useState('down');

  // Team members list for assignee dropdown
  const [teamMembers, setTeamMembers] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData.usersList) ? tourDemoData.usersList : []
  );

  // Drag and Drop & Auto-scroll State
  const boardRef = useRef(null);
  const [draggedLeadId, setDraggedLeadId] = useState(null);
  const [dragOverColumnId, setDragOverColumnId] = useState(null);
  const justDraggedRef = useRef(false);
  const inFlightAutomationsRef = useRef(new Set());
  // Lead Card Automation Countdown Strips State: { [leadId]: { leadId, targetStageId, stageName, items: { whatsapp, email, meta } } }
  const [cardAutomations, setCardAutomations] = useState({});
  const automationTimersRef = useRef({});

  // Flush any pending card automations immediately (e.g. on unmount or tab close)
  const flushPendingAutomations = useCallback(() => {
    Object.entries(automationTimersRef.current).forEach(([leadId, timer]) => {
      if (timer && !timer.isFlushed && typeof timer.runDispatches === 'function') {
        timer.isFlushed = true;
        if (timer.intervalId) {
          clearInterval(timer.intervalId);
          timer.intervalId = null;
        }
        try {
          console.log(`[Auto-Flush] Flushing pending automation for lead: ${leadId}`);
          timer.runDispatches();
        } catch (err) {
          console.error(`[Auto-Flush] Failed for lead ${leadId}:`, err);
        }
      }
    });
  }, []);

  // Clean up and auto-flush active automations on component unmount (tab switch) or browser exit
  useEffect(() => {
    const handleBeforeUnload = () => {
      flushPendingAutomations();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);

      // Immediately flush and dispatch any pending automations when navigating away from LeadsView
      flushPendingAutomations();

      // Clear any remaining dismiss timeouts
      Object.values(automationTimersRef.current).forEach((t) => {
        if (t?.dismissTimeoutId) clearTimeout(t.dismissTimeoutId);
      });
    };
  }, [flushPendingAutomations]);

  const draggedLead = useMemo(() => {
    if (!draggedLeadId) return null;
    return leads.find((l) => l.id === draggedLeadId) || null;
  }, [leads, draggedLeadId]);

  // Auto-scroll loop
  const scrollVelocityRef = useRef(0);
  const scrollAnimationIdRef = useRef(null);

  const startAutoScroll = () => {
    if (scrollAnimationIdRef.current) return;
    const loop = () => {
      if (boardRef.current && scrollVelocityRef.current !== 0) {
        boardRef.current.scrollLeft += scrollVelocityRef.current;
      }
      scrollAnimationIdRef.current = requestAnimationFrame(loop);
    };
    scrollAnimationIdRef.current = requestAnimationFrame(loop);
  };

  const stopAutoScroll = () => {
    if (scrollAnimationIdRef.current) {
      cancelAnimationFrame(scrollAnimationIdRef.current);
      scrollAnimationIdRef.current = null;
    }
    scrollVelocityRef.current = 0;
  };

  useEffect(() => {
    const handleDocumentMouseDown = (e) => {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag !== 'input' && tag !== 'textarea') {
        if (window.getSelection && !window.getSelection().isCollapsed) {
          window.getSelection().removeAllRanges();
        }
      }
    };
    document.addEventListener('mousedown', handleDocumentMouseDown);
    return () => {
      stopAutoScroll();
      document.removeEventListener('mousedown', handleDocumentMouseDown);
    };
  }, []);

  // Keyboard horizontal scrolling controls (smooth full-column ~320px steps)
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Ignore if user is typing in an input, textarea, select, or if a modal/drawer is open
      const activeEl = document.activeElement;
      const tag = activeEl?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        activeEl?.isContentEditable ||
        isModalOpen ||
        isDetailOpen
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        if (boardRef.current) {
          e.preventDefault();
          boardRef.current.scrollBy({ left: -320, behavior: 'smooth' });
        }
      } else if (e.key === 'ArrowRight') {
        if (boardRef.current) {
          e.preventDefault();
          boardRef.current.scrollBy({ left: 320, behavior: 'smooth' });
        }
      }
    };

    if (!isActive) return;
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isActive, isModalOpen, isDetailOpen]);

  const handleDragStart = (e, lead) => {
    if (isMobileScreen || searchQuery.trim()) {
      e.preventDefault();
      return;
    }
    if (e.target.closest('button, input, select, .lead-card-assign-wrap, .stage-custom-trigger, .lead-card-delete-btn')) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    setDraggedLeadId(lead.id);
    justDraggedRef.current = true;
    e.dataTransfer.setData('text/plain', lead.id);
    e.dataTransfer.effectAllowed = 'move';

    const cardElement = e.currentTarget.closest('.lead-card-item') || e.currentTarget;
    if (cardElement && e.dataTransfer.setDragImage) {
      const rect = cardElement.getBoundingClientRect();
      const offsetX = Math.min(Math.max(20, e.clientX - rect.left), rect.width - 20);
      const offsetY = Math.min(Math.max(16, e.clientY - rect.top), rect.height - 16);
      e.dataTransfer.setDragImage(cardElement, offsetX, offsetY);
    }

    setOpenDropdownLeadId(null);
    setOpenAssigneeLeadId(null);
  };

  const handleDragEnd = () => {
    setDraggedLeadId(null);
    setDragOverColumnId(null);
    stopAutoScroll();
    setTimeout(() => {
      justDraggedRef.current = false;
    }, 150);
  };

  const handleBoardDragOver = (e) => {
    if (isMobileScreen) return;
    e.preventDefault();
    if (!boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    const x = e.clientX;
    const edgeThreshold = 100;
    const maxSpeed = 16;

    // Near left edge of board
    if (x < rect.left + edgeThreshold && x >= rect.left - 50) {
      const distance = Math.max(0, rect.left + edgeThreshold - x);
      const intensity = distance / edgeThreshold;
      scrollVelocityRef.current = -Math.max(4, Math.round(intensity * maxSpeed));
      startAutoScroll();
    }
    // Near right edge of board
    else if (x > rect.right - edgeThreshold && x <= rect.right + 50) {
      const distance = Math.max(0, x - (rect.right - edgeThreshold));
      const intensity = distance / edgeThreshold;
      scrollVelocityRef.current = Math.max(4, Math.round(intensity * maxSpeed));
      startAutoScroll();
    } else {
      scrollVelocityRef.current = 0;
    }

    // Vertical auto-scroll for tall columns
    const colCards = e.target.closest?.('.leads-column-cards');
    if (colCards) {
      const colRect = colCards.getBoundingClientRect();
      const y = e.clientY;
      if (y < colRect.top + 60 && y >= colRect.top) {
        colCards.scrollTop -= 8;
      } else if (y > colRect.bottom - 60 && y <= colRect.bottom) {
        colCards.scrollTop += 8;
      }
    }
  };

  const handleColumnDragOver = (e, columnId) => {
    if (isMobileScreen) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumnId !== columnId) {
      setDragOverColumnId(columnId);
    }
  };

  const handleColumnDrop = async (e, targetColumnId) => {
    if (isMobileScreen) return;
    e.preventDefault();
    e.stopPropagation();
    stopAutoScroll();
    setDragOverColumnId(null);

    const leadId = e.dataTransfer.getData('text/plain') || draggedLeadId;
    if (!leadId) return;

    const leadToMove = leads.find((l) => l.id === leadId);
    if (!leadToMove || leadToMove.stage === targetColumnId) {
      setDraggedLeadId(null);
      return;
    }

    justDraggedRef.current = true;
    setTimeout(() => {
      justDraggedRef.current = false;
    }, 150);

    // Optimistic local state update - prepend moved lead to top of list (skip entrance replay)
    suppressEntranceRef.current.add(leadId);
    const movedLead = { ...leadToMove, stage: targetColumnId };
    setLeads((prev) => [movedLead, ...prev.filter((l) => l.id !== leadId)]);
    const oldBucket = resolveColumnBucketId(leadToMove.stage, columns);
    const newBucket = resolveColumnBucketId(targetColumnId, columns);
    if (oldBucket !== newBucket) {
      adjustColumnPaginationCounts({ [oldBucket]: -1, [newBucket]: 1 });
    }
    setDraggedLeadId(null);

    // Record activity for recent activity feed
    recordActivity({
      type: 'stage_change',
      leadId: leadToMove.id,
      leadName: leadToMove.name,
      fromStage: leadToMove.stage,
      toStage: targetColumnId,
      assignedTo: leadToMove.assigned_to || leadToMove.assignedTo,
      userName: currentUser?.name
    });

    // Trigger WhatsApp stage automation if configured
    triggerStageAutomation(leadToMove, targetColumnId);

    // Persist stage update in Supabase
    try {
      if (activeCompanyId) {
        const { error } = await supabase
          .from('leads')
          .update({ stage: targetColumnId })
          .eq('id', leadId)
          .eq('company_id', activeCompanyId);

        if (error) {
          console.error('Error updating lead stage on drop:', error);
          // Revert on error
          setLeads((prev) => [leadToMove, ...prev.filter((l) => l.id !== leadId)]);
          if (oldBucket !== newBucket) {
            adjustColumnPaginationCounts({ [oldBucket]: 1, [newBucket]: -1 });
          }
        }
      }
    } catch (err) {
      console.error('Network error on lead drop:', err);
    }
  };

  // Multi-Pipeline States
  const [pipelinesList, setPipelinesList] = useState(() => {
    if (isTourDemo && Array.isArray(tourDemoData.pipelinesList)) return tourDemoData.pipelinesList;
    const parsed = readTenantCache(cachedPipelinesKey, [], activeCompanyId);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const list = pipelineType === 'cold'
        ? parsed.filter((p) => p.pipeline_type === 'cold')
        : parsed;
      return [...list].sort((a, b) => {
        const aCold = a.pipeline_type === 'cold' ? 1 : 0;
        const bCold = b.pipeline_type === 'cold' ? 1 : 0;
        if (aCold !== bCold) return aCold - bCold;
        return (b.is_default ? 1 : 0) - (a.is_default ? 1 : 0);
      });
    }
    return [];
  });
  const [pipelinesReady, setPipelinesReady] = useState(() => isTourDemo || (Array.isArray(pipelinesList) && pipelinesList.length > 0));
  const [activePipelineId, setActivePipelineId] = useState(() =>
    isTourDemo ? tourDemoData.pipelinesList?.[0]?.id || null : readTenantString(activePipelineIdKey, null, activeCompanyId)
  );

  // Open/close demo Lead Details modal automatically during the Guided Tour
  useEffect(() => {
    if (!isTourDemo || isFollowUpsView) return undefined;
    const handleTourStep = (e) => {
      const { active, stepId } = e?.detail || {};
      if (active && stepId === 'leads-detail-modal') {
        const firstColId = columns[0]?.id;
        const targetLead =
          leads.find((l) => l.pipeline_id === activePipelineId && (!firstColId || l.stage === firstColId)) ||
          leads.find((l) => l.pipeline_id === activePipelineId) ||
          leads[0] ||
          null;
        if (targetLead) {
          setMorphHasOrigin(false);
          setSelectedLead(targetLead);
          setIsDetailOpen(true);
        }
      } else {
        setIsDetailOpen(false);
        setSelectedLead(null);
      }
    };
    window.addEventListener('crm-tour-step-change', handleTourStep);
    return () => window.removeEventListener('crm-tour-step-change', handleTourStep);
  }, [isTourDemo, isFollowUpsView, leads, activePipelineId, columns]);

  // Sync saved custom field template labels when switching pipelines
  useEffect(() => {
    if (isTourDemo || !activeCompanyId) return;
    const key = `crm_lead_extra_field_labels_${activePipelineId || 'default'}`;
    const saved = readTenantCache(key, [], activeCompanyId);
    if (Array.isArray(saved) && saved.length > 0) {
      setNewLeadExtraFields(
        saved.map((label, idx) => ({ id: `saved-${idx}-${Date.now()}`, label: String(label || ''), value: '' }))
      );
    } else {
      setNewLeadExtraFields([]);
    }
  }, [activePipelineId, activeCompanyId]);

  // Persist custom field label template whenever labels change
  useEffect(() => {
    if (isTourDemo || !activeCompanyId) return;
    const labels = Array.from(
      new Set(newLeadExtraFields.map((r) => (r.label || '').trim()).filter(Boolean))
    );
    writeTenantCache(`crm_lead_extra_field_labels_${activePipelineId || 'default'}`, labels, activeCompanyId);
  }, [newLeadExtraFields, activePipelineId, activeCompanyId]);
  const [isPipelineDropdownOpen, setIsPipelineDropdownOpen] = useState(false);
  const [pipelineForms, setPipelineForms] = useState([]);
  const pipelineDropdownRef = useRef(null);

  // Multi-Pipeline Visibility: admins and users with full lead scope see all pipelines;
  // members only see pipelines they are assigned to (via distribution roster or assigned leads)
  const visiblePipelines = useMemo(() => {
    if (!pipelinesList || pipelinesList.length === 0) return [];
    if (currentUser?.role === 'admin' || canViewAllLeads) return pipelinesList;

    const hintLeads = memberPipelineHintLeads.length > 0 ? [...leads, ...memberPipelineHintLeads] : leads;
    const assigned = pipelinesList.filter((pipe) =>
      isUserAssignedToPipeline(pipe, currentUser, hintLeads, pipelineForms)
    );

    if (assigned.length > 0) return assigned;
    // Fallback if no specific pipeline matched: default sales pipeline
    const fallback =
      pipelinesList.find((p) => p.is_default && p.pipeline_type !== 'cold') ||
      pipelinesList.find((p) => p.pipeline_type !== 'cold') ||
      pipelinesList[0];
    return fallback ? [fallback] : [];
  }, [pipelinesList, currentUser, canViewAllLeads, leads, memberPipelineHintLeads, pipelineForms]);

  const activePipeline = useMemo(() => {
    return visiblePipelines.find((p) => p.id === activePipelineId) || visiblePipelines[0] || pipelinesList.find((p) => p.id === activePipelineId) || pipelinesList[0];
  }, [visiblePipelines, pipelinesList, activePipelineId]);

  const isColdPipeline = activePipeline?.pipeline_type === 'cold';
  const effectivePipelineType = isColdPipeline ? 'cold' : 'sales';
  const entitySingular = isColdPipeline ? 'Prospect' : 'Lead';
  const entityPlural = isColdPipeline ? 'Prospects' : 'Leads';

  const activePipelineFields = useMemo(() => {
    return getPipelineFields(activePipeline, effectivePipelineType);
  }, [activePipeline, effectivePipelineType]);

  const cardFields = useMemo(() => {
    return activePipelineFields.filter((f) => f.show_on_card && f.key !== 'name');
  }, [activePipelineFields]);

  const cardFieldsByPipelineId = useMemo(() => {
    const map = new Map();
    for (const pipe of pipelinesList || []) {
      if (!pipe?.id) continue;
      map.set(
        pipe.id,
        getPipelineFields(pipe, pipe.pipeline_type === 'cold' ? 'cold' : 'sales').filter(
          (f) => f.show_on_card && f.key !== 'name'
        )
      );
    }
    return map;
  }, [pipelinesList]);


  // Fetch dynamic pipelines from Supabase & subscribe to realtime
  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) {
      setPipelinesReady(true);
      return;
    }

    const fetchPipelines = async () => {
      try {
        const [{ data, error }, { data: formsData }] = await Promise.all([
          supabase
            .from('pipelines')
            .select('*')
            .eq('company_id', companyId)
            .order('is_default', { ascending: false }),
          supabase
            .from('connected_forms')
            .select('form_id, form_name, pipeline_id')
            .eq('company_id', companyId)
        ]);

        if (formsData && isMounted) {
          setPipelineForms(formsData);
        }

        const rawList = data || [];
        const baseList = pipelineType === 'cold'
          ? rawList.filter((p) => p.pipeline_type === 'cold')
          : rawList;
        const targetPipelines = [...baseList].sort((a, b) => {
          const aCold = a.pipeline_type === 'cold' ? 1 : 0;
          const bCold = b.pipeline_type === 'cold' ? 1 : 0;
          if (aCold !== bCold) return aCold - bCold;
          return (b.is_default ? 1 : 0) - (a.is_default ? 1 : 0);
        });

        if (!error && isMounted) {
          pipelinesLoadedRef.current = true;
          setPipelinesList(targetPipelines);
          writeTenantCache(cachedPipelinesKey, targetPipelines, companyId);

          if (targetPipelines.length > 0) {
            const savedId = readTenantString(activePipelineIdKey, null, companyId);
            const targetPipe =
              targetPipelines.find((p) => p.id === (activePipelineId || savedId)) ||
              targetPipelines.find((p) => p.is_default && p.pipeline_type !== 'cold') ||
              targetPipelines.find((p) => p.pipeline_type !== 'cold') ||
              targetPipelines[0];

            if (targetPipe) {
              setActivePipelineId(targetPipe.id);
              writeTenantString(activePipelineIdKey, targetPipe.id, companyId);

              if (targetPipe.stages && Array.isArray(targetPipe.stages) && targetPipe.stages.length > 0) {
                const sorted = [...targetPipe.stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
                setColumns(sorted);
                writeTenantCache(pipelineColumnsKey, sorted, companyId);
                const entryCol = sorted.find((s) => s.is_entry) || sorted.find((s) => s.id === 'new') || sorted[0];
                if (entryCol?.id) {
                  setNewLeadStage((prev) => (sorted.some((c) => c.id === prev) ? prev : entryCol.id));
                }
              }
            }

            if (targetPipelines.length > 1 && !canViewAllLeads) {
              const terms = getAssigneeFilterTerms(currentUser);
              if (terms.length > 0) {
                const orClauses = terms
                  .map((t) => `assigned_to.ilike."${escapePostgrestQuoted(escapeIlikeExact(t))}"`)
                  .join(',');
                supabase
                  .from('leads')
                  .select('pipeline_id, form_id, assigned_to')
                  .eq('company_id', companyId)
                  .or(orClauses)
                  .limit(300)
                  .then(({ data: hintRows }) => {
                    if (isMounted && Array.isArray(hintRows)) {
                      setMemberPipelineHintLeads(hintRows);
                    }
                  });
              }
            }
          } else {
            setActivePipelineId(null);
            setColumns([]);
            setIsLoading(false);
          }
        }
      } catch (err) {
        console.warn('Error fetching dynamic pipelines:', err);
      } finally {
        if (isMounted) setPipelinesReady(true);
      }
    };

    fetchPipelines();

    const pipeChannel = supabase
      .channel(`pipeline-stages-realtime-${pipelineType}-${viewMode}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pipelines', filter: `company_id=eq.${companyId}` },
        () => {
          if (!isMounted) return;
          fetchPipelines();
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(pipeChannel);
    };
  }, [pipelineType, cachedPipelinesKey, activePipelineIdKey, pipelineColumnsKey, activeCompanyId]);

  const handleSelectPipeline = (pipeId) => {
    suppressEntranceRef.current.clear();
    suppressAllEntranceRef.current = false;
    setActivePipelineId(pipeId);
    setIsPipelineDropdownOpen(false);
    writeTenantString(activePipelineIdKey, pipeId, activeCompanyId);

    const pipe = pipelinesList.find((p) => p.id === pipeId);
    if (pipe?.stages && Array.isArray(pipe.stages) && pipe.stages.length > 0) {
      const sorted = [...pipe.stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setColumns(sorted);
      writeTenantCache(pipelineColumnsKey, sorted, activeCompanyId);
      const entryCol = sorted.find((s) => s.is_entry) || sorted.find((s) => s.id === 'new') || sorted[0];
      if (entryCol?.id) {
        setNewLeadStage(entryCol.id);
      }
    }
  };

  // Automatically align activePipelineId with visible pipelines for assigned members
  useEffect(() => {
    if (visiblePipelines.length > 0) {
      const isCurrentValid = visiblePipelines.some((p) => p.id === activePipelineId);
      if (!isCurrentValid) {
        const nextPipe =
          visiblePipelines.find((p) => p.is_default && p.pipeline_type !== 'cold') ||
          visiblePipelines.find((p) => p.pipeline_type !== 'cold') ||
          visiblePipelines[0];
        if (nextPipe) {
          handleSelectPipeline(nextPipe.id);
        }
      }
    }
  }, [visiblePipelines, activePipelineId]);

  // Handle manual cancel of active automation countdown on lead card
  const handleCancelCardAutomation = (leadId, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (automationTimersRef.current[leadId]) {
      if (automationTimersRef.current[leadId].intervalId) {
        clearInterval(automationTimersRef.current[leadId].intervalId);
      }
      if (automationTimersRef.current[leadId].dismissTimeoutId) {
        clearTimeout(automationTimersRef.current[leadId].dismissTimeoutId);
      }
      delete automationTimersRef.current[leadId];
    }
    setCardAutomations((prev) => {
      const next = { ...prev };
      delete next[leadId];
      return next;
    });
  };

  // Trigger Stage Automations (WhatsApp, Email & Meta CAPI) with visual countdown on card footer
  const triggerStageAutomation = async (lead, targetStageId) => {
    if (!lead || !targetStageId) return;

    // Deduplication lock: block duplicate triggers for the same lead + stage within 6s
    const lockKey = `${lead.id || lead.phone || lead.email}_${targetStageId}`;
    if (inFlightAutomationsRef.current.has(lockKey)) {
      return;
    }
    inFlightAutomationsRef.current.add(lockKey);
    setTimeout(() => {
      inFlightAutomationsRef.current.delete(lockKey);
    }, 6000);

    try {
      let pipes = pipelinesList;
      if (!Array.isArray(pipes) || pipes.length === 0) {
        const cached = readTenantCache('crm_cached_pipelines', [], activeCompanyId);
        if (Array.isArray(cached) && cached.length > 0) pipes = cached;
      }

      const targetPipe = (pipes || []).find(p => (p.stages || []).some(s => s.id === targetStageId))
        || (pipes || []).find(p => (p.stage_automations || []).some(a => a.stage_id === targetStageId))
        || (pipes || []).find(p => p.id === (lead.pipeline_id || activePipelineId))
        || (pipes || []).find(p => p.id === activePipelineId)
        || (pipes || []).find(p => p.is_default)
        || (pipes || [])[0];

      const pipeId = targetPipe?.id || lead.pipeline_id || activePipelineId;

      if (!targetPipe || !Array.isArray(targetPipe.stage_automations)) {
        inFlightAutomationsRef.current.delete(lockKey);
        return;
      }

      const auto = targetPipe.stage_automations.find(a => a.stage_id === targetStageId);
      if (!auto) {
        inFlightAutomationsRef.current.delete(lockKey);
        return;
      }

      const stageObj = (targetPipe.stages || []).find(s => s.id === targetStageId);
      const stageName = stageObj?.label || targetStageId;

      const isWaActive = Boolean(auto.is_active && auto.template_name && lead.phone);
      const isEmailActive = Boolean(auto.email_active && auto.email_template_id && lead.email);
      const isMetaActive = Boolean(auto.meta_capi_active && (auto.meta_capi_event || 'QualifiedLead'));

      // If no automations are active for this stage & lead, exit
      if (!isWaActive && !isEmailActive && !isMetaActive) {
        inFlightAutomationsRef.current.delete(lockKey);
        return;
      }

      console.log('[Stage Automation] Triggered for:', lead.name, 'stage:', stageName, {
        isWaActive,
        isEmailActive,
        isMetaActive,
        pipeline: targetPipe.name
      });

      // Clean up previous timers if user moved this card repeatedly
      if (automationTimersRef.current[lead.id]) {
        if (automationTimersRef.current[lead.id].intervalId) {
          clearInterval(automationTimersRef.current[lead.id].intervalId);
        }
        if (automationTimersRef.current[lead.id].dismissTimeoutId) {
          clearTimeout(automationTimersRef.current[lead.id].dismissTimeoutId);
        }
      }

      // Initialize the stacked items for this lead card
      const initialItems = {};
      if (isWaActive) {
        initialItems.whatsapp = {
          id: 'whatsapp',
          status: 'countdown',
          countdown: 5,
          templateName: auto.template_name,
          error: null
        };
      }
      if (isEmailActive) {
        initialItems.email = {
          id: 'email',
          status: 'countdown',
          countdown: 5,
          templateId: auto.email_template_id,
          error: null
        };
      }
      if (isMetaActive) {
        initialItems.meta = {
          id: 'meta',
          status: 'countdown',
          countdown: 5,
          eventName: auto.meta_capi_event || 'QualifiedLead',
          error: null
        };
      }

      setCardAutomations((prev) => ({
        ...prev,
        [lead.id]: {
          leadId: lead.id,
          targetStageId,
          stageName,
          items: initialItems
        }
      }));

      let currentSeconds = 5;

      const runDispatches = async () => {
        // Mark as flushed to prevent duplicate execution
        if (automationTimersRef.current[lead.id]) {
          automationTimersRef.current[lead.id].isFlushed = true;
          if (automationTimersRef.current[lead.id].intervalId) {
            clearInterval(automationTimersRef.current[lead.id].intervalId);
            automationTimersRef.current[lead.id].intervalId = null;
          }
        }

        // Transition active items to 'sending'
        setCardAutomations((prev) => {
          if (!prev[lead.id]) return prev;
          const currentItems = prev[lead.id].items;
          const sendingItems = {};
          for (const key of Object.keys(currentItems)) {
            sendingItems[key] = { ...currentItems[key], status: 'sending', countdown: 0 };
          }
          return {
            ...prev,
            [lead.id]: {
              ...prev[lead.id],
              items: sendingItems
            }
          };
        });

        const updateItem = (itemKey, status, error = null) => {
          setCardAutomations((prev) => {
            if (!prev[lead.id]) return prev;
            return {
              ...prev,
              [lead.id]: {
                ...prev[lead.id],
                items: {
                  ...prev[lead.id].items,
                  [itemKey]: {
                    ...prev[lead.id].items[itemKey],
                    status,
                    error
                  }
                }
              }
            };
          });
        };

        const promises = [];

        // 1. WhatsApp Dispatch
        if (isWaActive) {
          promises.push((async () => {
            try {
              const waRes = await sendWhatsAppMessage({
                to: lead.phone,
                leadName: lead.name,
                templateName: auto.template_name,
                leadId: lead.id,
                pipelineId: pipeId,
                stageId: targetStageId,
                isAutomated: true
              });

              if (waRes?.skipped) {
                updateItem('whatsapp', 'sent');
                return;
              }

              recordActivity({
                type: 'whatsapp_sent',
                leadId: lead.id,
                leadName: lead.name,
                toStage: targetStageId,
                details: `Automated WhatsApp "${auto.template_name}" sent on reaching stage "${stageName}"`,
                userName: 'Automation'
              });

              addNotification({
                type: 'whatsapp_automation',
                title: 'WhatsApp Automation Sent',
                message: `Sent "${auto.template_name}" to ${lead.name} (${lead.phone}) on entering "${stageName}".`,
                leadId: lead.id,
                timestamp: new Date().toISOString()
              });

              updateItem('whatsapp', 'sent');
            } catch (waErr) {
              console.warn(`Stage automation WhatsApp dispatch error for ${lead.name}:`, waErr);
              updateItem('whatsapp', 'failed', waErr?.message || 'Failed');
            }
          })());
        }

        // 2. Email Dispatch
        if (isEmailActive) {
          promises.push((async () => {
            try {
              const emailTmpls = await fetchEmailTemplates();
              const targetTmpl = Array.isArray(emailTmpls) ? emailTmpls.find(t => t.id === auto.email_template_id) : null;
              if (targetTmpl) {
                const res = await sendEmailViaResend({
                  to: lead.email,
                  leadName: lead.name,
                  template: targetTmpl,
                  templateName: targetTmpl.name,
                  subject: targetTmpl.subject,
                  html: targetTmpl.body_html,
                  lead: {
                    ...lead,
                    stage: stageName
                  },
                  leadId: lead.id,
                  pipelineId: pipeId,
                  stageId: targetStageId,
                  isAutomated: true
                });

                if (res?.skipped) {
                  updateItem('email', 'sent');
                  return;
                }

                if (res.success) {
                  recordActivity({
                    type: 'email_sent',
                    leadId: lead.id,
                    leadName: lead.name,
                    toStage: targetStageId,
                    details: `Automated Email "${targetTmpl.name}" sent to ${lead.email} on reaching stage "${stageName}"`,
                    userName: 'Automation'
                  });

                  addNotification({
                    type: 'email_automation',
                    title: 'Email Automation Sent',
                    message: `Sent "${targetTmpl.name}" to ${lead.name} (${lead.email}) on entering "${stageName}".`,
                    leadId: lead.id,
                    timestamp: new Date().toISOString()
                  });

                  updateItem('email', 'sent');
                } else {
                  console.warn(`Stage automation Email failed for ${lead.name}:`, res.error);
                  addNotification({
                    type: 'email_automation',
                    title: 'Email Automation Failed',
                    message: `Failed sending "${targetTmpl.name}" to ${lead.name}: ${res.error || 'Check Resend settings'}`,
                    leadId: lead.id,
                    timestamp: new Date().toISOString()
                  });

                  updateItem('email', 'failed', res.error || 'Failed');
                }
              } else {
                updateItem('email', 'failed', 'Template not found');
              }
            } catch (emailErr) {
              console.warn(`Stage automation Email dispatch error for ${lead.name}:`, emailErr);
              updateItem('email', 'failed', emailErr?.message || 'Failed');
            }
          })());
        }

        // 3. Meta Conversions API (CAPI) Dispatch
        if (isMetaActive) {
          promises.push((async () => {
            try {
              const eventToFire = auto.meta_capi_event || 'QualifiedLead';
              const capiRes = await sendMetaCapiEvent({
                lead,
                eventName: eventToFire,
                stageId: targetStageId,
                stageName: stageName,
                pipelineId: pipeId,
                pipelineName: targetPipe.name,
                createdBy: currentUser?.name || 'Automation'
              });

              if (capiRes?.success && !capiRes?.skipped) {
                recordActivity({
                  type: 'meta_capi_sent',
                  leadId: lead.id,
                  leadName: lead.name,
                  toStage: targetStageId,
                  details: `Synced milestone "${eventToFire}" to Meta Conversions API on entering stage "${stageName}"`,
                  userName: 'Meta CAPI'
                });

                addNotification({
                  type: 'meta_capi',
                  title: 'Meta CAPI Milestone Synced',
                  message: `Reported "${eventToFire}" to Meta for ${lead.name} on entering "${stageName}".`,
                  leadId: lead.id,
                  timestamp: new Date().toISOString()
                });

                updateItem('meta', 'sent');
              } else {
                updateItem('meta', 'failed', capiRes?.error || 'Failed');
              }
            } catch (capiErr) {
              console.warn(`Stage automation Meta CAPI dispatch error for ${lead.name}:`, capiErr);
              updateItem('meta', 'failed', capiErr?.message || 'Failed');
            }
          })());
        }

        await Promise.allSettled(promises);

        // Auto-dismiss the completed strips after 3.5 seconds
        const dismissTimeoutId = setTimeout(() => {
          setCardAutomations((prev) => {
            const next = { ...prev };
            delete next[lead.id];
            return next;
          });
          if (automationTimersRef.current[lead.id]) {
            delete automationTimersRef.current[lead.id];
          }
        }, 3500);

        if (automationTimersRef.current[lead.id]) {
          automationTimersRef.current[lead.id].dismissTimeoutId = dismissTimeoutId;
        }
      };

      const intervalId = setInterval(() => {
        currentSeconds -= 1;
        if (currentSeconds > 0) {
          setCardAutomations((prev) => {
            if (!prev[lead.id]) return prev;
            const currentItems = prev[lead.id].items;
            const updated = {};
            for (const key of Object.keys(currentItems)) {
              updated[key] = { ...currentItems[key], countdown: currentSeconds };
            }
            return {
              ...prev,
              [lead.id]: {
                ...prev[lead.id],
                items: updated
              }
            };
          });
        } else {
          clearInterval(intervalId);
          runDispatches();
        }
      }, 1000);

      automationTimersRef.current[lead.id] = {
        intervalId,
        dismissTimeoutId: null,
        runDispatches,
        isFlushed: false
      };
    } catch (err) {
      console.warn(`Stage automation dispatch setup error for ${lead.name}:`, err);
    }
  };

  // Fetch team members from crm_users
  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) {
      setPipelinesReady(true);
      return;
    }
    const fetchTeam = async () => {
      try {
        let { data, error } = await supabase
          .from('crm_users')
          .select('id, name, email, role, incentive_percent, incentive_rates')
          .eq('company_id', companyId)
          .order('name', { ascending: true });
        if (error && isMissingRevenueSchemaError(error)) {
          const fallback = await supabase
            .from('crm_users')
            .select('id, name, email, role')
            .eq('company_id', companyId)
            .order('name', { ascending: true });
          data = fallback.data;
          error = fallback.error;
        }
        if (!error && isMounted && data) {
          setTeamMembers(data);
        }
      } catch (err) {
        console.warn('Error fetching team members:', err);
      }
    };
    fetchTeam();
    return () => {
      isMounted = false;
    };
  }, [activeCompanyId]);

  // Outside click listener to auto-close dropdowns
  useEffect(() => {
    if (!openDropdownLeadId && !openAssigneeLeadId && !isPipelineDropdownOpen) return;
    const handleOutsideClick = (e) => {
      setOpenDropdownLeadId(null);
      setOpenAssigneeLeadId(null);
      if (pipelineDropdownRef.current && !pipelineDropdownRef.current.contains(e.target)) {
        setIsPipelineDropdownOpen(false);
      }
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, [openDropdownLeadId, openAssigneeLeadId, isPipelineDropdownOpen]);

  // Bulk dropdowns outside click listener
  useEffect(() => {
    if (!isBulkStageMenuOpen && !isBulkAssigneeMenuOpen) return;
    const handleOutsideBulkClick = (e) => {
      if (bulkStageDropdownRef.current && !bulkStageDropdownRef.current.contains(e.target)) {
        setIsBulkStageMenuOpen(false);
      }
      if (bulkAssigneeDropdownRef.current && !bulkAssigneeDropdownRef.current.contains(e.target)) {
        setIsBulkAssigneeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideBulkClick);
    return () => document.removeEventListener('mousedown', handleOutsideBulkClick);
  }, [isBulkStageMenuOpen, isBulkAssigneeMenuOpen]);

  // Escape key listener to clear bulk selection (only when tab is active)
  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && selectedLeadIds.size > 0) {
        setSelectedLeadIds(new Set());
        setLastSelectedLeadId(null);
        setIsBulkStageMenuOpen(false);
        setIsBulkAssigneeMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, selectedLeadIds.size]);

  // Close transient overlays & stop CSS entrance replay whenever this keep-alive tab goes inactive
  useEffect(() => {
    if (isActive) return;
    suppressAllEntranceRef.current = true;
    setIsFilterDropdownOpen(false);
    setIsByUserMenuOpen(false);
    setIsReassignedMenuOpen(false);
    setIsReassignedOwnerOpen(false);
    setIsDateDropdownOpen(false);
    setIsPipelineDropdownOpen(false);
    setOpenDropdownLeadId(null);
    setOpenAssigneeLeadId(null);
    setContextMenu(null);
    setIsMobileDrawerOpen(false);
    setIsBulkStageMenuOpen(false);
    setIsBulkAssigneeMenuOpen(false);
    setIsSearchDropdownOpen(false);
    setHighlightedSearchIdx(-1);
    pendingFocusLeadIdRef.current = null;
    setFocusedLeadId(null);
  }, [isActive]);



  // New Lead Form State
  const [newLeadName, setNewLeadName] = useState('');
  const [newLeadPhone, setNewLeadPhone] = useState('');
  const [newLeadEmail, setNewLeadEmail] = useState('');
  const [newLeadStage, setNewLeadStage] = useState(() => {
    const parsed = readTenantCache(pipelineColumnsKey, [], activeCompanyId);
    if (Array.isArray(parsed) && parsed[0]?.id) return parsed[0].id;
    return 'new';
  });

  // Debounce search query for server-side per-column queries while keeping instant client filtering
  useEffect(() => {
    if (!searchQuery.trim()) {
      setDebouncedSearchQuery('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Reset follow-up scroll limits when follow-ups search/scope changes
  useEffect(() => {
    if (filterType === 'followups') {
      setFollowUpLimits({});
    }
  }, [filterType, searchQuery, followUpScope]);

  const adjustColumnPaginationCounts = useCallback((deltas) => {
    setColumnPagination((prev) => {
      let changed = false;
      const next = { ...prev };
      Object.entries(deltas).forEach(([colId, delta]) => {
        if (!delta || !colId || !next[colId]) return;
        next[colId] = {
          ...next[colId],
          totalCount: Math.max(0, (next[colId].totalCount || 0) + delta)
        };
        changed = true;
      });
      return changed ? next : prev;
    });
  }, []);

  const columnIdsKey = useMemo(
    () => columns.map((c) => `${c.id}:${c.is_entry ? 1 : 0}`).join('|'),
    [columns]
  );

  const pipelineFormsKey = useMemo(
    () =>
      (pipelineForms || [])
        .filter((f) => f.pipeline_id === activePipelineId && f.form_id)
        .map((f) => f.form_id)
        .sort()
        .join(','),
    [pipelineForms, activePipelineId]
  );

  const latestBoardContextRef = useRef({});
  latestBoardContextRef.current = {
    columns,
    activePipelineId,
    activePipeline,
    pipelineForms,
    canViewAllLeads,
    filterType,
    selectedFilterUser,
    reassignedFromFilter,
    reassignedOwnerFilter,
    currentUser,
    dateFilter,
    customStartDate,
    customEndDate,
    debouncedSearchQuery,
    leads,
    adjustColumnPaginationCounts
  };

  // Fallback hydration for any optimistic follow-up without an embedded lead object
  useEffect(() => {
    if (isTourDemo) return undefined;
    if (!isFollowUpsView || !activeCompanyId || !Array.isArray(followUps) || followUps.length === 0) return;
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const existingIds = new Set(leads.map((l) => l.id));
    const existingNames = new Set(
      leads.map((l) => String(l.name || '').trim().toLowerCase()).filter(Boolean)
    );

    const missingIds = Array.from(
      new Set(
        followUps
          .filter((f) => !(f?.lead && f.lead.id))
          .map((f) => f.lead_id)
          .filter((id) => id && uuidRegex.test(id) && !existingIds.has(id))
      )
    ).slice(0, 200);

    const missingNames = Array.from(
      new Set(
        followUps
          .filter((f) => {
            if (f?.lead && f.lead.id) return false;
            const hasValidId = f.lead_id && uuidRegex.test(f.lead_id);
            if (hasValidId) return false;
            const n = String(f.lead_name || '').trim().toLowerCase();
            return n && !existingNames.has(n);
          })
          .map((f) => String(f.lead_name || '').trim())
      )
    ).slice(0, 100);

    if (missingIds.length === 0 && missingNames.length === 0) return;

    let isMounted = true;
    const queries = [];
    if (missingIds.length > 0) {
      queries.push(
        supabase
          .from('leads')
          .select('*')
          .eq('company_id', activeCompanyId)
          .in('id', missingIds)
      );
    }
    if (missingNames.length > 0) {
      queries.push(
        supabase
          .from('leads')
          .select('*')
          .eq('company_id', activeCompanyId)
          .in('name', missingNames)
      );
    }

    Promise.all(queries).then((results) => {
      if (!isMounted) return;
      const fetched = [];
      results.forEach(({ data, error }) => {
        if (!error && Array.isArray(data)) {
          fetched.push(...data);
        }
      });
      if (fetched.length === 0) return;
      fetched.forEach((l) => {
        if (l?.id) suppressEntranceRef.current?.add(l.id);
      });
      setLeads((prev) => {
        const seen = new Set(prev.map((l) => l.id));
        const additions = fetched.filter((l) => l?.id && !seen.has(l.id));
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });
    });

    return () => {
      isMounted = false;
    };
  }, [isFollowUpsView, activeCompanyId, followUps, leads]);

  // Fetch only the latest 25 leads per column in Supabase (server-side filtered + exact count)
  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) {
      setIsLoading(false);
      return;
    }

    if (filterType === 'followups') {
      setIsLoading(false);
      return;
    }

    if (!activePipelineId || columns.length === 0) {
      if (pipelinesLoadedRef.current) {
        setLeads([]);
        setColumnPagination({});
        setIsLoading(false);
      }
      return;
    }

    const seq = ++fetchSeqRef.current;
    loadingMoreColsRef.current.clear();

    const boardContextKey = [
      activeCompanyId,
      effectivePipelineType,
      activePipelineId,
      columnIdsKey,
      filterType,
      selectedFilterUser?.id || '',
      reassignedFromFilter || '',
      reassignedOwnerFilter === 'unassigned' ? 'unassigned' : (reassignedOwnerFilter?.id || 'all'),
      dateFilter,
      customStartDate || '',
      customEndDate || '',
      pullRefreshTick
    ].join('|');
    const isSearchOnlyRefresh = lastBoardContextKeyRef.current === boardContextKey;
    lastBoardContextKeyRef.current = boardContextKey;

    const fetchBoardColumns = async () => {
      try {
        if (isSearchOnlyRefresh) {
          setIsSearchRefreshing(true);
        } else {
          setIsLoading(true);
          setIsSearchRefreshing(false);
        }
        const results = await Promise.all(
          columns.map(async (col) => {
            const { data, count, error } = await buildColumnLeadsQuery({
              column: col,
              allColumns: columns,
              companyId,
              pipelineType: effectivePipelineType,
              activePipelineId,
              activePipeline,
              pipelineForms,
              canViewAllLeads,
              filterType,
              currentUser,
              selectedFilterUser,
              reassignedFromFilter,
              reassignedOwnerFilter,
              dateFilter,
              customStartDate,
              customEndDate,
              searchQuery: debouncedSearchQuery
            }).range(0, LEADS_PAGE_SIZE - 1);
            return { colId: col.id, data: data || [], count, error };
          })
        );

        if (!isMounted || seq !== fetchSeqRef.current) return;

        const firstError = results.find((r) => r.error)?.error;
        if (firstError) {
          if (firstError.code === 'PGRST205' || firstError.message?.includes('schema cache')) {
            setTableMissing(true);
          } else {
            console.warn('Supabase per-column fetch error:', firstError.message);
          }
          return;
        }

        setTableMissing(false);
        const seenIds = new Set();
        const merged = [];
        const nextPagination = {};

        results.forEach(({ colId, data, count }) => {
          data.forEach((row) => {
            if (!seenIds.has(row.id)) {
              seenIds.add(row.id);
              merged.push(row);
            }
          });
          const serverTotal = typeof count === 'number' ? count : data.length;
          nextPagination[colId] = {
            totalCount: serverTotal,
            serverOffset: data.length,
            renderLimit: LEADS_PAGE_SIZE,
            hasMore: typeof count === 'number' ? data.length < count && data.length > 0 : data.length === LEADS_PAGE_SIZE,
            isLoadingMore: false
          };
        });

        setLeads(merged);
        setColumnPagination(nextPagination);
        writeTenantCache(cachedLeadsKey, merged.slice(0, Math.max(100, columns.length * LEADS_PAGE_SIZE)), companyId);
      } catch (err) {
        console.warn('Network error fetching column leads from Supabase:', err);
      } finally {
        if (isMounted && seq === fetchSeqRef.current) {
          setIsLoading(false);
          setIsSearchRefreshing(false);
        }
      }
    };

    fetchBoardColumns();

    return () => {
      isMounted = false;
    };
  }, [
    activeCompanyId,
    effectivePipelineType,
    cachedLeadsKey,
    activePipelineId,
    Boolean(activePipeline?.is_default),
    columnIdsKey,
    pipelineFormsKey,
    canViewAllLeads,
    filterType,
    selectedFilterUser?.id,
    reassignedFromFilter,
    reassignedOwnerFilter === 'unassigned' ? 'unassigned' : (reassignedOwnerFilter?.id || 'all'),
    dateFilter,
    customStartDate,
    customEndDate,
    debouncedSearchQuery,
    pullRefreshTick
  ]);

  // Load next 25 leads for a column when scrolled near the bottom
  const loadMoreColumnLeads = useCallback(async (columnId) => {
    if (!activeCompanyId || isLoading || filterType === 'followups') return;
    if (loadingMoreColsRef.current.has(columnId)) return;

    const col = columns.find((c) => c.id === columnId);
    if (!col) return;

    const colMeta = columnPagination[columnId];
    if (colMeta && !colMeta.hasMore) return;

    const offset = colMeta?.serverOffset ?? LEADS_PAGE_SIZE;
    const requestSeq = fetchSeqRef.current;
    const startedAt = Date.now();
    const MIN_LOAD_MORE_MS = 650;

    loadingMoreColsRef.current.add(columnId);
    setColumnPagination((prev) => ({
      ...prev,
      [columnId]: {
        ...(prev[columnId] || { totalCount: offset, serverOffset: offset, renderLimit: LEADS_PAGE_SIZE, hasMore: true }),
        isLoadingMore: true
      }
    }));

    try {
      const { data, count, error } = await buildColumnLeadsQuery({
        column: col,
        allColumns: columns,
        companyId: activeCompanyId,
        pipelineType: effectivePipelineType,
        activePipelineId,
        activePipeline,
        pipelineForms,
        canViewAllLeads,
        filterType,
        currentUser,
        selectedFilterUser,
        reassignedFromFilter,
        reassignedOwnerFilter,
        dateFilter,
        customStartDate,
        customEndDate,
        searchQuery: debouncedSearchQuery
      }).range(offset, offset + LEADS_PAGE_SIZE - 1);

      const elapsed = Date.now() - startedAt;
      if (elapsed < MIN_LOAD_MORE_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_LOAD_MORE_MS - elapsed));
      }

      if (requestSeq !== fetchSeqRef.current) return;

      if (error) {
        console.warn(`Failed loading more leads for column ${columnId}:`, error.message);
        setColumnPagination((prev) => ({
          ...prev,
          [columnId]: {
            ...(prev[columnId] || {}),
            isLoadingMore: false
          }
        }));
        return;
      }

      const fetched = Array.isArray(data) ? data : [];
      fetched.forEach((row) => suppressEntranceRef.current.add(row.id));

      if (fetched.length > 0) {
        setLeads((prev) => {
          const existingIds = new Set(prev.map((l) => l.id));
          const uniqueAdditions = fetched.filter((row) => !existingIds.has(row.id));
          return uniqueAdditions.length > 0 ? [...prev, ...uniqueAdditions] : prev;
        });
      }

      const nextOffset = offset + fetched.length;
      setColumnPagination((prev) => {
        const current = prev[columnId] || { totalCount: nextOffset, serverOffset: offset, renderLimit: LEADS_PAGE_SIZE };
        const serverTotal = typeof count === 'number' ? count : Math.max(current.totalCount || 0, nextOffset);
        const stillHasMore = typeof count === 'number'
          ? nextOffset < count && fetched.length > 0
          : fetched.length === LEADS_PAGE_SIZE;
        return {
          ...prev,
          [columnId]: {
            totalCount: serverTotal,
            serverOffset: nextOffset,
            renderLimit: Math.max(current.renderLimit || LEADS_PAGE_SIZE, nextOffset),
            hasMore: stillHasMore,
            isLoadingMore: false
          }
        };
      });
    } catch (err) {
      console.warn(`Network error loading more leads for column ${columnId}:`, err);
      if (requestSeq === fetchSeqRef.current) {
        setColumnPagination((prev) => ({
          ...prev,
          [columnId]: {
            ...(prev[columnId] || {}),
            isLoadingMore: false
          }
        }));
      }
    } finally {
      loadingMoreColsRef.current.delete(columnId);
    }
  }, [
    activeCompanyId,
    isLoading,
    filterType,
    columns,
    columnPagination,
    effectivePipelineType,
    activePipelineId,
    activePipeline,
    pipelineForms,
    canViewAllLeads,
    currentUser,
    selectedFilterUser,
    reassignedFromFilter,
    reassignedOwnerFilter,
    dateFilter,
    customStartDate,
    customEndDate,
    debouncedSearchQuery,
    pullRefreshTick
  ]);

  const handleColumnScroll = (e, columnId) => {
    const el = e.currentTarget;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= 220) {
      if (filterType === 'followups') {
        setFollowUpLimits((prev) => {
          const current = prev[columnId] || LEADS_PAGE_SIZE;
          return { ...prev, [columnId]: current + LEADS_PAGE_SIZE };
        });
      } else {
        const meta = columnPagination[columnId];
        if (meta && !meta.hasMore) {
          setColumnPagination((prev) => {
            const cur = prev[columnId];
            if (!cur) return prev;
            return {
              ...prev,
              [columnId]: { ...cur, renderLimit: (cur.renderLimit || LEADS_PAGE_SIZE) + LEADS_PAGE_SIZE }
            };
          });
        } else {
          loadMoreColumnLeads(columnId);
        }
      }
    }
  };

  // Subscribe to Realtime Postgres changes independently of pagination filters
  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) {
      setPipelinesReady(true);
      return;
    }

    const channel = supabase
      .channel(`leads-realtime-${pipelineType}-${viewMode}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'leads', filter: `company_id=eq.${companyId}` },
        (payload) => {
          if (!isMounted) return;
          const ctx = latestBoardContextRef.current;
          const cols = ctx.columns || [];

          if (payload.eventType === 'INSERT') {
            const alreadyInState = (ctx.leads || []).some((l) => l.id === payload.new.id);
            setLeads((prev) => {
              if (prev.some((l) => l.id === payload.new.id)) return prev;
              return [payload.new, ...prev];
            });
            if (!alreadyInState) {
              const newPipeId = payload.new?.pipeline_id;
              const matchesPipe = !ctx.activePipelineId || newPipeId === ctx.activePipelineId || (!newPipeId && ctx.activePipeline?.is_default && ctx.activePipeline?.pipeline_type !== 'cold');
              if (matchesPipe) {
                const bucket = resolveColumnBucketId(payload.new?.stage, cols);
                ctx.adjustColumnPaginationCounts?.({ [bucket]: 1 });
              }
            }
            // Note: Do NOT trigger stage automations from the Realtime INSERT listener.
            // Server-side webhooks (meta-webhook, website-webhook) already dispatch entry-stage
            // automations once with an atomic lock, and manual lead creation dispatches directly
            // from the creating client. Firing from Realtime INSERT caused every open browser tab
            // across all team members to send duplicate emails and WhatsApp messages.
          } else if (payload.eventType === 'DELETE') {
            const removedLead = (ctx.leads || []).find((l) => l.id === payload.old.id);
            setLeads((prev) => prev.filter((l) => l.id !== payload.old.id));
            if (removedLead) {
              const bucket = resolveColumnBucketId(removedLead.stage, cols);
              ctx.adjustColumnPaginationCounts?.({ [bucket]: -1 });
            }
          } else if (payload.eventType === 'UPDATE') {
            const existing = (ctx.leads || []).find((l) => l.id === payload.new.id);
            setLeads((prev) => {
              const old = prev.find((l) => l.id === payload.new.id);
              if (old && old.stage !== payload.new.stage) {
                return [payload.new, ...prev.filter((l) => l.id !== payload.new.id)];
              }
              return prev.map((l) => (l.id === payload.new.id ? payload.new : l));
            });
            if (existing && existing.stage !== payload.new.stage) {
              const oldBucket = resolveColumnBucketId(existing.stage, cols);
              const newBucket = resolveColumnBucketId(payload.new.stage, cols);
              if (oldBucket !== newBucket) {
                ctx.adjustColumnPaginationCounts?.({ [oldBucket]: -1, [newBucket]: 1 });
              }
            }
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [pipelineType, activeCompanyId]);

  // Persist leads snapshot to localStorage cache for instant zero-flicker mounts
  useEffect(() => {
    if (leads && leads.length > 0 && activeCompanyId) {
      const cap = Math.max(100, (columns.length || 4) * LEADS_PAGE_SIZE);
      writeTenantCache(cachedLeadsKey, leads.slice(0, cap), activeCompanyId);
    }
  }, [leads, cachedLeadsKey, activeCompanyId, columns.length]);

  const isAdmin = currentUser?.role === 'admin';



  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      // Multi-Pipeline Filter
      if (isColdPipeline) {
        if (!activePipelineId || lead.pipeline_id !== activePipelineId) return false;
      } else {
        if (activePipelineId) {
          let leadPipeId = lead.pipeline_id;
          if (!leadPipeId && lead.form_id && pipelineForms.length > 0) {
            const matchedForm = pipelineForms.find((f) => String(f.form_id) === String(lead.form_id));
            if (matchedForm?.pipeline_id) {
              leadPipeId = matchedForm.pipeline_id;
            }
          }

          if (leadPipeId) {
            if (leadPipeId !== activePipelineId) return false;
          } else {
            // If lead does not have a pipeline_id and its form is not mapped,
            // only show in the designated default pipeline
            const defaultPipeline = pipelinesList.find((p) => p.is_default && p.pipeline_type !== 'cold');
            if (!defaultPipeline || activePipelineId !== defaultPipeline.id) return false;
          }
        }
      }

      // Scope & reassignment separation (matches server-side buildColumnLeadsQuery)
      const isReassignedLead = hasReassignedFromMeta(lead);
      const isLeadUnassigned = (() => {
        const rawAssigned = (lead.assigned_to || lead.assignedTo || '').toLowerCase().trim();
        return (
          !rawAssigned ||
          rawAssigned === 'unassigned' ||
          rawAssigned === 'none' ||
          rawAssigned === 'unassigned pool'
        );
      })();

      if (filterType === 'reassigned') {
        if (!isReassignedLead) return false;
        if (reassignedFromFilter && reassignedFromFilter !== 'all') {
          const leadFrom = String(lead.custom_fields?.reassigned_meta?.from_name || '').trim().toLowerCase();
          if (leadFrom !== reassignedFromFilter.trim().toLowerCase()) return false;
        }
        if (!canViewAllLeads) {
          if (!isLeadAssignedToUser(lead, currentUser)) return false;
        } else if (reassignedOwnerFilter === 'unassigned') {
          if (!isLeadUnassigned) return false;
        } else if (reassignedOwnerFilter && reassignedOwnerFilter !== 'all') {
          if (!isLeadAssignedToUser(lead, reassignedOwnerFilter)) return false;
        }
      } else if (!canViewAllLeads) {
        if (!isLeadAssignedToUser(lead, currentUser) || isReassignedLead) return false;
      } else {
        if (filterType === 'my') {
          if (!isLeadAssignedToUser(lead, currentUser) || isReassignedLead) return false;
        } else if (filterType === 'by_user' && selectedFilterUser) {
          if (!isLeadAssignedToUser(lead, selectedFilterUser) || isReassignedLead) return false;
        } else if (filterType === 'unassigned') {
          if (!isLeadUnassigned) return false;
        }
      }

      // Date Range Filter
      if (dateFilter && dateFilter !== 'all') {
        const dateStr = lead.created_at || lead.date;
        if (dateStr) {
          const leadDate = new Date(dateStr);
          if (!isNaN(leadDate.getTime())) {
            const now = new Date();
            const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

            if (dateFilter === 'today') {
              if (leadDate < startOfToday) return false;
            } else if (dateFilter === 'yesterday') {
              const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
              if (leadDate < startOfYesterday || leadDate >= startOfToday) return false;
            } else if (dateFilter === '7days') {
              const sevenDaysAgo = new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000);
              if (leadDate < sevenDaysAgo) return false;
            } else if (dateFilter === '30days') {
              const thirtyDaysAgo = new Date(startOfToday.getTime() - 30 * 24 * 60 * 60 * 1000);
              if (leadDate < thirtyDaysAgo) return false;
            } else if (dateFilter === 'this_month') {
              const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
              if (leadDate < startOfMonth) return false;
            } else if (dateFilter === 'custom') {
              if (customStartDate) {
                const start = new Date(`${customStartDate}T00:00:00`);
                if (leadDate < start) return false;
              }
              if (customEndDate) {
                const end = new Date(`${customEndDate}T23:59:59.999`);
                if (leadDate > end) return false;
              }
            }
          }
        }
      }

      // Search query across name, email, phone (digit-normalized), city
      if (searchQuery.trim()) {
        return leadMatchesSearchQuery(lead, searchQuery);
      }

      return true;
    });
  }, [leads, activePipelineId, pipelineForms, pipelinesList, filterType, selectedFilterUser, reassignedFromFilter, reassignedOwnerFilter, searchQuery, currentUser, canViewAllLeads, dateFilter, customStartDate, customEndDate, isColdPipeline]);

  const handleExportCSV = () => {
    setIsExportModalOpen(true);
  };

  const resolveAssignee = (assignedTo) => {
    if (!assignedTo || assignedTo === 'unassigned' || assignedTo === 'none') return null;
    const lower = assignedTo.toLowerCase();
    const matched = teamMembers.find(
      (u) =>
        u.id === assignedTo ||
        u.name?.toLowerCase() === lower ||
        u.email?.toLowerCase() === lower
    );
    if (matched) return matched;
    return { name: assignedTo, email: '' };
  };

  // Close cross-pipeline search dropdown on outside click
  useEffect(() => {
    if (!isSearchDropdownOpen) return;
    const handleOutsideSearch = (e) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(e.target)) {
        setIsSearchDropdownOpen(false);
        setHighlightedSearchIdx(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideSearch);
    return () => document.removeEventListener('mousedown', handleOutsideSearch);
  }, [isSearchDropdownOpen]);

  // Snap board horizontally back to the left whenever a search query becomes active
  useEffect(() => {
    if (debouncedSearchQuery.trim() && boardRef.current) {
      boardRef.current.scrollLeft = 0;
    }
  }, [debouncedSearchQuery]);

  // Exclude Cold pipelines from cross-pipeline lead search
  const searchablePipelines = useMemo(
    () => (visiblePipelines || []).filter((p) => p.pipeline_type !== 'cold'),
    [visiblePipelines]
  );

  // Resolve pipeline & stage metadata for any lead across searchable (non-cold) pipelines
  const resolveLeadPipelineMeta = useCallback((leadRow) => {
    if (!leadRow || searchablePipelines.length === 0) return null;

    let pipe = null;
    if (leadRow.pipeline_id) {
      pipe = searchablePipelines.find((p) => p.id === leadRow.pipeline_id) || null;
      if (!pipe) return null; // Restrict results strictly to non-cold pipelines this user can view
    } else {
      if (leadRow.form_id && Array.isArray(pipelineForms) && pipelineForms.length > 0) {
        const mappedForm = pipelineForms.find((f) => f.form_id === leadRow.form_id && f.pipeline_id);
        if (mappedForm?.pipeline_id) {
          pipe = searchablePipelines.find((p) => p.id === mappedForm.pipeline_id) || null;
        }
      }
      if (!pipe) {
        pipe =
          searchablePipelines.find((p) => p.is_default) ||
          searchablePipelines[0] ||
          null;
      }
    }
    if (!pipe) return null;

    const stages = Array.isArray(pipe.stages) ? pipe.stages : [];
    const matchedStage =
      stages.find((s) => s.id === leadRow.stage) ||
      stages.find((s) => s.is_entry) ||
      stages.find((s) => s.id === 'new') ||
      stages[0] ||
      null;

    const reassignedFrom = String(leadRow?.custom_fields?.reassigned_meta?.from_name || '').trim();
    return {
      ...leadRow,
      pipeline: pipe,
      stageId: matchedStage?.id || leadRow.stage || 'new',
      stageLabel: matchedStage?.label || leadRow.stage || 'New',
      reassignedFrom,
      isReassigned: Boolean(reassignedFrom),
      isOtherPipeline: pipe.id !== activePipelineId
    };
  }, [searchablePipelines, pipelineForms, activePipelineId]);

  // Cross-pipeline search across accessible non-cold pipelines & Reassigned leads
  useEffect(() => {
    if (isFollowUpsView || !activeCompanyId || searchablePipelines.length === 0) {
      setCrossSearchResults([]);
      setIsCrossSearching(false);
      return;
    }

    const clean = sanitizeSearchTerm(debouncedSearchQuery);
    if (!clean || clean.length < 2) {
      setCrossSearchResults([]);
      setIsCrossSearching(false);
      setHighlightedSearchIdx(-1);
      return;
    }

    let isMounted = true;
    const seq = ++crossSearchSeqRef.current;
    setIsCrossSearching(true);

    const runCrossSearch = async () => {
      try {
        let query = supabase
          .from('leads')
          .select('id, name, phone, email, stage, pipeline_id, form_id, assigned_to, custom_fields, created_at')
          .eq('company_id', activeCompanyId);

        // Exclude Cold pipelines at query level so cold rows never consume result slots
        const allowedIds = searchablePipelines.map((p) => p.id).filter(Boolean);
        const includeNullPipeline =
          searchablePipelines.some((p) => p.is_default) ||
          (pipelineForms || []).some((f) => allowedIds.includes(f.pipeline_id));
        if (includeNullPipeline) {
          const quotedIds = allowedIds.map((id) => `"${escapePostgrestQuoted(id)}"`).join(',');
          query = query.or(`pipeline_id.in.(${quotedIds}),pipeline_id.is.null`);
        } else {
          query = query.in('pipeline_id', allowedIds);
        }

        // Enforce rep-level visibility strictly (includes both active and reassigned leads owned by this rep)
        if (!canViewAllLeads) {
          const terms = getAssigneeFilterTerms(currentUser);
          if (terms.length > 0) {
            const orClauses = terms
              .map((term) => `assigned_to.ilike."${escapePostgrestQuoted(escapeIlikeExact(term))}"`)
              .join(',');
            query = query.or(orClauses);
          }
        }

        const searchOrClause = buildLeadSearchOrClause(debouncedSearchQuery);
        query = query
          .or(searchOrClause)
          .order('created_at', { ascending: false })
          .limit(25);

        const { data, error } = await query;
        if (!isMounted || seq !== crossSearchSeqRef.current) return;

        if (error) {
          console.warn('Cross-pipeline search failed:', error);
          setCrossSearchResults([]);
          return;
        }

        const resolved = (data || [])
          .map((row) => resolveLeadPipelineMeta(row))
          .filter(Boolean);

        // Prioritize other-pipeline matches clearly while keeping current pipeline matches visible
        const currentPipeMatches = resolved.filter((r) => !r.isOtherPipeline);
        const otherPipeMatches = resolved.filter((r) => r.isOtherPipeline);
        setCrossSearchResults([...currentPipeMatches, ...otherPipeMatches].slice(0, 18));
        setHighlightedSearchIdx(-1);
      } catch (err) {
        if (isMounted && seq === crossSearchSeqRef.current) {
          console.warn('Cross-pipeline search error:', err);
          setCrossSearchResults([]);
        }
      } finally {
        if (isMounted && seq === crossSearchSeqRef.current) {
          setIsCrossSearching(false);
        }
      }
    };

    runCrossSearch();
    return () => {
      isMounted = false;
    };
  }, [isFollowUpsView, activeCompanyId, debouncedSearchQuery, canViewAllLeads, currentUser, searchablePipelines, pipelineForms, resolveLeadPipelineMeta]);

  // Clear focus pulse timer on unmount and when search is cleared
  useEffect(() => {
    if (!searchQuery.trim()) {
      pendingFocusLeadIdRef.current = null;
      setFocusedLeadId(null);
      if (focusClearTimerRef.current) {
        clearTimeout(focusClearTimerRef.current);
        focusClearTimerRef.current = null;
      }
    }
  }, [searchQuery]);

  useEffect(() => {
    return () => {
      if (focusClearTimerRef.current) {
        clearTimeout(focusClearTimerRef.current);
      }
    };
  }, []);

  const tryFocusPendingCard = useCallback(() => {
    const targetId = pendingFocusLeadIdRef.current;
    if (!targetId || !boardRef.current) return false;
    const cardEl = boardRef.current.querySelector(
      `[data-lead-id="${CSS.escape(String(targetId))}"]`
    );
    if (!cardEl) return false;
    pendingFocusLeadIdRef.current = null;
    cardEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    setFocusedLeadId(targetId);
    if (focusClearTimerRef.current) {
      clearTimeout(focusClearTimerRef.current);
    }
    focusClearTimerRef.current = setTimeout(() => {
      setFocusedLeadId(null);
      focusClearTimerRef.current = null;
    }, 1600);
    return true;
  }, []);

  useEffect(() => {
    if (!pendingFocusLeadIdRef.current || isLoading || isSearchRefreshing) return;
    requestAnimationFrame(() => {
      tryFocusPendingCard();
    });
  }, [leads, isLoading, isSearchRefreshing, activePipelineId, filterType, dateFilter, tryFocusPendingCard]);

  const handleSelectCrossSearchResult = (item) => {
    if (!item) return;
    setIsSearchDropdownOpen(false);
    setHighlightedSearchIdx(-1);
    if (isMobileDrawerOpen) closeMobileDrawer();
    pendingFocusLeadIdRef.current = item.id;

    let triggeredReload = false;

    // 1. Switch to the lead's pipeline first if it belongs to another pipeline
    if (item.pipeline?.id && item.pipeline.id !== activePipelineId) {
      handleSelectPipeline(item.pipeline.id);
      triggeredReload = true;
    }

    // 2. Ensure the active filter scope includes this lead (e.g. Reassigned vs regular board)
    if (item.isReassigned) {
      if (filterType !== 'reassigned') {
        setFilterType('reassigned');
        triggeredReload = true;
      }
      const nextFrom = item.reassignedFrom || 'all';
      if (reassignedFromFilter !== nextFrom) {
        setReassignedFromFilter(nextFrom);
        triggeredReload = true;
      }
      if (canViewAllLeads) {
        const assignee = resolveAssignee(item.assigned_to);
        const matchesCurrentOwnerFilter =
          reassignedOwnerFilter === 'all' ||
          (reassignedOwnerFilter === 'unassigned' && !assignee) ||
          (reassignedOwnerFilter &&
            typeof reassignedOwnerFilter === 'object' &&
            isLeadAssignedToUser(item, reassignedOwnerFilter));
        if (!matchesCurrentOwnerFilter) {
          setReassignedOwnerFilter('all');
          triggeredReload = true;
        }
      }
    } else if (filterType === 'reassigned') {
      setFilterType(canViewAllLeads ? 'all' : 'my');
      triggeredReload = true;
    } else if (canViewAllLeads) {
      const assignee = resolveAssignee(item.assigned_to);
      if (filterType === 'my' && !isLeadAssignedToUser(item, currentUser)) {
        setFilterType('all');
        triggeredReload = true;
      } else if (filterType === 'by_user' && (!selectedFilterUser || !isLeadAssignedToUser(item, selectedFilterUser))) {
        setFilterType('all');
        triggeredReload = true;
      } else if (filterType === 'unassigned' && assignee) {
        setFilterType('all');
        triggeredReload = true;
      }
    }

    // 3. Reset date filter if the selected lead falls outside the currently active date window
    if (dateFilter !== 'all' && item.created_at) {
      const { startIso, endIso } = getDateRangeBounds(dateFilter, customStartDate, customEndDate);
      const leadMs = new Date(item.created_at).getTime();
      if (Number.isFinite(leadMs)) {
        const beforeStart = startIso && leadMs < new Date(startIso).getTime();
        const afterEnd = endIso && (dateFilter === 'yesterday' ? leadMs >= new Date(endIso).getTime() : leadMs > new Date(endIso).getTime());
        if (beforeStart || afterEnd) {
          setDateFilter('all');
          triggeredReload = true;
        }
      }
    }

    // 4. For same-pipeline clicks with no filter reload, scroll & pulse immediately
    if (!triggeredReload) {
      requestAnimationFrame(() => {
        tryFocusPendingCard();
      });
    }
  };

  const handleAssignLead = async (leadId, assigneeName) => {
    setOpenAssigneeLeadId(null);
    const targetVal = assigneeName === 'unassigned' ? 'unassigned' : assigneeName;
    const targetLead = leads.find((l) => l.id === leadId) || (selectedLead && selectedLead.id === leadId ? selectedLead : null);
    const prevAssignee = targetLead?.assigned_to || targetLead?.assignedTo;

    // Optimistic UI update
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, assigned_to: targetVal } : l))
    );
    if (selectedLead && selectedLead.id === leadId) {
      setSelectedLead((prev) => ({ ...prev, assigned_to: targetVal }));
    }

    if (targetLead && prevAssignee !== targetVal) {
      recordActivity({
        type: 'assignment',
        leadId,
        leadName: targetLead.name,
        assignedTo: targetVal,
        userName: currentUser?.name
      });
    }

    try {
      if (!activeCompanyId) throw new Error('No active workspace selected.');
      const { error } = await supabase
        .from('leads')
        .update({ assigned_to: targetVal })
        .eq('id', leadId)
        .eq('company_id', activeCompanyId);
      if (error) console.error('Failed to update assignee in Supabase:', error);
    } catch (err) {
      console.error('Network error updating assignee:', err);
    }
  };

  const normalizePhone = (p) => (p || '').replace(/\D/g, '');
  const findDuplicateLead = (phone, email) => {
    const cleanPhone = normalizePhone(phone);
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanPhone && !cleanEmail) return null;

    return leads.find((l) => {
      if (cleanPhone && cleanPhone.length >= 7) {
        const existingPhone = normalizePhone(l.phone);
        if (existingPhone && (existingPhone === cleanPhone || existingPhone.endsWith(cleanPhone) || cleanPhone.endsWith(existingPhone))) {
          return l;
        }
      }
      if (cleanEmail && l.email) {
        if (l.email.trim().toLowerCase() === cleanEmail) {
          return l;
        }
      }
      return null;
    });
  };

  const handlePhoneBlur = () => {
    const found = findDuplicateLead(newLeadPhone, newLeadEmail);
    if (found) {
      setDuplicateLeadWarning(found);
      addNotification({
        type: 'warning',
        title: 'Duplicate Contact Detected',
        message: `A lead with this phone already exists: "${found.name}" in stage "${found.stage?.toUpperCase()}".`,
        lead: found,
        leadId: found.id,
        openDrawer: true
      });
    }
  };

  const handleEmailBlur = () => {
    const found = findDuplicateLead(newLeadPhone, newLeadEmail);
    if (found) {
      setDuplicateLeadWarning(found);
      addNotification({
        type: 'warning',
        title: 'Duplicate Contact Detected',
        message: `A lead with this email already exists: "${found.name}" in stage "${found.stage?.toUpperCase()}".`,
        lead: found,
        leadId: found.id,
        openDrawer: true
      });
    }
  };

  const handleCreateLead = async (e, forceCreate = false) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!newLeadName.trim() || isSubmitting) return;

    if (!forceCreate) {
      const duplicate = findDuplicateLead(newLeadPhone, newLeadEmail);
      if (duplicate) {
        setDuplicateLeadWarning(duplicate);
        addNotification({
          type: 'warning',
          title: 'Duplicate Lead Detected',
          message: `Attempted to create lead "${newLeadName}", but "${duplicate.name}" already exists with this contact information.`,
          lead: duplicate,
          leadId: duplicate.id,
          openDrawer: true
        });
        return;
      }
    }

    const companyId = activeCompanyId;
    if (!companyId) {
      setPipelinesReady(true);
      return;
    }

    setIsSubmitting(true);
    const now = new Date();
    const todayStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

    let defaultAssignee = 'unassigned';
    if (activePipeline?.lead_distribution?.default_assignee) {
      defaultAssignee = activePipeline.lead_distribution.default_assignee;
    } else if (currentUser?.name) {
      defaultAssignee = currentUser.name.toLowerCase().split(' ')[0];
    }

    const mergedExtra = { ...newLeadCustomFields };
    newLeadExtraFields.forEach((item) => {
      const k = (item.label || '').trim();
      const v = (item.value || '').trim();
      if (k && v) {
        mergedExtra[k] = v;
      }
    });

    const defaultPipeValue =
      doesPipelineTrackRevenue(activePipeline) && Number(activePipeline?.default_deal_value) > 0
        ? Number(activePipeline.default_deal_value)
        : 0;

    const leadPayload = {
      company_id: companyId,
      name: newLeadName.trim(),
      phone: newLeadPhone.trim() || '+91 98201 00000',
      email: newLeadEmail.trim() || `${newLeadName.toLowerCase().replace(/\s+/g, '.')}@client.in`,
      date: todayStr,
      stage: newLeadStage,
      assigned_to: defaultAssignee,
      pipeline_id: activePipelineId || null,
      custom_fields: mergedExtra,
      ...(defaultPipeValue > 0 ? { deal_value: defaultPipeValue } : {})
    };

    // Optimistic ID for instant UI feedback
    const tempId = `temp-${Date.now()}`;
    const optimisticLead = { id: tempId, ...leadPayload };
    setLeads((prev) => [optimisticLead, ...prev]);
    adjustColumnPaginationCounts({ [resolveColumnBucketId(newLeadStage, columns)]: 1 });

    setNewLeadName('');
    setNewLeadPhone('');
    setNewLeadEmail('');
    setNewLeadCustomFields({});
    setNewLeadExtraFields((prev) =>
      prev
        .filter((r) => (r.label || '').trim())
        .map((r) => ({ ...r, value: '' }))
    );
    setIsModalOpen(false);

    try {
      let { data, error } = await supabase
        .from('leads')
        .insert([leadPayload])
        .select()
        .single();
      if (error && isMissingRevenueSchemaError(error) && 'deal_value' in leadPayload) {
        const fallbackPayload = { ...leadPayload };
        delete fallbackPayload.deal_value;
        const retry = await supabase
          .from('leads')
          .insert([fallbackPayload])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        if (error.code === 'PGRST205') {
          setTableMissing(true);
        }
        console.warn('Supabase insert note:', error.message);
      } else if (data) {
        setTableMissing(false);
        setLeads((prev) =>
          prev.map((l) => (l.id === tempId ? data : l))
        );
        triggerStageAutomation(data, newLeadStage);
      }
    } catch (err) {
      console.warn('Error inserting lead:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteLead = async (leadId) => {
    handleCancelCardAutomation(leadId);
    const targetLead = leads.find((l) => l.id === leadId);
    // Optimistic delete
    setLeads((prev) => prev.filter((l) => l.id !== leadId));
    if (targetLead) {
      adjustColumnPaginationCounts({ [resolveColumnBucketId(targetLead.stage, columns)]: -1 });
    }

    try {
      if (!activeCompanyId) return;
      await archiveLeadsToRecycleBin({
        leads: targetLead ? [targetLead] : [{ id: leadId }],
        companyId: activeCompanyId,
        currentUser,
        pipelinesList
      });
      const { error } = await supabase.from('leads').delete().eq('id', leadId).eq('company_id', activeCompanyId);
      if (error) {
        console.warn('Error deleting lead from Supabase:', error.message);
      }
    } catch (err) {
      console.warn('Error deleting lead:', err);
    }
  };

  const handleDeleteFollowUp = async (followUpTarget) => {
    if (!followUpTarget) return;
    const followUpId = followUpTarget.id || followUpTarget;
    try {
      setIsDeletingFollowUp(true);
      // Immediately filter out from state so UI updates in real-time
      setFollowUps((prev) =>
        prev.filter((f) => {
          if (f.id === followUpId) return false;
          if (followUpTarget.title && f.title === followUpTarget.title) {
            if (followUpTarget.lead_id && f.lead_id === followUpTarget.lead_id) return false;
            if (followUpTarget.lead_name && f.lead_name === followUpTarget.lead_name) return false;
          }
          return true;
        })
      );
      await deleteFollowUp(followUpId, currentUser?.name, currentUser);
      if (isDetailOpen && selectedLead?.id === followUpTarget.lead_id) {
        closeDetailModal();
      }
    } catch (err) {
      console.warn('Error deleting follow-up:', err);
    } finally {
      setIsDeletingFollowUp(false);
      setFollowUpToDelete(null);
    }
  };

  const handleToggleFollowUpDone = async (fu, shouldComplete) => {
    if (!fu?.id) return;
    const followUpId = fu.id;
    try {
      // Optimistic state update
      setFollowUps((prev) =>
        prev.map((f) =>
          f.id === followUpId
            ? {
              ...f,
              status: shouldComplete ? 'completed' : 'pending',
              completed_at: shouldComplete ? new Date().toISOString() : null
            }
            : f
        )
      );
      if (shouldComplete) {
        await completeFollowUp(followUpId, currentUser?.name);
      } else {
        await reopenFollowUp(followUpId, currentUser?.name);
      }
    } catch (err) {
      console.warn('Error toggling follow-up status:', err);
    }
  };

  const openRescheduleModal = (fu, leadObj) => {
    if (!fu) return;
    setRescheduleTarget({ followUp: fu, lead: leadObj || null });
    setRescheduleDueDate(toLocalDateTimeInput(fu.due_date));
    setRescheduleError('');
  };

  const handleRescheduleSubmit = async (e) => {
    e.preventDefault();
    if (!rescheduleTarget?.followUp?.id) return;
    if (!rescheduleDueDate) {
      setRescheduleError('Please select a new Due Date & Time.');
      return;
    }

    const followUpId = rescheduleTarget.followUp.id;
    const parsedDue = new Date(rescheduleDueDate);
    const isoDue = isNaN(parsedDue.getTime()) ? rescheduleDueDate : parsedDue.toISOString();

    setIsSubmittingReschedule(true);
    setRescheduleError('');
    try {
      setFollowUps((prev) =>
        prev.map((f) => (f.id === followUpId ? { ...f, due_date: isoDue } : f))
      );
      if (selectedLead?._followUp?.id === followUpId) {
        setSelectedLead((prev) =>
          prev ? { ...prev, _followUp: { ...prev._followUp, due_date: isoDue } } : prev
        );
      }
      await rescheduleFollowUp(followUpId, rescheduleDueDate, currentUser?.name);
      setRescheduleTarget(null);
      setRescheduleDueDate('');
    } catch (err) {
      console.warn('Error rescheduling follow-up:', err);
      setRescheduleError('Failed to reschedule follow-up. Please try again.');
    } finally {
      setIsSubmittingReschedule(false);
    }
  };

  const handleUpdateLeadStage = async (leadId, newStage) => {
    const targetLead = leads.find((l) => l.id === leadId);
    if (!targetLead) return;
    const movedLead = { ...targetLead, stage: newStage };
    suppressEntranceRef.current.add(leadId);
    // Prepend to top of destination column
    setLeads((prev) => [movedLead, ...prev.filter((l) => l.id !== leadId)]);
    if (targetLead.stage !== newStage) {
      const oldBucket = resolveColumnBucketId(targetLead.stage, columns);
      const newBucket = resolveColumnBucketId(newStage, columns);
      if (oldBucket !== newBucket) {
        adjustColumnPaginationCounts({ [oldBucket]: -1, [newBucket]: 1 });
      }
    }
    if (selectedLead && selectedLead.id === leadId) {
      setSelectedLead(movedLead);
    }
    if (targetLead && targetLead.stage !== newStage) {
      recordActivity({
        type: 'stage_change',
        leadId,
        leadName: targetLead.name,
        fromStage: targetLead.stage,
        toStage: newStage,
        assignedTo: targetLead.assigned_to || targetLead.assignedTo,
        userName: currentUser?.name
      });
      triggerStageAutomation(targetLead, newStage);
    }
    try {
      if (activeCompanyId) {
        await supabase.from('leads').update({ stage: newStage }).eq('id', leadId).eq('company_id', activeCompanyId);
      }
    } catch (err) {
      console.warn('Error updating lead stage in Supabase:', err);
    }
  };

  const executeStageMove = (lead, targetStage, extraUpdate = {}) => {
    recordActivity({
      type: 'stage_change',
      leadId: lead.id,
      leadName: lead.name,
      fromStage: lead.stage,
      toStage: targetStage,
      assignedTo: lead.assigned_to || lead.assignedTo,
      userName: currentUser?.name
    });

    triggerStageAutomation(lead, targetStage);

    const currentIndex = columns.findIndex((c) => c.id === lead.stage);
    const targetIndex = columns.findIndex((c) => c.id === targetStage);
    const direction = targetIndex >= currentIndex ? 'right' : 'left';

    // 1. Trigger slide-out animation on exiting column & prevent entrance replay once slide-in settles
    suppressEntranceRef.current.add(lead.id);
    setAnimatingLeads((prev) => ({
      ...prev,
      [lead.id]: { direction, phase: 'exit' }
    }));

    // 2. After slide-out (220ms), move lead to new column at the top and begin slide-in
    setTimeout(() => {
      const movedLead = { ...lead, stage: targetStage, ...extraUpdate };
      setLeads((prev) => [movedLead, ...prev.filter((l) => l.id !== lead.id)]);
      const oldBucket = resolveColumnBucketId(lead.stage, columns);
      const newBucket = resolveColumnBucketId(targetStage, columns);
      if (oldBucket !== newBucket) {
        adjustColumnPaginationCounts({ [oldBucket]: -1, [newBucket]: 1 });
      }
      if (selectedLead && selectedLead.id === lead.id) {
        setSelectedLead(movedLead);
      }

      setAnimatingLeads((prev) => ({
        ...prev,
        [lead.id]: { direction, phase: 'enter' }
      }));

      // Background sync with Supabase
      (async () => {
        try {
          if (!activeCompanyId) return;
          const fullPatch = { stage: targetStage, ...extraUpdate };
          let { error } = await supabase
            .from('leads')
            .update(fullPatch)
            .eq('id', lead.id)
            .eq('company_id', activeCompanyId);
          if (error && isMissingRevenueSchemaError(error) && Object.keys(extraUpdate).length > 0) {
            const retry = await supabase
              .from('leads')
              .update({ stage: targetStage })
              .eq('id', lead.id)
              .eq('company_id', activeCompanyId);
            error = retry.error;
          }
          if (error) {
            console.error('Failed to update stage in Supabase:', error.message);
          }
        } catch (err) {
          console.error('Network error updating stage:', err);
        }
      })();

      // 3. Clear animation class after slide-in completes (260ms)
      setTimeout(() => {
        setAnimatingLeads((prev) => {
          const next = { ...prev };
          delete next[lead.id];
          return next;
        });
      }, 260);
    }, 220);
  };

  const handleMoveLeadStage = (lead, targetStage) => {
    if (lead.stage === targetStage) return;

    const leadPipeline =
      pipelinesList.find((p) => p.id === lead.pipeline_id) || activePipeline;

    if (doesPipelineTrackRevenue(leadPipeline)) {
      const targetIsWon = isPipelineStageWon(leadPipeline, targetStage);
      const currentIsWon = isPipelineStageWon(leadPipeline, lead.stage);

      if (targetIsWon && !currentIsWon) {
        const prefill =
          lead.closed_value !== null && lead.closed_value !== undefined && Number(lead.closed_value) > 0
            ? Number(lead.closed_value)
            : Number(lead.deal_value) > 0
              ? Number(lead.deal_value)
              : Number(leadPipeline.default_deal_value) > 0
                ? Number(leadPipeline.default_deal_value)
                : '';
        setWinDealModal({
          lead,
          targetStage,
          pipeline: leadPipeline,
          closedValue: prefill === '' ? '' : String(prefill),
          error: '',
          saving: false
        });
        return;
      }

      if (currentIsWon && !targetIsWon && lead.closed_at) {
        setReopenDealModal({
          lead,
          targetStage,
          pipeline: leadPipeline,
          saving: false
        });
        return;
      }
    }

    executeStageMove(lead, targetStage);
  };

  const handleConfirmWinDeal = (e) => {
    e?.preventDefault?.();
    if (!winDealModal) return;
    const { lead, targetStage, pipeline, closedValue } = winDealModal;
    const parsedVal = Number(closedValue);
    if (!Number.isFinite(parsedVal) || parsedVal < 0 || (pipeline.require_deal_value && parsedVal <= 0)) {
      setWinDealModal((prev) => ({
        ...prev,
        error: pipeline.require_deal_value
          ? 'Please enter a closed deal value greater than 0.'
          : 'Please enter a valid non-negative amount.'
      }));
      return;
    }

    const ownerUser = resolveLeadOwnerUser(lead, teamMembers) || currentUser || null;
    const rateSnapshot = ownerUser ? getRepIncentivePercent(ownerUser, pipeline?.id || lead.pipeline_id) : 0;

    const patch = {
      closed_value: parsedVal,
      closed_at: new Date().toISOString(),
      won_by_user_id: ownerUser?.id || null,
      incentive_rate_snapshot: rateSnapshot
    };

    recordActivity({
      type: 'note_added',
      leadId: lead.id,
      leadName: lead.name,
      details: `Marked Won with closed value ${formatMoney(parsedVal, activeCurrency)} (${rateSnapshot}% incentive rate snapshotted)`,
      userName: currentUser?.name
    });

    setWinDealModal(null);
    executeStageMove(lead, targetStage, patch);
  };

  const handleConfirmReopenDeal = () => {
    if (!reopenDealModal) return;
    const { lead, targetStage } = reopenDealModal;
    recordActivity({
      type: 'note_added',
      leadId: lead.id,
      leadName: lead.name,
      details: 'Moved out of Won stage — removed from closed revenue & incentives',
      userName: currentUser?.name
    });
    setReopenDealModal(null);
    executeStageMove(lead, targetStage, { closed_at: null });
  };

  const handleUpdateLeadNotes = async (leadId, notes) => {
    setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, notes } : l)));
    if (selectedLead && selectedLead.id === leadId) {
      setSelectedLead((prev) => ({ ...prev, notes }));
    }
    try {
      if (activeCompanyId) {
        await supabase.from('leads').update({ notes }).eq('id', leadId).eq('company_id', activeCompanyId);
      }
    } catch (err) {
      console.warn('Error updating lead notes in Supabase:', err);
    }
  };

  const handleUpdateCustomProperty = async (leadId, fieldKey, val) => {
    const targetLead = leads.find((l) => l.id === leadId) || (selectedLead?.id === leadId ? selectedLead : null);
    if (!targetLead) return;

    const currentCF = targetLead.custom_fields || {};
    const updatedCF = { ...currentCF, [fieldKey]: val };

    const payload = fieldKey === 'city'
      ? { city: val, custom_fields: updatedCF }
      : { custom_fields: updatedCF };

    // Optimistic UI update
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, ...payload } : l))
    );
    if (selectedLead && selectedLead.id === leadId) {
      setSelectedLead((prev) => ({ ...prev, ...payload }));
    }

    try {
      if (activeCompanyId) {
        await supabase.from('leads').update(payload).eq('id', leadId).eq('company_id', activeCompanyId);
      }
    } catch (err) {
      console.error('Error updating field in Supabase:', err);
    }
  };

  const handleLeadClick = (lead, e) => {
    if (justDraggedRef.current) return;

    const isShift = Boolean(e?.shiftKey);
    const isCmd = Boolean(e?.metaKey || e?.ctrlKey);

    if (isShift) {
      if (e?.preventDefault) e.preventDefault();
      const lastLead = lastSelectedLeadId ? filteredLeads.find((l) => l.id === lastSelectedLeadId) : null;
      const lastColId = lastLead ? resolveColumnBucketId(lastLead.stage, columns) : null;
      const currColId = resolveColumnBucketId(lead.stage, columns);

      if (lastLead && lastColId && currColId && lastColId === currColId) {
        const colLeads = filteredLeads.filter((l) => resolveColumnBucketId(l.stage, columns) === currColId);
        const lastIdx = colLeads.findIndex((l) => l.id === lastLead.id);
        const currIdx = colLeads.findIndex((l) => l.id === lead.id);
        if (lastIdx !== -1 && currIdx !== -1) {
          const start = Math.min(lastIdx, currIdx);
          const end = Math.max(lastIdx, currIdx);
          const rangeIds = colLeads.slice(start, end + 1).map((l) => l.id);
          setSelectedLeadIds((prev) => {
            const next = new Set(prev);
            rangeIds.forEach((id) => next.add(id));
            return next;
          });
          return;
        }
      }

      setSelectedLeadIds((prev) => {
        const next = new Set(prev);
        if (next.has(lead.id)) {
          next.delete(lead.id);
        } else {
          next.add(lead.id);
        }
        return next;
      });
      setLastSelectedLeadId(lead.id);
      return;
    }

    if (isCmd) {
      if (e?.preventDefault) e.preventDefault();
      setSelectedLeadIds((prev) => {
        const next = new Set(prev);
        if (next.has(lead.id)) {
          next.delete(lead.id);
        } else {
          next.add(lead.id);
        }
        return next;
      });
      setLastSelectedLeadId(lead.id);
      return;
    }

    // If bulk selection is active and user clicks a card normally, toggle its selection
    if (selectedLeadIds.size > 0) {
      setSelectedLeadIds((prev) => {
        const next = new Set(prev);
        if (next.has(lead.id)) {
          next.delete(lead.id);
        } else {
          next.add(lead.id);
        }
        return next;
      });
      setLastSelectedLeadId(lead.id);
      return;
    }

    // Normal click without selection active: morph card into lead details modal
    haptic.light();
    openLeadDetailWithMorph(lead, e?.currentTarget);
  };

  const handleBulkMoveStage = async (targetStageId) => {
    if (selectedLeadIds.size === 0) return;
    setIsBulkStageMenuOpen(false);
    const targetCol = columns.find((c) => c.id === targetStageId);
    const targetStageName = targetCol?.label || targetStageId;
    const idsToMove = Array.from(selectedLeadIds);
    const selectedLeadsList = leads.filter((l) => selectedLeadIds.has(l.id) && l.stage !== targetStageId);

    if (selectedLeadsList.length === 0) {
      setSelectedLeadIds(new Set());
      setLastSelectedLeadId(null);
      return;
    }

    // Optimistic UI update
    setLeads((prev) =>
      prev.map((l) => (selectedLeadIds.has(l.id) ? { ...l, stage: targetStageId } : l))
    );
    const moveDeltas = {};
    const destBucket = resolveColumnBucketId(targetStageId, columns);
    selectedLeadsList.forEach((l) => {
      const srcBucket = resolveColumnBucketId(l.stage, columns);
      if (srcBucket !== destBucket) {
        moveDeltas[srcBucket] = (moveDeltas[srcBucket] || 0) - 1;
        moveDeltas[destBucket] = (moveDeltas[destBucket] || 0) + 1;
      }
    });
    adjustColumnPaginationCounts(moveDeltas);

    // Activity logs & automations
    selectedLeadsList.forEach((lead) => {
      recordActivity({
        type: 'stage_change',
        leadId: lead.id,
        leadName: lead.name,
        fromStage: lead.stage,
        toStage: targetStageId,
        assignedTo: lead.assigned_to || lead.assignedTo,
        userName: currentUser?.name
      });
      triggerStageAutomation(lead, targetStageId);
    });

    addNotification({
      type: 'bulk_stage_change',
      title: 'Bulk Stage Move',
      message: `Moved ${selectedLeadsList.length} leads to "${targetStageName}".`,
      timestamp: new Date().toISOString()
    });

    setSelectedLeadIds(new Set());
    setLastSelectedLeadId(null);

    try {
      if (!activeCompanyId) return;
      const { error } = await supabase
        .from('leads')
        .update({ stage: targetStageId })
        .in('id', idsToMove)
        .eq('company_id', activeCompanyId);
      if (error) {
        console.error('Error updating bulk stages in Supabase:', error.message);
      }
    } catch (err) {
      console.error('Network error during bulk stage update:', err);
    }
  };

  const handleBulkAssign = async (assigneeName) => {
    if (selectedLeadIds.size === 0) return;
    setIsBulkAssigneeMenuOpen(false);
    const targetVal = assigneeName === 'unassigned' ? 'unassigned' : assigneeName;
    const idsToAssign = Array.from(selectedLeadIds);
    const selectedLeadsList = leads.filter((l) => selectedLeadIds.has(l.id));

    // Optimistic UI update
    setLeads((prev) =>
      prev.map((l) => (selectedLeadIds.has(l.id) ? { ...l, assigned_to: targetVal } : l))
    );

    // Activity logs
    selectedLeadsList.forEach((lead) => {
      recordActivity({
        type: 'assignment',
        leadId: lead.id,
        leadName: lead.name,
        assignedTo: targetVal,
        userName: currentUser?.name
      });
    });

    addNotification({
      type: 'bulk_assignment',
      title: 'Bulk Lead Assignment',
      message: `Assigned ${selectedLeadsList.length} leads to ${targetVal === 'unassigned' ? 'Unassigned' : targetVal}.`,
      timestamp: new Date().toISOString()
    });

    setSelectedLeadIds(new Set());
    setLastSelectedLeadId(null);

    try {
      if (!activeCompanyId) return;
      const { error } = await supabase
        .from('leads')
        .update({ assigned_to: targetVal })
        .in('id', idsToAssign)
        .eq('company_id', activeCompanyId);
      if (error) {
        console.error('Error updating bulk assignment in Supabase:', error.message);
      }
    } catch (err) {
      console.error('Network error during bulk assignment:', err);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedLeadIds.size === 0) return;
    const idsToDelete = Array.from(selectedLeadIds);
    const count = idsToDelete.length;

    // Optimistic UI update
    const leadsToArchive = leads.filter((l) => selectedLeadIds.has(l.id));
    const deleteDeltas = {};
    leads.forEach((l) => {
      if (selectedLeadIds.has(l.id)) {
        const bucket = resolveColumnBucketId(l.stage, columns);
        deleteDeltas[bucket] = (deleteDeltas[bucket] || 0) - 1;
      }
    });
    setLeads((prev) => prev.filter((l) => !selectedLeadIds.has(l.id)));
    adjustColumnPaginationCounts(deleteDeltas);
    setIsBulkDeleteModalOpen(false);
    setSelectedLeadIds(new Set());
    setLastSelectedLeadId(null);

    addNotification({
      type: 'bulk_delete',
      title: 'Bulk Leads Deleted',
      message: `Moved ${count} ${count === 1 ? 'lead' : 'leads'} to Recycle Bin (30 days).`,
      timestamp: new Date().toISOString()
    });

    try {
      await archiveLeadsToRecycleBin({
        leads: leadsToArchive.length > 0 ? leadsToArchive : idsToDelete.map((id) => ({ id })),
        companyId: activeCompanyId,
        currentUser,
        pipelinesList
      });
      const { error } = await supabase
        .from('leads')
        .delete()
        .in('id', idsToDelete)
        .eq('company_id', activeCompanyId);
      if (error) {
        console.error('Error bulk deleting leads in Supabase:', error.message);
      }
    } catch (err) {
      console.error('Network error during bulk delete:', err);
    }
  };

  const renderAutoStrip = (leadId, item, channelType) => {
    let icon = null;
    let mainText = '';
    let statusClass = '';

    const channelName = channelType === 'whatsapp' ? 'Whatsapp' : channelType === 'email' ? 'Email' : 'Meta';

    if (item.status === 'countdown') {
      statusClass = 'is-countdown';
      if (channelType === 'whatsapp') {
        icon = <MessageSquare size={12} strokeWidth={2.2} className="lead-card-auto-strip-icon" />;
        mainText = `Sending Whatsapp in ${item.countdown}s...`;
      } else if (channelType === 'email') {
        icon = <Mail size={12} strokeWidth={2.2} className="lead-card-auto-strip-icon" />;
        mainText = `Sending Email in ${item.countdown}s...`;
      } else {
        icon = <Share2 size={12} strokeWidth={2.2} className="lead-card-auto-strip-icon" />;
        mainText = `Syncing with Meta in ${item.countdown}s...`;
      }
    } else if (item.status === 'sending') {
      statusClass = 'is-sending';
      icon = <span className="strip-micro-spinner" />;
      if (channelType === 'whatsapp') {
        mainText = 'Sending Whatsapp...';
      } else if (channelType === 'email') {
        mainText = 'Sending Email...';
      } else {
        mainText = 'Syncing with Meta...';
      }
    } else if (item.status === 'sent') {
      statusClass = 'is-sent';
      icon = <Check size={12} strokeWidth={2.6} className="lead-card-auto-strip-icon strip-check-icon" />;
      if (channelType === 'whatsapp') {
        mainText = 'Whatsapp Sent';
      } else if (channelType === 'email') {
        mainText = 'Email Sent';
      } else {
        mainText = 'Meta Synced';
      }
    } else if (item.status === 'failed') {
      statusClass = 'is-failed';
      icon = <AlertCircle size={12} strokeWidth={2.2} className="lead-card-auto-strip-icon" />;
      if (channelType === 'whatsapp') {
        mainText = 'Whatsapp Failed';
      } else if (channelType === 'email') {
        mainText = 'Email Failed';
      } else {
        mainText = 'Meta Sync Failed';
      }
    }

    return (
      <div
        key={channelType}
        className={`lead-card-auto-strip auto-strip-${channelType} ${statusClass}`}
        title={item.error ? `${channelName}: ${item.error}` : undefined}
      >
        <div key={item.status} className="strip-morph-content">
          {icon}
          <span className="lead-card-auto-strip-text">{mainText}</span>
        </div>
        <div className="lead-card-auto-strip-actions">
          {item.status === 'countdown' ? (
            <button
              type="button"
              className="lead-card-auto-strip-undo"
              onClick={(e) => handleCancelCardAutomation(leadId, e)}
              title="Undo automation"
            >
              Undo
            </button>
          ) : item.status === 'sent' ? (
            <span className="lead-card-auto-strip-badge">✓ Sent</span>
          ) : item.status === 'failed' ? (
            <span className="lead-card-auto-strip-badge">Failed</span>
          ) : null}
        </div>
      </div>
    );
  };

  const renderLeadCard = (
    lead,
    includeCompletedFollowUp = false,
    isFollowUpCol = false,
    colIndex = 0,
    cardIndex = 0
  ) => {
    const anim = animatingLeads[lead.id];
    // Only animate above-the-fold cards (first 7 per column) so large boards render at 120fps without compositor flicker
    const shouldEnter =
      !suppressAllEntranceRef.current &&
      !anim &&
      !isReducedMotionActive() &&
      colIndex < 8 &&
      cardIndex < 7 &&
      !suppressEntranceRef.current.has(lead.id);
    let animClass = shouldEnter ? 'lead-card-entrance' : '';
    if (anim) {
      if (anim.phase === 'exit') {
        animClass = anim.direction === 'right' ? 'lead-card-slide-out-right' : 'lead-card-slide-out-left';
      } else if (anim.phase === 'enter') {
        animClass = anim.direction === 'right' ? 'lead-card-slide-in-right' : 'lead-card-slide-in-left';
      }
    }

    const enterDelayMs = colIndex * 50 + cardIndex * 42;
    const stageDropdownKey = isFollowUpCol ? (lead._followUp?.id || lead.id) : lead.id;
    const isStageOpen = openDropdownLeadId === stageDropdownKey;
    const isAssigneeOpen = openAssigneeLeadId === lead.id;
    const isOpen = isStageOpen || isAssigneeOpen;
    const assignedUser = resolveAssignee(lead.assigned_to || lead.assignedTo);
    const createdMs = lead.created_at ? new Date(lead.created_at).getTime() : NaN;
    const hotLeadSettings = getHotLeadSettings();
    const entryStageColumn =
      columns.find((c) => c.is_entry) || columns.find((c) => c.id === 'new') || columns[0] || null;
    const isInEntryStage = Boolean(
      entryStageColumn &&
        (lead.stage === entryStageColumn.id || !columns.some((c) => c.id === lead.stage))
    );
    const isHotLead =
      hotLeadSettings.enabled &&
      isInEntryStage &&
      Number.isFinite(createdMs) &&
      Date.now() - createdMs <= hotLeadSettings.hours * 60 * 60 * 1000;
    const isCardSelected = selectedLeadIds.has(lead.id);
    const isMorphHidden = Boolean(
      isDetailOpen &&
        !isMobileScreen &&
        morphHasOrigin &&
        (isFollowUpCol && selectedLead?._followUp?.id
          ? selectedLead._followUp.id === lead._followUp?.id
          : selectedLead?.id === lead.id)
    );
    const cardReactKey =
      isFollowUpCol && lead._followUp?.id ? `${lead.id}::${lead._followUp.id}` : lead.id;

    const isDragDisabled = isFollowUpCol || isMobileScreen || Boolean(searchQuery.trim());
    const isSearchFocused = focusedLeadId === lead.id;

    return (
      <div
        key={cardReactKey}
        data-lead-id={lead.id}
        data-tour={isActive && colIndex === 0 && cardIndex === 0 ? (isFollowUpCol ? 'followups-first-card' : 'leads-first-card') : undefined}
        className={`lead-card-item ${generalSettings.compactCards ? 'is-compact' : ''} ${animClass} ${isOpen ? 'has-open-dropdown' : ''} ${draggedLeadId === lead.id ? 'is-dragging' : ''} ${isDragDisabled ? 'no-drag' : ''} ${isCardSelected ? 'is-selected' : ''} ${isMorphHidden ? 'is-morph-hidden' : ''} ${isSearchFocused ? 'is-search-focused' : ''}`}
        draggable={!isDragDisabled}
        onDragStart={isDragDisabled ? undefined : (e) => handleDragStart(e, lead)}
        onDragEnd={isDragDisabled ? undefined : handleDragEnd}
        onClick={(e) => handleLeadClick(lead, e)}
        style={{
          ...(shouldEnter ? { '--lead-enter-delay': `${enterDelayMs}ms` } : {}),
          ...(isOpen ? { zIndex: 100 } : {})
        }}
      >
        <div
          className="lead-card-header-handle"
          title={isDragDisabled ? undefined : "Drag to move card to another column"}
        >
          <div className="lead-card-title-group">
            <span className="lead-card-name">
              {searchQuery.trim() ? renderHighlightedText(lead.name, searchQuery) : lead.name}
            </span>
            {(() => {
              const cardPipe = pipelinesList.find((p) => p.id === lead.pipeline_id) || activePipeline;
              const val = getLeadDisplayValue(lead, cardPipe);
              if (!val || val <= 0) return null;
              const wonWithVal =
                isPipelineStageWon(cardPipe, lead.stage) &&
                doesPipelineTrackRevenue(cardPipe) &&
                lead.closed_value !== null &&
                lead.closed_value !== undefined;
              return (
                <span
                  className={`lead-card-value-pill ${wonWithVal ? 'is-won' : ''}`}
                  title={`${wonWithVal ? 'Closed Won Value' : 'Expected Deal Value'}: ${formatMoney(val, activeCurrency)}`}
                >
                  {formatMoneyCompact(val, activeCurrency)}
                </span>
              );
            })()}
            {lead.custom_fields?.icp_score && (
              <span
                className={`lead-card-icp-pill is-${lead.custom_fields.icp_tier || (lead.custom_fields.icp_score >= 85 ? 'hot' : 'warm')}`}
                title={`ICP Fit Score: ${lead.custom_fields.icp_score}% · ${lead.custom_fields.icp_reasoning || ''}`}
              >
                <span className="icp-pill-symbol">{lead.custom_fields.icp_score >= 85 ? '🔥' : '⚡'}</span>
                <span>{lead.custom_fields.icp_score}%</span>
              </span>
            )}
          </div>

          {isHotLead && (
            <span
              className="lead-card-hot-badge"
              title={`Hot lead · Created within last ${hotLeadSettings.hours}h`}
              aria-label="Hot lead"
            >
              <Flame size={15} strokeWidth={2.1} />
            </span>
          )}

          {isAdmin && (
            <div className="lead-card-assign-wrap" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
              {assignedUser ? (
                <button
                  type="button"
                  className={`lead-card-assignee-badge ${isAssigneeOpen ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenDropdownLeadId(null);
                    const rect = e.currentTarget.getBoundingClientRect();
                    const spaceBelow = window.innerHeight - rect.bottom;
                    setAssigneeDirection(spaceBelow < 260 ? 'up' : 'down');
                    setOpenAssigneeLeadId((prev) => (prev === lead.id ? null : lead.id));
                  }}
                  title={`Assigned to ${assignedUser.name}. Click to change.`}
                >
                  <span>{getInitials(assignedUser.name)}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className={`lead-card-assign-plus-btn ${isAssigneeOpen ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenDropdownLeadId(null);
                    const rect = e.currentTarget.getBoundingClientRect();
                    const spaceBelow = window.innerHeight - rect.bottom;
                    setAssigneeDirection(spaceBelow < 260 ? 'up' : 'down');
                    setOpenAssigneeLeadId((prev) => (prev === lead.id ? null : lead.id));
                  }}
                  title="Assign lead to team member"
                >
                  <Plus size={12} strokeWidth={2.4} />
                </button>
              )}

              {isAssigneeOpen && (
                <div className={`lead-card-assignee-menu ${assigneeDirection === 'up' ? 'drop-up' : ''}`} onClick={(e) => e.stopPropagation()}>
                  <div className="lead-card-assignee-menu-header">Assign lead</div>
                  <div className="lead-card-assignee-menu-list">
                    {teamMembers.map((member) => {
                      const isSelected =
                        assignedUser?.id === member.id ||
                        assignedUser?.name?.toLowerCase() === member.name?.toLowerCase();
                      return (
                        <button
                          key={member.id}
                          type="button"
                          className={`lead-card-assignee-menu-item ${isSelected ? 'selected' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAssignLead(lead.id, member.name);
                          }}
                        >
                          <div className="lead-card-assignee-item-left">
                            <span className="lead-assignee-avatar-mini">{getInitials(member.name)}</span>
                            <span className="lead-card-assignee-name">{member.name}</span>
                          </div>
                          {isSelected && <Check size={12} strokeWidth={2.5} className="lead-card-assignee-check" />}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className={`lead-card-assignee-menu-item ${!assignedUser ? 'selected' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAssignLead(lead.id, 'unassigned');
                      }}
                    >
                      <div className="lead-card-assignee-item-left">
                        <span className="lead-assignee-avatar-mini muted">—</span>
                        <span className="lead-card-assignee-name" style={{ color: 'var(--ink-muted)' }}>Unassigned</span>
                      </div>
                      {!assignedUser && <Check size={12} strokeWidth={2.5} className="lead-card-assignee-check" />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lead-card-contact-info">
          {(() => {
            const effectiveCardFields =
              (isFollowUpCol && lead.pipeline_id && cardFieldsByPipelineId.get(lead.pipeline_id)) ||
              cardFields;
            const phoneFieldDef = effectiveCardFields.find((f) => f.key === 'phone');
            const emailFieldDef = effectiveCardFields.find((f) => f.key === 'email');
            const cardPhone = resolveLeadPhone(lead, phoneFieldDef?.mapped_question);
            const cardEmail = resolveLeadEmail(lead, emailFieldDef?.mapped_question);
            const cardCity = lead.city || getLeadFieldValue(lead, { key: 'city', mapped_question: 'city' });
            return (
              <>
                {phoneFieldDef && (
                  cardPhone ? (
                    <div className="lead-card-contact-row">
                      <span className="lead-card-field-label">Phone :</span>
                      <span>
                        {searchQuery.trim()
                          ? renderHighlightedPhone(formatPhoneNumber(cardPhone), searchQuery)
                          : formatPhoneNumber(cardPhone)}
                      </span>
                      {lead.custom_fields?.phone_type && lead.custom_fields.phone_type !== 'standard' && (
                        <span
                          className="lead-card-verify-badge is-phone"
                          title={lead.custom_fields.phone_type === 'office_landline' ? 'Office Landline / Switchboard' : 'Direct Line'}
                        >
                          {lead.custom_fields.phone_type === 'office_landline' ? 'Office' : 'Direct'}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="lead-card-contact-row" style={{ opacity: 0.55 }}>
                      <span className="lead-card-field-label">Phone :</span>
                      <span style={{ fontStyle: 'italic', fontSize: '12px' }}>Unlisted phone</span>
                    </div>
                  )
                )}
                {emailFieldDef && (
                  cardEmail ? (
                    <div className="lead-card-contact-row">
                      <span className="lead-card-field-label">Email :</span>
                      <span className="lead-card-email-text">
                        {searchQuery.trim() ? renderHighlightedText(cardEmail, searchQuery) : cardEmail}
                      </span>
                      {lead.custom_fields?.mail_provider && lead.custom_fields.mail_provider !== 'None' && (
                        <span
                          className="lead-card-verify-badge is-email"
                          title={`Deliverability Verified via MX (${lead.custom_fields.mail_provider}) · Score: ${lead.custom_fields.quality_score || 85}/100`}
                        >
                          <Check size={9} strokeWidth={3} className="lead-card-verify-check" />
                          <span>{lead.custom_fields.mail_provider.replace('Google Workspace', 'Google').replace('Microsoft 365', 'M365').replace(' Consumer', '')}</span>
                        </span>
                      )}
                    </div>
                  ) : null
                )}
                {effectiveCardFields.some((f) => f.key === 'city') && cardCity && (
                  <div className="lead-card-contact-row">
                    <span className="lead-card-field-label">City :</span>
                    <span>{searchQuery.trim() ? renderHighlightedText(cardCity, searchQuery) : cardCity}</span>
                  </div>
                )}

                {/* Any other fields marked "Show on Card" */}
                {effectiveCardFields
                  .filter((f) => !['name', 'phone', 'email', 'city'].includes(f.key))
                  .map((f) => {
                    const val = getLeadFieldValue(lead, f);
                    if (!val) return null;
                    return (
                      <div key={f.key} className="lead-card-contact-row">
                        <span className="lead-card-field-label">{f.label} :</span>
                        <span>{String(val)}</span>
                      </div>
                    );
                  })}

                {!cardPhone && !cardEmail && !cardCity && (
                  <div className="lead-card-empty-contact">
                    <span>No contact details</span>
                  </div>
                )}
              </>
            );
          })()}
        </div>

        <div className="lead-card-footer">
          {!isFollowUpCol && generalSettings.showCardTimestamps && (
            <div className="lead-card-timestamp-col">
              <span className="lead-card-date">{formatDate(lead.date || lead.created_at)}</span>
              {formatTime(lead.created_at || lead.date) && (
                <span className="lead-card-time">{formatTime(lead.created_at || lead.date)}</span>
              )}
            </div>
          )}
          <div className="lead-card-actions" style={isFollowUpCol ? { width: '100%', justifyContent: 'space-between' } : undefined}>
            {isFollowUpCol ? (
              (() => {
                const fu = lead._followUp || getLeadFollowUp(lead.id, lead.name, includeCompletedFollowUp);
                const isDone = fu?.status === 'completed' || Boolean(includeCompletedFollowUp);
                const fuLeadId = fu?.lead_id || lead.id;
                const hasLinkedLead = Boolean(
                  isDone &&
                  (leads.some((l) => String(l.id) === String(fuLeadId)) ||
                    (fu?.lead_id && String(lead.id) === String(fu.lead_id)))
                );
                const leadPipeline = hasLinkedLead
                  ? pipelinesList.find((p) => p.id === lead.pipeline_id)
                  : null;
                const stageOptions = hasLinkedLead
                  ? Array.isArray(leadPipeline?.stages) && leadPipeline.stages.length > 0
                    ? [...leadPipeline.stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                    : columns
                  : [];
                const currentStageObj = stageOptions.find((c) => c.id === lead.stage);
                const currentStageLabel = currentStageObj?.label || currentStageObj?.name || 'Stage';
                const stageDropdownKey = fu?.id || lead.id;

                return (
                  <div
                    className="lead-card-followup-btn-group"
                    data-tour={isActive && isFollowUpCol && colIndex === 0 && cardIndex === 0 ? 'followups-card-actions' : undefined}
                  >
                    <button
                      type="button"
                      className={`lead-card-followup-toggle-btn ${isDone ? 'is-done' : 'is-pending'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (fu) handleToggleFollowUpDone(fu, !isDone);
                      }}
                      title={isDone ? "Mark as undone (reopen)" : "Mark as done"}
                      aria-label={isDone ? "Mark as undone (reopen)" : "Mark as done"}
                    >
                      {isDone ? (
                        <>
                          <RotateCcw size={11} strokeWidth={2.4} />
                          <span>Undone</span>
                        </>
                      ) : (
                        <>
                          <Check size={12} strokeWidth={2.2} />
                          <span>Mark Done</span>
                        </>
                      )}
                    </button>
                    {!isDone && fu && (
                      <button
                        type="button"
                        className="lead-card-followup-reschedule-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          openRescheduleModal(fu, lead);
                        }}
                        title="Reschedule follow-up"
                        aria-label="Reschedule follow-up"
                      >
                        <CalendarClock size={12} strokeWidth={2.2} />
                        <span>Reschedule</span>
                      </button>
                    )}
                    {isDone && hasLinkedLead && (
                      <div
                        className="lead-card-stage-dropdown-wrap lead-card-followup-stage-inline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canEditLead ? (
                          <button
                            type="button"
                            className={`lead-card-followup-stage-btn ${openDropdownLeadId === stageDropdownKey ? 'active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const spaceBelow = window.innerHeight - rect.bottom;
                              const isUp = spaceBelow < 300;
                              setDropdownDirection(isUp ? 'up' : 'down');
                              setOpenDropdownLeadId((prev) => (prev === stageDropdownKey ? null : stageDropdownKey));
                              if (isUp) {
                                e.currentTarget.closest('.lead-card-item')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                              }
                            }}
                            title={`Change lead stage${leadPipeline?.name ? ` (${leadPipeline.name})` : ''}`}
                            aria-label="Change lead stage"
                          >
                            <span className="lead-card-stage-label">{currentStageLabel}</span>
                            <ChevronDown size={12} strokeWidth={2} className="lead-card-stage-chevron" />
                          </button>
                        ) : (
                          <span
                            className="lead-card-followup-stage-btn"
                            style={{ cursor: 'default', opacity: 0.85 }}
                          >
                            <span className="lead-card-stage-label">{currentStageLabel}</span>
                          </span>
                        )}

                        {canEditLead && openDropdownLeadId === stageDropdownKey && (
                          <div
                            className={`lead-card-stage-menu ${dropdownDirection === 'up' ? 'drop-up' : ''}`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {stageOptions.map((col) => {
                              const isCurrent = lead.stage === col.id;
                              const optionLabel = col.label || col.name || col.id;
                              return (
                                <button
                                  key={col.id}
                                  type="button"
                                  className={`lead-card-stage-menu-item ${isCurrent ? 'selected' : ''}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenDropdownLeadId(null);
                                    handleMoveLeadStage(lead, col.id);
                                  }}
                                >
                                  <div className="lead-card-stage-item-left">
                                    <span>{optionLabel}</span>
                                  </div>
                                  {isCurrent && <Check size={12} strokeWidth={2.5} className="lead-card-stage-check" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              /* Custom Stage Dropdown */
              <div
                className="lead-card-stage-dropdown-wrap"
                data-tour={isActive && !isFollowUpCol && colIndex === 0 && cardIndex === 0 ? 'leads-card-stage' : undefined}
                onClick={(e) => e.stopPropagation()}
              >
                {canEditLead ? (
                  <button
                    type="button"
                    className={`lead-card-stage-btn ${openDropdownLeadId === lead.id ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const spaceBelow = window.innerHeight - rect.bottom;
                      const isUp = spaceBelow < 300;
                      setDropdownDirection(isUp ? 'up' : 'down');
                      setOpenDropdownLeadId((prev) => (prev === lead.id ? null : lead.id));
                      if (isUp) {
                        e.currentTarget.closest('.lead-card-item')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                      }
                    }}
                    title="Change stage"
                    aria-label="Change stage"
                  >
                    <span className="lead-card-stage-label">
                      {columns.find((c) => c.id === lead.stage)?.label || 'Stage'}
                    </span>
                    <ChevronDown size={11} strokeWidth={2} className="lead-card-stage-chevron" />
                  </button>
                ) : (
                  <span className="lead-card-stage-btn" style={{ cursor: 'default', opacity: 0.85 }}>
                    <span className="lead-card-stage-label">
                      {columns.find((c) => c.id === lead.stage)?.label || 'Stage'}
                    </span>
                  </span>
                )}

                {canEditLead && openDropdownLeadId === lead.id && (
                  <div className={`lead-card-stage-menu ${dropdownDirection === 'up' ? 'drop-up' : ''}`} onClick={(e) => e.stopPropagation()}>
                    {columns.map((col) => {
                      const isCurrent = lead.stage === col.id;
                      return (
                        <button
                          key={col.id}
                          type="button"
                          className={`lead-card-stage-menu-item ${isCurrent ? 'selected' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenDropdownLeadId(null);
                            handleMoveLeadStage(lead, col.id);
                          }}
                        >
                          <div className="lead-card-stage-item-left">
                            <span>{col.label}</span>
                          </div>
                          {isCurrent && <Check size={12} strokeWidth={2.5} className="lead-card-stage-check" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {isFollowUpCol ? (
              (() => {
                const fu = lead._followUp || getLeadFollowUp(lead.id, lead.name, includeCompletedFollowUp);
                return canDeleteFollowUp(currentUser, fu, lead) ? (
                  <button
                    type="button"
                    className="lead-action-icon-btn lead-delete-btn"
                    title="Delete follow-up"
                    aria-label="Delete follow-up"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (fu) {
                        setFollowUpToDelete({ lead, followUp: fu });
                      }
                    }}
                  >
                    <Trash2 size={14} strokeWidth={2} />
                  </button>
                ) : null;
              })()
            ) : (
              canDeleteLead && (
                <button
                  type="button"
                  className="lead-action-icon-btn lead-delete-btn"
                  title="Delete lead"
                  aria-label="Delete lead"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLeadToDelete(lead);
                  }}
                >
                  <Trash2 size={14} strokeWidth={2} />
                </button>
              )
            )}
          </div>
        </div>

        {/* Stacked Automation Status Strips (WhatsApp, Email, Meta) */}
        {(() => {
          const autoState = cardAutomations[lead.id];
          if (!autoState || !autoState.items) return null;
          const { whatsapp, email, meta } = autoState.items;
          if (!whatsapp && !email && !meta) return null;
          const leadFollowUp = getLeadFollowUp(lead.id, lead.name, includeCompletedFollowUp);

          return (
            <div
              className={`lead-card-automation-strips ${leadFollowUp ? 'has-followup-below' : ''}`}
              onClick={(e) => e.stopPropagation()}
            >
              {whatsapp && renderAutoStrip(lead.id, whatsapp, 'whatsapp')}
              {email && renderAutoStrip(lead.id, email, 'email')}
              {meta && renderAutoStrip(lead.id, meta, 'meta')}
            </div>
          );
        })()}

        {(() => {
          const { latest, chain, otherCount } = getLeadReassignmentChain(lead);
          if (!latest?.from_name) return null;
          const hasFollowUpBelow = Boolean(getLeadFollowUp(lead.id, lead.name, includeCompletedFollowUp));
          const tooltipText = chain
            .map((entry) => `${entry.from_name}${entry.reassigned_at ? ` (${formatDate(entry.reassigned_at)})` : ''}`)
            .join(' ← ');
          return (
            <div
              className={`lead-card-reassigned-footer ${hasFollowUpBelow ? 'has-followup-below' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                openLeadDetailWithMorph(lead, e.currentTarget);
              }}
              title={tooltipText}
            >
              <div className="lead-card-reassigned-content">
                <ArrowDownLeft size={12} strokeWidth={2.2} className="lead-card-reassigned-icon" />
                <span className="lead-card-reassigned-title">
                  {latest.from_name}
                  {otherCount > 0 && (
                    <span className="lead-card-reassigned-more"> &amp; {otherCount} more</span>
                  )}
                </span>
              </div>
              <div className="lead-card-reassigned-right">
                {latest.reassigned_at && (
                  <span className="lead-card-reassigned-date">
                    {formatDate(latest.reassigned_at)}
                  </span>
                )}
              </div>
            </div>
          );
        })()}

        {(() => {
          const leadFollowUp = lead._followUp || getLeadFollowUp(lead.id, lead.name, includeCompletedFollowUp);
          if (!leadFollowUp) return null;
          const urgency = leadFollowUp.status === 'completed' ? 'done' : getFollowUpUrgency(leadFollowUp.due_date);
          const lateLabel = urgency === 'overdue' ? formatFollowUpLateLabel(leadFollowUp.due_date) : '';
          return (
            <div
              className={`lead-card-followup-footer followup-${urgency}`}
              onClick={(e) => {
                e.stopPropagation();
                openLeadDetailWithMorph(lead, e.currentTarget);
              }}
              title={`Follow-up: ${leadFollowUp.title} (${formatFollowUpTime(leadFollowUp.due_date)})`}
            >
              <div className="lead-card-followup-content">
                <Clock size={11} strokeWidth={2.2} className="lead-card-followup-icon" />
                <span className="lead-card-followup-title">
                  {leadFollowUp.title}
                </span>
              </div>
              <div className="lead-card-followup-time-group">
                {lateLabel && (
                  <span className="lead-card-followup-late-pill">{lateLabel}</span>
                )}
                <span className="lead-card-followup-time">
                  {formatFollowUpTime(leadFollowUp.due_date, { omitToday: isFollowUpCol && urgency === 'today' })}
                </span>
              </div>
            </div>
          );
        })()}
      </div>
    );
  };

  const selectedLeadFollowUp = selectedLead
    ? selectedLead._followUp || getLeadFollowUp(selectedLead.id, selectedLead.name, true)
    : null;

  const isBoardSearchActive = Boolean(searchQuery.trim());
  const isAnySearchPending =
    isBoardSearchActive &&
    (isSearchRefreshing ||
      (!isFollowUpsView && isCrossSearching) ||
      searchQuery.trim() !== debouncedSearchQuery.trim());

  const boardColumnEntries = columns.map((column, colIdx) => {
    const isEntryCol = Boolean(column.is_entry);
    const columnLeads = filteredLeads.filter((l) => {
      if (l.stage === column.id) return true;
      if (isEntryCol && !columns.some((c) => c.id === l.stage)) {
        return true;
      }
      return false;
    });
    const colMeta = columnPagination[column.id];
    const colRenderLimit = colMeta?.renderLimit ?? LEADS_PAGE_SIZE;
    const visibleColumnLeads = columnLeads.slice(0, colRenderLimit);
    const displayColCount =
      typeof colMeta?.totalCount === 'number'
        ? Math.max(colMeta.totalCount, columnLeads.length)
        : columnLeads.length;
    const hasMoreInCol = Boolean(colMeta?.hasMore) || columnLeads.length > visibleColumnLeads.length;

    return {
      column,
      colIdx,
      isEntryCol,
      columnLeads,
      colMeta,
      colRenderLimit,
      visibleColumnLeads,
      displayColCount,
      hasMoreInCol
    };
  });

  const nonEmptyBoardEntries = boardColumnEntries.filter(
    (entry) => entry.columnLeads.length > 0 || entry.displayColCount > 0
  );
  const totalActiveSearchMatches = nonEmptyBoardEntries.reduce(
    (sum, entry) => sum + entry.displayColCount,
    0
  );

  const otherPipelineGroups = (() => {
    if (isFollowUpsView || !isBoardSearchActive) return [];
    const map = new Map();
    crossSearchResults.forEach((r) => {
      if (!r.isOtherPipeline || !r.pipeline?.id) return;
      if (!map.has(r.pipeline.id)) {
        map.set(r.pipeline.id, { pipeline: r.pipeline, count: 0, sampleItem: r });
      }
      map.get(r.pipeline.id).count += 1;
    });
    return Array.from(map.values());
  })();

  const hiddenReassignedMatches =
    !isFollowUpsView && isBoardSearchActive && filterType !== 'reassigned'
      ? crossSearchResults.filter((r) => !r.isOtherPipeline && r.isReassigned)
      : [];

  const nonEmptyFollowUpCols = followUpColumns.filter((c) => c.items.length > 0);
  const totalFuSearchMatches = nonEmptyFollowUpCols.reduce((sum, c) => sum + c.items.length, 0);

  return (
    <div className="leads-view-container">
      {/* Informative banner if Supabase table is not yet created in the schema */}
      {tableMissing && (
        <div className="leads-notice-bar">
          <div className="leads-notice-content">
            <AlertCircle size={15} color="var(--status-warning-solid)" />
            <span>
              Connected to Supabase! Run the table script in <span className="leads-notice-code">supabase/schema.sql</span> to save leads to PostgreSQL.
            </span>
          </div>
          <button
            type="button"
            className="leads-notice-dismiss"
            onClick={() => setTableMissing(false)}
            title="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top Controls Toolbar */}
      <div className="leads-toolbar" data-tour={isActive ? (isFollowUpsView ? 'followups-toolbar' : 'leads-toolbar') : undefined}>
        <div className="leads-filters-group">
          {/* Multi-Pipeline Switcher */}
          {!isFollowUpsView && visiblePipelines.length > 1 ? (() => {
            const salesPipes = visiblePipelines.filter((p) => p.pipeline_type !== 'cold');
            const discoveryPipes = visiblePipelines.filter((p) => p.pipeline_type === 'cold');
            return (
              <div
                className="leads-filter-dropdown-wrap"
                ref={pipelineDropdownRef}
                data-tour={isActive ? 'leads-pipeline-switcher' : undefined}
              >
                <button
                  type="button"
                  className={`lead-filter-dropdown-btn ${isPipelineDropdownOpen ? 'active' : ''}`}
                  onClick={() => setIsPipelineDropdownOpen((prev) => !prev)}
                  title={isColdPipeline ? 'Switch Discovery Pipeline' : 'Switch Pipeline'}
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  {isColdPipeline ? (
                    <Compass size={13} strokeWidth={2} style={{ color: 'var(--ink-primary)' }} />
                  ) : (
                    <GitFork size={13} strokeWidth={2} style={{ color: 'var(--ink-primary)' }} />
                  )}
                  <span style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                    {activePipeline?.name || (isColdPipeline ? 'Discovery Pipeline' : 'Pipeline')}
                  </span>
                  <ChevronDown size={14} strokeWidth={2} className={`filter-chevron ${isPipelineDropdownOpen ? 'open' : ''}`} />
                </button>

                {isPipelineDropdownOpen && (
                  <div className="lead-filter-dropdown-menu" role="listbox" style={{ minWidth: '195px' }}>
                    {salesPipes.map((pipe) => {
                      const isSelected = activePipelineId === pipe.id;
                      return (
                        <button
                          key={pipe.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`lead-filter-dropdown-item ${isSelected ? 'selected' : ''}`}
                          onClick={() => handleSelectPipeline(pipe.id)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <GitFork size={13} style={{ color: isSelected ? 'var(--dropdown-item-selected-text)' : 'var(--ink-muted)' }} />
                            <span>{pipe.name}</span>
                          </div>
                          {isSelected && <Check size={13} strokeWidth={2.5} />}
                        </button>
                      );
                    })}

                    {salesPipes.length > 0 && discoveryPipes.length > 0 && (
                      <div className="lead-pipeline-dropdown-divider" role="separator" />
                    )}

                    {discoveryPipes.map((pipe) => {
                      const isSelected = activePipelineId === pipe.id;
                      return (
                        <button
                          key={pipe.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`lead-filter-dropdown-item ${isSelected ? 'selected' : ''}`}
                          onClick={() => handleSelectPipeline(pipe.id)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Compass size={13} style={{ color: isSelected ? 'var(--dropdown-item-selected-text)' : 'var(--ink-muted)' }} />
                            <span>{pipe.name}</span>
                          </div>
                          {isSelected && <Check size={13} strokeWidth={2.5} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })() : !isFollowUpsView && visiblePipelines.length === 1 ? (
            <div
              className="lead-filter-dropdown-btn"
              data-tour={isActive ? 'leads-pipeline-switcher' : undefined}
              style={{ borderColor: 'var(--border-default)', cursor: 'default', background: 'var(--surface-subtle)' }}
              title={isColdPipeline ? 'Assigned Discovery Pipeline' : 'Assigned Pipeline'}
            >
              {isColdPipeline ? (
                <Compass size={13} strokeWidth={2} style={{ color: 'var(--ink-primary)' }} />
              ) : (
                <GitFork size={13} strokeWidth={2} style={{ color: 'var(--ink-primary)' }} />
              )}
              <span style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                {visiblePipelines[0]?.name || (isColdPipeline ? 'Discovery Pipeline' : 'Pipeline')}
              </span>
            </div>
          ) : null}

          {isFollowUpsView ? (
            followUpScope === 'all' ? (
              <div
                className="leads-filter-dropdown-wrap"
                ref={filterDropdownRef}
                data-tour={isActive && isFollowUpsView ? 'followups-owner-filter' : undefined}
              >
                <button
                  type="button"
                  className={`lead-filter-dropdown-btn ${isFilterDropdownOpen ? 'active' : ''}`}
                  onClick={() => setIsFilterDropdownOpen((prev) => !prev)}
                  aria-haspopup="listbox"
                  aria-expanded={isFilterDropdownOpen}
                >
                  <CalendarClock size={14} strokeWidth={2} style={{ color: 'var(--ink-primary)' }} />
                  <span>{activeFollowUpFilterLabel}</span>
                  <ChevronDown size={14} strokeWidth={2} className={`filter-chevron ${isFilterDropdownOpen ? 'open' : ''}`} />
                </button>

                {isFilterDropdownOpen && (
                  <div
                    className="lead-filter-dropdown-menu"
                    role="listbox"
                    onMouseMove={(e) => {
                      const nextX = e.clientX;
                      const nextY = e.clientY;
                      filterMenuCursorRef.current = { x: nextX, y: nextY };
                    }}
                  >
                    {followUpFilterOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={followUpOwnerFilter === opt.value}
                        className={`lead-filter-dropdown-item ${followUpOwnerFilter === opt.value ? 'selected' : ''}`}
                        onMouseEnter={(e) => {
                          if (isByUserMenuOpen && !isInByUserSafeTriangle(e.clientX, e.clientY)) {
                            setIsByUserMenuOpen(false);
                          }
                        }}
                        onClick={() => {
                          setFollowUpOwnerFilter(opt.value);
                          setSelectedFilterUser(null);
                          setIsByUserMenuOpen(false);
                          setIsFilterDropdownOpen(false);
                        }}
                      >
                        <span>{opt.label}</span>
                        {followUpOwnerFilter === opt.value && <Check size={14} strokeWidth={2} />}
                      </button>
                    ))}

                    {teamMembers.length > 0 && (
                      <div
                        className={`lead-filter-submenu-wrap ${isByUserMenuOpen ? 'is-open' : ''}`}
                        style={{ '--submenu-h': `${Math.min(260, teamMembers.length * 38 + 8)}px` }}
                        onMouseEnter={openByUserMenu}
                        onMouseLeave={handleLeaveByUserMenu}
                      >
                        <button
                          type="button"
                          className={`lead-filter-dropdown-item ${followUpOwnerFilter === 'by_user' ? 'selected' : ''}`}
                          onClick={() => setIsByUserMenuOpen((prev) => !prev)}
                          aria-expanded={isByUserMenuOpen}
                        >
                          <span>By User</span>
                          <ChevronRight size={14} strokeWidth={2} />
                        </button>

                        {isByUserMenuOpen && (
                          <div
                            ref={byUserSubmenuRef}
                            className="lead-filter-submenu"
                            role="listbox"
                            aria-label="Filter follow-ups by user"
                            onMouseEnter={openByUserMenu}
                          >
                            {teamMembers.map((member) => {
                              const isSelectedMember =
                                followUpOwnerFilter === 'by_user' &&
                                (selectedFilterUser?.id === member.id ||
                                  selectedFilterUser?.name === member.name);
                              return (
                                <button
                                  key={member.id || member.name}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelectedMember}
                                  className={`lead-filter-dropdown-item ${isSelectedMember ? 'selected' : ''}`}
                                  onClick={() => {
                                    setFollowUpOwnerFilter('by_user');
                                    setSelectedFilterUser(member);
                                    setIsByUserMenuOpen(false);
                                    setIsFilterDropdownOpen(false);
                                  }}
                                >
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {member.name}
                                  </span>
                                  {isSelectedMember && <Check size={14} strokeWidth={2} style={{ flexShrink: 0 }} />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div
                className="lead-filter-dropdown-btn"
                data-tour={isActive && isFollowUpsView ? 'followups-owner-filter' : undefined}
                style={{ borderColor: 'var(--border-default)', cursor: 'default', background: 'var(--surface-subtle)' }}
                title="Showing your follow-ups"
              >
                <CalendarClock size={14} strokeWidth={2} style={{ color: 'var(--ink-primary)' }} />
                <span style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>My Follow-ups</span>
              </div>
            )
          ) : (
            <>
              <div
                className="leads-filter-dropdown-wrap"
                ref={filterDropdownRef}
                data-tour={isActive && !isFollowUpsView ? 'leads-owner-filter' : undefined}
              >
                <button
                  type="button"
                  className={`lead-filter-dropdown-btn ${isFilterDropdownOpen ? 'active' : ''}`}
                  onClick={() => setIsFilterDropdownOpen((prev) => !prev)}
                  aria-haspopup="listbox"
                  aria-expanded={isFilterDropdownOpen}
                >
                  <span>{activeFilterLabel}</span>
                  <ChevronDown size={14} strokeWidth={2} className={`filter-chevron ${isFilterDropdownOpen ? 'open' : ''}`} />
                </button>

                {isFilterDropdownOpen && (
                  <div
                    className="lead-filter-dropdown-menu"
                    role="listbox"
                    onMouseMove={(e) => {
                      filterMenuCursorRef.current = { x: e.clientX, y: e.clientY };
                    }}
                  >
                    {userFilterOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={filterType === opt.value}
                        className={`lead-filter-dropdown-item ${filterType === opt.value ? 'selected' : ''}`}
                        onMouseEnter={(e) => {
                          if (isByUserMenuOpen && !isInByUserSafeTriangle(e.clientX, e.clientY)) {
                            setIsByUserMenuOpen(false);
                          }
                          if (isReassignedMenuOpen && !isInReassignedSafeTriangle(e.clientX, e.clientY)) {
                            setIsReassignedMenuOpen(false);
                          }
                        }}
                        onClick={() => {
                          setFilterType(opt.value);
                          setSelectedFilterUser(null);
                          setReassignedFromFilter('all');
                          setReassignedOwnerFilter(defaultReassignedOwnerFilter);
                          setIsByUserMenuOpen(false);
                          setIsReassignedMenuOpen(false);
                          setIsFilterDropdownOpen(false);
                        }}
                      >
                        <span>{opt.label}</span>
                        {filterType === opt.value && <Check size={14} strokeWidth={2} />}
                      </button>
                    ))}

                    {(reassignedSources.length > 0 || filterType === 'reassigned') && (
                      <div
                        className={`lead-filter-submenu-wrap ${isReassignedMenuOpen ? 'is-open' : ''}`}
                        style={{ '--submenu-h': `${Math.min(260, (reassignedSources.length + 1) * 38 + 8)}px` }}
                        onMouseEnter={openReassignedMenu}
                        onMouseLeave={handleLeaveReassignedMenu}
                      >
                        <button
                          type="button"
                          className={`lead-filter-dropdown-item ${filterType === 'reassigned' ? 'selected' : ''}`}
                          onClick={() => {
                            setIsByUserMenuOpen(false);
                            setIsReassignedMenuOpen((prev) => !prev);
                          }}
                          aria-expanded={isReassignedMenuOpen}
                        >
                          <span>Reassigned</span>
                          <ChevronRight size={14} strokeWidth={2} />
                        </button>

                        {isReassignedMenuOpen && (
                          <div
                            ref={reassignedSubmenuRef}
                            className="lead-filter-submenu"
                            role="listbox"
                            aria-label="Filter reassigned leads by previous owner"
                            onMouseEnter={openReassignedMenu}
                          >
                            <button
                              type="button"
                              role="option"
                              aria-selected={filterType === 'reassigned' && reassignedFromFilter === 'all'}
                              className={`lead-filter-dropdown-item ${filterType === 'reassigned' && reassignedFromFilter === 'all' ? 'selected' : ''}`}
                              onClick={() => {
                                if (filterType !== 'reassigned') {
                                  setReassignedOwnerFilter(defaultReassignedOwnerFilter);
                                }
                                setFilterType('reassigned');
                                setSelectedFilterUser(null);
                                setReassignedFromFilter('all');
                                setIsReassignedMenuOpen(false);
                                setIsFilterDropdownOpen(false);
                              }}
                            >
                              <span>All Reassigned</span>
                              {filterType === 'reassigned' && reassignedFromFilter === 'all' && (
                                <Check size={14} strokeWidth={2} style={{ flexShrink: 0 }} />
                              )}
                            </button>

                            {reassignedSources.map((src) => {
                              const isSelectedSrc =
                                filterType === 'reassigned' &&
                                reassignedFromFilter.toLowerCase() === src.name.toLowerCase();
                              return (
                                <button
                                  key={src.name}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelectedSrc}
                                  className={`lead-filter-dropdown-item ${isSelectedSrc ? 'selected' : ''}`}
                                  onClick={() => {
                                    if (filterType !== 'reassigned') {
                                      setReassignedOwnerFilter(defaultReassignedOwnerFilter);
                                    }
                                    setFilterType('reassigned');
                                    setSelectedFilterUser(null);
                                    setReassignedFromFilter(src.name);
                                    setIsReassignedMenuOpen(false);
                                    setIsFilterDropdownOpen(false);
                                  }}
                                >
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {src.name}
                                  </span>
                                  {isSelectedSrc && <Check size={14} strokeWidth={2} style={{ flexShrink: 0 }} />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {canViewAllLeads && teamMembers.length > 0 && (
                      <div
                        className={`lead-filter-submenu-wrap ${isByUserMenuOpen ? 'is-open' : ''}`}
                        style={{ '--submenu-h': `${Math.min(260, teamMembers.length * 38 + 8)}px` }}
                        onMouseEnter={() => {
                          setIsReassignedMenuOpen(false);
                          openByUserMenu();
                        }}
                        onMouseLeave={handleLeaveByUserMenu}
                      >
                        <button
                          type="button"
                          className={`lead-filter-dropdown-item ${filterType === 'by_user' ? 'selected' : ''}`}
                          onClick={() => {
                            setIsReassignedMenuOpen(false);
                            setIsByUserMenuOpen((prev) => !prev);
                          }}
                          aria-expanded={isByUserMenuOpen}
                        >
                          <span>By User</span>
                          <ChevronRight size={14} strokeWidth={2} />
                        </button>

                        {isByUserMenuOpen && (
                          <div
                            ref={byUserSubmenuRef}
                            className="lead-filter-submenu"
                            role="listbox"
                            aria-label="Filter leads by user"
                            onMouseEnter={openByUserMenu}
                          >
                            {teamMembers.map((member) => {
                              const isSelectedMember =
                                filterType === 'by_user' &&
                                (selectedFilterUser?.id === member.id ||
                                  selectedFilterUser?.name === member.name);
                              return (
                                <button
                                  key={member.id || member.name}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelectedMember}
                                  className={`lead-filter-dropdown-item ${isSelectedMember ? 'selected' : ''}`}
                                  onClick={() => {
                                    setFilterType('by_user');
                                    setSelectedFilterUser(member);
                                    setReassignedFromFilter('all');
                                    setReassignedOwnerFilter(defaultReassignedOwnerFilter);
                                    setIsByUserMenuOpen(false);
                                    setIsFilterDropdownOpen(false);
                                  }}
                                >
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {member.name}
                                  </span>
                                  {isSelectedMember && <Check size={14} strokeWidth={2} style={{ flexShrink: 0 }} />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {canViewAllLeads && filterType === 'reassigned' && (
                <div className="leads-filter-dropdown-wrap" ref={reassignedOwnerDropdownRef}>
                  <button
                    type="button"
                    className={`lead-filter-dropdown-btn ${isReassignedOwnerOpen ? 'active' : ''}`}
                    onClick={() => setIsReassignedOwnerOpen((prev) => !prev)}
                    aria-haspopup="listbox"
                    aria-expanded={isReassignedOwnerOpen}
                  >
                    <span>{activeReassignedOwnerLabel}</span>
                    <ChevronDown size={14} strokeWidth={2} className={`filter-chevron ${isReassignedOwnerOpen ? 'open' : ''}`} />
                  </button>

                  {isReassignedOwnerOpen && (
                    <div className="lead-filter-dropdown-menu" role="listbox" aria-label="Filter reassigned leads by current owner">
                      <button
                        type="button"
                        role="option"
                        aria-selected={reassignedOwnerFilter === 'all'}
                        className={`lead-filter-dropdown-item ${reassignedOwnerFilter === 'all' ? 'selected' : ''}`}
                        onClick={() => {
                          setReassignedOwnerFilter('all');
                          setIsReassignedOwnerOpen(false);
                        }}
                      >
                        <span>All Owners</span>
                        {reassignedOwnerFilter === 'all' && <Check size={14} strokeWidth={2} />}
                      </button>

                      <button
                        type="button"
                        role="option"
                        aria-selected={reassignedOwnerFilter === 'unassigned'}
                        className={`lead-filter-dropdown-item ${reassignedOwnerFilter === 'unassigned' ? 'selected' : ''}`}
                        onClick={() => {
                          setReassignedOwnerFilter('unassigned');
                          setIsReassignedOwnerOpen(false);
                        }}
                      >
                        <span>Unassigned</span>
                        {reassignedOwnerFilter === 'unassigned' && <Check size={14} strokeWidth={2} />}
                      </button>

                      {teamMembers.map((member) => {
                        const isSelectedOwner =
                          reassignedOwnerFilter &&
                          typeof reassignedOwnerFilter === 'object' &&
                          (reassignedOwnerFilter.id === member.id ||
                            reassignedOwnerFilter.name === member.name);
                        return (
                          <button
                            key={member.id || member.name}
                            type="button"
                            role="option"
                            aria-selected={isSelectedOwner}
                            className={`lead-filter-dropdown-item ${isSelectedOwner ? 'selected' : ''}`}
                            onClick={() => {
                              setReassignedOwnerFilter(member);
                              setIsReassignedOwnerOpen(false);
                            }}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {member.name}
                            </span>
                            {isSelectedOwner && <Check size={14} strokeWidth={2} style={{ flexShrink: 0 }} />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="leads-actions-group">
          <div
            className={`leads-search-wrapper ${!isFollowUpsView && isSearchDropdownOpen && searchQuery.trim().length >= 2 ? 'is-dropdown-open' : ''}`}
            ref={searchWrapperRef}
            data-tour={isActive ? (isFollowUpsView ? 'followups-search' : 'leads-search') : undefined}
          >
            <Search size={15} strokeWidth={1.75} className="leads-search-icon" />
            <input
              type="text"
              className={`leads-search-input ${searchQuery ? 'has-value' : ''}`}
              placeholder={filterType === 'followups' ? 'Search follow-ups...' : `Search ${entityPlural.toLowerCase()} across pipelines...`}
              value={searchQuery}
              onFocus={() => {
                if (!isFollowUpsView && searchQuery.trim().length >= 2) {
                  setIsSearchDropdownOpen(true);
                }
              }}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                if (!isFollowUpsView) {
                  setIsSearchDropdownOpen(val.trim().length >= 2);
                }
              }}
              onKeyDown={(e) => {
                if (isFollowUpsView || !isSearchDropdownOpen) return;
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsSearchDropdownOpen(false);
                  setHighlightedSearchIdx(-1);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (crossSearchResults.length > 0) {
                    setHighlightedSearchIdx((prev) => (prev + 1) % crossSearchResults.length);
                  }
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (crossSearchResults.length > 0) {
                    setHighlightedSearchIdx((prev) => (prev <= 0 ? crossSearchResults.length - 1 : prev - 1));
                  }
                } else if (e.key === 'Enter' && highlightedSearchIdx >= 0 && crossSearchResults[highlightedSearchIdx]) {
                  e.preventDefault();
                  handleSelectCrossSearchResult(crossSearchResults[highlightedSearchIdx]);
                }
              }}
            />
            {isAnySearchPending && (
              <Loader2 size={14} strokeWidth={2} className="leads-search-spinner" aria-hidden="true" />
            )}
            {searchQuery && (
              <button
                type="button"
                className="leads-search-clear-btn"
                onClick={() => {
                  setSearchQuery('');
                  setIsSearchDropdownOpen(false);
                  setHighlightedSearchIdx(-1);
                }}
                aria-label="Clear search"
                title="Clear search"
              >
                <X size={14} strokeWidth={2} />
              </button>
            )}

            {!isFollowUpsView && isSearchDropdownOpen && searchQuery.trim().length >= 2 && (
              <div className="leads-cross-search-dropdown" role="listbox" aria-label="Search results across pipelines">
                <div className="leads-cross-search-header">
                  <span>
                    {isCrossSearching || searchQuery.trim() !== debouncedSearchQuery.trim()
                      ? 'Searching...'
                      : crossSearchResults.length > 0
                        ? `${crossSearchResults.length} match${crossSearchResults.length === 1 ? '' : 'es'}`
                        : 'No matches'}
                  </span>
                </div>

                {!(isCrossSearching && crossSearchResults.length === 0) && crossSearchResults.length > 0 && (
                  <div className="leads-cross-search-list">
                    {crossSearchResults.map((item, idx) => {
                      const ownerUser = resolveAssignee(item.assigned_to);
                      const subText = item.phone ? formatPhoneNumber(item.phone) : item.email || '';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={highlightedSearchIdx === idx}
                          className={`leads-cross-search-item ${highlightedSearchIdx === idx ? 'is-highlighted' : ''}`}
                          onClick={() => handleSelectCrossSearchResult(item)}
                          onMouseEnter={() => setHighlightedSearchIdx(idx)}
                        >
                          <div className="leads-cross-search-main">
                            <span className="leads-cross-search-name">{item.name || 'Unnamed Lead'}</span>
                            {subText && (
                              <span className="leads-cross-search-sub">{subText}</span>
                            )}
                          </div>
                          <div className="leads-cross-search-meta">
                            <span className="leads-cross-pipe">{item.pipeline?.name}</span>
                            {ownerUser && (
                              <span className="leads-cross-owner" title={ownerUser.name}>
                                {getInitials(ownerUser.name)}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Date Range Filter */}
          {!isFollowUpsView && (
          <div
            className="lead-date-filter-wrapper"
            ref={dateDropdownRef}
            data-tour={isActive && !isFollowUpsView ? 'leads-date-filter' : undefined}
          >
            <button
              type="button"
              className={`lead-date-filter-btn ${dateFilter !== 'all' ? 'active' : ''}`}
              onClick={() => setIsDateDropdownOpen((prev) => !prev)}
              aria-label="Filter by Creation Date"
            >
              <Calendar size={14} strokeWidth={1.8} />
              <span>{getDateFilterLabel()}</span>
              <ChevronDown size={12} strokeWidth={2} />
            </button>

            {dateFilter !== 'all' && (
              <button
                type="button"
                className="lead-date-clear-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setDateFilter('all');
                  setCustomStartDate('');
                  setCustomEndDate('');
                }}
                title="Reset date filter"
              >
                <X size={14} strokeWidth={2} />
              </button>
            )}

            {isDateDropdownOpen && (
              <div className="lead-date-dropdown-menu">
                {[
                  { id: 'all', label: 'All Time' },
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: '7days', label: 'Last 7 Days' },
                  { id: '30days', label: 'Last 30 Days' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'custom', label: 'Custom Range...' }
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`lead-date-preset-item ${dateFilter === item.id ? 'selected' : ''}`}
                    onClick={() => {
                      setDateFilter(item.id);
                      if (item.id !== 'custom') {
                        setIsDateDropdownOpen(false);
                      }
                    }}
                  >
                    <span>{item.label}</span>
                    {dateFilter === item.id && <Check size={13} strokeWidth={2} />}
                  </button>
                ))}

                {dateFilter === 'custom' && (
                  <div className="lead-date-custom-box">
                    <div className="lead-date-custom-row">
                      <input
                        type="date"
                        className="lead-date-custom-input"
                        value={customStartDate}
                        onChange={(e) => setCustomStartDate(e.target.value)}
                        placeholder="From"
                      />
                      <span>to</span>
                      <input
                        type="date"
                        className="lead-date-custom-input"
                        value={customEndDate}
                        onChange={(e) => setCustomEndDate(e.target.value)}
                        placeholder="To"
                      />
                    </div>
                    <button
                      type="button"
                      className="lead-date-apply-btn"
                      onClick={() => setIsDateDropdownOpen(false)}
                    >
                      Apply Range
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          )}

          {/* Export Leads to CSV */}
          {!isFollowUpsView && (
            <button
              type="button"
              className="lead-export-btn"
              data-tour={isActive && !isFollowUpsView ? 'leads-export' : undefined}
              onClick={handleExportCSV}
              aria-label={`Export filtered ${entityPlural.toLowerCase()} to CSV`}
            >
              <Download size={14} strokeWidth={1.8} />
              <span>Export</span>
            </button>
          )}

          {!isFollowUpsView && currentUser?.role === 'admin' && onNavigate && (
            <button
              type="button"
              className="lead-import-btn"
              onClick={() => onNavigate('Admin', 'import')}
              aria-label="Import leads in bulk from CSV"
            >
              <UploadCloud size={14} strokeWidth={1.8} />
              <span>Import CSV</span>
            </button>
          )}

          {filterType === 'followups' ? (
            <button
              type="button"
              className="lead-create-btn"
              data-tour={isActive && isFollowUpsView ? 'followups-add-btn' : undefined}
              onClick={() => {
                setFollowUpTargetLead(null);
                setIsScheduleFollowUpOpen(true);
              }}
              aria-label="Schedule a new follow-up"
            >
              <Plus size={15} strokeWidth={2} />
              <span>New Follow-up</span>
            </button>
          ) : (
            canEditLead && (
              <button
                type="button"
                className="lead-create-btn"
                data-tour={isActive && !isFollowUpsView ? 'leads-add-btn' : undefined}
                onClick={() => setIsModalOpen(true)}
              >
                <Plus size={15} strokeWidth={2} />
                <span>New {entitySingular}</span>
              </button>
            )
          )}

          {/* Maximize / Exit full-screen focus mode */}
          {typeof onToggleMaximize === 'function' && (
            <button
              type="button"
              className="lead-export-btn lead-maximize-btn"
              onClick={onToggleMaximize}
              aria-label={isMaximized ? 'Exit full screen' : 'Maximize leads to full screen'}
              aria-pressed={isMaximized}
            >
              {isMaximized ? (
                <Minimize2 size={14} strokeWidth={1.8} />
              ) : (
                <Maximize2 size={14} strokeWidth={1.8} />
              )}
              <span>{isMaximized ? 'Exit full screen (Esc)' : 'Full screen'}</span>
            </button>
          )}
        </div>

        {/* Mobile Toolbar Actions (Right aligned hamburger) */}
        <div className="leads-mobile-toolbar-actions">
          <button
            type="button"
            className={`leads-mobile-menu-btn ${isMobileDrawerOpen && !isMobileDrawerClosing ? 'active' : ''}`}
            onClick={() => {
              haptic.light();
              if (isMobileDrawerOpen && !isMobileDrawerClosing) {
                closeMobileDrawer();
              } else {
                openMobileDrawer();
              }
            }}
            aria-label={isMobileDrawerOpen && !isMobileDrawerClosing ? 'Close filters and actions' : 'Open filters and actions'}
            title="Filters & Actions"
          >
            <span className="leads-mobile-menu-icon-wrap" aria-hidden="true">
              <Menu size={21} strokeWidth={2} className="leads-mobile-menu-icon leads-mobile-menu-icon-open" />
              <X size={21} strokeWidth={2} className="leads-mobile-menu-icon leads-mobile-menu-icon-close" />
            </span>
          </button>
        </div>
      </div>

      {/* Slim Search Summary Strip (when searching) */}
      {isBoardSearchActive && (
        <div className="leads-search-summary-bar" role="status" aria-live="polite">
          <div className="leads-search-summary-left">
            <span className="leads-search-summary-text">
              {filterType === 'followups' ? (
                totalFuSearchMatches > 0 ? (
                  <>
                    <strong>{totalFuSearchMatches}</strong> follow-up{totalFuSearchMatches === 1 ? '' : 's'} across <strong>{nonEmptyFollowUpCols.length}</strong> column{nonEmptyFollowUpCols.length === 1 ? '' : 's'}
                  </>
                ) : (
                  <>No follow-ups matching &ldquo;{searchQuery.trim()}&rdquo;</>
                )
              ) : isAnySearchPending && nonEmptyBoardEntries.length === 0 ? (
                <>Searching &ldquo;{searchQuery.trim()}&rdquo;&hellip;</>
              ) : totalActiveSearchMatches > 0 ? (
                <>
                  <strong>{totalActiveSearchMatches}</strong> match{totalActiveSearchMatches === 1 ? '' : 'es'} across <strong>{nonEmptyBoardEntries.length}</strong> stage{nonEmptyBoardEntries.length === 1 ? '' : 's'} in {activePipeline?.name || 'this pipeline'}
                </>
              ) : (
                <>No matches in {activePipeline?.name || 'this pipeline'}</>
              )}
            </span>

            {!isFollowUpsView && (otherPipelineGroups.length > 0 || hiddenReassignedMatches.length > 0 || dateFilter !== 'all') && (
              <div className="leads-search-summary-chips">
                {otherPipelineGroups.map(({ pipeline, count, sampleItem }) => (
                  <button
                    key={pipeline.id}
                    type="button"
                    className="leads-search-summary-chip"
                    onClick={() => {
                      setIsSearchDropdownOpen(false);
                      setHighlightedSearchIdx(-1);
                      if (isMobileDrawerOpen) closeMobileDrawer();
                      handleSelectPipeline(pipeline.id);
                      if (sampleItem?.isReassigned) {
                        setFilterType('reassigned');
                        setReassignedFromFilter('all');
                        if (canViewAllLeads) setReassignedOwnerFilter('all');
                      } else if (filterType === 'reassigned') {
                        setFilterType(canViewAllLeads ? 'all' : 'my');
                      }
                    }}
                  >
                    Also in {pipeline.name} ({count})
                  </button>
                ))}
                {hiddenReassignedMatches.length > 0 && (
                  <button
                    type="button"
                    className="leads-search-summary-chip"
                    onClick={() => {
                      setFilterType('reassigned');
                      setReassignedFromFilter('all');
                      if (canViewAllLeads) setReassignedOwnerFilter('all');
                    }}
                  >
                    Reassigned ({hiddenReassignedMatches.length})
                  </button>
                )}
                {dateFilter !== 'all' && (
                  <button
                    type="button"
                    className="leads-search-summary-chip is-filter-warn"
                    onClick={() => setDateFilter('all')}
                  >
                    Filtered by {getDateFilterLabel(dateFilter)} · Show all dates
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="leads-search-summary-clear"
            onClick={() => {
              setSearchQuery('');
              setIsSearchDropdownOpen(false);
              setFocusedLeadId(null);
              pendingFocusLeadIdRef.current = null;
            }}
          >
            Clear
          </button>
        </div>
      )}

      {/* Main Content Area: Board + Slide-Out Drawer bounded together */}
      <div className="leads-content-area">
        {/* Mobile Slide-Out Actions & Filters Drawer (Slides from Right) */}
        {(isMobileDrawerOpen || isMobileDrawerClosing) && (
          <>
            <div
              className={`leads-mobile-drawer-backdrop ${isMobileDrawerClosing ? 'is-closing' : ''}`}
              onClick={closeMobileDrawer}
              aria-hidden="true"
            />
            <aside
              className={`leads-mobile-drawer ${isMobileDrawerClosing ? 'is-closing' : ''}`}
              role="dialog"
              aria-modal="true"
              aria-label="Leads Controls and Filters"
            >
              <div className="leads-drawer-body">
                {/* Search Bar */}
                <div className="leads-drawer-section">
                  <div className="leads-drawer-search-wrap">
                    <Search size={15} strokeWidth={1.75} className="leads-drawer-search-icon" />
                    <input
                      type="text"
                      className="leads-drawer-search-input"
                      placeholder={filterType === 'followups' ? 'Search follow-ups...' : `Search ${entityPlural.toLowerCase()}...`}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    {isAnySearchPending && (
                      <Loader2 size={14} strokeWidth={2} className="leads-drawer-search-spinner" aria-hidden="true" />
                    )}
                    {searchQuery && (
                      <button
                        type="button"
                        className="leads-drawer-search-clear"
                        onClick={() => {
                          setSearchQuery('');
                          setIsSearchDropdownOpen(false);
                        }}
                        aria-label="Clear search"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  {!isFollowUpsView && searchQuery.trim().length >= 2 && (
                    <div className="leads-drawer-cross-results">
                      <div className="leads-cross-search-header">
                        <span>
                          {isCrossSearching || searchQuery.trim() !== debouncedSearchQuery.trim()
                            ? 'Searching...'
                            : crossSearchResults.length > 0
                              ? `${crossSearchResults.length} match${crossSearchResults.length === 1 ? '' : 'es'}`
                              : 'No matches'}
                        </span>
                      </div>
                      {crossSearchResults.length > 0 && (
                        <div className="leads-cross-search-list">
                          {crossSearchResults.map((item) => {
                            const ownerUser = resolveAssignee(item.assigned_to);
                            const subText = item.phone ? formatPhoneNumber(item.phone) : item.email || '';
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className="leads-cross-search-item"
                                onClick={() => handleSelectCrossSearchResult(item)}
                              >
                                <div className="leads-cross-search-main">
                                  <span className="leads-cross-search-name">{item.name || 'Unnamed Lead'}</span>
                                  {subText && (
                                    <span className="leads-cross-search-sub">{subText}</span>
                                  )}
                                </div>
                                <div className="leads-cross-search-meta">
                                  <span className="leads-cross-pipe">{item.pipeline?.name}</span>
                                  {ownerUser && (
                                    <span className="leads-cross-owner" title={ownerUser.name}>
                                      {getInitials(ownerUser.name)}
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* View / Filter Scope */}
                <div className="leads-drawer-section">
                  <div className="leads-drawer-section-title">View Scope</div>
                  <div className="leads-drawer-dropdown">
                    <button
                      type="button"
                      className={`leads-drawer-dropdown-trigger ${openDrawerDropdown === 'scope' ? 'open' : ''}`}
                      onClick={() => setOpenDrawerDropdown((prev) => (prev === 'scope' ? null : 'scope'))}
                      aria-expanded={openDrawerDropdown === 'scope'}
                    >
                      <span>
                        {isFollowUpsView ? activeFollowUpFilterLabel : activeFilterLabel}
                      </span>
                      <ChevronDown size={15} strokeWidth={2} className="leads-drawer-dropdown-chevron" />
                    </button>
                    {openDrawerDropdown === 'scope' && (
                      <div className="leads-drawer-dropdown-menu">
                        {(isFollowUpsView ? followUpFilterOptions : userFilterOptions).map((opt) => {
                          const isSelected = (isFollowUpsView ? followUpOwnerFilter : filterType) === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              className={`leads-drawer-dropdown-option ${isSelected ? 'active' : ''}`}
                              onClick={() => {
                                if (isFollowUpsView) {
                                  setFollowUpOwnerFilter(opt.value);
                                  setSelectedFilterUser(null);
                                } else {
                                  setFilterType(opt.value);
                                  setSelectedFilterUser(null);
                                  setReassignedFromFilter('all');
                                  setReassignedOwnerFilter(defaultReassignedOwnerFilter);
                                }
                                setOpenDrawerDropdown(null);
                                closeMobileDrawer();
                              }}
                            >
                              <span>{opt.label}</span>
                              {isSelected && <Check size={14} strokeWidth={2.5} />}
                            </button>
                          );
                        })}
                        {!isFollowUpsView && (reassignedSources.length > 0 || filterType === 'reassigned') && (
                          <button
                            type="button"
                            className={`leads-drawer-dropdown-option ${filterType === 'reassigned' ? 'active' : ''}`}
                            onClick={() => {
                              if (filterType !== 'reassigned') {
                                setReassignedOwnerFilter(defaultReassignedOwnerFilter);
                              }
                              setFilterType('reassigned');
                              setSelectedFilterUser(null);
                              setOpenDrawerDropdown(null);
                            }}
                          >
                            <span>Reassigned</span>
                            {filterType === 'reassigned' && <Check size={14} strokeWidth={2.5} />}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Mobile Reassigned From / Owner Controls */}
                {!isFollowUpsView && filterType === 'reassigned' && (
                  <div className="leads-drawer-section">
                    <div className="leads-drawer-section-title">
                      <span>Reassigned From</span>
                      {filterType === 'reassigned' && reassignedFromFilter !== 'all' && (
                        <button
                          type="button"
                          className="leads-drawer-reset-date-btn"
                          onClick={() => setReassignedFromFilter('all')}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="leads-drawer-dropdown">
                      <button
                        type="button"
                        className={`leads-drawer-dropdown-trigger ${openDrawerDropdown === 'reassigned_from' ? 'open' : ''}`}
                        onClick={() => setOpenDrawerDropdown((prev) => (prev === 'reassigned_from' ? null : 'reassigned_from'))}
                        aria-expanded={openDrawerDropdown === 'reassigned_from'}
                      >
                        <span>
                          {filterType === 'reassigned' && reassignedFromFilter !== 'all'
                            ? reassignedFromFilter
                            : 'All Reassigned'}
                        </span>
                        <ChevronDown size={15} strokeWidth={2} className="leads-drawer-dropdown-chevron" />
                      </button>
                      {openDrawerDropdown === 'reassigned_from' && (
                        <div className="leads-drawer-dropdown-menu">
                          <button
                            type="button"
                            className={`leads-drawer-dropdown-option ${filterType === 'reassigned' && reassignedFromFilter === 'all' ? 'active' : ''}`}
                            onClick={() => {
                              if (filterType !== 'reassigned') {
                                setReassignedOwnerFilter(defaultReassignedOwnerFilter);
                              }
                              setFilterType('reassigned');
                              setSelectedFilterUser(null);
                              setReassignedFromFilter('all');
                              setOpenDrawerDropdown(null);
                            }}
                          >
                            <span>All Reassigned</span>
                            {filterType === 'reassigned' && reassignedFromFilter === 'all' && <Check size={14} strokeWidth={2.5} />}
                          </button>
                          {reassignedSources.map((src) => {
                            const isSelected =
                              filterType === 'reassigned' &&
                              reassignedFromFilter.toLowerCase() === src.name.toLowerCase();
                            return (
                              <button
                                key={src.name}
                                type="button"
                                className={`leads-drawer-dropdown-option ${isSelected ? 'active' : ''}`}
                                onClick={() => {
                                  if (filterType !== 'reassigned') {
                                    setReassignedOwnerFilter(defaultReassignedOwnerFilter);
                                  }
                                  setFilterType('reassigned');
                                  setSelectedFilterUser(null);
                                  setReassignedFromFilter(src.name);
                                  setOpenDrawerDropdown(null);
                                }}
                              >
                                <span>{src.name}</span>
                                {isSelected && <Check size={14} strokeWidth={2.5} />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {!isFollowUpsView && canViewAllLeads && filterType === 'reassigned' && (
                  <div className="leads-drawer-section">
                    <div className="leads-drawer-section-title">
                      <span>Reassigned Owner</span>
                      {reassignedOwnerFilter !== 'all' && (
                        <button
                          type="button"
                          className="leads-drawer-reset-date-btn"
                          onClick={() => setReassignedOwnerFilter('all')}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="leads-drawer-dropdown">
                      <button
                        type="button"
                        className={`leads-drawer-dropdown-trigger ${openDrawerDropdown === 'reassigned_owner' ? 'open' : ''}`}
                        onClick={() => setOpenDrawerDropdown((prev) => (prev === 'reassigned_owner' ? null : 'reassigned_owner'))}
                        aria-expanded={openDrawerDropdown === 'reassigned_owner'}
                      >
                        <span>
                          {reassignedOwnerFilter === 'unassigned'
                            ? 'Unassigned'
                            : reassignedOwnerFilter && typeof reassignedOwnerFilter === 'object'
                              ? reassignedOwnerFilter.name
                              : 'All Owners'}
                        </span>
                        <ChevronDown size={15} strokeWidth={2} className="leads-drawer-dropdown-chevron" />
                      </button>
                      {openDrawerDropdown === 'reassigned_owner' && (
                        <div className="leads-drawer-dropdown-menu">
                          <button
                            type="button"
                            className={`leads-drawer-dropdown-option ${reassignedOwnerFilter === 'all' ? 'active' : ''}`}
                            onClick={() => {
                              setReassignedOwnerFilter('all');
                              setOpenDrawerDropdown(null);
                            }}
                          >
                            <span>All Owners</span>
                            {reassignedOwnerFilter === 'all' && <Check size={14} strokeWidth={2.5} />}
                          </button>
                          <button
                            type="button"
                            className={`leads-drawer-dropdown-option ${reassignedOwnerFilter === 'unassigned' ? 'active' : ''}`}
                            onClick={() => {
                              setReassignedOwnerFilter('unassigned');
                              setOpenDrawerDropdown(null);
                            }}
                          >
                            <span>Unassigned</span>
                            {reassignedOwnerFilter === 'unassigned' && <Check size={14} strokeWidth={2.5} />}
                          </button>
                          {teamMembers.map((member) => {
                            const isSelected =
                              reassignedOwnerFilter &&
                              typeof reassignedOwnerFilter === 'object' &&
                              (reassignedOwnerFilter.id === member.id ||
                                reassignedOwnerFilter.name === member.name);
                            return (
                              <button
                                key={member.id || member.name}
                                type="button"
                                className={`leads-drawer-dropdown-option ${isSelected ? 'active' : ''}`}
                                onClick={() => {
                                  setReassignedOwnerFilter(member);
                                  setOpenDrawerDropdown(null);
                                }}
                              >
                                <span>{member.name}</span>
                                {isSelected && <Check size={14} strokeWidth={2.5} />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Filter By User (Admins / All-Scope Users) */}
                {(isFollowUpsView ? followUpScope === 'all' : canViewAllLeads) && teamMembers.length > 0 && (
                  <div className="leads-drawer-section">
                    <div className="leads-drawer-section-title">
                      <span>By User</span>
                      {(isFollowUpsView ? followUpOwnerFilter === 'by_user' : filterType === 'by_user') && selectedFilterUser && (
                        <button
                          type="button"
                          className="leads-drawer-reset-date-btn"
                          onClick={() => {
                            if (isFollowUpsView) {
                              setFollowUpOwnerFilter('all');
                            } else {
                              setFilterType('all');
                            }
                            setSelectedFilterUser(null);
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="leads-drawer-dropdown">
                      <button
                        type="button"
                        className={`leads-drawer-dropdown-trigger ${openDrawerDropdown === 'by_user' ? 'open' : ''}`}
                        onClick={() => setOpenDrawerDropdown((prev) => (prev === 'by_user' ? null : 'by_user'))}
                        aria-expanded={openDrawerDropdown === 'by_user'}
                      >
                        <span>
                          {(isFollowUpsView ? followUpOwnerFilter === 'by_user' : filterType === 'by_user') && selectedFilterUser
                            ? selectedFilterUser.name
                            : 'Select a team member...'}
                        </span>
                        <ChevronDown size={15} strokeWidth={2} className="leads-drawer-dropdown-chevron" />
                      </button>
                      {openDrawerDropdown === 'by_user' && (
                        <div className="leads-drawer-dropdown-menu">
                          {teamMembers.map((member) => {
                            const isSelected =
                              (isFollowUpsView ? followUpOwnerFilter === 'by_user' : filterType === 'by_user') &&
                              selectedFilterUser?.id === member.id;
                            return (
                              <button
                                key={member.id}
                                type="button"
                                className={`leads-drawer-dropdown-option ${isSelected ? 'active' : ''}`}
                                onClick={() => {
                                  setSelectedFilterUser(member);
                                  if (isFollowUpsView) {
                                    setFollowUpOwnerFilter('by_user');
                                  } else {
                                    setFilterType('by_user');
                                  }
                                  setOpenDrawerDropdown(null);
                                }}
                              >
                                <span>{member.name}</span>
                                {isSelected && <Check size={14} strokeWidth={2.5} />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Date Filter */}
                {!isFollowUpsView && (
                <div className="leads-drawer-section">
                  <div className="leads-drawer-section-title">
                    <span>Creation Date</span>
                    {dateFilter !== 'all' && (
                      <button
                        type="button"
                        className="leads-drawer-reset-date-btn"
                        onClick={() => {
                          setDateFilter('all');
                          setCustomStartDate('');
                          setCustomEndDate('');
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="leads-drawer-dropdown">
                    <button
                      type="button"
                      className={`leads-drawer-dropdown-trigger ${openDrawerDropdown === 'date' ? 'open' : ''}`}
                      onClick={() => setOpenDrawerDropdown((prev) => (prev === 'date' ? null : 'date'))}
                      aria-expanded={openDrawerDropdown === 'date'}
                    >
                      <span>
                        {[
                          { id: 'all', label: 'All Time' },
                          { id: 'today', label: 'Today' },
                          { id: 'yesterday', label: 'Yesterday' },
                          { id: '7days', label: 'Last 7 Days' },
                          { id: '30days', label: 'Last 30 Days' },
                          { id: 'this_month', label: 'This Month' },
                          { id: 'custom', label: 'Custom Range' }
                        ].find((item) => item.id === dateFilter)?.label || 'All Time'}
                      </span>
                      <ChevronDown size={15} strokeWidth={2} className="leads-drawer-dropdown-chevron" />
                    </button>
                    {openDrawerDropdown === 'date' && (
                      <div className="leads-drawer-dropdown-menu">
                        {[
                          { id: 'all', label: 'All Time' },
                          { id: 'today', label: 'Today' },
                          { id: 'yesterday', label: 'Yesterday' },
                          { id: '7days', label: 'Last 7 Days' },
                          { id: '30days', label: 'Last 30 Days' },
                          { id: 'this_month', label: 'This Month' },
                          { id: 'custom', label: 'Custom Range' }
                        ].map((item) => {
                          const isSelected = dateFilter === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={`leads-drawer-dropdown-option ${isSelected ? 'active' : ''}`}
                              onClick={() => {
                                setDateFilter(item.id);
                                setOpenDrawerDropdown(null);
                              }}
                            >
                              <span>{item.label}</span>
                              {isSelected && <Check size={14} strokeWidth={2.5} />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {dateFilter === 'custom' && (
                    <div className="leads-drawer-custom-date-box">
                      <div className="leads-drawer-custom-row">
                        <input
                          type="date"
                          className="leads-drawer-date-input"
                          value={customStartDate}
                          onChange={(e) => setCustomStartDate(e.target.value)}
                        />
                        <span>to</span>
                        <input
                          type="date"
                          className="leads-drawer-date-input"
                          value={customEndDate}
                          onChange={(e) => setCustomEndDate(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Tools & Export */}
                <div className="leads-drawer-section" style={{ borderBottom: 'none' }}>
                  <div className="leads-drawer-section-title">Actions & Tools</div>
                  <div className="leads-drawer-actions-col">
                    {filterType === 'followups' ? (
                      <button
                        type="button"
                        className="leads-drawer-action-btn"
                        onClick={() => {
                          closeMobileDrawer();
                          setFollowUpTargetLead(null);
                          setIsScheduleFollowUpOpen(true);
                        }}
                      >
                        <Plus size={15} strokeWidth={1.8} />
                        <span>New Follow-up</span>
                      </button>
                    ) : (
                      canEditLead && (
                        <button
                          type="button"
                          className="leads-drawer-action-btn"
                          onClick={() => {
                            closeMobileDrawer();
                            setTimeout(() => setIsModalOpen(true), 220);
                          }}
                        >
                          <Plus size={15} strokeWidth={1.8} />
                          <span>New {entitySingular}</span>
                        </button>
                      )
                    )}

                    {!isFollowUpsView && (
                      <button
                        type="button"
                        className="leads-drawer-action-btn"
                        onClick={() => {
                          closeMobileDrawer();
                          handleExportCSV();
                        }}
                      >
                        <Download size={15} strokeWidth={1.8} />
                        <span>Export {entityPlural} to CSV</span>
                      </button>
                    )}

                    {!isFollowUpsView && currentUser?.role === 'admin' && onNavigate && (
                      <button
                        type="button"
                        className="leads-drawer-action-btn"
                        onClick={() => {
                          closeMobileDrawer();
                          onNavigate('Admin', 'import');
                        }}
                      >
                        <UploadCloud size={15} strokeWidth={1.8} />
                        <span>Bulk Import CSV</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </aside>
          </>
        )}

        {/* Board Container with Common Separators */}
        <div
          ref={boardRef}
          tabIndex={0}
          className={`leads-board ${filterType === 'followups' ? 'followups-mode' : ''} ${draggedLeadId ? 'is-dragging-active' : ''} ${searchQuery.trim() ? 'is-search-filtered' : ''}`}
          onDragOver={handleBoardDragOver}
          onDragLeave={stopAutoScroll}
          onDrop={stopAutoScroll}
        >
          {filterType === 'followups' ? (
            (() => {
              const isFollowUpsBoardLoading = isFollowUpsView && (isFollowUpsInitialLoading || !pipelinesReady);
              if (isFollowUpsBoardLoading) {
                return followUpColumns.map((col, colIdx) => (
                  <div key={col.id} className="leads-column followups-column">
                    <div className="leads-column-header">
                      <div className="leads-col-title-group">
                        <span className="leads-col-title">{col.label}</span>
                      </div>
                      <span className="leads-col-count">
                        <Skeleton width="18px" height="15px" borderRadius="10px" />
                      </span>
                    </div>
                    <div className="leads-column-cards">
                      {Array.from({ length: skeletonCounts[colIdx] || 2 }, (_, i) => i + 1).map((i) => (
                        <div key={i} className="lead-card-skeleton">
                          <div style={{ marginBottom: '2px' }}>
                            <Skeleton width="110px" height="14px" />
                          </div>
                          <Skeleton width="100%" height="150px" borderRadius="4px" />
                        </div>
                      ))}
                    </div>
                  </div>
                ));
              }

              const isFuSearching = Boolean(searchQuery.trim());
              const colsToShow = isFuSearching
                ? followUpColumns.filter((c) => c.items.length > 0)
                : followUpColumns;

              if (isFuSearching && colsToShow.length === 0) {
                return (
                  <div className="leads-search-empty-board">
                    <div className="leads-search-empty-card">
                      <Search size={20} strokeWidth={1.6} className="leads-search-empty-icon" />
                      <h3 className="leads-search-empty-title">No follow-ups matching &ldquo;{searchQuery.trim()}&rdquo;</h3>
                      <p className="leads-search-empty-desc">Try searching by lead name, phone, or follow-up title.</p>
                      <button
                        type="button"
                        className="leads-search-empty-reset-btn"
                        onClick={() => setSearchQuery('')}
                      >
                        Clear search
                      </button>
                    </div>
                  </div>
                );
              }

              return colsToShow.map((col, colIdx) => {
                const fuLimit = followUpLimits[col.id] || LEADS_PAGE_SIZE;
                const visibleFollowUpItems = col.items.slice(0, fuLimit);
                const hasMoreFollowUps = col.items.length > visibleFollowUpItems.length;
                return (
                  <div
                    key={col.id}
                    data-tour={isActive ? `followups-col-${col.id}` : undefined}
                    className="leads-column followups-column"
                  >
                    {/* Column Header */}
                    <div className="leads-column-header">
                      <div className="leads-col-title-group">
                        <span className="leads-col-title">{col.label}</span>
                      </div>
                      <span className="leads-col-count">
                        <span className="fade-in-value">{col.items.length}</span>
                      </span>
                    </div>

                    {/* Column Cards */}
                    <div
                      className="leads-column-cards"
                      onScroll={(e) => handleColumnScroll(e, col.id)}
                    >
                      {visibleFollowUpItems.length > 0 ? (
                        <>
                          {visibleFollowUpItems.map((lead, cardIdx) =>
                            renderLeadCard(lead, Boolean(col.isDone), true, colIdx, cardIdx)
                          )}
                          {hasMoreFollowUps && (
                            <button
                              type="button"
                              className="leads-column-load-more-btn"
                              onClick={() =>
                                setFollowUpLimits((prev) => ({
                                  ...prev,
                                  [col.id]: (prev[col.id] || LEADS_PAGE_SIZE) + LEADS_PAGE_SIZE
                                }))
                              }
                            >
                              Load more ({col.items.length - visibleFollowUpItems.length} more)
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="leads-column-empty">
                          <Ghost size={46} strokeWidth={1.2} className="leads-empty-ghost" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              });
            })()
          ) : (!isLoading && visiblePipelines.length === 0) ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 20px', textAlign: 'center' }}>
              <div style={{ width: 48, height: 48, borderRadius: '50%', background: 'var(--surface-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-muted)', marginBottom: 16 }}>
                {pipelineType === 'cold' ? <Compass size={24} strokeWidth={1.8} /> : <GitFork size={24} strokeWidth={1.8} />}
              </div>
              <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--ink-primary)', margin: '0 0 6px 0' }}>
                No {pipelineType === 'cold' ? 'Discovery ' : ''}Pipelines Configured
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--ink-muted)', maxWidth: 400, margin: '0 0 16px 0', lineHeight: 1.5 }}>
                {pipelineType === 'cold'
                  ? 'Create a discovery pipeline in Admin Settings to define stages and start managing prospects.'
                  : 'No sales pipelines found. Please create one in Admin Settings.'}
              </p>
              {currentUser?.role === 'admin' && onNavigate && (
                <button
                  type="button"
                  className="lead-create-btn"
                  onClick={() => onNavigate('Admin', pipelineType === 'cold' ? 'discovery' : 'stages')}
                  style={{ padding: '8px 16px', fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <span>Configure {pipelineType === 'cold' ? 'Discovery Pipelines' : 'Pipelines'}</span>
                  <ArrowRight size={14} strokeWidth={2} />
                </button>
              )}
            </div>
          ) : columns.length === 0 ? (
            [1, 2, 3, 4].map((n, colIdx) => (
              <div key={n} className="leads-column">
                <div className="leads-column-header">
                  <div className="leads-col-title-group">
                    <Skeleton width="85px" height="15px" borderRadius="4px" />
                  </div>
                  <Skeleton width="18px" height="15px" borderRadius="10px" />
                </div>
                <div className="leads-column-cards">
                  {Array.from({ length: skeletonCounts[colIdx] || 1 }, (_, i) => i + 1).map((i) => (
                    <div key={i} className="lead-card-skeleton">
                      <div style={{ marginBottom: '2px' }}>
                        <Skeleton width="110px" height="14px" />
                      </div>
                      <Skeleton width="100%" height="52px" borderRadius="4px" />
                    </div>
                  ))}
                </div>
              </div>
            ))
          ) : (
            (() => {
              const isBoardSearchSettled =
                isBoardSearchActive &&
                !isLoading &&
                !isSearchRefreshing &&
                searchQuery.trim() === debouncedSearchQuery.trim();

              if (isBoardSearchSettled && nonEmptyBoardEntries.length === 0) {
                return (
                  <div className="leads-search-empty-board">
                    <div className="leads-search-empty-card">
                      <Search size={20} strokeWidth={1.6} className="leads-search-empty-icon" />
                      <h3 className="leads-search-empty-title">
                        No {entityPlural.toLowerCase()} matching &ldquo;{searchQuery.trim()}&rdquo; in {activePipeline?.name || 'this pipeline'}
                      </h3>
                      <p className="leads-search-empty-desc">
                        {crossSearchResults.length > 0
                          ? `Found ${crossSearchResults.length} match${crossSearchResults.length === 1 ? '' : 'es'} in another pipeline or filter — click one to switch:`
                          : 'Try a different name, phone number, email, or city, or clear active filters.'}
                      </p>

                      {crossSearchResults.length > 0 && (
                        <div className="leads-search-empty-matches">
                          {crossSearchResults.slice(0, 8).map((item) => {
                            const ownerUser = resolveAssignee(item.assigned_to);
                            const subText = item.phone ? formatPhoneNumber(item.phone) : item.email || '';
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className="leads-cross-search-item"
                                onClick={() => handleSelectCrossSearchResult(item)}
                              >
                                <div className="leads-cross-search-main">
                                  <span className="leads-cross-search-name">{item.name || 'Unnamed Lead'}</span>
                                  {subText && (
                                    <span className="leads-cross-search-sub">{subText}</span>
                                  )}
                                </div>
                                <div className="leads-cross-search-meta">
                                  <span className="leads-cross-pipe">{item.pipeline?.name}</span>
                                  {ownerUser && (
                                    <span className="leads-cross-owner" title={ownerUser.name}>
                                      {getInitials(ownerUser.name)}
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <button
                        type="button"
                        className="leads-search-empty-reset-btn"
                        onClick={() => {
                          setSearchQuery('');
                          setIsSearchDropdownOpen(false);
                        }}
                      >
                        Clear search
                      </button>
                    </div>
                  </div>
                );
              }

              const entriesToRender =
                isBoardSearchActive && !isLoading && nonEmptyBoardEntries.length > 0
                  ? nonEmptyBoardEntries
                  : boardColumnEntries;

              return entriesToRender.map(({
                column,
                colIdx,
                isEntryCol,
                columnLeads,
                colMeta,
                colRenderLimit,
                visibleColumnLeads,
                displayColCount,
                hasMoreInCol
              }) => {
                const isCurrentStage = Boolean(
                  draggedLead && (
                    draggedLead.stage === column.id ||
                    (isEntryCol && (!draggedLead.stage || draggedLead.stage === 'new' || draggedLead.stage === 'New Leads'))
                  )
                );
                const isTargetColumn = dragOverColumnId === column.id && draggedLead && !isCurrentStage;

                return (
                  <div
                    key={column.id}
                    data-column-id={column.id}
                    data-tour={isActive && colIdx === 0 ? 'leads-first-column' : undefined}
                    className={`leads-column ${isTargetColumn ? 'drag-over-column' : ''}`}
                    onDragOver={(e) => handleColumnDragOver(e, column.id)}
                    onDrop={(e) => handleColumnDrop(e, column.id)}
                  >
                  {/* Column Header */}
                  <div className="leads-column-header">
                    <div className="leads-col-title-group">
                      <span className="leads-col-title">{column.label}</span>
                    </div>
                    <span className="leads-col-count">
                      {isLoading ? (
                        <Skeleton width="18px" height="15px" borderRadius="10px" />
                      ) : (
                        <span className="fade-in-value">{displayColCount}</span>
                      )}
                    </span>
                  </div>

                  {/* Column Cards (Shared Separators) */}
                  <div
                    className="leads-column-cards"
                    onDragOver={(e) => handleColumnDragOver(e, column.id)}
                    onScroll={(e) => handleColumnScroll(e, column.id)}
                  >
                    {/* Drop Preview of dragged card in target column */}
                    {isTargetColumn && draggedLead && (
                      <div className="lead-card-drop-preview">
                        <svg className="drop-preview-animated-border" aria-hidden="true">
                          <rect x="1" y="1" width="calc(100% - 2px)" height="calc(100% - 2px)" rx="8" ry="8" />
                        </svg>
                        <div className="lead-card-header-handle" style={{ cursor: 'default' }}>
                          <div className="lead-card-title-group">
                            <span className="lead-card-name">{draggedLead.name}</span>
                          </div>
                          {resolveAssignee(draggedLead.assigned_to || draggedLead.assignedTo) && (
                            <div className="lead-card-assign-wrap" style={{ pointerEvents: 'none' }}>
                              <span className="lead-card-assignee-badge">
                                {getInitials(resolveAssignee(draggedLead.assigned_to || draggedLead.assignedTo)?.name)}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="lead-card-contact-info">
                          {draggedLead.phone && (
                            <div className="lead-card-contact-row">
                              <span className="lead-card-field-label">Phone :</span>
                              <span>{formatPhoneNumber(draggedLead.phone)}</span>
                            </div>
                          )}
                          {draggedLead.email && (
                            <div className="lead-card-contact-row">
                              <span className="lead-card-field-label">Email :</span>
                              <span>{draggedLead.email}</span>
                            </div>
                          )}
                          {draggedLead.city && (
                            <div className="lead-card-contact-row">
                              <span className="lead-card-field-label">City :</span>
                              <span>{draggedLead.city}</span>
                            </div>
                          )}
                          {!draggedLead.phone && !draggedLead.email && !draggedLead.city && (
                            <div className="lead-card-empty-contact">
                              <span>No contact details</span>
                            </div>
                          )}
                        </div>
                        <div className="lead-card-footer">
                          {generalSettings.showCardTimestamps && (
                          <div className="lead-card-timestamp-col">
                            <span className="lead-card-date">{formatDate(draggedLead.date || draggedLead.created_at)}</span>
                            {formatTime(draggedLead.created_at || draggedLead.date) && (
                              <span className="lead-card-time">{formatTime(draggedLead.created_at || draggedLead.date)}</span>
                            )}
                          </div>
                          )}
                          <div className="lead-card-actions">
                            <span className="lead-card-stage-btn" style={{ pointerEvents: 'none' }}>
                              <span className="lead-card-stage-label">{column.label}</span>
                            </span>
                          </div>
                        </div>
                        {(() => {
                          const previewFu = getLeadFollowUp(draggedLead.id, draggedLead.name);
                          if (!previewFu) return null;
                          const pUrgency = getFollowUpUrgency(previewFu.due_date);
                          return (
                            <div className={`lead-card-followup-footer followup-${pUrgency}`} style={{ pointerEvents: 'none' }}>
                              <div className="lead-card-followup-content">
                                <Clock size={11} strokeWidth={2.2} className="lead-card-followup-icon" />
                                <span className="lead-card-followup-title">{previewFu.title}</span>
                              </div>
                              <span className="lead-card-followup-time">{formatFollowUpTime(previewFu.due_date)}</span>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {isLoading ? (
                      Array.from({ length: skeletonCounts[colIdx] || 1 }, (_, i) => i + 1).map((i) => (
                        <div key={i} className="lead-card-skeleton">
                          {/* Header with name */}
                          <div style={{ marginBottom: '2px' }}>
                            <Skeleton width="110px" height="14px" />
                          </div>

                          {/* Contact rows */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                            <Skeleton width="135px" height="12px" />
                            <Skeleton width="165px" height="12px" />
                            <Skeleton width="95px" height="12px" />
                          </div>

                          {/* Footer with date and actions */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                            <Skeleton width="65px" height="11px" />
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Skeleton width="75px" height="22px" borderRadius="4px" />
                              <Skeleton width="14px" height="14px" />
                            </div>
                          </div>
                        </div>
                      ))
                    ) : visibleColumnLeads.length > 0 ? (
                      <>
                        {visibleColumnLeads.map((lead, cardIdx) =>
                          renderLeadCard(lead, false, false, colIdx, cardIdx)
                        )}
                        {colMeta?.isLoadingMore ? (
                          <div className="leads-column-load-more" role="status" aria-live="polite">
                            <div className="leads-load-pill">
                              <span className="leads-load-bars" aria-hidden="true">
                                <span />
                                <span />
                                <span />
                                <span />
                              </span>
                              <span className="leads-load-label">
                                Loading {entityPlural.toLowerCase()}
                              </span>
                            </div>
                          </div>
                        ) : hasMoreInCol ? (
                            <button
                              type="button"
                              className="leads-column-load-more-btn"
                              onClick={() => {
                                if (colMeta?.hasMore) {
                                  loadMoreColumnLeads(column.id);
                                } else {
                                  setColumnPagination((prev) => ({
                                    ...prev,
                                    [column.id]: {
                                      ...(prev[column.id] || {}),
                                      renderLimit: colRenderLimit + LEADS_PAGE_SIZE
                                    }
                                  }));
                                }
                              }}
                            >
                              Load more ({Math.max(1, displayColCount - visibleColumnLeads.length)} more)
                            </button>
                      ) : null}
                          </>
                        ) : isTargetColumn ? null : (
                          <div className="leads-column-empty">
                            <Ghost size={46} strokeWidth={1.2} className="leads-empty-ghost" />
                          </div>
                        )}
                      </div>
                  </div>
                  );
          });
            })()
        )}
                </div>
      </div>

        {/* Quick New Lead Modal */}
        {isModalOpen && createPortal(
          <div className="lead-modal-backdrop" onClick={() => setIsModalOpen(false)}>
            <div
              className="lead-modal-container lead-properties-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div className="lead-modal-header lead-properties-header">
                <div className="lead-properties-header-content">
                  <div className="lead-properties-header-left">
                    <h2 className="lead-properties-modal-title">Create New {entitySingular}</h2>
                  </div>
                  <div className="lead-properties-header-right">
                    <button
                      type="button"
                      className="lead-properties-close-btn"
                      onClick={() => setIsModalOpen(false)}
                      aria-label="Close"
                    >
                      <X size={18} strokeWidth={2} />
                    </button>
                  </div>
                </div>
              </div>

              <form onSubmit={handleCreateLead} className="lead-create-modal-form">
                <div className="lead-properties-body">
                  {duplicateLeadWarning && (
                    <div className="lead-duplicate-warning-banner">
                      <AlertCircle size={16} className="lead-duplicate-warning-icon" />
                      <div className="lead-duplicate-warning-content">
                        <div className="lead-duplicate-warning-title">Duplicate Lead Detected</div>
                        <div className="lead-duplicate-warning-desc">
                          A lead matching these contact details already exists: <strong>{duplicateLeadWarning.name}</strong> (Stage: {duplicateLeadWarning.stage?.toUpperCase()}). See right notification panel for details.
                        </div>
                        <div className="lead-duplicate-warning-actions">
                          <button
                            type="button"
                            className="lead-duplicate-action-btn"
                            onClick={() => {
                              setIsModalOpen(false);
                              setSelectedLead(duplicateLeadWarning);
                              setIsDetailOpen(true);
                            }}
                          >
                            View Existing Lead
                          </button>
                          <button
                            type="button"
                            className="lead-duplicate-action-btn"
                            onClick={(e) => handleCreateLead(e, true)}
                          >
                            Create Anyway
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="lead-admin-panel lead-admin-panel-overflow" style={{ marginBottom: '14px' }}>
                    <div className="lead-admin-list-head" aria-hidden="true">
                      <span className="lead-admin-list-head-cell">Property</span>
                      <span className="lead-admin-list-head-cell">Details</span>
                    </div>
                    <div className="lead-admin-rows">
                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Full Name</div>
                        <div className="lead-admin-val">
                          <input
                            type="text"
                            className="lead-prop-custom-input"
                            placeholder="e.g. Rahul Sharma"
                            value={newLeadName}
                            onChange={(e) => {
                              setNewLeadName(e.target.value);
                              setDuplicateLeadWarning(null);
                            }}
                            autoFocus
                            required
                          />
                        </div>
                      </div>

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Phone Number</div>
                        <div className="lead-admin-val">
                          <input
                            type="tel"
                            className="lead-prop-custom-input"
                            placeholder="e.g. +91 98201 44582"
                            value={newLeadPhone}
                            onChange={(e) => setNewLeadPhone(e.target.value)}
                            onBlur={handlePhoneBlur}
                          />
                        </div>
                      </div>

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Email Address</div>
                        <div className="lead-admin-val">
                          <input
                            type="email"
                            className="lead-prop-custom-input"
                            placeholder="e.g. rahul.sharma@company.in"
                            value={newLeadEmail}
                            onChange={(e) => setNewLeadEmail(e.target.value)}
                            onBlur={handleEmailBlur}
                          />
                        </div>
                      </div>

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Initial Stage</div>
                        <div className="lead-admin-val">
                          <div className="lead-admin-select-slot">
                            <CustomSelect
                              className="lead-admin-select"
                              value={newLeadStage}
                              onChange={setNewLeadStage}
                              options={columns.map((col) => ({
                                value: col.id,
                                label: col.label
                              }))}
                              placeholder="Select stage..."
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Additional Details Panel */}
                  <div className="lead-admin-panel">
                    <div className="lead-admin-panel-head">
                      <span className="lead-admin-panel-title">Additional Details</span>
                      <button
                        type="button"
                        onClick={() =>
                          setNewLeadExtraFields((prev) => [
                            ...prev,
                            { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label: '', value: '' }
                          ])
                        }
                        className="lead-admin-head-link"
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
                      >
                        <Plus size={13} strokeWidth={2} />
                        <span>Add Field</span>
                      </button>
                    </div>
                    <div className="lead-admin-rows">
                      {activePipelineFields
                        .filter((f) => !['name', 'phone', 'email'].includes(f.key))
                        .map((field) => {
                          const targetKey = field.mapped_question || field.key;
                          return (
                            <div key={field.key} className="lead-admin-row">
                              <div className="lead-admin-field">{field.label}</div>
                              <div className="lead-admin-val">
                                <input
                                  type="text"
                                  className="lead-prop-custom-input"
                                  placeholder={`Enter ${field.label.toLowerCase()}...`}
                                  value={newLeadCustomFields[targetKey] || ''}
                                  onChange={(e) =>
                                    setNewLeadCustomFields({
                                      ...newLeadCustomFields,
                                      [targetKey]: e.target.value
                                    })
                                  }
                                />
                              </div>
                            </div>
                          );
                        })}
                      {newLeadExtraFields.map((item) => (
                        <div key={item.id} className="lead-admin-row">
                          <div className="lead-admin-field" style={{ paddingRight: '8px' }}>
                            <input
                              type="text"
                              className="lead-prop-custom-input"
                              placeholder="Field name..."
                              value={item.label}
                              onChange={(e) =>
                                setNewLeadExtraFields((prev) =>
                                  prev.map((row) => (row.id === item.id ? { ...row, label: e.target.value } : row))
                                )
                              }
                            />
                          </div>
                          <div className="lead-admin-val" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <input
                              type="text"
                              className="lead-prop-custom-input"
                              placeholder="Value..."
                              value={item.value}
                              onChange={(e) =>
                                setNewLeadExtraFields((prev) =>
                                  prev.map((row) => (row.id === item.id ? { ...row, value: e.target.value } : row))
                                )
                              }
                              style={{ flex: 1 }}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setNewLeadExtraFields((prev) => prev.filter((row) => row.id !== item.id))
                              }
                              title="Remove field"
                              aria-label="Remove field"
                              className="lead-extra-field-remove-btn"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                      {activePipelineFields.filter((f) => !['name', 'phone', 'email'].includes(f.key)).length === 0 && newLeadExtraFields.length === 0 && (
                        <div style={{ padding: '14px 16px', fontSize: '12.5px', color: 'var(--ink-subtle)' }}>
                          No additional fields yet. Click <strong>+ Add Field</strong> to add custom properties.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="lead-modal-footer lead-properties-footer">
                  <button
                    type="button"
                    className="lead-modal-cancel-btn"
                    onClick={() => setIsModalOpen(false)}
                    disabled={isSubmitting}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="lead-modal-submit-btn"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? 'Creating...' : `Create ${entitySingular}`}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

        {/* Full Lead Details & Form Questionnaire Modal */}
        {/* Centered Lead Details Properties Table Modal (Shared Component) */}
        <LeadDetailsModal
          isOpen={isDetailOpen}
          lead={selectedLead}
          onClose={() => closeDetailModal()}
          currentUser={currentUser}
          leads={leads}
          pipelinesList={pipelinesList}
          columns={columns}
          teamMembers={teamMembers}
          followUps={followUps}
          selectedLeadFollowUp={selectedLeadFollowUp}
          leadActivities={leadActivities}
          isLoadingActivities={isLoadingActivities}
          filterType={filterType}
          pipelineType={effectivePipelineType}
          detailBackdropRef={detailBackdropRef}
          detailModalRef={detailModalRef}
          morphHasOrigin={morphHasOrigin}
          isDetailClosing={isDetailClosing}
          onUpdateStage={handleUpdateLeadStage}
          onAssignLead={handleAssignLead}
          onUpdateNotes={handleUpdateLeadNotes}
          onUpdateCustomProperty={handleUpdateCustomProperty}
          onRequestDeleteLead={(leadObj) => setLeadToDelete(leadObj)}
          onRequestDeleteFollowUp={(payload) => setFollowUpToDelete(payload)}
          onOpenRescheduleModal={openRescheduleModal}
          isTourDemo={isTourDemo}
          onRefreshFollowUps={() => {
            if (isTourDemo) return;
            fetchFollowUps({ includeLead: isFollowUpsView }).then((data) => setFollowUps(data));
          }}
        />

        {/* Custom Delete Confirmation Modal */}
        {leadToDelete && createPortal(
          <div className="lead-modal-backdrop" style={{ zIndex: 10050 }} onClick={() => setLeadToDelete(null)}>
            <div
              className="lead-delete-confirm-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div className="lead-delete-confirm-body">
                <div className="lead-delete-confirm-title">
                  <Trash2 size={16} strokeWidth={2} style={{ color: 'var(--status-danger-text)' }} />
                  <span>Delete Lead</span>
                </div>
                <p className="lead-delete-confirm-desc">
                  Move <strong>{leadToDelete.name || 'this lead'}</strong> to the Recycle Bin? You can restore it anytime within 30 days from <strong>Settings → Recycle Bin</strong>.
                </p>
              </div>
              <div className="lead-delete-confirm-footer">
                <button
                  type="button"
                  className="lead-modal-cancel-btn"
                  onClick={() => setLeadToDelete(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="lead-delete-confirm-btn"
                  onClick={() => {
                    handleDeleteLead(leadToDelete.id);
                    if (selectedLead?.id === leadToDelete.id) {
                      closeDetailModal(true);
                    }
                    setLeadToDelete(null);
                  }}
                >
                  <Trash2 size={13} strokeWidth={2} />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Custom Delete Follow-up Confirmation Modal */}
        {followUpToDelete && (
          <div className="lead-modal-backdrop" style={{ zIndex: 350 }} onClick={() => !isDeletingFollowUp && setFollowUpToDelete(null)}>
            <div
              className="lead-delete-confirm-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div className="lead-delete-confirm-body">
                <div className="lead-delete-confirm-title">
                  <Trash2 size={16} strokeWidth={2} style={{ color: 'var(--status-danger-text)' }} />
                  <span>Delete Follow-up</span>
                </div>
                <p className="lead-delete-confirm-desc">
                  Are you sure you want to remove the follow-up for <strong>{followUpToDelete.lead?.name || 'this lead'}</strong>?
                </p>
                <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: '6px' }}>
                  The lead will remain safe and intact in your CRM pipeline.
                </div>
              </div>
              <div className="lead-delete-confirm-footer">
                <button
                  type="button"
                  className="lead-modal-cancel-btn"
                  disabled={isDeletingFollowUp}
                  onClick={() => setFollowUpToDelete(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="lead-delete-confirm-btn"
                  disabled={isDeletingFollowUp}
                  onClick={() => handleDeleteFollowUp(followUpToDelete.followUp)}
                >
                  <Trash2 size={13} strokeWidth={2} />
                  <span>{isDeletingFollowUp ? 'Deleting...' : 'Delete'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Schedule Follow-up Modal */}
        <ScheduleFollowUpModal
          isOpen={isScheduleFollowUpOpen}
          onClose={() => {
            setIsScheduleFollowUpOpen(false);
            setFollowUpTargetLead(null);
          }}
          lead={followUpTargetLead}
          availableLeads={leads}
          currentUser={currentUser}
          onSuccess={() => {
            fetchFollowUps({ includeLead: isFollowUpsView }).then(setFollowUps);
          }}
        />

        {/* Reschedule Follow-up Modal */}
        {winDealModal && createPortal(
          <div
            className="lead-modal-backdrop"
            style={{ zIndex: 10060 }}
            onClick={() => setWinDealModal(null)}
          >
            <div
              className="reschedule-followup-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Confirm Closed Deal Value"
            >
              <div className="schedule-followup-header">
                <div className="schedule-followup-header-text">
                  <h3 className="schedule-followup-title">Mark Deal Won</h3>
                  <p className="schedule-followup-lead-badge">
                    <strong>{winDealModal.lead.name}</strong>
                    {winDealModal.pipeline?.name ? ` · ${winDealModal.pipeline.name}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="schedule-followup-close-btn"
                  onClick={() => setWinDealModal(null)}
                  aria-label="Close"
                >
                  <X size={16} strokeWidth={1.8} />
                </button>
              </div>
              <form onSubmit={handleConfirmWinDeal} className="schedule-followup-form">
                {winDealModal.error && (
                  <div className="schedule-followup-error">
                    <AlertCircle size={14} />
                    <span>{winDealModal.error}</span>
                  </div>
                )}
                <div className="schedule-followup-field">
                  <label className="schedule-followup-label">
                    Closed Deal Value ({activeCurrency})
                    {winDealModal.pipeline?.require_deal_value && <span className="required-star"> *</span>}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    autoFocus
                    className="pipeline-prop-input"
                    style={{
                      width: '100%',
                      height: 40,
                      padding: '0 12px',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 8,
                      fontSize: 15,
                      color: 'var(--ink-primary)',
                      background: 'var(--surface-input)'
                    }}
                    placeholder="Enter actual closed value"
                    value={winDealModal.closedValue}
                    onChange={(e) =>
                      setWinDealModal((prev) => ({
                        ...prev,
                        closedValue: e.target.value,
                        error: ''
                      }))
                    }
                  />
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 6 }}>
                    Once marked Won, this amount is locked and only admins or authorized users can edit it. The owner&apos;s current incentive rate is snapshotted at win time.
                  </div>
                </div>
                <div className="schedule-followup-footer">
                  <button
                    type="button"
                    className="schedule-followup-cancel-btn"
                    onClick={() => setWinDealModal(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="schedule-followup-submit-btn">
                    <Check size={14} strokeWidth={2.4} />
                    <span>Confirm Won</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

        {reopenDealModal && createPortal(
          <div
            className="lead-modal-backdrop"
            style={{ zIndex: 10060 }}
            onClick={() => setReopenDealModal(null)}
          >
            <div
              className="reschedule-followup-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Reopen Won Deal"
            >
              <div className="schedule-followup-header">
                <div className="schedule-followup-header-text">
                  <h3 className="schedule-followup-title">Reopen Won Deal?</h3>
                  <p className="schedule-followup-lead-badge">
                    <strong>{reopenDealModal.lead.name}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  className="schedule-followup-close-btn"
                  onClick={() => setReopenDealModal(null)}
                  aria-label="Close"
                >
                  <X size={16} strokeWidth={1.8} />
                </button>
              </div>
              <div className="schedule-followup-form">
                <p style={{ fontSize: 13.5, color: 'var(--ink-body)', lineHeight: 1.5, margin: 0 }}>
                  Moving this lead out of the Won stage clears its closed timestamp so it will no longer count toward revenue or incentives. The change will stay logged in value history.
                </p>
                <div className="schedule-followup-footer">
                  <button
                    type="button"
                    className="schedule-followup-cancel-btn"
                    onClick={() => setReopenDealModal(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="schedule-followup-submit-btn"
                    onClick={handleConfirmReopenDeal}
                  >
                    <span>Move &amp; Reopen</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

        {rescheduleTarget && createPortal(
          <div
            className="lead-modal-backdrop"
            style={{ zIndex: 10055 }}
            onClick={() => !isSubmittingReschedule && setRescheduleTarget(null)}
          >
            <div
              className="reschedule-followup-modal"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Reschedule Follow-up"
            >
              <div className="schedule-followup-header">
                <div className="schedule-followup-header-text">
                  <h3 className="schedule-followup-title">Reschedule Follow-up</h3>
                  <p className="schedule-followup-lead-badge">
                    <strong>{rescheduleTarget.followUp.title}</strong>
                    {rescheduleTarget.lead?.name || rescheduleTarget.followUp.lead_name
                      ? ` · ${rescheduleTarget.lead?.name || rescheduleTarget.followUp.lead_name}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="schedule-followup-close-btn"
                  onClick={() => !isSubmittingReschedule && setRescheduleTarget(null)}
                  aria-label="Close"
                >
                  <X size={16} strokeWidth={1.8} />
                </button>
              </div>

              <form onSubmit={handleRescheduleSubmit} className="schedule-followup-form">
                {rescheduleError && (
                  <div className="schedule-followup-error">
                    <AlertCircle size={14} />
                    <span>{rescheduleError}</span>
                  </div>
                )}

                <div className="schedule-followup-field">
                  <label className="schedule-followup-label">
                    New Due Date &amp; Time <span className="required-star">*</span>
                  </label>
                  <CustomDateTimePicker
                    value={rescheduleDueDate}
                    onChange={(val) => {
                      setRescheduleDueDate(val);
                      if (rescheduleError) setRescheduleError('');
                    }}
                    placeholder="Select new date & time..."
                  />
                </div>

                <div className="schedule-followup-footer">
                  <button
                    type="button"
                    className="schedule-followup-cancel-btn"
                    onClick={() => setRescheduleTarget(null)}
                    disabled={isSubmittingReschedule}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="schedule-followup-submit-btn"
                    disabled={isSubmittingReschedule}
                  >
                    <CalendarClock size={14} strokeWidth={2} />
                    <span>{isSubmittingReschedule ? 'Saving...' : 'Save'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

        {/* Sleek Floating Bulk Action Bar */}
        {selectedLeadIds.size > 0 && (
          <div className="leads-bulk-bar-container">
            <div className="leads-bulk-bar">
              <div className="leads-bulk-bar-info">
                <span className="leads-bulk-count-badge">
                  {selectedLeadIds.size}
                </span>
                <span className="leads-bulk-info-text">
                  {selectedLeadIds.size === 1 ? 'lead selected' : 'leads selected'}
                </span>
              </div>

              <div className="leads-bulk-divider" />

              <div className="leads-bulk-actions">
                {/* Move Stage Dropdown */}
                {canEditLead && (
                  <div className="leads-bulk-dropdown-wrap" ref={bulkStageDropdownRef}>
                    <button
                      type="button"
                      className={`btn-bulk-action ${isBulkStageMenuOpen ? 'active' : ''}`}
                      onClick={() => {
                        setIsBulkAssigneeMenuOpen(false);
                        setIsBulkStageMenuOpen((prev) => !prev);
                      }}
                    >
                      <FolderInput size={14} strokeWidth={2} />
                      <span>Move Stage</span>
                      <ChevronDown size={12} strokeWidth={2} />
                    </button>

                    {isBulkStageMenuOpen && (
                      <div className="leads-bulk-menu">
                        <div className="leads-bulk-menu-header">Move {selectedLeadIds.size} leads to</div>
                        <div className="leads-bulk-menu-scroll">
                          {columns.map((col) => (
                            <button
                              key={col.id}
                              type="button"
                              className="leads-bulk-menu-item"
                              onClick={() => handleBulkMoveStage(col.id)}
                            >
                              <span>{col.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Assign To Dropdown */}
                {isAdmin && (
                  <div className="leads-bulk-dropdown-wrap" ref={bulkAssigneeDropdownRef}>
                    <button
                      type="button"
                      className={`btn-bulk-action ${isBulkAssigneeMenuOpen ? 'active' : ''}`}
                      onClick={() => {
                        setIsBulkStageMenuOpen(false);
                        setIsBulkAssigneeMenuOpen((prev) => !prev);
                      }}
                    >
                      <UserCheck size={14} strokeWidth={2} />
                      <span>Assign To</span>
                      <ChevronDown size={12} strokeWidth={2} />
                    </button>

                    {isBulkAssigneeMenuOpen && (
                      <div className="leads-bulk-menu">
                        <div className="leads-bulk-menu-header">Assign {selectedLeadIds.size} leads to</div>
                        <div className="leads-bulk-menu-scroll">
                          {teamMembers.map((member) => (
                            <button
                              key={member.id}
                              type="button"
                              className="leads-bulk-menu-item"
                              onClick={() => handleBulkAssign(member.name)}
                            >
                              <span className="lead-assignee-avatar-mini">{getInitials(member.name)}</span>
                              <span>{member.name}</span>
                            </button>
                          ))}
                          <button
                            type="button"
                            className="leads-bulk-menu-item"
                            onClick={() => handleBulkAssign('unassigned')}
                          >
                            <span className="lead-assignee-avatar-mini muted">—</span>
                            <span style={{ color: 'var(--ink-muted)' }}>Unassigned</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Delete Button */}
                {canDeleteLead && (
                  <button
                    type="button"
                    className="btn-bulk-action danger"
                    onClick={() => setIsBulkDeleteModalOpen(true)}
                    title="Delete selected leads"
                  >
                    <Trash2 size={14} strokeWidth={2} />
                    <span>Delete</span>
                  </button>
                )}
              </div>

              <div className="leads-bulk-divider" />

              {/* Deselect Button */}
              <button
                type="button"
                className="btn-bulk-deselect"
                onClick={() => {
                  setSelectedLeadIds(new Set());
                  setLastSelectedLeadId(null);
                  setIsBulkStageMenuOpen(false);
                  setIsBulkAssigneeMenuOpen(false);
                }}
                title="Clear selection (Esc)"
              >
                <X size={14} strokeWidth={2} />
                <span>Deselect</span>
              </button>
            </div>
          </div>
        )}

        {/* Bulk Delete Confirmation Modal */}
        {isBulkDeleteModalOpen && (
          <div className="lead-modal-backdrop" style={{ zIndex: 400 }} onClick={() => setIsBulkDeleteModalOpen(false)}>
            <div className="lead-modal-container" style={{ maxWidth: '420px' }} onClick={(e) => e.stopPropagation()}>
              <div className="lead-modal-header">
                <h2 className="lead-modal-title" style={{ color: 'var(--status-danger-solid)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Trash2 size={18} />
                  <span>Delete {selectedLeadIds.size} Leads</span>
                </h2>
                <button
                  type="button"
                  className="lead-modal-close-btn"
                  onClick={() => setIsBulkDeleteModalOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="lead-modal-body" style={{ fontSize: '13.5px', color: 'var(--ink-secondary)', lineHeight: 1.5, padding: '16px 20px' }}>
                Move <strong>{selectedLeadIds.size}</strong> selected {selectedLeadIds.size === 1 ? 'lead' : 'leads'} to the Recycle Bin? You can restore {selectedLeadIds.size === 1 ? 'it' : 'them'} anytime within 30 days from <strong>Settings → Recycle Bin</strong>.
              </div>
              <div className="lead-modal-footer" style={{ padding: '14px 20px', borderTop: '1px solid var(--border-faint)', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  className="lead-modal-cancel-btn"
                  onClick={() => setIsBulkDeleteModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="lead-delete-confirm-btn"
                  onClick={handleBulkDelete}
                >
                  <Trash2 size={13} strokeWidth={2} />
                  <span>Delete Leads</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Custom Excel / CSV Report Builder Modal */}
        <ExportReportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          allLeads={leads}
          filteredLeads={filteredLeads}
          selectedLeadIds={selectedLeadIds}
          pipelinesList={pipelinesList}
          activePipelineName={activePipeline?.name}
          onSuccess={(msg) => {
            addNotification({
              type: 'success',
              title: 'Report Downloaded',
              message: msg,
              timestamp: new Date().toISOString()
            });
          }}
        />
      </div>
      );
});

export default LeadsView;
