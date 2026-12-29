import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, Check, ChevronLeft, ChevronRight, Mail, Printer, Send, X } from 'lucide-react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import CustomSelect from './common/CustomSelect';
import { hasPermission } from '../lib/permissions';
import { registerBackHandler } from '../lib/backButton';
import Skeleton from './common/Skeleton';
import WorkReportDocument from './WorkReportDocument';
import {
  WORK_REPORT_TYPES,
  addDaysYmd,
  addMonthsYmd,
  fetchWorkReportData,
  fetchWorkReportSchedules,
  getDateStrInTimeZone,
  getReportTypeMeta,
  sendActiveWorkReportEmail,
  updateWorkReportSchedules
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

function WorkReportSkeleton({ reportType }) {
  const meta = getReportTypeMeta(reportType);
  const docTitle = meta?.title || 'DAILY WORK REPORT';
  const isPerformance = meta?.mode === 'performance';
  const skelWrapRef = useRef(null);
  const [mobileScale, setMobileScale] = useState(1);

  useEffect(() => {
    const el = skelWrapRef.current;
    if (!el) return;
    const recalc = () => {
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 900;
      if (!isMobile) {
        setMobileScale(1);
        return;
      }
      const w = el.clientWidth;
      setMobileScale(w > 0 && w < 794 ? w / 794 : 1);
    };
    recalc();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(recalc);
      ro.observe(el);
    }
    window.addEventListener('resize', recalc);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', recalc);
    };
  }, []);

  const metricLabels = [
    'NEW LEADS',
    'ACTIVITIES',
    'COMPLETED',
    'OVERDUE',
    'TOTAL LEADS',
    'UNTOUCHED >24H',
    'DUE IN PERIOD',
    'STAGE MOVES'
  ];

  const pageEl = (
        <article className="report-page">
          <div className="report-page-content">
            <h1 className="report-doc-title">{docTitle}</h1>

            <div className="report-meta-grid">
              <div className="report-meta-cell">
                <strong>REPORT FOR : </strong>
                <Skeleton width="150px" height="13px" borderRadius="2px" style={{ display: 'inline-block', verticalAlign: 'middle' }} />
              </div>
              <div className="report-meta-cell">
                <strong>PERIOD : </strong>
                <Skeleton width="92px" height="13px" borderRadius="2px" style={{ display: 'inline-block', verticalAlign: 'middle' }} />
              </div>
              <div className="report-meta-cell">
                <strong>DATE RANGE : </strong>
                <Skeleton width="104px" height="13px" borderRadius="2px" style={{ display: 'inline-block', verticalAlign: 'middle' }} />
              </div>
              <div className="report-meta-cell">
                <strong>ACTIVITIES IN PERIOD : </strong>
                <Skeleton width="30px" height="13px" borderRadius="2px" style={{ display: 'inline-block', verticalAlign: 'middle' }} />
              </div>
            </div>

            <section className="report-section">
              <h3 className="report-section-title">EXECUTIVE SUMMARY</h3>
              <div className="report-section-body is-padded" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Skeleton width="95%" height="14px" borderRadius="2px" />
                <Skeleton width="54%" height="14px" borderRadius="2px" />
              </div>
            </section>

            <section className="report-section">
              <h3 className="report-section-title">KEY METRICS</h3>
              <div className="report-metrics-grid">
                {metricLabels.map((label) => (
                  <div key={label} className="report-metric-cell">
                    <Skeleton width="36px" height="24px" borderRadius="2px" style={{ margin: '0 auto 5px' }} />
                    <div className="report-metric-label">{label}</div>
                  </div>
                ))}
              </div>
            </section>

            {isPerformance ? (
              <section className="report-section">
                <h3 className="report-section-title">TEAM PERFORMANCE</h3>
                <div className="report-section-body">
                  <div className="report-table-wrap">
                    <table className="report-doc-table">
                      <thead>
                        <tr>
                          <th className="is-sr-no">#</th>
                          <th>MEMBER</th>
                          <th style={{ textAlign: 'right' }}>NEW LEADS</th>
                          <th style={{ textAlign: 'right' }}>ACTIVITIES</th>
                          <th style={{ textAlign: 'right' }}>COMPLETED</th>
                          <th style={{ textAlign: 'right' }}>OVERDUE</th>
                          <th style={{ textAlign: 'right' }}>STAGE MOVES</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[118, 96, 108, 92].map((nameW, idx) => (
                          <tr key={idx}>
                            <td className="is-sr-no"><Skeleton width="14px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                            <td><Skeleton width={`${nameW}px`} height="13px" borderRadius="2px" /></td>
                            <td className="is-num"><Skeleton width="26px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                            <td className="is-num"><Skeleton width="26px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                            <td className="is-num"><Skeleton width="26px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                            <td className="is-num"><Skeleton width="26px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                            <td className="is-num"><Skeleton width="26px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            ) : (
              <>
                <section className="report-section">
                  <h3 className="report-section-title">PIPELINE BREAKDOWN</h3>
                  <div className="report-pipeline-columns">
                    <div className="report-pipeline-col">
                      <div className="report-pipeline-card">
                        <div className="report-pipeline-card-head">
                          <Skeleton width="86px" height="13px" borderRadius="2px" />
                          <Skeleton width="22px" height="13px" borderRadius="2px" />
                        </div>
                        <div className="report-pipeline-card-body">
                          {[130, 104, 88, 96].map((w, idx) => (
                            <div key={idx} className="report-pipeline-stage-row">
                              <Skeleton width={`${w}px`} height="12px" borderRadius="2px" />
                              <Skeleton width="18px" height="12px" borderRadius="2px" />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="report-pipeline-col">
                      <div className="report-pipeline-card">
                        <div className="report-pipeline-card-head">
                          <Skeleton width="72px" height="13px" borderRadius="2px" />
                          <Skeleton width="22px" height="13px" borderRadius="2px" />
                        </div>
                        <div className="report-pipeline-card-body">
                          {[120, 98].map((w, idx) => (
                            <div key={idx} className="report-pipeline-stage-row">
                              <Skeleton width={`${w}px`} height="12px" borderRadius="2px" />
                              <Skeleton width="18px" height="12px" borderRadius="2px" />
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="report-pipeline-card">
                        <div className="report-pipeline-card-head">
                          <Skeleton width="84px" height="13px" borderRadius="2px" />
                          <Skeleton width="16px" height="13px" borderRadius="2px" />
                        </div>
                        <div className="report-pipeline-card-body">
                          <div className="report-pipeline-stage-row">
                            <Skeleton width="136px" height="12px" borderRadius="2px" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="report-section">
                  <h3 className="report-section-title">ACTIVITY BREAKDOWN</h3>
                  <div className="report-section-body">
                    <div className="report-table-wrap">
                      <table className="report-doc-table">
                        <thead>
                          <tr>
                            <th className="is-sr-no">#</th>
                            <th>TYPE</th>
                            <th style={{ textAlign: 'right' }}>COUNT</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[92, 76].map((w, idx) => (
                            <tr key={idx}>
                              <td className="is-sr-no"><Skeleton width="14px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                              <td><Skeleton width={`${w}px`} height="13px" borderRadius="2px" /></td>
                              <td className="is-num"><Skeleton width="22px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>

                <section className="report-section">
                  <h3 className="report-section-title">PRIORITY FOLLOW-UPS</h3>
                  <div className="report-section-body">
                    <div className="report-table-wrap">
                      <table className="report-doc-table">
                        <thead>
                          <tr>
                            <th className="is-sr-no">#</th>
                            <th>LEAD</th>
                            <th>DUE</th>
                            <th style={{ textAlign: 'right' }}>STATUS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[110, 128].map((w, idx) => (
                            <tr key={idx}>
                              <td className="is-sr-no"><Skeleton width="14px" height="13px" borderRadius="2px" style={{ marginLeft: 'auto' }} /></td>
                              <td><Skeleton width={`${w}px`} height="13px" borderRadius="2px" /></td>
                              <td><Skeleton width="116px" height="13px" borderRadius="2px" /></td>
                              <td style={{ textAlign: 'right' }}>
                                <Skeleton width="58px" height="18px" borderRadius="2px" style={{ marginLeft: 'auto' }} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              </>
            )}
          </div>
          <div className="report-page-footer">
            <span>{docTitle} - Page 1</span>
          </div>
        </article>
  );

  return (
    <div className="report-workspace" aria-busy="true" aria-label="Loading work report">
      <div className="report-pages" ref={skelWrapRef}>
        {mobileScale < 1 ? (
          <div
            className="report-page-scale-slot"
            style={{ width: '100%', height: `${Math.round(1123 * mobileScale)}px` }}
          >
            <div
              className="report-page-scale-inner"
              style={{
                width: 794,
                height: 1123,
                transform: `scale(${mobileScale})`,
                transformOrigin: 'top left'
              }}
            >
              {pageEl}
            </div>
          </div>
        ) : (
          pageEl
        )}
      </div>

      <aside className="report-page-nav" aria-hidden="true">
        <div className="report-page-nav-track">
          {[1, 2].map((pageNum) => (
            <div key={pageNum} className={`report-thumb${pageNum === 1 ? ' is-active' : ''}`}>
              <div className="report-thumb-frame">
                <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <Skeleton width="66px" height="5px" borderRadius="1px" style={{ margin: '0 auto 2px' }} />
                  <Skeleton width="100%" height="14px" borderRadius="1px" />
                  <Skeleton width="44px" height="4px" borderRadius="1px" />
                  <Skeleton width="100%" height="16px" borderRadius="1px" />
                  <Skeleton width="38px" height="4px" borderRadius="1px" />
                  <Skeleton width="100%" height="26px" borderRadius="1px" />
                  <Skeleton width="52px" height="4px" borderRadius="1px" />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                    <Skeleton width="100%" height="34px" borderRadius="1px" />
                    <Skeleton width="100%" height="26px" borderRadius="1px" />
                  </div>
                  <Skeleton width="100%" height="22px" borderRadius="1px" />
                </div>
              </div>
              <span className="report-thumb-label">Page {pageNum}</span>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}

export default function SettingsDailyReportView({ currentUser, tourDemoData = null }) {
  const isTourDemo = Boolean(tourDemoData);
  const userId = currentUser?.id;
  const companyId = currentUser?.company_id || currentUser?.companyId;
  const canViewAllReports = hasPermission(currentUser, 'work_reports', 'all');
  const [profileTimeZone, setProfileTimeZone] = useState(() => currentUser?.timezone || 'Asia/Kolkata');
  const todayStr = useMemo(() => getDateStrInTimeZone(new Date(), profileTimeZone), [profileTimeZone]);

  const [reportType, setReportType] = useState('daily_basic');
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [windowEndDate, setWindowEndDate] = useState(todayStr);
  const [targetUserId, setTargetUserId] = useState('all');
  const [teamMembers, setTeamMembers] = useState(() =>
    isTourDemo && Array.isArray(tourDemoData?.usersList) ? tourDemoData.usersList : []
  );
  const [report, setReport] = useState(() =>
    isTourDemo ? tourDemoData?.settingsDemo?.workReport || null : null
  );
  const [loadingReport, setLoadingReport] = useState(() => !isTourDemo);
  const [reportRevealKey, setReportRevealKey] = useState(0);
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
    if (isTourDemo) return undefined;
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
        setReportRevealKey((key) => key + 1);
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
  }, [isTourDemo, userId, companyId, reportType, selectedDate, targetUserId, profileTimeZone]);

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

  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledTypes, setScheduledTypes] = useState([]);
  const [scheduleScope, setScheduleScope] = useState('all');
  const [savingSchedules, setSavingSchedules] = useState(false);
  const [schedulesSaved, setSchedulesSaved] = useState(false);
  const [sendingActiveEmail, setSendingActiveEmail] = useState(false);
  const [activeEmailSent, setActiveEmailSent] = useState(false);
  const [emailModalError, setEmailModalError] = useState('');

  useEffect(() => {
    if (!isEmailModalOpen) return;
    return registerBackHandler(() => {
      setIsEmailModalOpen(false);
      return true;
    });
  }, [isEmailModalOpen]);

  useEffect(() => {
    if (isTourDemo || !isEmailModalOpen || !userId) return;
    let active = true;
    setEmailModalError('');
    fetchWorkReportSchedules(userId)
      .then((res) => {
        if (!active) return;
        setScheduleEnabled(Boolean(res?.enabled));
        setScheduledTypes(Array.isArray(res?.types) ? res.types : []);
        setScheduleScope(res?.scope === 'personal' ? 'personal' : 'all');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isEmailModalOpen, userId]);

  const handleToggleScheduleEnabled = () => {
    const next = !scheduleEnabled;
    setScheduleEnabled(next);
    if (next && scheduledTypes.length === 0) {
      setScheduledTypes([reportType || 'daily_basic']);
    }
  };

  const handleSaveSchedules = async () => {
    if (isTourDemo || savingSchedules || !userId) return;
    setSavingSchedules(true);
    setEmailModalError('');
    setSchedulesSaved(false);
    try {
      const saved = await updateWorkReportSchedules(userId, {
        enabled: scheduleEnabled,
        types: scheduledTypes,
        scope: canViewAllReports ? scheduleScope : 'personal'
      });
      setScheduleEnabled(Boolean(saved?.enabled));
      setScheduledTypes(Array.isArray(saved?.types) ? saved.types : scheduledTypes);
      setScheduleScope(saved?.scope === 'personal' ? 'personal' : 'all');
      setSchedulesSaved(true);
      setTimeout(() => setSchedulesSaved(false), 2500);
    } catch (err) {
      setEmailModalError(err?.message || 'Failed to save schedule.');
    } finally {
      setSavingSchedules(false);
    }
  };

  const handleEmailActiveReport = async () => {
    if (isTourDemo || sendingActiveEmail || !userId || !report) return;
    setSendingActiveEmail(true);
    setEmailModalError('');
    setActiveEmailSent(false);
    try {
      const pageEls = Array.from(document.querySelectorAll('.report-pages .report-page'));
      if (pageEls.length === 0) {
        throw new Error('Report pages are not ready yet.');
      }

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();

      for (let i = 0; i < pageEls.length; i++) {
        const canvas = await html2canvas(pageEls[i], {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          width: 794,
          height: 1123,
          windowWidth: 1024,
          windowHeight: 1200,
          scrollX: 0,
          scrollY: 0,
          onclone: (clonedDoc, clonedPage) => {
            clonedDoc.documentElement.setAttribute('data-theme', 'light');
            Array.from(clonedDoc.body.children).forEach((el) => {
              el.style.display = 'none';
            });
            const stage = clonedDoc.createElement('div');
            stage.className = 'report-pages';
            stage.style.margin = '0';
            stage.style.padding = '0';
            stage.style.width = '794px';
            clonedPage.classList.remove('is-reveal');
            clonedPage.style.width = '794px';
            clonedPage.style.height = '1123px';
            clonedPage.style.animation = 'none';
            clonedPage.style.transition = 'none';
            clonedPage.style.transform = 'none';
            clonedPage.style.opacity = '1';
            clonedPage.style.border = 'none';
            clonedPage.style.borderRadius = '0';
            clonedPage.style.boxShadow = 'none';
            clonedPage.style.margin = '0';
            stage.appendChild(clonedPage);
            clonedDoc.body.style.margin = '0';
            clonedDoc.body.style.padding = '0';
            clonedDoc.body.style.background = '#ffffff';
            clonedDoc.body.appendChild(stage);
            clonedDoc.documentElement.scrollTop = 0;
            clonedDoc.body.scrollTop = 0;
          }
        });
        const imgData = canvas.toDataURL('image/jpeg', 0.94);
        if (i > 0) pdf.addPage();
        pdf.addImage(imgData, 'JPEG', 0, 0, pageW, pageH);
      }

      const dataUri = pdf.output('datauristring');
      const pdfBase64 = dataUri.split(',')[1] || '';
      const filename = `Work-Report-${reportType}-${selectedDate}.pdf`;
      const subject = `${getReportTypeMeta(reportType)?.label || 'Work Report'} — ${report.periodLabel || selectedDate}`;

      await sendActiveWorkReportEmail({ userId, pdfBase64, filename, subject });
      setActiveEmailSent(true);
      setTimeout(() => setActiveEmailSent(false), 3000);
    } catch (err) {
      setEmailModalError(err?.message || 'Failed to email active report.');
    } finally {
      setSendingActiveEmail(false);
    }
  };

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
      <button
        type="button"
        className="report-mail-schedule-btn"
        onClick={() => setIsEmailModalOpen(true)}
        aria-label="Email or schedule reports"
        title="Email & Schedule Reports"
      >
        <Mail size={17} strokeWidth={1.85} />
      </button>
      <div className="admin-view-inner" style={{ maxWidth: 1040 }}>
        <div className="report-controls" data-tour="settings-reports-controls">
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
                        transform: `translateX(calc(${lastActiveDayIdxRef.current} * (100% + var(--report-day-gap))))`,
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

            {canViewAllReports && (
              <CustomSelect
                className="report-custom-select report-assignee-select"
                menuClassName="report-custom-select-menu"
                value={targetUserId}
                onChange={setTargetUserId}
                options={assigneeOptions}
              />
            )}
          </div>
        </div>

        {error && (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--status-danger-bg)', color: 'var(--status-danger-text-strong)', fontSize: 13 }}>
            {error}
          </div>
        )}

        {loadingReport && !report ? (
          <WorkReportSkeleton reportType={reportType} />
        ) : report && (
          <div
            key={reportRevealKey}
            className={`report-cinematic-stage${loadingReport ? ' is-refreshing' : ''}`}
          >
            <span className="report-cinematic-sweep-wrap" aria-hidden="true">
              <span className="report-cinematic-sweep" />
            </span>
            <WorkReportDocument report={report} userId={userId} />
          </div>
        )}
      </div>

      {isEmailModalOpen && createPortal(
        <div
          className="admin-modal-backdrop"
          onClick={() => setIsEmailModalOpen(false)}
        >
          <div
            className="report-mail-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="report-mail-modal-header">
              <div className="report-mail-modal-title-wrap">
                <div className="report-mail-modal-icon">
                  <Mail size={16} strokeWidth={1.85} />
                </div>
                <h3 className="report-mail-modal-title">Email &amp; Schedule Reports</h3>
              </div>
              <button
                type="button"
                className="report-mail-modal-close"
                onClick={() => setIsEmailModalOpen(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="report-mail-modal-body">
              {emailModalError && (
                <div className="report-mail-error">{emailModalError}</div>
              )}

              {/* Active Report Immediate Email */}
              <div className="report-mail-section">
                <div className="report-mail-section-head">
                  <span className="report-mail-section-title">Current Report</span>
                  {currentUser?.email && (
                    <span className="report-mail-section-meta">To {currentUser.email}</span>
                  )}
                </div>
                <div className="report-mail-card">
                  <div className="report-mail-active-row">
                    <div className="report-mail-active-info">
                      <span className="report-mail-pdf-tag">PDF</span>
                      <div className="report-mail-active-text">
                        <div className="report-mail-active-name">
                          {getReportTypeMeta(reportType)?.label || 'Work Report'}
                        </div>
                        <div className="report-mail-active-period">
                          {report?.periodLabel || selectedDate}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`report-mail-btn-outline ${activeEmailSent ? 'is-sent' : ''}`}
                      disabled={sendingActiveEmail || !report || !currentUser?.email}
                      onClick={handleEmailActiveReport}
                    >
                      {activeEmailSent ? (
                        <>
                          <Check size={13} />
                          <span>Sent</span>
                        </>
                      ) : (
                        <>
                          <Send size={13} />
                          <span>{sendingActiveEmail ? 'Sending...' : 'Email PDF'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Scheduled Delivery */}
              <div className="report-mail-section">
                <div className="report-mail-section-head">
                  <span className="report-mail-section-title">Scheduled Delivery</span>
                  <span className="report-mail-time-tag">6:00 PM</span>
                </div>
                <div className="report-mail-card">
                  <div className={`report-mail-toggle-row ${scheduleEnabled ? 'is-open' : ''}`}>
                    <div style={{ minWidth: 0 }}>
                      <div className="report-mail-toggle-title">Automatic Email Delivery</div>
                      <div className="report-mail-toggle-desc">
                        {scheduleEnabled
                          ? 'Selected formats deliver at 6:00 PM'
                          : 'Turn on to schedule daily, weekly, or monthly PDFs'}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={scheduleEnabled}
                      aria-label="Toggle scheduled report delivery"
                      className={`report-mail-switch ${scheduleEnabled ? 'is-on' : ''}`}
                      onClick={handleToggleScheduleEnabled}
                    >
                      <span className="report-mail-switch-thumb" />
                    </button>
                  </div>

                  {scheduleEnabled && canViewAllReports && (
                    <div className="report-mail-cadence-row">
                      <div className="report-mail-cadence-label">
                        <span className="report-mail-cadence-name">Scope</span>
                        <span className="report-mail-cadence-sub">Admin delivery</span>
                      </div>
                      <div className="report-mail-cadence-chips" role="radiogroup" aria-label="Scheduled report scope">
                        {[
                          { value: 'all', label: 'All team members' },
                          { value: 'personal', label: 'Personal' }
                        ].map((opt) => {
                          const selected = scheduleScope === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`report-mail-chip ${selected ? 'is-selected' : ''}`}
                              onClick={() => setScheduleScope(opt.value)}
                            >
                              <span className="report-mail-chip-box">
                                {selected && <Check size={10} strokeWidth={3} />}
                              </span>
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {scheduleEnabled && [
                    { granularity: 'daily', title: 'Daily', timing: 'Every day' },
                    { granularity: 'weekly', title: 'Weekly', timing: 'Every Saturday' },
                    { granularity: 'monthly', title: 'Monthly', timing: 'Last day of month' }
                  ].map((group) => {
                    const formats = WORK_REPORT_TYPES.filter((item) => item.granularity === group.granularity);
                    return (
                      <div key={group.granularity} className="report-mail-cadence-row">
                        <div className="report-mail-cadence-label">
                          <span className="report-mail-cadence-name">{group.title}</span>
                          <span className="report-mail-cadence-sub">{group.timing}</span>
                        </div>
                        <div className="report-mail-cadence-chips">
                          {formats.map((item) => {
                            const checked = scheduledTypes.includes(item.value);
                            const shortLabel = item.label.replace(/^(Daily|Weekly|Monthly)\s*·\s*/, '');
                            return (
                              <button
                                key={item.value}
                                type="button"
                                role="checkbox"
                                aria-checked={checked}
                                className={`report-mail-chip ${checked ? 'is-selected' : ''}`}
                                onClick={() =>
                                  setScheduledTypes((prev) =>
                                    prev.includes(item.value)
                                      ? prev.filter((v) => v !== item.value)
                                      : [...prev, item.value]
                                  )
                                }
                              >
                                <span className="report-mail-chip-box">
                                  {checked && <Check size={10} strokeWidth={3} />}
                                </span>
                                <span>{shortLabel}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="report-mail-modal-footer">
              <span className="report-mail-footer-status">
                {!scheduleEnabled
                  ? 'Scheduled delivery is off'
                  : scheduledTypes.length === 0
                    ? 'Select at least 1 format'
                    : `${scheduledTypes.length} ${scheduledTypes.length === 1 ? 'format' : 'formats'} active`}
              </span>
              <div className="report-mail-footer-actions">
                <button
                  type="button"
                  className="report-mail-btn-outline"
                  onClick={() => setIsEmailModalOpen(false)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="report-mail-btn-primary"
                  disabled={savingSchedules || (scheduleEnabled && scheduledTypes.length === 0)}
                  onClick={handleSaveSchedules}
                >
                  {schedulesSaved ? (
                    <>
                      <Check size={14} />
                      <span>Saved</span>
                    </>
                  ) : (
                    <span>{savingSchedules ? 'Saving...' : 'Save schedule'}</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
