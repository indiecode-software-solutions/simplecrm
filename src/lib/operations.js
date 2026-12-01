import { supabase } from './supabase';
import { getActiveCompanyId, readTenantCache, writeTenantCache } from './tenant';

const OPS_LOCATIONS_KEY = 'ops_locations_cache';
const OPS_TEMPLATES_KEY = 'ops_templates_cache';
const OPS_TASKS_KEY = 'ops_tasks_cache';
const OPS_RUNS_KEY = 'ops_runs_cache';
const OPS_ISSUES_KEY = 'ops_issues_cache';
const OPS_CAMPAIGNS_KEY = 'ops_campaigns_cache';
const OPS_SUBMISSIONS_KEY = 'ops_submissions_cache';

// Built-in starter operational locations
export const DEFAULT_OPS_LOCATIONS = [
  {
    id: 'loc-main-downtown',
    name: 'Downtown Flagship',
    code: 'DT-01',
    address: '102 Main Street, City Center',
    city: 'Mumbai',
    region: 'West',
    manager_name: 'Rahul Sharma',
    manager_phone: '+91 98201 23456',
    is_active: true
  },
  {
    id: 'loc-westside-mall',
    name: 'Westside Mall Outlet',
    code: 'WM-02',
    address: 'Level 2, Phoenix Grand Mall',
    city: 'Mumbai',
    region: 'West',
    manager_name: 'Priya Patel',
    manager_phone: '+91 98202 34567',
    is_active: true
  },
  {
    id: 'loc-airport-hub',
    name: 'Airport Express Hub',
    code: 'AP-03',
    address: 'Terminal 2 Departures Wing',
    city: 'Mumbai',
    region: 'North',
    manager_name: 'Amit Verma',
    manager_phone: '+91 98203 45678',
    is_active: true
  }
];

// Built-in starter checklist & task templates
export const DEFAULT_OPS_TEMPLATES = [
  {
    id: 'tmpl-morning-opening',
    title: 'Morning Opening Shift Routine',
    description: 'Time-locked opening checks: lighting, POS initialization, hygiene verification, and float cash counting.',
    type: 'checklist',
    category: 'opening',
    frequency: 'daily',
    shift_target: 'morning',
    estimated_minutes: 12,
    is_scored: true,
    pass_threshold_percent: 85,
    is_active: true,
    items: [
      {
        id: 'item-mo-1',
        section_name: 'Store Environment',
        title: 'Main entrance and signage clean and illuminated',
        description: 'Verify glass doors are smudge-free and exterior branding lights are functioning.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'medium',
        weight: 1
      },
      {
        id: 'item-mo-2',
        section_name: 'Equipment & Systems',
        title: 'POS Terminals and Billing Printers online',
        description: 'Ensure test receipt prints correctly and barcode scanner responds.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'high',
        weight: 1.5
      },
      {
        id: 'item-mo-3',
        section_name: 'Cold Chain / Equipment',
        title: 'Display Chiller Temperature Reading',
        description: 'Log digital temperature gauge. Acceptable safe range is 2°C to 5°C.',
        input_type: 'number',
        unit: '°C',
        min_value: 1.5,
        max_value: 6.0,
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'critical',
        weight: 2
      },
      {
        id: 'item-mo-4',
        section_name: 'Cash Management',
        title: 'Cash float verified in cash drawer',
        description: 'Ensure opening float balance matches standard ₹5,000 baseline.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'high',
        weight: 1
      },
      {
        id: 'item-mo-5',
        section_name: 'Staff Preparedness',
        title: 'Frontline staff present in full clean uniform and grooming badges',
        description: 'Staff adhere to hygiene, hair nets, and standard apron policy.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: false,
        weight: 1
      }
    ]
  },
  {
    id: 'tmpl-kitchen-hygiene',
    title: 'Food Safety & Hygiene SOP',
    description: 'Mandatory daily health, sanitation, prep surface, and cold storage compliance checks.',
    type: 'checklist',
    category: 'hygiene',
    frequency: 'shift',
    shift_target: 'all',
    estimated_minutes: 15,
    is_scored: true,
    pass_threshold_percent: 90,
    is_active: true,
    items: [
      {
        id: 'item-kh-1',
        section_name: 'Hand Hygiene',
        title: 'Handwash sink stocked with anti-bacterial soap & paper towels',
        description: 'Inspect sink area and verify hot water pressure.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'high',
        weight: 1.5
      },
      {
        id: 'item-kh-2',
        section_name: 'Cross Contamination',
        title: 'Color-coded cutting boards separated and sanitized',
        description: 'Red (raw meat), Green (produce), Blue (ready-to-eat) stored correctly.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'critical',
        weight: 2
      },
      {
        id: 'item-kh-3',
        section_name: 'Storage & Expiry',
        title: 'FIFO date labels verified on all prepared ingredients',
        description: 'No expired containers in walk-in cold storage.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'critical',
        weight: 2
      },
      {
        id: 'item-kh-4',
        section_name: 'Waste & Sanitation',
        title: 'Waste bins covered and under 75% capacity',
        description: 'Bins lined with fresh heavy-duty trash bags.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: false,
        weight: 1
      }
    ]
  },
  {
    id: 'tmpl-closing-security',
    title: 'Evening Closing & Security Routine',
    description: 'End-of-day cash reconciliation, kitchen shutdown, waste disposal, and security lockup.',
    type: 'checklist',
    category: 'closing',
    frequency: 'daily',
    shift_target: 'night',
    estimated_minutes: 20,
    is_scored: true,
    pass_threshold_percent: 95,
    is_active: true,
    items: [
      {
        id: 'item-cl-1',
        section_name: 'Cash Reconciliation',
        title: 'POS Z-Report generated and cash matched against register',
        description: 'Enter closing cash total and attach Z-Report photo.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'high',
        weight: 2
      },
      {
        id: 'item-cl-2',
        section_name: 'Appliance Shutdown',
        title: 'Ovens, fryers, espresso machines, and heaters powered off',
        description: 'Check master gas and power toggles.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'critical',
        weight: 2
      },
      {
        id: 'item-cl-3',
        section_name: 'Waste Disposal',
        title: 'All kitchen and dining trash bags hauled to outdoor dumpsters',
        description: 'Floor swept and mop washed.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: false,
        weight: 1
      },
      {
        id: 'item-cl-4',
        section_name: 'Premises Security',
        title: 'Secondary exits bolted, alarm system armed, and front shutter locked',
        description: 'Keyholder signs off on perimeter security.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'critical',
        weight: 2
      }
    ]
  },
  {
    id: 'audit-food-safety',
    title: 'Food Safety & Hygiene Compliance Audit',
    description: 'Comprehensive store audit assessing refrigeration temps, contamination controls, hygiene stations, and waste protocols.',
    type: 'audit',
    category: 'hygiene',
    frequency: 'monthly',
    shift_target: 'all',
    estimated_minutes: 25,
    is_scored: true,
    pass_threshold_percent: 90,
    is_active: true,
    items: [
      {
        id: 'aud-fs-1',
        section_name: 'Cold Chain & Storage',
        title: 'Walk-in & display chillers holding below 5°C',
        description: 'Check thermometer gauges and physical ice buildup.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'critical',
        weight: 2
      },
      {
        id: 'aud-fs-2',
        section_name: 'Cold Chain & Storage',
        title: 'Raw vs. cooked items stored on segregated shelving',
        description: 'Raw meat must strictly be stored below cooked items.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'critical',
        weight: 2
      },
      {
        id: 'aud-fs-3',
        section_name: 'Sanitation & Cleanliness',
        title: 'Sanitizer test strips show 200–400 ppm quat solution',
        description: 'Dip test strip into current sanitizing bucket and log reading.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'high',
        weight: 1.5
      },
      {
        id: 'aud-fs-4',
        section_name: 'Sanitation & Cleanliness',
        title: 'Exhaust filters and grease traps clean of heavy buildup',
        description: 'Exhaust hood and baffles free of dripping oil.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'medium',
        weight: 1
      },
      {
        id: 'aud-fs-5',
        section_name: 'Regulatory & Documentation',
        title: 'FSSAI license and pest control certificate displayed',
        description: 'Visible at entrance or billing counter without expiry.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'high',
        weight: 1.5
      },
      {
        id: 'aud-fs-6',
        section_name: 'Staff Grooming & Safety',
        title: 'Staff wearing clean hairnets, aprons, and closed-toe footwear',
        description: 'Observe all on-duty kitchen and service associates.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: false,
        weight: 1
      }
    ]
  },
  {
    id: 'audit-brand-standards',
    title: 'Brand Standards & Visual Merchandising Audit',
    description: 'Quarterly evaluation of store facade, signage, product facing, window displays, and point-of-sale branding.',
    type: 'audit',
    category: 'merchandising',
    frequency: 'monthly',
    shift_target: 'all',
    estimated_minutes: 20,
    is_scored: true,
    pass_threshold_percent: 85,
    is_active: true,
    items: [
      {
        id: 'aud-bm-1',
        section_name: 'Exterior & Facade',
        title: 'External neon / LED signage 100% operational with no dead modules',
        description: 'Inspect exterior fascia sign and projecting sign blade with no dead modules.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'high',
        weight: 1.5
      },
      {
        id: 'aud-bm-2',
        section_name: 'Exterior & Facade',
        title: 'Storefront glass clean, streak-free, and decals aligned',
        description: 'No torn posters, tape residue, or unauthorized notices.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: false,
        weight: 1
      },
      {
        id: 'aud-bm-3',
        section_name: 'Merchandising & Planograms',
        title: 'Featured promotional tables arranged per HQ visual guide',
        description: 'Check hero products on front tables with approved risers.',
        input_type: 'yes_no',
        requires_photo: true,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'medium',
        weight: 1.5
      },
      {
        id: 'aud-bm-4',
        section_name: 'Merchandising & Planograms',
        title: 'All shelf tags and promotional price talkers present & intact',
        description: 'No missing shelf talkers or handwritten price tags.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: true,
        issue_severity_on_failure: 'medium',
        weight: 1
      },
      {
        id: 'aud-bm-5',
        section_name: 'Checkout & Cash Counter',
        title: 'Billing counter uncluttered, QR payment stand clearly visible',
        description: 'POS screens clean, receipts roll stocked, impulse racks organized.',
        input_type: 'yes_no',
        requires_photo: false,
        auto_create_issue_on_failure: false,
        weight: 1
      }
    ]
  }
];

