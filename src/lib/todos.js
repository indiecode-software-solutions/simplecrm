import { supabase } from './supabase';
import { getActiveCompanyId, readTenantCache, removeTenantCache, writeTenantCache } from './tenant';

const TASKS_STORAGE_KEY = 'crm_task_board_v2';
const COLUMN_LABELS_STORAGE_KEY = 'crm_task_column_labels_v2';
const LEGACY_NOTES_STORAGE_KEY = 'crm_sticky_notes_v2';

export const TASK_PRIORITIES = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'urgent', label: 'Urgent' }
];

const PRIORITY_IDS = TASK_PRIORITIES.map((p) => p.id);
const PRIORITY_WEIGHT = { low: 0, medium: 1, high: 2, urgent: 3 };

const LEGACY_COLOR_TO_PRIORITY = {
  yellow: 'medium',
  green: 'low',
  blue: 'medium',
  red: 'urgent'
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/* -------------------------------------------------------------------------- */
/*  Date helpers (calendar-date semantics, local timezone)                    */
/* -------------------------------------------------------------------------- */

export function nowIso() {
  return new Date().toISOString();
}

export function toLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return null;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getTodayDateKey() {
  return toLocalDateKey(new Date());
}

export function getDateKeyOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalDateKey(d);
}

/**
 * Converts a YYYY-MM-DD date key to an ISO timestamp anchored at local noon.
 * Noon avoids date drift across timezones while keeping the calendar date stable.
 */
export function dateKeyToIso(dateKey) {
  if (!dateKey) return null;
  const parts = String(dateKey).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [year, month, day] = parts;
  const d = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function isoToDateKey(isoString) {
  if (!isoString) return null;
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return null;
  return toLocalDateKey(d);
}

export function formatShortDate(date, includeYear = false) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  const opts = { month: 'short', day: 'numeric' };
  if (includeYear) opts.year = 'numeric';
  return d.toLocaleDateString('en-US', opts);
}

/**
 * Returns a human-friendly due badge for a task: { label, tone }.
 * tone: 'overdue' | 'today' | 'scheduled' | 'none'
 */
export function getTaskDueInfo(dueDate, todayKey = getTodayDateKey()) {
  if (!dueDate) return { label: 'No date', tone: 'none' };
  const due = new Date(dueDate);
  if (isNaN(due.getTime())) return { label: 'No date', tone: 'none' };
  const dueKey = toLocalDateKey(due);
  if (!dueKey) return { label: 'No date', tone: 'none' };

  if (dueKey < todayKey) {
    return { label: `Overdue · ${formatShortDate(due, due.getFullYear() !== new Date().getFullYear())}`, tone: 'overdue' };
  }
  if (dueKey === todayKey) {
    return { label: 'Today', tone: 'today' };
  }
  const tomorrowKey = getDateKeyOffset(1);
  if (dueKey === tomorrowKey) {
    return { label: 'Tomorrow', tone: 'scheduled' };
  }
  return {
    label: formatShortDate(due, due.getFullYear() !== new Date().getFullYear()),
    tone: 'scheduled'
  };
}

export function formatDoneLabel(completedAt) {
  if (!completedAt) return 'Done';
  const d = new Date(completedAt);
  if (isNaN(d.getTime())) return 'Done';
  return `Done ${formatShortDate(d, d.getFullYear() !== new Date().getFullYear())}`;
}

/* -------------------------------------------------------------------------- */
/*  Task normalization & column logic                                         */
/* -------------------------------------------------------------------------- */

export const TASK_COLUMNS = [
  { id: 'todo', label: 'To Do' },
  { id: 'working', label: 'In Progress' },
  { id: 'done', label: 'Done' }
];

const COLUMN_DEFAULT_LABELS = Object.fromEntries(TASK_COLUMNS.map((col) => [col.id, col.label]));

/**
 * Returns the three to-do columns (To Do / In Progress / Done) with any
 * company-customized labels applied. Column IDs stay fixed so task stages
 * never change when a column is renamed.
 */
export function getTaskColumns() {
  const saved = readTenantCache(COLUMN_LABELS_STORAGE_KEY, {});
  const labels = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  return TASK_COLUMNS.map((column) => {
    const custom = typeof labels[column.id] === 'string' ? labels[column.id].trim() : '';
    return { ...column, label: custom || column.label };
  });
}

/**
 * Renames a board column (display only). Empty or default names reset it.
 */
