import {
  Workflow,
  ClipboardCheck,
  ClipboardList,
  Ticket,
  Store,
  QrCode,
  GraduationCap,
  Megaphone,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Layers,
  Smartphone,
  Bot,
  ShieldCheck,
  AlertCircle,
  FileText
} from 'lucide-react';

export const OPERATIONS_MODULES_META = {
  OpsOverview: {
    id: 'OpsOverview',
    name: 'Operations Overview',
    subtitle: 'Unified Command Center for Multi-Location Operations',
    description: 'Monitor store compliance scores, live operational alerts, and daily frontline execution metrics across every location in real time.',
    icon: Workflow,
    route: '/operations',
    badge: 'Hub',
    capabilities: [
      {
        title: 'Multi-Location Health Scores',
        desc: 'Aggregated real-time compliance scoring across all stores, regions, and clusters.'
      },
      {
        title: 'Live Operational Feed',
        desc: 'Real-time timeline of completed shift checklists, reported tickets, and audit submissions.'
      },
      {
        title: 'SLA & Escalation Warnings',
        desc: 'Instant red flags for overdue tasks, delayed store openings, and unresolved maintenance issues.'
      },
      {
        title: 'Frontline Pulse & Attendance',
        desc: 'Track shift handover acknowledgments and employee daily operational activity.'
      }
    ],
    nextSteps: [
      'Store cluster & region hierarchy management',
      'Unified ops scorecard with weighted metrics',
      'Daily operational morning brief generator'
    ]
  },

  Checklists: {
    id: 'Checklists',
    name: 'Checklists & Task Execution',
    subtitle: 'WhatsApp-Native SOPs & Shift Task Execution',
    description: 'Turn manual operations and SOPs into streamlined digital checklists with automated reminders, photo proof, and escalations when tasks are delayed.',
    icon: ClipboardCheck,
    route: '/operations/checklists',
    badge: 'Core',
    capabilities: [
      {
        title: 'Opening & Closing Shift Routines',
        desc: 'Time-locked checklists ensuring stores open and close strictly adhering to brand standards.'
      },
      {
        title: 'Dynamic Checklist Builder',
        desc: 'Configurable SOP templates with yes/no, numeric logs, photo requirements, and signature inputs.'
      },
      {
        title: 'Automated Reminders & Escalations',
        desc: 'Auto-ping staff via WhatsApp when a checklist is due, escalating to managers if incomplete.'
      },
      {
        title: 'WhatsApp One-Click Completion',
        desc: 'Frontline staff review tasks and mark items done directly inside WhatsApp without downloading apps.'
      }
    ],
    nextSteps: [
      'Visual checklist template drag-and-drop designer',
      'Shift-based recurrence & scheduler engine',
      'WhatsApp interactive template triggers'
    ]
  },

  Audits: {
    id: 'Audits',
    name: 'Audits & Compliance',
    subtitle: 'Smarter Audits with Weighted Scoring & Auto-Ticketing',
    description: 'Conduct structured store audits with photo validation, automated weighted scoring, and instant ticket generation for any failed items.',
    icon: ClipboardList,
    route: '/operations/audits',
    badge: 'Core',
    capabilities: [
      {
        title: 'Standardized SOP Audits',
        desc: 'Standardize evaluations across all outlets with custom weightings per section and criteria.'
      },
      {
        title: 'Photo-Verified Evidence',
        desc: 'Mandatory photo capture behind scores to ensure audits reflect ground reality.'
      },
      {
        title: 'Auto-Ticket Failed Items',
        desc: 'Failed audit checkpoints instantly convert into corrective action tickets with auto-assignments.'
      },
      {
        title: 'Digital PDF & Dashboard Reports',
        desc: 'Instant audit summary exports for store managers and corporate leadership.'
      }
    ],
    nextSteps: [
      'Audit template builder with section weighting',
      'Auditor mobile evaluation interface',
      'Automatic corrective issue ticket generator'
    ]
  },

  Issues: {
    id: 'Issues',
    name: 'Issue Reporting & Ticketing',
    subtitle: 'Faster Issue Resolution, Zero Chasing',
    description: 'Empower frontline staff to instantly flag maintenance issues, equipment breakdowns, and stock discrepancies with proof-backed closures.',
    icon: Ticket,
    route: '/operations/issues',
    badge: 'Core',
    capabilities: [
      {
        title: 'Frontline Photo Issue Logging',
        desc: 'Staff snap a photo on WhatsApp to report a problem; tickets auto-populate with location tags.'
      },
      {
        title: 'Intelligent Categorization',
        desc: 'Categorize tickets into Maintenance, Stock, Food Safety, IT, or Customer Complaints.'
      },
      {
        title: 'SLA Tracking & Matrices',
        desc: 'Configure resolution deadlines per severity level with automated escalation chains.'
      },
      {
        title: 'Proof-Backed Closures',
        desc: 'Require photo evidence and manager sign-off before any ticket can be marked closed.'
      }
    ],
    nextSteps: [
      'Kanban ticket triage & assignment board',
      'Multi-level SLA rule engine with escalation alerts',
      'WhatsApp photo submission & ticket status bot'
    ]
  },

  Merchandising: {
    id: 'Merchandising',
    name: 'Visual Merchandising (VM)',
    subtitle: 'Standardize Planogram & Display Execution',
    description: 'Ensure every store executes promotions and displays accurately according to corporate planograms with photo verification and AI validation.',
    icon: Store,
    route: '/operations/merchandising',
    badge: 'Retail',
    capabilities: [
      {
        title: 'Planogram Distribution',
        desc: 'Push reference display guidelines, shelf layouts, and marketing assets directly to store teams.'
      },
      {
        title: 'Campaign Launch Verification',
        desc: 'Track nationwide or regional campaign launch execution within hours of rollout.'
      },
      {
        title: 'Photo-Verified Displays',
        desc: 'Store staff submit photos of shelves, end-caps, and window displays for review.'
      },
      {
        title: 'AI Display Compliance Scoring',
        desc: 'Automated computer-vision comparison of store displays against reference planograms.'
      }
    ],
    nextSteps: [
      'Campaign & planogram publishing board',
      'Store display photo gallery with side-by-side comparison',
      'Visual correction request workflow'
    ]
  },

  Assets: {
    id: 'Assets',
    name: 'Asset Management',
    subtitle: 'Equipment & Asset Tracking with QR Tags',
    description: 'Map and monitor machinery, chillers, POS terminals, and store assets with unique QR codes, preventive maintenance, and renewal tracking.',
    icon: QrCode,
    route: '/operations/assets',
    badge: 'Ops',
    capabilities: [
      {
        title: 'Unique QR Code Tagging',
        desc: 'Generate printable QR labels for every store asset, enabling instant mobile scanning.'
      },
      {
        title: 'Asset SOPs & Specs',
        desc: 'Scanning an asset QR shows staff operating instructions, safety guides, and service contacts.'
      },
      {
        title: 'Preventive Maintenance Schedules',
        desc: 'Automate periodic servicing reminders (e.g., HVAC cleaning, oven calibration).'
      },
      {
        title: 'Warranty & License Renewals',
        desc: 'Never miss equipment warranty expiries, municipal permits, or service contracts.'
      }
    ],
    nextSteps: [
      'Asset inventory registry with location hierarchy',
      'QR code label generator & mobile scanner integration',
      'Maintenance log & downtime calculation engine'
    ]
  },

  Training: {
    id: 'Training',
    name: 'Frontline Training',
    subtitle: 'WhatsApp-Native Microlearning That Gets Completed',
    description: 'Deliver bite-sized training lessons, SOP refreshers, and interactive quizzes over WhatsApp so deskless teams learn without friction.',
    icon: GraduationCap,
    route: '/operations/training',
    badge: 'People',
    capabilities: [
      {
        title: 'Bite-Sized Microlearning',
        desc: 'Send 2-minute text, image, and video lessons directly to staff via WhatsApp.'
      },
      {
        title: 'Interactive WhatsApp Quizzes',
        desc: 'Reinforce learning with instant multiple-choice checks and immediate feedback.'
      },
      {
        title: 'On-the-Job Onboarding Journeys',
        desc: 'Automated day-by-day training sequences for newly hired store staff.'
      },
      {
        title: 'Role-Readiness & Leaderboards',
        desc: 'Track completion rates, certifications, and store-level training performance.'
      }
    ],
    nextSteps: [
      'Micro-course authoring tool with quiz builder',
      'Automated onboarding journey drip sequences',
      'WhatsApp quiz conversational bot engine'
    ]
  },

  Communications: {
    id: 'Communications',
    name: 'Broadcasts & Communications',
    subtitle: 'Instant Frontline Reach with Read Receipts',
    description: 'Broadcast critical corporate announcements, safety alerts, and policy changes to all store teams with trackable acknowledgment.',
    icon: Megaphone,
    route: '/operations/broadcasts',
    badge: 'Comms',
    capabilities: [
      {
        title: 'Targeted Store Broadcasts',
        desc: 'Send messages to specific locations, job roles, or entire regional store networks.'
      },
      {
        title: 'Mandatory Policy Acknowledgments',
        desc: 'Track read receipts and require staff to tap to acknowledge critical compliance notices.'
      },
      {
        title: 'Pulse Surveys & Sentiment',
        desc: 'Collect rapid feedback and frontline sentiment with one-tap WhatsApp polls.'
      },
      {
        title: 'Scheduled Operational Bulletins',
        desc: 'Plan and automate recurring weekly or seasonal communications in advance.'
      }
    ],
    nextSteps: [
      'Rich broadcast composer with targeting filters',
      'Acknowledgment tracking dashboard with follow-up nudges',
      'WhatsApp template approval & blast dispatch'
    ]
  },

  AiInsights: {
    id: 'AiInsights',
    name: 'AI Insights & Image Validation',
    subtitle: 'Operational Intelligence From Everyday Execution',
    description: 'Turn everyday photos, checklists, and tickets into actionable executive intelligence with computer vision validation and anomaly detection.',
    icon: Sparkles,
    route: '/operations/ai-insights',
    badge: 'AI',
    capabilities: [
      {
        title: 'AI Photo Proof Validation',
        desc: 'Computer vision verifies that photos actually depict clean surfaces, correct uniforms, or stocked shelves.'
      },
      {
        title: 'Compliance Trend Detection',
        desc: 'Spot declining compliance patterns in specific stores before they turn into major audit failures.'
      },
      {
        title: 'Recurring Issue Pattern Recognition',
        desc: 'Group repeating breakdown tickets to help HQ address root causes rather than symptoms.'
      },
      {
        title: 'Executive Operational Summaries',
        desc: 'AI-generated concise weekly digests of store network execution for leadership.'
      }
    ],
    nextSteps: [
      'Computer vision image classification pipeline',
      'Anomaly detection engine for checklist logs',
      'Automated executive insights summarizer'
    ]
  }
};