// Initial starter tasks
export const DEFAULT_OPS_TASKS = [
  {
    id: 'task-1',
    title: 'Deep clean under counter milk chiller',
    description: 'Weekly coil cleaning and interior sanitization required by health code.',
    location_id: 'loc-main-downtown',
    location_name: 'Downtown Flagship',
    priority: 'high',
    status: 'pending',
    assigned_to_name: 'Vikram Mehta',
    due_at: new Date(Date.now() + 3600000 * 4).toISOString(),
    source: 'manual'
  },
  {
    id: 'task-2',
    title: 'Restock promo flyer display at front counter',
    description: 'New seasonal festival promotion materials arrived from regional HQ.',
    location_id: 'loc-westside-mall',
    location_name: 'Westside Mall Outlet',
    priority: 'medium',
    status: 'in_progress',
    assigned_to_name: 'Sneha Rao',
    due_at: new Date(Date.now() + 3600000 * 8).toISOString(),
    source: 'manual'
  },
  {
    id: 'task-3',
    title: 'Calibrate digital food core thermometer',
    description: 'Bi-weekly calibration using ice bath method.',
    location_id: 'loc-airport-hub',
    location_name: 'Airport Express Hub',
    priority: 'urgent',
    status: 'completed',
    assigned_to_name: 'Amit Verma',
    completed_at: new Date(Date.now() - 3600000 * 2).toISOString(),
    completed_by_name: 'Amit Verma',
    completion_notes: 'Tested at 0.1°C in ice water bath. Passed within tolerance.',
    source: 'template'
  }
];

// Initial starter completed checklist submissions
export const DEFAULT_OPS_RUNS = [
  {
    id: 'run-seed-1',
    template_id: 'tmpl-morning-opening',
    template_title: 'Morning Opening Shift Routine',
    location_id: 'loc-main-downtown',
    location_name: 'Downtown Flagship',
    shift: 'morning',
    status: 'completed',
    total_items: 5,
    passed_items: 5,
    failed_items: 0,
    score_percent: 100,
    submitted_by_name: 'Rahul Sharma',
    started_at: new Date(Date.now() - 3600000 * 5).toISOString(),
    completed_at: new Date(Date.now() - 3600000 * 4.8).toISOString(),
    summary_notes: 'All morning checks verified on schedule. Store opened at 07:55 AM.'
  },
  {
    id: 'run-seed-2',
    template_id: 'tmpl-kitchen-hygiene',
    template_title: 'Food Safety & Hygiene SOP',
    location_id: 'loc-westside-mall',
    location_name: 'Westside Mall Outlet',
    shift: 'morning',
    status: 'completed',
    total_items: 4,
    passed_items: 3,
    failed_items: 1,
    score_percent: 75,
    submitted_by_name: 'Priya Patel',
    started_at: new Date(Date.now() - 3600000 * 2).toISOString(),
    completed_at: new Date(Date.now() - 3600000 * 1.8).toISOString(),
    summary_notes: 'Minor issue: cutting board holder missing blue board. Ticket created.'
  },
  {
    id: 'run-audit-1',
    template_id: 'audit-food-safety',
    template_title: 'Food Safety & Hygiene Compliance Audit',
    location_id: 'loc-main-downtown',
    location_name: 'Downtown Flagship',
    shift: 'morning',
    status: 'completed',
    type: 'audit',
    total_items: 6,
    passed_items: 6,
    failed_items: 0,
    score_percent: 100,
    submitted_by_name: 'Rohit Kulkarni (Regional QA)',
    started_at: new Date(Date.now() - 3600000 * 24 * 2).toISOString(),
    completed_at: new Date(Date.now() - 3600000 * 24 * 2 + 1800000).toISOString(),
    summary_notes: 'Flawless inspection. Chillers holding at 3.2°C, documentation complete, grease traps washed.'
  },
  {
    id: 'run-audit-2',
    template_id: 'audit-brand-standards',
    template_title: 'Brand Standards & Visual Merchandising Audit',
    location_id: 'loc-westside-mall',
    location_name: 'Westside Mall Outlet',
    shift: 'afternoon',
    status: 'failed',
    type: 'audit',
    total_items: 5,
    passed_items: 4,
    failed_items: 1,
    score_percent: 80,
    submitted_by_name: 'Ananya Deshmukh (Audit Lead)',
    started_at: new Date(Date.now() - 3600000 * 24 * 4).toISOString(),
    completed_at: new Date(Date.now() - 3600000 * 24 * 4 + 1200000).toISOString(),
    summary_notes: '1 non-compliant checkpoint: Front shelf tags missing for summer beverage range. Corrective ticket issued.'
  }
];

// Initial starter operational issues
export const DEFAULT_OPS_ISSUES = [
  {
    id: 'iss-seed-1',
    title: 'Blue cutting board damaged / missing from prep rack',
    description: 'Flagged during Food Safety SOP inspection at Westside Mall.',
    category: 'hygiene',
    severity: 'medium',
    status: 'open',
    location_id: 'loc-westside-mall',
    location_name: 'Westside Mall Outlet',
    reported_by_name: 'Priya Patel',
    assigned_to_name: 'Store Manager',
    sla_due_at: new Date(Date.now() + 3600000 * 20).toISOString(),
    created_at: new Date(Date.now() - 3600000 * 4).toISOString()
  },
  {
    id: 'iss-seed-2',
    title: 'Display Chiller #2 compressor temperature fluctuation (6.8°C)',
    description: 'Digital gauge shows temperature above maximum safe 5°C threshold.',
    category: 'equipment',
    severity: 'high',
    status: 'in_progress',
    location_id: 'loc-main-downtown',
    location_name: 'Downtown Flagship',
    reported_by_name: 'Rahul Sharma',
    assigned_to_name: 'CoolCare Technician',
    sla_due_at: new Date(Date.now() + 3600000 * 6).toISOString(),
    created_at: new Date(Date.now() - 3600000 * 8).toISOString()
  },
  {
    id: 'iss-seed-3',
    title: 'Water pipe valve leak near front restroom counter',
    description: 'Minor continuous drip beneath handwash basin. Risk of floor slip.',
    category: 'facilities',
    severity: 'urgent',
    status: 'open',
    location_id: 'loc-airport-hub',
    location_name: 'Airport Express Hub',
    reported_by_name: 'Amit Verma',
    assigned_to_name: 'Facility Team',
    sla_due_at: new Date(Date.now() + 3600000 * 2).toISOString(),
    created_at: new Date(Date.now() - 3600000 * 1).toISOString()
  }
];

/**
 * Reads or seeds cached store locations for the tenant
 */
export async function getOpsLocations(companyId = getActiveCompanyId()) {
  try {
    const cached = readTenantCache(OPS_LOCATIONS_KEY, null, companyId);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      return cached;
    }

    if (supabase && companyId) {
      const { data, error } = await supabase
        .from('ops_locations')
        .select('*')
        .eq('company_id', companyId)
        .order('name');
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_LOCATIONS_KEY, data, companyId);
        return data;
      }
    }

    // Seed defaults into cache for seamless zero-setup usage
    writeTenantCache(OPS_LOCATIONS_KEY, DEFAULT_OPS_LOCATIONS, companyId);
    return DEFAULT_OPS_LOCATIONS;
  } catch (err) {
    console.warn('Error fetching ops locations:', err);
    return DEFAULT_OPS_LOCATIONS;
  }
}

/**
 * Adds a new store / outlet location
 */
export async function saveOpsLocation(locationData, companyId = getActiveCompanyId()) {
  const current = await getOpsLocations(companyId);
  const newLocation = {
    id: locationData.id || `loc-${Date.now()}`,
    company_id: companyId,
    name: locationData.name.trim(),
    code: (locationData.code || '').trim().toUpperCase(),
    address: (locationData.address || '').trim(),
    city: (locationData.city || '').trim(),
    region: (locationData.region || '').trim(),
    manager_name: (locationData.manager_name || '').trim(),
    manager_phone: (locationData.manager_phone || '').trim(),
    is_active: locationData.is_active !== false,
    created_at: new Date().toISOString()
  };

  const updated = [newLocation, ...current.filter((l) => l.id !== newLocation.id)];
  writeTenantCache(OPS_LOCATIONS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_locations').upsert(newLocation);
    } catch (_) {}
  }

  return newLocation;
}

/**
 * Reads or seeds checklist & task templates
 */
