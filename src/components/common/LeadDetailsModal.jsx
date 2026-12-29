import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Phone,
  Mail,
  Trash2,
  AlertCircle,
  MapPin,
  Check,
  Copy,
  Clock,
  Ghost,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Video,
  ChevronDown
} from 'lucide-react';
import LeadInlineAiPrep from '../LeadInlineAiPrep';
import CustomSelect from './CustomSelect';
import CustomDateTimePicker from './CustomDateTimePicker';
import { supabase } from '../../lib/supabase';
import { getActiveCompanyId } from '../../lib/tenant';
import { hasPermission, canDeleteFollowUp } from '../../lib/permissions';
import { getLeadReassignmentChain } from '../../lib/leadReassignment';
import { archiveLeadsToRecycleBin } from '../../lib/recycleBin';
import { recordActivity, fetchLeadActivities } from '../../lib/activities';
import {
  fetchFollowUps,
  getStoredFollowUps,
  getFollowUpUrgency,
  formatFollowUpTime,
  formatFollowUpLateLabel,
  createFollowUp
} from '../../lib/followups';
import {
  getPipelineFields,
  getLeadFieldValue,
  resolveLeadEmail,
  resolveLeadPhone
} from '../../lib/pipelineFields';
import {
  isEmailAliasKey,
  isPhoneAliasKey,
  normalizeEmailCompare,
  normalizeFieldKey,
  normalizePhoneCompare
} from '../../../supabase/functions/_shared/leadFieldParser.ts';
import { fetchMessageTemplates } from '../../lib/messageTemplates';
import {
  doesPipelineTrackRevenue,
  fetchLeadValueHistory,
  formatMoney,
  getLeadIncentiveRate,
  isMissingRevenueSchemaError,
  isPipelineStageWon,
  resolveLeadOwnerUser
} from '../../lib/revenue';
import { getActiveCompany } from '../../lib/tenant';
import '../../styles/leads.css';

const fillTemplateText = (text, lead) => {
  if (!text) return '';
  return text
    .replace(/\{\{name\}\}/gi, lead?.name || '')
    .replace(/\{\{phone\}\}/gi, lead?.phone || '')
    .replace(/\{\{email\}\}/gi, lead?.email || '');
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
  if (/^\+\d{1,4}\s/.test(trimmed)) return trimmed;
  if (trimmed.startsWith('+91')) return `+91 ${trimmed.slice(3).trim()}`;
  const match = trimmed.match(/^(\+\d{1,3})(\d+)$/);
  if (match) return `${match[1]} ${match[2]}`;
  if (/^91\d{10}$/.test(trimmed)) return `+91 ${trimmed.slice(2)}`;
  return trimmed;
};

