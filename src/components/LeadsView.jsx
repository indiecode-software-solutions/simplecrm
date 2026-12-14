import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, Plus, X, Phone, Mail, Trash2, AlertCircle, MessageSquare, MapPin, Calendar, ChevronDown, ChevronRight, Check, User, Copy, Clock, UploadCloud, Ghost, Activity, ArrowRight, ArrowRightLeft, ArrowUpRight, UserCheck, CalendarClock, RotateCcw, Download, GitFork, FolderInput, Menu, Compass, Loader2, Share2, Send, Video } from 'lucide-react';
import LeadInlineAiPrep from './LeadInlineAiPrep';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId, readTenantCache, writeTenantCache, readTenantString, writeTenantString } from '../lib/tenant';
import { hasPermission, getLeadScope, getFollowUpScope, canDeleteFollowUp, isLeadAssignedToUser, isUserAssignedToPipeline } from '../lib/permissions';
import { recordActivity, fetchLeadActivities } from '../lib/activities';
import { fetchFollowUps, getStoredFollowUps, getFollowUpUrgency, formatFollowUpTime, formatFollowUpLateLabel, toLocalDateTimeInput, createFollowUp, completeFollowUp, reopenFollowUp, rescheduleFollowUp, deleteFollowUp } from '../lib/followups';
import { addNotification } from '../lib/notifications';
import { sendWhatsAppMessage } from '../lib/whatsapp';
import { sendEmailViaResend, fetchEmailTemplates } from '../lib/email';
import { sendMetaCapiEvent } from '../lib/metaCapi';
import ScheduleFollowUpModal from './common/ScheduleFollowUpModal';
import CustomSelect from './common/CustomSelect';
import CustomDateTimePicker from './common/CustomDateTimePicker';
import Skeleton from './common/Skeleton';
import ExportReportModal from './ExportReportModal';
import { getPipelineFields, getLeadFieldValue } from '../lib/pipelineFields';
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

    if (activePipeline?.is_default) {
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

  // Scope / Assignee filter
  const targetUser = !canViewAllLeads
    ? currentUser
    : filterType === 'my'
      ? currentUser
      : filterType === 'by_user'
        ? selectedFilterUser
        : null;

  if (targetUser) {
    const terms = getAssigneeFilterTerms(targetUser);
    if (terms.length > 0) {
      const orClauses = terms
        .map((term) => `assigned_to.ilike."${escapePostgrestQuoted(escapeIlikeExact(term))}"`)
        .join(',');
      query = query.or(orClauses);
    }
  } else if (canViewAllLeads && filterType === 'unassigned') {
    query = query.or(
      'assigned_to.is.null,assigned_to.eq."",assigned_to.ilike."unassigned",assigned_to.ilike."none",assigned_to.ilike."unassigned pool"'
    );
  }

  // Date filter
  const { startIso, endIso } = getDateRangeBounds(dateFilter, customStartDate, customEndDate);
  if (startIso) query = query.gte('created_at', startIso);
  if (endIso) {
    query = dateFilter === 'yesterday'
      ? query.lt('created_at', endIso)
      : query.lte('created_at', endIso);
  }

  // Search filter across name, email, phone
  const cleanSearch = sanitizeSearchTerm(searchQuery);
  if (cleanSearch) {
    query = query.or(`name.ilike.%${cleanSearch}%,email.ilike.%${cleanSearch}%,phone.ilike.%${cleanSearch}%`);
  }

  return query.order('created_at', { ascending: false });
};