export async function getOpsTemplates(companyId = getActiveCompanyId()) {
  try {
    const cached = readTenantCache(OPS_TEMPLATES_KEY, null, companyId);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      // Ensure all default templates (including audits) are merged in
      const cachedIds = new Set(cached.map((t) => t.id));
      const missing = DEFAULT_OPS_TEMPLATES.filter((t) => !cachedIds.has(t.id));
      if (missing.length > 0) {
        const merged = [...cached, ...missing];
        writeTenantCache(OPS_TEMPLATES_KEY, merged, companyId);
        return merged;
      }
      return cached;
    }

    if (supabase && companyId) {
      const { data, error } = await supabase
        .from('ops_templates')
        .select('*, items:ops_template_items(*)')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false });

      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_TEMPLATES_KEY, data, companyId);
        return data;
      }
    }

    writeTenantCache(OPS_TEMPLATES_KEY, DEFAULT_OPS_TEMPLATES, companyId);
    return DEFAULT_OPS_TEMPLATES;
  } catch (err) {
    console.warn('Error fetching ops templates:', err);
    return DEFAULT_OPS_TEMPLATES;
  }
}

/**
 * Creates or updates a checklist template with its items
 */
export async function saveOpsTemplate(templateData, companyId = getActiveCompanyId()) {
  const current = await getOpsTemplates(companyId);
  const newTemplate = {
    id: templateData.id || `tmpl-${Date.now()}`,
    company_id: companyId,
    title: templateData.title.trim(),
    description: (templateData.description || '').trim(),
    type: templateData.type || 'checklist',
    category: templateData.category || 'general',
    frequency: templateData.frequency || 'daily',
    shift_target: templateData.shift_target || 'all',
    estimated_minutes: Number(templateData.estimated_minutes) || 10,
    is_scored: Boolean(templateData.is_scored),
    pass_threshold_percent: Number(templateData.pass_threshold_percent) || 80,
    is_active: templateData.is_active !== false,
    items: (templateData.items || []).map((item, idx) => ({
      ...item,
      id: item.id || `item-${Date.now()}-${idx}`,
      sort_order: idx
    })),
    created_at: templateData.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const updated = [newTemplate, ...current.filter((t) => t.id !== newTemplate.id)];
  writeTenantCache(OPS_TEMPLATES_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      const { items, ...tmplFields } = newTemplate;
      await supabase.from('ops_templates').upsert(tmplFields);
      if (items && items.length > 0) {
        const itemRows = items.map((it) => ({
          ...it,
          template_id: newTemplate.id,
          company_id: companyId
        }));
        await supabase.from('ops_template_items').upsert(itemRows);
      }
    } catch (_) {}
  }

  return newTemplate;
}

/**
 * Deletes a checklist template
 */
export async function deleteOpsTemplate(templateId, companyId = getActiveCompanyId()) {
  const current = await getOpsTemplates(companyId);
  const updated = current.filter((t) => t.id !== templateId);
  writeTenantCache(OPS_TEMPLATES_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_template_items').delete().eq('template_id', templateId);
      await supabase.from('ops_templates').delete().eq('id', templateId);
    } catch (_) {}
  }

  return true;
}

export async function getOpsTasks(companyId = getActiveCompanyId()) {
  try {
    const cached = readTenantCache(OPS_TASKS_KEY, null, companyId);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      return cached;
    }

    if (supabase && companyId) {
      const { data, error } = await supabase
        .from('ops_tasks')
        .select('*')
        .eq('company_id', companyId)
        .order('due_at', { ascending: true });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_TASKS_KEY, data, companyId);
        return data;
      }
    }

    writeTenantCache(OPS_TASKS_KEY, DEFAULT_OPS_TASKS, companyId);
    return DEFAULT_OPS_TASKS;
  } catch (err) {
    console.warn('Error fetching ops tasks:', err);
    return DEFAULT_OPS_TASKS;
  }
}

/**
 * Creates or updates an operational task
 */
export async function saveOpsTask(taskData, companyId = getActiveCompanyId()) {
  const current = await getOpsTasks(companyId);
  const newTask = {
    id: taskData.id || `task-${Date.now()}`,
    company_id: companyId,
    title: taskData.title.trim(),
    description: (taskData.description || '').trim(),
    location_id: taskData.location_id || null,
    location_name: taskData.location_name || '',
    priority: taskData.priority || 'medium',
    status: taskData.status || 'pending',
    assigned_to_name: (taskData.assigned_to_name || '').trim(),
    assigned_to_phone: (taskData.assigned_to_phone || '').trim(),
    due_at: taskData.due_at || new Date(Date.now() + 86400000).toISOString(),
    completed_at: taskData.completed_at || null,
    completed_by_name: taskData.completed_by_name || null,
    completion_notes: taskData.completion_notes || null,
    completion_photo_url: taskData.completion_photo_url || null,
    source: taskData.source || 'manual',
    created_at: taskData.created_at || new Date().toISOString()
  };

  const updated = [newTask, ...current.filter((t) => t.id !== newTask.id)];
  writeTenantCache(OPS_TASKS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_tasks').upsert(newTask);
    } catch (_) {}
  }

  return newTask;
}

/**
 * Updates an operational task status (pending -> in_progress -> completed)
 */
export async function updateOpsTaskStatus(taskId, status, extraFields = {}, companyId = getActiveCompanyId()) {
  const current = await getOpsTasks(companyId);
  const task = current.find((t) => t.id === taskId);
  if (!task) return null;
  const updatedTask = {
    ...task,
    status,
    ...extraFields,
    completed_at: status === 'completed' ? (extraFields.completed_at || new Date().toISOString()) : (status === 'pending' ? null : task.completed_at)
  };
  return saveOpsTask(updatedTask, companyId);
}

/**
 * Deletes an operational task
 */
export async function deleteOpsTask(taskId, companyId = getActiveCompanyId()) {
  const current = await getOpsTasks(companyId);
  const updated = current.filter((t) => t.id !== taskId);
  writeTenantCache(OPS_TASKS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_tasks').delete().eq('id', taskId);
    } catch (_) {}
  }

  return true;
}

export async function getOpsRuns(companyId = getActiveCompanyId()) {
  try {
    const cached = readTenantCache(OPS_RUNS_KEY, null, companyId);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      // Ensure all default runs (including audits) are merged in
      const cachedIds = new Set(cached.map((r) => r.id));
      const missing = DEFAULT_OPS_RUNS.filter((r) => !cachedIds.has(r.id));
      if (missing.length > 0) {
        const merged = [...cached, ...missing];
        writeTenantCache(OPS_RUNS_KEY, merged, companyId);
        return merged;
      }
      return cached;
    }

    if (supabase && companyId) {
      const { data, error } = await supabase
        .from('ops_runs')
        .select('*')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_RUNS_KEY, data, companyId);
        return data;
      }
    }

    writeTenantCache(OPS_RUNS_KEY, DEFAULT_OPS_RUNS, companyId);
    return DEFAULT_OPS_RUNS;
  } catch (err) {
    console.warn('Error fetching ops runs:', err);
    return DEFAULT_OPS_RUNS;
  }
}

/**
 * Submits a completed checklist run with photo evidence and scores.
 * Automatically generates issue tickets for any failed checklist checkpoints!
 */
