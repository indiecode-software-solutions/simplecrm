import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  Copy,
  Check,
  Trophy,
  TrendingUp,
  Zap,
  Award,
  Pause,
  Play,
  ChevronDown,
  Lock,
  Target,
  RotateCcw
} from 'lucide-react';
import { computeWrappedStats, formatCompactCurrency } from '../lib/wrappedStats';
import { getStoredFollowUps } from '../lib/followups';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId } from '../lib/tenant';
import '../styles/wrapped.css';

const PERIOD_OPTIONS = [
  { id: 'year', label: 'Full Year' },
  { id: 'Q1', label: 'Q1' },
  { id: 'Q2', label: 'Q2' },
  { id: 'Q3', label: 'Q3' },
  { id: 'Q4', label: 'Q4' }
];

/** Renders text split by word with per-letter staggered reveal delays. */
function AnimatedLetters({ text, baseDelay = 0, step = 28 }) {
  let charIndex = 0;
  const tokens = String(text).split(/(\s+)/);

  return (
    <>
      {tokens.map((token, tokenIdx) => {
        if (/^\s+$/.test(token)) {
          return <span key={`ws-${tokenIdx}`}> </span>;
        }
        return (
          <span className="wrapped-word" key={`w-${tokenIdx}`}>
            {Array.from(token).map((ch) => {
              const idx = charIndex++;
              return (
                <span
                  key={`c-${idx}`}
                  className="wrapped-letter"
                  style={{ '--char-delay': `${baseDelay + idx * step}ms` }}
                >
                  {ch}
                </span>
              );
            })}
          </span>
        );
      })}
    </>
  );
}

function useCountUp(target, triggerKey, duration = 900) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const end = Number(target) || 0;
    if (end <= 0) {
      setValue(0);
      return;
    }
    let rafId = null;
    const startTime = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(end * eased));
      if (progress < 1) rafId = requestAnimationFrame(tick);
    };
    setValue(0);
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [target, triggerKey, duration]);
  return value;
}