export default function LeadDetailsModal({
  isOpen,
  lead,
  onClose,
  currentUser,
  // Optional parent-provided data & handlers (from LeadsView); falls back to standalone fetching & DB updates when omitted (e.g. MessagesView)
  leads: externalLeads,
  pipelinesList: externalPipelinesList,
  columns: externalColumns,
  teamMembers: externalTeamMembers,
  followUps: externalFollowUps,
  selectedLeadFollowUp: externalSelectedLeadFollowUp,
  leadActivities: externalLeadActivities,
  isLoadingActivities: externalIsLoadingActivities,
  filterType = 'all',
  pipelineType = 'sales',
  detailBackdropRef: externalBackdropRef,
  detailModalRef: externalModalRef,
  morphHasOrigin = false,
  isDetailClosing = false,
  onUpdateStage,
  onAssignLead,
  onUpdateNotes,
  onUpdateCustomProperty,
  onRequestDeleteLead,
  onRequestDeleteFollowUp,
  onOpenRescheduleModal,
  onRefreshFollowUps,
  onLeadUpdated,
  onLeadDeleted,
  isTourDemo = false
}) {
  const internalBackdropRef = useRef(null);
  const internalModalRef = useRef(null);
  const detailBackdropRef = externalBackdropRef || internalBackdropRef;
  const detailModalRef = externalModalRef || internalModalRef;
  const prevModalHeightRef = useRef(null);

  const [localLead, setLocalLead] = useState(lead || null);
  const [leadDetailTab, setLeadDetailTab] = useState('details');
  const [copiedField, setCopiedField] = useState(null);

  // Standalone data states (used when parent doesn't pass full pipelines/users/activities/followups)
  const [fetchedPipelines, setFetchedPipelines] = useState([]);
  const [fetchedTeamMembers, setFetchedTeamMembers] = useState([]);
  const [fetchedFollowUps, setFetchedFollowUps] = useState(() => getStoredFollowUps());
  const [fetchedActivities, setFetchedActivities] = useState([]);
  const [fetchedLoadingActivities, setFetchedLoadingActivities] = useState(false);
  const [standaloneLeadToDelete, setStandaloneLeadToDelete] = useState(null);

  // Deal value, closed revenue & immutable audit trail state
  const [dealValueDraft, setDealValueDraft] = useState('');
  const [closedValueDraft, setClosedValueDraft] = useState('');
  const [closedValueReason, setClosedValueReason] = useState('');
  const [savingValueField, setSavingValueField] = useState(null);
  const [valueSaveNotice, setValueSaveNotice] = useState('');
  const [valueSaveError, setValueSaveError] = useState('');
  const [valueHistory, setValueHistory] = useState([]);
  const [loadingValueHistory, setLoadingValueHistory] = useState(false);
  const activeCurrency = getActiveCompany()?.currency || 'INR';

  // Inline modes (Follow-up, Meet, AI Call Prep)
  const [isInlineFollowUpOpen, setIsInlineFollowUpOpen] = useState(false);
  const [inlineFollowUpTitle, setInlineFollowUpTitle] = useState('');
  const [inlineFollowUpDue, setInlineFollowUpDue] = useState('');
  const [inlineFollowUpDesc, setInlineFollowUpDesc] = useState('');
  const [inlineFollowUpError, setInlineFollowUpError] = useState('');
  const [isSubmittingInlineFollowUp, setIsSubmittingInlineFollowUp] = useState(false);

  const [isInlineMeetOpen, setIsInlineMeetOpen] = useState(false);
  const [inlineMeetTitle, setInlineMeetTitle] = useState('');
  const [inlineMeetDue, setInlineMeetDue] = useState('');
  const [inlineMeetDuration, setInlineMeetDuration] = useState(30);
  const [inlineMeetNotes, setInlineMeetNotes] = useState('');
  const [inlineMeetSaveFollowUp, setInlineMeetSaveFollowUp] = useState(true);
  const [inlineMeetError, setInlineMeetError] = useState('');
  const [isSubmittingInlineMeet, setIsSubmittingInlineMeet] = useState(false);

  const [isInlineAiPrepOpen, setIsInlineAiPrepOpen] = useState(false);
  const [openChannelMenu, setOpenChannelMenu] = useState(null);
  const [channelMenuPos, setChannelMenuPos] = useState(null);
  const [userTemplates, setUserTemplates] = useState([]);
  const channelMenuRef = useRef(null);

  const toggleChannelMenu = (menu, event) => {
    if (openChannelMenu === menu) {
      setOpenChannelMenu(null);
      setChannelMenuPos(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = Math.min(240, Math.max(180, window.innerWidth - 16));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
    const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 180));
    setChannelMenuPos({ top, left, width: menuWidth });
    setOpenChannelMenu(menu);
  };

  useEffect(() => {
    if (!isOpen || isTourDemo) {
      if (!isOpen) {
        setOpenChannelMenu(null);
        setChannelMenuPos(null);
      }
      return;
    }
    const userId = currentUser?.id;
    const companyId = currentUser?.company_id || currentUser?.companyId || getActiveCompanyId();
    if (!userId || !companyId) return;
    let active = true;
    fetchMessageTemplates(userId, companyId)
      .then((rows) => {
        if (active) setUserTemplates(rows || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, currentUser?.id, currentUser?.company_id, currentUser?.companyId]);

  useEffect(() => {
    if (!openChannelMenu) return;
    const handleOutside = (e) => {
      if (channelMenuRef.current && channelMenuRef.current.contains(e.target)) return;
      if (e.target instanceof Element && e.target.closest('.lead-channel-dropdown')) return;
      setOpenChannelMenu(null);
      setChannelMenuPos(null);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openChannelMenu]);

  const whatsappTemplates = useMemo(
    () => userTemplates.filter((t) => t.channel === 'whatsapp'),
    [userTemplates]
  );
  const emailTemplates = useMemo(
    () => userTemplates.filter((t) => t.channel === 'email'),
    [userTemplates]
  );

  const isMobileScreen = typeof window !== 'undefined' && window.innerWidth <= 768;
  const activeCompanyId = getActiveCompanyId();

  useEffect(() => {
    setLocalLead(lead || null);
    setDealValueDraft(
      lead?.deal_value !== null && lead?.deal_value !== undefined && Number(lead.deal_value) > 0
        ? String(lead.deal_value)
        : ''
    );
    setClosedValueDraft(
      lead?.closed_value !== null && lead?.closed_value !== undefined
        ? String(lead.closed_value)
        : ''
    );
    setClosedValueReason('');
    setValueSaveNotice('');
    setValueSaveError('');
  }, [lead]);

  useEffect(() => {
    if (!isOpen || !localLead?.id || isTourDemo) {
      setValueHistory([]);
      return;
    }
    let active = true;
    setLoadingValueHistory(true);
    fetchLeadValueHistory(localLead.id)
      .then((rows) => {
        if (active) setValueHistory(rows);
      })
      .finally(() => {
        if (active) setLoadingValueHistory(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, localLead?.id, leadDetailTab]);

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
    setLeadDetailTab('details');
    setStandaloneLeadToDelete(null);
    prevModalHeightRef.current = null;
  }, [isOpen, lead?.id]);

  // Escape key dismissal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (standaloneLeadToDelete) {
          setStandaloneLeadToDelete(null);
          return;
        }
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, standaloneLeadToDelete, onClose]);

  // Fetch full pipelines, crm_users, and followUps when rendered standalone (e.g. from MessagesView)
  useEffect(() => {
    if (!isOpen || !activeCompanyId || isTourDemo) return;
    let mounted = true;

    const hasFullExternalPipelines =
      Array.isArray(externalPipelinesList) &&
      externalPipelinesList.length > 0 &&
      Array.isArray(externalPipelinesList[0]?.stages);

    if (!hasFullExternalPipelines) {
      supabase
        .from('pipelines')
        .select('*')
        .eq('company_id', activeCompanyId)
        .then(({ data }) => {
          if (mounted && Array.isArray(data)) setFetchedPipelines(data);
        });
    }

    if (!Array.isArray(externalTeamMembers)) {
      supabase
        .from('crm_users')
        .select('id, name, email, role')
        .eq('company_id', activeCompanyId)
        .order('name', { ascending: true })
        .then(({ data }) => {
          if (mounted && Array.isArray(data)) setFetchedTeamMembers(data);
        });
    }

    if (!Array.isArray(externalFollowUps)) {
      fetchFollowUps().then((data) => {
        if (mounted && Array.isArray(data)) setFetchedFollowUps(data);
      });
    }

    return () => {
      mounted = false;
    };
  }, [isOpen, activeCompanyId, externalPipelinesList, externalTeamMembers, externalFollowUps]);

  // Fetch activities when rendered standalone
  useEffect(() => {
    if (!isOpen || !localLead || isTourDemo || Array.isArray(externalLeadActivities)) return;
    let mounted = true;
    setFetchedLoadingActivities(true);
    fetchLeadActivities(localLead)
      .then((acts) => {
        if (mounted) setFetchedActivities(Array.isArray(acts) ? acts : []);
      })
      .finally(() => {
        if (mounted) setFetchedLoadingActivities(false);
      });
    return () => {
      mounted = false;
    };
  }, [isOpen, localLead?.id, externalLeadActivities]);

  const pipelinesList = useMemo(() => {
    if (
      Array.isArray(externalPipelinesList) &&
      externalPipelinesList.length > 0 &&
      Array.isArray(externalPipelinesList[0]?.stages)
    ) {
      return externalPipelinesList;
    }
    return fetchedPipelines;
  }, [externalPipelinesList, fetchedPipelines]);

  const teamMembers = Array.isArray(externalTeamMembers) ? externalTeamMembers : fetchedTeamMembers;
  const followUps = Array.isArray(externalFollowUps) ? externalFollowUps : fetchedFollowUps;
  const leadActivities = Array.isArray(externalLeadActivities) ? externalLeadActivities : fetchedActivities;
  const isLoadingActivities =
    typeof externalIsLoadingActivities === 'boolean' ? externalIsLoadingActivities : fetchedLoadingActivities;

  const activePipeline = useMemo(() => {
    if (!pipelinesList || pipelinesList.length === 0) return null;
    if (localLead?.pipeline_id) {
      const matched = pipelinesList.find((p) => p.id === localLead.pipeline_id);
      if (matched) return matched;
    }
    return pipelinesList.find((p) => p.is_default) || pipelinesList[0];
  }, [pipelinesList, localLead?.pipeline_id]);

  const columns = useMemo(() => {
    if (Array.isArray(externalColumns) && externalColumns.length > 0) return externalColumns;
    if (activePipeline?.stages && Array.isArray(activePipeline.stages)) {
      return [...activePipeline.stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    return [];
  }, [externalColumns, activePipeline]);

  const activePipelineFields = useMemo(() => {
    return getPipelineFields(activePipeline, activePipeline?.pipeline_type || pipelineType);
  }, [activePipeline, pipelineType]);

  const selectedLeadFollowUp = useMemo(() => {
    if (externalSelectedLeadFollowUp !== undefined) return externalSelectedLeadFollowUp;
    if (!localLead) return null;
    const matches = followUps.filter((f) => f.lead_id && localLead.id && f.lead_id === localLead.id);
    if (matches.length === 0) return null;
    const pending = matches.find((f) => f.status !== 'completed');
    return pending || matches[0];
  }, [externalSelectedLeadFollowUp, followUps, localLead]);

  const isAdmin = currentUser?.role === 'admin' || hasPermission(currentUser, 'leads', 'assign');
  const canEditLead = currentUser?.role === 'admin' || hasPermission(currentUser, 'leads', 'edit');
  const canEditClosedValue = currentUser?.role === 'admin' || hasPermission(currentUser, 'leads', 'edit_closed_value');
  const canDeleteLead = currentUser?.role === 'admin' || hasPermission(currentUser, 'leads', 'delete');

  const handleSaveDealValue = async () => {
    if (!selectedLead?.id || !canEditLead) return;
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    const numVal = Math.max(0, Number(dealValueDraft) || 0);
    setSavingValueField('deal_value');
    setValueSaveError('');
    setValueSaveNotice('');
    try {
      const { error } = await supabase
        .from('leads')
        .update({ deal_value: numVal })
        .eq('id', selectedLead.id)
        .eq('company_id', companyId);
      if (error) {
        setValueSaveError(
          isMissingRevenueSchemaError(error)
            ? 'Run the deal value SQL migration in Supabase to save deal values.'
            : error.message || 'Could not update deal value.'
        );
        return;
      }
      const updated = { ...selectedLead, deal_value: numVal };
      setLocalLead(updated);
      onLeadUpdated?.(updated);
      setValueSaveNotice('Expected value saved');
      fetchLeadValueHistory(selectedLead.id).then(setValueHistory);
      setTimeout(() => setValueSaveNotice(''), 2000);
    } finally {
      setSavingValueField(null);
    }
  };

  const handleSaveClosedValue = async () => {
    if (!selectedLead?.id || !canEditClosedValue) return;
    const companyId = getActiveCompanyId();
    if (!companyId) return;
    const numVal = Math.max(0, Number(closedValueDraft) || 0);
    setSavingValueField('closed_value');
    setValueSaveError('');
    setValueSaveNotice('');
    try {
      let rpcRes = await supabase.rpc('update_lead_closed_value', {
        p_lead_id: selectedLead.id,
        p_closed_value: numVal,
        p_reason: closedValueReason.trim() || null
      });
      if (rpcRes.error && isMissingRevenueSchemaError(rpcRes.error)) {
        const directRes = await supabase
          .from('leads')
          .update({ closed_value: numVal })
          .eq('id', selectedLead.id)
          .eq('company_id', companyId);
        if (directRes.error) {
          setValueSaveError(directRes.error.message || 'Could not update closed value.');
          return;
        }
      } else if (rpcRes.error) {
        setValueSaveError(rpcRes.error.message || 'Could not update closed value.');
        return;
      }

      const updated = { ...selectedLead, closed_value: numVal };
      setLocalLead(updated);
      onLeadUpdated?.(updated);
      setClosedValueReason('');
      setValueSaveNotice('Closed value updated & logged');
      fetchLeadValueHistory(selectedLead.id).then(setValueHistory);
      setTimeout(() => setValueSaveNotice(''), 2200);
    } finally {
      setSavingValueField(null);
    }
  };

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
      setLeadDetailTab('details');
    }
    setIsInlineFollowUpOpen(nextOpen);
    setInlineFollowUpError('');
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
      setInlineMeetTitle(`Google Meet — ${localLead?.name || 'Lead'}`);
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
  }, [isInlineFollowUpOpen, isInlineMeetOpen, isInlineAiPrepOpen, isMobileScreen, detailModalRef]);

  if (!isOpen) return null;
  const activeLead = localLead && localLead.id === lead?.id ? localLead : lead;
  if (!activeLead) return null;

  const selectedLead = activeLead;

  const copyToClipboard = (val, fieldName) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 1600);
  };

  const handleUpdateLeadStage = async (leadId, newStage) => {
    if (onUpdateStage) {
      onUpdateStage(leadId, newStage);
      setLocalLead((prev) => (prev ? { ...prev, stage: newStage } : prev));
      return;
    }
    const prevStage = selectedLead.stage;
    if (prevStage === newStage) return;
    const updated = { ...selectedLead, stage: newStage };
    setLocalLead(updated);
    onLeadUpdated?.(updated);

    recordActivity({
      type: 'stage_change',
      leadId,
      leadName: selectedLead.name,
      fromStage: prevStage,
      toStage: newStage,
      assignedTo: selectedLead.assigned_to || selectedLead.assignedTo,
      userName: currentUser?.name
    });

    if (activeCompanyId) {
      await supabase
        .from('leads')
        .update({ stage: newStage })
        .eq('id', leadId)
        .eq('company_id', activeCompanyId);
    }
  };

  const handleAssignLead = async (leadId, assigneeName) => {
    if (onAssignLead) {
      onAssignLead(leadId, assigneeName);
      setLocalLead((prev) => (prev ? { ...prev, assigned_to: assigneeName } : prev));
      return;
    }
    const targetVal = assigneeName === 'unassigned' ? 'unassigned' : assigneeName;
    const prevAssignee = selectedLead.assigned_to || selectedLead.assignedTo;
    const updated = { ...selectedLead, assigned_to: targetVal };
    setLocalLead(updated);
    onLeadUpdated?.(updated);

    if (prevAssignee !== targetVal) {
      recordActivity({
        type: 'assignment',
        leadId,
        leadName: selectedLead.name,
        assignedTo: targetVal,
        userName: currentUser?.name
      });
    }

    if (activeCompanyId) {
      await supabase
        .from('leads')
        .update({ assigned_to: targetVal })
        .eq('id', leadId)
        .eq('company_id', activeCompanyId);
    }
  };

  const handleUpdateLeadNotes = async (leadId, notes) => {
    if (onUpdateNotes) {
      onUpdateNotes(leadId, notes);
      setLocalLead((prev) => (prev ? { ...prev, notes } : prev));
      return;
    }
    const updated = { ...selectedLead, notes };
    setLocalLead(updated);
    onLeadUpdated?.(updated);
    if (activeCompanyId) {
      await supabase
        .from('leads')
        .update({ notes })
        .eq('id', leadId)
        .eq('company_id', activeCompanyId);
    }
  };

  const handleUpdateCustomProperty = async (leadId, fieldKey, val) => {
    if (onUpdateCustomProperty) {
      onUpdateCustomProperty(leadId, fieldKey, val);
      const updatedCF = { ...(selectedLead.custom_fields || {}), [fieldKey]: val };
      const payload = fieldKey === 'city' ? { city: val, custom_fields: updatedCF } : { custom_fields: updatedCF };
      setLocalLead((prev) => (prev ? { ...prev, ...payload } : prev));
      return;
    }
    const updatedCF = { ...(selectedLead.custom_fields || {}), [fieldKey]: val };
    const payload = fieldKey === 'city' ? { city: val, custom_fields: updatedCF } : { custom_fields: updatedCF };
    const updated = { ...selectedLead, ...payload };
    setLocalLead(updated);
    onLeadUpdated?.(updated);
    if (activeCompanyId) {
      await supabase
        .from('leads')
        .update(payload)
        .eq('id', leadId)
        .eq('company_id', activeCompanyId);
    }
  };

  const refreshFollowUpsHelper = async () => {
    if (onRefreshFollowUps) {
      onRefreshFollowUps();
    } else {
      const updated = await fetchFollowUps();
      setFetchedFollowUps(updated);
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
      await refreshFollowUpsHelper();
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
        await refreshFollowUpsHelper();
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

  const handleStandaloneDeleteConfirmed = async () => {
    if (!standaloneLeadToDelete) return;
    const targetLead = standaloneLeadToDelete;
    const targetId = targetLead.id;
    setStandaloneLeadToDelete(null);
    if (activeCompanyId) {
      await archiveLeadsToRecycleBin({
        leads: [targetLead],
        companyId: activeCompanyId,
        currentUser
      });
      await supabase.from('leads').delete().eq('id', targetId).eq('company_id', activeCompanyId);
    }
    onLeadDeleted?.(targetId);
    onClose?.();
  };

  return (
    <>
      {createPortal(
        <div
          ref={detailBackdropRef}
          className={`lead-modal-backdrop lead-properties-backdrop ${isDetailClosing ? 'is-morph-closing' : ''}`}
          onClick={() => onClose?.()}
        >
          <div
            ref={detailModalRef}
            data-tour="leads-detail-modal"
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
                    <div className="lead-properties-header-actions" ref={channelMenuRef}>
                      {selectedLead.phone && (
                        whatsappTemplates.length > 0 ? (
                          <div style={{ position: 'relative' }}>
                            <button
                              type="button"
                              className="lead-prop-action-btn"
                              onClick={(e) => toggleChannelMenu('whatsapp', e)}
                              title="Open in WhatsApp"
                              aria-label="Open in WhatsApp"
                            >
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
                                <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
                              </svg>
                              <span>WhatsApp</span>
                              <ChevronDown size={13} />
                            </button>
                            {openChannelMenu === 'whatsapp' && channelMenuPos && createPortal(
                              <div
                                className="lead-channel-dropdown"
                                style={{
                                  position: 'fixed',
                                  top: channelMenuPos.top,
                                  left: channelMenuPos.left,
                                  width: channelMenuPos.width,
                                  maxHeight: `calc(100dvh - ${channelMenuPos.top + 16}px)`,
                                  overflowY: 'auto',
                                  background: 'var(--surface-elevated)',
                                  border: '1px solid var(--border-default)',
                                  borderRadius: 10,
                                  boxShadow: 'var(--shadow-popover-menu)',
                                  padding: 4,
                                  zIndex: 2000
                                }}
                              >
                                {whatsappTemplates.map((tpl) => {
                                  const phone = selectedLead.phone.replace(/[^0-9]/g, '');
                                  const text = encodeURIComponent(fillTemplateText(tpl.body, selectedLead));
                                  return (
                                    <a
                                      key={tpl.id}
                                      href={`https://wa.me/${phone}?text=${text}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="template-dropdown-item"
                                      onClick={() => {
                                        setOpenChannelMenu(null);
                                        setChannelMenuPos(null);
                                      }}
                                      style={{
                                        display: 'block',
                                        padding: '8px 10px',
                                        borderRadius: 7,
                                        fontSize: 13,
                                        color: 'var(--ink-primary)',
                                        textDecoration: 'none',
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis'
                                      }}
                                    >
                                      {tpl.name}
                                    </a>
                                  );
                                })}
                                <div style={{ height: 1, background: 'var(--border-default)', margin: '4px 0' }} />
                                <a
                                  href={`https://wa.me/${selectedLead.phone.replace(/[^0-9]/g, '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="template-dropdown-item"
                                  onClick={() => {
                                    setOpenChannelMenu(null);
                                    setChannelMenuPos(null);
                                  }}
                                  style={{
                                    display: 'block',
                                    padding: '8px 10px',
                                    borderRadius: 7,
                                    fontSize: 13,
                                    color: 'var(--ink-primary)',
                                    textDecoration: 'none'
                                  }}
                                >
                                  Fresh Chat
                                </a>
                              </div>,
                              document.body
                            )}
                          </div>
                        ) : (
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
                        )
                      )}
                      {selectedLead.email && (
                        emailTemplates.length > 0 ? (
                          <div style={{ position: 'relative' }}>
                            <button
                              type="button"
                              className="lead-prop-action-btn"
                              onClick={(e) => toggleChannelMenu('email', e)}
                              title="Compose in Gmail"
                              aria-label="Compose in Gmail"
                            >
                              <Mail size={15} strokeWidth={1.85} />
                              <span>Email</span>
                              <ChevronDown size={13} />
                            </button>
                            {openChannelMenu === 'email' && channelMenuPos && createPortal(
                              <div
                                className="lead-channel-dropdown"
                                style={{
                                  position: 'fixed',
                                  top: channelMenuPos.top,
                                  left: channelMenuPos.left,
                                  width: channelMenuPos.width,
                                  maxHeight: `calc(100dvh - ${channelMenuPos.top + 16}px)`,
                                  overflowY: 'auto',
                                  background: 'var(--surface-elevated)',
                                  border: '1px solid var(--border-default)',
                                  borderRadius: 10,
                                  boxShadow: 'var(--shadow-popover-menu)',
                                  padding: 4,
                                  zIndex: 2000
                                }}
                              >
                                {emailTemplates.map((tpl) => {
                                  const to = encodeURIComponent(selectedLead.email.trim());
                                  const su = encodeURIComponent(fillTemplateText(tpl.subject, selectedLead));
                                  const body = encodeURIComponent(fillTemplateText(tpl.body, selectedLead));
                                  return (
                                    <a
                                      key={tpl.id}
                                      href={`https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${su}&body=${body}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="template-dropdown-item"
                                      onClick={() => {
                                        setOpenChannelMenu(null);
                                        setChannelMenuPos(null);
                                      }}
                                      style={{
                                        display: 'block',
                                        padding: '8px 10px',
                                        borderRadius: 7,
                                        fontSize: 13,
                                        color: 'var(--ink-primary)',
                                        textDecoration: 'none',
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis'
                                      }}
                                    >
                                      {tpl.name}
                                    </a>
                                  );
                                })}
                                <div style={{ height: 1, background: 'var(--border-default)', margin: '4px 0' }} />
                                <a
                                  href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(selectedLead.email.trim())}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="template-dropdown-item"
                                  onClick={() => {
                                    setOpenChannelMenu(null);
                                    setChannelMenuPos(null);
                                  }}
                                  style={{
                                    display: 'block',
                                    padding: '8px 10px',
                                    borderRadius: 7,
                                    fontSize: 13,
                                    color: 'var(--ink-primary)',
                                    textDecoration: 'none'
                                  }}
                                >
                                  Fresh Email
                                </a>
                              </div>,
                              document.body
                            )}
                          </div>
                        ) : (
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
                        )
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
                    onClick={() => onClose?.()}
                    aria-label="Close"
                    title="Close"
                  >
                    <X size={18} strokeWidth={2} />
                  </button>
                </div>
              </div>
            </div>

            {/* Morphing Modal Body: Schedule Follow-up vs Google Meet vs AI Call Prep vs Properties vs Activity Timeline */}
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
                            <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                              Active follow-up already exists: <strong style={{ color: 'var(--ink-primary)' }}>{selectedLeadFollowUp.title}</strong>
                            </span>
                          ) : (
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--ink-body)', cursor: 'pointer' }}>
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
                leads={Array.isArray(externalLeads) ? externalLeads : [selectedLead]}
                pipelinesList={pipelinesList}
                usersList={teamMembers}
                activities={leadActivities}
                followUps={followUps}
                currentUser={currentUser}
                onBack={() => switchDetailAiPrepMode(false)}
                onClose={() => onClose?.()}
                onRefreshFollowUps={refreshFollowUpsHelper}
              />
            ) : (
              <>
                {leadDetailTab === 'details' ? (
                  <div className="lead-properties-body lead-morph-view">
                    {(() => {
                      const { chain } = getLeadReassignmentChain(selectedLead);
                      if (chain.length === 0) return null;
                      return (
                        <div className="lead-detail-reassigned-stack">
                          {chain.map((entry, idx) => (
                            <div
                              key={`${entry.from_name}-${entry.reassigned_at || idx}`}
                              className="lead-detail-reassigned-bar"
                            >
                              <div className="lead-card-reassigned-content">
                                <ArrowDownLeft size={13} strokeWidth={2.2} className="lead-card-reassigned-icon" />
                                <span className="lead-card-reassigned-title">{entry.from_name}</span>
                              </div>
                              {entry.reassigned_at && (
                                <span className="lead-card-reassigned-date">
                                  {formatDate(entry.reassigned_at)}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    })()}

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
                              {selectedLeadFollowUp.status !== 'completed' && onOpenRescheduleModal && (
                                <button
                                  type="button"
                                  className="lead-modal-reschedule-btn"
                                  onClick={() => onOpenRescheduleModal(selectedLeadFollowUp, selectedLead)}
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

                    {/* Deal Value & Closed Revenue Panel (revenue-tracked pipelines) */}
                    {doesPipelineTrackRevenue(activePipeline) && (() => {
                      const isWonLead = isPipelineStageWon(activePipeline, selectedLead.stage);
                      const ownerUser = resolveLeadOwnerUser(selectedLead, teamMembers);
                      const effRate = getLeadIncentiveRate(selectedLead, ownerUser);
                      const estIncentive =
                        isWonLead && selectedLead.closed_value !== null && selectedLead.closed_value !== undefined
                          ? (Number(selectedLead.closed_value) * effRate) / 100
                          : 0;
                      return (
                        <div className="lead-admin-panel">
                          <div className="lead-admin-panel-head">
                            <span className="lead-admin-panel-title">Deal Value &amp; Revenue</span>
                            {valueSaveNotice && (
                              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--status-success-text-green)' }}>
                                {valueSaveNotice}
                              </span>
                            )}
                          </div>
                          <div className="lead-admin-rows">
                            <div className="lead-admin-row">
                              <div className="lead-admin-field">Expected Value</div>
                              <div className="lead-admin-val" style={{ justifyContent: 'space-between', gap: 8 }}>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={dealValueDraft}
                                  disabled={!canEditLead || savingValueField === 'deal_value'}
                                  placeholder="0"
                                  onChange={(e) => setDealValueDraft(e.target.value)}
                                  style={{
                                    flex: 1,
                                    minWidth: 0,
                                    height: 30,
                                    padding: '0 8px',
                                    borderRadius: 6,
                                    border: '1px solid var(--border-strong)',
                                    fontSize: 13,
                                    color: 'var(--ink-primary)',
                                    background: canEditLead ? 'var(--surface-input)' : 'var(--surface-subtle)'
                                  }}
                                />
                                {canEditLead && (
                                  <button
                                    type="button"
                                    className="lead-modal-reschedule-btn"
                                    disabled={savingValueField === 'deal_value'}
                                    onClick={handleSaveDealValue}
                                  >
                                    {savingValueField === 'deal_value' ? 'Saving...' : 'Save'}
                                  </button>
                                )}
                              </div>
                            </div>

                            {isWonLead && (
                              <>
                                <div className="lead-admin-row">
                                  <div className="lead-admin-field">Closed Won Value</div>
                                  <div className="lead-admin-val" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, paddingTop: 8, paddingBottom: 8 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                      <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={closedValueDraft}
                                        disabled={!canEditClosedValue || savingValueField === 'closed_value'}
                                        placeholder="0"
                                        onChange={(e) => setClosedValueDraft(e.target.value)}
                                        style={{
                                          flex: 1,
                                          minWidth: 0,
                                          height: 30,
                                          padding: '0 8px',
                                          borderRadius: 6,
                                          border: '1px solid var(--border-strong)',
                                          fontSize: 13,
                                          fontWeight: 600,
                                          color: 'var(--ink-primary)',
                                          background: canEditClosedValue ? 'var(--surface-input)' : 'var(--surface-subtle)'
                                        }}
                                      />
                                      {canEditClosedValue && (
                                        <button
                                          type="button"
                                          className="lead-modal-reschedule-btn"
                                          disabled={savingValueField === 'closed_value'}
                                          onClick={handleSaveClosedValue}
                                        >
                                          {savingValueField === 'closed_value' ? 'Saving...' : 'Update'}
                                        </button>
                                      )}
                                    </div>
                                    {canEditClosedValue ? (
                                      <input
                                        type="text"
                                        value={closedValueReason}
                                        onChange={(e) => setClosedValueReason(e.target.value)}
                                        placeholder="Optional reason for audit log (e.g. Discount approved)"
                                        style={{
                                          height: 28,
                                          padding: '0 8px',
                                          borderRadius: 6,
                                          border: '1px solid var(--border-default)',
                                          fontSize: 12,
                                          color: 'var(--ink-body)',
                                          background: 'var(--surface-elevated)'
                                        }}
                                      />
                                    ) : (
                                      <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                                        Locked after win · Requires Edit Won Value permission
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="lead-admin-row">
                                  <div className="lead-admin-field">Incentive Snapshot</div>
                                  <div className="lead-admin-val" style={{ justifyContent: 'space-between', fontSize: 12.5 }}>
                                    <span style={{ color: 'var(--ink-secondary)' }}>
                                      {ownerUser?.name || 'Owner'} · <strong>{effRate}%</strong>
                                    </span>
                                    <span style={{ fontWeight: 600, color: 'var(--status-success-text-green)' }}>
                                      {formatMoney(estIncentive, activeCurrency)}
                                    </span>
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                          {valueSaveError && (
                            <div style={{ padding: '6px 14px 10px', fontSize: 12, color: 'var(--status-danger-text-strong)' }}>
                              {valueSaveError}
                            </div>
                          )}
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
                                  <span style={{ color: 'var(--status-yellow-star)' }}>★</span>
                                  <span style={{ fontWeight: 600, color: 'var(--ink-heading)' }}>{selectedLead.custom_fields.rating}</span>
                                  {selectedLead.custom_fields.review_count && (
                                    <span style={{ color: 'var(--ink-muted-gray)' }}>({selectedLead.custom_fields.review_count} reviews)</span>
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

                        {(() => {
                          const phoneFieldDef = activePipelineFields.find((f) => f.key === 'phone');
                          const resolvedPhone = resolveLeadPhone(selectedLead, phoneFieldDef?.mapped_question);
                          const emailFieldDef = activePipelineFields.find((f) => f.key === 'email');
                          const resolvedEmail = resolveLeadEmail(selectedLead, emailFieldDef?.mapped_question);
                          return (
                            <>
                              <div className="lead-admin-row">
                                <div className="lead-admin-field">Phone Number</div>
                                <div className="lead-admin-val">
                                  <div className="lead-prop-copy-wrap">
                                    <span className="lead-prop-tabular">{formatPhoneNumber(resolvedPhone) || '—'}</span>
                                    {resolvedPhone && (
                                      <div className="lead-prop-action-pair">
                                        <a
                                          href={`tel:${String(resolvedPhone).replace(/[^\d+]/g, '')}`}
                                          className="lead-prop-copy-btn"
                                          title="Call Phone"
                                          aria-label="Call Phone"
                                        >
                                          <Phone size={13} strokeWidth={1.85} />
                                        </a>
                                        <button
                                          type="button"
                                          className="lead-prop-copy-btn"
                                          onClick={() => copyToClipboard(resolvedPhone, 'phone')}
                                          title="Copy Phone"
                                        >
                                          {copiedField === 'phone' ? (
                                            <Check size={13} strokeWidth={2.2} className="copied-check" />
                                          ) : (
                                            <Copy size={13} strokeWidth={1.8} />
                                          )}
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="lead-admin-row">
                                <div className="lead-admin-field">Email Address</div>
                                <div className="lead-admin-val">
                                  <div className="lead-prop-copy-wrap">
                                    <span>{resolvedEmail || '—'}</span>
                                    {resolvedEmail && (
                                      <button
                                        type="button"
                                        className="lead-prop-copy-btn"
                                        onClick={() => copyToClipboard(resolvedEmail, 'email')}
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
                            </>
                          );
                        })()}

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

                      const SYSTEM_SUPPRESSED_KEYS = new Set([
                        'scraped_at',
                        'is_live_scraped',
                        'target_mode',
                        'requirement',
                        'location',
                        'source',
                        'domain',
                        'date',
                        'created_at',
                        'form_id',
                        'form_name',
                        'leadgen_id',
                        'assigned_to',
                        'assignedTo',
                        'stage',
                        'address',
                        'rating',
                        'review_count',
                        'category',
                        'google_maps_url',
                        'is_local_business',
                        'icp_score',
                        'icp_tier',
                        'icp_reasoning',
                        'ai_icebreaker',
                        'identified_pain_point',
                        'suggested_value_prop',
                        'engine',
                        'verified_email',
                        'mail_provider',
                        'phone_type',
                        'is_valid_email',
                        'source_domain',
                        'form_key',
                        'tracking_id',
                        'pixel_id',
                        'site_domain',
                        'page_url',
                        'submission_count',
                        'last_submitted_at',
                        'submissions_history',
                        'reassigned_meta',
                        'reassigned_history'
                      ]);

                      const cf = selectedLead.custom_fields || {};
                      const primaryEmailNorm = normalizeEmailCompare(
                        resolveLeadEmail(selectedLead, activePipelineFields.find((f) => f.key === 'email')?.mapped_question)
                      );
                      const primaryPhoneNorm = normalizePhoneCompare(
                        resolveLeadPhone(selectedLead, activePipelineFields.find((f) => f.key === 'phone')?.mapped_question)
                      );
                      const unmappedEntries = [];

                      for (const [k, v] of Object.entries(cf)) {
                        if (v === null || v === undefined || v === '') continue;
                        if (typeof v === 'object' && !Array.isArray(v)) continue;
                        if (definedKeys.has(k)) continue;
                        if (SYSTEM_SUPPRESSED_KEYS.has(k)) continue;
                        const cleanCustomKey = normalizeFieldKey(k);
                        if (isEmailAliasKey(cleanCustomKey) && primaryEmailNorm && normalizeEmailCompare(v) === primaryEmailNorm) continue;
                        if (isPhoneAliasKey(cleanCustomKey) && primaryPhoneNorm && normalizePhoneCompare(v) === primaryPhoneNorm) continue;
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
                              let displayAnswer = value;
                              if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
                                const dDate = formatDate(value);
                                const dTime = formatTime(value);
                                displayAnswer = dTime ? `${dDate} at ${dTime}` : dDate;
                              } else if (Array.isArray(value)) {
                                displayAnswer = value.join(', ');
                              } else if (typeof value === 'string' && key === 'discovery_source') {
                                displayAnswer = value.charAt(0).toUpperCase() + value.slice(1);
                              } else {
                                displayAnswer = String(value);
                              }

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
                                          color: 'var(--ink-heading)',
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
                                        className={`audit-pill ${
                                          isWhatsApp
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
                                            ? { background: 'var(--status-success-bg-green)', color: 'var(--status-success-text-green)' }
                                            : isEmail
                                              ? { background: 'var(--status-sky-bg)', color: 'var(--status-sky-text)' }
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
                                        <span className="audit-text-main" style={{ color: 'var(--status-success-text-dark)', fontWeight: 500 }}>
                                          {act.details || 'Automated WhatsApp template sent'}
                                        </span>
                                      )}
                                      {isEmail && (
                                        <span className="audit-text-main" style={{ color: 'var(--status-sky-text)', fontWeight: 500 }}>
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

                    {/* Value Audit History (from lead_value_history) */}
                    {(valueHistory.length > 0 || loadingValueHistory) && (
                      <div className="lead-admin-panel" style={{ marginTop: 14 }}>
                        <div className="lead-admin-panel-head">
                          <span className="lead-admin-panel-title">Value Change History</span>
                          <span className="lead-admin-panel-count">{valueHistory.length}</span>
                        </div>
                        <div className="lead-audit-table-wrap">
                          {loadingValueHistory ? (
                            <div className="lead-activity-tab-loading">
                              <Clock size={16} className="spinning" />
                              <span>Loading value history...</span>
                            </div>
                          ) : (
                            <table className="lead-audit-table">
                              <thead>
                                <tr>
                                  <th className="audit-col-time">Time</th>
                                  <th className="audit-col-event">Field</th>
                                  <th className="audit-col-details">Change</th>
                                  <th className="audit-col-user">Changed By</th>
                                </tr>
                              </thead>
                              <tbody>
                                {valueHistory.map((h) => (
                                  <tr key={h.id}>
                                    <td className="audit-cell-time">
                                      <div>{formatDate(h.created_at)}</div>
                                      <div style={{ fontSize: 11, color: 'var(--ink-subtle)' }}>{formatTime(h.created_at)}</div>
                                    </td>
                                    <td className="audit-cell-event" style={{ textTransform: 'capitalize' }}>
                                      {String(h.field || '').replace(/_/g, ' ')}
                                    </td>
                                    <td className="audit-cell-details">
                                      <span>
                                        {h.field === 'deal_value' || h.field === 'closed_value'
                                          ? `${formatMoney(Number(h.old_value) || 0, activeCurrency)} → ${formatMoney(Number(h.new_value) || 0, activeCurrency)}`
                                          : h.field === 'incentive_rate_snapshot'
                                            ? `${h.old_value ?? '—'}% → ${h.new_value ?? '—'}%`
                                            : `${h.old_value ?? '—'} → ${h.new_value ?? '—'}`}
                                      </span>
                                      {h.reason && (
                                        <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                                          Reason: {h.reason}
                                        </div>
                                      )}
                                    </td>
                                    <td className="audit-cell-user">{h.changed_by_name || 'System'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      </div>
                    )}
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
                      selectedLeadFollowUp && canDeleteFollowUp(currentUser, selectedLeadFollowUp, selectedLead) && onRequestDeleteFollowUp && (
                        <button
                          type="button"
                          className="lead-detail-delete-btn"
                          onClick={() =>
                            onRequestDeleteFollowUp({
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
                          onClick={() => {
                            if (onRequestDeleteLead) {
                              onRequestDeleteLead(selectedLead);
                            } else {
                              setStandaloneLeadToDelete(selectedLead);
                            }
                          }}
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
                    onClick={() => onClose?.()}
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

      {/* Standalone Delete Confirmation Modal (when onRequestDeleteLead is not provided by parent) */}
      {standaloneLeadToDelete && createPortal(
        <div className="lead-modal-backdrop" style={{ zIndex: 10050 }} onClick={() => setStandaloneLeadToDelete(null)}>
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
                Are you sure you want to delete <strong>{standaloneLeadToDelete.name || 'this lead'}</strong>? This action cannot be undone.
              </p>
            </div>
            <div className="lead-delete-confirm-footer">
              <button
                type="button"
                className="lead-modal-cancel-btn"
                onClick={() => setStandaloneLeadToDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="lead-delete-confirm-btn"
                onClick={handleStandaloneDeleteConfirmed}
              >
                <Trash2 size={13} strokeWidth={2} />
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
