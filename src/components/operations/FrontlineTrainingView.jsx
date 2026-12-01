import React, { useState, useEffect, useMemo } from 'react';
import {
  GraduationCap,
  BookOpen,
  CheckCircle2,
  Clock,
  Plus,
  X,
  Search,
  ChevronDown,
  Trash2,
  Play,
  Sparkles,
  ShieldCheck,
  Monitor,
  Coffee,
  Store,
  Check,
  Award
} from 'lucide-react';
import {
  getOpsCourses,
  saveOpsCourse,
  submitOpsCourseQuiz,
  deleteOpsCourse,
  getOpsLocations
} from '../../lib/operations';

// Visual helper based on course category
function getCourseVisual(category) {
  const cat = (category || '').toLowerCase();
  if (cat.includes('customer') || cat.includes('hospitality') || cat.includes('guest')) {
    return { icon: Sparkles, boxClass: 'train-cx', label: 'Customer Experience' };
  }
  if (cat.includes('safety') || cat.includes('hygiene') || cat.includes('food')) {
    return { icon: ShieldCheck, boxClass: 'train-safety', label: 'Food Safety & Hygiene' };
  }
  if (cat.includes('cash') || cat.includes('pos') || cat.includes('billing')) {
    return { icon: Monitor, boxClass: 'train-pos', label: 'Cash & Compliance' };
  }
  if (cat.includes('barista') || cat.includes('coffee') || cat.includes('brew')) {
    return { icon: Coffee, boxClass: 'train-craft', label: 'Barista Craft' };
  }
  return { icon: BookOpen, boxClass: 'train-generic', label: category || 'Training' };
}

