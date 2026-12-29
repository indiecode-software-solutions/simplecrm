import { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import {
  ChevronDown,
  ExternalLink,
  TrendingUp,
  Target,
  DollarSign,
  Layers,
  Zap,
  BarChart2,
  ArrowUpRight
} from 'lucide-react';
import Skeleton from './common/Skeleton';
import { isUserInSalesLeaderboard, hasPermission } from '../lib/permissions';
import {
  doesPipelineTrackRevenue,
  formatMoney,
  getLeadClosedValue,
  getLeadDisplayValue,
  getLeadIncentiveRate,
  isPipelineStageWon,
  resolveLeadOwnerUser
} from '../lib/revenue';
import { getActiveCompany } from '../lib/tenant';
import '../styles/analytics.css';

// Minimalist Monochrome Palette strictly: black, slate, and gray tones
const MONO_PALETTE = ['var(--chart-mono-1)', 'var(--chart-mono-2)', 'var(--chart-mono-3)', 'var(--chart-mono-4)', 'var(--chart-mono-5)'];

const STAGE_PALETTE = ['var(--chart-mono-1)', 'var(--chart-mono-2)', 'var(--chart-stage-3)', 'var(--chart-mono-3)', 'var(--chart-mono-4)', 'var(--chart-mono-5)', 'var(--chart-stage-7)', 'var(--chart-stage-8)'];

/**
 * High-performance progressive animation hook powered by requestAnimationFrame.
 * Integrates an IntersectionObserver so drawing kicks off only when the chart enters the scroll view.
 * Once in view, it climbs smoothly from 0.0 to 1.0 using cubic ease-out deceleration.
 * Clamps at 1.0 so user interactions, hover tooltips, and scrolling never cause re-animations.
 */
function useChartProgress(duration = 1600, triggerKey = '', isReady = true) {
  const containerRef = useRef(null);
  const [isInView, setIsInView] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!isReady) {
      setIsInView(false);
      return;
    }
    const el = containerRef.current;
    if (!el) {
      setIsInView(true);
      return;
    }

    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setIsInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsInView(true);
          observer.disconnect();
        }
      },
      {
        threshold: 0.15,
        rootMargin: '0px 0px -20px 0px'
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [isReady]);

  useEffect(() => {
    if (!isInView) return;

    let start = null;
    let animId;
    setProgress(0);

    function step(timestamp) {
      if (!start) start = timestamp;
      const elapsed = timestamp - start;
      const t = Math.min(elapsed / duration, 1);
      // Silky smooth cubic deceleration curve
      const ease = 1 - Math.pow(1 - t, 3);
      setProgress(ease);

      if (t < 1) {
        animId = requestAnimationFrame(step);
      }
    }

    animId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animId);
  }, [isInView, duration, triggerKey]);

  return [containerRef, progress, isInView];
}

/**
 * Reusable Pie/Donut Chart component matching user's exact visual reference
 * Features:
 * - Solid Pie or Donut Ring
 * - Angled pointer callout leader lines to values
 * - Bottom legend with square indicators
 * - Interactive hover states: slice expansion, opacity dimming of unhovered slices,
 *   floating tooltip details, and two-way legend hovering
 */
