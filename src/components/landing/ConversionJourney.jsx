import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  ChevronDown,
  GitFork,
  ShieldCheck,
  Smartphone,
  Users
} from 'lucide-react';
import { isReducedMotionActive } from '../../lib/motionSettings';
import { trackPricingClick } from '../../lib/metaPixel';

function useSectionReveal(threshold = 0.08) {
  const ref = useRef(null);
  const [isRevealed, setIsRevealed] = useState(() => {
    if (typeof window === 'undefined') return true;
    return isReducedMotionActive() || typeof IntersectionObserver === 'undefined';
  });

  useEffect(() => {
    if (isRevealed) return undefined;
    const el = ref.current;
    if (!el) return undefined;

    const rect = el.getBoundingClientRect();
    const viewportH = window.innerHeight || 900;
    if (rect.top < viewportH * 0.94) {
      setIsRevealed(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsRevealed(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin: '0px 0px -4% 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [isRevealed, threshold]);

  return [ref, isRevealed];
}

const WORKFLOW_PHASES = [
  {
    number: '01',
    title: 'Direct Lead Capture',
    summary:
      'Connect Meta Lead Ads webhooks, website forms, and CSV imports directly into simplecrm. Built-in duplicate protection keeps repeat inquiries with the right owner across pipelines.',
    outcome: 'Zero missed leads and zero middleware fees'
  },
  {
    number: '02',
    title: 'Structured Kanban & Follow-ups',
    summary:
      'Run separate pipelines for every product line alongside a dedicated Follow-ups board (Missed, Today, Upcoming, Done). Instant cross-pipeline search finds any contact fast, while Reassigned boards keep departed reps’ leads out of active pipelines.',
    outcome: 'Focused boards where reps see only live deals'
  },
  {
    number: '03',
    title: 'Instant Outreach & Android App',
    summary:
      'Reach buyers right away with official WhatsApp Cloud API templates and Resend email templates. On the move, reps use the lightweight native Android app with real-time push alerts and 1-tap calling.',
    outcome: 'Fast first response from desk or field'
  },
  {
    number: '04',
    title: 'Accurate Reporting & Meta CAPI',
    summary:
      'Review live pipeline metrics, rep leaderboards, deal revenue, and Meta ad budget health. Nightly immutable snapshots keep historical Work Reports accurate, while Closed Won deals sync back to Meta via Conversions API.',
    outcome: 'Trustworthy reporting and smarter ad targeting'
  }
];

const CORE_MODULES = [
  {
    id: 'kanban',
    status: 'CORE',
    title: 'Multi-Pipeline Kanban',
    description:
      'Custom stages, per-pipeline card fields, hot-lead indicators, and cross-pipeline search that collapses empty columns automatically.',
    icon: GitFork
  },
  {
    id: 'followups',
    status: 'DAILY FLOW',
    title: 'Follow-ups & To-Dos',
    description:
      'Dedicated Missed, Today, Upcoming, and Done columns with an inline stage dropdown on completion, reminders, and personal task boards.',
    icon: CalendarClock
  },
  {
    id: 'routing',
    status: 'GOVERNANCE',
    title: 'Team & Reassignment',
    description:
      'Granular role permissions, round-robin and weighted lead routing, full transfer history, and isolated Reassigned boards.',
    icon: Users
  },
  {
    id: 'mobile',
    status: 'MOBILE',
    title: 'Native Android App',
    description:
      'Lightweight Android app with instant lead and follow-up push notifications, anti-flood bulk protection, and full board parity.',
    icon: Smartphone
  },
  {
    id: 'analytics',
    status: 'INSIGHTS',
    title: 'Work Reports & Analytics',
    description:
      'Nightly immutable pipeline snapshots for historically accurate daily reports, revenue tracking, CSV/PDF exports, and Meta ad budget visibility.',
    icon: BarChart3
  },
  {
    id: 'security',
    status: 'TRUST',
    title: 'Security & Recovery',
    description:
      'PostgreSQL Row-Level Security per workspace, a 30-day Recycle Bin for deleted leads and follow-ups, and automated workspace backups.',
    icon: ShieldCheck
  }
];

const INCLUDED_MATRIX = [
  {
    capability: 'Meta Lead Ads & website form webhooks',
    detail: 'Direct server-to-server ingestion with zero third-party connector delays or monthly Zapier bills.',
    availability: 'Included'
  },
  {
    capability: 'Duplicate protection & sticky ownership',
    detail: 'Repeat form submissions stay linked to the existing lead and assigned rep across pipelines.',
    availability: 'Included'
  },
  {
    capability: 'Multi-pipeline Kanban & cross-pipeline search',
    detail: 'Custom stages and card fields per pipeline, smart phone/city search, and auto-collapsed empty columns.',
    availability: 'Included'
  },
  {
    capability: 'Dedicated Follow-ups & To-Do boards',
    detail: 'Time-bucketed follow-up tracking with inline stage updates on Done, rescheduling, and task quick-add.',
    availability: 'Included'
  },
  {
    capability: 'WhatsApp & email template messaging',
    detail: 'Official WhatsApp Cloud API and Resend email templates triggered directly from lead records.',
    availability: 'Included'
  },
  {
    capability: 'Native Android app & push notifications',
    detail: 'Real-time alerts for new leads and follow-ups, plus smart rate limiting during bulk imports or reassignments.',
    availability: 'Included'
  },
  {
    capability: 'Historical Work Reports & exports',
    detail: 'Nightly end-of-day pipeline snapshots, date-accurate reporting, and scheduled PDF/CSV exports.',
    availability: 'Included'
  },
  {
    capability: 'RBAC, Reassigned boards & 30-day Recycle Bin',
    detail: 'Per-user access controls, isolated transfer queues for departing reps, and one-click lead/follow-up restore.',
    availability: 'Included'
  },
  {
    capability: 'Meta CAPI, custom domains & backups',
    detail: 'Automated Closed Won signal sync back to Meta, workspace portal domains, and automated snapshots.',
    availability: 'Included'
  }
];

const FAQ_ITEMS = [
  {
    q: 'How fast can our sales team go live on simplecrm?',
    a: 'Most teams are up and running the same day. Create your pipelines and stages, invite your reps with role permissions, connect your Meta Lead Ads or website forms, and install the Android app—no lengthy onboarding or consultants required.'
  },
  {
    q: 'Do we need Zapier or third-party connectors for Meta Lead Ads?',
    a: 'No. simplecrm connects directly to Meta’s official webhooks and website form endpoints. Leads arrive immediately with zero connector subscription fees and built-in duplicate handling.'
  },
  {
    q: 'What happens when a sales rep leaves the company?',
    a: 'You can safely reassign their leads equally or by custom weighted ratios without triggering a flood of push notifications. Transferred leads stay cleanly separated inside a Reassigned board with full transfer history so active reps’ pipelines stay uncluttered.'
  },
  {
    q: 'Can sales reps manage everything from their phones?',
    a: 'Yes. The native Android app gives reps real-time lead and follow-up push alerts, pipeline filtering, search, notes, status updates, and 1-tap calling or WhatsApp messaging straight from each lead card.'
  },
  {
    q: 'What if someone accidentally deletes a lead or follow-up?',
    a: 'Deleted leads (along with their linked follow-ups) and standalone follow-ups are moved to a 30-day Recycle Bin in desktop Settings. You can restore any item with one click, preserving its notes, contact details, stage, and assignment history.'
  }
];

export default function ConversionJourney({ onGoToPricing }) {
  const [workflowRef, workflowRevealed] = useSectionReveal();
  const [modulesRef, modulesRevealed] = useSectionReveal();
  const [matrixRef, matrixRevealed] = useSectionReveal();
  const [faqRef, faqRevealed] = useSectionReveal();
  const [openFaqIdx, setOpenFaqIdx] = useState(0);

  return (
    <>
      {/* ------------------------------------------------------------------
          1. HOW IT WORKS — Editorial 4-Phase Ledger (#FFFFFF)
          ------------------------------------------------------------------ */}
      <section
        id="workflow"
        ref={workflowRef}
        className={`lp-section lp-surface-white ${workflowRevealed ? 'is-revealed' : ''}`}
        aria-label="How simplecrm works"
      >
        <div className="lp-container lp-container--narrow">
          <header className="lp-header">
            <h2 className="lp-heading lp-reveal-mask">How simplecrm works.</h2>
            <p className="lp-subtitle lp-reveal-up lp-delay-1">
              From the moment a prospect fills a form to the day a deal closes—every step stays structured, fast, and measurable.
            </p>
          </header>

          <ol className="lp-process-ledger">
            {WORKFLOW_PHASES.map((phase, idx) => (
              <li
                key={phase.number}
                className="lp-process-row"
                style={{ '--i': idx }}
              >
                <div className="lp-process-lead">
                  <span className="lp-process-number">{phase.number}</span>
                  <h3 className="lp-process-title">{phase.title}</h3>
                </div>

                <div className="lp-process-detail">
                  <p className="lp-process-summary">{phase.summary}</p>
                  <p className="lp-process-outcome">
                    <span className="lp-outcome-label">Outcome:</span> {phase.outcome}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------------------------
          2. CORE MODULES — 6-Card Architectural Suite (#FAF8F4)
          ------------------------------------------------------------------ */}
      <section
        id="capabilities"
        ref={modulesRef}
        className={`lp-section lp-surface-cream ${modulesRevealed ? 'is-revealed' : ''}`}
        aria-label="Core CRM capabilities"
      >
        <div className="lp-container">
          <header className="lp-header">
            <h2 className="lp-heading lp-reveal-mask">Built for real sales floors.</h2>
            <p className="lp-subtitle lp-reveal-up lp-delay-1">
              Every workflow your sales team actually relies on—kept clean, unified, and fast across web and Android without bolted-on tools.
            </p>
          </header>

          <div className="lp-modules-grid" role="list">
            {CORE_MODULES.map((mod, idx) => {
              const Icon = mod.icon;
              return (
                <article
                  key={mod.id}
                  className="lp-module-card lp-reveal-up"
                  style={{ '--i': idx }}
                  role="listitem"
                >
                  <div className="lp-module-top">
                    <div className="lp-module-icon" aria-hidden="true">
                      <Icon size={20} strokeWidth={1.65} />
                    </div>
                    <span className="lp-module-status">{mod.status}</span>
                  </div>
                  <h3 className="lp-module-title">{mod.title}</h3>
                  <p className="lp-module-desc">{mod.description}</p>
                </article>
              );
            })}
          </div>

          <div className="lp-callout-bar lp-reveal-up lp-delay-2">
            <p className="lp-callout-text">
              <strong>One workspace, zero bloat:</strong> Everything above ships natively inside simplecrm—no fragile Zapier bridges, no scattered spreadsheets, and no cluttered screens that slow reps down.
            </p>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------
          3. CAPABILITIES & TRANSPARENCY MATRIX (#FFFFFF)
          ------------------------------------------------------------------ */}
      <section
        id="included"
        ref={matrixRef}
        className={`lp-section lp-surface-white ${matrixRevealed ? 'is-revealed' : ''}`}
        aria-label="Included capabilities matrix"
      >
        <div className="lp-container">
          <header className="lp-header">
            <h2 className="lp-heading lp-reveal-mask">
              Everything included—no hidden add-ons.
            </h2>
            <p className="lp-subtitle lp-reveal-up lp-delay-1">
              Most CRMs lock webhooks, reporting, mobile access, or duplicate handling behind expensive enterprise tiers. Every workspace gets the full core platform upfront.
            </p>
          </header>

          <div className="lp-matrix-wrap lp-reveal-up lp-delay-1" role="region" aria-label="Platform capabilities table">
            <div className="lp-matrix-head" aria-hidden="true">
              <span>Capability</span>
              <span>How It Works</span>
              <span className="lp-matrix-head-status">Availability</span>
            </div>

            <ul className="lp-matrix-ledger">
              {INCLUDED_MATRIX.map((row) => (
                <li key={row.capability} className="lp-matrix-row">
                  <div className="lp-matrix-cell-item">{row.capability}</div>
                  <div className="lp-matrix-cell-detail">{row.detail}</div>
                  <div className="lp-matrix-cell-status">
                    <span className="lp-matrix-tag">{row.availability}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="lp-rules-grid lp-reveal-up lp-delay-2">
            <div className="lp-rule-card">
              <span className="lp-rule-label">01 · DIRECT INTEGRATIONS</span>
              <h3 className="lp-rule-title">No Middleware Tax or Connector Lag</h3>
              <p className="lp-rule-desc">
                Meta Lead Ads, website forms, WhatsApp Cloud API, and Meta CAPI connect directly to your workspace. Your leads never wait inside third-party automation queues or incur extra per-task charges.
              </p>
            </div>

            <div className="lp-rule-card">
              <span className="lp-rule-label">02 · DATA ISOLATION &amp; SAFETY</span>
              <h3 className="lp-rule-title">Private, Audited, and Recoverable</h3>
              <p className="lp-rule-desc">
                Workspace data is strictly isolated with PostgreSQL Row-Level Security and role-based scopes. Deleted leads and follow-ups stay safely recoverable for 30 days alongside automated daily backups.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------
          4. FAQ — Editorial 2-Column Accordion (#FAF8F4)
          ------------------------------------------------------------------ */}
      <section
        id="faq"
        ref={faqRef}
        className={`lp-section lp-surface-cream ${faqRevealed ? 'is-revealed' : ''}`}
        aria-label="Frequently Asked Questions"
      >
        <div className="lp-container">
          <div className="lp-faq-layout">
            <header className="lp-faq-header">
              <h2 className="lp-heading lp-reveal-mask">
                Questions teams ask before switching.
              </h2>
              <p className="lp-subtitle lp-reveal-up lp-delay-1">
                Moving off spreadsheets or a bloated CRM should feel effortless. Here are clear answers to the details teams check first.
              </p>
              {onGoToPricing && (
                <button
                  type="button"
                  className="lp-faq-cta-link lp-reveal-up lp-delay-2"
                  onClick={() => {
                    trackPricingClick({ source: 'landing_faq' });
                    onGoToPricing();
                  }}
                >
                  <span>View transparent pricing</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              )}
            </header>

            <div className="lp-faq-list lp-reveal-up lp-delay-1" role="list">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div
                    key={item.q}
                    className={`lp-faq-item ${isOpen ? 'is-open' : ''}`}
                    role="listitem"
                  >
                    <button
                      type="button"
                      className="lp-faq-trigger"
                      onClick={() => setOpenFaqIdx((prev) => (prev === idx ? -1 : idx))}
                      aria-expanded={isOpen}
                      aria-controls={`lp-faq-panel-${idx}`}
                      id={`lp-faq-btn-${idx}`}
                    >
                      <span className="lp-faq-question">{item.q}</span>
                      <ChevronDown size={18} className="lp-faq-chevron" aria-hidden="true" />
                    </button>
                    <div
                      id={`lp-faq-panel-${idx}`}
                      role="region"
                      aria-labelledby={`lp-faq-btn-${idx}`}
                      className="lp-faq-panel"
                      hidden={!isOpen}
                    >
                      <p className="lp-faq-answer">{item.a}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
