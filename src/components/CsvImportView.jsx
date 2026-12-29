import { useState, useEffect, useRef, useMemo } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  GitBranch,
  ShieldCheck,
  ArrowRight,
  RotateCcw,
  Check,
  AlertCircle,
  Search,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId } from '../lib/tenant';
import { getPipelineFields } from '../lib/pipelineFields';
import { sendBulkAssignSummaryNotifications } from '../lib/leadReassignment';
import {
  cleanPhoneValue,
  filterRulesToActiveUsers,
  normalizeEmail,
  normalizePhone,
  resolveActiveAssignee
} from '../lib/metaFormImport';
import {
  isEmailAliasKey,
  isPhoneAliasKey,
  normalizeFieldKey
} from '../../supabase/functions/_shared/leadFieldParser.ts';
import CustomSelect from './common/CustomSelect';
import Skeleton from './common/Skeleton';
import '../styles/pipeline.css';
import '../styles/csvImport.css';

const DELIMITER_LABELS = {
  ',': 'Comma (CSV)',
  '\t': 'Tab (TSV)',
  ';': 'Semicolon',
  '|': 'Pipe'
};

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

export default function CsvImportView({ currentUser, onNavigate, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  // Steps: 'upload' -> 'map' -> 'preview' -> 'importing' -> 'result'
  const [step, setStep] = useState('upload');
  const [file, setFile] = useState(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const fileInputRef = useRef(null);

  // Raw parsed CSV
  const [csvHeaders, setCsvHeaders] = useState([]);
  const [csvRows, setCsvRows] = useState([]);
  const [detectedDelimiter, setDetectedDelimiter] = useState(',');

  // Field Mapping (System/Pipeline Field Key -> CSV Column Name)
  const [mapping, setMapping] = useState({});

  // Routing, Enrichment & Assignee options
  const [applyRouting, setApplyRouting] = useState(true);
  const [enrichDuplicates, setEnrichDuplicates] = useState(true);
  const [defaultAssignee, setDefaultAssignee] = useState('unassigned');
  const [usersList, setUsersList] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.usersList) ? tourDemoData.usersList : []
  );
  const [routingConfig, setRoutingConfig] = useState(null);
  const [pipelinesList, setPipelinesList] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.pipelinesList)
      ? tourDemoData.pipelinesList.filter((p) => p.pipeline_type !== 'cold')
      : []
  );
  const [selectedPipelineId, setSelectedPipelineId] = useState(() =>
    isTourDemo ? tourDemoData?.pipelinesList?.[0]?.id || '' : ''
  );
  const [entryStageId, setEntryStageId] = useState('new');

  // Duplicate prevention & validation analysis
  const [analyzedRows, setAnalyzedRows] = useState([]);
  const [stats, setStats] = useState({ total: 0, valid: 0, enrich: 0, duplicates: 0, invalid: 0 });
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'ready' | 'duplicate' | 'invalid'
  const [previewSearch, setPreviewSearch] = useState('');
  const [showAllPreview, setShowAllPreview] = useState(false);

  // Import execution
  const [progress, setProgress] = useState(0);
  const [importedSoFar, setImportedSoFar] = useState(0);
  const [totalToImport, setTotalToImport] = useState(0);
  const [importResult, setImportResult] = useState(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isLoading, setIsLoading] = useState(() => !isTourDemo);

  // Load CRM users, Lead Routing Config, and Pipeline Stages
  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;

    async function loadMetadata() {
      const companyId = getActiveCompanyId() || currentUser?.company_id;
      if (!companyId) {
        if (isMounted) setIsLoading(false);
        return;
      }
      try {
        setIsLoading(true);
        // 1. Fetch CRM users
        const { data: usersData } = await supabase
          .from('crm_users')
          .select('id, name, email')
          .eq('company_id', companyId)
          .order('name', { ascending: true });
        if (usersData && isMounted) {
          setUsersList(usersData);
          if (currentUser?.name) {
            setDefaultAssignee(currentUser.name);
          } else if (usersData.length > 0) {
            setDefaultAssignee(usersData[0].name);
          }
        }

        // 2. Fetch Lead Routing Config
        const { data: rData } = await supabase
          .from('lead_routing_config')
          .select('*')
          .eq('company_id', companyId)
          .limit(1)
          .maybeSingle();
        if (rData && isMounted) {
          setRoutingConfig(rData);
        }

        // 3. Fetch all Pipelines (exclude discovery/cold pipelines from default selection)
        const { data: allPipelines } = await supabase
          .from('pipelines')
          .select('id, name, is_default, pipeline_type, stages, pipeline_fields, lead_distribution')
          .eq('company_id', companyId)
          .order('is_default', { ascending: false });

        if (allPipelines && allPipelines.length > 0 && isMounted) {
          const salesPipelines = allPipelines.filter((p) => p.pipeline_type !== 'cold');
          const usablePipelines = salesPipelines.length > 0 ? salesPipelines : [];
          setPipelinesList(usablePipelines);
          const defaultPipe = usablePipelines.find((p) => p.is_default && p.pipeline_type !== 'cold');
          if (defaultPipe) {
            setSelectedPipelineId(defaultPipe.id);
            const stages = Array.isArray(defaultPipe.stages) ? defaultPipe.stages : [];
            const entry = stages.find((s) => s.is_entry === true);
            const fbNew = stages.find((s) => s.id === 'new');
            setEntryStageId(entry?.id || fbNew?.id || stages[0]?.id || 'new');
          } else {
            setSelectedPipelineId('');
          }
        }
      } catch (err) {
        console.warn('Error loading metadata for CSV import:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadMetadata();
    return () => { isMounted = false; };
  }, [isTourDemo, currentUser]);

  // Show live CSV Column Mapping preview during the Guided Tour
  useEffect(() => {
    if (!isTourDemo) return undefined;
    const demoCsv = tourDemoData?.adminDemo?.csvPreview;
    const handleTourStep = (e) => {
      const { active, stepId } = e?.detail || {};
      if (active && stepId === 'admin-import-preview' && demoCsv) {
        setStep('map');
        setFile({ name: demoCsv.fileName, size: 4280 });
        setCsvHeaders(demoCsv.headers);
        setCsvRows(demoCsv.rows);
        setMapping(demoCsv.mapping);
      } else {
        setStep('upload');
        setFile(null);
      }
    };
    window.addEventListener('crm-tour-step-change', handleTourStep);
    return () => window.removeEventListener('crm-tour-step-change', handleTourStep);
  }, [isTourDemo, tourDemoData]);

  const selectedPipeline = useMemo(
    () => pipelinesList.find((p) => p.id === selectedPipelineId) || null,
    [pipelinesList, selectedPipelineId]
  );

  // Dynamic mappable fields from the selected pipeline's configured fields + Notes
  const mappableFields = useMemo(() => {
    const pipeFields = getPipelineFields(selectedPipeline, 'sales').map((f) => {
      const targetKey = f.mapped_question || f.key;
      return {
        key: f.key,
        storageKey: targetKey,
        label: f.label || f.key,
        required: targetKey === 'name' || f.key === 'name',
        isCore: ['name', 'phone', 'email', 'city', 'notes'].includes(targetKey)
      };
    });

    const hasNotes = pipeFields.some(
      (f) => f.key === 'notes' || f.storageKey === 'notes'
    );
    if (!hasNotes) {
      pipeFields.push({
        key: 'notes',
        storageKey: 'notes',
        label: 'Notes / Remarks',
        required: false,
        isCore: true
      });
    }

    return pipeFields;
  }, [selectedPipeline]);

  // Auto-match CSV headers against a set of mappable pipeline fields
  const buildAutoMapping = (headers, fields) => {
    const autoMap = {};
    fields.forEach((f) => {
      autoMap[f.key] = '';
    });

    const emailCandidates = [];

    headers.forEach((h) => {
      const cleanH = normalizeFieldKey(h);

      for (const f of fields) {
        if (autoMap[f.key]) continue;
        const k = f.storageKey || f.key;

        if (k === 'name' && /^(name|fullname|contactname|customer|leadname|contact|firstlastname)$/i.test(cleanH)) {
          autoMap[f.key] = h;
          break;
        }
        if (k === 'phone' && isPhoneAliasKey(cleanH)) {
          autoMap[f.key] = h;
          break;
        }
        if (k === 'email' && isEmailAliasKey(cleanH)) {
          emailCandidates.push({ fieldKey: f.key, header: h, cleanH });
          break;
        }
        if (k === 'city' && /^(city|location|town|state|address)$/i.test(cleanH)) {
          autoMap[f.key] = h;
          break;
        }
        if (k === 'notes' && /^(notes|note|comments|comment|remarks|remark|description|whichfranchisepackageareyouinterestedin|packagerequirement)$/i.test(cleanH)) {
          autoMap[f.key] = h;
          break;
        }

        // Custom pipeline field matching by key, mapped_question, or label
        if (!f.isCore) {
          const cleanKey = normalizeFieldKey(f.key);
          const cleanStorage = normalizeFieldKey(f.storageKey);
          const cleanLabel = normalizeFieldKey(f.label);
          if (cleanH && (cleanH === cleanKey || cleanH === cleanStorage || cleanH === cleanLabel)) {
            autoMap[f.key] = h;
            break;
          }
        }
      }
    });

    if (emailCandidates.length > 0) {
      const primaryEmail = emailCandidates.find((c) => /^(email|mail|emailaddress|primaryemail)$/.test(c.cleanH));
      const chosen = primaryEmail || emailCandidates[0];
      autoMap[chosen.fieldKey] = chosen.header;
    }

    return autoMap;
  };

  const handlePipelineChange = (newPipelineId) => {
    setSelectedPipelineId(newPipelineId);
    const chosen = pipelinesList.find((p) => p.id === newPipelineId);
    if (chosen && Array.isArray(chosen.stages)) {
      const entry = chosen.stages.find((s) => s.is_entry === true);
      const fbNew = chosen.stages.find((s) => s.id === 'new');
      setEntryStageId(entry?.id || fbNew?.id || chosen.stages[0]?.id || 'new');
    }
    if (csvHeaders.length > 0) {
      const nextFields = getPipelineFields(chosen, 'sales').map((f) => {
        const targetKey = f.mapped_question || f.key;
        return {
          key: f.key,
          storageKey: targetKey,
          label: f.label || f.key,
          required: targetKey === 'name' || f.key === 'name',
          isCore: ['name', 'phone', 'email', 'city', 'notes'].includes(targetKey)
        };
      });
      if (!nextFields.some((f) => f.key === 'notes' || f.storageKey === 'notes')) {
        nextFields.push({ key: 'notes', storageKey: 'notes', label: 'Notes / Remarks', required: false, isCore: true });
      }
      setMapping((prev) => ({
        ...buildAutoMapping(csvHeaders, nextFields),
        ...Object.fromEntries(
          nextFields
            .filter((f) => prev[f.key] && csvHeaders.includes(prev[f.key]))
            .map((f) => [f.key, prev[f.key]])
        )
      }));
    }
  };

  // Auto-detect CSV/TSV Delimiter (\t, ,, ;, |)
  const detectDelimiter = (text) => {
    const sampleLines = text.split(/\r\n|\r|\n/).filter((l) => l.trim().length > 0).slice(0, 5);
    if (sampleLines.length === 0) return ',';

    const candidates = [',', '\t', ';', '|'];
    const scores = { ',': 0, '\t': 0, ';': 0, '|': 0 };

    for (const delim of candidates) {
      let prevCount = -1;
      let consistent = true;
      let total = 0;

      for (const line of sampleLines) {
        let count = 0;
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          if (line[i] === '"') inQuotes = !inQuotes;
          else if (line[i] === delim && !inQuotes) count++;
        }
        total += count;
        if (prevCount !== -1 && count !== prevCount) {
          consistent = false;
        }
        prevCount = count;
      }

      scores[delim] = total * (consistent && total > 0 ? 3 : 1);
    }

    let bestDelim = ',';
    let maxScore = 0;
    for (const [delim, score] of Object.entries(scores)) {
      if (score > maxScore) {
        maxScore = score;
        bestDelim = delim;
      }
    }

    return maxScore > 0 ? bestDelim : ',';
  };

  // Robust CSV/TSV Line Parser handling quotes, multi-delimiters, CRLF, BOM
  const parseCSV = (text) => {
    const clean = text.replace(/^[\uFEFF\uFFFE]/, '');
    const delimiter = detectDelimiter(clean);

    const lines = [];
    let currentLine = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const char = clean[i];
      const nextChar = clean[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === delimiter && !inQuotes) {
        currentLine.push(currentField.trim());
        currentField = '';
      } else if ((char === '\r' || char === '\n') && !inQuotes) {
        if (char === '\r' && nextChar === '\n') {
          i++;
        }
        currentLine.push(currentField.trim());
        if (currentLine.some((f) => f.length > 0)) {
          lines.push(currentLine);
        }
        currentLine = [];
        currentField = '';
      } else {
        currentField += char;
      }
    }

    if (currentField.length > 0 || currentLine.length > 0) {
      currentLine.push(currentField.trim());
      if (currentLine.some((f) => f.length > 0)) {
        lines.push(currentLine);
      }
    }

    return { lines, delimiter };
  };

  // Export skipped (duplicate / invalid) rows for cleanup
  const handleDownloadSkipped = () => {
    if (!importResult) return;
    const skipped = [
      ...(importResult.duplicatesList || []),
      ...(importResult.invalidList || [])
    ];
    if (skipped.length === 0) return;

    const escapeCsv = (val) => {
      const str = String(val ?? '');
      if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const header = 'Row,Status,Name,Phone,Email,City,Stage,Reason';
    const body = skipped
      .map((r) =>
        [r.rowNum, r.status, r.name, r.phone, r.email, r.city, r.stage, r.reason]
          .map(escapeCsv)
          .join(',')
      )
      .join('\n');

    const blob = new Blob([`${header}\n${body}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'skipped_leads_report.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Process File Selection
  const handleFileChange = (selectedFile) => {
    if (!selectedFile) return;
    setErrorBanner('');

    const lowerName = selectedFile.name.toLowerCase();
    if (!lowerName.endsWith('.csv') && !lowerName.endsWith('.tsv') && !lowerName.endsWith('.txt')) {
      setErrorBanner('Please upload a valid .csv, .tsv, or .txt file.');
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE_BYTES) {
      setErrorBanner('File exceeds the 10MB size limit. Please split it into smaller batches.');
      return;
    }

    setFile(selectedFile);
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target.result;
      const { lines: parsedLines, delimiter } = parseCSV(content);

      if (parsedLines.length < 2) {
        setErrorBanner('The uploaded file appears to be empty or has no data rows.');
        setFile(null);
        return;
      }

      const headers = parsedLines[0];
      const rows = parsedLines.slice(1);

      setDetectedDelimiter(delimiter);
      setCsvHeaders(headers);
      setCsvRows(rows);
      setMapping(buildAutoMapping(headers, mappableFields));
      setStep('map');
    };
    reader.readAsText(selectedFile);
  };

  const requiredNameFieldKey = useMemo(
    () => mappableFields.find((f) => f.required)?.key || 'name',
    [mappableFields]
  );

  // Analyze Rows against Database for Duplicates & Validation
  const handleAnalyzeAndPreview = async () => {
    setErrorBanner('');
    if (!mapping[requiredNameFieldKey]) {
      setErrorBanner('Please map at least the "Lead Name" column before continuing.');
      return;
    }

    setIsAnalyzing(true);
    setStatusFilter('all');
    setPreviewSearch('');
    setShowAllPreview(false);
    setStep('preview');

    try {
      const companyId = getActiveCompanyId() || currentUser?.company_id;
      if (!companyId) throw new Error('No active workspace selected.');

      // Fetch existing leads (with fields needed for dedup & enrichment)
      const { data: existingLeads, error: dbErr } = await supabase
        .from('leads')
        .select('id, name, phone, email, city, notes, custom_fields')
        .eq('company_id', companyId);

      if (dbErr) throw dbErr;

      const existingByPhone = new Map();
      const existingByEmail = new Map();

      (existingLeads || []).forEach((lead) => {
        const pNorm = normalizePhone(lead.phone);
        if (pNorm && !existingByPhone.has(pNorm)) existingByPhone.set(pNorm, lead);
        const eNorm = normalizeEmail(lead.email);
        if (eNorm && !existingByEmail.has(eNorm)) existingByEmail.set(eNorm, lead);
      });

      const seenPhonesInBatch = new Set();
      const seenEmailsInBatch = new Set();

      const getMappedIndex = (storageKey) => {
        const field = mappableFields.find((f) => f.storageKey === storageKey || f.key === storageKey);
        const col = field ? mapping[field.key] : mapping[storageKey];
        return col ? csvHeaders.indexOf(col) : -1;
      };

      const nameIdx = getMappedIndex('name');
      const phoneIdx = getMappedIndex('phone');
      const emailIdx = getMappedIndex('email');
      const cityIdx = getMappedIndex('city');
      const notesIdx = getMappedIndex('notes');

      const customFieldMappings = mappableFields
        .filter((f) => !f.isCore && mapping[f.key])
        .map((f) => ({
          storageKey: f.storageKey || f.key,
          label: f.label || f.key,
          idx: csvHeaders.indexOf(mapping[f.key])
        }))
        .filter((item) => item.idx >= 0);

      // Secondary email columns (e.g., work_email_address alongside email) for fallback & dedup
      const secondaryEmailIndices = csvHeaders
        .map((h, i) => ({
          idx: i,
          cleanH: normalizeFieldKey(h)
        }))
        .filter(({ idx, cleanH }) => idx !== emailIdx && isEmailAliasKey(cleanH))
        .map((item) => item.idx);

      let validCount = 0;
      let enrichCount = 0;
      let duplicateCount = 0;
      let invalidCount = 0;

      const analyzed = csvRows.map((row, idx) => {
        const name = (nameIdx >= 0 ? row[nameIdx] : '')?.trim();
        const rawPhone = (phoneIdx >= 0 ? row[phoneIdx] : '')?.trim();
        const phone = cleanPhoneValue(rawPhone);
        const primaryEmail = (emailIdx >= 0 ? row[emailIdx] : '')?.trim();
        const extraEmails = secondaryEmailIndices
          .map((sIdx) => (row[sIdx] || '').trim())
          .filter(Boolean);
        const email = primaryEmail || extraEmails[0] || '';
        const altEmails = extraEmails.filter(
          (e) => normalizeEmail(e) && normalizeEmail(e) !== normalizeEmail(email)
        );
        const city = (cityIdx >= 0 ? row[cityIdx] : '')?.trim();
        let notes = (notesIdx >= 0 ? row[notesIdx] : '')?.trim();
        if (altEmails.length > 0) {
          const altNote = `Alt Email: ${altEmails.join(', ')}`;
          notes = notes ? `${notes} | ${altNote}` : altNote;
        }
        const stage = entryStageId;

        if (!name) {
          invalidCount++;
          return {
            rowNum: idx + 1,
            name: '(Empty Name)',
            phone,
            email,
            city,
            notes,
            stage,
            status: 'invalid',
            reason: 'Missing required contact name'
          };
        }

        const customFields = {};
        customFieldMappings.forEach(({ storageKey, idx: cIdx }) => {
          const val = (row[cIdx] || '').trim();
          if (val) customFields[storageKey] = val;
        });

        const normP = normalizePhone(phone);
        const allEmailsNorm = [email, ...altEmails]
          .map((e) => ({ raw: e, norm: normalizeEmail(e) }))
          .filter((e) => Boolean(e.norm));

        // 1. Check in-file duplicates first (always skip)
        const batchEmailMatch = allEmailsNorm.find((e) => seenEmailsInBatch.has(e.norm));
        if (normP && seenPhonesInBatch.has(normP)) {
          duplicateCount++;
          return {
            rowNum: idx + 1,
            name,
            phone,
            email,
            city,
            notes,
            stage,
            status: 'duplicate',
            reason: `Duplicate phone within CSV (${phone})`
          };
        }
        if (batchEmailMatch) {
          duplicateCount++;
          return {
            rowNum: idx + 1,
            name,
            phone,
            email,
            city,
            notes,
            stage,
            status: 'duplicate',
            reason: `Duplicate email within CSV (${batchEmailMatch.raw})`
          };
        }

        // 2. Check existing CRM leads by phone or email
        let matchedLead = normP ? existingByPhone.get(normP) : null;
        let matchSource = matchedLead ? `Phone exists in CRM (${phone})` : '';

        if (!matchedLead) {
          const emailHit = allEmailsNorm.find((e) => existingByEmail.has(e.norm));
          if (emailHit) {
            matchedLead = existingByEmail.get(emailHit.norm);
            matchSource = `Email exists in CRM (${emailHit.raw})`;
          }
        }

        if (matchedLead) {
          if (normP) seenPhonesInBatch.add(normP);
          allEmailsNorm.forEach((e) => seenEmailsInBatch.add(e.norm));

          if (enrichDuplicates) {
            const enrichPatch = {};
            const addedLabels = [];

            if (!matchedLead.phone && phone) {
              enrichPatch.phone = phone;
              addedLabels.push('Phone');
            }
            if (!matchedLead.email && email) {
              enrichPatch.email = email;
              addedLabels.push('Email');
            }
            if (!matchedLead.city && city) {
              enrichPatch.city = city;
              addedLabels.push('City');
            }
            if (!matchedLead.notes && notes) {
              enrichPatch.notes = notes;
              addedLabels.push('Notes');
            }

            const existingCustom =
              matchedLead.custom_fields && typeof matchedLead.custom_fields === 'object'
                ? matchedLead.custom_fields
                : {};
            const nextCustom = { ...existingCustom };
            let customUpdated = false;
            customFieldMappings.forEach(({ storageKey, label }) => {
              const incomingVal = customFields[storageKey];
              if (incomingVal && !existingCustom[storageKey]) {
                nextCustom[storageKey] = incomingVal;
                addedLabels.push(label);
                customUpdated = true;
              }
            });
            if (customUpdated) {
              enrichPatch.custom_fields = nextCustom;
            }

            if (addedLabels.length > 0) {
              enrichCount++;
              return {
                rowNum: idx + 1,
                name,
                phone,
                email,
                city,
                notes,
                customFields,
                stage,
                existingLeadId: matchedLead.id,
                enrichPatch,
                status: 'enrich',
                reason: `Will add: ${addedLabels.join(', ')}`
              };
            }

            duplicateCount++;
            return {
              rowNum: idx + 1,
              name,
              phone,
              email,
              city,
              notes,
              stage,
              status: 'duplicate',
              reason: 'Already up to date in CRM'
            };
          }

          duplicateCount++;
          return {
            rowNum: idx + 1,
            name,
            phone,
            email,
            city,
            notes,
            stage,
            status: 'duplicate',
            reason: matchSource
          };
        }

        if (normP) seenPhonesInBatch.add(normP);
        allEmailsNorm.forEach((e) => seenEmailsInBatch.add(e.norm));

        validCount++;
        return {
          rowNum: idx + 1,
          name,
          phone,
          email,
          city,
          notes,
          customFields,
          stage,
          status: 'ready',
          reason: 'Ready to import'
        };
      });

      setAnalyzedRows(analyzed);
      setStats({
        total: csvRows.length,
        valid: validCount,
        enrich: enrichCount,
        duplicates: duplicateCount,
        invalid: invalidCount
      });
    } catch (err) {
      console.error('Error analyzing CSV rows:', err);
      setErrorBanner(`Error analyzing duplicates: ${err.message}`);
      setStep('map');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Perform Batch Lead Insertion & Duplicate Enrichment
  const handleExecuteImport = async () => {
    setErrorBanner('');
    const readyToImport = analyzedRows.filter((r) => r.status === 'ready');
    const toEnrich = analyzedRows.filter((r) => r.status === 'enrich');
    if (readyToImport.length === 0 && toEnrich.length === 0) {
      setErrorBanner('No new or enrichable leads available.');
      return;
    }

    const totalWork = readyToImport.length + toEnrich.length;
    setIsImporting(true);
    setStep('importing');
    setProgress(0);
    setImportedSoFar(0);
    setTotalToImport(totalWork);

    try {
      let activeRules = [];
      let chosenPipeDist = null;
      let routingMode = routingConfig?.mode || 'round_robin';
      let rIndex = routingConfig?.round_robin_index || 0;
      let rConfigId = routingConfig?.id || null;
      const companyId = getActiveCompanyId() || currentUser?.company_id;
      if (!companyId) throw new Error('No active workspace selected.');

      // Always verify against latest active company users so deleted/stale users never receive leads
      const { data: freshCompanyUsers } = await supabase
        .from('crm_users')
        .select('id, name, email')
        .eq('company_id', companyId);
      const activeCompanyUsers = Array.isArray(freshCompanyUsers) ? freshCompanyUsers : usersList;
      const safeDefaultAssignee = resolveActiveAssignee(
        defaultAssignee,
        activeCompanyUsers,
        activeCompanyUsers[0]?.name || 'unassigned'
      );

      if (applyRouting) {
        const chosenPipe = pipelinesList.find((p) => p.id === selectedPipelineId);
        if (chosenPipe?.lead_distribution && typeof chosenPipe.lead_distribution === 'object') {
          chosenPipeDist = chosenPipe.lead_distribution;
          routingMode = chosenPipeDist.mode || 'round_robin';
          rIndex = chosenPipeDist.round_robin_index || 0;
          activeRules = filterRulesToActiveUsers(chosenPipeDist.user_rules || [], activeCompanyUsers);
        } else {
          const { data: latestConf } = await supabase
            .from('lead_routing_config')
            .select('*')
            .eq('company_id', companyId)
            .limit(1)
            .maybeSingle();

          if (latestConf) {
            rConfigId = latestConf.id;
            routingMode = latestConf.mode || 'round_robin';
            rIndex = latestConf.round_robin_index || 0;
            activeRules = filterRulesToActiveUsers(latestConf.user_rules || [], activeCompanyUsers);
          }
        }
      }

      const getAssignee = () => {
        if (!applyRouting) {
          return safeDefaultAssignee;
        }
        if (routingMode === 'unassigned') return 'unassigned';
        if (routingMode === 'single') {
          const singleTarget = chosenPipeDist?.default_assignee || routingConfig?.default_assignee;
          return resolveActiveAssignee(singleTarget, activeCompanyUsers, safeDefaultAssignee);
        }
        if (routingMode === 'round_robin' && activeRules.length > 0) {
          const sel = activeRules[rIndex % activeRules.length];
          rIndex++;
          return resolveActiveAssignee(sel.name || sel.email, activeCompanyUsers, safeDefaultAssignee);
        }
        if (routingMode === 'weighted') {
          const weighted = activeRules.filter((r) => Number(r.weight) > 0);
          const sum = weighted.reduce((acc, r) => acc + Number(r.weight), 0);
          if (weighted.length > 0 && sum > 0) {
            const rand = Math.random() * sum;
            let running = 0;
            for (const r of weighted) {
              running += Number(r.weight);
              if (rand <= running) {
                return resolveActiveAssignee(r.name || r.email, activeCompanyUsers, safeDefaultAssignee);
              }
            }
          }
        }
        return safeDefaultAssignee;
      };

      const today = new Date();
      const dateStr = `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;

      const BATCH_SIZE = 50;
      let insertedCount = 0;
      let enrichedCount = 0;
      let processedCount = 0;
      const totalReady = readyToImport.length;
      const importBatchId = totalReady > 1 ? `csv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` : null;
      const assignedCounts = new Map();

      for (let i = 0; i < totalReady; i += BATCH_SIZE) {
        const batch = readyToImport.slice(i, i + BATCH_SIZE);
        const payload = batch.map((lead) => {
          const assignedTo = getAssignee();
          const baseCustom = lead.customFields && typeof lead.customFields === 'object' ? lead.customFields : {};
          const mergedCustom = importBatchId
            ? { ...baseCustom, import_batch_id: importBatchId }
            : baseCustom;
          const hasCustom = Object.keys(mergedCustom).length > 0;
          if (assignedTo && assignedTo.toLowerCase() !== 'unassigned') {
            assignedCounts.set(assignedTo, (assignedCounts.get(assignedTo) || 0) + 1);
          }
          return {
            company_id: companyId,
            name: lead.name,
            phone: lead.phone || null,
            email: lead.email || null,
            city: lead.city || null,
            notes: lead.notes || null,
            ...(hasCustom ? { custom_fields: mergedCustom } : {}),
            stage: lead.stage || entryStageId,
            pipeline_id: selectedPipelineId || null,
            assigned_to: assignedTo,
            form_name: 'CSV Bulk Import',
            date: dateStr,
            created_at: new Date().toISOString()
          };
        });

        const { error: insertErr } = await supabase.from('leads').insert(payload);
        if (insertErr) throw insertErr;

        insertedCount += payload.length;
        processedCount += payload.length;
        setImportedSoFar(processedCount);
        setProgress(Math.round((processedCount / totalWork) * 100));
      }

      // Enrich existing CRM leads with missing fields
      for (const row of toEnrich) {
        const { error: updateErr } = await supabase
          .from('leads')
          .update(row.enrichPatch)
          .eq('id', row.existingLeadId)
          .eq('company_id', companyId);
        if (updateErr) throw updateErr;

        enrichedCount++;
        processedCount++;
        setImportedSoFar(processedCount);
        setProgress(Math.round((processedCount / totalWork) * 100));
      }

      if (applyRouting && rIndex > 0) {
        if (chosenPipeDist && selectedPipelineId) {
          try {
            await supabase
              .from('pipelines')
              .update({
                lead_distribution: {
                  ...chosenPipeDist,
                  round_robin_index: rIndex
                },
                updated_at: new Date().toISOString()
              })
              .eq('id', selectedPipelineId)
              .eq('company_id', companyId);
          } catch (e) {
            console.warn('Could not update pipeline round robin index:', e);
          }
        } else if (rConfigId) {
          await supabase
            .from('lead_routing_config')
            .update({
              round_robin_index: rIndex,
              updated_at: new Date().toISOString()
            })
            .eq('id', rConfigId)
            .eq('company_id', companyId);
        }
      }

      if (importBatchId && assignedCounts.size > 0) {
        await sendBulkAssignSummaryNotifications({
          supabase,
          assignedCounts,
          source: 'csv_import',
          batchId: importBatchId
        });
      }

      setImportResult({
        totalProcessed: stats.total,
        imported: insertedCount,
        enriched: enrichedCount,
        skippedDuplicates: stats.duplicates,
        invalid: stats.invalid,
        duplicatesList: analyzedRows.filter((r) => r.status === 'duplicate'),
        invalidList: analyzedRows.filter((r) => r.status === 'invalid')
      });

      setStep('result');
    } catch (err) {
      console.error('Import execution error:', err);
      setErrorBanner(`Import failed: ${err.message}`);
      setStep('preview');
    } finally {
      setIsImporting(false);
    }
  };

  // Reset to import another file
  const handleReset = () => {
    setFile(null);
    setCsvHeaders([]);
    setCsvRows([]);
    setAnalyzedRows([]);
    setImportResult(null);
    setProgress(0);
    setImportedSoFar(0);
    setTotalToImport(0);
    setErrorBanner('');
    setStatusFilter('all');
    setPreviewSearch('');
    setShowAllPreview(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setStep('upload');
  };

  // Helper: get first non-empty sample value for a mapped column
  const getColumnSample = (headerName, fieldKey) => {
    if (!headerName) return '';
    const idx = csvHeaders.indexOf(headerName);
    if (idx < 0) return '';
    for (let i = 0; i < Math.min(csvRows.length, 10); i++) {
      const val = csvRows[i]?.[idx]?.trim();
      if (val) {
        return fieldKey === 'phone' ? cleanPhoneValue(val) || val : val;
      }
    }
    return '';
  };

  // Count how many pipeline fields are mapped
  const mappedFieldCount = useMemo(() => {
    return mappableFields.filter((f) => Boolean(mapping[f.key])).length;
  }, [mappableFields, mapping]);

  // Active routing summary for Step 2 clarity
  const routingSummaryText = useMemo(() => {
    const chosenPipe = pipelinesList.find((p) => p.id === selectedPipelineId);
    const dist = chosenPipe?.lead_distribution && typeof chosenPipe.lead_distribution === 'object'
      ? chosenPipe.lead_distribution
      : routingConfig;

    if (!dist) return 'Default workspace routing';
    const mode = dist.mode || 'round_robin';
    const activeCount = (dist.user_rules || []).filter((r) => r.enabled !== false && r.active !== false).length;

    if (mode === 'unassigned') return 'Leaves leads unassigned';
    if (mode === 'single') return `Assigns all to ${dist.default_assignee || defaultAssignee || 'default rep'}`;
    if (mode === 'weighted') return `Weighted split across ${activeCount} active ${activeCount === 1 ? 'rep' : 'reps'}`;
    return `Round-robin across ${activeCount} active ${activeCount === 1 ? 'rep' : 'reps'}`;
  }, [pipelinesList, selectedPipelineId, routingConfig, defaultAssignee]);

  // Filtered rows for Step 3 preview table
  const filteredPreviewRows = useMemo(() => {
    const q = previewSearch.trim().toLowerCase();
    return analyzedRows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (row.name || '').toLowerCase().includes(q) ||
        (row.phone || '').toLowerCase().includes(q) ||
        (row.email || '').toLowerCase().includes(q) ||
        (row.city || '').toLowerCase().includes(q) ||
        (row.reason || '').toLowerCase().includes(q)
      );
    });
  }, [analyzedRows, statusFilter, previewSearch]);

  const visiblePreviewRows = showAllPreview
    ? filteredPreviewRows
    : filteredPreviewRows.slice(0, 25);

  // Memoized select options for CustomSelect components
  const columnOptions = useMemo(() => [
    { value: '', label: '-- Skip Column --' },
    ...csvHeaders.map((h) => ({ value: h, label: h }))
  ], [csvHeaders]);

  const requiredNameOptions = useMemo(() => [
    { value: '', label: '-- Select Column --' },
    ...csvHeaders.map((h) => ({ value: h, label: h }))
  ], [csvHeaders]);

  const pipelineOptions = useMemo(() => [
    ...pipelinesList.map((p) => ({
      value: p.id,
      label: `${p.name} ${p.is_default && p.pipeline_type !== 'cold' ? '(Default)' : ''}`
    }))
  ], [pipelinesList]);

  const assigneeOptions = useMemo(() => [
    { value: 'unassigned', label: 'Unassigned' },
    ...usersList.map((u) => ({
      value: u.name || u.email,
      label: `${u.name} (${u.email})`
    }))
  ], [usersList]);

  const stepIndex = step === 'upload' ? 1 : step === 'map' ? 2 : step === 'preview' ? 3 : 4;

  if (isLoading) {
    return (
      <div className="csv-import-container">
        <div className="csv-view-inner">
          <div className="csv-master-header">
            <div className="csv-master-title-group">
              <h1 className="csv-master-title">Import Leads</h1>
            </div>
          </div>

          <div className="csv-steps-bar" style={{ pointerEvents: 'none' }}>
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className={`csv-step-item ${n === 1 ? 'active' : ''}`}>
                <div className="csv-step-num">{n}</div>
                <Skeleton width={n === 2 ? '84px' : '68px'} height="13px" borderRadius="4px" />
              </div>
            ))}
          </div>

          <div className="csv-panel">
            <div className="csv-dropzone-wrap">
              <div className="csv-dropzone" style={{ pointerEvents: 'none' }}>
                <div className="csv-dropzone-icon">
                  <Skeleton width="22px" height="22px" circle />
                </div>
                <Skeleton width="220px" height="16px" borderRadius="4px" style={{ marginTop: 8 }} />
                <Skeleton width="280px" height="13px" borderRadius="3px" style={{ marginTop: 6 }} />
                <Skeleton width="112px" height="36px" borderRadius="8px" style={{ marginTop: 14 }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="csv-import-container">
      <div className="csv-view-inner">
        {/* Master Header */}
        <div className="csv-master-header">
          <div className="csv-master-title-group">
            <div className="csv-master-title-row">
              <h1 className="csv-master-title">Import Leads</h1>
              {csvRows.length > 0 && (
                <span className="csv-master-count">{csvRows.length} rows</span>
              )}
            </div>
          </div>
        </div>

        {/* Inline Error Banner */}
        {errorBanner && (
          <div className="csv-error-banner" role="alert">
            <AlertCircle size={16} strokeWidth={2} className="csv-error-icon" />
            <span className="csv-error-text">{errorBanner}</span>
            <button
              type="button"
              className="csv-error-close"
              onClick={() => setErrorBanner('')}
              aria-label="Dismiss error"
            >
              <X size={14} strokeWidth={2} />
            </button>
          </div>
        )}

        {/* Progress Steps Header */}
        <nav className="csv-steps-bar" data-tour="admin-import-steps" aria-label="Import progress">
          <button
            type="button"
            className={`csv-step-item ${stepIndex === 1 ? 'active' : stepIndex > 1 ? 'completed is-clickable' : ''}`}
            onClick={() => {
              if (stepIndex > 1 && !isImporting) handleReset();
            }}
            disabled={stepIndex === 1 || isImporting}
          >
            <span className="csv-step-num">
              {stepIndex > 1 ? <Check size={12} strokeWidth={2.5} /> : '1'}
            </span>
            <span className="csv-step-label">Upload File</span>
          </button>

          <button
            type="button"
            className={`csv-step-item ${stepIndex === 2 ? 'active' : stepIndex > 2 ? 'completed is-clickable' : ''}`}
            onClick={() => {
              if (stepIndex === 3 && !isImporting) setStep('map');
            }}
            disabled={stepIndex !== 3 || isImporting}
          >
            <span className="csv-step-num">
              {stepIndex > 2 ? <Check size={12} strokeWidth={2.5} /> : '2'}
            </span>
            <span className="csv-step-label">Map &amp; Route</span>
          </button>

          <div className={`csv-step-item ${stepIndex === 3 ? 'active' : stepIndex > 3 ? 'completed' : ''}`}>
            <span className="csv-step-num">
              {stepIndex > 3 ? <Check size={12} strokeWidth={2.5} /> : '3'}
            </span>
            <span className="csv-step-label">Review &amp; Verify</span>
          </div>

          <div className={`csv-step-item ${stepIndex === 4 ? (step === 'result' ? 'completed' : 'active') : ''}`}>
            <span className="csv-step-num">
              {step === 'result' ? <Check size={12} strokeWidth={2.5} /> : '4'}
            </span>
            <span className="csv-step-label">Import</span>
          </div>
        </nav>

        {/* STEP 1: Upload */}
        {step === 'upload' && (
          <div className="csv-step-container">
            <div className="csv-panel">
              <div className="csv-dropzone-wrap">
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Upload CSV or TSV file"
                  className={`csv-dropzone ${isDragOver ? 'drag-over' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                      handleFileChange(e.dataTransfer.files[0]);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    style={{ display: 'none' }}
                    accept=".csv,.tsv,.txt"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleFileChange(e.target.files[0]);
                      }
                    }}
                  />
                  <div className="csv-dropzone-icon">
                    <UploadCloud size={22} strokeWidth={1.75} />
                  </div>
                  <div className="csv-dropzone-title">Drag & drop your lead file here</div>
                  <div className="csv-dropzone-desc">
                    Supports UTF-8 <code>.csv</code>, <code>.tsv</code>, or delimited <code>.txt</code> files up to 10MB
                  </div>
                  <span className="csv-browse-btn">Browse File</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Map Columns & Settings */}
        {step === 'map' && (
          <div className="csv-step-container" data-tour="admin-import-preview">
            {/* File Selected Banner */}
            <div className="csv-file-banner">
              <div className="csv-file-details">
                <div className="csv-file-icon-box">
                  <FileSpreadsheet size={16} strokeWidth={1.8} />
                </div>
                <div className="csv-file-text">
                  <span className="csv-file-name">{file?.name}</span>
                  <span className="csv-file-meta">
                    {csvRows.length} rows • {(file?.size ? (file.size / 1024).toFixed(1) : 0)} KB • {DELIMITER_LABELS[detectedDelimiter] || 'CSV'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="csv-file-remove"
                onClick={handleReset}
                title="Change File"
              >
                <RotateCcw size={13} strokeWidth={2} />
                <span>Change File</span>
              </button>
            </div>

            {/* Destination & Routing Panel (First, so pipeline fields drive mapping below) */}
            <div className="csv-panel csv-panel-overflow">
              <div className="csv-panel-head">
                <div className="csv-panel-head-left">
                  <GitBranch size={15} strokeWidth={2} />
                  <h2 className="csv-panel-title">Destination &amp; Routing</h2>
                </div>
                <span className="csv-panel-hint">
                  {applyRouting ? routingSummaryText : 'Manual assignment'}
                </span>
              </div>

              <div className="csv-settings-rows">
                <div className="csv-setting-row">
                  <div className="csv-setting-info">
                    <span className="csv-toggle-title">
                      Target Pipeline
                      <span className="csv-map-required-asterisk" aria-label="required">*</span>
                    </span>
                    <span className="csv-toggle-desc">
                      {pipelinesList.length > 0
                        ? "Imported leads enter this pipeline's default entry stage."
                        : 'No sales pipeline found. Create a sales pipeline in Pipeline Settings first.'}
                    </span>
                  </div>
                  <div className="csv-setting-control">
                    <CustomSelect
                      className="csv-mapping-select"
                      value={selectedPipelineId}
                      onChange={(val) => handlePipelineChange(val)}
                      options={pipelineOptions}
                      placeholder="-- Select Pipeline --"
                      disabled={pipelinesList.length === 0}
                    />
                  </div>
                </div>

                <div className="csv-setting-row">
                  <label className="csv-setting-info csv-toggle-label" htmlFor="routing-toggle">
                    <span className="csv-toggle-title">Apply Automatic Lead Routing Rules</span>
                    <span className="csv-toggle-desc">
                      Distributes imported leads according to your active pipeline routing rules ({routingSummaryText.toLowerCase()}).
                    </span>
                  </label>
                  <label className="csv-switch">
                    <input
                      id="routing-toggle"
                      type="checkbox"
                      role="switch"
                      aria-checked={applyRouting}
                      checked={applyRouting}
                      onChange={(e) => setApplyRouting(e.target.checked)}
                    />
                    <span className="csv-slider" />
                  </label>
                </div>

                {!applyRouting && (
                  <div className="csv-setting-row">
                    <div className="csv-setting-info">
                      <span className="csv-toggle-title">Assign All Leads To</span>
                      <span className="csv-toggle-desc">
                        All imported leads will be assigned to this team member.
                      </span>
                    </div>
                    <div className="csv-setting-control">
                      <CustomSelect
                        className="csv-mapping-select"
                        value={defaultAssignee}
                        onChange={(val) => setDefaultAssignee(val)}
                        options={assigneeOptions}
                        placeholder="Select Assignee"
                      />
                    </div>
                  </div>
                )}

                <div className="csv-setting-row">
                  <label className="csv-setting-info csv-toggle-label" htmlFor="enrich-toggle">
                    <span className="csv-toggle-title">Enrich Existing Duplicate Leads</span>
                    <span className="csv-toggle-desc">
                      When a lead already exists in CRM, fill in any missing fields (email, city, notes, custom fields) instead of skipping.
                    </span>
                  </label>
                  <label className="csv-switch">
                    <input
                      id="enrich-toggle"
                      type="checkbox"
                      role="switch"
                      aria-checked={enrichDuplicates}
                      checked={enrichDuplicates}
                      onChange={(e) => setEnrichDuplicates(e.target.checked)}
                    />
                    <span className="csv-slider" />
                  </label>
                </div>
              </div>
            </div>

            {/* Column Mapping Table Panel (Deactivated until a Target Pipeline is selected) */}
            <div
              className={`csv-panel csv-panel-overflow ${!selectedPipelineId ? 'csv-panel-disabled' : ''}`}
              aria-disabled={!selectedPipelineId}
            >
              <div className="csv-list-head">
                <span className="csv-list-head-cell">CRM Field</span>
                <span className="csv-list-head-cell">CSV Column</span>
                <span className="csv-list-head-cell">Sample Value</span>
              </div>

              <div className="csv-map-rows">
                {mappableFields.map((field) => {
                  const sampleVal = selectedPipelineId && mapping[field.key]
                    ? getColumnSample(mapping[field.key], field.storageKey || field.key)
                    : '';
                  const fieldOptions = field.required ? requiredNameOptions : columnOptions;
                  const fieldPlaceholder = field.required ? '-- Select Column --' : '-- Skip Column --';
                  return (
                    <div key={field.key} className="csv-map-row">
                      <div className="csv-map-col-field">
                        <span className="csv-map-field-name">
                          {field.label}
                          {field.required && (
                            <span className="csv-map-required-asterisk" aria-label="required">*</span>
                          )}
                        </span>
                      </div>

                      <div className="csv-map-col-select">
                        <CustomSelect
                          className="csv-mapping-select"
                          value={selectedPipelineId ? (mapping[field.key] || '') : ''}
                          onChange={(val) => setMapping({ ...mapping, [field.key]: val })}
                          options={fieldOptions}
                          placeholder={fieldPlaceholder}
                          disabled={!selectedPipelineId}
                        />
                      </div>

                      <div className="csv-map-col-sample">
                        {sampleVal ? (
                          <span className="csv-sample-pill" title={sampleVal}>
                            {sampleVal}
                          </span>
                        ) : (
                          <span className="csv-sample-empty">—</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="csv-map-footer">
                <span className="csv-map-footer-count">
                  {selectedPipelineId
                    ? `${mappedFieldCount} of ${mappableFields.length} fields mapped`
                    : 'Select a target pipeline above to enable column mapping'}
                </span>
                <span className="csv-map-footer-note">
                  Phone &amp; email are used to detect and skip duplicate leads
                </span>
              </div>
            </div>

            {/* Deduplication Guarantee Notice */}
            <div className="csv-dedup-badge">
              <ShieldCheck size={16} strokeWidth={2} className="csv-dedup-icon" />
              <div>
                <span className="csv-dedup-title">
                  {enrichDuplicates ? 'Duplicate Enrichment Active:' : 'Duplicate Prevention Active:'}
                </span>{' '}
                {enrichDuplicates
                  ? 'Existing leads matched by phone or email will have any blank fields filled in without overwriting existing data.'
                  : 'Every row is checked against existing CRM leads and within your file by normalized phone and email. Duplicates are safely skipped.'}
              </div>
            </div>

            {/* Navigation Actions */}
            <div className="csv-actions-bar">
              <button
                type="button"
                className="csv-btn-secondary"
                onClick={handleReset}
              >
                Cancel
              </button>
              <button
                type="button"
                className="csv-btn-primary"
                onClick={handleAnalyzeAndPreview}
                disabled={!selectedPipelineId || !mapping[requiredNameFieldKey] || isAnalyzing}
              >
                {isAnalyzing ? (
                  <>
                    <RefreshCw size={14} className="spin-animate" />
                    <span>Checking Duplicates...</span>
                  </>
                ) : (
                  <>
                    <span>Proceed to Preview</span>
                    <ArrowRight size={14} strokeWidth={2} />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Preview & Verify */}
        {step === 'preview' && (
          <div className="csv-step-container">
            {/* Unified Filter + Search Toolbar */}
            <div className="csv-preview-bar">
              <div className="csv-filter-pills" role="tablist" aria-label="Filter preview rows">
                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'all'}
                  className={`csv-filter-pill ${statusFilter === 'all' ? 'is-selected' : ''}`}
                  onClick={() => { setStatusFilter('all'); setShowAllPreview(false); }}
                >
                  <span>All</span>
                  <span className="csv-filter-count">
                    {isAnalyzing ? '—' : stats.total}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'ready'}
                  className={`csv-filter-pill is-ready ${statusFilter === 'ready' ? 'is-selected' : ''}`}
                  onClick={() => { setStatusFilter('ready'); setShowAllPreview(false); }}
                >
                  <span>Ready</span>
                  <span className="csv-filter-count">
                    {isAnalyzing ? '—' : stats.valid}
                  </span>
                </button>

                {(enrichDuplicates || stats.enrich > 0) && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === 'enrich'}
                    className={`csv-filter-pill is-enrich ${statusFilter === 'enrich' ? 'is-selected' : ''}`}
                    onClick={() => { setStatusFilter('enrich'); setShowAllPreview(false); }}
                  >
                    <span>Enrich</span>
                    <span className="csv-filter-count">
                      {isAnalyzing ? '—' : stats.enrich}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === 'duplicate'}
                  className={`csv-filter-pill is-duplicate ${statusFilter === 'duplicate' ? 'is-selected' : ''}`}
                  onClick={() => { setStatusFilter('duplicate'); setShowAllPreview(false); }}
                >
                  <span>{enrichDuplicates ? 'Skipped' : 'Duplicates'}</span>
                  <span className="csv-filter-count">
                    {isAnalyzing ? '—' : stats.duplicates}
                  </span>
                </button>

                {(stats.invalid > 0 || isAnalyzing) && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === 'invalid'}
                    className={`csv-filter-pill is-invalid ${statusFilter === 'invalid' ? 'is-selected' : ''}`}
                    onClick={() => { setStatusFilter('invalid'); setShowAllPreview(false); }}
                  >
                    <span>Invalid</span>
                    <span className="csv-filter-count">
                      {isAnalyzing ? '—' : stats.invalid}
                    </span>
                  </button>
                )}
              </div>

              <div className="csv-search-wrapper">
                <Search size={15} strokeWidth={1.75} className="csv-search-icon" />
                <input
                  type="text"
                  className="csv-search-input"
                  placeholder="Search preview..."
                  value={previewSearch}
                  onChange={(e) => setPreviewSearch(e.target.value)}
                  aria-label="Search preview rows"
                />
                {previewSearch && (
                  <button
                    type="button"
                    className="csv-search-clear"
                    onClick={() => setPreviewSearch('')}
                    aria-label="Clear search"
                  >
                    <X size={13} strokeWidth={2} />
                  </button>
                )}
              </div>
            </div>

            {/* Preview Table Panel */}
            <div className="csv-panel">
              <div className="csv-table-wrapper">
                <table className="csv-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Status</th>
                      <th>Contact Name</th>
                      <th>Phone</th>
                      <th>Email</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isAnalyzing ? (
                      [1, 2, 3, 4, 5].map((i) => (
                        <tr key={i}>
                          <td><Skeleton width="28px" height="13px" borderRadius="3px" /></td>
                          <td><Skeleton width="68px" height="22px" borderRadius="6px" /></td>
                          <td><Skeleton width={i % 2 === 0 ? '125px' : '155px'} height="14px" borderRadius="4px" /></td>
                          <td><Skeleton width="95px" height="13px" borderRadius="3px" /></td>
                          <td><Skeleton width="130px" height="13px" borderRadius="3px" /></td>
                          <td><Skeleton width="145px" height="13px" borderRadius="3px" /></td>
                        </tr>
                      ))
                    ) : visiblePreviewRows.length > 0 ? (
                      visiblePreviewRows.map((row) => (
                        <tr
                          key={row.rowNum}
                          className={
                            row.status === 'duplicate'
                              ? 'row-duplicate'
                              : row.status === 'invalid'
                              ? 'row-invalid'
                              : ''
                          }
                        >
                          <td className="csv-td-row">#{row.rowNum}</td>
                          <td>
                            {row.status === 'ready' && (
                              <span className="csv-badge ready">
                                <Check size={11} strokeWidth={2.5} /> Ready
                              </span>
                            )}
                            {row.status === 'enrich' && (
                              <span className="csv-badge enrich">
                                <RefreshCw size={11} strokeWidth={2.2} /> Enrich
                              </span>
                            )}
                            {row.status === 'duplicate' && (
                              <span className="csv-badge duplicate">
                                <AlertTriangle size={11} strokeWidth={2.2} /> {enrichDuplicates ? 'Skipped' : 'Duplicate'}
                              </span>
                            )}
                            {row.status === 'invalid' && (
                              <span className="csv-badge invalid">
                                <XCircle size={11} strokeWidth={2.2} /> Invalid
                              </span>
                            )}
                          </td>
                          <td className="csv-td-name">{row.name}</td>
                          <td className="csv-td-mono">{row.phone || '—'}</td>
                          <td>{row.email || '—'}</td>
                          <td
                            className={`csv-td-reason ${
                              row.status === 'ready'
                                ? 'is-ready'
                                : row.status === 'enrich'
                                ? 'is-enrich'
                                : row.status === 'invalid'
                                ? 'is-invalid'
                                : 'is-duplicate'
                            }`}
                          >
                            {row.reason}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="csv-table-empty">
                          No rows match the current filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {!isAnalyzing && filteredPreviewRows.length > 25 && (
                <div className="csv-table-footer">
                  <span className="csv-table-footer-count">
                    Showing {visiblePreviewRows.length} of {filteredPreviewRows.length} rows
                  </span>
                  <button
                    type="button"
                    className="csv-show-all-btn"
                    onClick={() => setShowAllPreview((prev) => !prev)}
                  >
                    {showAllPreview ? 'Show fewer rows' : `Show all ${filteredPreviewRows.length} rows`}
                  </button>
                </div>
              )}
            </div>

            {/* Action Bar */}
            <div className="csv-actions-bar csv-actions-bar-split">
              <span className="csv-preview-subinfo">
                {applyRouting ? `Routing: ${routingSummaryText}` : `Assignee: ${defaultAssignee}`}
              </span>
              <div className="csv-actions-right">
                <button
                  type="button"
                  className="csv-btn-secondary"
                  onClick={() => setStep('map')}
                  disabled={isImporting}
                >
                  Back to Mapping
                </button>
                <button
                  type="button"
                  className="csv-btn-primary"
                  onClick={handleExecuteImport}
                  disabled={(stats.valid === 0 && stats.enrich === 0) || isImporting || isAnalyzing}
                >
                  <UploadCloud size={14} strokeWidth={2} />
                  <span>
                    {stats.valid > 0 && stats.enrich > 0
                      ? `Import ${stats.valid} & Enrich ${stats.enrich}`
                      : stats.enrich > 0 && stats.valid === 0
                      ? `Enrich ${stats.enrich} ${stats.enrich === 1 ? 'Lead' : 'Leads'}`
                      : `Import ${stats.valid} ${stats.valid === 1 ? 'Lead' : 'Leads'}`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: Importing Execution */}
        {step === 'importing' && (
          <div className="csv-panel">
            <div className="csv-loading-card">
              <RefreshCw size={26} className="spin-animate csv-loading-spinner" />
              <h2 className="csv-loading-title">Importing Leads...</h2>
              <p className="csv-loading-desc">
                Inserting unique leads and applying routing rules. Please keep this tab open.
              </p>

              <div className="csv-progress-wrapper">
                <div className="csv-progress-bar">
                  <div className="csv-progress-fill" style={{ width: `${progress}%` }} />
                </div>
                <div className="csv-progress-meta">
                  <span>{importedSoFar} of {totalToImport} leads</span>
                  <span>{progress}%</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: Results */}
        {step === 'result' && importResult && (
          <div className="csv-panel">
            <div className="csv-result-box">
              <div className="csv-result-icon">
                <CheckCircle2 size={28} strokeWidth={1.8} />
              </div>
              <h2 className="csv-result-title">Import Completed</h2>
              <p className="csv-result-desc">
                Your leads have been imported and are now visible across your pipeline board and leads table.
              </p>

              <div className="csv-stats-row csv-result-stats">
                <div className="csv-stat-box success is-static">
                  <span className="csv-stat-val">{importResult.imported}</span>
                  <span className="csv-stat-lbl">Leads Imported</span>
                </div>
                {importResult.enriched > 0 && (
                  <div className="csv-stat-box enrich is-static">
                    <span className="csv-stat-val">{importResult.enriched}</span>
                    <span className="csv-stat-lbl">Leads Enriched</span>
                  </div>
                )}
                <div className="csv-stat-box warning is-static">
                  <span className="csv-stat-val">{importResult.skippedDuplicates}</span>
                  <span className="csv-stat-lbl">Duplicates Skipped</span>
                </div>
                {importResult.invalid > 0 && (
                  <div className="csv-stat-box danger is-static">
                    <span className="csv-stat-val">{importResult.invalid}</span>
                    <span className="csv-stat-lbl">Invalid Rows</span>
                  </div>
                )}
              </div>

              {(importResult.skippedDuplicates > 0 || importResult.invalid > 0) && (
                <details className="csv-duplicates-detail">
                  <summary className="csv-duplicates-summary">
                    <span>
                      View {importResult.skippedDuplicates + importResult.invalid} skipped rows
                    </span>
                    <button
                      type="button"
                      className="csv-download-skipped-btn"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleDownloadSkipped();
                      }}
                    >
                      <Download size={12} strokeWidth={2} />
                      <span>Download Report</span>
                    </button>
                  </summary>
                  <div className="csv-duplicates-list">
                    {[...(importResult.duplicatesList || []), ...(importResult.invalidList || [])].map((d, i) => (
                      <div key={i} className="csv-duplicate-item">
                        <span className="csv-duplicate-name">
                          #{d.rowNum} • {d.name} {d.phone || d.email ? `(${d.phone || d.email})` : ''}
                        </span>
                        <span className="csv-duplicate-reason">{d.reason}</span>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              <div className="csv-result-actions">
                <button
                  type="button"
                  className="csv-btn-secondary"
                  onClick={handleReset}
                >
                  Import Another File
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    className="csv-btn-primary"
                    onClick={() => onNavigate('Leads')}
                  >
                    <span>View Leads in Pipeline</span>
                    <ArrowRight size={14} strokeWidth={2} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