export async function submitOpsRun(runData, itemResults = [], companyId = getActiveCompanyId()) {
  const currentRuns = await getOpsRuns(companyId);
  const currentIssues = await getOpsIssues(companyId);

  const totalItems = itemResults.length;
  const passedItems = itemResults.filter((it) => it.is_passed).length;
  const failedItems = totalItems - passedItems;
  const scorePercent = totalItems > 0 ? Math.round((passedItems / totalItems) * 100) : 100;

  const runId = `run-${Date.now()}`;
  const newRun = {
    id: runId,
    company_id: companyId,
    template_id: runData.template_id,
    template_title: runData.template_title,
    location_id: runData.location_id,
    location_name: runData.location_name,
    shift: runData.shift || 'morning',
    status: scorePercent >= (runData.pass_threshold_percent || 80) ? 'completed' : 'failed',
    total_items: totalItems,
    passed_items: passedItems,
    failed_items: failedItems,
    score_percent: scorePercent,
    submitted_by_name: runData.submitted_by_name || 'Store Staff',
    started_at: runData.started_at || new Date().toISOString(),
    completed_at: new Date().toISOString(),
    summary_notes: runData.summary_notes || '',
    created_at: new Date().toISOString()
  };

  // Spawn issue tickets for any failed checkpoints configured with auto_create_issue_on_failure
  const spawnedIssues = [];
  itemResults.forEach((it) => {
    if (!it.is_passed && it.auto_create_issue_on_failure) {
      const issueId = `iss-auto-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      spawnedIssues.push({
        id: issueId,
        company_id: companyId,
        location_id: runData.location_id,
        location_name: runData.location_name,
        title: `Failed Checkpoint: ${it.title}`,
        description: it.notes || `Failed during checklist: ${runData.template_title}`,
        category: 'hygiene',
        severity: it.issue_severity_on_failure || 'medium',
        status: 'open',
        reported_by_name: runData.submitted_by_name || 'Checklist Auto-Alert',
        reported_photo_url: it.photo_url || null,
        source_run_id: runId,
        sla_due_at: new Date(Date.now() + 86400000).toISOString(),
        created_at: new Date().toISOString()
      });
    }
  });

  const updatedRuns = [newRun, ...currentRuns];
  writeTenantCache(OPS_RUNS_KEY, updatedRuns, companyId);

  if (spawnedIssues.length > 0) {
    const updatedIssues = [...spawnedIssues, ...currentIssues];
    writeTenantCache(OPS_ISSUES_KEY, updatedIssues, companyId);
  }

  if (supabase && companyId) {
    try {
      await supabase.from('ops_runs').insert(newRun);
      if (itemResults.length > 0) {
        const rows = itemResults.map((r) => ({
          run_id: runId,
          item_id: r.id,
          title: r.title,
          input_type: r.input_type || 'yes_no',
          value: String(r.value ?? ''),
          is_passed: Boolean(r.is_passed),
          photo_url: r.photo_url || null,
          notes: r.notes || null
        }));
        await supabase.from('ops_run_items').insert(rows);
      }
      if (spawnedIssues.length > 0) {
        await supabase.from('ops_issues').insert(spawnedIssues);
      }
    } catch (_) {}
  }

  return { run: newRun, spawnedIssues };
}

/**
 * Reads operational issues
 */
export async function getOpsIssues(companyId = getActiveCompanyId()) {
  try {
    const cached = readTenantCache(OPS_ISSUES_KEY, null, companyId);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      // Ensure all default issues are merged in so starter data is never lost
      const cachedIds = new Set(cached.map((i) => i.id));
      const missing = DEFAULT_OPS_ISSUES.filter((i) => !cachedIds.has(i.id));
      if (missing.length > 0) {
        const merged = [...cached, ...missing];
        writeTenantCache(OPS_ISSUES_KEY, merged, companyId);
        return merged;
      }
      return cached;
    }

    if (supabase && companyId) {
      const { data, error } = await supabase
        .from('ops_issues')
        .select('*')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_ISSUES_KEY, data, companyId);
        return data;
      }
    }

    writeTenantCache(OPS_ISSUES_KEY, DEFAULT_OPS_ISSUES, companyId);
    return DEFAULT_OPS_ISSUES;
  } catch (err) {
    console.warn('Error fetching ops issues:', err);
    return DEFAULT_OPS_ISSUES;
  }
}

/**
 * Creates or updates an operational issue ticket
 */
export async function saveOpsIssue(issueData, companyId = getActiveCompanyId()) {
  const current = await getOpsIssues(companyId);
  const newIssue = {
    id: issueData.id || `iss-${Date.now()}`,
    company_id: companyId,
    title: issueData.title.trim(),
    description: (issueData.description || '').trim(),
    category: issueData.category || 'general',
    severity: issueData.severity || 'medium',
    status: issueData.status || 'open',
    location_id: issueData.location_id || null,
    location_name: issueData.location_name || '',
    reported_by_name: (issueData.reported_by_name || 'Store Staff').trim(),
    assigned_to_name: (issueData.assigned_to_name || 'Store Manager').trim(),
    sla_due_at: issueData.sla_due_at || new Date(Date.now() + 86400000).toISOString(),
    resolution_notes: issueData.resolution_notes || null,
    resolved_at: issueData.resolved_at || null,
    resolved_by_name: issueData.resolved_by_name || null,
    source_run_id: issueData.source_run_id || null,
    reported_photo_url: issueData.reported_photo_url || null,
    created_at: issueData.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const updated = [newIssue, ...current.filter((i) => i.id !== newIssue.id)];
  writeTenantCache(OPS_ISSUES_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_issues').upsert(newIssue);
    } catch (_) {}
  }

  return newIssue;
}

/**
 * Updates an issue status (open -> in_progress -> resolved)
 */
export async function updateOpsIssueStatus(issueId, status, extraFields = {}, companyId = getActiveCompanyId()) {
  const current = await getOpsIssues(companyId);
  const issue = current.find((i) => i.id === issueId);
  if (!issue) return null;
  const updatedIssue = {
    ...issue,
    status,
    ...extraFields,
    resolved_at:
      status === 'resolved'
        ? extraFields.resolved_at || new Date().toISOString()
        : status === 'open'
        ? null
        : issue.resolved_at,
    updated_at: new Date().toISOString()
  };
  return saveOpsIssue(updatedIssue, companyId);
}

/**
 * Deletes an operational issue
 */
export async function deleteOpsIssue(issueId, companyId = getActiveCompanyId()) {
  const current = await getOpsIssues(companyId);
  const updated = current.filter((i) => i.id !== issueId);
  writeTenantCache(OPS_ISSUES_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_issues').delete().eq('id', issueId);
    } catch (_) {}
  }

  return true;
}

export const DEFAULT_OPS_CAMPAIGNS = [
  {
    id: 'vm-camp-1',
    title: 'Festive Season Front Entrance & Hero Table Planogram',
    category: 'Promotional Table',
    description: 'Tiered front promotional table featuring hero gift sets, gold-trimmed acrylic risers, and high-visibility price talkers.',
    deadline: new Date(Date.now() + 3600000 * 24 * 4).toISOString(),
    status: 'active',
    guidelines_url: null,
    target_locations_count: 3,
    checkpoints: [
      '3-tier acrylic riser positioned at 45° angle to main entrance',
      'Top shelf: Premium Gift Boxes face-forward (minimum 8 units)',
      'Middle shelf: Core merchandise arranged with approved brand dividers',
      'A5 promotional offer standee placed bottom-right with correct pricing',
      'Overhead spotlight angled directly onto center hero unit'
    ],
    created_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString()
  },
  {
    id: 'vm-camp-2',
    title: 'Chilled Beverage End-Cap & Impulse Display SOP',
    category: 'End-Cap',
    description: 'Front-facing impulse cooling rack layout highlighting new organic cold brew series.',
    deadline: new Date(Date.now() + 3600000 * 24 * 6).toISOString(),
    status: 'active',
    guidelines_url: null,
    target_locations_count: 3,
    checkpoints: [
      'Top shelf cold-brew cans fronted with label alignment facing customer',
      'Shelf talker strips installed on all 4 tiers with no peeling edges',
      'Digital shelf price matches POS promotion ₹149 tag',
      'Backstock rotated per FIFO behind displayed units'
    ],
    created_at: new Date(Date.now() - 3600000 * 24 * 5).toISOString()
  },
  {
    id: 'vm-camp-3',
    title: 'Storefront Glass Decals & Facade Illumination',
    category: 'Window Display',
    description: 'Winter campaign window branding, vinyl alignment, and evening backlight calibration.',
    deadline: new Date(Date.now() + 3600000 * 24 * 11).toISOString(),
    status: 'upcoming',
    guidelines_url: null,
    target_locations_count: 3,
    checkpoints: [
      'Window decal vinyl applied bubble-free at exact 1.2m baseline',
      'Warm white LED spotlights focused on window mannequin / hero display',
      'No external clutter or tape visible from street view'
    ],
    created_at: new Date(Date.now() - 3600000 * 24 * 1).toISOString()
  }
];

export const DEFAULT_OPS_SUBMISSIONS = [
  {
    id: 'vm-sub-1',
    campaign_id: 'vm-camp-1',
    campaign_title: 'Festive Season Front Entrance & Hero Table Planogram',
    location_id: 'loc-main-downtown',
    location_name: 'Downtown Flagship',
    submitted_by_name: 'Rahul Sharma',
    submitted_at: new Date(Date.now() - 3600000 * 8).toISOString(),
    status: 'approved',
    compliance_score: 96,
    reviewed_by_name: 'Ananya Deshmukh (Regional VM Lead)',
    reviewed_at: new Date(Date.now() - 3600000 * 4).toISOString(),
    reviewer_feedback: 'Excellent riser alignment and lighting focus. Promos clearly visible from entrance.',
    photo_url: null,
    checklist_results: [
      { checkpoint: '3-tier acrylic riser positioned at 45° angle to main entrance', passed: true },
      { checkpoint: 'Top shelf: Premium Gift Boxes face-forward (minimum 8 units)', passed: true },
      { checkpoint: 'Middle shelf: Core merchandise arranged with approved brand dividers', passed: true },
      { checkpoint: 'A5 promotional offer standee placed bottom-right with correct pricing', passed: true },
      { checkpoint: 'Overhead spotlight angled directly onto center hero unit', passed: true }
    ]
  },
  {
    id: 'vm-sub-2',
    campaign_id: 'vm-camp-1',
    campaign_title: 'Festive Season Front Entrance & Hero Table Planogram',
    location_id: 'loc-westside-mall',
    location_name: 'Westside Mall Outlet',
    submitted_by_name: 'Priya Patel',
    submitted_at: new Date(Date.now() - 3600000 * 3).toISOString(),
    status: 'pending_review',
    compliance_score: 80,
    reviewed_by_name: null,
    reviewed_at: null,
    reviewer_feedback: null,
    photo_url: null,
    checklist_results: [
      { checkpoint: '3-tier acrylic riser positioned at 45° angle to main entrance', passed: true },
      { checkpoint: 'Top shelf: Premium Gift Boxes face-forward (minimum 8 units)', passed: true },
      { checkpoint: 'Middle shelf: Core merchandise arranged with approved brand dividers', passed: true },
      { checkpoint: 'A5 promotional offer standee placed bottom-right with correct pricing', passed: false },
      { checkpoint: 'Overhead spotlight angled directly onto center hero unit', passed: true }
    ]
  },
  {
    id: 'vm-sub-3',
    campaign_id: 'vm-camp-2',
    campaign_title: 'Chilled Beverage End-Cap & Impulse Display SOP',
    location_id: 'loc-westside-mall',
    location_name: 'Westside Mall Outlet',
    submitted_by_name: 'Priya Patel',
    submitted_at: new Date(Date.now() - 3600000 * 20).toISOString(),
    status: 'action_required',
    compliance_score: 75,
    reviewed_by_name: 'Ananya Deshmukh (Regional VM Lead)',
    reviewed_at: new Date(Date.now() - 3600000 * 12).toISOString(),
    reviewer_feedback: 'Tier 3 shelf talker strip is missing. Please reprint and re-upload photo.',
    photo_url: null,
    checklist_results: [
      { checkpoint: 'Top shelf cold-brew cans fronted with label alignment facing customer', passed: true },
      { checkpoint: 'Shelf talker strips installed on all 4 tiers with no peeling edges', passed: false },
      { checkpoint: 'Digital shelf price matches POS promotion ₹149 tag', passed: true },
      { checkpoint: 'Backstock rotated per FIFO behind displayed units', passed: true }
    ]
  }
];

/**
 * Reads or seeds Visual Merchandising campaigns
 */
export async function getOpsCampaigns(companyId = getActiveCompanyId()) {
  try {
    const cached = readTenantCache(OPS_CAMPAIGNS_KEY, null, companyId);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      const cachedIds = new Set(cached.map((c) => c.id));
      const missing = DEFAULT_OPS_CAMPAIGNS.filter((c) => !cachedIds.has(c.id));
      if (missing.length > 0) {
        const merged = [...cached, ...missing];
        writeTenantCache(OPS_CAMPAIGNS_KEY, merged, companyId);
        return merged;
      }
      return cached;
    }

    if (supabase && companyId) {
      const { data, error } = await supabase
        .from('ops_campaigns')
        .select('*')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_CAMPAIGNS_KEY, data, companyId);
        return data;
      }
    }

    writeTenantCache(OPS_CAMPAIGNS_KEY, DEFAULT_OPS_CAMPAIGNS, companyId);
    return DEFAULT_OPS_CAMPAIGNS;
  } catch (err) {
    console.warn('Error fetching ops campaigns:', err);
    return DEFAULT_OPS_CAMPAIGNS;
  }
}

/**
 * Creates or updates a Visual Merchandising campaign planogram
 */
export async function saveOpsCampaign(campaignData, companyId = getActiveCompanyId()) {
  const current = await getOpsCampaigns(companyId);
  const newCampaign = {
    id: campaignData.id || `vm-camp-${Date.now()}`,
    company_id: companyId,
    title: campaignData.title.trim(),
    category: campaignData.category || 'Promotional Table',
    description: (campaignData.description || '').trim(),
    deadline: campaignData.deadline || new Date(Date.now() + 86400000 * 7).toISOString(),
    status: campaignData.status || 'active',
    guidelines_url: campaignData.guidelines_url || null,
    target_locations_count: Number(campaignData.target_locations_count) || 3,
    checkpoints: campaignData.checkpoints || [
      'Hero promotional products face-forward',
      'Price talkers and marketing standees in place',
      'Lighting aimed at display focal point'
    ],
    created_at: campaignData.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const updated = [newCampaign, ...current.filter((c) => c.id !== newCampaign.id)];
  writeTenantCache(OPS_CAMPAIGNS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_campaigns').upsert(newCampaign);
    } catch (_) {}
  }

  return newCampaign;
}

/**
 * Deletes a Visual Merchandising campaign
 */
export async function deleteOpsCampaign(campaignId, companyId = getActiveCompanyId()) {
  const current = await getOpsCampaigns(companyId);
  const updated = current.filter((c) => c.id !== campaignId);
  writeTenantCache(OPS_CAMPAIGNS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_campaigns').delete().eq('id', campaignId);
    } catch (_) {}
  }

  return true;
}

export async function getOpsSubmissions(companyId = getActiveCompanyId()) {
  try {
    const cached = readTenantCache(OPS_SUBMISSIONS_KEY, null, companyId);
    if (cached && Array.isArray(cached) && cached.length > 0) {
      const cachedIds = new Set(cached.map((s) => s.id));
      const missing = DEFAULT_OPS_SUBMISSIONS.filter((s) => !cachedIds.has(s.id));
      if (missing.length > 0) {
        const merged = [...cached, ...missing];
        writeTenantCache(OPS_SUBMISSIONS_KEY, merged, companyId);
        return merged;
      }
      return cached;
    }

    if (supabase && companyId) {
      const { data, error } = await supabase
        .from('ops_submissions')
        .select('*')
        .eq('company_id', companyId)
        .order('submitted_at', { ascending: false });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_SUBMISSIONS_KEY, data, companyId);
        return data;
      }
    }

    writeTenantCache(OPS_SUBMISSIONS_KEY, DEFAULT_OPS_SUBMISSIONS, companyId);
    return DEFAULT_OPS_SUBMISSIONS;
  } catch (err) {
    console.warn('Error fetching ops submissions:', err);
    return DEFAULT_OPS_SUBMISSIONS;
  }
}

/**
 * Creates or updates a store display submission
 */
export async function saveOpsSubmission(submissionData, companyId = getActiveCompanyId()) {
  const current = await getOpsSubmissions(companyId);
  const newSubmission = {
    id: submissionData.id || `vm-sub-${Date.now()}`,
    company_id: companyId,
    campaign_id: submissionData.campaign_id,
    campaign_title: submissionData.campaign_title,
    location_id: submissionData.location_id,
    location_name: submissionData.location_name,
    submitted_by_name: (submissionData.submitted_by_name || 'Store Staff').trim(),
    submitted_at: submissionData.submitted_at || new Date().toISOString(),
    status: submissionData.status || 'pending_review',
    compliance_score: Number(submissionData.compliance_score) || 85,
    reviewed_by_name: submissionData.reviewed_by_name || null,
    reviewed_at: submissionData.reviewed_at || null,
    reviewer_feedback: submissionData.reviewer_feedback || null,
    photo_url: submissionData.photo_url || null,
    checklist_results: submissionData.checklist_results || [],
    created_at: submissionData.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const updated = [newSubmission, ...current.filter((s) => s.id !== newSubmission.id)];
  writeTenantCache(OPS_SUBMISSIONS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_submissions').upsert(newSubmission);
    } catch (_) {}
  }

  return newSubmission;
}

/**
 * Updates a store submission status (e.g. approved or action_required)
 */
export async function updateOpsSubmissionStatus(submissionId, status, extraFields = {}, companyId = getActiveCompanyId()) {
  const current = await getOpsSubmissions(companyId);
  const sub = current.find((s) => s.id === submissionId);
  if (!sub) return null;
  const updatedSub = {
    ...sub,
    status,
    ...extraFields,
    reviewed_at: status !== 'pending_review' ? (extraFields.reviewed_at || new Date().toISOString()) : null,
    updated_at: new Date().toISOString()
  };
  return saveOpsSubmission(updatedSub, companyId);
}

/**
 * Deletes a store submission
 */
export async function deleteOpsSubmission(submissionId, companyId = getActiveCompanyId()) {
  const current = await getOpsSubmissions(companyId);
  const updated = current.filter((s) => s.id !== submissionId);
  writeTenantCache(OPS_SUBMISSIONS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_submissions').delete().eq('id', submissionId);
    } catch (_) {}
  }

  return true;
}

/* =========================================================================
   ASSET MANAGEMENT (Equipment, QR Codes, Preventive Maintenance)
   ========================================================================= */

const OPS_ASSETS_KEY = 'ops_assets';

export const DEFAULT_OPS_ASSETS = [
  {
    id: 'asset-esp-01',
    name: 'Commercial Espresso Machine (2-Group)',
    category: 'Brewing & Beverages',
    location_id: 'loc-1',
    location_name: 'Downtown Flagship',
    model_number: 'La Marzocco Linea PB',
    serial_number: 'LM-84920-PB',
    qr_tag: 'QR-DT-ESP-01',
    status: 'operational', // 'operational' | 'maintenance_due' | 'repair_required'
    health_score: 98,
    maintenance_frequency: 'Quarterly',
    last_serviced_at: new Date(Date.now() - 3600000 * 24 * 25).toISOString(),
    next_service_due: new Date(Date.now() + 3600000 * 24 * 65).toISOString(),
    vendor_name: 'Espresso Tech Solutions',
    vendor_phone: '+91 98201 12345',
    vendor_email: 'service@espressotech.in',
    operating_sop: 'Daily backflush with Cafiza powder, weekly group head gasket inspection, quarterly steam boiler descaling.',
    service_history: [
      {
        id: 'srv-1',
        serviced_at: new Date(Date.now() - 3600000 * 24 * 25).toISOString(),
        technician: 'Vikram Joshi',
        notes: 'Routine quarterly servicing. Replaced silicone group gaskets and calibrated PID brew temp to 93.5°C.',
        cost: 3500
      }
    ],
    created_at: new Date(Date.now() - 3600000 * 24 * 120).toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'asset-chl-02',
    name: 'Walk-in Blast Chiller & Cold Storage',
    category: 'Refrigeration',
    location_id: 'loc-1',
    location_name: 'Downtown Flagship',
    model_number: 'Foster EcoPro G2',
    serial_number: 'FC-77391-BL',
    qr_tag: 'QR-DT-CHL-02',
    status: 'maintenance_due',
    health_score: 82,
    maintenance_frequency: 'Monthly',
    last_serviced_at: new Date(Date.now() - 3600000 * 24 * 34).toISOString(),
    next_service_due: new Date(Date.now() - 3600000 * 24 * 4).toISOString(), // 4 days overdue
    vendor_name: 'CoolTech Climate Care',
    vendor_phone: '+91 98450 67890',
    vendor_email: 'support@cooltech.com',
    operating_sop: 'Hold temperature between -18°C and -22°C. Daily seal wipe-down, weekly condenser coil dust-off, monthly defrost drainage line flush.',
    service_history: [
      {
        id: 'srv-2',
        serviced_at: new Date(Date.now() - 3600000 * 24 * 34).toISOString(),
        technician: 'Sunil Kumar',
        notes: 'Cleaned condenser coil and topped up R404A refrigerant gas.',
        cost: 4200
      }
    ],
    created_at: new Date(Date.now() - 3600000 * 24 * 180).toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'asset-pos-03',
    name: 'Smart Touch POS Terminal & Cash Drawer',
    category: 'POS & IT Systems',
    location_id: 'loc-2',
    location_name: 'Westside Mall',
    model_number: 'Sunmi T2s Dual Screen',
    serial_number: 'SN-55102-T2S',
    qr_tag: 'QR-WM-POS-01',
    status: 'operational',
    health_score: 100,
    maintenance_frequency: 'Bi-Annual',
    last_serviced_at: new Date(Date.now() - 3600000 * 24 * 60).toISOString(),
    next_service_due: new Date(Date.now() + 3600000 * 24 * 120).toISOString(),
    vendor_name: 'Pine Retail IT Helpdesk',
    vendor_phone: '+91 99000 88776',
    vendor_email: 'helpdesk@pineretail.com',
    operating_sop: 'Daily terminal restart at 08:00 AM. Keep thermal paper roller free of dust. Ensure backup UPS battery health.',
    service_history: [
      {
        id: 'srv-3',
        serviced_at: new Date(Date.now() - 3600000 * 24 * 60).toISOString(),
        technician: 'Arun Verma',
        notes: 'Firmware upgrade and thermal printer gear lubrication. Cash drawer solenoid tested.',
        cost: 1500
      }
    ],
    created_at: new Date(Date.now() - 3600000 * 24 * 200).toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'asset-ovn-04',
    name: 'Commercial Deck Baking Oven (3-Deck)',
    category: 'Kitchen Equipment',
    location_id: 'loc-3',
    location_name: 'Metro Airport Hub',
    model_number: 'Wiesheu Dibas Blue',
    serial_number: 'WO-99142-D3',
    qr_tag: 'QR-MA-OVN-01',
    status: 'repair_required',
    health_score: 54,
    maintenance_frequency: 'Quarterly',
    last_serviced_at: new Date(Date.now() - 3600000 * 24 * 75).toISOString(),
    next_service_due: new Date(Date.now() - 3600000 * 24 * 2).toISOString(),
    vendor_name: 'BakePro Equipments Support',
    vendor_phone: '+91 97110 33445',
    vendor_email: 'repairs@bakepro.in',
    operating_sop: 'Preheat at 220°C with steam injection. Inspect door glass spring tension weekly. Never use abrasive metal sponges on baking stone.',
    service_history: [
      {
        id: 'srv-4',
        serviced_at: new Date(Date.now() - 3600000 * 24 * 75).toISOString(),
        technician: 'Karthik Rao',
        notes: 'Top deck thermocouple recalibrated. Reported slight resistance in deck #2 exhaust damper.',
        cost: 5000
      }
    ],
    created_at: new Date(Date.now() - 3600000 * 24 * 300).toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'asset-hvac-05',
    name: 'Central HVAC Air Conditioning Unit',
    category: 'Facilities & Climate',
    location_id: 'loc-2',
    location_name: 'Westside Mall',
    model_number: 'Daikin VRV IV-X',
    serial_number: 'DK-33418-VRV',
    qr_tag: 'QR-WM-HVAC-01',
    status: 'operational',
    health_score: 92,
    maintenance_frequency: 'Monthly',
    last_serviced_at: new Date(Date.now() - 3600000 * 24 * 18).toISOString(),
    next_service_due: new Date(Date.now() + 3600000 * 24 * 12).toISOString(),
    vendor_name: 'AirCool Engineering Works',
    vendor_phone: '+91 98119 55667',
    vendor_email: 'service@aircool.in',
    operating_sop: 'Set thermostat to 23°C. Clean return air nylon filters every 15 days. Check compressor oil pressure levels during monthly audit.',
    service_history: [
      {
        id: 'srv-5',
        serviced_at: new Date(Date.now() - 3600000 * 24 * 18).toISOString(),
        technician: 'Deepak Sharma',
        notes: 'Filter wash, drain pan de-clogged, blower motor amp draw verified normal.',
        cost: 2800
      }
    ],
    created_at: new Date(Date.now() - 3600000 * 24 * 240).toISOString(),
    updated_at: new Date().toISOString()
  }
];

/**
 * Retrieves all registered store assets
 */
export async function getOpsAssets(companyId = getActiveCompanyId()) {
  const cached = readTenantCache(OPS_ASSETS_KEY, companyId);
  if (cached && Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  if (supabase && companyId) {
    try {
      const { data, error } = await supabase
        .from('ops_assets')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_ASSETS_KEY, data, companyId);
        return data;
      }
    } catch (_) {}
  }

  writeTenantCache(OPS_ASSETS_KEY, DEFAULT_OPS_ASSETS, companyId);
  return DEFAULT_OPS_ASSETS;
}

/**
 * Saves or updates an asset
 */
export async function saveOpsAsset(assetData, companyId = getActiveCompanyId()) {
  const current = await getOpsAssets(companyId);
  const now = new Date().toISOString();

  const newAsset = {
    ...assetData,
    id: assetData.id || `asset-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    qr_tag: assetData.qr_tag || `QR-${(assetData.location_name || 'STORE').substring(0, 2).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`,
    status: assetData.status || 'operational',
    health_score: assetData.health_score !== undefined ? Number(assetData.health_score) : 100,
    maintenance_frequency: assetData.maintenance_frequency || 'Quarterly',
    service_history: assetData.service_history || [],
    created_at: assetData.created_at || now,
    updated_at: now
  };

  const updated = [newAsset, ...current.filter((a) => a.id !== newAsset.id)];
  writeTenantCache(OPS_ASSETS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_assets').upsert(newAsset);
    } catch (_) {}
  }

  return newAsset;
}

/**
 * Logs a maintenance/service record for an asset
 */
export async function logOpsAssetService(assetId, serviceRecord, companyId = getActiveCompanyId()) {
  const current = await getOpsAssets(companyId);
  const asset = current.find((a) => a.id === assetId);
  if (!asset) return null;

  const now = new Date().toISOString();
  const newService = {
    id: `srv-${Date.now()}`,
    serviced_at: serviceRecord.serviced_at || now,
    technician: (serviceRecord.technician || 'Certified Tech').trim(),
    notes: (serviceRecord.notes || 'Routine maintenance check').trim(),
    cost: Number(serviceRecord.cost) || 0
  };

  // Calculate next service due date based on maintenance_frequency
  let daysUntilNext = 90; // Default quarterly
  const freq = (asset.maintenance_frequency || '').toLowerCase();
  if (freq.includes('month') && !freq.includes('bi')) daysUntilNext = 30;
  else if (freq.includes('bi-annual') || freq.includes('biannual')) daysUntilNext = 180;
  else if (freq.includes('annual') || freq.includes('year')) daysUntilNext = 365;

  const nextDue = new Date(Date.now() + daysUntilNext * 86400000).toISOString();

  const updatedAsset = {
    ...asset,
    status: 'operational',
    health_score: Math.min(100, (asset.health_score || 80) + 15),
    last_serviced_at: newService.serviced_at,
    next_service_due: nextDue,
    service_history: [newService, ...(asset.service_history || [])],
    updated_at: now
  };

  return saveOpsAsset(updatedAsset, companyId);
}

/**
 * Deletes an asset
 */
export async function deleteOpsAsset(assetId, companyId = getActiveCompanyId()) {
  const current = await getOpsAssets(companyId);
  const updated = current.filter((a) => a.id !== assetId);
  writeTenantCache(OPS_ASSETS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_assets').delete().eq('id', assetId);
    } catch (_) {}
  }

  return true;
}