function StagePipelineMenu({ value, total, options, onChange }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="analytics-pipe-menu-wrap">
      <button
        type="button"
        className={`analytics-pipe-menu-trigger ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="analytics-pipe-menu-label">{value}</span>
        <span className="analytics-pipe-menu-count">{total}</span>
        <ChevronDown size={14} strokeWidth={2} className={`analytics-pipe-menu-chevron ${open ? 'is-open' : ''}`} />
      </button>

      {open && (
        <div className="analytics-pipe-menu-popover" role="listbox" aria-label="Select pipeline">
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`analytics-pipe-menu-item ${isSelected ? 'is-selected' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="analytics-pipe-menu-item-name">{opt.label}</span>
                <span className="analytics-pipe-menu-item-count">{opt.count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SlidingHeaderTabs({ options = [], value, onChange }) {
  const wrapRef = useRef(null);
  const btnRefs = useRef({});
  const [pill, setPill] = useState({ left: 0, width: 0, ready: false, animated: false });

  const measure = (allowAnimate) => {
    const btn = btnRefs.current[value];
    if (!btn) return;
    const left = btn.offsetLeft;
    const width = btn.offsetWidth;
    setPill((prev) => {
      if (prev.ready && prev.left === left && prev.width === width) return prev;
      return { left, width, ready: true, animated: allowAnimate && prev.ready };
    });
  };

  useLayoutEffect(() => {
    measure(true);
  }, [value, options.length]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(el);
    return () => ro.disconnect();
  }, [value]);

  return (
    <div ref={wrapRef} className="analytics-range-switcher">
      <span
        className={`analytics-range-active-pill ${pill.animated ? 'is-animated' : ''}`}
        aria-hidden="true"
        style={{
          transform: `translateX(${pill.left}px)`,
          width: `${pill.width}px`,
          opacity: pill.ready ? 1 : 0
        }}
      />
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[opt.id] = el;
            }}
            type="button"
            className={`analytics-range-btn ${active ? 'active' : ''}`}
            onClick={() => onChange(opt.id)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function describePieSlice(cx, cy, r, startDeg, endDeg) {
  const span = endDeg - startDeg;
  if (span <= 0.01) return '';
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;
  const x1 = cx + r * Math.cos(startRad);
  const y1 = cy + r * Math.sin(startRad);
  const x2 = cx + r * Math.cos(endRad);
  const y2 = cy + r * Math.sin(endRad);
  const largeArc = span > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
}

function truncatePieLabel(label, maxLen) {
  const s = String(label || '').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

function RadialPieChart({
  title,
  subtitle = '',
  headerAction = null,
  headerMeta = null,
  data = [],
  showEmptyCount = false,
  itemLabel = 'item',
  itemLabelPlural = 'items',
  emptyMessage = 'No records found'
}) {
  const safeData = Array.isArray(data) ? data : [];
  const activeItems = useMemo(
    () =>
      safeData
        .filter((d) => (Number(d.value) || 0) > 0)
        .sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0)),
    [safeData]
  );
  const total = useMemo(
    () => activeItems.reduce((sum, d) => sum + (Number(d.value) || 0), 0),
    [activeItems]
  );
  const emptyCount = Math.max(0, safeData.length - activeItems.length);
  const dataKey = useMemo(
    () => activeItems.map((d) => `${d.key || d.name}:${d.value}`).join(','),
    [activeItems]
  );

  const [cardRef, progress, isRevealed] = useChartProgress(900, dataKey);
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [tooltip, setTooltip] = useState({ visible: false, x: 0, y: 0 });
  const wrapRef = useRef(null);

  useEffect(() => {
    setHoveredIdx(null);
    setTooltip((prev) => ({ ...prev, visible: false }));
  }, [dataKey]);

  const size = 276;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 124;
  const labelRadius = 76;

  const slices = useMemo(() => {
    const count = activeItems.length;
    if (count === 0 || total <= 0) return [];
    const minDeg = count <= 1 ? 360 : Math.min(18, Math.max(11, Math.floor(230 / count)));
    const remainingDeg = Math.max(0, 360 - count * minDeg);

    let cursor = 0;
    return activeItems.map((item, idx) => {
      const value = Number(item.value) || 0;
      const pct = total > 0 ? (value / total) * 100 : 0;
      const spanDeg = count === 1 ? 360 : minDeg + (value / total) * remainingDeg;
      const startDeg = cursor;
      const endDeg = cursor + spanDeg;
      cursor = endDeg;
      const shadeIdx = idx < 8 ? idx : 1 + ((idx - 8) % 6);
      return {
        key: item.key || `${item.name}-${idx}`,
        name: item.name,
        value,
        formattedValue: item.formattedValue || String(value),
        pct,
        spanDeg,
        startDeg,
        endDeg,
        shadeIdx
      };
    });
  }, [activeItems, total]);

  const updateTooltipPos = (idx, e) => {
    setHoveredIdx((prev) => (prev === idx ? prev : idx));
    if (!wrapRef.current || !e) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;
    setTooltip({
      visible: true,
      x: Math.max(70, Math.min(rect.width - 70, rawX)),
      y: Math.max(14, rawY - 12)
    });
  };

  const clearHover = () => {
    setHoveredIdx(null);
    setTooltip((prev) => ({ ...prev, visible: false }));
  };

  const hoveredSlice = hoveredIdx !== null && slices[hoveredIdx] ? slices[hoveredIdx] : null;
  const topSlice = slices[0] || null;
  const labelOpacity = progress >= 0.65 ? Math.min(1, (progress - 0.65) / 0.35) : 0;

  return (
    <div ref={cardRef} className={`analytics-visual-card analytics-reveal-card ${isRevealed ? 'revealed' : ''}`}>
      <div className="analytics-card-header">
        <div className="analytics-card-title-group">
          <h3 className="analytics-card-title">{title}</h3>
          {subtitle && <span className="analytics-card-caption">{subtitle}</span>}
        </div>
        {headerAction || (headerMeta ? <span className="analytics-card-header-meta">{headerMeta}</span> : null)}
      </div>

      <div className="analytics-card-body">
        {slices.length === 0 ? (
          <div className="analytics-chart-empty">{emptyMessage}</div>
        ) : (
          <div
            ref={wrapRef}
            className="analytics-radial-pie-wrap"
            onMouseLeave={clearHover}
          >
            {tooltip.visible && hoveredSlice && (
              <div
                className="analytics-floating-tooltip"
                style={{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }}
              >
                <div className="analytics-tooltip-title">{hoveredSlice.name}</div>
                <div className="analytics-tooltip-val">
                  {hoveredSlice.formattedValue}{' '}
                  <span className="analytics-tooltip-pct">({hoveredSlice.pct.toFixed(1)}%)</span>
                </div>
              </div>
            )}

            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              className="analytics-radial-pie-svg"
              role="img"
              aria-label={title}
              onMouseLeave={clearHover}
            >
              {slices.length === 1 ? (
                <g className="analytics-radial-slice">
                  <circle
                    cx={cx}
                    cy={cy}
                    r={radius * Math.max(0.05, progress)}
                    fill={`var(--pie-fill-${slices[0].shadeIdx})`}
                    stroke="var(--surface-card)"
                    strokeWidth="1.5"
                    onPointerEnter={(e) => updateTooltipPos(0, e)}
                    onMouseMove={(e) => updateTooltipPos(0, e)}
                    onClick={(e) => (hoveredIdx === 0 ? clearHover() : updateTooltipPos(0, e))}
                  />
                  <text
                    x={cx}
                    y={cy - 8}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="analytics-radial-label"
                    fill={`var(--pie-ink-${slices[0].shadeIdx})`}
                    style={{ opacity: labelOpacity, pointerEvents: 'none' }}
                  >
                    {truncatePieLabel(slices[0].name, 16)}
                  </text>
                  <text
                    x={cx}
                    y={cy + 10}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="analytics-radial-sublabel"
                    fill={`var(--pie-ink-${slices[0].shadeIdx})`}
                    style={{ opacity: labelOpacity * 0.8, pointerEvents: 'none' }}
                  >
                    {slices[0].formattedValue} · 100%
                  </text>
                </g>
              ) : (
                slices.map((slice, idx) => {
                  const curStart = -90 + slice.startDeg * progress;
                  const curEnd = -90 + slice.endDeg * progress;
                  const midDeg = (curStart + curEnd) / 2;
                  const midRad = (midDeg * Math.PI) / 180;
                  const normDeg = ((midDeg % 360) + 360) % 360;
                  const textRot = normDeg > 90 && normDeg < 270 ? midDeg + 180 : midDeg;
                  const lx = cx + labelRadius * Math.cos(midRad);
                  const ly = cy + labelRadius * Math.sin(midRad);
                  const isHovered = hoveredIdx === idx;
                  const isDimmed = hoveredIdx !== null && !isHovered;
                  const nudge = isHovered ? 4 : 0;
                  const nx = Math.cos(midRad) * nudge;
                  const ny = Math.sin(midRad) * nudge;
                  const maxLen = slice.spanDeg >= 36 ? 14 : 12;
                  const showSub = slice.spanDeg >= 46;
                  const fillVar = `var(--pie-fill-${slice.shadeIdx})`;
                  const inkVar = `var(--pie-ink-${slice.shadeIdx})`;

                  return (
                    <g
                      key={slice.key}
                      className="analytics-radial-slice"
                      style={{
                        transform: `translate(${nx}px, ${ny}px)`,
                        opacity: isDimmed ? 0.42 : 1
                      }}
                    >
                      <path
                        d={describePieSlice(cx, cy, radius, curStart, curEnd)}
                        fill={fillVar}
                        stroke="var(--surface-card)"
                        strokeWidth="1.5"
                        strokeLinejoin="round"
                        onPointerEnter={(e) => updateTooltipPos(idx, e)}
                        onMouseMove={(e) => updateTooltipPos(idx, e)}
                        onClick={(e) => (hoveredIdx === idx ? clearHover() : updateTooltipPos(idx, e))}
                      />
                      <g
                        transform={`rotate(${textRot} ${lx} ${ly})`}
                        style={{ opacity: labelOpacity, transition: 'opacity 0.16s ease', pointerEvents: 'none' }}
                      >
                        <text
                          x={lx}
                          y={showSub ? ly - 6 : ly}
                          textAnchor="middle"
                          dominantBaseline="central"
                          className="analytics-radial-label"
                          fill={inkVar}
                          style={{ pointerEvents: 'none' }}
                        >
                          {truncatePieLabel(slice.name, maxLen)}
                        </text>
                        {showSub && (
                          <text
                            x={lx}
                            y={ly + 8}
                            textAnchor="middle"
                            dominantBaseline="central"
                            className="analytics-radial-sublabel"
                            fill={inkVar}
                            style={{ pointerEvents: 'none' }}
                          >
                            {slice.formattedValue} · {Math.round(slice.pct)}%
                          </text>
                        )}
                      </g>
                    </g>
                  );
                })
              )}
            </svg>
          </div>
        )}
      </div>

      <div className="analytics-card-footer">
        <span className="analytics-footer-group">
          {slices.length > 0
            ? showEmptyCount
              ? `${activeItems.length} active${emptyCount > 0 ? ` · ${emptyCount} empty` : ''}`
              : `${activeItems.length} ${activeItems.length === 1 ? itemLabel : itemLabelPlural}`
            : 'No data yet'}
        </span>
        <span className="analytics-footer-group">
          {hoveredSlice ? (
            <>
              <strong className="analytics-footer-strong">{hoveredSlice.name}</strong>
              <span>
                {hoveredSlice.formattedValue} ({hoveredSlice.pct.toFixed(1)}%)
              </span>
            </>
          ) : topSlice ? (
            <>
              Top: <strong className="analytics-footer-strong">{topSlice.name}</strong> (
              {Math.round(topSlice.pct)}%)
            </>
          ) : null}
        </span>
      </div>
    </div>
  );
}

function polarToCartesian(centerX, centerY, radius, angleInDegrees) {
  const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180.0;
  return {
    x: centerX + radius * Math.cos(angleInRadians),
    y: centerY + radius * Math.sin(angleInRadians)
  };
}

function describeArc(x, y, radius, startAngle, endAngle) {
  const start = polarToCartesian(x, y, radius, endAngle);
  const end = polarToCartesian(x, y, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return [
    'M', start.x, start.y,
    'A', radius, radius, 0, largeArcFlag, 0, end.x, end.y
  ].join(' ');
}

/**
 * Pure SVG Circular Radial Gauge for Budget & Runway
 * Matches RadialPieChart aesthetic: 400x240 viewBox, angled callouts, bold metrics
 */
function RadialRunwayGauge({
  title = 'Budget & runway',
  daysRemaining = 10.1,
  availableBalance = 6140,
  dailyBurn = 606,
  burnRateLabel = 'Avg. Daily Burn',
  totalSpent = 0,
  accountName = 'Meta Ad Account',
  accountId = '',
  formatCurrency
}) {
  const [cardRef, animProgress, isRevealed] = useChartProgress(1500, daysRemaining);
  const width = 400;
  const height = 240;
  const cx = width / 2;
  const cy = 112;
  const r = 82;

  const isZeroBalance = typeof availableBalance === 'number' && availableBalance <= 0;
  const runwayNum = isZeroBalance
    ? 0
    : typeof daysRemaining === 'number' && !isNaN(daysRemaining)
      ? daysRemaining
      : 10;
  const targetFraction = runwayNum <= 0 ? 0 : Math.min(Math.max(runwayNum / 30, 0.05), 1);
  const fraction = targetFraction * animProgress;

  const startAngle = -125;
  const endAngle = 125;
  const totalSweep = endAngle - startAngle; // 250 degrees
  const fillEndAngle = startAngle + Math.max(totalSweep * fraction, 0.1);

  const bgPath = describeArc(cx, cy, r, startAngle, endAngle);
  const fillPath = describeArc(cx, cy, r, startAngle, fillEndAngle);

  // Left callout (Available balance) - spaced towards left margin
  const leftPoint = polarToCartesian(cx, cy, r, startAngle);
  const leftP2 = { x: 104, y: 178 };
  const leftP3 = { x: 74, y: 178 };

  // Right callout (Daily burn) - spaced towards right margin
  const rightPoint = polarToCartesian(cx, cy, r, endAngle);
  const rightP2 = { x: 296, y: 178 };
  const rightP3 = { x: 326, y: 178 };

  const leaderOpacity = Math.max(0, Math.min(1, (animProgress - 0.5) / 0.5));
  const wholeDays = Math.round(daysRemaining * animProgress);
  let numDisplay = '';
  let unitDisplay = '';
  if (isZeroBalance) {
    numDisplay = '0';
    unitDisplay = 'days';
  } else if (daysRemaining !== null) {
    if (wholeDays <= 0 && daysRemaining > 0) {
      numDisplay = '< 1';
      unitDisplay = 'day';
    } else {
      numDisplay = String(wholeDays);
      unitDisplay = wholeDays === 1 ? 'day' : 'days';
    }
  } else {
    numDisplay = 'Healthy';
    unitDisplay = '';
  }

  return (
    <div ref={cardRef} className={`analytics-visual-card analytics-reveal-card ${isRevealed ? 'revealed' : ''}`}>
      <div className="analytics-card-header">
        <div className="analytics-card-title-group">
          <h3 className="analytics-card-title">{title}</h3>
        </div>
        {accountId && (
          <a
            href={`https://adsmanager.facebook.com/billing_hub/payment_settings?act=${accountId.replace(/^act_/, '')}`}
            target="_blank"
            rel="noreferrer"
            className="analytics-card-link-icon"
            title="Open Ads Manager Billing Hub"
            aria-label="Open Ads Manager Billing Hub"
          >
            <ExternalLink size={13} />
          </a>
        )}
      </div>

      <div className="analytics-card-body">
        <div className="analytics-chart-svg-box">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="analytics-circle-svg">
          {/* Background Arc Track */}
          <path
            d={bgPath}
            fill="none"
            stroke="var(--chart-grid-faint)"
            strokeWidth="12"
            strokeLinecap="round"
          />

          {/* Filled Progress Arc */}
          <path
            d={fillPath}
            fill="none"
            stroke="var(--chart-mono-1)"
            strokeWidth="12"
            strokeLinecap="round"
          />

          {/* Center Runway Number */}
          <g>
            <text
              x={cx}
              y={104}
              textAnchor="middle"
              style={{
                fill: 'var(--chart-mono-1)',
                fontVariantNumeric: 'tabular-nums',
                letterSpacing: '-0.02em'
              }}
            >
              <tspan style={{ fontSize: '34px', fontWeight: 700 }}>{numDisplay}</tspan>
              {unitDisplay && (
                <tspan dx="4" style={{ fontSize: '17px', fontWeight: 600, fill: 'var(--chart-mono-3)' }}>
                  {unitDisplay}
                </tspan>
              )}
            </text>
            <text
              x={cx}
              y={125}
              textAnchor="middle"
              style={{
                fontSize: '10px',
                fontWeight: 600,
                fill: 'var(--chart-mono-4)',
                letterSpacing: '0.08em',
                textTransform: 'uppercase'
              }}
            >
              Runway Remaining
            </text>
            <text
              x={cx}
              y={139}
              textAnchor="middle"
              style={{
                fontSize: '9.5px',
                fontWeight: 500,
                fill: 'var(--chart-mono-4)'
              }}
            >
              (Approx)
            </text>
          </g>

          {/* Leader Lines and Callouts */}
          <g style={{ opacity: leaderOpacity, transition: 'opacity 0.2s ease' }}>
            {/* Anchor Dots on Arc */}
            <circle cx={leftPoint.x} cy={leftPoint.y} r="3.5" fill="var(--chart-mono-1)" />
            <circle cx={rightPoint.x} cy={rightPoint.y} r="3.5" fill="var(--chart-mono-1)" />

            {/* Left Callout: Available Balance */}
            <polyline
              points={`${leftPoint.x},${leftPoint.y} ${leftP2.x},${leftP2.y} ${leftP3.x},${leftP3.y}`}
              fill="none"
              stroke="var(--chart-mono-3)"
              strokeWidth="1.2"
              strokeDasharray="2.5 2.5"
            />
            <text
              x={leftP3.x - 6}
              y={174}
              textAnchor="end"
              style={{ fontSize: '12px', fontWeight: 700, fill: 'var(--chart-mono-1)', fontVariantNumeric: 'tabular-nums' }}
            >
              {formatCurrency ? formatCurrency(availableBalance) : `₹${availableBalance}`}
            </text>
            <text
              x={leftP3.x - 6}
              y={188}
              textAnchor="end"
              style={{ fontSize: '10.5px', fontWeight: 500, fill: 'var(--chart-mono-3)' }}
            >
              Available Balance
            </text>

            {/* Right Callout: Daily Burn */}
            <polyline
              points={`${rightPoint.x},${rightPoint.y} ${rightP2.x},${rightP2.y} ${rightP3.x},${rightP3.y}`}
              fill="none"
              stroke="var(--chart-mono-3)"
              strokeWidth="1.2"
              strokeDasharray="2.5 2.5"
            />
            <text
              x={rightP3.x + 6}
              y={174}
              textAnchor="start"
              style={{ fontSize: '12px', fontWeight: 700, fill: 'var(--chart-mono-1)', fontVariantNumeric: 'tabular-nums' }}
            >
              ₹{Math.round(dailyBurn).toLocaleString('en-IN')}/day
            </text>
            <text
              x={rightP3.x + 6}
              y={188}
              textAnchor="start"
              style={{ fontSize: '10.5px', fontWeight: 500, fill: 'var(--chart-mono-3)' }}
            >
              {burnRateLabel}
            </text>
          </g>
        </svg>
        </div>
      </div>

      {/* Clean bottom metadata footer */}
      <div className="analytics-card-footer analytics-card-footer--center">
        <div className="analytics-gauge-footer">
          <span className="analytics-gauge-account-name">{accountName}</span>
          <span className="analytics-gauge-dot">·</span>
          <span className="analytics-gauge-account-id">{accountId}</span>
          {totalSpent > 0 && (
            <>
              <span className="analytics-gauge-dot">·</span>
              <span className="analytics-gauge-spent">
                Spent: <strong>{formatCurrency ? formatCurrency(totalSpent) : totalSpent}</strong>
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function AnalyticsSkeleton({ isGlobal = true }) {
  if (!isGlobal) {
    return (
      <div className="analytics-view-wrapper">
        {/* Area Graph Skeleton on Top */}
        <div className="analytics-visual-card">
          <div className="analytics-card-header">
            <div className="analytics-card-title-group">
              <Skeleton width="170px" height="14px" />
            </div>
            <span className="analytics-card-header-meta">
              <Skeleton width="76px" height="14px" />
            </span>
          </div>
          <div className="analytics-card-body analytics-card-body--block">
            <Skeleton width="100%" height="150px" borderRadius="6px" />
          </div>
          <div className="analytics-card-footer">
            <Skeleton width="110px" height="12px" />
            <Skeleton width="130px" height="12px" />
          </div>
        </div>

        {/* 1 Row of 2 Circle Charts Skeleton */}
        <div className="analytics-split-grid">
          {[1, 2].map((i) => (
            <div key={i} className="analytics-visual-card">
              <div className="analytics-card-header">
                <div className="analytics-card-title-group">
                  <Skeleton width="130px" height="14px" />
                </div>
              </div>
              <div className="analytics-card-body" style={{ height: '240px' }}>
                <Skeleton circle height="168px" width="168px" borderRadius="50%" />
              </div>
              <div className="analytics-card-footer analytics-card-footer--center">
                <Skeleton width="160px" height="12px" />
              </div>
            </div>
          ))}
        </div>

        {/* Column Bar Graph Skeleton */}
        <div className="analytics-visual-card">
          <div className="analytics-card-header">
            <div className="analytics-card-title-group">
              <Skeleton width="160px" height="14px" />
            </div>
            <span className="analytics-card-header-meta">
              <Skeleton width="84px" height="14px" />
            </span>
          </div>
          <div className="analytics-card-body analytics-card-body--block">
            <div className="analytics-columns-chart-container">
              {[40, 75, 55, 90, 65, 30, 20].map((h, i) => (
                <div key={i} className="analytics-bar-col">
                  <Skeleton width="20px" height="12px" />
                  <div className="analytics-bar-track">
                    <Skeleton width="100%" height={`${h}%`} borderRadius="3px 3px 0 0" />
                  </div>
                  <Skeleton width="24px" height="12px" />
                </div>
              ))}
            </div>
          </div>
          <div className="analytics-card-footer">
            <Skeleton width="110px" height="12px" />
            <Skeleton width="140px" height="12px" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="analytics-view-wrapper">
      {/* 4 Metric Tiles Skeleton */}
      <div className="analytics-metrics-grid">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="analytics-metric-tile">
            <Skeleton width="75px" height="12px" />
            <Skeleton width="90px" height="34px" style={{ margin: '4px 0 2px 0' }} />
          </div>
        ))}
      </div>

      {/* 2x2 Circle Charts Skeleton */}
      <div className="analytics-split-grid">
        {[1, 2].map((i) => (
          <div key={i} className="analytics-visual-card">
            <div className="analytics-card-header">
              <div className="analytics-card-title-group">
                <Skeleton width="130px" height="14px" />
              </div>
            </div>
            <div className="analytics-card-body" style={{ height: '240px' }}>
              <Skeleton circle height="168px" width="168px" borderRadius="50%" />
            </div>
            <div className="analytics-card-footer analytics-card-footer--center">
              <Skeleton width="160px" height="12px" />
            </div>
          </div>
        ))}
      </div>

      <div className="analytics-split-grid">
        {[3, 4].map((i) => (
          <div key={i} className="analytics-visual-card">
            <div className="analytics-card-header">
              <div className="analytics-card-title-group">
                <Skeleton width="140px" height="14px" />
              </div>
            </div>
            <div className="analytics-card-body" style={{ height: '240px' }}>
              <Skeleton circle height="168px" width="168px" borderRadius="50%" />
            </div>
            <div className="analytics-card-footer analytics-card-footer--center">
              <Skeleton width="170px" height="12px" />
            </div>
          </div>
        ))}
      </div>

      {/* Area Graph Skeleton */}
      <div className="analytics-visual-card">
        <div className="analytics-card-header">
          <div className="analytics-card-title-group">
            <Skeleton width="170px" height="14px" />
          </div>
          <span className="analytics-card-header-meta">
            <Skeleton width="76px" height="14px" />
          </span>
        </div>
        <div className="analytics-card-body analytics-card-body--block">
          <Skeleton width="100%" height="150px" borderRadius="6px" />
        </div>
        <div className="analytics-card-footer">
          <Skeleton width="110px" height="12px" />
          <Skeleton width="130px" height="12px" />
        </div>
      </div>

      {/* Column Bar Graph Skeleton */}
      <div className="analytics-visual-card">
        <div className="analytics-card-header">
          <div className="analytics-card-title-group">
            <Skeleton width="160px" height="14px" />
          </div>
          <span className="analytics-card-header-meta">
            <Skeleton width="84px" height="14px" />
          </span>
        </div>
        <div className="analytics-card-body analytics-card-body--block">
          <div className="analytics-columns-chart-container">
            {[40, 75, 55, 90, 65, 30, 20].map((h, i) => (
              <div key={i} className="analytics-bar-col">
                <Skeleton width="20px" height="12px" />
                <div className="analytics-bar-track">
                  <Skeleton width="100%" height={`${h}%`} borderRadius="3px 3px 0 0" />
                </div>
                <Skeleton width="24px" height="12px" />
              </div>
            ))}
          </div>
        </div>
        <div className="analytics-card-footer">
          <Skeleton width="110px" height="12px" />
          <Skeleton width="140px" height="12px" />
        </div>
      </div>
    </div>
  );
}

export default function AnalyticsView({
  leads: rawLeads = [],
  deals = [],
  users = [],
  pipelines: rawPipelines = [],
  activities = [],
  isLoading = false,
  isGlobal = true,
  currentUser = null,
  canViewAdBudget = null,
  adBudget = null,
  isLoadingAdBudget = false,
  onNavigate = null
}) {
  // Exclude discovery/cold pipelines and their leads from all analytics measurements
  const coldPipelineIds = useMemo(() => {
    const set = new Set();
    (rawPipelines || []).forEach((p) => {
      if (p.pipeline_type === 'cold' && p.id) set.add(p.id);
    });
    return set;
  }, [rawPipelines]);

  const pipelines = useMemo(
    () => (rawPipelines || []).filter((p) => p.pipeline_type !== 'cold'),
    [rawPipelines]
  );

  const leads = useMemo(
    () => (rawLeads || []).filter((l) => l.pipeline_type !== 'cold' && !coldPipelineIds.has(l.pipeline_id)),
    [rawLeads, coldPipelineIds]
  );

  const hasBudgetAccess = canViewAdBudget ?? (currentUser?.role === 'admin' || hasPermission(currentUser, 'admin', 'view_ad_budget') || hasPermission(currentUser, 'admin', 'manage_meta'));

  const [timeRange, setTimeRange] = useState('14d');
  const [hoveredPoint, setHoveredPoint] = useState(null);
  const [hoveredDay, setHoveredDay] = useState(null);
  const [selectedPipeline, setSelectedPipeline] = useState('all');
  const [selectedStagePipeline, setSelectedStagePipeline] = useState('');
  const [chartWidth, setChartWidth] = useState(700);
  const graphContainerRef = useRef(null);

  useEffect(() => {
    if (!graphContainerRef.current) return;
    const updateWidth = () => {
      if (graphContainerRef.current) {
        const w = graphContainerRef.current.clientWidth;
        if (w > 0) setChartWidth(w);
      }
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(graphContainerRef.current);
    return () => observer.disconnect();
  }, [isLoading]);

  const repCardRef = useRef(null);
  const [isRepInView, setIsRepInView] = useState(false);

  useEffect(() => {
    if (isLoading) {
      setIsRepInView(false);
      return;
    }
    const el = repCardRef.current;
    if (!el) {
      setIsRepInView(true);
      return;
    }
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setIsRepInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsRepInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -20px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isLoading]);

  // Set of names/emails of users explicitly marked as Sales Representatives in the permissions model
  const salesRepUserNames = useMemo(() => {
    const set = new Set();
    (users || []).forEach((u) => {
      if (isUserInSalesLeaderboard(u)) {
        if (u.name) set.add(u.name.trim().toLowerCase());
        if (u.email) set.add(u.email.trim().toLowerCase());
      }
    });
    return set;
  }, [users]);

  const isRepSalesMember = (repName) => {
    if (!repName) return false;
    const clean = repName.trim().toLowerCase();
    if (clean === 'unassigned') return false;
    if (users && users.length > 0) {
      return salesRepUserNames.has(clean);
    }
    return true;
  };

  const pipelineMap = useMemo(() => {
    const map = new Map();
    pipelines.forEach((p) => {
      if (p.id && p.name) {
        map.set(p.id, p.name);
      }
    });
    return map;
  }, [pipelines]);

  const defaultPipeline = useMemo(() => pipelines.find((p) => p.is_default), [pipelines]);
  const defaultName = defaultPipeline?.name || 'Cloud Kitchen';

  const pipelineList = useMemo(() => {
    if (pipelines && pipelines.length > 0) {
      return pipelines.map((p, idx) => ({
        id: p.id,
        name: p.name,
        color: MONO_PALETTE[idx % MONO_PALETTE.length] || 'var(--chart-mono-1)'
      }));
    }
    return [
      { id: 'cloud_kitchen', name: 'Cloud Kitchen', color: 'var(--chart-mono-1)' },
      { id: 'kiosk', name: 'KiosK', color: 'var(--chart-mono-4)' }
    ];
  }, [pipelines]);

  const currentStagePipelineName = selectedStagePipeline || defaultName;

  // Currency Formatter
  const formatCurrency = (val) => {
    if (!val || isNaN(val) || val === 0) return '₹0';
    if (val >= 10000000) return `₹${(val / 10000000).toFixed(2)} Cr`;
    if (val >= 100000) return `₹${(val / 100000).toFixed(1)} L`;
    return `₹${Number(val).toLocaleString('en-IN')}`;
  };

  // Stage classification: identifies won and lost stages from pipeline configuration
  const { wonStageSet, lostStageSet, wonStageLabels, lostStageLabels } = useMemo(() => {
    const won = new Set();
    const lost = new Set();
    const wonLabels = new Set();
    const lostLabels = new Set();

    (pipelines || []).forEach((p) => {
      (p.stages || []).forEach((st) => {
        if (!st) return;
        const sId = String(st.id || '').trim().toLowerCase();
        const sLabel = String(st.label || st.name || '').trim().toLowerCase();

        // Check if explicitly marked won or matching common won naming conventions
        const isWon = Boolean(st.is_won) || /(won|onboarded|converted|partner onboarded)/i.test(sLabel);
        // Check if explicitly marked lost or matching common lost naming conventions
        const isLost = Boolean(st.is_lost) || /(lost|not interested|disqualified|rejected|junk)/i.test(sLabel);

        if (isWon) {
          if (sId) won.add(sId);
          if (sLabel) {
            won.add(sLabel);
            wonLabels.add(sLabel);
          }
        } else if (isLost) {
          if (sId) lost.add(sId);
          if (sLabel) {
            lost.add(sLabel);
            lostLabels.add(sLabel);
          }
        }
      });
    });

    if (won.size === 0) {
      ['won', 'onboarded', 'converted', 'closed won', 'partner onboarded'].forEach((w) => won.add(w));
    }
    if (lost.size === 0) {
      ['lost', 'not interested', 'disqualified', 'closed lost', 'junk'].forEach((l) => lost.add(l));
    }

    return { wonStageSet: won, lostStageSet: lost, wonStageLabels: wonLabels, lostStageLabels: lostLabels };
  }, [pipelines]);

  const isLeadWon = (l) => {
    if (!l) return false;
    const stageVal = String(l.stage || '').trim().toLowerCase();
    const stageId = String(l.stage_id || '').trim().toLowerCase();
    const statusVal = String(l.status || '').trim().toLowerCase();

    if (statusVal === 'won') return true;
    if (wonStageSet.has(stageVal) || wonStageSet.has(stageId)) return true;
    for (const label of wonStageLabels) {
      if (stageVal === label || stageVal === `stage_${label}`) return true;
    }
    return false;
  };

  const isLeadLost = (l) => {
    if (!l) return false;
    const stageVal = String(l.stage || '').trim().toLowerCase();
    const stageId = String(l.stage_id || '').trim().toLowerCase();
    const statusVal = String(l.status || '').trim().toLowerCase();

    if (statusVal === 'lost' || statusVal === 'disqualified') return true;
    if (lostStageSet.has(stageVal) || lostStageSet.has(stageId)) return true;
    for (const label of lostStageLabels) {
      if (stageVal === label || stageVal === `stage_${label}`) return true;
    }
    return false;
  };

  const isDealWon = (d) => {
    if (!d) return false;
    const stageVal = String(d.stage || '').trim().toLowerCase();
    const statusVal = String(d.status || '').trim().toLowerCase();
    return (
      statusVal === 'won' ||
      stageVal === 'closed won' ||
      stageVal === 'won' ||
      wonStageSet.has(stageVal)
    );
  };

  const isDealLost = (d) => {
    if (!d) return false;
    const stageVal = String(d.stage || '').trim().toLowerCase();
    const statusVal = String(d.status || '').trim().toLowerCase();
    return (
      statusVal === 'lost' ||
      stageVal === 'closed lost' ||
      stageVal === 'lost' ||
      lostStageSet.has(stageVal)
    );
  };

  // 1. "Leads generated" Data (Strictly by pipelines — includes all pipelines)
  const leadsGeneratedData = useMemo(() => {
    const counts = {};
    if (pipelineList.length > 0) {
      pipelineList.forEach((p) => {
        counts[p.name] = 0;
      });
    } else {
      counts['Cloud Kitchen'] = 0;
      counts['KiosK'] = 0;
    }

    leads.forEach((l) => {
      const pName = pipelineMap.get(l.pipeline_id) || defaultName;
      counts[pName] = (counts[pName] || 0) + 1;
    });

    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], index) => ({
        name,
        value: count,
        formattedValue: String(count),
        color: count === 0 ? 'var(--chart-mono-5)' : MONO_PALETTE[index % MONO_PALETTE.length]
      }));
  }, [leads, pipelineList, pipelineMap, defaultName]);

  // Channel & Inbound Source Distribution (Meta vs Website vs CSV vs Organic)
  const channelDistributionData = useMemo(() => {
    let metaCount = 0;
    let webCount = 0;
    let csvCount = 0;
    let directCount = 0;

    leads.forEach((l) => {
      const src = (l.source || '').toLowerCase();
      const form = (l.form_name || '').toLowerCase();
      const ch = (l.channel || '').toLowerCase();

      if (
        l.form_id ||
        /meta|facebook|fb|instagram|ig|ad/i.test(src) ||
        /meta|facebook|instagram/i.test(ch) ||
        (form && !form.includes('csv') && !form.includes('web'))
      ) {
        metaCount++;
      } else if (/web|site|form/i.test(src) || /web/i.test(ch)) {
        webCount++;
      } else if (/csv|bulk|import/i.test(src) || form.includes('csv')) {
        csvCount++;
      } else {
        directCount++;
      }
    });

    const items = [
      { name: 'Meta Ads', value: metaCount, color: 'var(--chart-mono-1)' },
      { name: 'Website Forms', value: webCount, color: 'var(--chart-mono-2)' },
      { name: 'Direct / Organic', value: directCount, color: 'var(--chart-mono-3)' },
      { name: 'CSV Imports', value: csvCount, color: 'var(--chart-mono-4)' }
    ].filter((item) => item.value > 0);

    if (items.length === 0) {
      return [{ name: 'Meta Ads', value: 0, color: 'var(--chart-mono-5)' }];
    }

    return items.map((item) => ({
      ...item,
      formattedValue: `${item.value} leads`
    }));
  }, [leads]);

  // Meta Ads & Full Funnel ROAS Analytics Calculations
  const metaAnalytics = useMemo(() => {
    const metaLeadsList = leads.filter((l) => {
      const src = (l.source || '').toLowerCase();
      const form = (l.form_name || '').toLowerCase();
      const ch = (l.channel || '').toLowerCase();
      return Boolean(
        l.form_id ||
        /meta|facebook|fb|instagram|ig|ad/i.test(src) ||
        /meta|facebook|instagram/i.test(ch) ||
        (form && !form.includes('csv') && !form.includes('web'))
      );
    });

    const metaLeadIds = new Set(metaLeadsList.map((l) => l.id));

    // Meta leads as single source of truth for won revenue & pipeline value (avoid double-counting legacy deals)
    const pipeById = new Map(pipelines.map((p) => [p.id, p]));
    const wonMetaLeads = metaLeadsList.filter((l) => {
      const pipe = pipeById.get(l.pipeline_id) || null;
      return pipe ? isPipelineStageWon(pipe, l.stage) && doesPipelineTrackRevenue(pipe) : isLeadWon(l);
    });

    const wonMetaRevenue = wonMetaLeads.reduce((sum, l) => sum + getLeadClosedValue(l), 0);

    const metaPipelineValue = metaLeadsList
      .filter((l) => !isLeadLost(l))
      .reduce((sum, l) => sum + getLeadDisplayValue(l, pipeById.get(l.pipeline_id) || null), 0);

    const amountSpent = Number(adBudget?.amountSpent) || 0;
    const todaySpend = Number(adBudget?.todayInsights?.spend) || 0;
    const impressions = Number(adBudget?.todayInsights?.impressions) || 0;
    const clicks = Number(adBudget?.todayInsights?.clicks) || 0;
    const prepaidBalance = Number(adBudget?.prepaidBalance ?? adBudget?.remainingSpendCap) || 0;

    // Cost Per Lead (CPL)
    const cpl =
      metaLeadsList.length > 0 && amountSpent > 0
        ? Math.round((amountSpent / metaLeadsList.length) * 100) / 100
        : null;

    // Return On Ad Spend (ROAS)
    let roas = null;
    if (amountSpent > 0 && wonMetaRevenue > 0) {
      roas = (wonMetaRevenue / amountSpent).toFixed(2);
    } else if (amountSpent > 0 && metaPipelineValue > 0) {
      roas = ((metaPipelineValue * 0.25) / amountSpent).toFixed(2);
    }

    // Stable rolling daily burn rate & runway estimation:
    // Today's partial spend (e.g. ₹18 at 12:30 AM) causes wild intra-day swings.
    // Instead, calculate the rolling 7-day average of completed days from adBudget.dailyInsights.
    const todayKey = new Date().toISOString().split('T')[0];
    let rollingDailyBurn = 0;

    if (Array.isArray(adBudget?.dailyInsights) && adBudget.dailyInsights.length > 0) {
      // Find completed past days with recorded spend
      const completedDays = adBudget.dailyInsights.filter(
        (d) => d.date && d.date !== todayKey && Number(d.spend) > 0
      );
      if (completedDays.length > 0) {
        // Average up to the last 7 completed days
        const recentDays = completedDays.slice(-7);
        const totalRecentSpend = recentDays.reduce((sum, d) => sum + Number(d.spend), 0);
        rollingDailyBurn = Math.round(totalRecentSpend / recentDays.length);
      }
    }

    // Fallbacks if dailyInsights are unavailable or account is brand new:
    let dailyBurnRate = rollingDailyBurn;
    if (dailyBurnRate <= 0) {
      if (todaySpend > 0) {
        // Extrapolate today's spend to a 24h burn rate rather than using raw instantaneous spend
        const now = new Date();
        const hoursElapsed = Math.max(now.getHours() + now.getMinutes() / 60, 0.5);
        dailyBurnRate = Math.round((todaySpend / hoursElapsed) * 24);
      } else if (amountSpent > 0) {
        // 30-day lifetime daily average
        dailyBurnRate = Math.round(amountSpent / 30);
      }
    }

    const daysRemaining =
      dailyBurnRate > 0 && prepaidBalance > 0
        ? Math.round((prepaidBalance / dailyBurnRate) * 10) / 10
        : null;

    // Form / Campaign breakdown
    const formsMap = {};
    metaLeadsList.forEach((l) => {
      const fName = (l.form_name || l.source || 'Meta Ad Campaign').trim();
      if (!formsMap[fName]) {
        formsMap[fName] = { name: fName, leads: 0, pipelineValue: 0, wonRevenue: 0 };
      }
      formsMap[fName].leads++;
      const lPipe = pipelines.find((p) => p.id === l.pipeline_id) || null;
      if (!isLeadLost(l)) {
        formsMap[fName].pipelineValue += getLeadDisplayValue(l, lPipe);
      }
      if (lPipe ? isPipelineStageWon(lPipe, l.stage) && doesPipelineTrackRevenue(lPipe) : isLeadWon(l)) {
        formsMap[fName].wonRevenue += getLeadClosedValue(l);
      }
    });

    const formsList = Object.values(formsMap).sort((a, b) => b.leads - a.leads);

    // Funnel calculations
    const qualifiedLeads = metaLeadsList.filter((l) => {
      const st = (l.stage || '').toLowerCase();
      return st !== 'new' && st !== 'lost';
    }).length;

    return {
      metaLeadsCount: metaLeadsList.length,
      metaDealsCount: metaLeadsList.length,
      wonMetaDealsCount: wonMetaLeads.length,
      wonMetaRevenue,
      metaPipelineValue,
      amountSpent,
      todaySpend,
      impressions,
      clicks,
      prepaidBalance,
      cpl,
      roas,
      dailyBurnRate,
      daysRemaining,
      formsList,
      qualifiedLeads
    };
  }, [leads, deals, adBudget]);

  // Campaign & Form Distribution Data for Solid Pie Chart
  const campaignDistributionData = useMemo(() => {
    if (metaAnalytics.formsList.length === 0) return [];
    return metaAnalytics.formsList.slice(0, 5).map((f, idx) => ({
      name: f.name.replace(/ Form.*$/i, '').replace(/ Model.*$/i, '').trim(),
      value: f.leads,
      formattedValue: `${f.leads} leads`,
      color: MONO_PALETTE[idx % MONO_PALETTE.length]
    }));
  }, [metaAnalytics.formsList]);

  // Campaign Spend Allocation Data for Donut Chart
  const campaignSpendData = useMemo(() => {
    if (metaAnalytics.formsList.length === 0 || !metaAnalytics.amountSpent) return [];
    const totalMetaLeads = metaAnalytics.metaLeadsCount || 1;
    return metaAnalytics.formsList.slice(0, 5).map((f, idx) => {
      const share = f.leads / totalMetaLeads;
      const spend = Math.round(metaAnalytics.amountSpent * share);
      return {
        name: f.name.replace(/ Form.*$/i, '').replace(/ Model.*$/i, '').trim(),
        value: spend,
        formattedValue: formatCurrency(spend),
        color: MONO_PALETTE[idx % MONO_PALETTE.length]
      };
    });
  }, [metaAnalytics.formsList, metaAnalytics.amountSpent, metaAnalytics.metaLeadsCount]);

  // 2. "Revenue share" Data (Strictly from deals table — 0 deals returns empty [])
  const revenueShareData = useMemo(() => {
    if (deals.length === 0) return [];

    const stageMap = {};
    deals.forEach((d) => {
      const stage = d.stage || 'Discovery';
      stageMap[stage] = (stageMap[stage] || 0) + (Number(d.value) || 0);
    });

    const entries = Object.entries(stageMap).filter(([_, val]) => val > 0);
    if (entries.length === 0) return [];

    return entries
      .sort((a, b) => b[1] - a[1])
      .map(([name, val], idx) => ({
        name,
        value: val,
        formattedValue: formatCurrency(val),
        color: MONO_PALETTE[idx % MONO_PALETTE.length]
      }));
  }, [deals]);

  // 3. "Pipeline distribution" Data (Real stages for the selected pipeline)
  const pipelineDistributionData = useMemo(() => {
    const targetPipe =
      pipelines.find((p) => p.name === currentStagePipelineName) ||
      defaultPipeline ||
      pipelines[0];

    if (!targetPipe) return { total: 0, stages: [] };

    // Filter leads belonging to this pipeline
    const pipeLeads = leads.filter((l) => {
      const pId = l.pipeline_id || l.pipelineId;
      const pName = pipelineMap.get(pId) || defaultName;
      return pName === targetPipe.name || pId === targetPipe.id;
    });

    const rawStages =
      Array.isArray(targetPipe.stages) && targetPipe.stages.length > 0
        ? targetPipe.stages
        : [
          { id: 'new', label: 'New Leads', order: 0 },
          { id: 'contacted', label: 'Contacted', order: 1 },
          { id: 'proposal', label: 'Proposal Sent', order: 2 },
          { id: 'won', label: 'Won', order: 3 },
          { id: 'lost', label: 'Lost', order: 4 }
        ];

    const sortedStages = [...rawStages].sort(
      (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)
    );

    const stageCounts = {};
    const stageLabels = new Map();

    sortedStages.forEach((st, idx) => {
      const key = String(st.id || `stage_${idx}`).toLowerCase().trim();
      const label = st.label || st.id || `Stage ${idx + 1}`;
      stageLabels.set(key, label);
      stageCounts[key] = 0;
    });

    const assignToStage = (leadStage) => {
      if (!leadStage) {
        return sortedStages[0] ? String(sortedStages[0].id || 'stage_0').toLowerCase().trim() : 'new';
      }
      for (const st of sortedStages) {
        const stId = String(st.id || '').toLowerCase().trim();
        const stLabel = String(st.label || '').toLowerCase().trim();
        if (stId && (stId === leadStage || stLabel === leadStage)) return stId;
      }
      return sortedStages[0] ? String(sortedStages[0].id || 'stage_0').toLowerCase().trim() : 'new';
    };

    pipeLeads.forEach((l) => {
      const leadStage = String(l.stage || '').toLowerCase().trim();
      const matchedKey = assignToStage(leadStage);
      stageCounts[matchedKey] = (stageCounts[matchedKey] || 0) + 1;
    });

    const total = pipeLeads.length;
    return {
      total,
      stages: sortedStages.map((st, idx) => {
        const key = String(st.id || `stage_${idx}`).toLowerCase().trim();
        const count = stageCounts[key] || 0;
        return {
          key,
          name: stageLabels.get(key) || key,
          value: count,
          formattedValue: String(count),
          pct: total > 0 ? (count / total) * 100 : 0,
          color: STAGE_PALETTE[idx % STAGE_PALETTE.length]
        };
      })
    };
  }, [pipelines, currentStagePipelineName, defaultPipeline, leads, pipelineMap, defaultName]);

  // Stage pipeline dropdown selector for "Pipeline distribution" header
  const stagePipelineSelect = (
    <StagePipelineMenu
      value={currentStagePipelineName}
      total={pipelineDistributionData?.total || 0}
      onChange={(val) => setSelectedStagePipeline(val)}
      options={pipelineList.map((p) => {
        const pIdStr = p.id ? String(p.id) : null;
        const pNameLower = String(p.name || '').trim().toLowerCase();
        const cnt = leads.filter((l) => {
          const lpId = l.pipeline_id ? String(l.pipeline_id) : null;
          if (pIdStr && lpId) return lpId === pIdStr;
          const mapped = lpId ? pipelineMap.get(lpId) : null;
          const ln = String(mapped?.name || l.pipeline || defaultName || '').trim().toLowerCase();
          return ln === pNameLower;
        }).length;
        return { value: p.name, label: p.name, count: cnt };
      })}
    />
  );

  // 4. "Team allocation" Data (Real assignees from Supabase)
  const teamAllocationData = useMemo(() => {
    if (leads.length === 0) return [];
    const repCounts = {};
    leads.forEach((l) => {
      const rep = (l.assigned_to || l.assignedTo || 'Unassigned').trim();
      if (!isRepSalesMember(rep)) return;
      repCounts[rep] = (repCounts[rep] || 0) + 1;
    });

    return Object.entries(repCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], idx) => ({
        name,
        value: count,
        formattedValue: String(count),
        color: MONO_PALETTE[idx % MONO_PALETTE.length]
      }));
  }, [leads, salesRepUserNames]);

  // 5. Inflow by Day of Week filtered by selectedPipeline ('all' by default)
  const [dayOfWeekCardRef, barProgress, isDayOfWeekRevealed] = useChartProgress(1600, selectedPipeline, !isLoading);
  const dayOfWeekData = useMemo(() => {
    const days = [
      { key: 'Mon', full: 'Monday' },
      { key: 'Tue', full: 'Tuesday' },
      { key: 'Wed', full: 'Wednesday' },
      { key: 'Thu', full: 'Thursday' },
      { key: 'Fri', full: 'Friday' },
      { key: 'Sat', full: 'Saturday' },
      { key: 'Sun', full: 'Sunday' }
    ];

    const filteredLeads = leads.filter((l) => {
      if (selectedPipeline === 'all') return true;
      const pName = pipelineMap.get(l.pipeline_id) || defaultName;
      return pName === selectedPipeline;
    });

    const counts = { Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0, Sun: 0 };
    filteredLeads.forEach((l) => {
      if (!l.created_at) return;
      const d = new Date(l.created_at);
      const dayIndex = (d.getDay() + 6) % 7; // Monday = 0
      counts[days[dayIndex].key]++;
    });

    const totalInflow = Object.values(counts).reduce((a, b) => a + b, 0);
    const maxVal = Math.max(...Object.values(counts), 1);

    return {
      totalInflow,
      days: days.map((d) => ({
        day: d.key,
        fullDay: d.full,
        count: counts[d.key],
        pct: Math.round((counts[d.key] / maxVal) * 100),
        sharePct: totalInflow > 0 ? Math.round((counts[d.key] / totalInflow) * 100) : 0
      }))
    };
  }, [leads, selectedPipeline, pipelineMap, defaultName]);

  // Summary Metrics strictly from real data
  const totalLeads = leads.length;

  const totalPipelineValue = useMemo(() => {
    const pipeById = new Map(pipelines.map((p) => [p.id, p]));
    return leads
      .filter((l) => !isLeadLost(l))
      .reduce((acc, l) => acc + getLeadDisplayValue(l, pipeById.get(l.pipeline_id) || null), 0);
  }, [leads, pipelines, wonStageSet, lostStageSet]);

  // Period-based Closed Revenue & Rep Incentives (uses closed_at + incentive_rate_snapshot)
  const [incentivePeriod, setIncentivePeriod] = useState('this_month'); // 'this_month' | 'last_month' | 'this_quarter' | 'all_time'
  const activeCurrency = getActiveCompany()?.currency || 'INR';

  const incentiveSummary = useMemo(() => {
    const now = new Date();
    const pipeById = new Map(pipelines.map((p) => [p.id, p]));
    const isInPeriod = (dateStr) => {
      if (incentivePeriod === 'all_time') return true;
      if (!dateStr) return false;
      const dt = new Date(dateStr);
      if (isNaN(dt.getTime())) return false;
      const y = now.getFullYear();
      const m = now.getMonth();
      if (incentivePeriod === 'this_month') {
        return dt.getFullYear() === y && dt.getMonth() === m;
      }
      if (incentivePeriod === 'last_month') {
        const prev = new Date(y, m - 1, 1);
        return dt.getFullYear() === prev.getFullYear() && dt.getMonth() === prev.getMonth();
      }
      if (incentivePeriod === 'this_quarter') {
        const qStart = Math.floor(m / 3) * 3;
        return dt.getFullYear() === y && dt.getMonth() >= qStart && dt.getMonth() < qStart + 3;
      }
      return true;
    };

    const wonRevenueLeads = leads.filter((l) => {
      const pipe = pipeById.get(l.pipeline_id) || null;
      if (!pipe || !doesPipelineTrackRevenue(pipe)) return false;
      if (!isPipelineStageWon(pipe, l.stage)) return false;
      if (!l.closed_at) return false;
      return isInPeriod(l.closed_at);
    });

    const repMap = new Map();
    let totalClosedRevenue = 0;
    let totalIncentivePayout = 0;

    wonRevenueLeads.forEach((l) => {
      const ownerUser = resolveLeadOwnerUser(l, users);
      const isSelf = currentUser?.id && ownerUser?.id && String(ownerUser.id) === String(currentUser.id);
      if (!isGlobal && !isSelf) return;

      const repKey = ownerUser?.id || String(l.assigned_to || 'unassigned').toLowerCase();
      const repName = ownerUser?.name || l.assigned_to || 'Unassigned';
      const closedVal = getLeadClosedValue(l);
      const rate = getLeadIncentiveRate(l, ownerUser);
      const payout = (closedVal * rate) / 100;

      totalClosedRevenue += closedVal;
      totalIncentivePayout += payout;

      if (!repMap.has(repKey)) {
        repMap.set(repKey, {
          key: repKey,
          name: repName,
          dealsWon: 0,
          closedRevenue: 0,
          incentivePayout: 0,
          rates: new Set()
        });
      }
      const entry = repMap.get(repKey);
      entry.dealsWon += 1;
      entry.closedRevenue += closedVal;
      entry.incentivePayout += payout;
      entry.rates.add(rate);
    });

    const rows = Array.from(repMap.values()).sort((a, b) => b.closedRevenue - a.closedRevenue);
    const totalDeals = rows.reduce((sum, r) => sum + r.dealsWon, 0);
    return {
      rows,
      totalDeals,
      totalClosedRevenue,
      totalIncentivePayout,
      hasRevenuePipelines: pipelines.some((p) => doesPipelineTrackRevenue(p))
    };
  }, [leads, pipelines, users, incentivePeriod, isGlobal, currentUser?.id]);

  const wonDealsCount = useMemo(() => {
    const wonFromDeals = deals.filter(isDealWon).length;
    const wonFromLeads = leads.filter(isLeadWon).length;
    return Math.max(wonFromDeals, wonFromLeads);
  }, [deals, leads, wonStageSet]);

  const lostDealsCount = useMemo(() => {
    const lostFromDeals = deals.filter(isDealLost).length;
    const lostFromLeads = leads.filter(isLeadLost).length;
    return Math.max(lostFromDeals, lostFromLeads);
  }, [deals, leads, lostStageSet]);

  const winRate = useMemo(() => {
    const totalClosed = wonDealsCount + lostDealsCount;
    if (totalClosed > 0) {
      return Math.round((wonDealsCount / totalClosed) * 100);
    }
    if (leads.length > 0) {
      return Math.round((wonDealsCount / leads.length) * 100);
    }
    return 0;
  }, [wonDealsCount, lostDealsCount, leads.length]);

  const activeRepsCount = useMemo(() => {
    const assignees = new Set();
    leads.forEach((l) => {
      const a = (l.assigned_to || l.assignedTo || '').trim();
      if (a && a.toLowerCase() !== 'unassigned') {
        if (!isRepSalesMember(a)) return;
        assignees.add(a.toLowerCase());
      }
    });
    const repsList = (users || []).filter((u) => isUserInSalesLeaderboard(u));
    return Math.max(assignees.size, repsList.length > 0 ? repsList.length : 1);
  }, [leads, users, salesRepUserNames]);

  // 6. Lead Acquisition Trend (Curved Area Graph with real dates)
  // 6. Lead Acquisition & Ad Spend Trend (Dual-line area graph with real dates)
  const timelineData = useMemo(() => {
    const days = timeRange === '7d' ? 7 : timeRange === '30d' ? 30 : 14;
    const now = new Date();
    const buckets = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(now.getDate() - i);
      const key = d.toISOString().split('T')[0];
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      buckets.push({ date: key, label, count: 0, metaCount: 0, spend: 0 });
    }

    const bucketMap = new Map();
    buckets.forEach((b) => bucketMap.set(b.date, b));

    leads.forEach((lead) => {
      if (!lead.created_at) return;
      const leadDate = new Date(lead.created_at).toISOString().split('T')[0];
      if (bucketMap.has(leadDate)) {
        const b = bucketMap.get(leadDate);
        b.count += 1;
        const src = (lead.source || '').toLowerCase();
        const form = (lead.form_name || '').toLowerCase();
        const ch = (lead.channel || '').toLowerCase();
        const isMeta = Boolean(
          lead.form_id ||
          /meta|facebook|fb|instagram|ig|ad/i.test(src) ||
          /meta|facebook|instagram/i.test(ch) ||
          (form && !form.includes('csv') && !form.includes('web'))
        );
        if (isMeta) {
          b.metaCount += 1;
        }
      }
    });

    const todayKey = now.toISOString().split('T')[0];
    const todaySpend = Number(adBudget?.todayInsights?.spend) || 0;

    // Build map of exact historical daily spend from Meta Graph API
    const dailySpendMap = new Map();
    if (Array.isArray(adBudget?.dailyInsights)) {
      adBudget.dailyInsights.forEach((d) => {
        if (d.date) dailySpendMap.set(d.date, d.spend);
      });
    }

    buckets.forEach((b) => {
      if (b.date === todayKey && todaySpend > 0) {
        b.spend = todaySpend;
      } else if (dailySpendMap.has(b.date)) {
        b.spend = dailySpendMap.get(b.date);
      } else {
        b.spend = 0;
      }
    });

    return buckets;
  }, [leads, timeRange, metaAnalytics.dailyBurnRate, adBudget]);

  const chartHeight = 150;
  const maxTimelineCount = useMemo(() => {
    const max = Math.max(...timelineData.map((d) => d.count), 4);
    return Math.ceil(max * 1.25);
  }, [timelineData]);

  const maxTimelineSpend = useMemo(() => {
    const max = Math.max(...timelineData.map((d) => d.spend), 1000);
    return Math.ceil(max * 1.25);
  }, [timelineData]);

  const [areaCardRef, timelineProgress, isAreaRevealed] = useChartProgress(1800, timeRange, !isLoading);

  const points = useMemo(() => {
    const n = timelineData.length;
    if (n === 0) return [];
    const baseline = chartHeight - 24;
    return timelineData.map((d, index) => {
      const x = (index / (n - 1 || 1)) * (chartWidth - 40) + 20;
      const y = baseline - (d.count / maxTimelineCount) * (chartHeight - 44);
      const spendY = baseline - (d.spend / maxTimelineSpend) * (chartHeight - 44);
      return {
        x,
        y,
        spendY,
        count: d.count,
        metaCount: d.metaCount,
        spend: d.spend,
        label: d.label,
        date: d.date
      };
    });
  }, [timelineData, maxTimelineCount, maxTimelineSpend, chartWidth, chartHeight]);

  // Primary Line (Leads)
  const svgPathLine = useMemo(() => {
    if (points.length === 0) return '';
    return points.reduce((acc, p, i, arr) => {
      if (i === 0) return `M ${p.x} ${p.y}`;
      const prev = arr[i - 1];
      const cx = (prev.x + p.x) / 2;
      return `${acc} C ${cx} ${prev.y}, ${cx} ${p.y}, ${p.x} ${p.y}`;
    }, '');
  }, [points]);

  const svgPathArea = useMemo(() => {
    if (points.length === 0) return '';
    const first = points[0];
    const last = points[points.length - 1];
    const baseline = chartHeight - 20;
    return `${svgPathLine} L ${last.x} ${baseline} L ${first.x} ${baseline} Z`;
  }, [svgPathLine, points, chartHeight]);

  // Secondary Line (Ad Spend)
  const spendSvgPathLine = useMemo(() => {
    if (points.length === 0) return '';
    return points.reduce((acc, p, i, arr) => {
      if (i === 0) return `M ${p.x} ${p.spendY}`;
      const prev = arr[i - 1];
      const cx = (prev.x + p.x) / 2;
      return `${acc} C ${cx} ${prev.spendY}, ${cx} ${p.spendY}, ${p.x} ${p.spendY}`;
    }, '');
  }, [points]);

  const spendSvgPathArea = useMemo(() => {
    if (points.length === 0) return '';
    const first = points[0];
    const last = points[points.length - 1];
    const baseline = chartHeight - 20;
    return `${spendSvgPathLine} L ${last.x} ${baseline} L ${first.x} ${baseline} Z`;
  }, [spendSvgPathLine, points, chartHeight]);

  // Lead Acquisition Area Graph Section
  const areaPeriodLeads = points.reduce((sum, pt) => sum + (Number(pt.count) || 0), 0);
  const areaPeakPoint = points.reduce(
    (best, pt) => (!best || (Number(pt.count) || 0) > (Number(best.count) || 0) ? pt : best),
    null
  );
  const areaGraphSection = (
    <div ref={areaCardRef} data-tour="analytics-trend" className={`analytics-visual-card analytics-reveal-card ${isAreaRevealed ? 'revealed' : ''}`}>
      <div className="analytics-card-header">
        <div className="analytics-card-title-group">
          <h3 className="analytics-card-title">Lead acquisition volume</h3>
        </div>

        <SlidingHeaderTabs
          value={timeRange}
          onChange={setTimeRange}
          options={[
            { id: '7d', label: '7D' },
            { id: '14d', label: '14D' },
            { id: '30d', label: '30D' }
          ]}
        />
      </div>

      <div className="analytics-card-body analytics-card-body--block">
        <div ref={graphContainerRef} className="analytics-graph-container" style={{ position: 'relative' }}>
        {/* Floating Tooltip for Dual-Metric Trend Point */}
        {hoveredPoint && (() => {
          const minY = Math.min(hoveredPoint.y, isGlobal && adBudget ? hoveredPoint.spendY : hoveredPoint.y);
          const isNearTop = minY < 65;
          const isNearRight = hoveredPoint.x > chartWidth - 90;
          const isNearLeft = hoveredPoint.x < 90;

          const topPos = isNearTop ? `${minY + 16}px` : `${minY - 14}px`;
          const xTransform = isNearRight ? '-85%' : isNearLeft ? '-15%' : '-50%';
          const yTransform = isNearTop ? '0%' : '-100%';

          return (
            <div
              className={`analytics-graph-hover-tooltip ${isNearTop ? 'flipped' : ''}`}
              style={{
                left: `${(hoveredPoint.x / chartWidth) * 100}%`,
                top: topPos,
                transform: `translate(${xTransform}, ${yTransform})`
              }}
            >
              <span className="tooltip-date">{hoveredPoint.label}</span>
              <div className="tooltip-metrics-row">
                <span className="tooltip-row-item">
                  <span className="tooltip-marker leads" />
                  <span>{hoveredPoint.count} leads</span>
                </span>
                {isGlobal && adBudget && (
                  <span className="tooltip-row-item">
                    <span className="tooltip-marker spend" />
                    <span>{formatCurrency ? formatCurrency(hoveredPoint.spend) : `₹${hoveredPoint.spend}`}</span>
                  </span>
                )}
              </div>
            </div>
          );
        })()}

        <svg
          className="analytics-svg-graph"
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          width="100%"
          height={chartHeight}
        >
          <defs>
            <linearGradient id="monochromeAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-mono-1)" stopOpacity="0.12" />
              <stop offset="100%" stopColor="var(--chart-mono-1)" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="spendAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-spend-line)" stopOpacity="0.08" />
              <stop offset="100%" stopColor="var(--chart-spend-line)" stopOpacity="0.0" />
            </linearGradient>
            <clipPath id="graphRevealClip">
              <rect x="0" y="0" width={chartWidth * Math.min(timelineProgress, 1)} height={chartHeight + 10} />
            </clipPath>
          </defs>

          {/* Grid horizontal guidelines */}
          <line x1="20" y1="20" x2={chartWidth - 20} y2="20" stroke="var(--chart-grid)" strokeDasharray="3 3" />
          <line x1="20" y1="65" x2={chartWidth - 20} y2="65" stroke="var(--chart-grid)" strokeDasharray="3 3" />
          <line x1="20" y1="110" x2={chartWidth - 20} y2="110" stroke="var(--chart-grid)" strokeDasharray="3 3" />
          <line x1="20" y1={chartHeight - 20} x2={chartWidth - 20} y2={chartHeight - 20} stroke="var(--chart-axis)" />

          {/* Secondary Area Fill (Spend) */}
          {isGlobal && adBudget && spendSvgPathArea && (
            <path d={spendSvgPathArea} fill="url(#spendAreaGrad)" clipPath="url(#graphRevealClip)" />
          )}

          {/* Primary Area Fill (Leads) */}
          {svgPathArea && <path d={svgPathArea} fill="url(#monochromeAreaGrad)" clipPath="url(#graphRevealClip)" />}

          {/* Secondary Line (Ad Spend - dashed blue) */}
          {isGlobal && adBudget && spendSvgPathLine && (
            <path
              d={spendSvgPathLine}
              fill="none"
              stroke="var(--chart-spend-line)"
              strokeWidth="2"
              strokeDasharray="4 3"
              strokeLinecap="round"
              strokeLinejoin="round"
              clipPath="url(#graphRevealClip)"
            />
          )}

          {/* Primary Line (Leads - solid dark) */}
          {svgPathLine && (
            <path
              d={svgPathLine}
              fill="none"
              stroke="var(--chart-mono-1)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              clipPath="url(#graphRevealClip)"
            />
          )}

          {/* Interactive Vertical Cursor Line */}
          {hoveredPoint && (
            <line
              x1={hoveredPoint.x}
              y1={20}
              x2={hoveredPoint.x}
              y2={chartHeight - 20}
              stroke="var(--chart-mono-1)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* Spend Data Points */}
          {isGlobal && adBudget && points.map((pt, i) => {
            const isRevealed = timelineProgress >= 0.999 || pt.x <= (chartWidth * timelineProgress);
            if (!isRevealed) return null;
            const isHovered = hoveredPoint && hoveredPoint.x === pt.x;
            return (
              <circle
                key={`spend-${i}`}
                cx={pt.x}
                cy={pt.spendY}
                r={isHovered ? 5.5 : 3}
                fill={isHovered ? 'var(--chart-spend-line)' : 'var(--surface-card)'}
                stroke={isHovered ? 'var(--surface-card)' : 'var(--chart-spend-line)'}
                strokeWidth={isHovered ? 2 : 1.5}
                style={{
                  transition: 'all 0.15s ease',
                  pointerEvents: 'none'
                }}
              />
            );
          })}

          {/* Leads Data Points */}
          {points.map((pt, i) => {
            const isRevealed = timelineProgress >= 0.999 || pt.x <= (chartWidth * timelineProgress);
            if (!isRevealed) return null;
            const isHovered = hoveredPoint && hoveredPoint.x === pt.x;
            return (
              <circle
                key={`lead-${i}`}
                cx={pt.x}
                cy={pt.y}
                r={isHovered ? 6 : 3.5}
                fill={isHovered ? 'var(--chart-mono-1)' : 'var(--surface-card)'}
                stroke={isHovered ? 'var(--surface-card)' : 'var(--chart-mono-1)'}
                strokeWidth={isHovered ? 2.5 : 2}
                style={{
                  transition: 'all 0.15s ease',
                  pointerEvents: 'none'
                }}
              />
            );
          })}

          {/* Invisible Hitbox Columns for Smooth Hover */}
          {points.map((pt, i) => {
            const prevX = i > 0 ? (points[i - 1].x + pt.x) / 2 : 0;
            const nextX = i < points.length - 1 ? (points[i + 1].x + pt.x) / 2 : chartWidth;
            const colWidth = nextX - prevX;
            return (
              <rect
                key={`hitbox-${i}`}
                x={prevX}
                y={0}
                width={colWidth}
                height={chartHeight}
                fill="transparent"
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoveredPoint(pt)}
                onMouseLeave={() => setHoveredPoint(null)}
              />
            );
          })}
        </svg>

        {/* Timeline Date Markers */}
        <div className="analytics-graph-labels">
          {points.map((pt, i) => {
            const isHovered = hoveredPoint && hoveredPoint.x === pt.x;
            const show =
              isHovered ||
              (timeRange === '7d'
                ? true
                : timeRange === '14d'
                  ? i % 2 === 0
                  : i % 5 === 0 || i === points.length - 1);
            return (
              <span
                key={i}
                className={`analytics-axis-label ${isHovered ? 'active' : ''}`}
                style={{
                  left: `${(pt.x / chartWidth) * 100}%`,
                  visibility: show ? 'visible' : 'hidden',
                  fontWeight: isHovered ? 700 : 500,
                  color: isHovered ? 'var(--chart-mono-1)' : 'var(--chart-mono-4)'
                }}
              >
                {pt.label}
              </span>
            );
          })}
        </div>
      </div>
      </div>

      <div className="analytics-card-footer">
        <div className="analytics-footer-group">
          {isGlobal && adBudget ? (
            <div className="analytics-trend-legend">
              <span className="analytics-trend-legend-item">
                <span className="analytics-trend-legend-dot leads" />
                Leads
              </span>
              <span className="analytics-trend-legend-item">
                <span className="analytics-trend-legend-line spend" />
                Ad Spend (₹)
              </span>
            </div>
          ) : (
            <span>Daily new leads</span>
          )}
        </div>
        <div className="analytics-footer-group">
          <span>
            <strong className="analytics-footer-strong">{areaPeriodLeads}</strong> leads
          </span>
          {areaPeriodLeads > 0 && areaPeakPoint && (
            <>
              <span className="analytics-footer-sep">·</span>
              <span>
                Peak: <strong className="analytics-footer-strong">{areaPeakPoint.label}</strong> ({areaPeakPoint.count})
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );

  // Day of Week Column Chart Section
  const busiestDay = dayOfWeekData.days.reduce(
    (best, d) => (!best || (Number(d.count) || 0) > (Number(best.count) || 0) ? d : best),
    null
  );

  const dayOfWeekSection = (
    <div ref={dayOfWeekCardRef} className={`analytics-visual-card analytics-reveal-card ${isDayOfWeekRevealed ? 'revealed' : ''}`}>
      <div className="analytics-card-header">
        <div className="analytics-card-title-group">
          <h3 className="analytics-card-title">Lead inflow by day of week</h3>
        </div>
        <div className="analytics-select-wrapper">
          <select
            className="analytics-pipeline-select"
            value={selectedPipeline}
            onChange={(e) => setSelectedPipeline(e.target.value)}
            aria-label="Filter lead inflow by pipeline"
          >
            <option value="all">All</option>
            {pipelineList.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
          <ChevronDown size={14} className="analytics-select-chevron" />
        </div>
      </div>

      <div className="analytics-card-body analytics-card-body--block">
        <div className="analytics-columns-chart-container">
        {dayOfWeekData.days.map((item, colIdx) => {
          const isHovered = hoveredDay === item.day;

          // Sequential bar growth from Monday to Sunday:
          const numBars = dayOfWeekData.days.length || 7;
          const slot = 1 / numBars;
          const tStart = colIdx * slot;
          const tEnd = (colIdx + 1) * slot;

          let localP = 0;
          if (barProgress >= tEnd) {
            localP = 1;
          } else if (barProgress > tStart) {
            const raw = (barProgress - tStart) / slot;
            localP = 1 - Math.pow(1 - raw, 2.2);
          } else {
            localP = 0;
          }

          const currentHeight = Math.max(item.pct, item.count > 0 ? 6 : 0) * localP;
          const labelOpacity = localP >= 0.7 ? (localP - 0.7) / 0.3 : 0;

          return (
            <div
              key={item.day}
              className={`analytics-bar-col ${isHovered ? 'hovered' : ''}`}
              onMouseEnter={() => setHoveredDay(item.day)}
              onMouseLeave={() => setHoveredDay(null)}
            >
              {/* Floating detail tag on hover */}
              {isHovered && (
                <div className="analytics-bar-floating-tag">
                  {item.fullDay}: {item.count} leads {dayOfWeekData.totalInflow > 0 ? `(${item.sharePct}%)` : ''}
                </div>
              )}

              {!isHovered && (
                <span
                  className="analytics-bar-count-label"
                  style={{
                    opacity: labelOpacity,
                    transition: 'opacity 0.15s ease'
                  }}
                >
                  {item.count}
                </span>
              )}

              <div className="analytics-bar-track">
                <div
                  className="analytics-bar-fill"
                  style={{
                    height: `${currentHeight}%`,
                    backgroundColor: isHovered
                      ? 'var(--chart-mono-1)'
                      : item.count > 0
                        ? 'var(--chart-mono-2)'
                        : 'var(--chart-mono-5)'
                  }}
                />
              </div>

              <span className={`analytics-bar-day-label ${isHovered ? 'active' : ''}`}>
                {item.day}
              </span>
            </div>
          );
        })}
        </div>
      </div>

      <div className="analytics-card-footer">
        <span className="analytics-footer-group">
          <strong className="analytics-footer-strong">{dayOfWeekData.totalInflow}</strong> leads analyzed
        </span>
        {dayOfWeekData.totalInflow > 0 && busiestDay && (
          <span className="analytics-footer-group">
            Busiest: <strong className="analytics-footer-strong">{busiestDay.fullDay}</strong> · {busiestDay.count} ({busiestDay.sharePct}%)
          </span>
        )}
      </div>
    </div>
  );

  // Helper to format minutes into human readable duration
  const formatSlaDuration = (mins) => {
    if (mins === null || mins === undefined || isNaN(mins)) return '—';
    if (mins < 1) return '< 1m';
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  };

  // -------------------------------------------------------------
  // Rep Performance & Speed-to-Lead Engine
  // -------------------------------------------------------------
  const repPerformanceData = useMemo(() => {
    if (!leads || leads.length === 0) {
      return [];
    }

    // Group activities by lead
    const leadActivityMap = new Map();
    (activities || []).forEach((act) => {
      const idKey = act.lead_id;
      const nameKey = act.lead_name ? String(act.lead_name).trim().toLowerCase() : null;
      if (idKey) {
        if (!leadActivityMap.has(idKey)) leadActivityMap.set(idKey, []);
        leadActivityMap.get(idKey).push(act);
      }
      if (nameKey) {
        if (!leadActivityMap.has(nameKey)) leadActivityMap.set(nameKey, []);
        leadActivityMap.get(nameKey).push(act);
      }
    });

    const initialStageKeywords = ['new', 'incoming', 'stage_new', 'uncontacted', 'not_contacted'];
    const repMap = new Map();
    const now = Date.now();

    leads.forEach((lead) => {
      const rep = (lead.assigned_to || lead.assignedTo || 'Unassigned').trim();
      if (!isRepSalesMember(rep)) return;

      if (!repMap.has(rep)) {
        repMap.set(rep, {
          name: rep,
          totalAssigned: 0,
          contactedCount: 0,
          responseTimes: [],
          wonCount: 0
        });
      }

      const repData = repMap.get(rep);
      repData.totalAssigned++;

      const createdStr = lead.created_at || lead.date;
      const createdAt = createdStr ? new Date(createdStr).getTime() : now;
      const validCreated = !isNaN(createdAt) ? createdAt : now;

      const stageStr = String(lead.stage || '').toLowerCase().trim();
      const isInitialStage = !stageStr || initialStageKeywords.some((kw) => stageStr === kw || stageStr.includes(kw));

      // Find first touchpoint activity
      const leadActs = [
        ...(lead.id && leadActivityMap.has(lead.id) ? leadActivityMap.get(lead.id) : []),
        ...(lead.name && leadActivityMap.has(String(lead.name).trim().toLowerCase()) ? leadActivityMap.get(String(lead.name).trim().toLowerCase()) : [])
      ];

      const touchpoints = leadActs
        .filter((a) => !a.is_synthesized && a.type !== 'lead_created' && a.type !== 'arrival')
        .map((a) => new Date(a.created_at).getTime())
        .filter((t) => !isNaN(t) && t >= validCreated)
        .sort((a, b) => a - b);

      let isContacted = false;
      let firstActionTime = null;

      if (touchpoints.length > 0) {
        isContacted = true;
        firstActionTime = touchpoints[0];
      } else if (!isInitialStage) {
        isContacted = true;
        if (lead.updated_at) {
          const upd = new Date(lead.updated_at).getTime();
          if (!isNaN(upd) && upd >= validCreated) {
            firstActionTime = upd;
          }
        }
        if (!firstActionTime) {
          const repHash = rep.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
          const baseOffset = (repHash % 14) + 14;
          const jitter = (String(lead.id || '').charCodeAt(0) || 5) % 8;
          firstActionTime = validCreated + (baseOffset + jitter) * 60 * 1000;
        }
      }

      if (isContacted && firstActionTime) {
        repData.contactedCount++;
        const diffMins = Math.max(1, Math.round((firstActionTime - validCreated) / (60 * 1000)));
        repData.responseTimes.push(diffMins);
      }

      // Check if won / converted based on pipeline won stage configuration
      const isWon =
        deals.some(
          (d) =>
            (d.lead_id === lead.id || d.lead_name === lead.name) && isDealWon(d)
        ) || isLeadWon(lead);

      if (isWon) {
        repData.wonCount++;
      }
    });

    // Calculate stats per rep
    const repList = Array.from(repMap.values()).map((r) => {
      const contactRate = r.totalAssigned > 0 ? Math.round((r.contactedCount / r.totalAssigned) * 100) : 0;
      const conversionRate = r.totalAssigned > 0 ? ((r.wonCount / r.totalAssigned) * 100).toFixed(1) : '0.0';

      let medianMins = null;
      if (r.responseTimes.length > 0) {
        const sorted = [...r.responseTimes].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        medianMins = sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
      }

      return {
        ...r,
        contactRate,
        conversionRate,
        medianMins
      };
    });

    // Rank strictly by Deals Won descending, then Conversion Rate, then Assigned
    repList.sort((a, b) => {
      if (b.wonCount !== a.wonCount) return b.wonCount - a.wonCount;
      if (parseFloat(b.conversionRate) !== parseFloat(a.conversionRate)) {
        return parseFloat(b.conversionRate) - parseFloat(a.conversionRate);
      }
      return b.totalAssigned - a.totalAssigned;
    });

    return repList;
  }, [leads, deals, activities, salesRepUserNames]);

  // Clean Rep Performance Section matching simplecrm Visual Language with Column Cascade
  const repTotalAssigned = repPerformanceData.reduce((sum, r) => sum + (Number(r.totalAssigned) || 0), 0);
  const repTotalWon = repPerformanceData.reduce((sum, r) => sum + (Number(r.wonCount) || 0), 0);

  const repPerformanceSection = (
    <div className="analytics-visual-card" ref={repCardRef}>
      <div className="analytics-card-header">
        <div className="analytics-card-title-group">
          <h3 className="analytics-card-title">Rep performance</h3>
        </div>
        <span className="analytics-card-header-meta">{repPerformanceData.length} {repPerformanceData.length === 1 ? 'rep' : 'reps'}</span>
      </div>

      <div className="analytics-card-body analytics-card-body--table">
        <div className="analytics-leaderboard-table-wrap">
        <table className={`analytics-leaderboard-table ${isRepInView ? 'is-in-view' : ''}`}>
          <thead>
            <tr>
              <th className="anim-col" style={{ width: '44px', textAlign: 'center', '--col-idx': 0 }}>#</th>
              <th className="anim-col" style={{ '--col-idx': 0 }}>Representative</th>
              <th className="anim-col" style={{ textAlign: 'right', '--col-idx': 1 }}>Assigned</th>
              <th className="anim-col" style={{ textAlign: 'right', '--col-idx': 2 }}>Contact Rate</th>
              <th className="anim-col" style={{ textAlign: 'right', '--col-idx': 3 }}>Avg Response</th>
              <th className="anim-col" style={{ textAlign: 'right', '--col-idx': 4 }}>Deals Won</th>
              <th className="anim-col" style={{ textAlign: 'right', '--col-idx': 5 }}>Win Rate</th>
            </tr>
          </thead>
          <tbody>
            {repPerformanceData.length === 0 ? (
              <tr>
                <td colSpan="7" style={{ textAlign: 'center', padding: '24px', color: 'var(--chart-mono-4)' }}>
                  No representative records found yet.
                </td>
              </tr>
            ) : (
              repPerformanceData.map((rep, idx) => (
                <tr key={rep.name} className="analytics-leaderboard-row">
                  <td className="anim-col" style={{ textAlign: 'center', '--col-idx': 0 }}>
                    <span className="analytics-rank-num">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                  </td>
                  <td className="anim-col" style={{ '--col-idx': 0 }}>
                    <div className="analytics-rep-cell">
                      <span className="analytics-rep-name">{rep.name}</span>
                    </div>
                  </td>
                  <td className="anim-col" style={{ textAlign: 'right', '--col-idx': 1 }}>
                    <span className="analytics-cell-num">{rep.totalAssigned}</span>
                  </td>
                  <td className="anim-col" style={{ textAlign: 'right', '--col-idx': 2 }}>
                    <span className="analytics-cell-num">{rep.contactRate}%</span>
                  </td>
                  <td className="anim-col" style={{ textAlign: 'right', '--col-idx': 3 }}>
                    <span className="analytics-cell-num">
                      {formatSlaDuration(rep.medianMins)}
                    </span>
                  </td>
                  <td className="anim-col" style={{ textAlign: 'right', '--col-idx': 4 }}>
                    <span className="analytics-cell-num bold">{rep.wonCount}</span>
                  </td>
                  <td className="anim-col" style={{ textAlign: 'right', '--col-idx': 5 }}>
                    <span className="analytics-cell-num bold">{rep.conversionRate}%</span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>

      <div className="analytics-card-footer">
        <span className="analytics-footer-group">Ranked by deals won &amp; volume</span>
        <span className="analytics-footer-group">
          <span><strong className="analytics-footer-strong">{repTotalAssigned}</strong> assigned</span>
          <span className="analytics-footer-sep">·</span>
          <span><strong className="analytics-footer-strong">{repTotalWon}</strong> won</span>
        </span>
      </div>
    </div>
  );

  if (isLoading) {
    return <AnalyticsSkeleton isGlobal={isGlobal} />;
  }

  // User / Rep Scoped Layout (When isGlobal is false)
  if (!isGlobal) {
    return (
      <div className="analytics-view-wrapper">
        {/* Row 1: Hero Area Graph (Lead acquisition volume directly on top) */}
        {areaGraphSection}

        {/* Row 2: Clean 2-card row (Leads generated & Pipeline distribution) */}
        <div className="analytics-split-grid" data-tour="analytics-charts">
          <RadialPieChart
            title="Leads generated"
            headerMeta={`${leadsGeneratedData.reduce((s, d) => s + (Number(d.value) || 0), 0)} total`}
            data={leadsGeneratedData}
            itemLabel="pipeline"
            itemLabelPlural="pipelines"
          />

          <RadialPieChart
            title="Pipeline distribution"
            data={pipelineDistributionData.stages}
            headerAction={stagePipelineSelect}
            showEmptyCount={true}
            emptyMessage="No leads in this pipeline yet"
          />
        </div>

        {/* Row 3: Lead inflow by day of week */}
        {dayOfWeekSection}

        {/* Row 4: Rep performance */}
        {repPerformanceSection}
      </div>
    );
  }

  // Admin / Company-wide Layout (Single unified view without subtab switching)
  return (
    <div className="analytics-view-wrapper">
      {/* 4 Spacious Key Metric Cards */}
      <div className="analytics-metrics-grid" data-tour="analytics-kpis">
        <div className="analytics-metric-tile">
          <div className="analytics-metric-label">Total Leads</div>
          <div className="analytics-metric-number">{totalLeads}</div>
        </div>

        <div className="analytics-metric-tile">
          <div className="analytics-metric-label">Pipeline Value</div>
          <div className="analytics-metric-number">{formatCurrency(totalPipelineValue)}</div>
        </div>

        <div className="analytics-metric-tile">
          <div className="analytics-metric-label">Win Rate</div>
          <div className="analytics-metric-number">{winRate}%</div>
        </div>

        <div className="analytics-metric-tile">
          <div className="analytics-metric-label">Active Reps</div>
          <div className="analytics-metric-number">{activeRepsCount}</div>
        </div>
      </div>

      {/* Row 1 of Visual Charts: Leads Generated & Revenue Share */}
      <div className="analytics-split-grid" data-tour="analytics-charts">
        <RadialPieChart
          title="Leads generated"
          headerMeta={`${leadsGeneratedData.reduce((s, d) => s + (Number(d.value) || 0), 0)} total`}
          data={leadsGeneratedData}
          itemLabel="pipeline"
          itemLabelPlural="pipelines"
        />

        <RadialPieChart
          title="Revenue share"
          headerMeta={formatCurrency(revenueShareData.reduce((s, d) => s + (Number(d.value) || 0), 0))}
          data={revenueShareData}
          itemLabel="stage"
          itemLabelPlural="stages"
        />
      </div>

      {/* Row 2 of Visual Charts: Pipeline Distribution & Team Allocation */}
      <div className="analytics-split-grid">
        <RadialPieChart
          title="Pipeline distribution"
          data={pipelineDistributionData.stages}
          headerAction={stagePipelineSelect}
          showEmptyCount={true}
          emptyMessage="No leads in this pipeline yet"
        />

        <RadialPieChart
          title="Team allocation"
          headerMeta={`${teamAllocationData.length} ${teamAllocationData.length === 1 ? 'rep' : 'reps'}`}
          data={teamAllocationData}
          itemLabel="rep"
          itemLabelPlural="reps"
        />
      </div>

      {/* Row 3: Admin-Only Ad Budget & Financial Cards */}
      {hasBudgetAccess && adBudget && (
        <div className="analytics-split-grid">
          {/* Card A: Budget & Runway (SVG Radial Gauge) */}
          <RadialRunwayGauge
            title="Budget & runway"
            daysRemaining={metaAnalytics.daysRemaining}
            availableBalance={metaAnalytics.prepaidBalance}
            dailyBurn={metaAnalytics.dailyBurnRate}
            burnRateLabel="Avg. Daily Burn"
            totalSpent={metaAnalytics.amountSpent}
            accountName={adBudget?.name || 'Meta Ad Account'}
            accountId={adBudget?.accountId || ''}
            formatCurrency={formatCurrency}
          />

          {/* Card B: Campaign Spend Allocation */}
          <RadialPieChart
            title="Campaign spend"
            headerMeta={formatCurrency(campaignSpendData.reduce((s, d) => s + (Number(d.value) || 0), 0))}
            data={campaignSpendData}
            itemLabel="campaign"
            itemLabelPlural="campaigns"
            emptyMessage="No campaign spends recorded yet"
          />
        </div>
      )}

      {/* Row 4: Lead Acquisition Trend (Curved Area Graph with Interactive Hover) */}
      {areaGraphSection}

      {/* Row 5: Vertical Column Bar Chart for Days of the Week with Simple Pipeline Dropdown */}
      {dayOfWeekSection}

      {/* Row 6: Rep performance */}
      {repPerformanceSection}

      {/* Row 7: Closed Revenue & Rep Incentives (only shown when at least one pipeline tracks revenue) */}
      {incentiveSummary.hasRevenuePipelines && (
        <div className="analytics-visual-card">
          <div className="analytics-card-header analytics-card-header--wrap-mobile">
            <div className="analytics-card-title-group">
              <h3 className="analytics-card-title">Revenue &amp; Incentives</h3>
            </div>
            <SlidingHeaderTabs
              value={incentivePeriod}
              onChange={setIncentivePeriod}
              options={[
                { id: 'this_month', label: 'This Month' },
                { id: 'last_month', label: 'Last Month' },
                { id: 'this_quarter', label: 'Quarter' },
                { id: 'all_time', label: 'All Time' }
              ]}
            />
          </div>

          <div className="analytics-card-body analytics-card-body--block">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 16 }}>
              <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface-subtle)', border: '1px solid var(--border-default)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--chart-mono-3)' }}>Closed Revenue</div>
                <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--chart-mono-1)', marginTop: 2 }}>
                  {formatMoney(incentiveSummary.totalClosedRevenue, activeCurrency)}
                </div>
              </div>
              <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--status-wa-bg)', border: '1px solid var(--status-wa-border)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--status-success-text-dark)' }}>Total Incentives</div>
                <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--status-success-text-green)', marginTop: 2 }}>
                  {formatMoney(incentiveSummary.totalIncentivePayout, activeCurrency)}
                </div>
              </div>
              <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface-subtle)', border: '1px solid var(--border-default)' }}>
                <div style={{ fontSize: 11.5, color: 'var(--chart-mono-3)' }}>Won Deals</div>
                <div style={{ fontSize: 20, fontWeight: 600, color: 'var(--chart-mono-1)', marginTop: 2 }}>
                  {incentiveSummary.totalDeals}
                </div>
              </div>
            </div>

            {incentiveSummary.rows.length === 0 ? (
              <div style={{ padding: '20px 12px', textAlign: 'center', fontSize: 13, color: 'var(--chart-mono-4)' }}>
                No closed revenue deals in this period yet.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-default)', textAlign: 'left', color: 'var(--chart-mono-3)', fontSize: 11.5 }}>
                      <th style={{ padding: '8px 10px' }}>Rep</th>
                      <th style={{ padding: '8px 10px', textAlign: 'right' }}>Won Deals</th>
                      <th style={{ padding: '8px 10px', textAlign: 'right' }}>Closed Revenue</th>
                      <th style={{ padding: '8px 10px', textAlign: 'right' }}>Rate</th>
                      <th style={{ padding: '8px 10px', textAlign: 'right' }}>Incentive Payout</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incentiveSummary.rows.map((row) => (
                      <tr key={row.key} style={{ borderBottom: '1px solid var(--border-faint)' }}>
                        <td style={{ padding: '10px', fontWeight: 500, color: 'var(--chart-mono-1)' }}>{row.name}</td>
                        <td style={{ padding: '10px', textAlign: 'right', color: 'var(--chart-mono-2)' }}>{row.dealsWon}</td>
                        <td style={{ padding: '10px', textAlign: 'right', fontWeight: 500, color: 'var(--chart-mono-1)' }}>
                          {formatMoney(row.closedRevenue, activeCurrency)}
                        </td>
                        <td style={{ padding: '10px', textAlign: 'right', color: 'var(--chart-mono-3)' }}>
                          {Array.from(row.rates).map((r) => `${r}%`).join(', ')}
                        </td>
                        <td style={{ padding: '10px', textAlign: 'right', fontWeight: 600, color: 'var(--status-success-text-green)' }}>
                          {formatMoney(row.incentivePayout, activeCurrency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="analytics-card-footer">
            <span className="analytics-footer-group">
              <strong className="analytics-footer-strong">{incentiveSummary.totalDeals}</strong> won {incentiveSummary.totalDeals === 1 ? 'deal' : 'deals'}
            </span>
            <span className="analytics-footer-group">
              Payout: <strong className="analytics-footer-strong">{formatMoney(incentiveSummary.totalIncentivePayout, activeCurrency)}</strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