export function setTaskColumnLabel(columnId, label) {
  if (!TASK_COLUMNS.some((col) => col.id === columnId)) return getTaskColumns();
  const saved = readTenantCache(COLUMN_LABELS_STORAGE_KEY, {});
  const next = saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {};
  const clean = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 28);
  if (!clean || clean === COLUMN_DEFAULT_LABELS[columnId]) {
    delete next[columnId];
  } else {
    next[columnId] = clean;
  }
  writeTenantCache(COLUMN_LABELS_STORAGE_KEY, Object.keys(next).length > 0 ? next : null);
  return getTaskColumns();
}

export function normalizePriority(value) {
  if (PRIORITY_IDS.includes(value)) return value;
  return LEGACY_COLOR_TO_PRIORITY[value] || 'medium';
}

export function getPriorityWeight(priority) {
  return PRIORITY_WEIGHT[priority] ?? 1;
}

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const TASK_STAGE_IDS = ['todo', 'working', 'done'];

function isLegacyStage(stageId) {
  return !TASK_STAGE_IDS.includes(stageId);
}

function normalizeTask(row) {
  const completed = Boolean(row.is_completed) || row.stage_id === 'done';
  const stageId = completed ? 'done' : row.stage_id === 'working' ? 'working' : 'todo';
  return {
    id: String(row.id),
    title: row.title || '',
    description: row.description || '',
    stageId,
    priority: normalizePriority(row.priority),
    dueDate: row.due_date || null,
    completed,
    completedAt: row.completed_at || null,
    createdAt: row.created_at || new Date().toISOString(),
    createdBy: row.created_by || '',
    sortOrder: row.sort_order ?? 0,
    listId: row.list_id || null,
    leadId: row.lead_id || null,
    leadName: row.lead_name || ''
  };
}

/**
 * Which board column a task belongs in. Columns are purely statuses — due dates
 * never move a task between columns on their own.
 */
export function getTaskColumn(task) {
  if (!task) return 'todo';
  if (task.completed || task.stageId === 'done') return 'done';
  if (task.stageId === 'working') return 'working';
  return 'todo';
}

/**
 * Patch required to move a task to a target column. Due dates are left
 * untouched — status and schedule are independent.
 */
export function getColumnPatch(task, targetColumn) {
  if (targetColumn === 'done') {
    return {
      stageId: 'done',
      completed: true,
      completedAt: new Date().toISOString()
    };
  }

  return {
    stageId: targetColumn === 'working' ? 'working' : 'todo',
    completed: false,
    completedAt: null
  };
}

/* -------------------------------------------------------------------------- */
/*  Cache                                                                      */
/* -------------------------------------------------------------------------- */

export function getCachedTasks() {
  const cached = readTenantCache(TASKS_STORAGE_KEY, []);
  return Array.isArray(cached) ? cached : [];
}

export function setCachedTasks(tasks) {
  writeTenantCache(TASKS_STORAGE_KEY, tasks);
}

/* -------------------------------------------------------------------------- */
/*  Legacy sticky-notes migration                                              */
/* -------------------------------------------------------------------------- */

function legacyChecklistToText(rawDescription) {
  try {
    const parsed = JSON.parse(rawDescription || '[]');
    if (!Array.isArray(parsed)) return '';
    return parsed
      .map((item) => (item && typeof item.text === 'string' ? item.text.trim() : ''))
      .filter(Boolean)
      .join('\n');
  } catch {
    return '';
  }
}

function buildLegacyTaskFields(row) {
  const isChecklist = row.stage_id === 'checklist';
  const rawDescription = row.description || '';
  const description = isChecklist ? legacyChecklistToText(rawDescription) : rawDescription.trim();

  let title = String(row.title || '').trim();
  if (!title && description) {
    title = description.split('\n')[0].trim().slice(0, 80);
  }

  return {
    title,
    description,
    due_date: row.due_date || null,
    priority: normalizePriority(row.priority),
    stage_id: 'todo',
    is_completed: false,
    completed_at: null
  };
}

/**
 * Moves any legacy sticky notes cached on this device into the task board
 * (placed in To Do) and clears the old cache entry.
 */