/* =========================================================================
   FRONTLINE TRAINING (Microlearning, SOP Quizzes, Role Readiness)
   ========================================================================= */

const OPS_COURSES_KEY = 'ops_courses';

export const DEFAULT_OPS_COURSES = [
  {
    id: 'course-cx-01',
    title: 'Frontline Customer Hospitality & Service Recovery',
    category: 'Customer Experience',
    role_target: 'All Frontline Staff',
    estimated_minutes: 4,
    status: 'active', // 'active' | 'draft' | 'archived'
    description: 'Mastering the 30-second greeting, order modifications, and the L.A.S.T. 4-step recovery formula for customer delight.',
    lessons: [
      {
        id: 'les-1',
        title: 'The 30-Second Greeting Window',
        content: 'Warmly acknowledge every customer within 30 seconds of them entering the store with eye contact and a genuine smile. Even when busy preparing orders, a quick nod or "Welcome in, I\'ll be right with you!" builds instant trust.'
      },
      {
        id: 'les-2',
        title: 'Handling Alterations & Food Preferences',
        content: 'Always double-check plant-based milk and sugar level requests. Repeat the customer’s customized drink or meal order clearly before pressing "Place Order" on the POS terminal.'
      },
      {
        id: 'les-3',
        title: 'The L.A.S.T. Service Recovery Rule',
        content: 'When an issue arises: 1. Listen without interrupting. 2. Apologize sincerely for the inconvenience. 3. Solve immediately (offer immediate remake or replacement). 4. Thank them for helping us improve.'
      }
    ],
    quiz: [
      {
        id: 'q-1',
        question: 'Within how many seconds should a guest be acknowledged upon entering the store?',
        options: ['Within 30 seconds', 'Within 2 minutes', 'Only once they reach the checkout counter'],
        correct_index: 0
      },
      {
        id: 'q-2',
        question: 'What does the L.A.S.T. framework stand for in customer service recovery?',
        options: ['Listen, Apologize, Solve, Thank', 'Look, Act, Smile, Treat', 'Learn, Ask, Share, Talk'],
        correct_index: 0
      }
    ],
    enrolled_count: 36,
    completed_count: 32,
    pass_threshold_percent: 80,
    created_at: new Date(Date.now() - 3600000 * 24 * 14).toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'course-safe-02',
    title: 'Food Hygiene & Allergen Cross-Contact Prevention',
    category: 'Food Safety & Hygiene',
    role_target: 'Kitchen & Food Handlers',
    estimated_minutes: 5,
    status: 'active',
    description: 'Critical temperature danger zones (5°C - 60°C), color-coded board protocols, and sanitization to prevent allergen contamination.',
    lessons: [
      {
        id: 'les-4',
        title: 'Temperature Danger Zone Standards',
        content: 'Bacteria grow fastest between 5°C and 60°C. Cold storage must stay below 4°C, hot display cases must stay above 63°C, and perishables should never remain at room temperature for over 2 hours.'
      },
      {
        id: 'les-5',
        title: 'Color-Coded Chopping Boards',
        content: 'Red boards for raw meat/poultry, Yellow for cooked meats, Green for fresh fruits and vegetables, and White for dairy/bakery items. Never cross-use boards without wash and sanitize cycles.'
      },
      {
        id: 'les-6',
        title: 'Allergen Cross-Contact Defense',
        content: 'When a ticket indicates an allergen alert (nuts, gluten, dairy), use a freshly sanitized prep knife, wash hands thoroughly, and change gloves before assembling the order.'
      }
    ],
    quiz: [
      {
        id: 'q-3',
        question: 'What is the critical food temperature danger zone?',
        options: ['5°C to 60°C', '0°C to 10°C', '65°C to 95°C'],
        correct_index: 0
      },
      {
        id: 'q-4',
        question: 'What must a food handler do immediately upon receiving an allergen-alert order?',
        options: ['Wash hands, change gloves, and use freshly sanitized utensils', 'Just use the normal board if it looks clean', 'Ask the cashier to cancel the order'],
        correct_index: 0
      }
    ],
    enrolled_count: 24,
    completed_count: 22,
    pass_threshold_percent: 80,
    created_at: new Date(Date.now() - 3600000 * 24 * 20).toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'course-pos-03',
    title: 'Cash Counter POS Operations & Payment Security',
    category: 'Cash & Compliance',
    role_target: 'Cashiers & Shift Leads',
    estimated_minutes: 3,
    status: 'active',
    description: 'Opening float verification, dynamic UPI confirmation protocol, counterfeit notes check, and closing settlement handover.',
    lessons: [
      {
        id: 'les-7',
        title: 'Shift Opening Float Counting',
        content: 'Count the opening petty cash float alongside the outgoing shift supervisor. Verify coin denominations and log the verified float amount in the cash book before opening register.'
      },
      {
        id: 'les-8',
        title: 'Dynamic QR Payment Verification',
        content: 'Never accept customer payment confirmation screenshots shown on their personal phones. Always wait for the green checkmark and audible chime on the merchant POS terminal before issuing the printed receipt.'
      }
    ],
    quiz: [
      {
        id: 'q-5',
        question: 'How must cashier staff verify a customer UPI QR payment before handing over goods?',
        options: ['Verify green success checkmark on the store POS terminal screen', 'Accept customer phone screen screenshot', 'Customer verbal confirmation'],
        correct_index: 0
      }
    ],
    enrolled_count: 18,
    completed_count: 17,
    pass_threshold_percent: 80,
    created_at: new Date(Date.now() - 3600000 * 24 * 30).toISOString(),
    updated_at: new Date().toISOString()
  },
  {
    id: 'course-bar-04',
    title: 'Espresso Calibration & Silky Milk Texturing',
    category: 'Barista Craft',
    role_target: 'Baristas & Coffee Leads',
    estimated_minutes: 6,
    status: 'active',
    description: 'Dialing in grind size for 1:2 extraction ratio, steam wand purging, and texturing glossy microfoam at 60-65°C.',
    lessons: [
      {
        id: 'les-9',
        title: 'Morning Dial-in Ratio',
        content: 'Target recipe: 18.0g dry coffee dose yielding 36.0g liquid espresso in 26–30 seconds. If extraction is under 22 seconds, grind finer; if over 34 seconds, grind coarser.'
      },
      {
        id: 'les-10',
        title: 'Purging & Milk Steaming',
        content: 'Purge steam wand before and after each jug. Introduce air for first 3–4 seconds until jug reaches body temperature (37°C), then submerge tip slightly to create a rolling whirlpool until 60–65°C.'
      }
    ],
    quiz: [
      {
        id: 'q-6',
        question: 'What is the target extraction time for an 18g dose yielding 36g espresso?',
        options: ['26 to 30 seconds', '10 to 15 seconds', '45 to 55 seconds'],
        correct_index: 0
      }
    ],
    enrolled_count: 14,
    completed_count: 11,
    pass_threshold_percent: 80,
    created_at: new Date(Date.now() - 3600000 * 24 * 25).toISOString(),
    updated_at: new Date().toISOString()
  }
];