export default function LeadsView({ currentUser, onNavigate, onScheduleLaterOn, pipelineType = 'sales', viewMode = 'leads' }) {
  const isFollowUpsView = viewMode === 'followups';
  const activeCompanyId = getActiveCompanyId() || currentUser?.company_id || null;
  const activePipelineIdKey = pipelineType === 'cold' ? 'crm_active_cold_pipeline_id' : 'crm_active_pipeline_id';
  const cachedPipelinesKey = pipelineType === 'cold' ? 'crm_cached_pipelines_cold' : 'crm_cached_pipelines';
  const pipelineColumnsKey = pipelineType === 'cold' ? 'crm_cold_pipeline_columns' : 'crm_pipeline_columns';
  const cachedLeadsKey = pipelineType === 'cold' ? 'crm_cached_cold_leads' : 'crm_cached_leads';

  const entitySingular = pipelineType === 'cold' ? 'Prospect' : 'Lead';
  const entityPlural = pipelineType === 'cold' ? 'Prospects' : 'Leads';

  const [leads, setLeads] = useState(() => {
    const parsed = readTenantCache(cachedLeadsKey, [], activeCompanyId);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
  });
  const [columns, setColumns] = useState(() => {
    const parsed = readTenantCache(pipelineColumnsKey, [], activeCompanyId);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
  });
  const leadScope = getLeadScope(currentUser);
  const canViewAllLeads = currentUser?.role === 'admin' || leadScope === 'all';
  const canEditLead = hasPermission(currentUser, 'leads', 'edit');
  const canDeleteLead = hasPermission(currentUser, 'leads', 'delete');
  const followUpScope = getFollowUpScope(currentUser);
  const canViewFollowUps = hasPermission(currentUser, 'followups', 'view');

  const [isLoading, setIsLoading] = useState(true);
  const [skeletonCounts, setSkeletonCounts] = useState(() => Array.from({ length: 4 }, () => Math.floor(Math.random() * 3) + 2));
  const [tableMissing, setTableMissing] = useState(false);
  const [filterType, setFilterType] = useState(
    isFollowUpsView ? 'followups' : (canViewAllLeads ? 'all' : 'my')
  ); // 'all' | 'my' | 'unassigned' | 'followups'
  const [followUpOwnerFilter, setFollowUpOwnerFilter] = useState(followUpScope === 'all' ? 'all' : 'my');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [columnPagination, setColumnPagination] = useState({});
  const [followUpLimits, setFollowUpLimits] = useState({});
  const [memberPipelineHintLeads, setMemberPipelineHintLeads] = useState([]);
  const fetchSeqRef = useRef(0);
  const loadingMoreColsRef = useRef(new Set());
  const pipelinesLoadedRef = useRef(false);
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const [selectedFilterUser, setSelectedFilterUser] = useState(null);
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
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const filterDropdownRef = useRef(null);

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
      : userFilterOptions.find((o) => o.value === filterType)?.label || (canViewAllLeads ? 'All Leads' : 'My Assigned Leads');

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(e.target)) {
        setIsFilterDropdownOpen(false);
        setIsByUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [duplicateLeadWarning, setDuplicateLeadWarning] = useState(null);

  // Date Filter State
  const [dateFilter, setDateFilter] = useState('all'); // 'all', 'today', 'yesterday', '7days', '30days', 'this_month', 'custom'
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
  const dateDropdownRef = useRef(null);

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
      setFilterType(canViewAllLeads ? 'all' : 'my');
      return;
    }
    if (!canViewAllLeads && filterType !== 'my') {
      setFilterType('my');
    }
  }, [isFollowUpsView, canViewAllLeads, followUpScope, followUpOwnerFilter, filterType]);

  // Selected Lead Details Modal State
  const [selectedLead, setSelectedLead] = useState(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [copiedField, setCopiedField] = useState(null);
  const [leadToDelete, setLeadToDelete] = useState(null);
  const [followUpToDelete, setFollowUpToDelete] = useState(null);
  const [isDeletingFollowUp, setIsDeletingFollowUp] = useState(false);
  const [followUpNowTick, setFollowUpNowTick] = useState(0);
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [rescheduleDueDate, setRescheduleDueDate] = useState('');
  const [rescheduleError, setRescheduleError] = useState('');
  const [isSubmittingReschedule, setIsSubmittingReschedule] = useState(false);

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

  // Active Tab inside Lead Details Modal ('details' | 'activity')
  const [leadDetailTab, setLeadDetailTab] = useState('details');
  const [leadActivities, setLeadActivities] = useState([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);

  // Follow-ups State
  const [followUps, setFollowUps] = useState(() => getStoredFollowUps());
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
      !(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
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

    setSelectedLead(lead);
    setLeadDetailTab('details');
    setIsDetailOpen(true);
  }, [isMobileScreen]);

  const closeDetailModal = useCallback((immediate = false) => {
    if (!isDetailOpen) return;
    if (isDetailClosingRef.current && !immediate) return;

    const modalEl = detailModalRef.current;
    const backdropEl = detailBackdropRef.current;
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    if (immediate || isMobileScreen || reducedMotion || !modalEl) {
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
    if (!isDetailOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !leadToDelete && !followUpToDelete) {
        closeDetailModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDetailOpen, leadToDelete, followUpToDelete, closeDetailModal]);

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
        const updated = await fetchFollowUps();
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
      const updated = await fetchFollowUps();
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
    const handleOpenDetail = (e) => {
      const { leadId, lead } = e.detail || {};
      const target = lead || leads.find((l) => l.id === leadId);
      if (target) {
        morphOriginRectRef.current = null;
        setMorphHasOrigin(false);
        setSelectedLead(target);
        setIsDetailOpen(true);
      }
    };

    window.addEventListener('crm-open-lead-detail', handleOpenDetail);
    return () => window.removeEventListener('crm-open-lead-detail', handleOpenDetail);
  }, [leads]);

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

  // Native back button integration: close sheets/modals when Android back is pressed
  useEffect(() => {
    if (isDetailOpen) {
      return registerBackHandler(() => {
        closeDetailModal();
        return true;
      });
    }
  }, [isDetailOpen, closeDetailModal]);

  useEffect(() => {
    if (selectedLead && !isDetailOpen) {
      return registerBackHandler(() => {
        setSelectedLead(null);
        return true;
      });
    }
  }, [selectedLead, isDetailOpen]);

  useEffect(() => {
    if (isMobileDrawerOpen) {
      return registerBackHandler(() => {
        setIsMobileDrawerOpen(false);
        return true;
      });
    }
  }, [isMobileDrawerOpen]);

  useEffect(() => {
    if (isModalOpen) {
      return registerBackHandler(() => {
        setIsModalOpen(false);
        return true;
      });
    }
  }, [isModalOpen]);

  useEffect(() => {
    let isMounted = true;
    fetchFollowUps().then((data) => {
      if (isMounted) setFollowUps(data);
    });

    const handleFollowUpsUpdated = (e) => {
      if (e?.detail?.deleted && e?.detail?.id) {
        setFollowUps((prev) => prev.filter((f) => f.id !== e.detail.id));
      }
      fetchFollowUps().then((data) => {
        if (isMounted) {
          const result = e?.detail?.deleted && e?.detail?.id
            ? data.filter((f) => f.id !== e.detail.id)
            : data;
          setFollowUps(result);
        }
      });
    };

    window.addEventListener('crm-followups-updated', handleFollowUpsUpdated);

    // Supabase Realtime channel for multi-window / multi-device sync
    const companyId = activeCompanyId;
    const fuChannel = companyId
      ? supabase
        .channel(`followups-realtime-channel-${pipelineType}-${viewMode}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'follow_ups', filter: `company_id=eq.${companyId}` },
          (payload) => {
            if (payload.eventType === 'DELETE' && payload.old?.id) {
              setFollowUps((prev) => prev.filter((f) => f.id !== payload.old.id));
            }
            fetchFollowUps().then((data) => {
              if (isMounted) setFollowUps(data);
            });
          }
        )
        .subscribe()
      : null;

    return () => {
      isMounted = false;
      window.removeEventListener('crm-followups-updated', handleFollowUpsUpdated);
      if (fuChannel) supabase.removeChannel(fuChannel);
    };
  }, [activeCompanyId]);

  // Keep follow-up urgency & Missed bucket fresh every 60s without requiring a refresh
  useEffect(() => {
    const interval = setInterval(() => {
      setFollowUpNowTick((t) => t + 1);
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  // Helper to get active follow-up for a lead
  const getLeadFollowUp = (leadId, leadName, includeCompleted = false) => {
    if (!followUps || followUps.length === 0) return null;
    const matched = followUps.filter(
      (f) =>
        (includeCompleted ? true : f.status === 'pending') &&
        ((leadId && f.lead_id === leadId) || (leadName && f.lead_name?.toLowerCase() === leadName?.toLowerCase()))
    );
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

      const matchedLead = leads.find(
        (l) =>
          (f.lead_id && l.id === f.lead_id) ||
          (f.lead_name && l.name?.toLowerCase() === f.lead_name?.toLowerCase())
      );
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
      const q = searchQuery.toLowerCase();
      items = items.filter(
        (f) =>
          (f.lead_name || '').toLowerCase().includes(q) ||
          (f.title || '').toLowerCase().includes(q) ||
          (f.description || '').toLowerCase().includes(q) ||
          (f.lead_phone || '').includes(q)
      );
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
      const matched = leads.find(
        (l) => (item.lead_id && l.id === item.lead_id) || (item.lead_name && l.name?.toLowerCase() === item.lead_name?.toLowerCase())
      );
      if (matched) return matched;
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
  const suppressEntranceRef = useRef(new Set());

  // Custom Stage Dropdown Open State (by Lead ID)
  const [openDropdownLeadId, setOpenDropdownLeadId] = useState(null);
  const [dropdownDirection, setDropdownDirection] = useState('down');

  // Custom Assignee Dropdown Open State (by Lead ID)
  const [openAssigneeLeadId, setOpenAssigneeLeadId] = useState(null);
  const [assigneeDirection, setAssigneeDirection] = useState('down');

  // Team members list for assignee dropdown
  const [teamMembers, setTeamMembers] = useState([]);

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

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isModalOpen, isDetailOpen]);

  const handleDragStart = (e, lead) => {
    if (isMobileScreen) {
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
    const parsed = readTenantCache(cachedPipelinesKey, [], activeCompanyId);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((p) => (pipelineType === 'cold' ? p.pipeline_type === 'cold' : (!p.pipeline_type || p.pipeline_type === 'sales')));
    }
    return [];
  });
  const [activePipelineId, setActivePipelineId] = useState(() => readTenantString(activePipelineIdKey, null, activeCompanyId));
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
    // Fallback if no specific pipeline matched: default pipeline
    const fallback = pipelinesList.find((p) => p.is_default) || pipelinesList[0];
    return fallback ? [fallback] : [];
  }, [pipelinesList, currentUser, canViewAllLeads, leads, memberPipelineHintLeads, pipelineForms]);

  const activePipeline = useMemo(() => {
    return visiblePipelines.find((p) => p.id === activePipelineId) || visiblePipelines[0] || pipelinesList.find((p) => p.id === activePipelineId) || pipelinesList[0];
  }, [visiblePipelines, pipelinesList, activePipelineId]);

  const activePipelineFields = useMemo(() => {
    return getPipelineFields(activePipeline, pipelineType);
  }, [activePipeline, pipelineType]);

  const cardFields = useMemo(() => {
    return activePipelineFields.filter((f) => f.show_on_card && f.key !== 'name');
  }, [activePipelineFields]);


  // Fetch dynamic pipelines from Supabase & subscribe to realtime
  useEffect(() => {
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) return;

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

        const matchesType = (p) => {
          if (pipelineType === 'cold') {
            return p.pipeline_type === 'cold';
          }
          return !p.pipeline_type || p.pipeline_type === 'sales';
        };

        const targetPipelines = (data || []).filter(matchesType);

        if (!error && isMounted) {
          pipelinesLoadedRef.current = true;
          setPipelinesList(targetPipelines);
          writeTenantCache(cachedPipelinesKey, targetPipelines, companyId);

          if (targetPipelines.length > 0) {
            const savedId = readTenantString(activePipelineIdKey, null, companyId);
            const targetPipe = targetPipelines.find((p) => p.id === (activePipelineId || savedId)) || targetPipelines.find((p) => p.is_default) || targetPipelines[0];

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
      }
    };

    fetchPipelines();

    const pipeChannel = supabase
      .channel(`pipeline-stages-realtime-${pipelineType}`)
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
        const nextPipe = visiblePipelines.find((p) => p.is_default) || visiblePipelines[0];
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
              await sendWhatsAppMessage({
                to: lead.phone,
                leadName: lead.name,
                templateName: auto.template_name,
                leadId: lead.id,
                pipelineId: pipeId,
                stageId: targetStageId,
                isAutomated: true
              });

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
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) return;
    const fetchTeam = async () => {
      try {
        const { data, error } = await supabase
          .from('crm_users')
          .select('id, name, email, role')
          .eq('company_id', companyId)
          .order('name', { ascending: true });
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

  // Escape key listener to clear bulk selection
  useEffect(() => {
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
  }, [selectedLeadIds.size]);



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
    currentUser,
    dateFilter,
    customStartDate,
    customEndDate,
    debouncedSearchQuery,
    leads,
    adjustColumnPaginationCounts
  };

  // Hydrate any follow-up linked leads that aren't in local leads state yet (by lead_id or lead_name)
  useEffect(() => {
    if (!isFollowUpsView || !activeCompanyId || !Array.isArray(followUps) || followUps.length === 0) return;
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const existingIds = new Set(leads.map((l) => l.id));
    const existingNames = new Set(
      leads.map((l) => String(l.name || '').trim().toLowerCase()).filter(Boolean)
    );

    const missingIds = Array.from(
      new Set(
        followUps
          .map((f) => f.lead_id)
          .filter((id) => id && uuidRegex.test(id) && !existingIds.has(id))
      )
    ).slice(0, 200);

    const missingNames = Array.from(
      new Set(
        followUps
          .filter((f) => {
            const hasValidId = f.lead_id && uuidRegex.test(f.lead_id);
            if (hasValidId && existingIds.has(f.lead_id)) return false;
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

    const fetchBoardColumns = async () => {
      try {
        setIsLoading(true);
        const results = await Promise.all(
          columns.map(async (col) => {
            const { data, count, error } = await buildColumnLeadsQuery({
              column: col,
              allColumns: columns,
              companyId,
              pipelineType,
              activePipelineId,
              activePipeline,
              pipelineForms,
              canViewAllLeads,
              filterType,
              currentUser,
              selectedFilterUser,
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
        }
      }
    };

    fetchBoardColumns();

    return () => {
      isMounted = false;
    };
  }, [
    activeCompanyId,
    pipelineType,
    cachedLeadsKey,
    activePipelineId,
    Boolean(activePipeline?.is_default),
    columnIdsKey,
    pipelineFormsKey,
    canViewAllLeads,
    filterType,
    selectedFilterUser?.id,
    dateFilter,
    customStartDate,
    customEndDate,
    debouncedSearchQuery
  ]);

  // Backfill any leads referenced by follow-ups if not already present in the 25-per-column snapshot
  useEffect(() => {
    if (filterType !== 'followups' || !activeCompanyId || !Array.isArray(followUps) || followUps.length === 0) return;
    const loadedIds = new Set(leads.map((l) => l.id));
    const missingIds = Array.from(
      new Set(followUps.map((f) => f.lead_id).filter((id) => id && !loadedIds.has(id)))
    );
    if (missingIds.length === 0) return;

    let isMounted = true;
    supabase
      .from('leads')
      .select('*')
      .eq('company_id', activeCompanyId)
      .in('id', missingIds.slice(0, 100))
      .then(({ data, error }) => {
        if (!isMounted || error || !Array.isArray(data) || data.length === 0) return;
        data.forEach((row) => suppressEntranceRef.current.add(row.id));
        setLeads((prev) => {
          const existing = new Set(prev.map((l) => l.id));
          const additions = data.filter((row) => !existing.has(row.id));
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      });
    return () => {
      isMounted = false;
    };
  }, [filterType, activeCompanyId, followUps]);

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
        pipelineType,
        activePipelineId,
        activePipeline,
        pipelineForms,
        canViewAllLeads,
        filterType,
        currentUser,
        selectedFilterUser,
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
    pipelineType,
    activePipelineId,
    activePipeline,
    pipelineForms,
    canViewAllLeads,
    currentUser,
    selectedFilterUser,
    dateFilter,
    customStartDate,
    customEndDate,
    debouncedSearchQuery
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
    let isMounted = true;
    const companyId = activeCompanyId;
    if (!companyId) return;

    const channel = supabase
      .channel(`leads-realtime-${pipelineType}`)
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
              const matchesPipe = !ctx.activePipelineId || newPipeId === ctx.activePipelineId || (!newPipeId && ctx.activePipeline?.is_default);
              if (matchesPipe) {
                const bucket = resolveColumnBucketId(payload.new?.stage, cols);
                ctx.adjustColumnPaginationCounts?.({ [bucket]: 1 });
              }
            }
            if (payload.new?.stage) {
              triggerStageAutomation(payload.new, payload.new.stage);
            }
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
      if (pipelineType === 'cold') {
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
            const defaultPipeline = pipelinesList.find((p) => p.is_default);
            if (!defaultPipeline || activePipelineId !== defaultPipeline.id) return false;
          }
        }
      }

      // If user scope is restricted to assigned leads only
      if (!canViewAllLeads) {
        if (!isLeadAssignedToUser(lead, currentUser)) return false;
      } else {
        // Multi-tab filter for users with 'all' scope or admin
        if (filterType === 'my') {
          if (!isLeadAssignedToUser(lead, currentUser)) return false;
        } else if (filterType === 'by_user' && selectedFilterUser) {
          if (!isLeadAssignedToUser(lead, selectedFilterUser)) return false;
        } else if (filterType === 'unassigned') {
          const rawAssigned = (lead.assigned_to || lead.assignedTo || '').toLowerCase().trim();
          const isUnassigned =
            !rawAssigned ||
            rawAssigned === 'unassigned' ||
            rawAssigned === 'none' ||
            rawAssigned === 'unassigned pool';
          if (!isUnassigned) return false;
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

      // Search query across name, email, phone
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesName = (lead.name || '').toLowerCase().includes(query);
        const matchesEmail = (lead.email || '').toLowerCase().includes(query);
        const matchesPhone = (lead.phone || '').includes(query);
        return matchesName || matchesEmail || matchesPhone;
      }

      return true;
    });
  }, [leads, activePipelineId, pipelineForms, pipelinesList, filterType, selectedFilterUser, searchQuery, currentUser, canViewAllLeads, dateFilter, customStartDate, customEndDate, pipelineType]);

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
    if (!companyId) return;

    setIsSubmitting(true);
    const now = new Date();
    const todayStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

    let defaultAssignee = 'unassigned';
    if (activePipeline?.lead_distribution?.default_assignee) {
      defaultAssignee = activePipeline.lead_distribution.default_assignee;
    } else if (currentUser?.name) {
      defaultAssignee = currentUser.name.toLowerCase().split(' ')[0];
    }

    const leadPayload = {
      company_id: companyId,
      name: newLeadName.trim(),
      phone: newLeadPhone.trim() || '+91 98201 00000',
      email: newLeadEmail.trim() || `${newLeadName.toLowerCase().replace(/\s+/g, '.')}@client.in`,
      date: todayStr,
      stage: newLeadStage,
      assigned_to: defaultAssignee,
      pipeline_id: activePipelineId || null,
      custom_fields: newLeadCustomFields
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
    setIsModalOpen(false);

    try {
      const { data, error } = await supabase
        .from('leads')
        .insert([leadPayload])
        .select()
        .single();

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
      await deleteFollowUp(followUpId, currentUser?.name);
      if (isDetailOpen && selectedLead?.id === followUpTarget.lead_id) {
        setIsDetailOpen(false);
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

  const handleMoveLeadStage = (lead, targetStage) => {
    if (lead.stage === targetStage) return;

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
      const movedLead = { ...lead, stage: targetStage };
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
          const { error } = await supabase
            .from('leads')
            .update({ stage: targetStage })
            .eq('id', lead.id)
            .eq('company_id', activeCompanyId);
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
      if (lastSelectedLeadId && filteredLeads.some((l) => l.id === lastSelectedLeadId)) {
        const lastIdx = filteredLeads.findIndex((l) => l.id === lastSelectedLeadId);
        const currIdx = filteredLeads.findIndex((l) => l.id === lead.id);
        if (lastIdx !== -1 && currIdx !== -1) {
          const start = Math.min(lastIdx, currIdx);
          const end = Math.max(lastIdx, currIdx);
          const rangeIds = filteredLeads.slice(start, end + 1).map((l) => l.id);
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
      message: `Permanently deleted ${count} leads.`,
      timestamp: new Date().toISOString()
    });

    try {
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
      !anim &&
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
    const isStageOpen = openDropdownLeadId === lead.id;
    const isAssigneeOpen = openAssigneeLeadId === lead.id;
    const isOpen = isStageOpen || isAssigneeOpen;
    const assignedUser = resolveAssignee(lead.assigned_to || lead.assignedTo);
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

    return (
      <div
        key={cardReactKey}
        data-lead-id={lead.id}
        className={`lead-card-item ${animClass} ${isOpen ? 'has-open-dropdown' : ''} ${draggedLeadId === lead.id ? 'is-dragging' : ''} ${isFollowUpCol || isMobileScreen ? 'no-drag' : ''} ${isCardSelected ? 'is-selected' : ''} ${isMorphHidden ? 'is-morph-hidden' : ''}`}
        draggable={!isFollowUpCol && !isMobileScreen}
        onDragStart={isFollowUpCol || isMobileScreen ? undefined : (e) => handleDragStart(e, lead)}
        onDragEnd={isFollowUpCol || isMobileScreen ? undefined : handleDragEnd}
        onClick={(e) => handleLeadClick(lead, e)}
        style={{
          cursor: 'pointer',
          ...(shouldEnter ? { '--lead-enter-delay': `${enterDelayMs}ms` } : {}),
          ...(isOpen ? { zIndex: 100 } : {})
        }}
      >
        <div
          className="lead-card-header-handle"
          title={isFollowUpCol || isMobileScreen ? undefined : "Drag to move card to another column"}
        >
          <div className="lead-card-title-group">
            <span className="lead-card-name" title={lead.name}>{lead.name}</span>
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
                        <span className="lead-card-assignee-name" style={{ color: '#64748b' }}>Unassigned</span>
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
          {cardFields.some((f) => f.key === 'phone') && (
            lead.phone ? (
              <div className="lead-card-contact-row">
                <span className="lead-card-field-label">Phone :</span>
                <span>{formatPhoneNumber(lead.phone)}</span>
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
          {cardFields.some((f) => f.key === 'email') && (
            lead.email ? (
              <div className="lead-card-contact-row">
                <span className="lead-card-field-label">Email :</span>
                <span className="lead-card-email-text">{lead.email}</span>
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
          {cardFields.some((f) => f.key === 'city') && (lead.city || getLeadFieldValue(lead, { key: 'city', mapped_question: 'city' })) && (
            <div className="lead-card-contact-row">
              <span className="lead-card-field-label">City :</span>
              <span>{lead.city || getLeadFieldValue(lead, { key: 'city', mapped_question: 'city' })}</span>
            </div>
          )}

          {/* Any other fields marked "Show on Card" */}
          {cardFields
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

          {!lead.phone && !lead.email && !lead.city && (
            <div className="lead-card-empty-contact">
              <span>No contact details</span>
            </div>
          )}
        </div>

        <div className="lead-card-footer">
          {!isFollowUpCol && (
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
                return (
                  <div className="lead-card-followup-btn-group">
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
                          <Check size={11} strokeWidth={2.6} />
                          <span>Done</span>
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
                        <CalendarClock size={11} strokeWidth={2.2} />
                        <span>Reschedule</span>
                      </button>
                    )}
                  </div>
                );
              })()
            ) : (
              /* Custom Stage Dropdown */
              <div className="lead-card-stage-dropdown-wrap" onClick={(e) => e.stopPropagation()}>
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
                    <div className="lead-card-stage-menu-header">Move to stage</div>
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
          const reassignedMeta = lead.custom_fields?.reassigned_meta;
          if (!reassignedMeta?.from_name) return null;
          const hasFollowUpBelow = Boolean(getLeadFollowUp(lead.id, lead.name, includeCompletedFollowUp));
          return (
            <div
              className={`lead-card-reassigned-footer ${hasFollowUpBelow ? 'has-followup-below' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                openLeadDetailWithMorph(lead, e.currentTarget);
              }}
              title={`Reassigned from ${reassignedMeta.from_name}${reassignedMeta.reassigned_at ? ` on ${formatDate(reassignedMeta.reassigned_at)}` : ''}`}
            >
              <div className="lead-card-reassigned-content">
                <ArrowRightLeft size={11} strokeWidth={2.2} className="lead-card-reassigned-icon" />
                <span className="lead-card-reassigned-title">
                  From {reassignedMeta.from_name}
                </span>
              </div>
              <div className="lead-card-reassigned-right">
                {reassignedMeta.reassigned_at && (
                  <span className="lead-card-reassigned-date">
                    {formatDate(reassignedMeta.reassigned_at)}
                  </span>
                )}
                <button
                  type="button"
                  className="lead-card-reassigned-dismiss"
                  title="Dismiss reassignment notice"
                  aria-label="Dismiss reassignment notice"
                  onClick={async (e) => {
                    e.stopPropagation();
                    const nextCustomFields = { ...(lead.custom_fields || {}) };
                    delete nextCustomFields.reassigned_meta;
                    setLeads((prev) =>
                      prev.map((l) => (l.id === lead.id ? { ...l, custom_fields: nextCustomFields } : l))
                    );
                    try {
                      if (activeCompanyId) {
                        await supabase
                          .from('leads')
                          .update({ custom_fields: nextCustomFields })
                          .eq('id', lead.id)
                          .eq('company_id', activeCompanyId);
                      }
                    } catch (err) {
                      console.warn('Could not dismiss reassignment notice:', err);
                    }
                  }}
                >
                  <X size={10} strokeWidth={2.4} />
                </button>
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
                  {formatFollowUpTime(leadFollowUp.due_date)}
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

  return (
    <div className="leads-view-container">
      {/* Informative banner if Supabase table is not yet created in the schema */}
      {tableMissing && (
        <div className="leads-notice-bar">
          <div className="leads-notice-content">
            <AlertCircle size={15} color="#f59e0b" />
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
      <div className="leads-toolbar">
        <div className="leads-filters-group">
          {/* Multi-Pipeline Switcher */}
          {!isFollowUpsView && visiblePipelines.length > 1 ? (
            <div className="leads-filter-dropdown-wrap" ref={pipelineDropdownRef}>
              <button
                type="button"
                className={`lead-filter-dropdown-btn ${isPipelineDropdownOpen ? 'active' : ''}`}
                onClick={() => setIsPipelineDropdownOpen((prev) => !prev)}
                title={`Switch ${pipelineType === 'cold' ? 'Cold Pipeline' : 'Sales Pipeline'}`}
                style={{ borderColor: '#cbd5e1' }}
              >
                {pipelineType === 'cold' ? (
                  <Compass size={13} strokeWidth={2} style={{ color: '#2563eb' }} />
                ) : (
                  <GitFork size={13} strokeWidth={2} style={{ color: '#2563eb' }} />
                )}
                <span style={{ fontWeight: 600, color: '#0f172a' }}>
                  {visiblePipelines.find((p) => p.id === activePipelineId)?.name || (pipelineType === 'cold' ? 'Cold Pipeline' : 'Pipeline')}
                </span>
                <ChevronDown size={14} strokeWidth={2} className={`filter-chevron ${isPipelineDropdownOpen ? 'open' : ''}`} />
              </button>

              {isPipelineDropdownOpen && (
                <div className="lead-filter-dropdown-menu" role="listbox" style={{ minWidth: '160px' }}>
                  {visiblePipelines.map((pipe) => {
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
                          {pipelineType === 'cold' ? (
                            <Compass size={13} style={{ color: isSelected ? '#ffffff' : '#64748b' }} />
                          ) : (
                            <GitFork size={13} style={{ color: isSelected ? '#ffffff' : '#64748b' }} />
                          )}
                          <span>{pipe.name}</span>
                        </div>
                        {isSelected && <Check size={13} strokeWidth={2.5} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : !isFollowUpsView && visiblePipelines.length === 1 ? (
            <div
              className="lead-filter-dropdown-btn"
              style={{ borderColor: '#e2e8f0', cursor: 'default', background: '#f8fafc' }}
              title={pipelineType === 'cold' ? 'Assigned Cold Pipeline' : 'Assigned Pipeline'}
            >
              {pipelineType === 'cold' ? (
                <Compass size={13} strokeWidth={2} style={{ color: '#2563eb' }} />
              ) : (
                <GitFork size={13} strokeWidth={2} style={{ color: '#2563eb' }} />
              )}
              <span style={{ fontWeight: 600, color: '#0f172a' }}>
                {visiblePipelines[0]?.name || (pipelineType === 'cold' ? 'Cold Pipeline' : 'Pipeline')}
              </span>
            </div>
          ) : null}

          {isFollowUpsView ? (
            followUpScope === 'all' ? (
              <div className="leads-filter-dropdown-wrap" ref={filterDropdownRef}>
                <button
                  type="button"
                  className={`lead-filter-dropdown-btn ${isFilterDropdownOpen ? 'active' : ''}`}
                  onClick={() => setIsFilterDropdownOpen((prev) => !prev)}
                  aria-haspopup="listbox"
                  aria-expanded={isFilterDropdownOpen}
                >
                  <CalendarClock size={14} strokeWidth={2} style={{ color: '#0f172a' }} />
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
                style={{ borderColor: '#e2e8f0', cursor: 'default', background: '#f8fafc' }}
                title="Showing your follow-ups"
              >
                <CalendarClock size={14} strokeWidth={2} style={{ color: '#0f172a' }} />
                <span style={{ fontWeight: 600, color: '#0f172a' }}>My Follow-ups</span>
              </div>
            )
          ) : (
            <div className="leads-filter-dropdown-wrap" ref={filterDropdownRef}>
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
                  const nextX = e.clientX;
                  const nextY = e.clientY;
                  if (isByUserMenuOpen && !isInByUserSafeTriangle(nextX, nextY)) {
                    // Outside safe triangle when not over submenu wrap; keep updated
                  }
                  filterMenuCursorRef.current = { x: nextX, y: nextY };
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
                    }}
                    onClick={() => {
                      setFilterType(opt.value);
                      setSelectedFilterUser(null);
                      setIsByUserMenuOpen(false);
                      setIsFilterDropdownOpen(false);
                    }}
                  >
                    <span>{opt.label}</span>
                    {filterType === opt.value && <Check size={14} strokeWidth={2} />}
                  </button>
                ))}

                {canViewAllLeads && teamMembers.length > 0 && (
                  <div
                    className={`lead-filter-submenu-wrap ${isByUserMenuOpen ? 'is-open' : ''}`}
                    style={{ '--submenu-h': `${Math.min(260, teamMembers.length * 38 + 8)}px` }}
                    onMouseEnter={openByUserMenu}
                    onMouseLeave={handleLeaveByUserMenu}
                  >
                    <button
                      type="button"
                      className={`lead-filter-dropdown-item ${filterType === 'by_user' ? 'selected' : ''}`}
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
          )}
        </div>

        <div className="leads-actions-group">
          <div className="leads-search-wrapper">
            <Search size={15} strokeWidth={1.75} className="leads-search-icon" />
            <input
              type="text"
              className="leads-search-input"
              placeholder={filterType === 'followups' ? 'Search follow-ups...' : `Search ${entityPlural.toLowerCase()}...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Date Range Filter */}
          {!isFollowUpsView && (
          <div className="lead-date-filter-wrapper" ref={dateDropdownRef}>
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
                onClick={() => setIsModalOpen(true)}
              >
                <Plus size={15} strokeWidth={2} />
                <span>New {entitySingular}</span>
              </button>
            )
          )}
        </div>

        {/* Mobile Toolbar Actions (Right aligned hamburger) */}
        <div className="leads-mobile-toolbar-actions">
          <button
            type="button"
            className={`leads-mobile-menu-btn ${isMobileDrawerOpen ? 'active' : ''}`}
            onClick={() => {
              haptic.light();
              setIsMobileDrawerOpen((prev) => !prev);
            }}
            aria-label={isMobileDrawerOpen ? 'Close filters and actions' : 'Open filters and actions'}
            title="Filters & Actions"
          >
            {isMobileDrawerOpen ? <X size={18} strokeWidth={2} /> : <Menu size={18} strokeWidth={2} />}
          </button>
        </div>
      </div>

      {/* Main Content Area: Board + Slide-Out Drawer bounded together */}
      <div className="leads-content-area">
        {/* Mobile Slide-Out Actions & Filters Drawer (Slides from Right) */}
        {isMobileDrawerOpen && (
          <>
            <div
              className="leads-mobile-drawer-backdrop"
              onClick={() => setIsMobileDrawerOpen(false)}
              aria-hidden="true"
            />
            <aside
              className="leads-mobile-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Leads Controls and Filters"
            >
              <div className="leads-drawer-header">
                <div className="leads-drawer-title-wrap">
                  {isFollowUpsView ? (
                    <CalendarClock size={16} strokeWidth={2} style={{ color: '#0f172a' }} />
                  ) : (
                    <GitFork size={16} strokeWidth={2} style={{ color: '#2563eb' }} />
                  )}
                  <span className="leads-drawer-title">
                    {isFollowUpsView ? 'Follow-ups & Filters' : 'Leads & Filters'}
                  </span>
                </div>
              </div>

              <div className="leads-drawer-body">
                {/* Search Bar */}
                <div className="leads-drawer-section">
                  <div className="leads-drawer-section-title">Search</div>
                  <div className="leads-drawer-search-wrap">
                    <Search size={15} strokeWidth={1.75} className="leads-drawer-search-icon" />
                    <input
                      type="text"
                      className="leads-drawer-search-input"
                      placeholder={filterType === 'followups' ? 'Search follow-ups...' : `Search ${entityPlural.toLowerCase()}...`}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="leads-drawer-search-clear"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* View / Filter Scope */}
                <div className="leads-drawer-section">
                  <div className="leads-drawer-section-title">View Scope</div>
                  <div className="leads-drawer-filter-list">
                    {isFollowUpsView ? (
                      followUpFilterOptions.map((opt) => {
                        const isSelected = followUpOwnerFilter === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`leads-drawer-filter-item ${isSelected ? 'active' : ''}`}
                            onClick={() => {
                              setFollowUpOwnerFilter(opt.value);
                              setSelectedFilterUser(null);
                              setIsMobileDrawerOpen(false);
                            }}
                          >
                            <span>{opt.label}</span>
                            {isSelected && <Check size={15} strokeWidth={2.5} />}
                          </button>
                        );
                      })
                    ) : (
                      userFilterOptions.map((opt) => {
                        const isSelected = filterType === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`leads-drawer-filter-item ${isSelected ? 'active' : ''}`}
                            onClick={() => {
                              setFilterType(opt.value);
                              setIsMobileDrawerOpen(false);
                            }}
                          >
                            <span>{opt.label}</span>
                            {isSelected && <Check size={15} strokeWidth={2.5} />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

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
                  <div className="leads-drawer-date-presets">
                    {[
                      { id: 'all', label: 'All Time' },
                      { id: 'today', label: 'Today' },
                      { id: 'yesterday', label: 'Yesterday' },
                      { id: '7days', label: '7 Days' },
                      { id: '30days', label: '30 Days' },
                      { id: 'this_month', label: 'This Month' },
                      { id: 'custom', label: 'Custom' }
                    ].map((item) => {
                      const isSelected = dateFilter === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`leads-drawer-date-chip ${isSelected ? 'active' : ''}`}
                          onClick={() => setDateFilter(item.id)}
                        >
                          {item.label}
                        </button>
                      );
                    })}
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
                          setIsMobileDrawerOpen(false);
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
                            setIsMobileDrawerOpen(false);
                            setIsModalOpen(true);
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
                          setIsMobileDrawerOpen(false);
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
                          setIsMobileDrawerOpen(false);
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
          className={`leads-board ${filterType === 'followups' ? 'followups-mode' : ''} ${draggedLeadId ? 'is-dragging-active' : ''}`}
          onDragOver={handleBoardDragOver}
          onDragLeave={stopAutoScroll}
          onDrop={stopAutoScroll}
        >
          {filterType === 'followups' ? (
            followUpColumns.map((col, colIdx) => {
              const fuLimit = followUpLimits[col.id] || LEADS_PAGE_SIZE;
              const visibleFollowUpItems = col.items.slice(0, fuLimit);
              const hasMoreFollowUps = col.items.length > visibleFollowUpItems.length;
              return (
                <div
                  key={col.id}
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
            })
          ) : (!isLoading && visiblePipelines.length === 0) ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 20px', textAlign: 'center' }}>
              <div style={{ width: 48, height: 48, borderRadius: '50%', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', marginBottom: 16 }}>
                {pipelineType === 'cold' ? <Compass size={24} strokeWidth={1.8} /> : <GitFork size={24} strokeWidth={1.8} />}
              </div>
              <h3 style={{ fontSize: '16px', fontWeight: 600, color: '#0f172a', margin: '0 0 6px 0' }}>
                No {pipelineType === 'cold' ? 'Discovery ' : ''}Pipelines Configured
              </h3>
              <p style={{ fontSize: '13px', color: '#64748b', maxWidth: 400, margin: '0 0 16px 0', lineHeight: 1.5 }}>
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
            columns.map((column, colIdx) => {
              const isEntryCol = Boolean(column.is_entry);
              const columnLeads = filteredLeads.filter((l) => {
                if (l.stage === column.id) return true;
                // Fallback: if lead's stage does not match any current column, show it in the designated Entry Stage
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
                            <span className="lead-card-name" title={draggedLead.name}>{draggedLead.name}</span>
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
                          <div className="lead-card-timestamp-col">
                            <span className="lead-card-date">{formatDate(draggedLead.date || draggedLead.created_at)}</span>
                            {formatTime(draggedLead.created_at || draggedLead.date) && (
                              <span className="lead-card-time">{formatTime(draggedLead.created_at || draggedLead.date)}</span>
                            )}
                          </div>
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
          })
        )}
                </div>
      </div>

        {/* Quick New Lead Modal */}
        {isModalOpen && (
          <div className="lead-modal-backdrop" onClick={() => setIsModalOpen(false)}>
            <div
              className="lead-modal-container"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div className="lead-modal-header">
                <h2 className="lead-modal-title">Create New {entitySingular}</h2>
                <button
                  type="button"
                  className="lead-modal-close-btn"
                  onClick={() => setIsModalOpen(false)}
                  aria-label="Close"
                >
                  <X size={18} strokeWidth={1.5} />
                </button>
              </div>

              <form onSubmit={handleCreateLead}>
                <div className="lead-modal-body">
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

                  <div className="lead-field-group">
                    <label className="lead-field-label">Contact Name</label>
                    <input
                      type="text"
                      className="lead-field-input"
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

                  <div className="lead-field-group">
                    <label className="lead-field-label">Phone Number</label>
                    <input
                      type="tel"
                      className="lead-field-input"
                      placeholder="e.g. +91 98201 44582"
                      value={newLeadPhone}
                      onChange={(e) => setNewLeadPhone(e.target.value)}
                      onBlur={handlePhoneBlur}
                    />
                  </div>

                  <div className="lead-field-group">
                    <label className="lead-field-label">Email Address</label>
                    <input
                      type="email"
                      className="lead-field-input"
                      placeholder="e.g. rahul.sharma@company.in"
                      value={newLeadEmail}
                      onChange={(e) => setNewLeadEmail(e.target.value)}
                      onBlur={handleEmailBlur}
                    />
                  </div>

                  <div className="lead-field-group">
                    <label className="lead-field-label">Initial Stage</label>
                    <select
                      className="lead-field-input"
                      value={newLeadStage}
                      onChange={(e) => setNewLeadStage(e.target.value)}
                    >
                      {columns.map((col) => (
                        <option key={col.id} value={col.id}>
                          {col.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Dynamically Render Configured Pipeline Fields */}
                  {activePipelineFields.filter((f) => !['name', 'phone', 'email'].includes(f.key)).length > 0 && (
                    <div style={{ marginTop: '4px', paddingTop: '10px', borderTop: '1px solid #f1f5f9' }}>
                      <div className="lead-prop-section-title" style={{ marginBottom: '10px' }}>
                        Additional Details
                      </div>
                      {activePipelineFields
                        .filter((f) => !['name', 'phone', 'email'].includes(f.key))
                        .map((field) => {
                          const targetKey = field.mapped_question || field.key;
                          return (
                            <div key={field.key} className="lead-field-group">
                              <label className="lead-field-label">{field.label}</label>
                              <input
                                type="text"
                                className="lead-field-input"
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
                          );
                        })}
                    </div>
                  )}
                </div>

                <div className="lead-modal-footer">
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
          </div>
        )}

        {/* Full Lead Details & Form Questionnaire Modal */}
        {/* Centered Lead Details Properties Table Modal */}
        {isDetailOpen && selectedLead && createPortal(
          <div
            ref={detailBackdropRef}
            className="lead-modal-backdrop lead-properties-backdrop"
            onClick={() => closeDetailModal()}
          >
            <div
              ref={detailModalRef}
              className={`lead-modal-container lead-properties-modal ${morphHasOrigin ? 'has-card-origin' : ''} ${isDetailClosing ? 'is-morph-closing' : ''} ${isInlineFollowUpOpen ? 'is-followup-mode' : ''} ${isInlineAiPrepOpen ? 'is-aiprep-mode' : ''}`}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              {/* Grab handle for mobile bottom sheet */}
              <div className="lead-modal-sheet-handle" />

              {/* Modal Header */}
              <div className="lead-modal-header lead-properties-header">
                <div className="lead-properties-header-content">
                  <div className="lead-properties-header-left">
                    {(isInlineFollowUpOpen || isInlineMeetOpen || isInlineAiPrepOpen) ? (
                      <h3
                        className="lead-properties-modal-title"
                        title={
                          isInlineFollowUpOpen
                            ? 'Schedule Follow-up'
                            : isInlineMeetOpen
                            ? 'Schedule Google Meet'
                            : 'AI Call Prep'
                        }
                      >
                        {isInlineFollowUpOpen
                          ? 'Schedule Follow-up'
                          : isInlineMeetOpen
                          ? 'Schedule Google Meet'
                          : 'AI Call Prep'}
                      </h3>
                    ) : (
                      <div className="lead-properties-header-actions">
                        {selectedLead.phone && (
                          <a
                            href={`https://wa.me/${selectedLead.phone.replace(/[^0-9]/g, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="lead-prop-action-btn"
                            title="Open in WhatsApp"
                            aria-label="Open in WhatsApp"
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
                              <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
                            </svg>
                            <span>WhatsApp</span>
                          </a>
                        )}
                        {selectedLead.email && (
                          <a
                            href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(selectedLead.email.trim())}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="lead-prop-action-btn"
                            title="Compose in Gmail"
                            aria-label="Compose in Gmail"
                          >
                            <Mail size={15} strokeWidth={1.85} />
                            <span>Email</span>
                          </a>
                        )}
                        {(!selectedLeadFollowUp || selectedLeadFollowUp.status === 'completed') && filterType !== 'followups' && (
                          <button
                            type="button"
                            className="lead-prop-action-btn"
                            onClick={() => switchDetailFollowUpMode(true)}
                            title="Schedule Follow-up"
                            aria-label="Schedule Follow-up"
                          >
                            <CalendarClock size={15} strokeWidth={1.85} />
                            <span>Follow-up</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="lead-prop-action-btn"
                          onClick={() => switchDetailMeetMode(true)}
                          title="Schedule Google Meet"
                          aria-label="Schedule Google Meet"
                        >
                          <Video size={15} strokeWidth={1.85} />
                          <span>Meet</span>
                        </button>
                        <button
                          type="button"
                          className="lead-prop-action-btn"
                          onClick={() => switchDetailAiPrepMode(true)}
                          title="AI Call Prep & Co-Pilot"
                          aria-label="AI Call Prep & Co-Pilot"
                        >
                          <span className="lead-ai-mini-orb" aria-hidden="true">
                            <span className="lead-ai-mini-eyes">
                              <span className="lead-ai-mini-eye" />
                              <span className="lead-ai-mini-eye" />
                            </span>
                          </span>
                          <span>Ask AI</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="lead-properties-header-right">
                    <button
                      type="button"
                      className="lead-properties-close-btn"
                      onClick={() => closeDetailModal()}
                      aria-label="Close"
                      title="Close"
                    >
                      <X size={18} strokeWidth={2} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Morphing Modal Body: Schedule Follow-up vs AI Call Prep vs Properties vs Activity Timeline */}
              {isInlineFollowUpOpen ? (
                <form className="lead-properties-followup-form" onSubmit={handleInlineFollowUpSubmit}>
                  <div className="lead-properties-body lead-morph-view">
                    <div className="lead-admin-panel">
                      <div className="lead-admin-panel-head">
                        <span className="lead-admin-panel-title">New Follow-Up</span>
                        <span className="lead-admin-panel-lead-chip" title={selectedLead.name}>
                          {selectedLead.name || 'Prospect'}
                        </span>
                      </div>
                      {inlineFollowUpError && (
                        <div className="lead-inline-followup-error">
                          <AlertCircle size={14} />
                          <span>{inlineFollowUpError}</span>
                        </div>
                      )}
                      <div className="lead-admin-rows">
                        <div className="lead-admin-row">
                          <div className="lead-admin-field">
                            Title <span className="lead-inline-required">*</span>
                          </div>
                          <div className="lead-admin-val">
                            <input
                              type="text"
                              className="lead-prop-custom-input lead-inline-full-input"
                              placeholder="Follow-up title (e.g. Call back about demo)"
                              value={inlineFollowUpTitle}
                              onChange={(e) => {
                                setInlineFollowUpTitle(e.target.value);
                                if (inlineFollowUpError) setInlineFollowUpError('');
                              }}
                              autoFocus
                            />
                          </div>
                        </div>

                        <div className="lead-admin-row">
                          <div className="lead-admin-field">
                            Due Date <span className="lead-inline-required">*</span>
                          </div>
                          <div className="lead-admin-val">
                            <CustomDateTimePicker
                              value={inlineFollowUpDue}
                              onChange={(val) => {
                                setInlineFollowUpDue(val);
                                if (inlineFollowUpError) setInlineFollowUpError('');
                              }}
                              placeholder="Select date & time..."
                              disabled={isSubmittingInlineFollowUp}
                            />
                          </div>
                        </div>

                        <div className="lead-admin-row">
                          <div className="lead-admin-field is-top">Remarks</div>
                          <div className="lead-admin-val">
                            <textarea
                              className="lead-prop-notes-area"
                              placeholder="Optional notes or discussion agenda..."
                              value={inlineFollowUpDesc}
                              onChange={(e) => setInlineFollowUpDesc(e.target.value)}
                              rows={3}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="lead-modal-footer lead-properties-footer">
                    <button
                      type="button"
                      className="lead-modal-cancel-btn"
                      onClick={() => switchDetailFollowUpMode(false)}
                      disabled={isSubmittingInlineFollowUp}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="lead-modal-submit-btn"
                      disabled={isSubmittingInlineFollowUp}
                    >
                      {isSubmittingInlineFollowUp ? 'Scheduling...' : 'Schedule Follow-up'}
                    </button>
                  </div>
                </form>
              ) : isInlineMeetOpen ? (
                <form className="lead-properties-followup-form" onSubmit={handleInlineMeetSubmit}>
                  <div className="lead-properties-body lead-morph-view">
                    <div className="lead-admin-panel">
                      <div className="lead-admin-panel-head">
                        <span className="lead-admin-panel-title">Google Meet Details</span>
                        <span className="lead-admin-panel-lead-chip" title={selectedLead.name}>
                          {selectedLead.name || 'Prospect'}
                        </span>
                      </div>
                      {inlineMeetError && (
                        <div className="lead-inline-followup-error">
                          <AlertCircle size={14} />
                          <span>{inlineMeetError}</span>
                        </div>
                      )}
                      <div className="lead-admin-rows">
                        <div className="lead-admin-row">
                          <div className="lead-admin-field">
                            Title <span className="lead-inline-required">*</span>
                          </div>
                          <div className="lead-admin-val">
                            <input
                              type="text"
                              className="lead-prop-custom-input lead-inline-full-input"
                              placeholder="e.g. Demo / Discovery Call"
                              value={inlineMeetTitle}
                              onChange={(e) => {
                                setInlineMeetTitle(e.target.value);
                                if (inlineMeetError) setInlineMeetError('');
                              }}
                              autoFocus
                            />
                          </div>
                        </div>

                        <div className="lead-admin-row">
                          <div className="lead-admin-field">
                            Date &amp; Time <span className="lead-inline-required">*</span>
                          </div>
                          <div className="lead-admin-val">
                            <CustomDateTimePicker
                              value={inlineMeetDue}
                              onChange={(nextVal) => {
                                setInlineMeetDue(nextVal);
                                if (inlineMeetError) setInlineMeetError('');
                              }}
                              disabled={isSubmittingInlineMeet}
                            />
                          </div>
                        </div>

                        <div className="lead-admin-row">
                          <div className="lead-admin-field">Duration</div>
                          <div className="lead-admin-val">
                            <select
                              className="lead-prop-custom-input"
                              value={inlineMeetDuration}
                              onChange={(e) => setInlineMeetDuration(Number(e.target.value))}
                              disabled={isSubmittingInlineMeet}
                            >
                              <option value={15}>15 minutes</option>
                              <option value={30}>30 minutes</option>
                              <option value={45}>45 minutes</option>
                              <option value={60}>60 minutes</option>
                            </select>
                          </div>
                        </div>

                        <div className="lead-admin-row">
                          <div className="lead-admin-field is-top">Agenda</div>
                          <div className="lead-admin-val">
                            <textarea
                              className="lead-prop-notes-area"
                              placeholder="Optional meeting notes or agenda..."
                              value={inlineMeetNotes}
                              onChange={(e) => setInlineMeetNotes(e.target.value)}
                              rows={2}
                            />
                          </div>
                        </div>

                        <div className="lead-admin-row">
                          <div className="lead-admin-field">Follow-up</div>
                          <div className="lead-admin-val">
                            {selectedLeadFollowUp && selectedLeadFollowUp.status !== 'completed' ? (
                              <span style={{ fontSize: 12.5, color: '#64748b' }}>
                                Active follow-up already exists: <strong style={{ color: '#0f172a' }}>{selectedLeadFollowUp.title}</strong>
                              </span>
                            ) : (
                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#334155', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={inlineMeetSaveFollowUp}
                                  onChange={(e) => setInlineMeetSaveFollowUp(e.target.checked)}
                                />
                                <span>Also add to my Follow-ups board</span>
                              </label>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="lead-modal-footer lead-properties-footer">
                    <button
                      type="button"
                      className="lead-modal-cancel-btn"
                      onClick={() => switchDetailMeetMode(false)}
                      disabled={isSubmittingInlineMeet}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="lead-modal-submit-btn"
                      disabled={isSubmittingInlineMeet}
                    >
                      {isSubmittingInlineMeet ? 'Opening...' : 'Open in Google Calendar'}
                    </button>
                  </div>
                </form>
              ) : isInlineAiPrepOpen ? (
                <LeadInlineAiPrep
                  lead={selectedLead}
                  leads={leads}
                  pipelinesList={pipelinesList}
                  usersList={teamMembers}
                  activities={leadActivities}
                  followUps={followUps}
                  currentUser={currentUser}
                  onBack={() => switchDetailAiPrepMode(false)}
                  onClose={() => closeDetailModal()}
                  onRefreshFollowUps={() => {
                    fetchFollowUps().then((data) => setFollowUps(data));
                  }}
                />
              ) : (
                <>
                  {leadDetailTab === 'details' ? (
                    <div className="lead-properties-body lead-morph-view">
                  {selectedLeadFollowUp && (() => {
                    const modalFuUrgency = selectedLeadFollowUp.status === 'completed'
                      ? 'done'
                      : getFollowUpUrgency(selectedLeadFollowUp.due_date);
                    const modalLateLabel = modalFuUrgency === 'overdue'
                      ? formatFollowUpLateLabel(selectedLeadFollowUp.due_date)
                      : '';
                    return (
                    <div className="lead-admin-panel">
                      <div className="lead-admin-panel-head">
                        <span className="lead-admin-panel-title">Follow-Up Scheduled</span>
                        <div className="lead-modal-followup-head-actions">
                          {modalLateLabel && (
                            <span className="lead-card-followup-late-pill">{modalLateLabel}</span>
                          )}
                          <span className={`lead-modal-followup-card-badge badge-${modalFuUrgency}`}>
                            {selectedLeadFollowUp.status === 'completed'
                              ? 'Completed'
                              : formatFollowUpTime(selectedLeadFollowUp.due_date)}
                          </span>
                          {selectedLeadFollowUp.status !== 'completed' && (
                            <button
                              type="button"
                              className="lead-modal-reschedule-btn"
                              onClick={() => openRescheduleModal(selectedLeadFollowUp, selectedLead)}
                              title="Reschedule follow-up"
                            >
                              <CalendarClock size={12} strokeWidth={2.2} />
                              <span>Reschedule</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="lead-admin-note-block">
                        <div className="lead-modal-followup-card-title-group" style={{ marginBottom: 6 }}>
                          <Clock size={14} strokeWidth={2} className="lead-modal-followup-card-icon" />
                          <span className="lead-modal-followup-card-title">
                            {selectedLeadFollowUp.title || 'Follow-up Remarks'}
                          </span>
                        </div>
                        {selectedLeadFollowUp.description ? (
                          <div className="lead-modal-followup-card-desc">
                            {selectedLeadFollowUp.description}
                          </div>
                        ) : (
                          <div className="lead-modal-followup-card-desc empty">
                            No additional remarks provided.
                          </div>
                        )}
                      </div>
                    </div>
                    );
                  })()}

                  {/* Local Business & Google Maps Location Panel */}
                  {selectedLead.custom_fields && (selectedLead.custom_fields.is_local_business || selectedLead.custom_fields.google_maps_url || selectedLead.custom_fields.address || selectedLead.custom_fields.rating) && (
                    <div className="lead-admin-panel">
                      <div className="lead-admin-panel-head">
                        <span className="lead-admin-panel-title">Location &amp; Business</span>
                        {selectedLead.custom_fields.google_maps_url && (
                          <a
                            href={selectedLead.custom_fields.google_maps_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="lead-admin-head-link"
                            title="Open location on Google Maps"
                          >
                            <span>Open in Maps</span>
                            <ArrowUpRight size={12} />
                          </a>
                        )}
                      </div>
                      <div className="lead-admin-note-block" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div className="lead-local-address-wrap">
                          <MapPin size={14} strokeWidth={2} className="lead-local-map-icon" />
                          <span className="lead-local-address-text" title={selectedLead.custom_fields.address || selectedLead.city || 'Google Maps Listing'}>
                            {selectedLead.custom_fields.address || `${selectedLead.city || 'Local Business'}, ${selectedLead.custom_fields.country || ''}`.trim() || 'Google Maps Listing'}
                          </span>
                        </div>
                        {(selectedLead.custom_fields.category || selectedLead.custom_fields.rating) && (
                          <div className="lead-local-meta-row">
                            {selectedLead.custom_fields.category && (
                              <span className="lead-local-category-tag">
                                {selectedLead.custom_fields.category}
                              </span>
                            )}
                            {selectedLead.custom_fields.rating && (
                              <span className="lead-local-rating-text">
                                <span style={{ color: '#eab308' }}>★</span>
                                <span style={{ fontWeight: 600, color: '#111827' }}>{selectedLead.custom_fields.rating}</span>
                                {selectedLead.custom_fields.review_count && (
                                  <span style={{ color: '#6b7280' }}>({selectedLead.custom_fields.review_count} reviews)</span>
                                )}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="lead-admin-panel lead-admin-panel-overflow">
                    <div className="lead-admin-list-head" aria-hidden="true">
                      <span className="lead-admin-list-head-cell">Property</span>
                      <span className="lead-admin-list-head-cell">Details</span>
                    </div>
                    <div className="lead-admin-rows">
                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Full Name</div>
                        <div className="lead-admin-val">{selectedLead.name || '—'}</div>
                      </div>

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Phone Number</div>
                        <div className="lead-admin-val">
                          <div className="lead-prop-copy-wrap">
                            <span className="lead-prop-tabular">{formatPhoneNumber(selectedLead.phone) || '—'}</span>
                            {selectedLead.phone && (
                              <button
                                type="button"
                                className="lead-prop-copy-btn"
                                onClick={() => copyToClipboard(selectedLead.phone, 'phone')}
                                title="Copy Phone"
                              >
                                {copiedField === 'phone' ? (
                                  <Check size={13} strokeWidth={2.2} className="copied-check" />
                                ) : (
                                  <Copy size={13} strokeWidth={1.8} />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Email Address</div>
                        <div className="lead-admin-val">
                          <div className="lead-prop-copy-wrap">
                            <span>{selectedLead.email || '—'}</span>
                            {selectedLead.email && (
                              <button
                                type="button"
                                className="lead-prop-copy-btn"
                                onClick={() => copyToClipboard(selectedLead.email, 'email')}
                                title="Copy Email"
                              >
                                {copiedField === 'email' ? (
                                  <Check size={13} strokeWidth={2.2} className="copied-check" />
                                ) : (
                                  <Copy size={13} strokeWidth={1.8} />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">City / Location</div>
                        <div className="lead-admin-val">
                          {selectedLead.city || getLeadFieldValue(selectedLead, { key: 'city', mapped_question: 'city' }) || '—'}
                        </div>
                      </div>

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Pipeline Stage</div>
                        <div className="lead-admin-val">
                          <div className="lead-admin-select-slot">
                            <CustomSelect
                              className="lead-admin-select"
                              value={selectedLead.stage}
                              onChange={(val) => handleUpdateLeadStage(selectedLead.id, val)}
                              disabled={!canEditLead}
                              options={columns.map((col) => ({
                                value: col.id,
                                label: col.label
                              }))}
                              placeholder="Select stage..."
                            />
                          </div>
                        </div>
                      </div>

                      {isAdmin && (
                        <div className="lead-admin-row">
                          <div className="lead-admin-field">Assigned To</div>
                          <div className="lead-admin-val">
                            <div className="lead-admin-select-slot">
                              <CustomSelect
                                className="lead-admin-select"
                                value={selectedLead.assigned_to || selectedLead.assignedTo || 'unassigned'}
                                onChange={(val) => handleAssignLead(selectedLead.id, val)}
                                options={[
                                  { value: 'unassigned', label: 'Unassigned' },
                                  ...teamMembers.map((m) => ({
                                    value: m.name,
                                    label: m.name,
                                    sublabel: m.role
                                  }))
                                ]}
                                placeholder="Assign representative..."
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Lead Source</div>
                        <div className="lead-admin-val">{selectedLead.form_name || selectedLead.source || 'Meta Ad Campaign'}</div>
                      </div>

                      <div className="lead-admin-row">
                        <div className="lead-admin-field">Created Date</div>
                        <div className="lead-admin-val lead-prop-tabular">
                          {formatDate(selectedLead.date || selectedLead.created_at)}
                          {formatTime(selectedLead.created_at || selectedLead.date) ? ` at ${formatTime(selectedLead.created_at || selectedLead.date)}` : ''}
                        </div>
                      </div>

                      {activePipelineFields
                        .filter((f) => !['name', 'phone', 'email', 'city'].includes(f.key?.toLowerCase()))
                        .map((field) => {
                          const currentVal = getLeadFieldValue(selectedLead, field);
                          const targetKey = field.mapped_question || field.key;

                          return (
                            <div key={field.key} className="lead-admin-row">
                              <div className="lead-admin-field">{field.label}</div>
                              <div className="lead-admin-val">
                                {canEditLead ? (
                                  <input
                                    type="text"
                                    className="lead-prop-custom-input"
                                    placeholder={`Enter ${field.label.toLowerCase()}...`}
                                    value={currentVal || ''}
                                    onChange={(e) => handleUpdateCustomProperty(selectedLead.id, targetKey, e.target.value)}
                                  />
                                ) : (
                                  currentVal || '—'
                                )}
                              </div>
                            </div>
                          );
                        })}

                      <div className="lead-admin-row">
                        <div className="lead-admin-field is-top">Internal Notes</div>
                        <div className="lead-admin-val">
                          <textarea
                            className="lead-prop-notes-area"
                            placeholder="Write meeting takeaways, qualification notes, follow-up timeline..."
                            value={selectedLead.notes || ''}
                            onChange={(e) => handleUpdateLeadNotes(selectedLead.id, e.target.value)}
                            rows={3}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Unmapped / Form Submission / Discovery Data */}
                  {(() => {
                    const definedKeys = new Set();
                    activePipelineFields.forEach((f) => {
                      if (f.key) definedKeys.add(f.key);
                      if (f.mapped_question) definedKeys.add(f.mapped_question);
                      if (f.label) definedKeys.add(f.label);
                    });
                    definedKeys.add('name');
                    definedKeys.add('phone');
                    definedKeys.add('email');
                    definedKeys.add('city');
                    definedKeys.add('City');
                    definedKeys.add('notes');

                    const CUSTOM_FIELD_LABELS = {
                      thread_url: 'Original Post / Thread URL',
                      website: 'Website / Link',
                      scraped_snippet: 'Discovered Context / Snippet',
                      discovery_query: 'Targeting Query',
                      discovery_source: 'Discovery Channel',
                      linkedin: 'LinkedIn Profile',
                      company: 'Company Name',
                      company_size: 'Company Size',
                      industry: 'Industry',
                      domain: 'Source Domain'
                    };

                    // Internal keys to suppress: system flags or exact duplicates of table 1 fields
                    const SYSTEM_SUPPRESSED_KEYS = new Set([
                      'scraped_at',       // Already represented by Created Date in table 1
                      'is_live_scraped',  // Internal boolean
                      'target_mode',      // Internal configuration flag
                      'requirement',      // Duplicate of interest ("Inquiry & Need")
                      'location',         // Duplicate of city ("City / Location")
                      'source',           // Duplicate of form_name ("Lead Source")
                      'domain',           // Duplicate/subsumed by thread_url or website
                      'date',             // Already in Created Date
                      'created_at',       // Already in Created Date
                      'form_id',          // Internal ID
                      'form_name',        // Already in Lead Source
                      'leadgen_id',       // Internal ID
                      'assigned_to',      // Already in Assigned To
                      'assignedTo',       // Already in Assigned To
                      'stage',            // Already in Pipeline Stage
                      'address',          // Rendered in Google Maps & Local Presence Card
                      'rating',           // Rendered in Google Maps & Local Presence Card
                      'review_count',     // Rendered in Google Maps & Local Presence Card
                      'category',         // Rendered in Google Maps & Local Presence Card
                      'google_maps_url',  // Rendered in Google Maps & Local Presence Card
                      'is_local_business',// Internal flag
                      'icp_score',        // Rendered in AI Prospect Intelligence Card
                      'icp_tier',         // Rendered in AI Prospect Intelligence Card
                      'icp_reasoning',    // Rendered in AI Prospect Intelligence Card
                      'ai_icebreaker',    // Rendered in AI Prospect Intelligence Card
                      'identified_pain_point', // Rendered in AI Prospect Intelligence Card
                      'suggested_value_prop',  // Rendered in AI Prospect Intelligence Card
                      'engine',           // Internal discovery engine identifier
                      'verified_email',   // Shown in email badge
                      'mail_provider',    // Shown in email badge
                      'phone_type',       // Shown in phone badge
                      'is_valid_email',   // Internal flag
                      'source_domain',    // Internal flag
                      'form_key',         // Pixel internal metadata
                      'tracking_id',      // Pixel internal metadata
                      'pixel_id',         // Pixel internal metadata
                      'form_name',        // Already shown in Lead Source
                      'site_domain',      // Internal domain metadata
                      'page_url',         // Internal page metadata
                      'submission_count', // Internal submission counter
                      'last_submitted_at',// Internal timestamp
                      'submissions_history', // Internal history array/object
                      'reassigned_meta'   // Internal reassignment banner metadata
                    ]);

                    const cf = selectedLead.custom_fields || {};
                    const unmappedEntries = [];

                    for (const [k, v] of Object.entries(cf)) {
                      if (v === null || v === undefined || v === '') continue;
                      if (typeof v === 'object' && !Array.isArray(v)) continue;
                      if (definedKeys.has(k)) continue;
                      if (SYSTEM_SUPPRESSED_KEYS.has(k)) continue;

                      // Deduplicate thread_url and website if identical
                      if (k === 'website' && cf.thread_url && cf.thread_url === v) continue;
                      if (k === 'designation' && (v === cf.persona || definedKeys.has('persona'))) continue;
                      if (k === 'company' && (!v || v === 'Personal Inquiry')) continue;

                      const displayQuestion = CUSTOM_FIELD_LABELS[k] || k.replace(/_+/g, ' ').trim().replace(/^\w/, (c) => c.toUpperCase());
                      unmappedEntries.push({ key: k, label: displayQuestion, value: v });
                    }

                    if (unmappedEntries.length === 0) return null;

                    const isCold = activePipeline?.pipeline_type === 'cold' || pipelineType === 'cold';
                    const sectionTitle = isCold ? 'Discovery & Source Context' : 'Form Submission Data';

                    return (
                      <div className="lead-admin-panel">
                        <div className="lead-admin-panel-head">
                          <span className="lead-admin-panel-title">{sectionTitle}</span>
                          <span className="lead-admin-panel-count">
                            {unmappedEntries.length}
                          </span>
                        </div>
                        <div className="lead-admin-rows">
                          {unmappedEntries.map(({ key, label, value }) => {
                            // Humanize answer if ISO date string
                            let displayAnswer = value;
                            if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
                              const dDate = formatDate(value);
                              const dTime = formatTime(value);
                              displayAnswer = dTime ? `${dDate} at ${dTime}` : dDate;
                            } else if (Array.isArray(value)) {
                              displayAnswer = value.join(', ');
                            } else if (typeof value === 'string' && (key === 'discovery_source')) {
                              displayAnswer = value.charAt(0).toUpperCase() + value.slice(1);
                            } else {
                              displayAnswer = String(value);
                            }

                            // If URL, make it a nice clickable link
                            const isUrl = typeof value === 'string' && /^https?:\/\//i.test(value);

                            return (
                              <div key={key} className="lead-admin-row">
                                <div className="lead-admin-field">{label}</div>
                                <div className="lead-admin-val">
                                  {isUrl ? (
                                    <a
                                      href={value}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      style={{
                                        color: '#111827',
                                        textDecoration: 'underline',
                                        wordBreak: 'break-all',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4
                                      }}
                                    >
                                      <span>{displayAnswer}</span>
                                      <ArrowUpRight size={13} style={{ flexShrink: 0 }} />
                                    </a>
                                  ) : (
                                    displayAnswer
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="lead-properties-body">
                  <div className="lead-admin-panel">
                    <div className="lead-admin-panel-head">
                      <span className="lead-admin-panel-title">Activity Timeline</span>
                      <span className="lead-admin-panel-count">
                        {leadActivities.length}
                      </span>
                    </div>
                    <div className="lead-audit-table-wrap">
                      {isLoadingActivities ? (
                        <div className="lead-activity-tab-loading">
                          <Clock size={16} className="spinning" />
                          <span>Loading audit records...</span>
                        </div>
                      ) : leadActivities.length === 0 ? (
                        <div className="lead-activity-tab-empty">
                          <Ghost size={32} strokeWidth={1.2} />
                          <p>No activity records logged yet for this lead.</p>
                        </div>
                      ) : (
                        <table className="lead-audit-table">
                      <thead>
                        <tr>
                          <th className="audit-col-time">Time</th>
                          <th className="audit-col-event">Event</th>
                          <th className="audit-col-details">Details</th>
                          <th className="audit-col-user">User / Source</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leadActivities.map((act, index) => {
                          const isArrival =
                            act.type === 'lead_created' || act.type === 'arrival' || act.type === 'lead_received';
                          const isAssignment = act.type === 'assignment';
                          const isStageChange = act.type === 'stage_change';
                          const isWhatsApp = act.type === 'whatsapp_sent';
                          const isEmail = act.type === 'email_sent';

                          const fromLabel =
                            columns.find((c) => c.id === act.from_stage)?.label || act.from_stage || 'Initial';
                          const toLabel =
                            columns.find((c) => c.id === act.to_stage)?.label || act.to_stage || 'Stage';

                          return (
                            <tr key={act.id || index}>
                              <td className="audit-cell-time">
                                {formatActivityTimestamp(act.created_at)}
                              </td>
                              <td className="audit-cell-event">
                                <span
                                  className={`audit-pill ${isWhatsApp
                                    ? 'audit-pill-arrival'
                                    : isEmail
                                      ? 'audit-pill-stage'
                                      : isStageChange
                                        ? 'audit-pill-stage'
                                        : isAssignment
                                          ? 'audit-pill-assign'
                                          : isArrival
                                            ? 'audit-pill-arrival'
                                            : 'audit-pill-default'
                                    }`}
                                  style={
                                    isWhatsApp
                                      ? { background: '#dcfce7', color: '#15803d' }
                                      : isEmail
                                        ? { background: '#e0f2fe', color: '#0369a1' }
                                        : undefined
                                  }
                                >
                                  {isWhatsApp
                                    ? 'WhatsApp'
                                    : isEmail
                                      ? 'Email'
                                      : isStageChange
                                        ? 'Stage Change'
                                        : isAssignment
                                          ? 'Assignment'
                                          : isArrival
                                            ? 'Lead Ingested'
                                            : 'Update'}
                                </span>
                              </td>
                              <td className="audit-cell-details">
                                {isWhatsApp && (
                                  <span className="audit-text-main" style={{ color: '#166534', fontWeight: 500 }}>
                                    {act.details || 'Automated WhatsApp template sent'}
                                  </span>
                                )}
                                {isEmail && (
                                  <span className="audit-text-main" style={{ color: '#0369a1', fontWeight: 500 }}>
                                    {act.details || 'Automated Email sent'}
                                  </span>
                                )}
                                {isStageChange && (
                                  <div className="audit-stage-transition">
                                    <span className="audit-stage-tag">{fromLabel}</span>
                                    <span className="audit-stage-arrow">→</span>
                                    <span className="audit-stage-tag active">{toLabel}</span>
                                  </div>
                                )}
                                {isAssignment && (
                                  <span className="audit-text-main">
                                    Assigned to <strong>{act.assigned_to === 'unassigned' ? 'Unassigned' : act.assigned_to}</strong>
                                  </span>
                                )}
                                {isArrival && (
                                  <div className="audit-arrival-info">
                                    <span>{act.source || selectedLead.form_name || selectedLead.source || 'Meta Ad Campaign'}</span>
                                    {selectedLead.custom_fields && Object.keys(selectedLead.custom_fields).length > 0 && (
                                      <span className="audit-field-count">
                                        ({Object.keys(selectedLead.custom_fields).length} form answers)
                                      </span>
                                    )}
                                  </div>
                                )}
                                {!isWhatsApp && !isEmail && !isStageChange && !isAssignment && !isArrival && (
                                  <span>{act.details || 'Lead modified'}</span>
                                )}
                              </td>
                              <td className="audit-cell-user">
                                {act.user_name || (isArrival ? 'System (Webhook)' : isAssignment ? 'Lead Routing' : 'Admin')}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="lead-modal-footer lead-properties-footer">
                <div className="lead-properties-footer-left">
                  <div className="lead-footer-segmented-toggle">
                    <button
                      type="button"
                      className={`lead-footer-toggle-btn ${leadDetailTab === 'details' ? 'active' : ''}`}
                      onClick={() => setLeadDetailTab('details')}
                    >
                      Properties
                    </button>
                    <button
                      type="button"
                      className={`lead-footer-toggle-btn ${leadDetailTab === 'activity' ? 'active' : ''}`}
                      onClick={() => setLeadDetailTab('activity')}
                    >
                      <span>Activity</span>
                      {leadActivities.length > 0 && (
                        <span className="lead-footer-toggle-badge">{leadActivities.length}</span>
                      )}
                    </button>
                  </div>
                  {filterType === 'followups' ? (
                    selectedLeadFollowUp && canDeleteFollowUp(currentUser, selectedLeadFollowUp, selectedLead) && (
                      <button
                        type="button"
                        className="lead-detail-delete-btn"
                        onClick={() =>
                          setFollowUpToDelete({
                            lead: selectedLead,
                            followUp: selectedLeadFollowUp
                          })
                        }
                        title="Remove follow-up"
                      >
                        <Trash2 size={13} strokeWidth={2} />
                        <span>Delete Follow-up</span>
                      </button>
                    )
                  ) : (
                    canDeleteLead && (
                      <button
                        type="button"
                        className="lead-detail-delete-btn"
                        onClick={() => setLeadToDelete(selectedLead)}
                        title="Delete lead permanently"
                      >
                        <Trash2 size={13} strokeWidth={2} />
                        <span>Delete Lead</span>
                      </button>
                    )
                  )}
                </div>
                <button
                  type="button"
                  className="lead-modal-submit-btn"
                  onClick={() => closeDetailModal()}
                >
                  Done
                </button>
              </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )}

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
                  <Trash2 size={16} strokeWidth={2} style={{ color: '#dc2626' }} />
                  <span>Delete Lead</span>
                </div>
                <p className="lead-delete-confirm-desc">
                  Are you sure you want to delete <strong>{leadToDelete.name || 'this lead'}</strong>? This action cannot be undone.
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
                  <Trash2 size={16} strokeWidth={2} style={{ color: '#dc2626' }} />
                  <span>Delete Follow-up</span>
                </div>
                <p className="lead-delete-confirm-desc">
                  Are you sure you want to remove the follow-up for <strong>{followUpToDelete.lead?.name || 'this lead'}</strong>?
                </p>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '6px' }}>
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
          lead={followUpTargetLead || selectedLead}
          availableLeads={leads}
          currentUser={currentUser}
          onSuccess={() => {
            fetchFollowUps().then(setFollowUps);
          }}
        />

        {/* Reschedule Follow-up Modal */}
        {rescheduleTarget && (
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
                <div>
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
                  className="lead-properties-seamless-close-btn"
                  onClick={() => !isSubmittingReschedule && setRescheduleTarget(null)}
                  aria-label="Close"
                >
                  <X size={18} strokeWidth={2} />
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
          </div>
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
                            <span style={{ color: '#64748b' }}>Unassigned</span>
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
                <h2 className="lead-modal-title" style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: '8px' }}>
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
              <div className="lead-modal-body" style={{ fontSize: '13.5px', color: '#475569', lineHeight: 1.5, padding: '16px 20px' }}>
                Are you sure you want to permanently delete <strong>{selectedLeadIds.size}</strong> selected {selectedLeadIds.size === 1 ? 'lead' : 'leads'}? This action cannot be undone and will remove all associated logs and history.
              </div>
              <div className="lead-modal-footer" style={{ padding: '14px 20px', borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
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
}