async function migrateLegacyLocalNotes(companyId) {
  const cachedNotes = readTenantCache(LEGACY_NOTES_STORAGE_KEY, null, companyId);
  if (!Array.isArray(cachedNotes) || cachedNotes.length === 0) {
    if (cachedNotes === null) return;
    removeTenantCache(LEGACY_NOTES_STORAGE_KEY, companyId);
    return;
  }

  const rows = [];

  cachedNotes.forEach((note) => {
    const isChecklist = Boolean(note?.isChecklist);
    const checklistText = isChecklist
      ? (note.checklist || [])
          .map((item) => (item && typeof item.text === 'string' ? item.text.trim() : ''))
          .filter(Boolean)
          .join('\n')
      : '';
    const description = isChecklist ? checklistText : String(note?.content || '').trim();
    let title = String(note?.title || '').trim();
    if (!title && description) {
      title = description.split('\n')[0].trim().slice(0, 80);
    }
    if (!title && !description) return;

    const id = UUID_REGEX.test(String(note?.id || '')) ? String(note.id) : generateUuid();
    const createdBy = note?.createdBy || 'Me';

    rows.push({
      id,
      company_id: companyId,
      title,
      description,
      stage_id: 'todo',
      priority: normalizePriority(note?.color),
      due_date: null,
      is_completed: false,
      completed_at: null,
      created_by: createdBy,
      created_at: note?.createdAt || new Date().toISOString(),
      sort_order: 0
    });
  });

  if (rows.length > 0) {
    try {
      const { error } = await supabase
        .from('crm_todos')
        .upsert(rows, { onConflict: 'id' });
      if (error) return;
    } catch (err) {
      console.warn('Failed migrating cached notes to tasks:', err);
      return;
    }
  }

  removeTenantCache(LEGACY_NOTES_STORAGE_KEY, companyId);
}

/**
 * Converts legacy DB note rows into To Do tasks in place.
 * Empty auto-created placeholder notes are removed instead of becoming blank cards.
 */
async function migrateLegacyDbRows(rows, companyId) {
  const legacyRows = (rows || []).filter((row) => isLegacyStage(row.stage_id));
  if (legacyRows.length === 0) return rows || [];

  const convertedById = new Map();
  const emptyIds = [];

  legacyRows.forEach((row) => {
    const fields = buildLegacyTaskFields(row);
    if (!fields.title && !fields.description) {
      emptyIds.push(row.id);
      return;
    }
    convertedById.set(String(row.id), { ...row, ...fields });
  });

  await Promise.all(
    Array.from(convertedById.values()).map(async (converted) => {
      try {
        await supabase
          .from('crm_todos')
          .update({
            title: converted.title,
            description: converted.description,
            stage_id: converted.stage_id,
            priority: converted.priority,
            due_date: converted.due_date,
            is_completed: false,
            completed_at: null
          })
          .eq('id', converted.id)
          .eq('company_id', companyId);
      } catch (err) {
        console.warn('Failed converting legacy note to task:', err);
      }
    })
  );

  if (emptyIds.length > 0) {
    try {
      await supabase
        .from('crm_todos')
        .delete()
        .in('id', emptyIds)
        .eq('company_id', companyId);
    } catch (err) {
      console.warn('Failed removing empty placeholder notes:', err);
    }
  }

  return (rows || [])
    .filter((row) => !emptyIds.includes(row.id))
    .map((row) => convertedById.get(String(row.id)) || row);
}

/* -------------------------------------------------------------------------- */
/*  CRUD                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Fetch all tasks for the active company, migrating any legacy notes first.
 * Falls back to the tenant cache when offline/unavailable.
 */
export async function fetchTasks() {
  const companyId = getActiveCompanyId();
  if (!companyId) return getCachedTasks();

  await migrateLegacyLocalNotes(companyId);

  try {
    const { data, error } = await supabase
      .from('crm_todos')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: true });

    if (error) throw error;

    const migratedRows = await migrateLegacyDbRows(data || [], companyId);
    const tasks = migratedRows.map(normalizeTask);
    writeTenantCache(TASKS_STORAGE_KEY, tasks, companyId);
    return tasks;
  } catch (err) {
    console.warn('Could not fetch tasks:', err);
    return getCachedTasks();
  }
}

function taskToDbPayload(task, companyId) {
  const payload = {
    title: task.title || '',
    description: task.description || '',
    stage_id: task.completed ? 'done' : task.stageId || 'todo',
    priority: normalizePriority(task.priority),
    due_date: task.dueDate || null,
    is_completed: Boolean(task.completed),
    completed_at: task.completed ? task.completedAt || new Date().toISOString() : null
  };
  if (companyId) payload.company_id = companyId;
  return payload;
}

/**
 * Create a task optimistically (instant local cache + background Supabase insert).
 */
export function createTask({
  title = '',
  description = '',
  dueDate = null,
  priority = 'medium',
  stageId = 'todo',
  completed = false,
  completedAt = null,
  currentUser = null
}) {
  const now = new Date().toISOString();
  const newTask = {
    id: generateUuid(),
    title: title.trim(),
    description: (description || '').trim(),
    stageId: completed ? 'done' : stageId,
    priority: normalizePriority(priority),
    dueDate: dueDate || null,
    completed: Boolean(completed),
    completedAt: completed ? completedAt || now : null,
    createdAt: now,
    createdBy: currentUser?.name || currentUser?.email || 'Me',
    sortOrder: 0,
    listId: null,
    leadId: null,
    leadName: ''
  };

  setCachedTasks([...getCachedTasks(), newTask]);

  (async () => {
    try {
      const companyId = getActiveCompanyId();
      if (!companyId) return;
      const payload = {
        ...taskToDbPayload(newTask, companyId),
        id: newTask.id,
        created_by: newTask.createdBy,
        created_at: newTask.createdAt,
        sort_order: 0
      };
      const { error } = await supabase.from('crm_todos').insert([payload]);
      if (error) console.warn('Failed to insert task:', error);
    } catch (err) {
      console.warn('Failed to insert task:', err);
    }
  })();

  return newTask;
}