/**
 * Retrieves all frontline training courses
 */
export async function getOpsCourses(companyId = getActiveCompanyId()) {
  const cached = readTenantCache(OPS_COURSES_KEY, companyId);
  if (cached && Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  if (supabase && companyId) {
    try {
      const { data, error } = await supabase
        .from('ops_courses')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_COURSES_KEY, data, companyId);
        return data;
      }
    } catch (_) {}
  }

  writeTenantCache(OPS_COURSES_KEY, DEFAULT_OPS_COURSES, companyId);
  return DEFAULT_OPS_COURSES;
}

/**
 * Saves or updates a training course
 */
export async function saveOpsCourse(courseData, companyId = getActiveCompanyId()) {
  const current = await getOpsCourses(companyId);
  const now = new Date().toISOString();

  const newCourse = {
    ...courseData,
    id: courseData.id || `course-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    status: courseData.status || 'active',
    estimated_minutes: Number(courseData.estimated_minutes) || 5,
    lessons: courseData.lessons || [],
    quiz: courseData.quiz || [],
    enrolled_count: courseData.enrolled_count || 18,
    completed_count: courseData.completed_count !== undefined ? Number(courseData.completed_count) : 0,
    pass_threshold_percent: courseData.pass_threshold_percent || 80,
    created_at: courseData.created_at || now,
    updated_at: now
  };

  const updated = [newCourse, ...current.filter((c) => c.id !== newCourse.id)];
  writeTenantCache(OPS_COURSES_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_courses').upsert(newCourse);
    } catch (_) {}
  }

  return newCourse;
}

/**
 * Submits course quiz completion and updates completed staff count
 */
export async function submitOpsCourseQuiz(courseId, scorePercent, staffName = 'Store Staff', companyId = getActiveCompanyId()) {
  const current = await getOpsCourses(companyId);
  const course = current.find((c) => c.id === courseId);
  if (!course) return null;

  const passed = scorePercent >= (course.pass_threshold_percent || 80);
  const updatedCourse = {
    ...course,
    completed_count: passed ? (course.completed_count || 0) + 1 : (course.completed_count || 0),
    updated_at: new Date().toISOString()
  };

  return saveOpsCourse(updatedCourse, companyId);
}

/**
 * Deletes a training course
 */
export async function deleteOpsCourse(courseId, companyId = getActiveCompanyId()) {
  const current = await getOpsCourses(companyId);
  const updated = current.filter((c) => c.id !== courseId);
  writeTenantCache(OPS_COURSES_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_courses').delete().eq('id', courseId);
    } catch (_) {}
  }

  return true;
}

/* =========================================================================
   BROADCASTS & COMMUNICATIONS (Announcements, Read Receipts, Urgent Alerts)
   ========================================================================= */

const OPS_BROADCASTS_KEY = 'ops_broadcasts';

export const DEFAULT_OPS_BROADCASTS = [
  {
    id: 'bcast-festive-01',
    title: 'Festive Season Extended Operating Hours & Overtime Roster',
    category: 'Operations & Policy',
    priority: 'urgent', // 'urgent' | 'high' | 'normal'
    target_audience: 'All Outlets (Downtown, Westside, Airport)',
    location_id: 'all',
    sender_name: 'Head of Retail Operations',
    sent_at: new Date(Date.now() - 3600000 * 24 * 1).toISOString(),
    requires_acknowledgment: true,
    total_target_count: 32,
    acknowledged_count: 29,
    content: 'Effective Friday through Sunday, store closing hours are extended to 11:30 PM across all high-footfall branches. Overtime compensation is pegged at 1.5x standard hourly rate. All store supervisors must complete shift handover rosters by Thursday 6:00 PM.'
  },
  {
    id: 'bcast-hygiene-02',
    title: 'Mandatory Hand-Washing & Prep Station Sanitization Refresh',
    category: 'Health & Safety',
    priority: 'high',
    target_audience: 'Kitchen & Food Handlers',
    location_id: 'all',
    sender_name: 'Quality & Safety Lead',
    sent_at: new Date(Date.now() - 3600000 * 24 * 3).toISOString(),
    requires_acknowledgment: true,
    total_target_count: 24,
    acknowledged_count: 22,
    content: 'In accordance with seasonal hygiene audit guidelines, all frontline team members must strictly observe the 20-second hand sanitization protocol before handling ingredients, post breaks, and after waste disposal. Station wipe-downs must be logged every 2 hours.'
  },
  {
    id: 'bcast-menu-03',
    title: 'Winter Seasonal Menu & Barista Recipe Guide Released',
    category: 'Product Launch',
    priority: 'normal',
    target_audience: 'Baristas & Store Leads',
    location_id: 'loc-1',
    sender_name: 'Product Development Team',
    sent_at: new Date(Date.now() - 3600000 * 24 * 5).toISOString(),
    requires_acknowledgment: false,
    total_target_count: 18,
    acknowledged_count: 16,
    content: 'Recipe guides for the winter holiday beverages (Cinnamon Spiced Latte, Hazelnut Mocha Crunch) are published in the training hub. Ingredient syrup allocations have arrived at central store storage. Store managers should arrange staff sampling sessions this Wednesday.'
  },
  {
    id: 'bcast-pos-04',
    title: 'Customer UPI Payment Verification Mandatory Protocol',
    category: 'Cash & Compliance',
    priority: 'urgent',
    target_audience: 'Cashiers & Shift Leads',
    location_id: 'all',
    sender_name: 'Finance & Audit Team',
    sent_at: new Date(Date.now() - 3600000 * 24 * 10).toISOString(),
    requires_acknowledgment: true,
    total_target_count: 18,
    acknowledged_count: 18,
    content: 'Strict reminder: Never accept customer phone screenshots for UPI payments. Always verify the green transaction confirmation screen and voice chime on the merchant POS soundbox before handing over goods or receipts.'
  }
];

export async function getOpsBroadcasts(companyId = getActiveCompanyId()) {
  const cached = readTenantCache(OPS_BROADCASTS_KEY, companyId);
  if (cached && Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  if (supabase && companyId) {
    try {
      const { data, error } = await supabase
        .from('ops_broadcasts')
        .select('*')
        .order('sent_at', { ascending: false });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_BROADCASTS_KEY, data, companyId);
        return data;
      }
    } catch (_) {}
  }

  writeTenantCache(OPS_BROADCASTS_KEY, DEFAULT_OPS_BROADCASTS, companyId);
  return DEFAULT_OPS_BROADCASTS;
}

export async function saveOpsBroadcast(broadcastData, companyId = getActiveCompanyId()) {
  const current = await getOpsBroadcasts(companyId);
  const now = new Date().toISOString();

  const newBroadcast = {
    ...broadcastData,
    id: broadcastData.id || `bcast-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    sent_at: broadcastData.sent_at || now,
    priority: broadcastData.priority || 'normal',
    requires_acknowledgment: broadcastData.requires_acknowledgment !== false,
    total_target_count: broadcastData.total_target_count || 24,
    acknowledged_count: broadcastData.acknowledged_count !== undefined ? Number(broadcastData.acknowledged_count) : 0,
    created_at: broadcastData.created_at || now,
    updated_at: now
  };

  const updated = [newBroadcast, ...current.filter((b) => b.id !== newBroadcast.id)];
  writeTenantCache(OPS_BROADCASTS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_broadcasts').upsert(newBroadcast);
    } catch (_) {}
  }

  return newBroadcast;
}