export default function FrontlineTrainingView() {
  const [courses, setCourses] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [filterView, setFilterView] = useState('all'); // 'all' | 'active' | 'certified'
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [activePlayerCourse, setActivePlayerCourse] = useState(null);
  const [playerTab, setPlayerTab] = useState('lessons'); // 'lessons' | 'quiz'

  // Quiz interactive state inside player
  const [userAnswers, setUserAnswers] = useState({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizScore, setQuizScore] = useState(0);

  // Create Course Form State
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Customer Experience');
  const [newRole, setNewRole] = useState('All Frontline Staff');
  const [newMinutes, setNewMinutes] = useState('4');
  const [newDescription, setNewDescription] = useState('');
  const [newLessons, setNewLessons] = useState([
    { title: 'Standard Operating Protocol', content: 'Describe greeting standards, safety protocols, and key steps.' }
  ]);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [allCourses, allLocs] = await Promise.all([
        getOpsCourses(),
        getOpsLocations()
      ]);
      setCourses(allCourses || []);
      setLocations(allLocs || []);
    } catch (err) {
      console.error('Failed to load training data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Filtered courses
  const filteredCourses = useMemo(() => {
    return courses.filter((course) => {
      // Filter tab
      if (filterView === 'active' && course.status !== 'active') return false;
      if (filterView === 'certified' && (course.completed_count || 0) === 0) return false;

      // Search
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchTitle = (course.title || '').toLowerCase().includes(query);
        const matchCat = (course.category || '').toLowerCase().includes(query);
        const matchRole = (course.role_target || '').toLowerCase().includes(query);
        const matchDesc = (course.description || '').toLowerCase().includes(query);
        if (!matchTitle && !matchCat && !matchRole && !matchDesc) return false;
      }

      return true;
    });
  }, [courses, filterView, searchQuery]);

  // Open Course Player
  function handleOpenCoursePlayer(course) {
    setActivePlayerCourse(course);
    setPlayerTab('lessons');
    setUserAnswers({});
    setQuizSubmitted(false);
    setQuizScore(0);
  }

  // Select Quiz Answer
  function handleSelectOption(questionId, optionIdx) {
    if (quizSubmitted) return;
    setUserAnswers((prev) => ({
      ...prev,
      [questionId]: optionIdx
    }));
  }

  // Submit Quiz in Player
  async function handleSubmitQuiz() {
    if (!activePlayerCourse?.quiz) return;
    const questions = activePlayerCourse.quiz;
    let correct = 0;
    questions.forEach((q) => {
      if (userAnswers[q.id] === q.correct_index) {
        correct++;
      }
    });

    const percent = Math.round((correct / questions.length) * 100);
    setQuizScore(percent);
    setQuizSubmitted(true);

    try {
      const updated = await submitOpsCourseQuiz(activePlayerCourse.id, percent);
      if (updated) {
        setCourses((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      }
    } catch (err) {
      console.error('Failed to submit quiz score:', err);
    }
  }

  // Create Course
  async function handleCreateCourse(e) {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const payload = {
      title: newTitle.trim(),
      category: newCategory,
      role_target: newRole,
      estimated_minutes: parseInt(newMinutes, 10) || 4,
      status: 'active',
      description: newDescription.trim() || 'Frontline training module and operational SOP review.',
      lessons: newLessons.filter((l) => l.title.trim().length > 0),
      quiz: [
        {
          id: `q-${Date.now()}-1`,
          question: `What is the primary objective of ${newTitle.trim()}?`,
          options: [
            'Maintain consistent brand quality and customer satisfaction',
            'Skip SOP when store is busy',
            'Ignore manager instructions'
          ],
          correct_index: 0
        }
      ],
      enrolled_count: 24,
      completed_count: 0,
      pass_threshold_percent: 80
    };

    try {
      const created = await saveOpsCourse(payload);
      setCourses((prev) => [created, ...prev]);
      setIsCreateOpen(false);
      setNewTitle('');
      setNewDescription('');
      setNewLessons([{ title: 'Standard Operating Protocol', content: '' }]);
    } catch (err) {
      console.error('Failed to create course:', err);
    }
  }

  // Delete Course
  async function handleDeleteCourse(id, e) {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this training course?')) return;
    try {
      await deleteOpsCourse(id);
      setCourses((prev) => prev.filter((c) => c.id !== id));
      if (activePlayerCourse?.id === id) setActivePlayerCourse(null);
    } catch (err) {
      console.error('Failed to delete course:', err);
    }
  }

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Calm & Balanced) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: View Dropdown Selector (No horizontal tabs) */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <GraduationCap size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={filterView}
              onChange={(e) => setFilterView(e.target.value)}
              title="Filter training courses"
            >
              <option value="all">All Modules ({courses.length})</option>
              <option value="active">Active Courses ({courses.filter((c) => c.status === 'active').length})</option>
              <option value="certified">Certified Staff ({courses.reduce((acc, c) => acc + (c.completed_count || 0), 0)})</option>
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>
        </div>

        {/* Right: Search + Outlet Filter + Primary Action CTA */}
        <div className="ops-header-right">
          <div className="ops-search-wrapper">
            <Search size={14} strokeWidth={1.8} className="ops-search-icon" />
            <input
              type="text"
              placeholder="Search training courses, roles, SOPs..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="ops-search-input"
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
            onClick={() => setIsCreateOpen(true)}
          >
            <Plus size={14} strokeWidth={2.4} />
            <span>Create Course</span>
          </button>
        </div>
      </header>

      {/* ----------------- CONTENT CANVAS ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {filteredCourses.length === 0 ? (
            <div className="ops-clean-empty">
              {loading
                ? 'Loading training courses...'
                : searchQuery || filterView !== 'all'
                ? 'No training courses match your filter.'
                : 'No training modules created yet. Click "Create Course" to publish frontline microlearning.'}
            </div>
          ) : (
            <div className="ops-clean-list">
              {filteredCourses.map((course) => {
                const visual = getCourseVisual(course.category);
                const IconComponent = visual.icon;
                const lessonsCount = course.lessons?.length || 1;
                const completed = course.completed_count || 0;
                const enrolled = course.enrolled_count || 20;
                const percent = Math.min(100, Math.round((completed / enrolled) * 100));

                return (
                  <div
                    key={course.id}
                    className="ops-routine-card"
                    onClick={() => handleOpenCoursePlayer(course)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="ops-routine-card-left">
                      <div className={`ops-routine-icon-box ${visual.boxClass}`}>
                        <IconComponent size={22} strokeWidth={1.8} />
                      </div>

                      <div className="ops-routine-details">
                        <h3 className="ops-routine-title">{course.title}</h3>
                        <div className="ops-routine-meta-row">
                          <span>{course.category}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{course.role_target}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{lessonsCount} {lessonsCount === 1 ? 'lesson' : 'lessons'}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{course.estimated_minutes || 4} min read</span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="ops-routine-card-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Completion Rate Pill */}
                      <span className="ops-compliance-pill approved">
                        <CheckCircle2 size={13} strokeWidth={2} />
                        <span>{completed}/{enrolled} Completed ({percent}%)</span>
                      </span>

                      <button
                        type="button"
                        className="ops-run-btn primary"
                        onClick={() => handleOpenCoursePlayer(course)}
                      >
                        <Play size={13} strokeWidth={2} />
                        <span>Take Lesson</span>
                      </button>

                      <button
                        type="button"
                        className="ops-delete-btn"
                        title="Delete course"
                        onClick={(e) => handleDeleteCourse(course.id, e)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ----------------- CREATE NEW COURSE MODAL ----------------- */}
      {isCreateOpen && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsCreateOpen(false)}
        >
          <div
            className="ops-clean-modal compact"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleCreateCourse} className="ops-clean-modal-form">
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">New Training Course</h2>
                  <p className="ops-clean-modal-sub">
                    Author bite-sized microlearning and comprehension quizzes for frontline staff
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsCreateOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                {/* 1. Course Title */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Course Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Frontline Customer Hospitality & Service Recovery"
                    className="ops-clean-input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    autoFocus
                  />
                </div>

                {/* 2. Category & Target Role */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Category</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                      >
                        <option value="Customer Experience">Customer Experience</option>
                        <option value="Food Safety & Hygiene">Food Safety & Hygiene</option>
                        <option value="Cash & Compliance">Cash & Compliance</option>
                        <option value="Barista Craft">Barista Craft</option>
                        <option value="Store Operations">Store Operations</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Target Role</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newRole}
                        onChange={(e) => setNewRole(e.target.value)}
                      >
                        <option value="All Frontline Staff">All Frontline Staff</option>
                        <option value="Kitchen & Food Handlers">Kitchen & Food Handlers</option>
                        <option value="Cashiers & Shift Leads">Cashiers & Shift Leads</option>
                        <option value="Baristas & Coffee Leads">Baristas & Coffee Leads</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                {/* 3. Duration & Summary */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Estimated Duration</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newMinutes}
                        onChange={(e) => setNewMinutes(e.target.value)}
                      >
                        <option value="3">3 Minutes (Quick Tip)</option>
                        <option value="4">4 Minutes (Standard)</option>
                        <option value="6">6 Minutes (In-depth)</option>
                        <option value="10">10 Minutes (Full SOP)</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Quiz Pass Mark</label>
                    <input
                      type="text"
                      disabled
                      className="ops-clean-input"
                      value="80% (Pass Required)"
                      style={{ background: '#f8fafc', color: '#64748b' }}
                    />
                  </div>
                </div>

                {/* 4. Course Overview / Description */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Course Objective & Overview</label>
                  <textarea
                    placeholder="Describe the key take-aways frontline staff should understand and apply..."
                    className="ops-clean-input"
                    rows={2}
                    style={{ height: 65, padding: '10px 14px', resize: 'vertical' }}
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                  />
                </div>

                {/* 5. Micro-Lessons Builder */}
                <div className="ops-clean-field">
                  <div className="ops-checkpoint-header">
                    <label className="ops-clean-label">
                      Lessons <span className="ops-checkpoint-count">({newLessons.length})</span>
                    </label>
                    <button
                      type="button"
                      className="ops-checkpoint-add-btn"
                      onClick={() =>
                        setNewLessons((prev) => [
                          ...prev,
                          { title: '', content: '' }
                        ])
                      }
                    >
                      <Plus size={13} strokeWidth={2.4} />
                      <span>Add Lesson</span>
                    </button>
                  </div>

                  <div className="ops-checkpoint-list" style={{ maxHeight: 180 }}>
                    {newLessons.map((les, idx) => (
                      <div key={idx} className="ops-checkpoint-row">
                        <span className="ops-checkpoint-index">{idx + 1}</span>
                        <input
                          type="text"
                          required
                          className="ops-clean-input ops-checkpoint-input"
                          placeholder={`Lesson #${idx + 1} Title (e.g. 30-Second Greeting)`}
                          value={les.title}
                          onChange={(e) => {
                            const val = e.target.value;
                            setNewLessons((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, title: val } : l))
                            );
                          }}
                        />
                        <button
                          type="button"
                          className="ops-checkpoint-delete-btn"
                          disabled={newLessons.length <= 1}
                          onClick={() =>
                            setNewLessons((prev) => prev.filter((_, i) => i !== idx))
                          }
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
                  onClick={() => setIsCreateOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn">
                  Publish Course
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ----------------- COURSE PLAYER & QUIZ MODAL ----------------- */}
      {activePlayerCourse && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setActivePlayerCourse(null)}
        >
          <div
            className="ops-clean-modal"
            style={{ maxWidth: 640 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">{activePlayerCourse.title}</h2>
                <p className="ops-clean-modal-sub">
                  <span>{activePlayerCourse.category}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>{activePlayerCourse.role_target}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>{activePlayerCourse.estimated_minutes} min lesson</span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActivePlayerCourse(null)}
              >
                <X size={18} />
              </button>
            </div>

            {/* Mode Switcher: Lessons vs Quiz */}
            <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0', padding: '0 24px', background: '#f8fafc', gap: 16 }}>
              <button
                type="button"
                onClick={() => setPlayerTab('lessons')}
                style={{
                  padding: '12px 4px',
                  background: 'transparent',
                  border: 'none',
                  borderBottom: playerTab === 'lessons' ? '2px solid #0f172a' : '2px solid transparent',
                  fontWeight: playerTab === 'lessons' ? 600 : 500,
                  color: playerTab === 'lessons' ? '#0f172a' : '#64748b',
                  fontSize: 13,
                  cursor: 'pointer'
                }}
              >
                1. Micro-Lessons ({activePlayerCourse.lessons?.length || 1})
              </button>
              <button
                type="button"
                onClick={() => setPlayerTab('quiz')}
                style={{
                  padding: '12px 4px',
                  background: 'transparent',
                  border: 'none',
                  borderBottom: playerTab === 'quiz' ? '2px solid #0f172a' : '2px solid transparent',
                  fontWeight: playerTab === 'quiz' ? 600 : 500,
                  color: playerTab === 'quiz' ? '#0f172a' : '#64748b',
                  fontSize: 13,
                  cursor: 'pointer'
                }}
              >
                2. Comprehension Check ({activePlayerCourse.quiz?.length || 1} questions)
              </button>
            </div>

            <div className="ops-clean-modal-body" style={{ gap: 16 }}>
              {playerTab === 'lessons' ? (
                /* LESSONS VIEW */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.45 }}>
                    {activePlayerCourse.description}
                  </div>

                  {(activePlayerCourse.lessons || []).map((lesson, lIdx) => (
                    <div key={lesson.id || lIdx} className="ops-training-lesson-box">
                      <div className="ops-training-lesson-title">
                        Lesson {lIdx + 1}: {lesson.title}
                      </div>
                      <div className="ops-training-lesson-body">
                        {lesson.content}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                /* QUIZ COMPREHENSION VIEW */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {quizSubmitted && (
                    <div
                      style={{
                        padding: '12px 16px',
                        borderRadius: 8,
                        backgroundColor: quizScore >= 80 ? '#ecfdf5' : '#fef2f2',
                        border: `1px solid ${quizScore >= 80 ? '#a7f3d0' : '#fecaca'}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Award size={20} style={{ color: quizScore >= 80 ? '#059669' : '#dc2626' }} />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13.5, color: quizScore >= 80 ? '#065f46' : '#991b1b' }}>
                            {quizScore >= 80 ? 'Certification Passed!' : 'Review Recommended'}
                          </div>
                          <div style={{ fontSize: 12, color: quizScore >= 80 ? '#047857' : '#b91c1c' }}>
                            You scored {quizScore}% (Passing mark: {activePlayerCourse.pass_threshold_percent || 80}%)
                          </div>
                        </div>
                      </div>
                      <span className={`ops-compliance-pill ${quizScore >= 80 ? 'approved' : 'action_required'}`}>
                        {quizScore >= 80 ? 'Passed' : 'Failed'}
                      </span>
                    </div>
                  )}

                  {(activePlayerCourse.quiz || []).map((q, qIdx) => (
                    <div key={q.id || qIdx} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: '#0f172a' }}>
                        Q{qIdx + 1}. {q.question}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {q.options.map((opt, optIdx) => {
                          const isSelected = userAnswers[q.id] === optIdx;
                          const isCorrect = q.correct_index === optIdx;
                          let btnClass = 'ops-quiz-option-btn';
                          if (isSelected) btnClass += ' selected';
                          if (quizSubmitted) {
                            if (isCorrect) btnClass += ' correct';
                            else if (isSelected && !isCorrect) btnClass += ' wrong';
                          }

                          return (
                            <button
                              type="button"
                              key={optIdx}
                              className={btnClass}
                              onClick={() => handleSelectOption(q.id, optIdx)}
                            >
                              <span>{opt}</span>
                              {quizSubmitted && isCorrect && (
                                <Check size={14} style={{ color: '#059669', flexShrink: 0 }} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActivePlayerCourse(null)}
              >
                Close
              </button>

              {playerTab === 'lessons' ? (
                <button
                  type="button"
                  className="ops-primary-btn"
                  onClick={() => setPlayerTab('quiz')}
                >
                  <span>Start Comprehension Quiz</span>
                </button>
              ) : !quizSubmitted ? (
                <button
                  type="button"
                  className="ops-primary-btn"
                  disabled={Object.keys(userAnswers).length === 0}
                  onClick={handleSubmitQuiz}
                >
                  <CheckCircle2 size={14} strokeWidth={2.2} />
                  <span>Submit Answers</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => {
                    setQuizSubmitted(false);
                    setUserAnswers({});
                  }}
                >
                  Retake Quiz
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