function patchToDbPayload(changes) {
  const payload = {};
  if (changes.title !== undefined) payload.title = changes.title;
  if (changes.description !== undefined) payload.description = changes.description;
  if (changes.stageId !== undefined) payload.stage_id = changes.stageId;
  if (changes.priority !== undefined) payload.priority = normalizePriority(changes.priority);
  if (changes.dueDate !== undefined) payload.due_date = changes.dueDate || null;
  if (changes.completed !== undefined) payload.is_completed = Boolean(changes.completed);
  if (changes.completedAt !== undefined) payload.completed_at = changes.completedAt || null;
  if (changes.sortOrder !== undefined) payload.sort_order = changes.sortOrder;
  if (changes.leadId !== undefined) payload.lead_id = changes.leadId || null;
  if (changes.leadName !== undefined) payload.lead_name = changes.leadName || '';

  // Keep completion columns and stage consistent for older consumers/backups.
  if (payload.is_completed === true) {
    if (payload.stage_id === undefined) payload.stage_id = 'done';
    if (payload.completed_at === undefined) {
      payload.completed_at = new Date().toISOString();
    }
  } else if (payload.is_completed === false) {
    payload.completed_at = null;
    if (payload.stage_id === undefined || payload.stage_id === 'done') {
      payload.stage_id = 'todo';
    }
  }
  if (payload.stage_id === 'done' && payload.is_completed === undefined) {
    payload.is_completed = true;
    if (payload.completed_at === undefined) payload.completed_at = new Date().toISOString();
  }
  return payload;
}

/**
 * Update a task optimistically (instant local cache + Supabase update).
 */
export async function updateTask(id, changes) {
  const current = getCachedTasks();
  let updatedTask = null;

  const updatedList = current.map((task) => {
    if (task.id !== id) return task;
    updatedTask = { ...task, ...changes };
    if (updatedTask.completed) {
      updatedTask.stageId = 'done';
      if (!updatedTask.completedAt) updatedTask.completedAt = new Date().toISOString();
    } else if (changes.completed === false) {
      updatedTask.completedAt = null;
      if (updatedTask.stageId === 'done') updatedTask.stageId = 'todo';
    }
    return updatedTask;
  });

  if (updatedTask) {
    setCachedTasks(updatedList);
  }

  try {
    const companyId = getActiveCompanyId();
    if (!companyId) return updatedTask;
    const payload = patchToDbPayload(changes);
    if (Object.keys(payload).length > 0) {
      const { error } = await supabase
        .from('crm_todos')
        .update(payload)
        .eq('id', id)
        .eq('company_id', companyId);
      if (error) console.warn('Failed to update task:', error);
    }
  } catch (err) {
    console.warn('Failed to update task:', err);
  }

  return updatedTask;
}

/**
 * Delete a task optimistically (instant local cache + Supabase delete).
 */
export function deleteTask(id) {
  const current = getCachedTasks();
  setCachedTasks(current.filter((task) => task.id !== id));

  (async () => {
    try {
      const companyId = getActiveCompanyId();
      if (!companyId) return;
      const { error } = await supabase
        .from('crm_todos')
        .delete()
        .eq('id', id)
        .eq('company_id', companyId);
      if (error) console.warn('Failed to delete task:', error);
    } catch (err) {
      console.warn('Failed to delete task:', err);
    }
  })();

  return true;
}

/**
 * Subscribe to company task changes from other sessions/devices.
 */
export function subscribeToTaskChanges(companyId, onChange) {
  if (!companyId || typeof onChange !== 'function') return null;
  try {
    return supabase
      .channel(`todo-board-${companyId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'crm_todos',
          filter: `company_id=eq.${companyId}`
        },
        () => onChange()
      )
      .subscribe();
  } catch (err) {
    console.warn('Could not subscribe to task changes:', err);
    return null;
  }
}

export function unsubscribeFromTaskChanges(channel) {
  if (!channel) return;
  try {
    supabase.removeChannel(channel);
  } catch {
    // ignore subscription cleanup failures
  }
}