export async function acknowledgeOpsBroadcast(broadcastId, staffName = 'Store Staff', companyId = getActiveCompanyId()) {
  const current = await getOpsBroadcasts(companyId);
  const broadcast = current.find((b) => b.id === broadcastId);
  if (!broadcast) return null;

  const updated = {
    ...broadcast,
    acknowledged_count: Math.min(broadcast.total_target_count || 24, (broadcast.acknowledged_count || 0) + 1),
    updated_at: new Date().toISOString()
  };

  return saveOpsBroadcast(updated, companyId);
}

export async function deleteOpsBroadcast(broadcastId, companyId = getActiveCompanyId()) {
  const current = await getOpsBroadcasts(companyId);
  const updated = current.filter((b) => b.id !== broadcastId);
  writeTenantCache(OPS_BROADCASTS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_broadcasts').delete().eq('id', broadcastId);
    } catch (_) {}
  }

  return true;
}

/* =========================================================================
   AI INSIGHTS & IMAGE VALIDATION (Computer Vision, Anomalies, Executive Digest)
   ========================================================================= */

const OPS_INSIGHTS_KEY = 'ops_ai_insights';

export const DEFAULT_OPS_INSIGHTS = [
  {
    id: 'ai-vis-01',
    title: 'Storefront Planogram Display Image Validation',
    type: 'image_validation', // 'image_validation' | 'anomaly_detection' | 'executive_digest'
    store_name: 'Downtown Flagship',
    location_id: 'loc-1',
    confidence_score: 96,
    status: 'verified', // 'verified' | 'action_required' | 'info'
    severity: 'low',
    detected_features: [
      { label: 'Promotional Table Tiering', confidence: 98, status: 'pass' },
      { label: 'Hero Products Face-Forward', confidence: 95, status: 'pass' },
      { label: 'Acrylic Riser 45° Angle', confidence: 93, status: 'pass' },
      { label: 'A5 Offer Standee Visible', confidence: 97, status: 'pass' }
    ],
    finding: 'Visual merchandising layout matches the approved HQ Summer Beverage Planogram standard with 96% computer-vision fidelity.',
    recommendation: 'Approved for customer display. No corrective adjustments required.',
    created_at: new Date(Date.now() - 3600000 * 2).toISOString()
  },
  {
    id: 'ai-anom-02',
    title: 'Evening Shift Sanitation Anomaly Detected',
    type: 'anomaly_detection',
    store_name: 'Westside Mall',
    location_id: 'loc-2',
    confidence_score: 91,
    status: 'action_required',
    severity: 'high',
    detected_features: [
      { label: 'Closing Routine Completion', confidence: 72, status: 'flag' },
      { label: 'Trash Disposal Checkpoint', confidence: 64, status: 'flag' },
      { label: 'Surface Disinfection Photo', confidence: 80, status: 'pass' }
    ],
    finding: '14% drop in evening shift hygiene SOP completion observed across the past 5 operational cycles at Westside Mall.',
    recommendation: 'Root cause correlates with 9:30 PM peak customer traffic. Recommend scheduling a 15-minute dedicated pre-closing prep block at 10:15 PM.',
    created_at: new Date(Date.now() - 3600000 * 24).toISOString()
  },
  {
    id: 'ai-vis-03',
    title: 'Blast Chiller Door Seal Integrity Inspection',
    type: 'image_validation',
    store_name: 'Metro Airport Hub',
    location_id: 'loc-3',
    confidence_score: 87,
    status: 'action_required',
    severity: 'medium',
    detected_features: [
      { label: 'Gasket Perimeter Seal', confidence: 78, status: 'flag' },
      { label: 'Internal Frost Pattern', confidence: 91, status: 'pass' },
      { label: 'Drainage Line Cleanliness', confidence: 94, status: 'pass' }
    ],
    finding: 'Computer vision analysis flagged moisture condensation along the lower silicone door gasket rim, indicating slight seal leakage.',
    recommendation: 'Preventive wipe-down and gasket silicone tension adjustment recommended to prevent compressor strain.',
    created_at: new Date(Date.now() - 3600000 * 48).toISOString()
  },
  {
    id: 'ai-dig-04',
    title: 'Store Network Weekly Executive Operational Digest',
    type: 'executive_digest',
    store_name: 'All Outlets (Network-wide)',
    location_id: 'all',
    confidence_score: 99,
    status: 'info',
    severity: 'info',
    detected_features: [
      { label: 'Network Checklist Completion', confidence: 92.4, status: 'pass' },
      { label: 'Audits Pass Rate', confidence: 94.0, status: 'pass' },
      { label: 'Resolved Tickets', confidence: 18, status: 'pass' }
    ],
    finding: 'Overall store network compliance reached 92.4% (+3.1% WoW). Downtown Flagship ranked #1 in operational discipline.',
    recommendation: 'Maintain morning routine standardization. Roll out evening checklist micro-training to address closing shift gaps.',
    created_at: new Date(Date.now() - 3600000 * 72).toISOString()
  }
];

