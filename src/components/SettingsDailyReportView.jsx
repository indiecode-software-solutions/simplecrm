import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import CustomSelect from './common/CustomSelect';
import Skeleton from './common/Skeleton';
import WorkReportDocument from './WorkReportDocument';
import {
  WORK_REPORT_TYPES,
  addDaysYmd,
  addMonthsYmd,
  fetchWorkReportData,
  getDateStrInTimeZone,
  getReportTypeMeta
} from '../lib/dailyReport';
import '../styles/leads.css';
import '../styles/admin.css';
import '../styles/pipeline.css';

function formatDayPill(dateStr, todayStr) {
  if (dateStr === todayStr) {
    return { top: 'Today', num: dateStr.slice(8, 10) };
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekday = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  return { top: weekday, num: String(d).padStart(2, '0') };
}

function getPrintFileName(report) {
  if (!report) return 'Work Report';
  const title = String(report.meta?.title || 'Work Report')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  const employee =
    !report.scopeAll && report.targetUser?.name ? ` - ${report.targetUser.name}` : '';
  const period = report.periodLabel ? ` - ${report.periodLabel}` : '';
  return `${title}${employee}${period}`
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function SettingsDailyReportView({ currentUser }) {
  const userId = currentUser?.id;
  const companyId = currentUser?.company_id || currentUser?.companyId;
  const [profileTimeZone, setProfileTimeZone] = useState(() => currentUser?.timezone || 'Asia/Kolkata');
  const todayStr = useMemo(() => getDateStrInTimeZone(new Date(), profileTimeZone), [profileTimeZone]);

  const [reportType, setReportType] = useState('daily_basic');
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [windowEndDate, setWindowEndDate] = useState(todayStr);
  const [targetUserId, setTargetUserId] = useState('all');
  const [teamMembers, setTeamMembers] = useState([]);
  const [report, setReport] = useState(null);
  const [loadingReport, setLoadingReport] = useState(true);
  const [error, setError] = useState('');
  const datePickerRef = useRef(null);
  const lastActiveDayIdxRef = useRef(6);
  const prevTodayRef = useRef(todayStr);

  const reportMeta = useMemo(() => getReportTypeMeta(reportType), [reportType]);
  const granularity = reportMeta.granularity;

  const reportTypeOptions = useMemo(
    () => WORK_REPORT_TYPES.map((type) => ({ value: type.value, label: type.label })),
    []
  );

  const assigneeOptions = useMemo(
    () => [
      { value: 'all', label: 'All team members', sublabel: 'Workspace-wide' },
      ...teamMembers.map((member) => ({
        value: String(member.id),
        label: member.name,
        sublabel: member.role === 'admin' ? 'Admin' : 'Member'
      }))
    ],
    [teamMembers]
  );

  const visibleDays = useMemo(() => {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      days.push(addDaysYmd(windowEndDate, -i));
    }
    return days;
  }, [windowEndDate]);

  useEffect(() => {
    if (granularity !== 'daily') return;
    setWindowEndDate((prev) => {
      if (selectedDate >= addDaysYmd(prev, -6) && selectedDate <= prev) return prev;
      return selectedDate > todayStr ? todayStr : selectedDate;
    });
  }, [granularity, selectedDate, todayStr]);

  // If the freshly loaded report resolves a different profile timezone than the
  // cached session, keep "today" and the default selected date aligned.
  useEffect(() => {
    const prevToday = prevTodayRef.current;
    if (prevToday === todayStr) return;
    prevTodayRef.current = todayStr;
    setSelectedDate((current) => (current === prevToday || current > todayStr ? todayStr : current));
    setWindowEndDate((current) => (current === prevToday || current > todayStr ? todayStr : current));
  }, [todayStr]);

  useEffect(() => {
    let active = true;
    async function loadReport() {
      if (!userId || !companyId) {
        setLoadingReport(false);
        return;
      }
      setLoadingReport(true);
      setError('');
      try {
        const data = await fetchWorkReportData(currentUser, {
          reportType,
          dateStr: selectedDate,
          targetUserId
        });
        if (!active) return;
        setReport(data);
        if (data?.teamMembers) setTeamMembers(data.teamMembers);
        if (data?.timeZone && data.timeZone !== profileTimeZone) {
          setProfileTimeZone(data.timeZone);
        }
      } catch (err) {
        if (active) setError(err?.message || 'Failed to load work report.');
      } finally {
        if (active) setLoadingReport(false);
      }
    }
    loadReport();
    return () => {
      active = false;
    };
  }, [userId, companyId, reportType, selectedDate, targetUserId, profileTimeZone]);

  const movePeriod = (direction) => {
    let next = selectedDate;
    if (granularity === 'weekly') next = addDaysYmd(selectedDate, direction * 7);
    else if (granularity === 'monthly') next = addMonthsYmd(selectedDate, direction);
    else next = addDaysYmd(selectedDate, direction);
    if (next > todayStr) next = todayStr;
    setSelectedDate(next);
    if (granularity === 'daily') setWindowEndDate(next > todayStr ? todayStr : next);
  };

  const isCurrentPeriod = report ? report.endDate >= todayStr : selectedDate >= todayStr;

  // Browser "Save as PDF" uses document.title as the suggested filename.
  useEffect(() => {
    let previousTitle = '';
    const handleBeforePrint = () => {
      previousTitle = document.title;
      document.title = getPrintFileName(report);
    };
    const handleAfterPrint = () => {
      if (previousTitle) {
        document.title = previousTitle;
        previousTitle = '';
      }
    };
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      if (previousTitle) document.title = previousTitle;
    };
  }, [report]);

  return (
    <div className="admin-view-container">
      <button
        type="button"
        className="report-print-btn"
        onClick={() => window.print()}
        aria-label="Print or save as PDF"
        title="Print / PDF"
      >
        <Printer size={17} strokeWidth={1.85} />
      </button>
      <div className="admin-view-inner" style={{ maxWidth: 1040 }}>
        <div className="report-controls">
          <div className="report-controls-group report-controls-date-group">
          {granularity === 'daily' ? (
            <div className="report-date-strip">
              <button
                type="button"
                className="report-nav-btn"
                onClick={() => setWindowEndDate((prev) => addDaysYmd(prev, -7))}
                aria-label="Previous week"
              >
                <ChevronLeft size={16} />
              </button>

              <div className="report-strip-track">
                {(() => {
                  const activeIdx = visibleDays.indexOf(selectedDate);
                  if (activeIdx >= 0) lastActiveDayIdxRef.current = activeIdx;
                  return (
                    <div
                      className="report-active-box"
                      aria-hidden="true"
                      style={{
                        transform: `translateX(calc(${lastActiveDayIdxRef.current} * (var(--report-day-w) + var(--report-day-gap))))`,
                        opacity: activeIdx >= 0 ? 1 : 0
                      }}
                    />
                  );
                })()}
                {visibleDays.map((dayStr) => {
                  const isSelected = dayStr === selectedDate;
                  const isFuture = dayStr > todayStr;
                  const { top, num } = formatDayPill(dayStr, todayStr);
                  return (
                    <button
                      key={dayStr}
                      type="button"
                      disabled={isFuture}
                      className={`report-day-btn ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => setSelectedDate(dayStr)}
                    >
                      <span className="report-day-weekday">{top}</span>
                      <span className="report-day-number">{num}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className="report-nav-btn"
                disabled={windowEndDate >= todayStr}
                onClick={() => {
                  const next = addDaysYmd(windowEndDate, 7);
                  setWindowEndDate(next > todayStr ? todayStr : next);
                }}
                aria-label="Next week"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          ) : (
            <div className="report-period-nav">
              <button
                type="button"
                className="report-nav-btn"
                onClick={() => movePeriod(-1)}
                aria-label={`Previous ${granularity === 'weekly' ? 'week' : 'month'}`}
              >
                <ChevronLeft size={16} />
              </button>
              <span className="report-period-label">{report?.periodLabel || selectedDate}</span>
              <button
                type="button"
                className="report-nav-btn"
                disabled={isCurrentPeriod}
                onClick={() => movePeriod(1)}
                aria-label={`Next ${granularity === 'weekly' ? 'week' : 'month'}`}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}

          <div className="report-calendar-wrap">
            <div style={{ position: 'relative' }}>
              <input
                ref={datePickerRef}
                type="date"
                value={selectedDate}
                max={todayStr}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  setSelectedDate(val);
                  setWindowEndDate(val > todayStr ? todayStr : val);
                }}
                style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
              />
              <button
                type="button"
                className="report-nav-btn"
                onClick={() => {
                  if (datePickerRef.current?.showPicker) datePickerRef.current.showPicker();
                  else datePickerRef.current?.focus();
                }}
                aria-label="Jump to date"
                title="Jump to date"
              >
                <Calendar size={15} />
              </button>
            </div>
          </div>
          </div>

          <div className="report-controls-group report-controls-filter-group">
            <CustomSelect
              className="report-custom-select report-type-select"
              menuClassName="report-custom-select-menu"
              value={reportType}
              onChange={setReportType}
              options={reportTypeOptions}
            />

            {currentUser?.role === 'admin' ? (
              <CustomSelect
                className="report-custom-select report-assignee-select"
                menuClassName="report-custom-select-menu"
                value={targetUserId}
                onChange={setTargetUserId}
                options={assigneeOptions}
              />
            ) : (
              <span className="report-viewing-label">
                Viewing: {currentUser?.name || 'My report'}
              </span>
            )}
          </div>
        </div>

        {error && (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: '#fef2f2', color: '#b91c1c', fontSize: 13 }}>
            {error}
          </div>
        )}

        {loadingReport && !report ? (
          <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 12, padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <Skeleton width="280px" height="28px" borderRadius="6px" />
            <Skeleton width="100%" height="96px" borderRadius="8px" />
            <Skeleton width="100%" height="120px" borderRadius="8px" />
            <Skeleton width="100%" height="200px" borderRadius="8px" />
            <Skeleton width="100%" height="180px" borderRadius="8px" />
          </div>
        ) : report && (
          <div style={{ opacity: loadingReport ? 0.65 : 1, transition: 'opacity 0.12s ease' }}>
            <WorkReportDocument report={report} userId={userId} />
          </div>
        )}
      </div>
    </div>
  );
}