export default function WrappedModal({
  isOpen,
  onClose,
  leads = [],
  deals = [],
  activities = [],
  users = [],
  companyName = 'Your Business',
  currentUser = null
}) {
  // Only full admins (role === 'admin') may view Business or other reps' Rewind;
  // custom granular permissions on non-admin roles do not grant access.
  const isFullAdmin = String(currentUser?.role || '').toLowerCase() === 'admin';
  const [period, setPeriod] = useState('year');
  const [selectedRepId, setSelectedRepId] = useState('workspace');
  const [slideIdx, setSlideIdx] = useState(0);
  const [beat, setBeat] = useState(0);
  const [isBeatExiting, setIsBeatExiting] = useState(false);
  const [isSlideExiting, setIsSlideExiting] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [openMenu, setOpenMenu] = useState(null); // 'period' | 'scope' | null
  const [copied, setCopied] = useState(false);
  const [remoteActivities, setRemoteActivities] = useState([]);
  const [remoteFollowUps, setRemoteFollowUps] = useState([]);
  const [remoteLeads, setRemoteLeads] = useState([]);
  const [remoteDeals, setRemoteDeals] = useState([]);
  const [coldPipelineIds, setColdPipelineIds] = useState(() => new Set());
  const [isRemoteLoading, setIsRemoteLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const companyId = getActiveCompanyId();
    if (!companyId) return;

    setIsRemoteLoading(true);

    const fetchAllPages = async (table) => {
      const PAGE_SIZE = 1000;
      const MAX_PAGES = 25;
      const rows = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const from = page * PAGE_SIZE;
        const to = from + PAGE_SIZE - 1;
        const { data, error } = await supabase
          .from(table)
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
          .range(from, to);
        if (error || !Array.isArray(data) || data.length === 0) break;
        rows.push(...data);
        if (data.length < PAGE_SIZE) break;
      }
      return rows;
    };

    (async () => {
      try {
        const [allLeads, allDeals, allActs, allFus, pipeRes] = await Promise.all([
          fetchAllPages('leads'),
          fetchAllPages('deals'),
          fetchAllPages('lead_activities'),
          fetchAllPages('follow_ups'),
          supabase.from('pipelines').select('id, pipeline_type').eq('company_id', companyId)
        ]);
        if (!cancelled) {
          if (allLeads.length > 0) setRemoteLeads(allLeads);
          if (allDeals.length > 0) setRemoteDeals(allDeals);
          setRemoteActivities(allActs);
          setRemoteFollowUps(allFus);
          if (Array.isArray(pipeRes.data)) {
            setColdPipelineIds(
              new Set(pipeRes.data.filter((p) => p.pipeline_type === 'cold').map((p) => p.id))
            );
          }
        }
      } catch (err) {
        // fallback to local/prop data
      } finally {
        if (!cancelled) setIsRemoteLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const handleClose = () => {
    if (isClosing) return;
    setIsClosing(true);
    setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 480);
  };

  const goToSlide = (nextIdx) => {
    if (isSlideExiting || nextIdx === slideIdx) return;
    if (nextIdx >= slides.length) {
      handleClose();
      return;
    }
    setIsSlideExiting(true);
    setTimeout(() => {
      setSlideIdx(Math.max(0, Math.min(slides.length - 1, nextIdx)));
      setIsSlideExiting(false);
    }, 360);
  };

  const followUps = useMemo(() => {
    const local = getStoredFollowUps();
    const map = new Map();
    [...remoteFollowUps, ...local].forEach((f) => {
      if (f?.id) map.set(f.id, f);
    });
    return Array.from(map.values());
  }, [isOpen, remoteFollowUps]);

  const allActivities = useMemo(() => {
    const map = new Map();
    [...remoteActivities, ...(activities || [])].forEach((a) => {
      if (a?.id) map.set(a.id, a);
    });
    return Array.from(map.values());
  }, [activities, remoteActivities]);

  const targetUser = useMemo(() => {
    if (!isFullAdmin) return currentUser || { id: '__unknown__', name: 'Your', role: 'user' };
    if (selectedRepId === 'workspace') return null;
    return (users || []).find((u) => u.id === selectedRepId || u.name === selectedRepId) || null;
  }, [isFullAdmin, selectedRepId, users, currentUser]);

  const allLeads = useMemo(() => {
    if (remoteLeads.length === 0) return leads;
    const map = new Map();
    [...remoteLeads, ...(leads || [])].forEach((l) => {
      if (l?.id) map.set(l.id, l);
    });
    return Array.from(map.values());
  }, [leads, remoteLeads]);

  const allDeals = useMemo(() => {
    if (remoteDeals.length === 0) return deals;
    const map = new Map();
    [...remoteDeals, ...(deals || [])].forEach((d) => {
      if (d?.id) map.set(d.id, d);
    });
    return Array.from(map.values());
  }, [deals, remoteDeals]);

  const stats = useMemo(
    () =>
      computeWrappedStats({
        leads: allLeads,
        deals: allDeals,
        activities: allActivities,
        followUps,
        users,
        coldPipelineIds,
        companyName,
        period,
        year: new Date().getFullYear(),
        targetUser
      }),
    [allLeads, allDeals, allActivities, followUps, users, coldPipelineIds, companyName, period, targetUser]
  );

  const slides = useMemo(() => {
    if (!stats.hasEnoughData) {
      return isRemoteLoading ? ['loading'] : ['empty'];
    }
    const base = ['intro', 'story', 'pillars', 'numbers', 'peak', 'source', 'persona'];
    if (!targetUser && stats.topReps.length > 0) {
      base.push('team');
    }
    base.push('summary');
    return base;
  }, [stats.hasEnoughData, isRemoteLoading, targetUser, stats.topReps.length]);

  const currentSlide = slides[slideIdx] || 'intro';
  const STORY_DURATION_MS =
    currentSlide === 'intro' ? 11500 : currentSlide === 'pillars' ? 9500 : currentSlide === 'peak' ? 9000 : 8500;

  useEffect(() => {
    if (slideIdx >= slides.length) {
      setSlideIdx(0);
    }
  }, [slides.length, slideIdx]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (openMenu) setOpenMenu(null);
        else handleClose();
      }
      if (e.key === 'ArrowRight') goToSlide(Math.min(slides.length - 1, slideIdx + 1));
      if (e.key === 'ArrowLeft') goToSlide(Math.max(0, slideIdx - 1));
      if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, slides.length, openMenu, slideIdx, isClosing, isSlideExiting]);

  // Reset and auto-advance sequential beats on staged slides (intro, story, pillars)
  useEffect(() => {
    setBeat(0);
    setIsBeatExiting(false);
  }, [isOpen, slideIdx, period, selectedRepId]);

  useEffect(() => {
    if (!isOpen || isPaused || openMenu) return;
    const beatSchedule =
      currentSlide === 'intro'
        ? [2800, 3400]
        : currentSlide === 'story'
          ? [3000]
          : currentSlide === 'pillars'
            ? [2600, 2600]
            : currentSlide === 'peak'
              ? [4500]
              : currentSlide === 'persona'
                ? [3500]
                : currentSlide === 'team'
                  ? [3400]
                  : null;
    if (!beatSchedule || beat >= beatSchedule.length) return;

    const beatDelay = beatSchedule[beat];
    let exitTimer = null;
    const beatTimer = setTimeout(() => {
      setIsBeatExiting(true);
      exitTimer = setTimeout(() => {
        setBeat((b) => Math.min(beatSchedule.length, b + 1));
        setIsBeatExiting(false);
      }, 520);
    }, beatDelay);
    return () => {
      clearTimeout(beatTimer);
      if (exitTimer) clearTimeout(exitTimer);
    };
  }, [isOpen, currentSlide, beat, isPaused, openMenu, period, selectedRepId]);

  // Auto-advance story timer (paused on summary slide, when paused, or when a menu is open)
  useEffect(() => {
    if (!isOpen || isPaused || openMenu || slideIdx >= slides.length - 1) return;
    const timer = setTimeout(() => {
      goToSlide(Math.min(slides.length - 1, slideIdx + 1));
    }, STORY_DURATION_MS);
    return () => clearTimeout(timer);
  }, [isOpen, isPaused, openMenu, slideIdx, slides.length, period, selectedRepId]);

  const maxMonthCount = Math.max(1, ...stats.monthlySeries.map((m) => m.count));
  const maxRepScore = Math.max(1, ...(stats.topReps || []).map((r) => r.score || 0));
  const animKey = `${isOpen}-${currentSlide}-${period}-${selectedRepId}`;
  const beatAnimKey = `${animKey}-${beat}`;
  const animatedTotalLeads = useCountUp(isOpen ? stats.totalLeads : 0, animKey, 950);
  const animatedContactRate = useCountUp(isOpen ? stats.contactRate : 0, beatAnimKey, 850);
  const animatedTopShare = useCountUp(isOpen ? stats.topSource.share : 0, animKey, 850);
  const animatedFollowUpsDone = useCountUp(isOpen ? stats.completedFollowUps : 0, beatAnimKey, 850);
  const animatedFollowUpRate = useCountUp(isOpen ? stats.followUpRate : 0, beatAnimKey, 850);
  const animatedProgressed = useCountUp(isOpen ? stats.progressedLeads : 0, beatAnimKey, 850);
  const animatedActions = useCountUp(isOpen ? stats.totalActions : 0, beatAnimKey, 850);

  if (!isOpen) return null;

  const handleCopySummary = () => {
    const subject = stats.targetUserName || stats.companyName;
    const lines = [
      `${subject} — ${stats.periodLabel} Simply Rewind`,
      `• Leads: ${stats.totalLeads.toLocaleString()}`,
      `• Engaged / Progressed: ${stats.contactRate}% (${stats.progressedLeads})`,
      stats.totalRevenue > 0
        ? `• Revenue Closed: ${formatCompactCurrency(stats.totalRevenue)} (${stats.totalDealsWon} deals won)`
        : `• Peak Month: ${stats.peakMonthName} (${stats.peakMonthCount} leads)`,
      `• Top Channel: ${stats.topSource.name} (${stats.topSource.share}%)`,
      `• Persona: ${stats.persona.title}`,
      stats.topReps[0] && !stats.targetUserName
        ? `• Top Rep: ${stats.topReps[0].name}`
        : null
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Gradient background
    const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.5, '#1e1b4b');
    grad.addColorStop(1, '#064e3b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1350);

    // Header
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '600 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(`SIMPLY REWIND · ${stats.periodLabel.toUpperCase()}`, 84, 110);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 58px system-ui, -apple-system, sans-serif';
    ctx.fillText(stats.targetUserName || stats.companyName, 84, 190);

    // Metric cards
    const metrics = [
      { label: 'LEADS GENERATED', value: stats.totalLeads.toLocaleString() },
      { label: 'ENGAGEMENT RATE', value: `${stats.contactRate}%` },
      {
        label: stats.totalRevenue > 0 ? 'REVENUE CLOSED' : 'PEAK MONTH',
        value: stats.totalRevenue > 0 ? formatCompactCurrency(stats.totalRevenue) : stats.peakMonthName
      },
      { label: 'TOP CHANNEL', value: stats.topSource.name }
    ];

    metrics.forEach((m, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 84 + col * 468;
      const y = 270 + row * 250;

      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.roundRect(x, y, 444, 215, 20);
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(m.label, x + 36, y + 64);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 56px system-ui, -apple-system, sans-serif';
      ctx.fillText(String(m.value).slice(0, 15), x + 36, y + 148);
    });

    // Persona box
    ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
    ctx.beginPath();
    ctx.roundRect(84, 800, 912, 250, 24);
    ctx.fill();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = '600 24px system-ui, -apple-system, sans-serif';
    ctx.fillText('SALES PERSONA', 124, 868);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 48px system-ui, -apple-system, sans-serif';
    ctx.fillText(stats.persona.title, 124, 940);

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '400 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(stats.persona.blurb.slice(0, 68), 124, 998);

    // Footer branding
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '500 24px system-ui, -apple-system, sans-serif';
    ctx.fillText('Simply Rewind · Your year. Your journey. Your story.', 84, 1255);

    const link = document.createElement('a');
    link.download = `simply-rewind-${stats.periodLabel.toLowerCase().replace(/\s+/g, '-')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return createPortal(
    <div
      className={`wrapped-overlay wrapped-theme-${currentSlide} ${isClosing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Simply Rewind"
    >
      <div className="wrapped-grain" aria-hidden="true" />
      <div className="wrapped-letterbox-top" aria-hidden="true" />
      <div className="wrapped-letterbox-bottom" aria-hidden="true" />
      {/* Top Story Progress Bars & Controls */}
      <div className="wrapped-top-chrome" onClick={() => openMenu && setOpenMenu(null)}>
        <div className="wrapped-progress-row">
          {slides.map((s, idx) => {
            const isDone = idx < slideIdx;
            const isActive = idx === slideIdx;
            const isAutoAnimating = isActive && slideIdx < slides.length - 1;
            return (
              <button
                key={`${s}-${isActive ? `${period}-${selectedRepId}` : ''}`}
                type="button"
                className="wrapped-progress-track"
                onClick={() => goToSlide(idx)}
                aria-label={`Go to slide ${idx + 1}`}
              >
                <span
                  className={`wrapped-progress-fill ${isDone ? 'is-done' : isAutoAnimating ? 'is-animating' : isActive ? 'is-done' : ''
                    } ${isPaused || openMenu ? 'is-paused' : ''}`}
                  style={isAutoAnimating ? { animationDuration: `${STORY_DURATION_MS}ms` } : undefined}
                />
              </button>
            );
          })}
        </div>

        <div className="wrapped-toolbar">
          <div className="wrapped-brand-pill">
            <span>{stats.companyName}</span>
            {stats.isPrivateByDefault && (
              <span className="wrapped-private-pill" title="Individual Wrapped is private by default">
                <Lock size={11} strokeWidth={2.2} />
                <span>Private to you</span>
              </span>
            )}
          </div>

          <div className="wrapped-filters" onClick={(e) => e.stopPropagation()}>
            {/* Custom Frosted Period Dropdown */}
            <div className="wrapped-dropdown-wrap">
              <button
                type="button"
                className={`wrapped-filter-chip ${openMenu === 'period' ? 'is-open' : ''}`}
                onClick={() => setOpenMenu((m) => (m === 'period' ? null : 'period'))}
              >
                <span>{PERIOD_OPTIONS.find((p) => p.id === period)?.label || 'Full Year'}</span>
                <ChevronDown size={13} strokeWidth={2.2} />
              </button>
              {openMenu === 'period' && (
                <div className="wrapped-dropdown-menu">
                  {PERIOD_OPTIONS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`wrapped-dropdown-item ${period === p.id ? 'is-selected' : ''}`}
                      onClick={() => {
                        setPeriod(p.id);
                        setSlideIdx(0);
                        setOpenMenu(null);
                      }}
                    >
                      <span>{p.label}</span>
                      {period === p.id && <Check size={13} strokeWidth={2.4} />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Custom Frosted Scope Dropdown (Full Admins only) */}
            {isFullAdmin && users.length > 0 && (
              <div className="wrapped-dropdown-wrap">
                <button
                  type="button"
                  className={`wrapped-filter-chip ${openMenu === 'scope' ? 'is-open' : ''}`}
                  onClick={() => setOpenMenu((m) => (m === 'scope' ? null : 'scope'))}
                >
                  <span>{targetUser ? targetUser.name : 'Business'}</span>
                  <ChevronDown size={13} strokeWidth={2.2} />
                </button>
                {openMenu === 'scope' && (
                  <div className="wrapped-dropdown-menu">
                    <button
                      type="button"
                      className={`wrapped-dropdown-item ${selectedRepId === 'workspace' ? 'is-selected' : ''}`}
                      onClick={() => {
                        setSelectedRepId('workspace');
                        setSlideIdx(0);
                        setOpenMenu(null);
                      }}
                    >
                      <span>Business</span>
                      {selectedRepId === 'workspace' && <Check size={13} strokeWidth={2.4} />}
                    </button>
                    {users.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        className={`wrapped-dropdown-item ${selectedRepId === u.id ? 'is-selected' : ''}`}
                        onClick={() => {
                          setSelectedRepId(u.id);
                          setSlideIdx(0);
                          setOpenMenu(null);
                        }}
                      >
                        <span>{u.name}</span>
                        {selectedRepId === u.id && <Check size={13} strokeWidth={2.4} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              className="wrapped-icon-btn"
              onClick={() => setIsPaused((p) => !p)}
              aria-label={isPaused ? 'Resume story' : 'Pause story'}
              title={isPaused ? 'Resume' : 'Pause'}
            >
              {isPaused ? <Play size={14} strokeWidth={2.2} /> : <Pause size={14} strokeWidth={2.2} />}
            </button>

            <button
              type="button"
              className="wrapped-icon-btn"
              onClick={handleClose}
              aria-label="Close Wrapped"
            >
              <X size={16} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Story Stage with Side Navigation */}
      <div className="wrapped-stage-wrap">
        <button
          type="button"
          className="wrapped-side-nav is-prev"
          onClick={() => goToSlide(Math.max(0, slideIdx - 1))}
          disabled={slideIdx === 0}
          aria-label="Previous slide"
        >
          <ChevronLeft size={20} strokeWidth={2} />
        </button>

        <div
          className={`wrapped-stage ${isSlideExiting ? 'is-exiting' : ''}`}
          key={`${currentSlide}-${period}-${selectedRepId}`}
        >
          {currentSlide === 'loading' && (
            <div className="wrapped-slide wrapped-slide-story">
              <div className="wrapped-kicker">PREPARING REWIND</div>
            </div>
          )}

          {currentSlide === 'empty' && (
            <div className="wrapped-slide wrapped-slide-story">
              <div className="wrapped-kicker">
                {stats.targetUserName
                  ? `${stats.targetUserName} · ${stats.periodLabel}`
                  : stats.periodLabel}
              </div>
              <h2 className="wrapped-story-headline">
                <AnimatedLetters text="Not enough data is available." baseDelay={60} step={22} />
              </h2>
              <p className="wrapped-narrative wrapped-story-narrative">
                There isn&apos;t enough recorded lead or activity data for{' '}
                {stats.targetUserName || stats.companyName} in {stats.periodLabel} yet.
              </p>
              <div className="wrapped-share-actions">
                {targetUser && isFullAdmin && (
                  <button
                    type="button"
                    className="wrapped-share-btn is-primary"
                    onClick={() => {
                      setSelectedRepId('workspace');
                      setSlideIdx(0);
                    }}
                  >
                    <span>View Business Replay</span>
                  </button>
                )}
                {period !== 'year' && (
                  <button
                    type="button"
                    className="wrapped-share-btn"
                    onClick={() => {
                      setPeriod('year');
                      setSlideIdx(0);
                    }}
                  >
                    <span>Switch to Full Year</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {currentSlide === 'intro' && (
            <div className="wrapped-slide wrapped-slide-intro">
              {beat === 0 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="beat-0">
                  <div className="wrapped-intro-year" aria-hidden="true">
                    <AnimatedLetters text={stats.periodLabel} baseDelay={80} step={65} />
                  </div>
                  <h1 className="wrapped-hero-title">
                    <AnimatedLetters
                      text={
                        stats.targetUserName
                          ? `${stats.targetUserName}'s Rewind.`
                          : 'Simply Rewind.'
                      }
                      baseDelay={280}
                      step={36}
                    />
                  </h1>
                </div>
              )}

              {beat === 1 && (
                <div className={`wrapped-intro-beat wrapped-beat-stack ${isBeatExiting ? 'is-exiting' : ''}`} key="beat-1">
                  <span className="wrapped-beat-line">
                    <AnimatedLetters text={targetUser ? 'Your year.' : 'Our year.'} baseDelay={0} step={38} />
                  </span>
                  <span className="wrapped-beat-line">
                    <AnimatedLetters text={targetUser ? 'Your journey.' : 'Our journey.'} baseDelay={420} step={38} />
                  </span>
                  <span className="wrapped-beat-line is-accent">
                    <AnimatedLetters text={targetUser ? 'Your story.' : 'Our story.'} baseDelay={940} step={42} />
                  </span>
                </div>
              )}

              {beat === 2 && (
                <div className="wrapped-intro-beat" key="beat-2">
                  <p className="wrapped-beat-statement">
                    <AnimatedLetters
                      text="Every conversation, follow-up, and milestone—told as one story."
                      baseDelay={80}
                      step={24}
                    />
                  </p>
                  <button
                    type="button"
                    className="wrapped-cta-btn wrapped-cta-delayed"
                    onClick={() => goToSlide(1)}
                  >
                    <span>{targetUser ? 'See Your Story' : 'See Our Story'}</span>
                    <ChevronRight size={17} strokeWidth={2.2} />
                  </button>
                </div>
              )}
            </div>
          )}

          {currentSlide === 'story' && stats.story && (
            <div className="wrapped-slide wrapped-slide-story">
              {beat === 0 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="story-0">
                  <div className="wrapped-kicker">{stats.story.kicker}</div>
                  <div className="wrapped-story-hero">
                    <div className="wrapped-story-number">
                      <AnimatedLetters text={stats.story.heroValue} baseDelay={100} step={65} />
                    </div>
                    <div className="wrapped-story-unit">{stats.story.heroUnit}</div>
                  </div>
                </div>
              )}

              {beat === 1 && (
                <div className="wrapped-intro-beat" key="story-1">
                  <h2 className="wrapped-story-headline">
                    <AnimatedLetters text={stats.story.headline} baseDelay={60} step={26} />
                  </h2>
                  <p className="wrapped-narrative wrapped-story-narrative">{stats.story.narrative}</p>
                </div>
              )}
            </div>
          )}

          {currentSlide === 'pillars' && stats.story && (
            <div className="wrapped-slide wrapped-slide-pillars">
              {beat === 0 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="pillar-0">
                  <div className="wrapped-kicker">01 · ACHIEVEMENT</div>
                  <div className="wrapped-story-number">
                    <AnimatedLetters text={stats.story.pillars.achievement.hero} baseDelay={80} step={42} />
                  </div>
                  <p className="wrapped-pillar-focus">{stats.story.pillars.achievement.label}</p>
                </div>
              )}

              {beat === 1 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="pillar-1">
                  <div className="wrapped-kicker">02 · GROWTH</div>
                  <div className="wrapped-story-number">
                    <AnimatedLetters text={stats.story.pillars.growth.hero} baseDelay={80} step={42} />
                  </div>
                  <p className="wrapped-pillar-focus">{stats.story.pillars.growth.label}</p>
                </div>
              )}

              {beat === 2 && (
                <div className="wrapped-intro-beat" key="pillar-2">
                  <div className="wrapped-kicker">03 · POTENTIAL</div>
                  <div className="wrapped-story-number">
                    <AnimatedLetters text={stats.story.pillars.potential.hero} baseDelay={80} step={42} />
                  </div>
                  <p className="wrapped-pillar-focus">{stats.story.pillars.potential.label}</p>
                </div>
              )}
            </div>
          )}

          {currentSlide === 'numbers' && (
            <div className="wrapped-slide wrapped-slide-numbers">
              <div className="wrapped-kicker">
                {targetUser ? 'YOUR NUMBERS AT A GLANCE' : 'BUSINESS AT A GLANCE'}
              </div>
              <h2 className="wrapped-slide-title">
                <AnimatedLetters
                  text={`${stats.totalLeads.toLocaleString()} leads entered ${targetUser ? 'your' : 'the'} pipeline.`}
                  baseDelay={60}
                  step={20}
                />
              </h2>

              <div className="wrapped-numbers-band">
                <div className="wrapped-number-col">
                  <div className="wrapped-number-val">{animatedTotalLeads.toLocaleString()}</div>
                  <div className="wrapped-number-lbl">Leads captured</div>
                </div>

                <div className="wrapped-number-col">
                  <div className="wrapped-number-val is-accent">
                    {stats.totalRevenue > 0
                      ? formatCompactCurrency(stats.totalRevenue)
                      : stats.totalDealsWon > 0
                        ? stats.totalDealsWon.toLocaleString()
                        : `${animatedContactRate}%`}
                  </div>
                  <div className="wrapped-number-lbl">
                    {stats.totalRevenue > 0
                      ? `Closed (${stats.totalDealsWon} won)`
                      : stats.totalDealsWon > 0
                        ? `Deals won (${stats.conversionRate}% rate)`
                        : `${stats.progressedLeads.toLocaleString()} actively engaged`}
                  </div>
                </div>

                {stats.completedFollowUps + stats.totalActions > 0 && (
                  <div className="wrapped-number-col">
                    <div className="wrapped-number-val">
                      {(stats.completedFollowUps + stats.totalActions).toLocaleString()}
                    </div>
                    <div className="wrapped-number-lbl">
                      {stats.completedFollowUps > 0 ? 'Follow-ups & moves' : 'Pipeline moves'}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {currentSlide === 'peak' && (
            <div className="wrapped-slide">
              {beat === 0 && (
                <div className={`wrapped-peak-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="peak-0">
                  <div className="wrapped-kicker">MOMENTUM &amp; RHYTHM</div>
                  <div className="wrapped-mega-stat">{stats.peakMonthName}</div>
                  <p className="wrapped-narrative">{stats.peakNarrative}</p>

                  <div className="wrapped-bars-card">
                    {stats.monthlySeries.map((m, idx) => {
                      const isPeak = m.count === stats.peakMonthCount && m.count > 0;
                      return (
                        <div
                          key={m.label}
                          className={`wrapped-bar-col ${isPeak ? 'is-peak' : ''}`}
                          style={{ '--bar-idx': idx }}
                          title={`${m.label}: ${m.count} leads`}
                        >
                          <span className="wrapped-bar-val">{isPeak ? m.count : ''}</span>
                          <div className="wrapped-bar-track">
                            <div
                              className="wrapped-bar-fill"
                              style={{ height: `${Math.max(6, Math.round((m.count / maxMonthCount) * 100))}%` }}
                            />
                          </div>
                          <span className="wrapped-bar-lbl">{m.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {beat === 1 && (
                <div className="wrapped-intro-beat" key="peak-1">
                  <div className="wrapped-kicker">
                    {targetUser ? 'YOUR WEEKLY RHYTHM' : 'WEEKLY RHYTHM'}
                  </div>
                  <div className="wrapped-story-number">
                    <AnimatedLetters text={stats.peakDayName} baseDelay={80} step={42} />
                  </div>
                  <p className="wrapped-pillar-focus">
                    {targetUser ? 'was your busiest day of the week.' : 'was the busiest day of the week.'}
                  </p>
                </div>
              )}
            </div>
          )}

          {currentSlide === 'source' && (
            <div className="wrapped-slide">
              <div className="wrapped-kicker">TOP ACQUISITION CHANNEL</div>
              <div className="wrapped-mega-stat">{animatedTopShare}%</div>
              <h2 className="wrapped-slide-title">came from {stats.topSource.name}.</h2>
              <p className="wrapped-narrative">{stats.sourceNarrative}</p>

              <div className="wrapped-source-list">
                {stats.topSourcesList.map((src, i) => (
                  <div key={src.name} className="wrapped-source-row" style={{ '--row-idx': i }}>
                    <div className="wrapped-source-bar-bg" style={{ width: `${Math.max(8, src.share)}%` }} />
                    <div className="wrapped-source-left">
                      <span className="wrapped-source-rank">0{i + 1}</span>
                      <span className="wrapped-source-name">{src.name}</span>
                    </div>
                    <div className="wrapped-source-right">
                      <span className="wrapped-source-count">{src.count.toLocaleString()} leads</span>
                      <span className="wrapped-source-share">{src.share}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {currentSlide === 'persona' && (
            <div className="wrapped-slide wrapped-slide-persona">
              {beat === 0 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="persona-0">
                  <div className="wrapped-kicker">
                    {targetUser ? 'YOUR SALES ARCHETYPE' : 'BUSINESS ARCHETYPE'}
                  </div>
                  <div className="wrapped-persona-badge">
                    <Award size={14} strokeWidth={2.2} />
                    <span>{stats.persona.badge}</span>
                  </div>
                  <h2 className="wrapped-archetype-title">
                    <AnimatedLetters text={stats.persona.title} baseDelay={80} step={24} />
                  </h2>
                  <p className="wrapped-narrative wrapped-story-narrative">{stats.persona.blurb}</p>
                </div>
              )}

              {beat === 1 && (
                <div className="wrapped-intro-beat wrapped-persona-metrics-beat" key="persona-1">
                  <div className="wrapped-kicker">
                    {targetUser ? 'HOW YOU WORK' : 'HOW THE TEAM WORKS'}
                  </div>
                  <div className="wrapped-numbers-band wrapped-persona-band">
                    {stats.completedFollowUps > 0 ? (
                      <>
                        <div className="wrapped-number-col" style={{ '--col-idx': 0 }}>
                          <div className="wrapped-number-val">{animatedFollowUpsDone.toLocaleString()}</div>
                          <div className="wrapped-number-lbl">Follow-ups done</div>
                        </div>
                        <div className="wrapped-number-col" style={{ '--col-idx': 1 }}>
                          <div className="wrapped-number-val is-accent">{animatedFollowUpRate}%</div>
                          <div className="wrapped-number-lbl">Follow-up rate</div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="wrapped-number-col" style={{ '--col-idx': 0 }}>
                          <div className="wrapped-number-val">{animatedProgressed.toLocaleString()}</div>
                          <div className="wrapped-number-lbl">Conversations</div>
                        </div>
                        <div className="wrapped-number-col" style={{ '--col-idx': 1 }}>
                          <div className="wrapped-number-val is-accent">{animatedContactRate}%</div>
                          <div className="wrapped-number-lbl">Engagement rate</div>
                        </div>
                      </>
                    )}
                    <div className="wrapped-number-col" style={{ '--col-idx': 2 }}>
                      <div className="wrapped-number-val">{animatedActions.toLocaleString()}</div>
                      <div className="wrapped-number-lbl">Pipeline moves</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {currentSlide === 'team' && (
            <div className="wrapped-slide wrapped-slide-team">
              {beat === 0 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="team-0">
                  <div className="wrapped-kicker">OUR TEAM WRAPPED</div>
                  <div className="wrapped-story-number">
                    <AnimatedLetters text={`${stats.topReps.length}`} baseDelay={80} step={50} />
                  </div>
                  <p className="wrapped-pillar-focus">
                    {stats.topReps.length === 1
                      ? 'contributor kept your pipeline moving forward.'
                      : `contributors engaged ${stats.progressedLeads.toLocaleString()} leads together.`}
                  </p>
                </div>
              )}

              {beat === 1 && (
                <div className="wrapped-intro-beat wrapped-team-spotlight-wrap" key="team-1">
                  <div className="wrapped-kicker">OUR TEAM</div>
                  <h2 className="wrapped-slide-title">
                    <AnimatedLetters text="The people behind the momentum." baseDelay={60} step={20} />
                  </h2>
                  <div
                    className={`wrapped-team-spotlight-grid ${
                      stats.topReps.length <= 2
                        ? 'cols-2'
                        : stats.topReps.length === 4
                          ? 'cols-4'
                          : 'cols-3'
                    }`}
                  >
                    {stats.topReps.map((rep, idx) => {
                      const primaryVal =
                        rep.followUpsDone > rep.progressed && rep.followUpsDone > 0
                          ? rep.followUpsDone
                          : rep.actions > rep.progressed && rep.actions > 0
                            ? rep.actions
                            : rep.progressed > 0
                              ? rep.progressed
                              : rep.actions;
                      const primaryLbl =
                        rep.followUpsDone > rep.progressed && rep.followUpsDone > 0
                          ? 'follow-ups completed'
                          : rep.actions > rep.progressed && rep.actions > 0
                            ? 'lead activities'
                            : rep.progressed > 0
                              ? 'leads engaged'
                              : 'lead activities';
                      return (
                        <div
                          key={rep.name}
                          className="wrapped-team-spotlight-item"
                          style={{ '--col-idx': idx }}
                        >
                          <div className="wrapped-team-spotlight-name">{rep.name}</div>
                          <div className="wrapped-team-spotlight-stat">
                            <strong>{primaryVal.toLocaleString()}</strong>
                            <span>{primaryLbl}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {currentSlide === 'summary' && (
            <div className="wrapped-slide wrapped-slide-report">
              <div className="wrapped-report-header">
                <div>
                  <div className="wrapped-kicker">DETAILED REPORT · {stats.periodLabel}</div>
                  <h2 className="wrapped-report-title">
                    {stats.targetUserName ? `${stats.targetUserName} — ${stats.companyName}` : stats.companyName}
                  </h2>
                </div>
                <div className="wrapped-share-actions">
                  <button type="button" className="wrapped-share-btn is-primary" onClick={handleDownloadPng}>
                    <Download size={15} />
                    <span>Download Card</span>
                  </button>
                  <button type="button" className="wrapped-share-btn" onClick={handleCopySummary}>
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    <span>{copied ? 'Copied' : 'Copy Summary'}</span>
                  </button>
                  <button type="button" className="wrapped-share-btn is-ghost" onClick={() => goToSlide(0)}>
                    <RotateCcw size={15} />
                    <span>Replay</span>
                  </button>
                </div>
              </div>

              <div className="wrapped-report-section">
                <div className="wrapped-report-section-title">Pipeline Summary</div>
                <table className="wrapped-report-table">
                  <thead>
                    <tr>
                      <th>Metric</th>
                      <th>Value</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Total Leads</td>
                      <td>{stats.totalLeads.toLocaleString()}</td>
                      <td>Captured in {stats.periodLabel}</td>
                    </tr>
                    <tr>
                      <td>Leads Engaged</td>
                      <td>{stats.progressedLeads.toLocaleString()}</td>
                      <td>{stats.contactRate}% engagement rate</td>
                    </tr>
                    <tr>
                      <td>Deals Won</td>
                      <td>{stats.totalDealsWon.toLocaleString()}</td>
                      <td>
                        {stats.totalRevenue > 0
                          ? `${formatCompactCurrency(stats.totalRevenue)} closed (${stats.conversionRate}% conversion)`
                          : `${stats.conversionRate}% conversion rate`}
                      </td>
                    </tr>
                    <tr>
                      <td>Lead Activities</td>
                      <td>{stats.totalActions.toLocaleString()}</td>
                      <td>
                        {stats.totalFollowUps > 0
                          ? `${stats.completedFollowUps}/${stats.totalFollowUps} follow-ups completed (${stats.followUpRate}%)`
                          : 'Logged pipeline actions'}
                      </td>
                    </tr>
                    <tr>
                      <td>Peak Month</td>
                      <td>{stats.peakMonthName}</td>
                      <td>{stats.peakMonthCount.toLocaleString()} leads</td>
                    </tr>
                    <tr>
                      <td>Busiest Day</td>
                      <td>{stats.peakDayName}</td>
                      <td>Highest weekly activity</td>
                    </tr>
                    <tr>
                      <td>Top Lead Source</td>
                      <td>{stats.topSource.name}</td>
                      <td>
                        {stats.topSource.count.toLocaleString()} leads ({stats.topSource.share}%)
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {!targetUser && stats.topReps.length > 0 && (
                <div className="wrapped-report-section">
                  <div className="wrapped-report-section-title">Team Breakdown</div>
                  <table className="wrapped-report-table">
                    <thead>
                      <tr>
                        <th>Contributor</th>
                        <th>Lead Activities</th>
                        <th>Leads Engaged</th>
                        <th>Follow-Ups Done</th>
                        <th>Assigned Leads</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.topReps.map((rep) => (
                        <tr key={rep.name}>
                          <td>{rep.name}</td>
                          <td>{rep.actions.toLocaleString()}</td>
                          <td>{rep.progressed.toLocaleString()}</td>
                          <td>{rep.followUpsDone.toLocaleString()}</td>
                          <td>{rep.leads.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {stats.topSourcesList.length > 0 && (
                <div className="wrapped-report-section">
                  <div className="wrapped-report-section-title">Top Sources</div>
                  <table className="wrapped-report-table">
                    <thead>
                      <tr>
                        <th>Source</th>
                        <th>Leads</th>
                        <th>Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.topSourcesList.map((src) => (
                        <tr key={src.name}>
                          <td>{src.name}</td>
                          <td>{src.count.toLocaleString()}</td>
                          <td>{src.share}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className="wrapped-side-nav is-next"
          onClick={() => goToSlide(slideIdx + 1)}
          aria-label={slideIdx < slides.length - 1 ? 'Next slide' : 'Finish'}
        >
          <ChevronRight size={20} strokeWidth={2} />
        </button>
      </div>

      {/* Subtle Bottom Indicator */}
      <div className="wrapped-bottom-hint">
        <span>{slideIdx + 1} / {slides.length}</span>
      </div>
    </div>,
    document.body
  );
}