export async function getOpsInsights(companyId = getActiveCompanyId()) {
  const cached = readTenantCache(OPS_INSIGHTS_KEY, companyId);
  if (cached && Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  if (supabase && companyId) {
    try {
      const { data, error } = await supabase
        .from('ops_ai_insights')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && data && data.length > 0) {
        writeTenantCache(OPS_INSIGHTS_KEY, data, companyId);
        return data;
      }
    } catch (_) {}
  }

  writeTenantCache(OPS_INSIGHTS_KEY, DEFAULT_OPS_INSIGHTS, companyId);
  return DEFAULT_OPS_INSIGHTS;
}

export async function saveOpsInsight(insightData, companyId = getActiveCompanyId()) {
  const current = await getOpsInsights(companyId);
  const now = new Date().toISOString();

  const newInsight = {
    ...insightData,
    id: insightData.id || `ai-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    status: insightData.status || 'verified',
    confidence_score: insightData.confidence_score !== undefined ? Number(insightData.confidence_score) : 95,
    severity: insightData.severity || 'low',
    detected_features: insightData.detected_features || [],
    created_at: insightData.created_at || now,
    updated_at: now
  };

  const updated = [newInsight, ...current.filter((i) => i.id !== newInsight.id)];
  writeTenantCache(OPS_INSIGHTS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_ai_insights').upsert(newInsight);
    } catch (_) {}
  }

  return newInsight;
}

export async function deleteOpsInsight(insightId, companyId = getActiveCompanyId()) {
  const current = await getOpsInsights(companyId);
  const updated = current.filter((i) => i.id !== insightId);
  writeTenantCache(OPS_INSIGHTS_KEY, updated, companyId);

  if (supabase && companyId) {
    try {
      await supabase.from('ops_ai_insights').delete().eq('id', insightId);
    } catch (_) {}
  }

  return true;
}

