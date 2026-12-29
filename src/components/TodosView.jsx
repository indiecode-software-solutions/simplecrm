import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  Flag,
  Ghost,
  ListTodo,
  Pencil,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import {
  createTask,
  dateKeyToIso,
  deleteTask,
  fetchTasks,
  formatDoneLabel,
  getCachedTasks,
  getColumnPatch,
  getDateKeyOffset,
  getPriorityWeight,
  getTaskColumn,
  getTaskColumns,
  getTaskDueInfo,
  getTodayDateKey,
  isoToDateKey,
  setTaskColumnLabel,
  subscribeToTaskChanges,
  unsubscribeFromTaskChanges,
  updateTask
} from '../lib/todos';
import { getActiveCompanyId } from '../lib/tenant';
import '../styles/todos.css';

const COLUMN_EMPTY_LABELS = {
  todo: 'No tasks to do',
  working: 'No tasks in progress',
  done: 'No tasks done yet'
};

const COLUMN_ORDER = ['todo', 'working', 'done'];

function compareDueDates(a, b) {
  const aKey = isoToDateKey(a.dueDate);
  const bKey = isoToDateKey(b.dueDate);
  if (aKey && bKey && aKey !== bKey) return aKey.localeCompare(bKey);
  if (aKey && !bKey) return -1;
  if (!aKey && bKey) return 1;
  return 0;
}

function comparePriority(a, b) {
  return getPriorityWeight(b.priority) - getPriorityWeight(a.priority);
}

function compareCreated(a, b) {
  return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
}

function getCaretOffsetFromPoint(x, y) {
  if (typeof document === 'undefined') return null;
  try {
    if (typeof document.caretRangeFromPoint === 'function') {
      const range = document.caretRangeFromPoint(x, y);
      if (range?.startContainer?.nodeType === Node.TEXT_NODE) {
        return range.startOffset;
      }
    }
    if (typeof document.caretPositionFromPoint === 'function') {
      const position = document.caretPositionFromPoint(x, y);
      if (position?.offsetNode?.nodeType === Node.TEXT_NODE) {
        return position.offset;
      }
    }
  } catch {
    // Fall back to the end of the title below.
  }
  return null;
}