export const SUBTAB_TO_KEY = {
  overview: 'OpsOverview',
  opsoverview: 'OpsOverview',
  checklists: 'Checklists',
  audits: 'Audits',
  issues: 'Issues',
  merchandising: 'Merchandising',
  assets: 'Assets',
  training: 'Training',
  broadcasts: 'Communications',
  communications: 'Communications',
  'ai-insights': 'AiInsights',
  aiinsights: 'AiInsights'
};

export const KEY_TO_SUBTAB = {
  OpsOverview: 'overview',
  Checklists: 'checklists',
  Audits: 'audits',
  Issues: 'issues',
  Merchandising: 'merchandising',
  Assets: 'assets',
  Training: 'training',
  Communications: 'broadcasts',
  AiInsights: 'ai-insights'
};

export default function OperationsPlaceholderView({ tab, onNavigate }) {
  const normalizedKey = SUBTAB_TO_KEY[String(tab || '').toLowerCase()] || tab || 'OpsOverview';
  const meta = OPERATIONS_MODULES_META[normalizedKey] || OPERATIONS_MODULES_META.OpsOverview;
  const Icon = meta.icon;

  const allModules = Object.values(OPERATIONS_MODULES_META);

  return (
    <div className="operations-placeholder-container">
      {/* Top Banner with Sub-Navigation Tabs */}
      <div className="operations-module-header">
        <div className="operations-module-title-row">
          <div className="operations-module-icon-wrap">
            <Icon size={26} strokeWidth={1.8} />
          </div>
          <div className="operations-module-title-text">
            <div className="operations-module-badge-row">
              <span className="operations-tag-chip">Operations Engine</span>
              <span className="operations-category-chip">{meta.badge}</span>
              <span className="operations-status-chip">Defined & Ready to Build</span>
            </div>
            <h1 className="operations-module-title">{meta.name}</h1>
            <p className="operations-module-subtitle">{meta.subtitle}</p>
          </div>
        </div>

        {/* Quick Module Switcher Pills */}
        <div className="operations-nav-pills-scroll" role="tablist">
          {allModules.map((m) => {
            const PIcon = m.icon;
            const subtabId = KEY_TO_SUBTAB[m.id] || m.id;
            const isCurrent = normalizedKey === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`operations-nav-pill ${isCurrent ? 'active' : ''}`}
                onClick={() => onNavigate && onNavigate(subtabId)}
              >
                <PIcon size={15} strokeWidth={1.75} />
                <span>{m.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="operations-module-body">
        {/* Core Value Proposition Card */}
        <div className="operations-card operations-hero-card">
          <div className="operations-card-header">
            <div className="operations-card-title-group">
              <div className="operations-hero-icon-wrap">
                <Smartphone size={20} strokeWidth={1.8} />
              </div>
              <div>
                <h3 className="operations-card-title">Frontline Operational Workflow</h3>
                <p className="operations-card-desc">{meta.description}</p>
              </div>
            </div>
            <div className="operations-hero-whatsapp-badge">
              <Bot size={15} />
              <span>WhatsApp-First Architecture</span>
            </div>
          </div>
        </div>

        {/* Planned Capabilities Grid */}
        <div className="operations-capabilities-section">
          <div className="operations-section-header-row">
            <div>
              <h2 className="operations-section-heading">Planned Core Capabilities</h2>
              <p className="operations-section-sub">
                Standardized operational procedures, workflows, and task execution for simplecrm.
              </p>
            </div>
          </div>

          <div className="operations-capabilities-grid">
            {meta.capabilities.map((cap, idx) => (
              <div key={idx} className="operations-capability-card">
                <div className="operations-capability-card-top">
                  <div className="operations-capability-num">0{idx + 1}</div>
                  <CheckCircle2 size={18} className="operations-capability-check" />
                </div>
                <h4 className="operations-capability-title">{cap.title}</h4>
                <p className="operations-capability-desc">{cap.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Blueprint & Technical Specs Box */}
        <div className="operations-card operations-specs-card">
          <div className="operations-specs-header">
            <div className="operations-specs-title-row">
              <Layers size={18} strokeWidth={1.75} />
              <h4>Next Implementation Steps for this Tab</h4>
            </div>
            <span className="operations-specs-badge">Phase 1 Target</span>
          </div>

          <p className="operations-specs-intro">
            We will build this section out in full detail with database persistence, live UI tables, interactive action flows, and WhatsApp webhook triggers.
          </p>

          <ul className="operations-specs-list">
            {meta.nextSteps.map((step, idx) => (
              <li key={idx} className="operations-specs-item">
                <ArrowRight size={15} className="operations-specs-arrow" />
                <span>{step}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
