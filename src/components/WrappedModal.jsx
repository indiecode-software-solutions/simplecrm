import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  Copy,
  Check,
  TrendingUp,
  Zap,
  Award,
  Pause,
  Play,
  ChevronDown,
  Lock,
  RotateCcw,
  Timer
} from 'lucide-react';
import {
  computeWrappedStats,
  formatCompactCurrency,
  getDefaultRewindYear
} from '../lib/wrappedStats';
import { getStoredFollowUps } from '../lib/followups';
import { supabase } from '../lib/supabase';
import { getActiveCompanyId } from '../lib/tenant';
import '../styles/wrapped.css';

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

function useCountUp(target, triggerKey, duration = 850) {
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

function drawWrappedCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let current = '';

  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);

  const clipped = lines.slice(0, maxLines);
  if (lines.length > maxLines && clipped.length > 0) {
    let last = clipped[clipped.length - 1];
    while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    clipped[clipped.length - 1] = `${last}…`;
  }

  clipped.forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight);
  });
}

const SLIDE_DURATIONS = {
  intro: 6400,
  numbers: 8200,
  speed: 7800,
  peak: 8400,
  source: 8400,
  persona: 7600,
  team: 8400
};

const SLIDE_BEAT_THRESHOLDS = {
  intro: [2900],
  numbers: [3500],
  peak: [4900],
  team: [3000]
};