export default function TodosView({ currentUser, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  const [tasks, setTasks] = useState(() =>
    Array.isArray(tourDemoData?.todos) ? tourDemoData.todos : getCachedTasks()
  );
  const [, setColumnVersion] = useState(0);
  const columns = getTaskColumns();
  const [searchQuery, setSearchQuery] = useState('');

  const [editingTaskId, setEditingTaskId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');
  const editCancelledRef = useRef(false);
  const inlineTitleInputRef = useRef(null);
  const inlineTitleCaretRef = useRef(null);
  const cardDateInputRefs = useRef({});

  const [renamingColumnId, setRenamingColumnId] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const renameCancelledRef = useRef(false);

  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [dragOverColumn, setDragOverColumn] = useState(null);
  const [animatingTasks, setAnimatingTasks] = useState({});
  const justDraggedRef = useRef(false);
  const [openStageTaskId, setOpenStageTaskId] = useState(null);
  const [stageMenuDirection, setStageMenuDirection] = useState('down');

  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDueKey, setQuickDueKey] = useState(''); // '' | today | tomorrow
  const [quickPriority, setQuickPriority] = useState('medium'); // 'medium' | 'high' | 'urgent'
  const boardRef = useRef(null);
  const quickInputRef = useRef(null);
  const quickDateInputRef = useRef(null);

  // Keeps due-date badges and sorting accurate as the day rolls over.
  const [todayKey, setTodayKey] = useState(() => getTodayDateKey());
  useEffect(() => {
    const refreshTodayKey = () => setTodayKey(getTodayDateKey());
    const interval = setInterval(refreshTodayKey, 60000);
    document.addEventListener('visibilitychange', refreshTodayKey);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshTodayKey);
    };
  }, []);

  // Load tasks + live updates from other sessions/devices
  useEffect(() => {
    if (isTourDemo) return undefined;
    let isMounted = true;

    const loadTasks = async () => {
      const data = await fetchTasks();
      if (isMounted) setTasks(data);
    };

    loadTasks();

    const companyId = getActiveCompanyId();
    const channel = subscribeToTaskChanges(companyId, () => {
      loadTasks();
    });

    const handlePullRefresh = () => {
      loadTasks();
    };
    window.addEventListener('crm-pull-refresh', handlePullRefresh);

    return () => {
      isMounted = false;
      window.removeEventListener('crm-pull-refresh', handlePullRefresh);
      unsubscribeFromTaskChanges(channel);
    };
  }, [isTourDemo]);

  // Auto-open/close inline Quick Add during the Guided Tour
  useEffect(() => {
    if (!isTourDemo) return undefined;
    const handleTourStep = (e) => {
      const { active, stepId } = e?.detail || {};
      if (active && stepId === 'todos-quick-add') {
        setIsQuickAddOpen(true);
        setQuickTitle('Confirm Q4 demo slots with team');
        setQuickPriority('high');
        setQuickDueKey(todayKey);
      } else {
        setIsQuickAddOpen(false);
        setQuickTitle('');
        setQuickPriority('medium');
        setQuickDueKey('');
      }
    };
    window.addEventListener('crm-tour-step-change', handleTourStep);
    return () => window.removeEventListener('crm-tour-step-change', handleTourStep);
  }, [isTourDemo, todayKey]);

  // Close the card status dropdown on outside click.
  useEffect(() => {
    if (!openStageTaskId) return;
    const handleOutsideClick = () => setOpenStageTaskId(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, [openStageTaskId]);

  // Grow the inline title editor as the title wraps while typing.
  useLayoutEffect(() => {
    const el = inlineTitleInputRef.current;
    if (!el || !editingTaskId) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [editingTaskId, editingTitle]);

  // Start editing at the clicked character, or at the end when unavailable.
  useLayoutEffect(() => {
    const el = inlineTitleInputRef.current;
    if (!el || !editingTaskId) return;
    const clickedOffset = inlineTitleCaretRef.current;
    inlineTitleCaretRef.current = null;
    const caret = typeof clickedOffset === 'number'
      ? Math.min(Math.max(clickedOffset, 0), el.value.length)
      : el.value.length;
    el.focus();
    el.setSelectionRange(caret, caret);
  }, [editingTaskId]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter(
      (task) =>
        (task.title || '').toLowerCase().includes(q) ||
        (task.description || '').toLowerCase().includes(q)
    );
  }, [tasks, searchQuery]);

  const draggedTask = useMemo(() => {
    if (!draggedTaskId) return null;
    return tasks.find((task) => task.id === draggedTaskId) || null;
  }, [draggedTaskId, tasks]);

  const columnTasks = useMemo(() => {
    const grouped = { todo: [], working: [], done: [] };

    filteredTasks.forEach((task) => {
      const columnId = getTaskColumn(task);
      if (!grouped[columnId]) grouped[columnId] = [];
      grouped[columnId].push(task);
    });

    Object.keys(grouped).forEach((colId) => {
      if (colId === 'done') {
        grouped[colId].sort((a, b) => {
          const aTime = new Date(a.completedAt || a.createdAt || 0).getTime();
          const bTime = new Date(b.completedAt || b.createdAt || 0).getTime();
          return bTime - aTime;
        });
      } else {
        grouped[colId].sort((a, b) => compareDueDates(a, b) || comparePriority(a, b) || compareCreated(a, b));
      }
    });

    return grouped;
  }, [filteredTasks]);

  const startInlineEdit = (task, caretOffset = null) => {
    editCancelledRef.current = false;
    inlineTitleCaretRef.current = caretOffset;
    setEditingTaskId(task.id);
    setEditingTitle(task.title || '');
  };

  const commitInlineEdit = (task) => {
    if (editingTaskId !== task.id) return;
    if (editCancelledRef.current) {
      editCancelledRef.current = false;
      setEditingTaskId(null);
      setEditingTitle('');
      return;
    }
    const trimmed = editingTitle.trim();
    if (trimmed && trimmed !== (task.title || '')) {
      applyTaskChanges(task.id, { title: trimmed });
    }
    setEditingTaskId(null);
    setEditingTitle('');
  };

  const handleInlineEditKeyDown = (e, task) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      editCancelledRef.current = true;
      setEditingTaskId(null);
      setEditingTitle('');
    }
  };

  const handleCyclePriority = (task) => {
    const current = task.priority || 'medium';
    const next = current === 'medium' || current === 'low' ? 'high' : current === 'high' ? 'urgent' : 'medium';
    applyTaskChanges(task.id, { priority: next });
  };

  const openCardDatePicker = (taskId) => {
    const el = cardDateInputRefs.current[taskId];
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // fallback below
      }
    }
    el.focus();
    el.click();
  };

  const applyTaskChanges = useCallback((id, changes) => {
    setTasks((prev) =>
      prev.map((task) => {
        if (task.id !== id) return task;
        const next = { ...task, ...changes };
        if (next.completed) {
          next.stageId = 'done';
          if (!next.completedAt) next.completedAt = new Date().toISOString();
        } else if (changes.completed === false) {
          next.completedAt = null;
          if (next.stageId === 'done') next.stageId = 'todo';
        }
        return next;
      })
    );
    if (!isTourDemo) {
      updateTask(id, changes);
    }
  }, [isTourDemo]);

  const handleMove = useCallback(
    (task, targetColumn) => {
      const currentColumn = getTaskColumn(task);
      if (currentColumn === targetColumn) return;

      const changes = getColumnPatch(task, targetColumn);
      const currentIndex = COLUMN_ORDER.indexOf(currentColumn);
      const targetIndex = COLUMN_ORDER.indexOf(targetColumn);
      const direction = targetIndex >= currentIndex ? 'right' : 'left';

      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        applyTaskChanges(task.id, changes);
        return;
      }

      // Match the leads board: slide the card out of its current column, move
      // it, then slide it into the target column.
      setAnimatingTasks((prev) => ({
        ...prev,
        [task.id]: { direction, phase: 'exit' }
      }));

      setTimeout(() => {
        applyTaskChanges(task.id, changes);
        setAnimatingTasks((prev) => ({
          ...prev,
          [task.id]: { direction, phase: 'enter' }
        }));

        setTimeout(() => {
          setAnimatingTasks((prev) => {
            const next = { ...prev };
            delete next[task.id];
            return next;
          });
        }, 260);
      }, 220);
    },
    [applyTaskChanges]
  );

  /* --------------------------- Column renaming --------------------------- */

  const startColumnRename = (col) => {
    renameCancelledRef.current = false;
    setRenamingColumnId(col.id);
    setRenameValue(col.label);
  };

  const commitColumnRename = () => {
    if (!renamingColumnId) return;
    if (renameCancelledRef.current) {
      renameCancelledRef.current = false;
      return;
    }
    if (!isTourDemo) {
      const columnId = renamingColumnId;
      const nextLabel = renameValue;
      setTaskColumnLabel(columnId, nextLabel);
      setColumnVersion((v) => v + 1);
    }
    setRenamingColumnId(null);
    setRenameValue('');
  };

  const handleRenameKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      renameCancelledRef.current = true;
      setRenamingColumnId(null);
      setRenameValue('');
    }
  };

  const handleDeleteTask = (id) => {
    if (!isTourDemo) {
      deleteTask(id);
    }
    setTasks((prev) => prev.filter((task) => task.id !== id));
    if (editingTaskId === id) {
      setEditingTaskId(null);
      setEditingTitle('');
    }
  };

  /* ----------------------------- Drag & Drop ----------------------------- */

  const handleDragStart = (e, task) => {
    if (window.matchMedia('(max-width: 768px)').matches) {
      e.preventDefault();
      return;
    }
    if (e.target.closest('button, input, textarea, select, a')) {
      e.preventDefault();
      return;
    }
    setDraggedTaskId(task.id);
    setOpenStageTaskId(null);
    justDraggedRef.current = true;
    e.dataTransfer.setData('text/plain', task.id);
    e.dataTransfer.effectAllowed = 'move';

    const cardElement = e.currentTarget;
    if (cardElement && e.dataTransfer.setDragImage) {
      const rect = cardElement.getBoundingClientRect();
      const offsetX = Math.min(Math.max(20, e.clientX - rect.left), rect.width - 20);
      const offsetY = Math.min(Math.max(16, e.clientY - rect.top), rect.height - 16);
      e.dataTransfer.setDragImage(cardElement, offsetX, offsetY);
    }
  };

  const handleDragEnd = () => {
    setDraggedTaskId(null);
    setDragOverColumn(null);
    setTimeout(() => {
      justDraggedRef.current = false;
    }, 150);
  };

  const handleColumnDragOver = (e, columnId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumn !== columnId) setDragOverColumn(columnId);
  };

  const handleColumnDragLeave = (e, columnId) => {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    if (dragOverColumn === columnId) setDragOverColumn(null);
  };

  const handleColumnDrop = (e, columnId) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData('text/plain') || draggedTaskId;
    setDragOverColumn(null);
    setDraggedTaskId(null);
    const task = tasks.find((item) => item.id === taskId);
    if (task) handleMove(task, columnId);
  };

  /* ------------------------------- Render -------------------------------- */

  const renderCard = (task, isTourFirstCard = false) => {
    const dueInfo = getTaskDueInfo(task.dueDate, todayKey);
    const priority = task.priority || 'medium';
    const showDueBadge = task.completed || dueInfo.tone !== 'none';
    const isEditing = editingTaskId === task.id;
    const dueDateValue = isoToDateKey(task.dueDate) || '';
    const currentColumnId = getTaskColumn(task);
    const currentColumnLabel =
      columns.find((col) => col.id === currentColumnId)?.label || 'To Do';
    const isStageMenuOpen = openStageTaskId === task.id;
    const animation = animatingTasks[task.id];
    let animationClass = '';
    if (animation?.phase === 'exit') {
      animationClass = animation.direction === 'right' ? 'todo-card-slide-out-right' : 'todo-card-slide-out-left';
    } else if (animation?.phase === 'enter') {
      animationClass = animation.direction === 'right' ? 'todo-card-slide-in-right' : 'todo-card-slide-in-left';
    }

    return (
      <article
        key={task.id}
        data-tour={isTourFirstCard ? 'todos-first-card' : undefined}
        className={`todo-card ${animationClass} ${task.completed ? 'is-done' : ''} ${draggedTaskId === task.id ? 'is-dragging' : ''} ${!task.completed && dueInfo.tone === 'overdue' ? 'is-overdue' : ''} ${isStageMenuOpen ? 'is-stage-menu-open' : ''}`}
        draggable={!isEditing}
        onDragStart={(e) => handleDragStart(e, task)}
        onDragEnd={handleDragEnd}
      >
        <div className="todo-card-body-area">
          {isEditing ? (
            <textarea
              ref={inlineTitleInputRef}
              className="todo-card-title-input"
              value={editingTitle}
              onChange={(e) => setEditingTitle(e.target.value)}
              onBlur={() => commitInlineEdit(task)}
              onKeyDown={(e) => handleInlineEditKeyDown(e, task)}
              onMouseDown={(e) => e.stopPropagation()}
              rows={1}
              maxLength={160}
              autoFocus
              aria-label="Edit task title"
            />
          ) : (
            <div
              className={`todo-card-title ${task.completed ? 'is-done' : ''}`}
              onClick={(e) => {
                if (justDraggedRef.current) return;
                startInlineEdit(task, getCaretOffsetFromPoint(e.clientX, e.clientY));
              }}
              title="Click to edit"
            >
              {task.title || 'Untitled task'}
            </div>
          )}
        </div>

        <div className="todo-card-footer">
          <div className="todo-card-footer-date">
            {task.completed ? (
              <span className="todo-card-footer-label tone-done">
                {formatDoneLabel(task.completedAt)}
              </span>
            ) : (
              <>
                <button
                  type="button"
                  className={`todo-card-date-btn ${dueInfo.tone !== 'none' ? `tone-${dueInfo.tone}` : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    openCardDatePicker(task.id);
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  title={dueDateValue ? 'Change due date' : 'Set due date'}
                  aria-label="Set due date"
                >
                  <Calendar size={12} strokeWidth={1.9} />
                  <span>{showDueBadge ? dueInfo.label : 'No date'}</span>
                </button>
                <input
                  ref={(el) => {
                    if (el) cardDateInputRefs.current[task.id] = el;
                    else delete cardDateInputRefs.current[task.id];
                  }}
                  type="date"
                  className="todo-quick-date-hidden"
                  value={dueDateValue}
                  onChange={(e) => {
                    const nextKey = e.target.value;
                    applyTaskChanges(task.id, { dueDate: nextKey ? dateKeyToIso(nextKey) : null });
                  }}
                  tabIndex={-1}
                  aria-hidden="true"
                />
              </>
            )}
          </div>

          <div className="todo-card-footer-actions">
            {!task.completed && (
              <button
                type="button"
                className={`todo-card-footer-btn todo-card-footer-flag ${priority === 'high' ? 'prio-high' : priority === 'urgent' ? 'prio-urgent' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleCyclePriority(task);
                }}
                onMouseDown={(e) => e.stopPropagation()}
                title={`Priority: ${priority === 'urgent' ? 'Urgent' : priority === 'high' ? 'High' : 'Normal'} (click to change)`}
                aria-label="Change priority"
              >
                <Flag size={13} strokeWidth={2} />
              </button>
            )}
            <div
              className="todo-card-stage-dropdown-wrap"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className={`todo-card-footer-btn todo-card-stage-btn ${isStageMenuOpen ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const spaceBelow = window.innerHeight - rect.bottom;
                  setStageMenuDirection(spaceBelow < 300 ? 'up' : 'down');
                  setOpenStageTaskId((prev) => (prev === task.id ? null : task.id));
                }}
                onMouseDown={(e) => e.stopPropagation()}
                title="Change status"
                aria-label={`Change status (currently ${currentColumnLabel})`}
                aria-haspopup="menu"
                aria-expanded={isStageMenuOpen}
              >
                <span className="todo-card-stage-label">{currentColumnLabel}</span>
                <ChevronDown size={11} strokeWidth={2} className="todo-card-stage-chevron" />
              </button>

              {isStageMenuOpen && (
                <div
                  className={`todo-card-stage-menu ${stageMenuDirection === 'up' ? 'drop-up' : ''}`}
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                >
                  {columns.map((col) => {
                    const isCurrent = currentColumnId === col.id;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isCurrent}
                        className={`todo-card-stage-menu-item ${isCurrent ? 'selected' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenStageTaskId(null);
                          handleMove(task, col.id);
                        }}
                      >
                        <span>{col.label}</span>
                        {isCurrent && <Check size={12} strokeWidth={2.5} className="todo-card-stage-check" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              type="button"
              className="todo-card-footer-btn todo-card-footer-delete"
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteTask(task.id);
              }}
              onMouseDown={(e) => e.stopPropagation()}
              aria-label="Delete task"
              title="Delete task"
            >
              <Trash2 size={14} strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </article>
    );
  };

  const openQuickAdd = () => {
    setIsQuickAddOpen(true);
    if (boardRef.current && boardRef.current.scrollLeft > 12) {
      boardRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
    requestAnimationFrame(() => {
      quickInputRef.current?.focus();
    });
  };

  const handleQuickAddSubmit = (e) => {
    if (e) e.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed) return;

    const newTask = isTourDemo
      ? {
          id: `demo-todo-${Date.now()}`,
          title: trimmed,
          description: '',
          stageId: 'todo',
          priority: quickPriority,
          dueDate: quickDueKey ? dateKeyToIso(quickDueKey) : null,
          due_date: quickDueKey || null,
          completed: false,
          completedAt: null,
          createdAt: new Date().toISOString(),
          createdBy: currentUser?.name || currentUser?.email || 'You',
          sortOrder: 0,
          listId: null,
          leadId: null,
          leadName: ''
        }
      : createTask({
          title: trimmed,
          description: '',
          priority: quickPriority,
          dueDate: quickDueKey ? dateKeyToIso(quickDueKey) : null,
          stageId: 'todo',
          completed: false,
          currentUser
        });

    setTasks((prev) => [...prev.filter((task) => task.id !== newTask.id), newTask]);
    setQuickTitle('');
    setQuickDueKey('');
    setQuickPriority('medium');
    requestAnimationFrame(() => {
      quickInputRef.current?.focus();
    });
  };

  const handleQuickKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (quickTitle.trim()) {
        setQuickTitle('');
      } else {
        setIsQuickAddOpen(false);
        setQuickDueKey('');
        setQuickPriority('medium');
      }
    }
  };

  const handleNewTask = () => {
    openQuickAdd();
  };

  return (
    <div className="todo-board-root">
      <div className="todo-toolbar" data-tour="todos-toolbar">
        <div className="todo-toolbar-title">
          <ListTodo size={15} strokeWidth={1.9} className="todo-toolbar-icon" />
          <span className="todo-toolbar-title-text">To-Do's</span>
          <span className="todo-toolbar-count">{tasks.length}</span>
        </div>

        <div className="todo-search-wrap" data-tour="todos-search">
          <Search size={15} strokeWidth={1.75} className="todo-search-icon" />
          <input
            type="text"
            placeholder="Search tasks..."
            className="todo-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search tasks"
          />
          {searchQuery && (
            <button
              type="button"
              className="todo-search-clear"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="todo-toolbar-actions">
          <button
            type="button"
            className="todo-toolbar-add-btn"
            data-tour="todos-add-btn"
            onClick={handleNewTask}
          >
            <Plus size={15} strokeWidth={2.4} />
            <span>New Task</span>
          </button>
        </div>
      </div>

      {searchQuery.trim() && filteredTasks.length === 0 && (
        <div className="todo-no-results">
          <span>No tasks match “{searchQuery.trim()}”</span>
          <button type="button" onClick={() => setSearchQuery('')}>
            Clear search
          </button>
        </div>
      )}

      <div
        className={`todo-board ${draggedTaskId ? 'is-dragging-active' : ''}`}
        ref={boardRef}
      >
        {(columns || []).map((col) => {
          const items = Array.isArray(columnTasks?.[col.id]) ? columnTasks[col.id] : [];
          const isCurrentColumn = draggedTask ? getTaskColumn(draggedTask) === col.id : false;
          const isTargetColumn = Boolean(draggedTask) && dragOverColumn === col.id && !isCurrentColumn;
          const draggedDueInfo = draggedTask ? getTaskDueInfo(draggedTask.dueDate, todayKey) : null;
          const draggedPriority = draggedTask?.priority || 'medium';
          return (
            <section
              key={col.id}
              data-tour={col.id === 'todo' ? 'todos-first-column' : undefined}
              className={`todo-column col-${col.id} ${isTargetColumn ? 'is-drag-over' : ''}`}
              onDragOver={(e) => handleColumnDragOver(e, col.id)}
              onDragLeave={(e) => handleColumnDragLeave(e, col.id)}
              onDrop={(e) => handleColumnDrop(e, col.id)}
              aria-label={`${col.label} tasks`}
            >
              <div className="todo-column-header">
                <div className="todo-column-title-group">
                  {renamingColumnId === col.id ? (
                    <input
                      type="text"
                      className="todo-column-rename-input"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={commitColumnRename}
                      onKeyDown={handleRenameKeyDown}
                      onFocus={(e) => e.currentTarget.select()}
                      autoFocus
                      maxLength={28}
                      aria-label={`Rename ${col.label} column`}
                    />
                  ) : (
                    <>
                      <h2 className="todo-column-title" title={col.label}>{col.label}</h2>
                      <button
                        type="button"
                        className="todo-column-rename-btn"
                        onClick={() => startColumnRename(col)}
                        aria-label={`Rename ${col.label} column`}
                        title="Rename column"
                      >
                        <Pencil size={12} strokeWidth={2} />
                      </button>
                    </>
                  )}
                </div>
                <span className="todo-column-count">{items.length}</span>
              </div>

              <div className="todo-column-cards">
                {isTargetColumn && draggedTask && (
                  <div className="todo-card-drop-preview">
                    <svg className="todo-drop-preview-animated-border" aria-hidden="true">
                      <rect x="1" y="1" width="calc(100% - 2px)" height="calc(100% - 2px)" rx="8" ry="8" />
                    </svg>
                    <div className="todo-card-body-area">
                      <div className="todo-card-title">{draggedTask.title || 'Untitled task'}</div>
                    </div>
                    <div className="todo-card-footer">
                      <div className="todo-card-footer-date">
                        {draggedTask.completed ? (
                          <span className="todo-card-footer-label tone-done">
                            {formatDoneLabel(draggedTask.completedAt)}
                          </span>
                        ) : (
                          <span className={`todo-card-date-btn ${draggedDueInfo?.tone !== 'none' ? `tone-${draggedDueInfo?.tone}` : ''}`}>
                            <Calendar size={12} strokeWidth={1.9} />
                            <span>{draggedDueInfo?.label}</span>
                          </span>
                        )}
                      </div>
                      <div className="todo-card-footer-actions">
                        {!draggedTask.completed && (draggedPriority === 'high' || draggedPriority === 'urgent') && (
                          <span className={`todo-card-footer-btn todo-card-footer-flag ${draggedPriority === 'high' ? 'prio-high' : 'prio-urgent'}`}>
                            <Flag size={13} strokeWidth={2} />
                          </span>
                        )}
                        <span className="todo-card-footer-btn todo-card-stage-btn">
                          <span className="todo-card-stage-label">{col.label}</span>
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {col.id === 'todo' && isQuickAddOpen && (
                  <div className="todo-quick-add-wrap">
                    <form className="todo-quick-add-box" data-tour="todos-quick-add" onSubmit={handleQuickAddSubmit}>
                      <div className="todo-quick-add-body">
                        <input
                          ref={quickInputRef}
                          type="text"
                          className="todo-quick-add-input"
                          placeholder="Add a task..."
                          value={quickTitle}
                          onChange={(e) => setQuickTitle(e.target.value)}
                          onKeyDown={handleQuickKeyDown}
                          maxLength={160}
                          aria-label="Quick add task"
                        />
                      </div>

                      <div className="todo-quick-add-footer">
                        <div className="todo-quick-add-options">
                          <button
                            type="button"
                            className={`todo-quick-option ${quickPriority !== 'medium' ? `is-active prio-${quickPriority}` : ''}`}
                            onClick={() =>
                              setQuickPriority((prev) =>
                                prev === 'medium' ? 'high' : prev === 'high' ? 'urgent' : 'medium'
                              )
                            }
                            title="Cycle priority (Normal / High / Urgent)"
                          >
                            <Flag size={12} strokeWidth={2} />
                            <span>
                              {quickPriority === 'urgent' ? 'Urgent' : quickPriority === 'high' ? 'High' : 'Normal'}
                            </span>
                          </button>

                          <button
                            type="button"
                            className={`todo-quick-option todo-quick-date-btn ${quickDueKey ? 'is-active' : ''}`}
                            onClick={() => {
                              const el = quickDateInputRef.current;
                              if (!el) return;
                              if (typeof el.showPicker === 'function') {
                                try {
                                  el.showPicker();
                                  return;
                                } catch {
                                  // fallback below
                                }
                              }
                              el.focus();
                              el.click();
                            }}
                            title={quickDueKey ? 'Change due date' : 'Set due date'}
                            aria-label="Set due date"
                          >
                            <Calendar size={13} strokeWidth={1.9} />
                            {quickDueKey && (
                              <span>
                                {quickDueKey === todayKey
                                  ? 'Today'
                                  : quickDueKey === getDateKeyOffset(1)
                                    ? 'Tomorrow'
                                    : new Date(`${quickDueKey}T12:00:00`).toLocaleDateString('en-US', {
                                        month: 'short',
                                        day: 'numeric'
                                      })}
                              </span>
                            )}
                          </button>
                          <input
                            ref={quickDateInputRef}
                            type="date"
                            className="todo-quick-date-hidden"
                            value={quickDueKey}
                            onChange={(e) => setQuickDueKey(e.target.value)}
                            tabIndex={-1}
                            aria-hidden="true"
                          />
                        </div>

                        <div className="todo-quick-add-actions">
                          <button
                            type="button"
                            className="todo-quick-footer-btn todo-quick-footer-close"
                            onClick={() => {
                              setIsQuickAddOpen(false);
                              setQuickTitle('');
                              setQuickDueKey('');
                              setQuickPriority('medium');
                            }}
                            aria-label="Close quick add"
                            title="Close"
                          >
                            <X size={14} strokeWidth={1.9} />
                          </button>
                          <button
                            type="submit"
                            className="todo-quick-footer-btn todo-quick-footer-submit"
                            disabled={!quickTitle.trim()}
                          >
                            Add Task
                          </button>
                        </div>
                      </div>
                    </form>
                  </div>
                )}

                {items.map((task, idx) => renderCard(task, col.id === 'todo' && idx === 0))}

                {items.length === 0 && (
                  <div className="todo-column-empty" role="status" aria-label={COLUMN_EMPTY_LABELS[col.id] || 'No tasks'}>
                    <Ghost size={46} strokeWidth={1.2} className="todo-empty-ghost" aria-hidden="true" />
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
