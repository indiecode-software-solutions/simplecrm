import { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Check,
  X,
  Trash2,
  Search,
  ChevronDown,
  Sun,
  Moon,
  ShieldCheck,
  ClipboardCheck,
  Clock,
  CheckCircle2,
  Play,
  RotateCcw,
  Store,
  User
} from 'lucide-react';
import {
  getOpsLocations,
  getOpsTemplates,
  saveOpsTemplate,
  deleteOpsTemplate,
  getOpsTasks,
  saveOpsTask,
  updateOpsTaskStatus,
  deleteOpsTask,
  getOpsRuns,
  submitOpsRun
} from '../../lib/operations';
import '../../styles/operations.css';

export default function ChecklistsTasksView() {
  const [tab, setTab] = useState('checklists'); // 'checklists' | 'tasks'
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [locations, setLocations] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [runs, setRuns] = useState([]);

  // Runner modal state
  const [activeRunner, setActiveRunner] = useState(null);
  const [runnerAnswers, setRunnerAnswers] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // New Checklist modal
  const [isNewChecklistOpen, setIsNewChecklistOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newShift, setNewShift] = useState('morning');
  const [newItems, setNewItems] = useState([
    'Main entrance and glass doors clean',
    'POS terminals online and paper loaded',
    'Chillers and refrigeration in spec'
  ]);

  // New Task modal
  const [isNewTaskOpen, setIsNewTaskOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [locs, tmpls, tsks, rns] = await Promise.all([
        getOpsLocations(),
        getOpsTemplates(),
        getOpsTasks(),
        getOpsRuns()
      ]);
      setLocations(locs || []);
      setTemplates(tmpls || []);
      setTasks(tsks || []);
      setRuns(rns || []);
    } catch (err) {
      console.warn(err);
    }
  };

  const getTodayRun = (templateId) => {
    const todayStr = new Date().toISOString().slice(0, 10);
    return runs.find(
      (r) => r.template_id === templateId && r.created_at?.slice(0, 10) === todayStr
    );
  };

  const getRoutineVisuals = (tmpl) => {
    const shift = (tmpl.shift_target || '').toLowerCase();
    const title = (tmpl.title || '').toLowerCase();

    if (title.includes('hygiene') || title.includes('safety') || title.includes('food')) {
      return {
        type: 'hygiene',
        icon: ShieldCheck,
        shiftName: 'Hygiene SOP',
        duration: '15 mins'
      };
    }
    if (shift === 'morning' || title.includes('morning') || title.includes('opening')) {
      return {
        type: 'morning',
        icon: Sun,
        shiftName: 'Morning Shift',
        duration: '12 mins'
      };
    }
    if (shift === 'evening' || shift === 'night' || title.includes('closing') || title.includes('evening') || title.includes('night') || title.includes('security')) {
      return {
        type: 'closing',
        icon: Moon,
        shiftName: 'Closing Routine',
        duration: '20 mins'
      };
    }
    return {
      type: 'general',
      icon: ClipboardCheck,
      shiftName: tmpl.shift_target ? `${tmpl.shift_target.charAt(0).toUpperCase() + tmpl.shift_target.slice(1)} Shift` : 'Daily Routine',
      duration: '10 mins'
    };
  };

  // Launch Runner
  const handleStartRunner = (tmpl) => {
    const answers = {};
    (tmpl.items || []).forEach((item) => {
      answers[item.id] = { id: item.id, is_passed: true };
    });
    setRunnerAnswers(answers);
    setActiveRunner(tmpl);
  };

  const handleToggleCheckpoint = (itemId, passed) => {
    setRunnerAnswers((prev) => ({
      ...prev,
      [itemId]: { ...prev[itemId], is_passed: passed }
    }));
  };

  const handleSubmitRun = async () => {
    if (!activeRunner) return;
    setIsSubmitting(true);
    try {
      const itemResults = (activeRunner.items || []).map((it) => ({
        id: it.id,
        title: it.title,
        is_passed: runnerAnswers[it.id]?.is_passed !== false,
        auto_create_issue_on_failure: it.auto_create_issue_on_failure !== false
      }));

      await submitOpsRun(
        {
          template_id: activeRunner.id,
          template_title: activeRunner.title,
          shift: activeRunner.shift_target || 'morning',
          submitted_by_name: 'Store Staff'
        },
        itemResults
      );

      const updatedRuns = await getOpsRuns();
      setRuns(updatedRuns);
      setActiveRunner(null);
    } catch (err) {
      console.warn(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Task actions
  const handleToggleTask = async (task) => {
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    await updateOpsTaskStatus(task.id, nextStatus);
    const updated = await getOpsTasks();
    setTasks(updated);
  };

  const handleSaveTask = async (e) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    await saveOpsTask({
      title: newTaskTitle.trim(),
      assigned_to_name: newTaskAssignee.trim()
    });
    const updated = await getOpsTasks();
    setTasks(updated);
    setIsNewTaskOpen(false);
    setNewTaskTitle('');
    setNewTaskAssignee('');
  };

  const handleDeleteTask = async (id) => {
    await deleteOpsTask(id);
    const updated = await getOpsTasks();
    setTasks(updated);
  };

  // Checklist creation
  const handleSaveChecklist = async (e) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const items = newItems
      .filter((t) => t.trim().length > 0)
      .map((t, idx) => ({
        id: `item-${Date.now()}-${idx}`,
        title: t.trim(),
        auto_create_issue_on_failure: true
      }));

    await saveOpsTemplate({
      title: newTitle.trim(),
      shift_target: newShift,
      items
    });
    const updated = await getOpsTemplates();
    setTemplates(updated);
    setIsNewChecklistOpen(false);
    setNewTitle('');
  };

  const handleDeleteChecklist = async (id) => {
    if (!window.confirm('Delete this checklist?')) return;
    await deleteOpsTemplate(id);
    const updated = await getOpsTemplates();
    setTemplates(updated);
  };

  // Filtered lists
  const filteredTemplates = useMemo(() => {
    let list = templates;
    if (selectedLocationId !== 'all') {
      list = list.filter(
        (t) => !t.location_id || t.location_id === selectedLocationId
      );
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.shift_target || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [templates, selectedLocationId, searchQuery]);

  const filteredTasks = useMemo(() => {
    let list = tasks;
    if (selectedLocationId !== 'all') {
      list = list.filter(
        (t) => !t.location_id || t.location_id === selectedLocationId
      );
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.assigned_to_name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [tasks, selectedLocationId, searchQuery]);

  const pendingTasksCount = tasks.filter((t) => t.status !== 'completed').length;

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Clean, No Duplicate Title) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: Direct Mode Switcher Dropdown */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <ClipboardCheck size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={tab}
              onChange={(e) => setTab(e.target.value)}
              title="Switch checklist view"
            >
              <option value="checklists">Checklists ({templates.length})</option>
              <option value="tasks">Tasks ({pendingTasksCount})</option>
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>
        </div>

        {/* Right: Tools & Actions (Search + Outlet Filter + Action CTA) */}
        <div className="ops-header-right">
          <div className="ops-search-wrapper">
            <Search size={14} strokeWidth={1.8} className="ops-search-icon" />
            <input
              type="text"
              className="ops-search-input"
              placeholder={tab === 'checklists' ? 'Search checklists...' : 'Search tasks...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="ops-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="ops-location-select-wrap">
            <Store size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={selectedLocationId}
              onChange={(e) => setSelectedLocationId(e.target.value)}
              title="Filter by outlet"
            >
              <option value="all">All Outlets ({locations.length || 3})</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>

          <button
            type="button"
            className="ops-primary-btn"
            onClick={() => {
              if (tab === 'checklists') {
                setIsNewChecklistOpen(true);
              } else {
                setIsNewTaskOpen(true);
              }
            }}
          >
            <Plus size={14} strokeWidth={2.4} />
            <span>{tab === 'checklists' ? 'New Checklist' : 'New Task'}</span>
          </button>
        </div>
      </header>

      {/* ----------------- SCROLLABLE CONTENT CANVAS (Ghostwhite) ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {/* CHECKLISTS LIST */}
          {tab === 'checklists' && (
            <div className="ops-clean-list">
              {filteredTemplates.length === 0 ? (
                <div className="ops-clean-empty">
                  {searchQuery
                    ? 'No checklists match your search.'
                    : 'No checklists created yet. Click “New Checklist” to add your first routine.'}
                </div>
              ) : (
                filteredTemplates.map((tmpl) => {
                  const todayRun = getTodayRun(tmpl.id);
                  const isCompleted = Boolean(todayRun);
                  const visuals = getRoutineVisuals(tmpl);
                  const RoutineIcon = visuals.icon;

                  return (
                    <div
                      key={tmpl.id}
                      className={`ops-routine-card ${isCompleted ? 'completed' : ''}`}
                    >
                      <div className="ops-routine-card-left">
                        <div className={`ops-routine-icon-box ${visuals.type}`}>
                          <RoutineIcon size={22} strokeWidth={1.8} />
                        </div>

                        <div className="ops-routine-details">
                          <h3 className="ops-routine-title">{tmpl.title}</h3>
                          <div className="ops-routine-meta-row">
                            <span>{tmpl.items?.length || 0} checkpoints</span>
                            <span className="ops-meta-dot">·</span>
                            <span>{visuals.shiftName}</span>
                          </div>
                        </div>
                      </div>

                      <div className="ops-routine-card-right">
                        {isCompleted ? (
                          <div className="ops-status-clean completed">
                            <CheckCircle2 size={14} strokeWidth={2.4} />
                            <span>Completed ({todayRun.score_percent}%)</span>
                          </div>
                        ) : (
                          <div className="ops-status-clean due">
                            <Clock size={14} strokeWidth={2} />
                            <span>Due Today</span>
                          </div>
                        )}

                        <button
                          type="button"
                          className={`ops-run-btn ${isCompleted ? 'secondary' : 'primary'}`}
                          onClick={() => handleStartRunner(tmpl)}
                        >
                          {isCompleted ? (
                            <>
                              <RotateCcw size={13} strokeWidth={2} />
                              <span>Re-run</span>
                            </>
                          ) : (
                            <>
                              <Play size={12} fill="currentColor" strokeWidth={0} />
                              <span>Start Run</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          className="ops-delete-btn"
                          title="Delete checklist"
                          onClick={() => handleDeleteChecklist(tmpl.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TASKS LIST */}
          {tab === 'tasks' && (
            <div className="ops-clean-list">
              {filteredTasks.length === 0 ? (
                <div className="ops-clean-empty">
                  {searchQuery
                    ? 'No tasks match your search.'
                    : 'No tasks scheduled. Click “New Task” to assign one.'}
                </div>
              ) : (
                filteredTasks.map((task) => {
                  const isDone = task.status === 'completed';
                  return (
                    <div
                      key={task.id}
                      className={`ops-task-card ${isDone ? 'completed' : ''}`}
                    >
                      <div className="ops-task-card-left">
                        <button
                          type="button"
                          className={`ops-task-checkbox ${isDone ? 'checked' : ''}`}
                          onClick={() => handleToggleTask(task)}
                          title={isDone ? 'Mark as incomplete' : 'Mark as complete'}
                        >
                          {isDone && <Check size={12} strokeWidth={3} />}
                        </button>

                        <div className="ops-task-details">
                          <span
                            className="ops-task-title"
                            style={{
                              textDecoration: isDone ? 'line-through' : 'none',
                              color: isDone ? '#94a3b8' : '#0f172a'
                            }}
                          >
                            {task.title}
                          </span>
                          <div className="ops-task-meta">
                            <span className="ops-assignee-chip">
                              <User size={13} strokeWidth={1.8} />
                              <span>{task.assigned_to_name || 'Frontline Associate'}</span>
                            </span>
                            <span className="ops-meta-dot">·</span>
                            <span>{isDone ? 'Resolved' : 'Pending resolution'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="ops-task-card-right">
                        <span className={`ops-task-status-clean ${isDone ? 'resolved' : 'pending'}`}>
                          {isDone ? 'Resolved' : 'Pending'}
                        </span>
                        <button
                          type="button"
                          className="ops-delete-btn"
                          title="Delete task"
                          onClick={() => handleDeleteTask(task.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* ----------------- CHECKLIST RUNNER MODAL ----------------- */}
      {activeRunner && (
        <div className="ops-clean-modal-backdrop" onClick={() => setActiveRunner(null)}>
          <div className="ops-clean-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">{activeRunner.title}</h2>
                <p className="ops-clean-modal-sub">
                  <span>{activeRunner.shift_target ? `${activeRunner.shift_target.charAt(0).toUpperCase() + activeRunner.shift_target.slice(1)} Shift` : 'Daily Shift'}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>{activeRunner.items?.length || 0} checkpoints to verify</span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActiveRunner(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body">
              {(activeRunner.items || []).map((item, idx) => {
                const isPassed = runnerAnswers[item.id]?.is_passed !== false;
                return (
                  <div key={item.id || idx} className="ops-clean-item-row">
                    <div className="ops-clean-item-left">
                      <span className="ops-checkpoint-index">{idx + 1}</span>
                      <span className="ops-clean-item-text">{item.title}</span>
                    </div>

                    <div className="ops-clean-toggle-group">
                      <button
                        type="button"
                        className={`ops-clean-toggle-btn pass ${isPassed ? 'active' : ''}`}
                        onClick={() => handleToggleCheckpoint(item.id, true)}
                      >
                        Pass
                      </button>
                      <button
                        type="button"
                        className={`ops-clean-toggle-btn fail ${!isPassed ? 'active' : ''}`}
                        onClick={() => handleToggleCheckpoint(item.id, false)}
                      >
                        Fail
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActiveRunner(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ops-primary-btn"
                style={{ height: 38, padding: '0 18px' }}
                disabled={isSubmitting}
                onClick={handleSubmitRun}
              >
                {isSubmitting ? 'Submitting...' : 'Complete Routine'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- NEW CHECKLIST MODAL ----------------- */}
      {isNewChecklistOpen && (
        <div className="ops-clean-modal-backdrop" onClick={() => setIsNewChecklistOpen(false)}>
          <div className="ops-clean-modal compact" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSaveChecklist}>
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">New Checklist</h2>
                  <p className="ops-clean-modal-sub">
                    Create a standardized shift routine for store teams.
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsNewChecklistOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Routine Title</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Afternoon Hygiene SOP"
                    className="ops-clean-input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                  />
                </div>

                <div className="ops-clean-field">
                  <label className="ops-clean-label">Target Shift</label>
                  <div className="ops-clean-select-wrap">
                    <select
                      className="ops-clean-input"
                      value={newShift}
                      onChange={(e) => setNewShift(e.target.value)}
                    >
                      <option value="morning">Morning Opening</option>
                      <option value="afternoon">Afternoon / Mid-Day</option>
                      <option value="evening">Evening Closing</option>
                    </select>
                    <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
                  </div>
                </div>

                <div className="ops-clean-field">
                  <div className="ops-checkpoint-header">
                    <label className="ops-clean-label">
                      Checkpoints <span className="ops-checkpoint-count">({newItems.length})</span>
                    </label>
                    <button
                      type="button"
                      className="ops-checkpoint-add-btn"
                      onClick={() => setNewItems([...newItems, ''])}
                    >
                      <Plus size={13} strokeWidth={2.4} />
                      <span>Add Checkpoint</span>
                    </button>
                  </div>

                  <div className="ops-checkpoint-list">
                    {newItems.map((it, idx) => (
                      <div key={idx} className="ops-checkpoint-row">
                        <span className="ops-checkpoint-index">{idx + 1}</span>
                        <input
                          type="text"
                          required
                          placeholder="Checkpoint action..."
                          className="ops-clean-input ops-checkpoint-input"
                          value={it}
                          onChange={(e) => {
                            const val = e.target.value;
                            const copy = [...newItems];
                            copy[idx] = val;
                            setNewItems(copy);
                          }}
                        />
                        <button
                          type="button"
                          className="ops-checkpoint-delete-btn"
                          title="Remove checkpoint"
                          disabled={newItems.length <= 1}
                          onClick={() => {
                            if (newItems.length > 1) {
                              setNewItems(newItems.filter((_, i) => i !== idx));
                            }
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsNewChecklistOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn" style={{ height: 38, padding: '0 18px' }}>
                  Create Checklist
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ----------------- NEW TASK MODAL ----------------- */}
      {isNewTaskOpen && (
        <div className="ops-clean-modal-backdrop" onClick={() => setIsNewTaskOpen(false)}>
          <div className="ops-clean-modal compact" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleSaveTask}>
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">New Task</h2>
                  <p className="ops-clean-modal-sub">
                    Assign a one-time or scheduled frontline operational task.
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsNewTaskOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Task Description</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Restock counter displays and sauce sachets"
                    className="ops-clean-input"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                  />
                </div>

                <div className="ops-clean-field">
                  <label className="ops-clean-label">Assignee Name (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Rahul Sharma"
                    className="ops-clean-input"
                    value={newTaskAssignee}
                    onChange={(e) => setNewTaskAssignee(e.target.value)}
                  />
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsNewTaskOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn" style={{ height: 38, padding: '0 18px' }}>
                  Create Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