export default function WrappedModal({
  isOpen,
  onClose,
  leads = [],
  deals = [],
  activities = [],
  users = [],
  pipelines = [],
  adBudget = null,
  companyName = 'Your Business',
  currentUser = null
}) {
  const isFullAdmin = String(currentUser?.role || '').toLowerCase() === 'admin';
  const [selectedRepId, setSelectedRepId] = useState('workspace');
  const [slideIdx, setSlideIdx] = useState(0);
  const [beat, setBeat] = useState(0);
  const [isBeatExiting, setIsBeatExiting] = useState(false);
  const [isSlideExiting, setIsSlideExiting] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isHoldPaused, setIsHoldPaused] = useState(false);
  const [openMenu, setOpenMenu] = useState(null); // 'scope' | null
  const [summaryTab, setSummaryTab] = useState('card'); // 'card' | 'report'
  const [copied, setCopied] = useState(false);

  const [remoteActivities, setRemoteActivities] = useState([]);
  const [remoteFollowUps, setRemoteFollowUps] = useState([]);
  const [remoteLeads, setRemoteLeads] = useState([]);
  const [remoteDeals, setRemoteDeals] = useState([]);
  const [remotePipelines, setRemotePipelines] = useState([]);
  const [coldPipelineIds, setColdPipelineIds] = useState(() => new Set());
  const [isRemoteLoading, setIsRemoteLoading] = useState(false);

  // Unified RAF timeline clock refs (prevents Pause/Resume progress-bar desync)
  const elapsedMsRef = useRef(0);
  const activeFillRef = useRef(null);
  const fillRefs = useRef([]);
  const beatStateRef = useRef({ beat: 0, exiting: false });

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
          supabase
            .from('pipelines')
            .select('id, name, pipeline_type, stages, is_default')
            .eq('company_id', companyId)
        ]);
        if (!cancelled) {
          if (allLeads.length > 0) setRemoteLeads(allLeads);
          if (allDeals.length > 0) setRemoteDeals(allDeals);
          setRemoteActivities(allActs);
          setRemoteFollowUps(allFus);
          if (Array.isArray(pipeRes.data)) {
            setRemotePipelines(pipeRes.data);
            setColdPipelineIds(
              new Set(pipeRes.data.filter((p) => p.pipeline_type === 'cold').map((p) => p.id))
            );
          }
        }
      } catch {
        // fallback to local/prop data
      } finally {
        if (!cancelled) setIsRemoteLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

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

  const allPipelines = useMemo(() => {
    const map = new Map();
    [...(remotePipelines || []), ...(pipelines || [])].forEach((p) => {
      if (p?.id) map.set(p.id, p);
    });
    return Array.from(map.values());
  }, [pipelines, remotePipelines]);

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

  const rewindYear = getDefaultRewindYear();

  const stats = useMemo(
    () =>
      computeWrappedStats({
        leads: allLeads,
        deals: allDeals,
        activities: allActivities,
        followUps,
        users,
        pipelines: allPipelines,
        coldPipelineIds,
        adBudget,
        companyName,
        period: 'year',
        year: rewindYear,
        targetUser
      }),
    [allLeads, allDeals, allActivities, followUps, users, allPipelines, coldPipelineIds, adBudget, companyName, rewindYear, targetUser]
  );

  const slides = useMemo(() => {
    if (!stats.hasEnoughData) {
      return isRemoteLoading ? ['loading'] : ['empty'];
    }
    const base = ['intro', 'numbers'];
    if (stats.speedStats.hasSpeedData || stats.progressedLeads > 0) {
      base.push('speed');
    }
    base.push('peak', 'source', 'persona');
    if (!targetUser && stats.topReps.length > 0) {
      base.push('team');
    }
    base.push('summary');
    return base;
  }, [stats.hasEnoughData, stats.speedStats.hasSpeedData, stats.progressedLeads, isRemoteLoading, targetUser, stats.topReps.length]);

  const currentSlide = slides[slideIdx] || 'intro';
  const storyDurationMs = SLIDE_DURATIONS[currentSlide] || 8000;

  const handleClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 460);
  }, [isClosing, onClose]);

  const goToSlide = useCallback(
    (nextIdx) => {
      if (isSlideExiting) return;
      if (nextIdx >= slides.length) {
        handleClose();
        return;
      }
      const clamped = Math.max(0, Math.min(slides.length - 1, nextIdx));
      if (clamped === slideIdx) return;
      setIsSlideExiting(true);
      setTimeout(() => {
        setSlideIdx(clamped);
        setIsSlideExiting(false);
      }, 320);
    },
    [isSlideExiting, slides.length, slideIdx, handleClose]
  );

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
  }, [isOpen, slides.length, openMenu, slideIdx, handleClose, goToSlide]);

  // Reset timeline & sync every progress bar fill before paint on slide/scope change
  useLayoutEffect(() => {
    elapsedMsRef.current = 0;
    beatStateRef.current = { beat: 0, exiting: false };
    setBeat(0);
    setIsBeatExiting(false);
    fillRefs.current.forEach((el, idx) => {
      if (!el) return;
      const isDone = idx < slideIdx || (idx === slideIdx && idx === slides.length - 1);
      el.style.transform = isDone ? 'scaleX(1)' : 'scaleX(0)';
    });
  }, [isOpen, slideIdx, slides.length, selectedRepId, currentSlide, storyDurationMs]);

  // Unified RAF Story Loop — keeps CSS progress bar, beats, and slide advance 100% synced across pause/resume
  useEffect(() => {
    const isInteractiveSlide = slideIdx < slides.length - 1 && !['loading', 'empty', 'summary'].includes(currentSlide);
    if (!isOpen || !isInteractiveSlide) return;
    if (isPaused || isHoldPaused || openMenu || isSlideExiting) return;

    let rafId = null;
    let lastTs = performance.now();
    const thresholds = SLIDE_BEAT_THRESHOLDS[currentSlide] || [];
    const EXIT_LEAD_MS = 380;

    const tick = (now) => {
      const delta = Math.min(100, Math.max(0, now - lastTs));
      lastTs = now;
      elapsedMsRef.current += delta;

      const elapsed = elapsedMsRef.current;
      const ratio = Math.min(1, elapsed / storyDurationMs);
      if (activeFillRef.current) {
        activeFillRef.current.style.transform = `scaleX(${ratio})`;
      }

      // Advance beats sequentially
      const curBeat = beatStateRef.current.beat;
      if (curBeat < thresholds.length) {
        const nextSwitchAt = thresholds[curBeat];
        if (!beatStateRef.current.exiting && elapsed >= nextSwitchAt - EXIT_LEAD_MS) {
          beatStateRef.current.exiting = true;
          setIsBeatExiting(true);
        }
        if (elapsed >= nextSwitchAt) {
          beatStateRef.current.beat = curBeat + 1;
          beatStateRef.current.exiting = false;
          setIsBeatExiting(false);
          setBeat(curBeat + 1);
        }
      }

      if (elapsed >= storyDurationMs) {
        goToSlide(slideIdx + 1);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isOpen, currentSlide, slideIdx, slides.length, storyDurationMs, isPaused, isHoldPaused, openMenu, isSlideExiting, goToSlide]);

  const maxMonthCount = Math.max(1, ...stats.monthlySeries.map((m) => m.count));
  const animKey = `${isOpen}-${currentSlide}-${selectedRepId}`;
  const beatAnimKey = `${animKey}-${beat}`;
  const animatedTotalLeads = useCountUp(isOpen ? stats.totalLeads : 0, beatAnimKey, 850);
  const animatedContactRate = useCountUp(isOpen ? stats.contactRate : 0, beatAnimKey, 850);
  const animatedTopShare = useCountUp(isOpen ? stats.topSource.share : 0, animKey, 850);
  const animatedProgressed = useCountUp(isOpen ? stats.progressedLeads : 0, beatAnimKey, 850);
  const animatedActions = useCountUp(isOpen ? stats.totalActions : 0, beatAnimKey, 850);

  if (!isOpen) return null;

  const handleCopySummary = () => {
    const subject = stats.targetUserName || stats.companyName;
    const lines = [
      `${subject} — ${stats.periodLabel} Simply Rewind`,
      `• Leads Captured: ${stats.totalLeads.toLocaleString()}`,
      `• Engaged: ${stats.contactRate}% (${stats.progressedLeads})`,
      stats.speedStats.hasSpeedData
        ? `• Median First Touch: ${stats.speedStats.medianFormatted} (Fastest: ${stats.speedStats.fastestFormatted})`
        : null,
      stats.totalRevenue > 0
        ? `• Revenue Closed: ${formatCompactCurrency(stats.totalRevenue)} (${stats.totalDealsWon} won)`
        : `• Peak Month: ${stats.peakMonthName} (${stats.peakMonthCount} leads)`,
      `• Top Channel: ${stats.topSource.name} (${stats.topSource.share}%)`,
      `• Sales Archetype: ${stats.persona.title}`,
      stats.topReps[0] && !stats.targetUserName ? `• Top Contributor: ${stats.topReps[0].name}` : null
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

    // Gradient Backdrop
    const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
    grad.addColorStop(0, '#090d16');
    grad.addColorStop(0.5, '#1e1b4b');
    grad.addColorStop(1, '#064e3b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1350);

    // Subtle top glow
    const radial = ctx.createRadialGradient(860, 160, 30, 860, 160, 480);
    radial.addColorStop(0, 'rgba(52, 211, 153, 0.22)');
    radial.addColorStop(1, 'rgba(52, 211, 153, 0)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, 1080, 1350);

    // Header
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '700 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(`SIMPLY REWIND · ${stats.periodLabel.toUpperCase()}`, 80, 106);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 54px system-ui, -apple-system, sans-serif';
    drawWrappedCanvasText(ctx, stats.targetUserName || stats.companyName, 80, 178, 920, 62, 1);

    // 2x2 Metric Tiles with wrapped text
    const metrics = [
      { label: 'LEADS CAPTURED', value: stats.totalLeads.toLocaleString() },
      {
        label: stats.totalDealsWon > 0 ? 'DEALS WON' : 'ENGAGEMENT RATE',
        value: stats.totalDealsWon > 0 ? `${stats.totalDealsWon} (${stats.conversionRate}%)` : `${stats.contactRate}%`
      },
      {
        label: stats.speedStats.hasSpeedData ? 'MEDIAN RESPONSE' : 'PEAK MONTH',
        value: stats.speedStats.hasSpeedData ? stats.speedStats.medianFormatted : stats.peakMonthName
      },
      { label: 'TOP CHANNEL', value: stats.topSource.name }
    ];

    metrics.forEach((m, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 80 + col * 472;
      const y = 248 + row * 212;

      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      ctx.roundRect(x, y, 448, 188, 20);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.font = '700 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(m.label, x + 32, y + 52);

      ctx.fillStyle = '#ffffff';
      const valStr = String(m.value || '—');
      const fontSize = valStr.length > 16 ? 34 : valStr.length > 10 ? 42 : 52;
      ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
      drawWrappedCanvasText(ctx, valStr, x + 32, y + 114, 384, fontSize + 8, 2);
    });

    // 12-Month Sparkline Card
    const sparkX = 80;
    const sparkY = 696;
    const sparkW = 920;
    const sparkH = 224;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.beginPath();
    ctx.roundRect(sparkX, sparkY, sparkW, sparkH, 20);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.font = '700 20px system-ui, -apple-system, sans-serif';
    ctx.fillText(`MONTHLY MOMENTUM · PEAK: ${stats.peakMonthName.toUpperCase()}`, sparkX + 32, sparkY + 48);

    const barAreaW = sparkW - 64;
    const stepW = barAreaW / 12;
    const maxC = Math.max(1, ...stats.monthlySeries.map((m) => m.count));
    stats.monthlySeries.forEach((m, idx) => {
      const isPeak = m.count === stats.peakMonthCount && m.count > 0;
      const barW = stepW * 0.56;
      const bx = sparkX + 32 + idx * stepW + (stepW - barW) / 2;
      const barH = Math.max(10, Math.round((m.count / maxC) * 98));
      const by = sparkY + 178 - barH;

      ctx.fillStyle = isPeak ? '#6ee7b7' : 'rgba(255, 255, 255, 0.34)';
      ctx.beginPath();
      ctx.roundRect(bx, by, barW, barH, 6);
      ctx.fill();

      ctx.fillStyle = isPeak ? '#ffffff' : 'rgba(255, 255, 255, 0.55)';
      ctx.font = '600 17px system-ui, -apple-system, sans-serif';
      ctx.fillText(m.label, bx - 2, sparkY + 206);
    });

    // Persona Box
    ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
    ctx.beginPath();
    ctx.roundRect(80, 952, 920, 232, 22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.32)';
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = '700 21px system-ui, -apple-system, sans-serif';
    ctx.fillText(`SALES ARCHETYPE · ${stats.persona.badge.toUpperCase()}`, 116, 1008);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 44px system-ui, -apple-system, sans-serif';
    ctx.fillText(stats.persona.title, 116, 1072);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = '400 24px system-ui, -apple-system, sans-serif';
    drawWrappedCanvasText(ctx, stats.persona.blurb, 116, 1122, 848, 32, 2);

    // Footer
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('simplecrm · Simply Rewind', 80, 1272);

    const link = document.createElement('a');
    link.download = `simply-rewind-${stats.periodLabel.toLowerCase().replace(/\s+/g, '-')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleStageMouseDown = (e) => {
    if (currentSlide === 'summary') return;
    if (e.target.closest('button, a, table, input, .wrapped-share-poster')) return;
    setIsHoldPaused(true);
  };

  const handleStageMouseUp = () => {
    if (isHoldPaused) setIsHoldPaused(false);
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

      {/* Top Story Progress Bars & Clean Annual Controls */}
      <div className="wrapped-top-chrome" onClick={() => openMenu && setOpenMenu(null)}>
        <div className="wrapped-progress-row">
          {slides.map((s, idx) => {
            const isDone = idx < slideIdx || (idx === slideIdx && idx === slides.length - 1);
            const isActive = idx === slideIdx && idx < slides.length - 1;
            return (
              <button
                key={s}
                type="button"
                className="wrapped-progress-track"
                onClick={() => goToSlide(idx)}
                aria-label={`Go to slide ${idx + 1}`}
              >
                <span
                  ref={(el) => {
                    fillRefs.current[idx] = el;
                    if (isActive) activeFillRef.current = el;
                  }}
                  className={`wrapped-progress-fill ${isDone ? 'is-done' : ''}`}
                  style={{
                    transform: isDone
                      ? 'scaleX(1)'
                      : isActive
                        ? `scaleX(${Math.min(1, elapsedMsRef.current / storyDurationMs)})`
                        : 'scaleX(0)'
                  }}
                />
              </button>
            );
          })}
        </div>

        <div className="wrapped-toolbar">
          <div className="wrapped-brand-pill">
            <span>{stats.companyName}</span>
            {stats.isPrivateByDefault && (
              <span className="wrapped-private-pill" title="Individual Rewind is private by default">
                <Lock size={11} strokeWidth={2.2} />
                <span>Private to you</span>
              </span>
            )}
          </div>

          <div className="wrapped-filters" onClick={(e) => e.stopPropagation()}>
            <span className="wrapped-year-pill">{stats.periodLabel} Rewind</span>

            {/* Admin-only Scope Switcher (Business vs Team Reps) */}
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
              title={isPaused ? 'Resume (Space)' : 'Pause (Space)'}
            >
              {isPaused ? <Play size={14} strokeWidth={2.2} /> : <Pause size={14} strokeWidth={2.2} />}
            </button>

            <button
              type="button"
              className="wrapped-icon-btn"
              onClick={handleClose}
              aria-label="Close Rewind"
              title="Close (Esc)"
            >
              <X size={16} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Story Stage */}
      <div
        className="wrapped-stage-wrap"
        onMouseDown={handleStageMouseDown}
        onMouseUp={handleStageMouseUp}
        onMouseLeave={handleStageMouseUp}
        onTouchStart={handleStageMouseDown}
        onTouchEnd={handleStageMouseUp}
      >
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
          key={`${currentSlide}-${selectedRepId}`}
        >
          {currentSlide === 'loading' && (
            <div className="wrapped-slide wrapped-slide-story">
              <div className="wrapped-kicker">PREPARING REWIND</div>
            </div>
          )}

          {currentSlide === 'empty' && (
            <div className="wrapped-slide wrapped-slide-story">
              <div className="wrapped-kicker">
                {stats.targetUserName ? `${stats.targetUserName} · ${stats.periodLabel}` : stats.periodLabel}
              </div>
              <h2 className="wrapped-story-headline">
                <AnimatedLetters text="Not enough data is available." baseDelay={60} step={22} />
              </h2>
              <p className="wrapped-narrative wrapped-story-narrative">
                There isn&apos;t enough recorded lead or activity data for{' '}
                {stats.targetUserName || stats.companyName} in {stats.periodLabel} yet.
              </p>
              {targetUser && isFullAdmin && (
                <div className="wrapped-share-actions">
                  <button
                    type="button"
                    className="wrapped-share-btn is-primary"
                    onClick={() => {
                      setSelectedRepId('workspace');
                      setSlideIdx(0);
                    }}
                  >
                    <span>View Business Rewind</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Slide 1: Tight 2-beat Intro */}
          {currentSlide === 'intro' && (
            <div className="wrapped-slide wrapped-slide-intro">
              {beat === 0 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="beat-0">
                  <div className="wrapped-intro-year" aria-hidden="true">
                    <AnimatedLetters text={stats.periodLabel} baseDelay={60} step={55} />
                  </div>
                  <h1 className="wrapped-hero-title">
                    <AnimatedLetters
                      text={stats.targetUserName ? `${stats.targetUserName}'s Rewind.` : 'Simply Rewind.'}
                      baseDelay={220}
                      step={32}
                    />
                  </h1>
                </div>
              )}

              {beat >= 1 && (
                <div className="wrapped-intro-beat wrapped-beat-stack" key="beat-1">
                  <span className="wrapped-beat-line">
                    <AnimatedLetters text={targetUser ? 'Your year. Your journey.' : 'Our year. Our journey.'} baseDelay={0} step={28} />
                  </span>
                  <span className="wrapped-beat-line is-accent">
                    <AnimatedLetters text={targetUser ? 'Your story.' : 'Our story.'} baseDelay={420} step={36} />
                  </span>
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

          {/* Slide 2: Merged Adaptive Story Hero + Funnel Numbers */}
          {currentSlide === 'numbers' && stats.story && (
            <div className="wrapped-slide wrapped-slide-numbers">
              {beat === 0 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="num-0">
                  <div className="wrapped-kicker">{stats.story.kicker}</div>
                  <div className="wrapped-story-hero">
                    <div className="wrapped-story-number">
                      <AnimatedLetters text={stats.story.heroValue} baseDelay={80} step={55} />
                    </div>
                    <div className="wrapped-story-unit">{stats.story.heroUnit}</div>
                  </div>
                </div>
              )}

              {beat >= 1 && (
                <div className="wrapped-intro-beat" key="num-1">
                  <div className="wrapped-kicker">
                    {targetUser ? 'YOUR PIPELINE NUMBERS' : 'PIPELINE AT A GLANCE'}
                  </div>
                  <h2 className="wrapped-slide-title">
                    <AnimatedLetters text={stats.story.headline} baseDelay={40} step={20} />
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
                            : `${stats.progressedLeads.toLocaleString()} leads engaged`}
                      </div>
                    </div>

                    {stats.completedFollowUps + stats.totalActions > 0 && (
                      <div className="wrapped-number-col">
                        <div className="wrapped-number-val">{animatedActions.toLocaleString()}</div>
                        <div className="wrapped-number-lbl">
                          {stats.completedFollowUps > 0
                            ? `Actions · ${stats.completedFollowUps} follow-ups`
                            : 'Pipeline actions'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Slide 3: Speed-to-Lead */}
          {currentSlide === 'speed' && (
            <div className="wrapped-slide wrapped-slide-speed">
              <div className="wrapped-kicker">SPEED TO LEAD</div>
              <div className="wrapped-persona-badge">
                <Timer size={14} strokeWidth={2.2} />
                <span>{stats.speedStats.hasSpeedData ? stats.speedStats.tierBadge : `${stats.contactRate}% Active Engagement`}</span>
              </div>

              {stats.speedStats.hasSpeedData ? (
                <>
                  <div className="wrapped-mega-stat">{stats.speedStats.fastestFormatted}</div>
                  <h2 className="wrapped-slide-title">was {targetUser ? 'your' : 'the'} fastest first response.</h2>
                  <p className="wrapped-narrative wrapped-story-narrative">
                    {stats.speedStats.fastestLeadName
                      ? `Reached out to ${stats.speedStats.fastestLeadName} in ${stats.speedStats.fastestFormatted}. `
                      : ''}
                    Median response time across {stats.speedStats.sampleCount} tracked inquiries was {stats.speedStats.medianFormatted}.
                  </p>

                  <div className="wrapped-speed-strip">
                    <div className="wrapped-speed-tile">
                      <span className="wrapped-speed-lbl">Fastest Touch</span>
                      <strong className="wrapped-speed-val">{stats.speedStats.fastestFormatted}</strong>
                    </div>
                    <div className="wrapped-speed-tile">
                      <span className="wrapped-speed-lbl">Median First Touch</span>
                      <strong className="wrapped-speed-val is-accent">{stats.speedStats.medianFormatted}</strong>
                    </div>
                    <div className="wrapped-speed-tile">
                      <span className="wrapped-speed-lbl">Under 1 Hour</span>
                      <strong className="wrapped-speed-val">{stats.speedStats.withinHourPct}%</strong>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="wrapped-mega-stat">{animatedProgressed.toLocaleString()}</div>
                  <h2 className="wrapped-slide-title">conversations moved forward.</h2>
                  <p className="wrapped-narrative wrapped-story-narrative">
                    {stats.contactRate}% of captured leads progressed past the entry stage through active outreach.
                  </p>
                </>
              )}
            </div>
          )}

          {/* Slide 4: Peak Month & Weekly Rhythm */}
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

              {beat >= 1 && (
                <div className="wrapped-intro-beat" key="peak-1">
                  <div className="wrapped-kicker">{targetUser ? 'YOUR WEEKLY RHYTHM' : 'WEEKLY RHYTHM'}</div>
                  <div className="wrapped-story-number">
                    <AnimatedLetters text={stats.peakDayName} baseDelay={60} step={38} />
                  </div>
                  <p className="wrapped-pillar-focus">
                    {targetUser ? 'was your busiest day of the week.' : 'was the busiest day of the week.'}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Slide 5: Top Channel + Conversion Quality + Meta CPL */}
          {currentSlide === 'source' && (
            <div className="wrapped-slide">
              <div className="wrapped-kicker">ACQUISITION &amp; CONVERSION</div>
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
                      <span className="wrapped-source-conv">
                        {stats.totalDealsWon > 0 && src.won > 0
                          ? `${src.winRate}% won`
                          : `${src.engagementRate}% engaged`}
                      </span>
                      <span className="wrapped-source-count">{src.count.toLocaleString()} leads</span>
                      <span className="wrapped-source-share">{src.share}%</span>
                    </div>
                  </div>
                ))}
              </div>

              {(stats.bestConvertingSource || stats.metaStats?.cpl) && (
                <div className="wrapped-source-insights">
                  {stats.bestConvertingSource && (
                    <div className="wrapped-source-insight-pill">
                      <span>Highest Converting:</span>
                      <strong>
                        {stats.bestConvertingSource.name} (
                        {stats.totalDealsWon > 0 && stats.bestConvertingSource.won > 0
                          ? `${stats.bestConvertingSource.winRate}% won`
                          : `${stats.bestConvertingSource.engagementRate}% engaged`}
                        )
                      </strong>
                    </div>
                  )}
                  {stats.metaStats?.cpl && (
                    <div className="wrapped-source-insight-pill">
                      <span>Meta CPL:</span>
                      <strong>{formatCompactCurrency(stats.metaStats.cpl)} / lead</strong>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Slide 6: Crisp Single-Beat Sales Archetype */}
          {currentSlide === 'persona' && (
            <div className="wrapped-slide wrapped-slide-persona">
              <div className="wrapped-kicker">{targetUser ? 'YOUR SALES ARCHETYPE' : 'BUSINESS ARCHETYPE'}</div>
              <div className="wrapped-persona-badge">
                <Award size={14} strokeWidth={2.2} />
                <span>{stats.persona.badge}</span>
              </div>
              <h2 className="wrapped-archetype-title">
                <AnimatedLetters text={stats.persona.title} baseDelay={60} step={22} />
              </h2>
              <p className="wrapped-narrative wrapped-story-narrative">{stats.persona.blurb}</p>

              <div className="wrapped-speed-strip">
                <div className="wrapped-speed-tile">
                  <span className="wrapped-speed-lbl">Follow-Up Rate</span>
                  <strong className="wrapped-speed-val">
                    {stats.totalFollowUps > 0 ? `${stats.followUpRate}%` : `${stats.contactRate}%`}
                  </strong>
                </div>
                <div className="wrapped-speed-tile">
                  <span className="wrapped-speed-lbl">{stats.totalDealsWon > 0 ? 'Win Rate' : 'Engaged'}</span>
                  <strong className="wrapped-speed-val is-accent">
                    {stats.totalDealsWon > 0 ? `${stats.conversionRate}%` : stats.progressedLeads.toLocaleString()}
                  </strong>
                </div>
                <div className="wrapped-speed-tile">
                  <span className="wrapped-speed-lbl">Peak Day</span>
                  <strong className="wrapped-speed-val">{stats.peakDayName.slice(0, 3)}</strong>
                </div>
              </div>
            </div>
          )}

          {/* Slide 7: Team Spotlight */}
          {currentSlide === 'team' && (
            <div className="wrapped-slide wrapped-slide-team">
              {beat === 0 && (
                <div className={`wrapped-intro-beat ${isBeatExiting ? 'is-exiting' : ''}`} key="team-0">
                  <div className="wrapped-kicker">OUR TEAM REWIND</div>
                  <div className="wrapped-story-number">
                    <AnimatedLetters text={`${stats.topReps.length}`} baseDelay={60} step={45} />
                  </div>
                  <p className="wrapped-pillar-focus">
                    {stats.topReps.length === 1
                      ? 'contributor kept the pipeline moving forward.'
                      : `contributors engaged ${stats.progressedLeads.toLocaleString()} leads together.`}
                  </p>
                </div>
              )}

              {beat >= 1 && (
                <div className="wrapped-intro-beat wrapped-team-spotlight-wrap" key="team-1">
                  <div className="wrapped-kicker">OUR TEAM</div>
                  <h2 className="wrapped-slide-title">
                    <AnimatedLetters text="The people behind the momentum." baseDelay={40} step={18} />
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
                        <div key={rep.name} className="wrapped-team-spotlight-item" style={{ '--col-idx': idx }}>
                          <div className="wrapped-team-spotlight-tag">{rep.highlight}</div>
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

          {/* Slide 8: Dual-View Finale (Share Card Poster + Detailed Report) */}
          {currentSlide === 'summary' && (
            <div className="wrapped-slide wrapped-slide-report">
              <div className="wrapped-report-header">
                <div>
                  <div className="wrapped-kicker">SIMPLY REWIND · {stats.periodLabel}</div>
                  <h2 className="wrapped-report-title">
                    {stats.targetUserName ? `${stats.targetUserName} — ${stats.companyName}` : stats.companyName}
                  </h2>
                </div>

                <div className="wrapped-share-actions">
                  <div className="wrapped-finale-toggle" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={summaryTab === 'card'}
                      className={`wrapped-finale-tab ${summaryTab === 'card' ? 'active' : ''}`}
                      onClick={() => setSummaryTab('card')}
                    >
                      Share Card
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={summaryTab === 'report'}
                      className={`wrapped-finale-tab ${summaryTab === 'report' ? 'active' : ''}`}
                      onClick={() => setSummaryTab('report')}
                    >
                      Detailed Report
                    </button>
                  </div>

                  <button type="button" className="wrapped-share-btn is-primary" onClick={handleDownloadPng}>
                    <Download size={15} />
                    <span>Download Card</span>
                  </button>
                  <button type="button" className="wrapped-share-btn" onClick={handleCopySummary}>
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button type="button" className="wrapped-share-btn is-ghost" onClick={() => goToSlide(0)}>
                    <RotateCcw size={15} />
                    <span>Replay</span>
                  </button>
                </div>
              </div>

              {summaryTab === 'card' ? (
                <div className="wrapped-share-poster">
                  <div className="wrapped-poster-top">
                    <span className="wrapped-poster-kicker">SIMPLY REWIND · {stats.periodLabel}</span>
                    <h3 className="wrapped-poster-name">{stats.targetUserName || stats.companyName}</h3>
                  </div>

                  <div className="wrapped-poster-grid">
                    <div className="wrapped-poster-tile">
                      <span className="wrapped-poster-lbl">LEADS CAPTURED</span>
                      <strong className="wrapped-poster-val">{stats.totalLeads.toLocaleString()}</strong>
                    </div>
                    <div className="wrapped-poster-tile">
                      <span className="wrapped-poster-lbl">
                        {stats.totalDealsWon > 0 ? 'DEALS WON' : 'ENGAGEMENT RATE'}
                      </span>
                      <strong className="wrapped-poster-val">
                        {stats.totalDealsWon > 0 ? `${stats.totalDealsWon} (${stats.conversionRate}%)` : `${stats.contactRate}%`}
                      </strong>
                    </div>
                    <div className="wrapped-poster-tile">
                      <span className="wrapped-poster-lbl">
                        {stats.speedStats.hasSpeedData ? 'MEDIAN RESPONSE' : 'PEAK MONTH'}
                      </span>
                      <strong className="wrapped-poster-val">
                        {stats.speedStats.hasSpeedData ? stats.speedStats.medianFormatted : stats.peakMonthName}
                      </strong>
                    </div>
                    <div className="wrapped-poster-tile">
                      <span className="wrapped-poster-lbl">TOP CHANNEL</span>
                      <strong className="wrapped-poster-val is-text">{stats.topSource.name}</strong>
                    </div>
                  </div>

                  <div className="wrapped-poster-spark">
                    <div className="wrapped-poster-spark-head">
                      <span>MONTHLY MOMENTUM</span>
                      <span>PEAK: {stats.peakMonthName.toUpperCase()}</span>
                    </div>
                    <div className="wrapped-poster-spark-bars">
                      {stats.monthlySeries.map((m) => {
                        const isPeak = m.count === stats.peakMonthCount && m.count > 0;
                        return (
                          <div key={m.label} className={`wrapped-poster-bar-col ${isPeak ? 'is-peak' : ''}`}>
                            <div className="wrapped-poster-bar-track">
                              <div
                                className="wrapped-poster-bar-fill"
                                style={{ height: `${Math.max(10, Math.round((m.count / maxMonthCount) * 100))}%` }}
                              />
                            </div>
                            <span className="wrapped-poster-bar-lbl">{m.label.slice(0, 1)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="wrapped-poster-persona">
                    <span className="wrapped-poster-persona-kicker">
                      SALES ARCHETYPE · {stats.persona.badge.toUpperCase()}
                    </span>
                    <div className="wrapped-poster-persona-title">{stats.persona.title}</div>
                    <p className="wrapped-poster-persona-blurb">{stats.persona.blurb}</p>
                  </div>

                  <div className="wrapped-poster-foot">
                    <span>simplecrm · Simply Rewind</span>
                    {stats.topReps[0] && !stats.targetUserName && (
                      <span>Top Contributor: {stats.topReps[0].name}</span>
                    )}
                  </div>
                </div>
              ) : (
                <>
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
                        {stats.speedStats.hasSpeedData && (
                          <tr>
                            <td>Speed to Lead</td>
                            <td>{stats.speedStats.medianFormatted} median</td>
                            <td>
                              Fastest: {stats.speedStats.fastestFormatted} · {stats.speedStats.withinHourPct}% under 1h
                            </td>
                          </tr>
                        )}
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
                        {stats.bestConvertingSource && (
                          <tr>
                            <td>Best Converting Channel</td>
                            <td>{stats.bestConvertingSource.name}</td>
                            <td>
                              {stats.totalDealsWon > 0 && stats.bestConvertingSource.won > 0
                                ? `${stats.bestConvertingSource.winRate}% win rate`
                                : `${stats.bestConvertingSource.engagementRate}% engagement rate`}
                            </td>
                          </tr>
                        )}
                        {stats.metaStats?.cpl && (
                          <tr>
                            <td>Meta Ads CPL</td>
                            <td>{formatCompactCurrency(stats.metaStats.cpl)}</td>
                            <td>
                              {stats.metaStats.metaLeadsCount.toLocaleString()} leads across {formatCompactCurrency(stats.metaStats.amountSpent)} spend
                            </td>
                          </tr>
                        )}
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
                            <th>Engagement</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stats.topSourcesList.map((src) => (
                            <tr key={src.name}>
                              <td>{src.name}</td>
                              <td>{src.count.toLocaleString()}</td>
                              <td>{src.share}%</td>
                              <td>
                                {stats.totalDealsWon > 0 && src.won > 0
                                  ? `${src.winRate}% won`
                                  : `${src.engagementRate}% engaged`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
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
        <span>
          {slideIdx + 1} / {slides.length}
          {(isPaused || isHoldPaused) && currentSlide !== 'summary' ? ' · Paused' : ''}
        </span>
      </div>
    </div>,
    document.body
  );
}
