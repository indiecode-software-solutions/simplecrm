/**
 * Permission-aware Guided Tour step definitions.
 * Covers Navigation, Dashboard, Leads, Follow-ups, Calendar, Billing, and Ask AI.
 */

export function getTourSteps(access = {}) {
  const allSteps = [
    {
      id: 'nav-sidebar',
      section: 'Navigation',
      tab: 'Dashboard',
      target: 'nav-sidebar',
      placement: 'right',
      flushEdge: 'left',
      title: 'Workspace Navigation',
      body: 'Jump between Dashboard, Analytics, Leads, Follow-ups, Calendar, Messages, and Settings from here. You only see sections enabled for your role.',
      when: (a) => !a.isMobile
    },
    {
      id: 'header-bar',
      section: 'Top Bar',
      tab: 'Dashboard',
      target: 'header-bar',
      placement: 'bottom',
      title: 'Top Bar',
      body: 'Quick global controls stay accessible from every page. Let’s walk through each item available for your role.',
      when: () => true
    },
    {
      id: 'header-ad-budget',
      section: 'Top Bar',
      tab: 'Dashboard',
      target: 'header-ad-budget',
      placement: 'bottom',
      title: 'Live Meta Ad Budget',
      body: 'See your live Meta ad balance and health status dot at a glance. Click anytime to open Meta settings or top up directly in Ads Manager.',
      when: (a) => Boolean(a.canViewAdBudget && !a.isMobile)
    },
    {
      id: 'header-billing',
      section: 'Top Bar',
      tab: 'Dashboard',
      target: 'header-billing',
      placement: 'bottom',
      title: 'Billing & Active Seats',
      body: 'Because you have billing access, you can manage your subscription, seat count, GST invoices, and Autopay directly from here.',
      when: (a) => Boolean(a.canManageBilling)
    },
    {
      id: 'header-help',
      section: 'Top Bar',
      tab: 'Dashboard',
      target: 'header-help',
      placement: 'bottom',
      title: 'Help & Support',
      body: 'Open the Support Hub anytime to raise a ticket, share feedback, or request help from the team.',
      when: (a) => !a.isMobile
    },
    {
      id: 'header-theme',
      section: 'Top Bar',
      tab: 'Dashboard',
      target: 'header-theme',
      placement: 'bottom',
      title: 'Quick Theme Switch',
      body: 'Toggle between Light and Dark mode instantaneously from anywhere in the workspace.',
      when: () => true
    },
    {
      id: 'header-notifications',
      section: 'Top Bar',
      tab: 'Dashboard',
      target: 'header-notifications',
      placement: 'bottom',
      title: 'Notifications & Alerts',
      body: 'Stay on top of new leads, assignments, WhatsApp replies, follow-ups, and ad budget warnings with live unread counts.',
      when: () => true
    },
    {
      id: 'header-user-menu',
      section: 'Top Bar',
      tab: 'Dashboard',
      target: 'header-user-menu',
      placement: 'bottom',
      title: 'Account Menu & Tour Replay',
      body: 'Check your signed-in account, replay this Guided Tour anytime, or sign out.',
      when: () => true
    },
    {
      id: 'nav-tab-dashboard',
      section: 'Dashboard',
      tab: 'Dashboard',
      target: 'nav-tab-Dashboard',
      placement: 'right',
      title: 'Dashboard',
      body: 'Your daily command center. Check pipeline totals, conversion rates, today’s incoming leads, unread WhatsApp chats, Meta ad budget, recent deals, and live activity in one place.',
      when: (a) => Boolean(a.canViewDashboard && !a.isMobile)
    },
    {
      id: 'dash-pipeline',
      section: 'Dashboard',
      tab: 'Dashboard',
      target: 'dash-pipeline',
      placement: 'right',
      title: 'Pipeline Overview',
      body: 'Track your total active pipeline value, open deals, and win rate at a glance. Use New Deal or View Pipeline to take action straight from here.',
      when: (a) => Boolean(a.canViewDashboard)
    },
    {
      id: 'dash-conversion',
      section: 'Dashboard',
      tab: 'Dashboard',
      target: 'dash-conversion',
      placement: 'right',
      title: 'Lead Conversion Funnel',
      body: 'See how many inbound leads are contacted, qualified, and moved to proposals—scoped automatically to either the whole company or just your assigned leads.',
      when: (a) => Boolean(a.canViewDashboard)
    },
    {
      id: 'dash-incoming-leads',
      section: 'Dashboard',
      tab: 'Dashboard',
      target: 'dash-incoming-leads',
      placement: 'right',
      title: 'Incoming Leads Today',
      body: 'Fresh leads from Meta Ads, WhatsApp, Website Forms, and direct sources appear here in real time. Click any row to jump directly into that lead.',
      when: (a) => Boolean(a.canViewDashboard && a.canViewLeads)
    },
    {
      id: 'dash-ad-budget',
      section: 'Dashboard',
      tab: 'Dashboard',
      target: 'dash-ad-budget',
      placement: 'left',
      title: 'Meta Ad Budget',
      body: 'Monitor your live ad account balance, today’s spend, and lifetime spend so campaigns never pause unexpectedly. Click Top Up to go straight to Meta billing.',
      when: (a) => Boolean(a.canViewDashboard && a.canViewAdBudget)
    },
    {
      id: 'dash-unread-messages',
      section: 'Dashboard',
      tab: 'Dashboard',
      target: 'dash-unread-messages',
      placement: 'left',
      title: 'Unread Messages',
      body: 'Inbound WhatsApp replies needing attention surface here live with per-user unread counts. Click any conversation to open it inside Messages.',
      when: (a) => Boolean(a.canViewDashboard && a.canViewMessages)
    },
    {
      id: 'dash-recent-deals',
      section: 'Dashboard',
      tab: 'Dashboard',
      target: 'dash-recent-deals',
      placement: 'left',
      title: 'Recent Deals',
      body: 'Filter active and won deals by Today, This Week, or This Month to keep revenue momentum visible every day.',
      when: (a) => Boolean(a.canViewDashboard && a.canViewDashboardDeals)
    },
    {
      id: 'dash-activity',
      section: 'Dashboard',
      tab: 'Dashboard',
      target: 'dash-activity',
      placement: 'left',
      flushEdge: 'right',
      title: 'Live Activity Feed',
      body: 'Follow stage moves, new deals, and inbound lead assignments as they happen across your workspace without refreshing.',
      when: (a) => Boolean(a.canViewDashboard && a.canViewDashboardActivity && !a.isMobile)
    },
    // Sidebar Order: Analytics -> Leads -> Follow-ups -> Calendar -> Messages -> To-Do's
    {
      id: 'nav-tab-analytics',
      section: 'Analytics',
      tab: 'Analytics',
      target: 'nav-tab-Analytics',
      placement: 'right',
      title: 'Analytics',
      body: 'Deep performance insights across your workspace—headline KPIs, pipeline and revenue breakdowns, ad budget runway, acquisition trends, and rep leaderboards.',
      when: (a) => Boolean(a.canViewAnalytics && !a.isMobile)
    },
    {
      id: 'analytics-kpis',
      section: 'Analytics',
      tab: 'Analytics',
      target: 'analytics-kpis',
      itemSelector: '.analytics-metric-tile',
      placement: 'bottom',
      title: 'Executive Snapshot',
      body: 'Review company-wide total leads, active pipeline value, win rate, and active sales reps at a glance before diving into detailed charts.',
      when: (a) => Boolean(a.canViewAnalytics && a.isAnalyticsGlobal)
    },
    {
      id: 'analytics-charts',
      section: 'Analytics',
      tab: 'Analytics',
      target: 'analytics-charts',
      itemSelector: '.analytics-visual-card',
      placement: 'bottom',
      scrollBlock: 'start',
      title: 'Pipeline & Revenue Breakdown',
      body: 'Compare lead volume, revenue share, and stage distribution visually across your pipelines to spot bottlenecks right away.',
      when: (a) => Boolean(a.canViewAnalytics)
    },
    {
      id: 'analytics-trend',
      section: 'Analytics',
      tab: 'Analytics',
      target: 'analytics-trend',
      placement: 'top',
      scrollBlock: 'end',
      title: 'Acquisition & Spend Trend',
      body: 'Track daily lead acquisition over 7, 14, or 30 days overlaid with Meta ad spend to spot campaign momentum shifts early.',
      when: (a) => Boolean(a.canViewAnalytics)
    },
    {
      id: 'nav-tab-leads',
      section: 'Leads',
      tab: 'Leads',
      target: 'nav-tab-Leads',
      placement: 'right',
      title: 'Leads',
      body: 'Your visual sales pipeline. Manage multiple pipelines, filter and search prospects, move lead cards across stages, assign owners, and open full lead details with notes, follow-ups, and messaging.',
      when: (a) => Boolean(a.canViewLeads && !a.isMobile)
    },
    {
      id: 'leads-toolbar',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-toolbar',
      placement: 'bottom',
      title: 'Leads Header & Controls',
      body: 'Everything you need to navigate, filter, search, export, and create leads lives in this top bar. Let’s walk through each action from left to right.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-pipeline-switcher',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-pipeline-switcher',
      placement: 'bottom',
      title: 'Switch Pipelines',
      body: 'Run separate pipelines for different products or teams—each with its own stages, custom fields, and automations. Click here anytime to switch between them.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-owner-filter',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-owner-filter',
      placement: 'bottom',
      title: 'Filter by Owner',
      body: 'Switch between All Leads, My Leads, Unassigned pool, Reassigned leads, or a specific teammate to focus your board immediately.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-search',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-search',
      placement: 'bottom',
      title: 'Cross-Pipeline Search',
      body: 'Search by name, phone, or email across every pipeline at once and jump straight to any matching lead.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-date-filter',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-date-filter',
      placement: 'bottom',
      title: 'Filter by Date',
      body: 'Narrow your board to Today, Yesterday, Last 7 or 30 days, This Month, or any custom date range.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-export',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-export',
      placement: 'bottom',
      title: 'Export to CSV',
      body: 'Download the currently filtered leads view as a clean CSV spreadsheet in one click.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-add-btn',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-add-btn',
      placement: 'bottom',
      title: 'Add New Lead',
      body: 'Manually create a new lead, pick its starting stage, and fill custom fields right away.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-first-column',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-first-column',
      placement: 'right',
      title: 'Stage Columns',
      body: 'Leads progress left to right through your custom stages from New Leads to Won. Drag any card into another column to update its stage instantly.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-first-card',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-first-card',
      placement: 'right',
      title: 'Anatomy of a Lead Card',
      body: 'Each card displays contact details, deal value, hot-lead flame for fresh inquiries, and a clickable owner initials badge so you can reassign on the spot.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-card-stage',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-card-stage',
      placement: 'right',
      title: 'Change Stage in One Click',
      body: 'Use this stage dropdown to jump a lead straight to any stage without dragging. Every change logs activity and triggers WhatsApp or email automations automatically.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'leads-detail-modal',
      section: 'Leads',
      tab: 'Leads',
      target: 'leads-detail-modal',
      placement: 'right',
      title: 'Lead Details & Quick Actions',
      body: 'Click any lead card to open this view—inspect form answers, edit deal value, add notes, schedule follow-ups or Google Meet, send WhatsApp or email templates, and review the full activity timeline.',
      when: (a) => Boolean(a.canViewLeads)
    },
    {
      id: 'nav-tab-followups',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'nav-tab-FollowUps',
      placement: 'right',
      title: 'Follow-ups',
      body: 'Your dedicated callback queue. Every scheduled follow-up is automatically sorted into Overdue, Today, Upcoming, and Completed so no prospect slips through the cracks.',
      when: (a) => Boolean(a.canViewFollowUps && !a.isMobile)
    },
    {
      id: 'followups-toolbar',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-toolbar',
      placement: 'bottom',
      title: 'Follow-ups Header',
      body: 'Filter callbacks by owner, search across your urgency queues, or schedule a new follow-up right from this top bar.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-owner-filter',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-owner-filter',
      placement: 'bottom',
      title: 'Filter by Owner',
      body: 'Switch between All Follow-ups, My Follow-ups, or a specific teammate to stay on top of every scheduled callback.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-search',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-search',
      placement: 'bottom',
      title: 'Search Follow-ups',
      body: 'Find any callback immediately by lead name, phone number, or follow-up title across every column.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-add-btn',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-add-btn',
      placement: 'bottom',
      title: 'Schedule New Follow-up',
      body: 'Create a callback for any lead with a title, date, and time. It automatically appears here and on your Calendar.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-col-upcoming',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-col-upcoming',
      placement: 'left',
      title: 'Upcoming',
      body: 'Newly scheduled callbacks for tomorrow or later land here first so you can plan ahead with a clear view of your upcoming queue.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-col-today',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-col-today',
      placement: 'right',
      title: 'Today',
      body: 'When a callback’s scheduled date arrives, it automatically moves into Today so your daily call list stays focused.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-col-missed',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-col-missed',
      placement: 'right',
      title: 'Missed',
      body: 'If a callback’s time passes without completion, it shifts here with a red late counter—and updates your red sidebar badge—until you call or reschedule.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-first-card',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-first-card',
      placement: 'right',
      title: 'Follow-up Card',
      body: 'See the lead’s contact details, callback note, and exact lateness or due-time strip at a glance. Click any card to open the full Lead Details modal.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-card-actions',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-card-actions',
      placement: 'right',
      title: 'Mark Done or Reschedule',
      body: 'Click Mark Done once you finish the call, or Reschedule to move it back to Today or Upcoming with a new date and time.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'followups-col-done',
      section: 'Follow-ups',
      tab: 'FollowUps',
      target: 'followups-col-done',
      placement: 'left',
      title: 'Done & Inline Stage Update',
      body: 'Completed callbacks finish here, where you can immediately update the lead’s pipeline stage right on the card or click Undone to reopen.',
      when: (a) => Boolean(a.canViewFollowUps)
    },
    {
      id: 'nav-tab-calendar',
      section: 'Calendar',
      tab: 'Calendar',
      target: 'nav-tab-Calendar',
      placement: 'right',
      title: 'Calendar',
      body: 'A unified schedule of all follow-ups and dated to-dos across Month, Week, and Day views—with separated overdue counts and a side-by-side daily agenda.',
      when: (a) => !a.isMobile
    },
    {
      id: 'cal-grid',
      section: 'Calendar',
      tab: 'Calendar',
      target: 'cal-grid',
      placement: 'right',
      title: 'Calendar Schedule',
      body: 'A read-only timeline of every scheduled follow-up and to-do across Month, Week, or Day—with overdue badges separated cleanly by type.',
      when: () => true
    },
    {
      id: 'cal-agenda',
      section: 'Calendar',
      tab: 'Calendar',
      target: 'cal-agenda',
      placement: 'left',
      flushEdge: 'right',
      title: 'Day Agenda',
      body: 'Select any date on the calendar to inspect every follow-up and to-do scheduled for that day side by side.',
      when: (a) => !a.isMobile
    },
    {
      id: 'nav-tab-messages',
      section: 'Messages',
      tab: 'Messages',
      target: 'nav-tab-Messages',
      placement: 'right',
      title: 'Messages',
      body: 'Your omnichannel inbox. View two-way WhatsApp conversations and email logs grouped per contact, filter by channel or pipeline stage, and reply directly without switching apps.',
      when: (a) => Boolean(a.canViewMessages && !a.isMobile)
    },
    {
      id: 'messages-toolbar',
      section: 'Messages',
      tab: 'Messages',
      target: 'messages-toolbar',
      placement: 'bottom',
      title: 'Messages Header',
      body: 'Switch between channels and narrow down your conversations right from this top bar.',
      when: (a) => Boolean(a.canViewMessages)
    },
    {
      id: 'messages-channel-switcher',
      section: 'Messages',
      tab: 'Messages',
      target: 'messages-channel-switcher',
      placement: 'bottom',
      title: 'Switch Channels',
      body: 'Jump between All conversations, WhatsApp-only chats, or Email-only logs with live counts beside each tab.',
      when: (a) => Boolean(a.canViewMessages)
    },
    {
      id: 'messages-toolbar-filters',
      section: 'Messages',
      tab: 'Messages',
      target: 'messages-toolbar-filters',
      itemSelector: '.messages-filter-item',
      placement: 'bottom',
      title: 'Filter Conversations',
      body: 'Narrow your inbox by assigned rep, pipeline, stage, or date range to quickly find the right thread.',
      when: (a) => Boolean(a.canViewMessages)
    },
    {
      id: 'messages-list',
      section: 'Messages',
      tab: 'Messages',
      target: 'messages-list',
      placement: 'right',
      title: 'Unified Inbox',
      body: 'Every WhatsApp chat and email thread is grouped by contact with live unread badges and channel indicators so nothing slips through.',
      when: (a) => Boolean(a.canViewMessages)
    },
    {
      id: 'messages-thread',
      section: 'Messages',
      tab: 'Messages',
      target: 'messages-thread',
      placement: 'left',
      title: 'Two-Way Conversation',
      body: 'Read complete WhatsApp and email history in one chronological stream and reply directly or send approved templates without leaving the app.',
      when: (a) => Boolean(a.canViewMessages && !a.isMobile)
    },
    {
      id: 'nav-tab-todos',
      section: "To-Do's",
      tab: 'Todos',
      target: 'nav-tab-Todos',
      placement: 'right',
      title: "To-Do's",
      body: 'Your personal Kanban task board. Capture quick tasks, set priorities and due dates, rename columns to fit your workflow, and drag items from To Do to Done.',
      when: (a) => !a.isMobile
    },
    {
      id: 'todos-toolbar',
      section: "To-Do's",
      tab: 'Todos',
      target: 'todos-toolbar',
      placement: 'bottom',
      title: "To-Do's Header",
      body: 'Your total task count, instant search, and quick-create action live across this top bar.',
      when: () => true
    },
    {
      id: 'todos-search',
      section: "To-Do's",
      tab: 'Todos',
      target: 'todos-search',
      placement: 'bottom',
      title: 'Search Tasks',
      body: 'Filter across all three columns instantly by task title or note keyword.',
      when: () => true
    },
    {
      id: 'todos-add-btn',
      section: "To-Do's",
      tab: 'Todos',
      target: 'todos-add-btn',
      placement: 'bottom',
      title: 'Create a Task',
      body: 'Click here anytime to open the inline composer at the top of your To Do column.',
      when: () => true
    },
    {
      id: 'todos-quick-add',
      section: "To-Do's",
      tab: 'Todos',
      target: 'todos-quick-add',
      placement: 'right',
      title: 'Inline Quick Add',
      body: 'Type a task title right inside the column, cycle Normal, High, or Urgent priority with the flag button, and attach a due date without leaving the board.',
      when: () => true
    },
    {
      id: 'todos-first-column',
      section: "To-Do's",
      tab: 'Todos',
      target: 'todos-first-column',
      placement: 'right',
      title: 'Customizable Task Columns',
      body: 'Track work across To Do, In Progress, and Done by dragging cards between columns. Click the pencil icon next to any column heading to rename it to fit your workflow.',
      when: () => true
    },
    {
      id: 'todos-first-card',
      section: "To-Do's",
      tab: 'Todos',
      target: 'todos-first-card',
      placement: 'right',
      title: 'Inline Editing, Deadlines & Status',
      body: 'Click any task title to edit in place, click the due date to reschedule (tasks with dates also appear on Calendar), cycle priority with the flag, or switch status in one click from the card footer.',
      when: () => true
    },
    // Settings
    {
      id: 'nav-tab-settings',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'general',
      target: 'nav-tab-Settings',
      placement: 'right',
      title: 'Settings',
      body: 'Personal workspace preferences, your digital profile, reusable message templates, work reports, account security, and the 30-day recycle bin.',
      when: (a) => !a.isMobile
    },
    {
      id: 'settings-subnav',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'general',
      target: 'settings-subnav',
      placement: 'right',
      title: 'Settings Menu',
      body: 'Switch between General, Profile, Templates, Work Reports, Security, and Recycle Bin from this side menu.',
      when: (a) => !a.isMobile
    },
    {
      id: 'settings-tab-general',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'general',
      target: 'settings-tab-general',
      placement: 'right',
      title: 'General',
      body: 'Control how simplecrm looks and behaves for you—theme, lead card density, hot-lead indicators, animations, and notifications.',
      when: (a) => !a.isMobile
    },
    {
      id: 'settings-general-appearance',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'general',
      target: 'settings-general-appearance',
      placement: 'bottom',
      title: 'Appearance & Theme',
      body: 'Choose Light, Dark, or System mode. Your selection syncs automatically across web and mobile.',
      when: () => true
    },
    {
      id: 'settings-general-cards',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'general',
      target: 'settings-general-cards',
      placement: 'bottom',
      scrollBlock: 'center',
      title: 'Lead Card Display & Hot Leads',
      body: 'Toggle the Hot Lead flame with a 12h, 24h, or 48h freshness window, switch to Compact Cards to fit more leads per column, and show or hide card timestamps.',
      when: () => true
    },
    {
      id: 'settings-tab-profile',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'profile',
      target: 'settings-tab-profile',
      placement: 'right',
      title: 'Profile',
      body: 'Keep your contact details, job title, and timezone up to date—your timezone drives Calendar, Follow-ups, and Work Reports.',
      when: (a) => !a.isMobile
    },
    {
      id: 'settings-profile-id',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'profile',
      target: 'settings-profile-id',
      placement: 'left',
      title: 'Digital ID Card & Avatar',
      body: 'Upload and crop your profile photo, then flip the card to preview how your details appear across the workspace.',
      when: () => true
    },
    {
      id: 'settings-tab-templates',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'templates',
      target: 'settings-tab-templates',
      placement: 'right',
      title: 'Templates',
      body: 'Save reusable WhatsApp and Email messages so you can respond faster without retyping routine replies.',
      when: (a) => !a.isMobile
    },
    {
      id: 'settings-templates-panel',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'templates',
      target: 'settings-templates-panel',
      placement: 'bottom',
      title: 'Quick-Reply Templates & Variables',
      body: 'Organize WhatsApp and Email templates with dynamic tokens like {{name}}, {{phone}}, and {{email}} that auto-fill right inside Lead Details.',
      when: () => true
    },
    {
      id: 'settings-tab-daily-report',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'daily-report',
      target: 'settings-tab-daily-report',
      placement: 'right',
      title: 'Work Reports',
      body: 'Generate structured Daily, Weekly, and Monthly activity reports scoped to your team or individual reps.',
      when: (a) => Boolean(a.canViewWorkReports && !a.isMobile)
    },
    {
      id: 'settings-reports-controls',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'daily-report',
      target: 'settings-reports-controls',
      placement: 'bottom',
      title: 'Dates, Report Types & Scheduled Emails',
      body: 'Jump to any date, switch between Daily, Weekly, or Monthly reports, filter by rep, print or export A4 PDFs, and schedule automatic email delivery.',
      when: (a) => Boolean(a.canViewWorkReports)
    },
    {
      id: 'settings-tab-security',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'security',
      target: 'settings-tab-security',
      placement: 'right',
      title: 'Security',
      body: 'Verify your email with a 6-digit OTP to change your password and review your role access and last sign-in.',
      when: (a) => !a.isMobile
    },
    {
      id: 'settings-tab-recycle-bin',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'recycle-bin',
      target: 'settings-tab-recycle-bin',
      placement: 'right',
      title: 'Recycle Bin',
      body: 'Deleted leads and follow-ups stay safely archived here for 30 days before permanent removal.',
      when: (a) => !a.isMobile
    },
    {
      id: 'settings-recycle-panel',
      section: 'Settings',
      tab: 'Settings',
      subTab: 'recycle-bin',
      target: 'settings-recycle-panel',
      placement: 'bottom',
      title: '30-Day One-Click Restore',
      body: 'Filter deleted leads and follow-ups, see how many days remain before expiry, and restore any record (along with its linked follow-ups) back to its pipeline in one click.',
      when: (a) => !a.isMobile
    },
    // Admin Console (with live previews for action-required setup steps)
    {
      id: 'nav-tab-admin',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'users',
      target: 'nav-tab-Admin',
      placement: 'right',
      title: 'Admin Console',
      body: 'Configure your entire workspace from here—team members and permissions, bulk CSV imports, Meta/WhatsApp/Email integrations, sales pipelines, discovery, and backups.',
      when: (a) => Boolean(a.hasAdminAccess && !a.isMobile)
    },
    {
      id: 'admin-subnav',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'users',
      target: 'admin-subnav',
      placement: 'right',
      title: 'Admin Sections',
      body: 'You only see the admin tools enabled for your role. Let’s walk through how each one works using live demo previews.',
      when: (a) => Boolean(a.hasAdminAccess && !a.isMobile)
    },
    // Admin -> Users
    {
      id: 'admin-tab-users',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'users',
      target: 'admin-tab-users',
      placement: 'right',
      title: 'Users & Roles',
      body: 'Invite teammates, assign roles, control who sees company-wide vs. assigned data, reset passwords, or reassign leads when someone leaves.',
      when: (a) => Boolean((a.canManageUsers || a.isAdmin) && !a.isMobile)
    },
    {
      id: 'admin-users-header',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'users',
      target: 'admin-users-header',
      placement: 'bottom',
      title: 'Search & Invite Teammates',
      body: 'Click Add user to invite someone by email with an auto-generated temporary password and custom starting permissions.',
      when: (a) => Boolean((a.canManageUsers || a.isAdmin) && !a.isMobile)
    },
    {
      id: 'admin-users-list',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'users',
      target: 'admin-users-list',
      placement: 'bottom',
      title: 'Team Directory & Actions',
      body: 'See every member’s role and access summary at a glance. Click any row’s controls to edit permissions, reset passwords, or safely reassign leads on removal.',
      when: (a) => Boolean((a.canManageUsers || a.isAdmin) && !a.isMobile)
    },
    {
      id: 'admin-users-permissions',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'users',
      target: 'admin-users-permissions',
      placement: 'right',
      title: 'Granular Permissions Preview',
      body: 'Control every module individually—Dashboard, Analytics, Leads, Follow-ups, Messages, Work Reports, Pipelines, Integrations, and Billing—plus leaderboard inclusion and incentive rates.',
      when: (a) => Boolean((a.canManageUsers || a.isAdmin) && !a.isMobile)
    },
    // Admin -> Import Leads
    {
      id: 'admin-tab-import',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'import',
      target: 'admin-tab-import',
      placement: 'right',
      title: 'Bulk CSV Lead Import',
      body: 'Bring existing spreadsheets of leads straight into any sales pipeline with automatic duplicate detection and team routing.',
      when: (a) => Boolean(a.isAdmin && !a.isMobile)
    },
    {
      id: 'admin-import-steps',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'import',
      target: 'admin-import-steps',
      placement: 'bottom',
      title: '4-Step Import Flow',
      body: 'Upload your CSV/TSV file, map columns to pipeline fields, verify duplicates & errors before anything writes, then import cleanly in batches.',
      when: (a) => Boolean(a.isAdmin && !a.isMobile)
    },
    {
      id: 'admin-import-preview',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'import',
      target: 'admin-import-preview',
      placement: 'bottom',
      title: 'Live Column Mapping Preview',
      body: 'Here’s a sample CSV already loaded—match each spreadsheet column to a CRM field, pick the target pipeline and entry stage, and enable duplicate enrichment before importing.',
      when: (a) => Boolean(a.isAdmin && !a.isMobile)
    },
    // Admin -> Integrations
    {
      id: 'admin-tab-integrations',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'integrations',
      target: 'admin-tab-integrations',
      placement: 'right',
      title: 'Integrations Hub',
      body: 'Connect your lead sources and messaging channels so leads flow in automatically and replies trigger right from your CRM.',
      when: (a) => Boolean((a.canManageMeta || a.isAdmin) && !a.isMobile)
    },
    {
      id: 'admin-integrations-sidebar',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'integrations',
      target: 'admin-integrations-sidebar',
      placement: 'right',
      title: 'Connected Channels',
      body: 'Switch between Facebook Ads, WhatsApp Cloud API, Email (Resend), Website Forms, and Website Pixel from this sidebar.',
      when: (a) => Boolean((a.canManageMeta || a.isAdmin) && !a.isMobile)
    },
    {
      id: 'admin-meta-preview',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'integrations',
      target: 'admin-meta-preview',
      placement: 'left',
      title: 'Facebook Ads & Lead Forms (Preview)',
      body: 'Once connected via Facebook Login, pick your Page and Ad Account to pull live ad budget, subscribe instant lead-form webhooks, route each form to a pipeline, and send CAPI conversion events.',
      when: (a) => Boolean((a.canManageMeta || a.isAdmin) && !a.isMobile)
    },
    {
      id: 'admin-whatsapp-preview',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'integrations',
      target: 'admin-whatsapp-preview',
      placement: 'left',
      title: 'WhatsApp Cloud API (Preview)',
      body: 'Connect your WhatsApp Business number here to sync approved Meta templates, power automated stage messages, and enable two-way replies inside Messages.',
      when: (a) => Boolean((a.canManageMeta || a.isAdmin) && !a.isMobile)
    },
    {
      id: 'admin-email-preview',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'integrations',
      target: 'admin-email-preview',
      placement: 'left',
      title: 'Email via Resend (Preview)',
      body: 'Paste your Resend API key to verify your domain, send branded outreach emails, and trigger automated stage templates. Use Website Forms & Pixel beside it to capture web leads too.',
      when: (a) => Boolean((a.canManageMeta || a.isAdmin) && !a.isMobile)
    },
    // Admin -> Sales Pipelines (live opened configurator preview)
    {
      id: 'admin-tab-stages',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'stages',
      target: 'admin-tab-stages',
      placement: 'right',
      title: 'Sales Pipelines',
      body: 'Design custom pipelines for each product or team—stages, lead fields, automatic assignment rules, and WhatsApp/email automations.',
      when: (a) => Boolean(a.canViewPipelines && !a.isMobile)
    },
    {
      id: 'admin-pipelines-list',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'stages',
      target: 'admin-pipelines-list',
      placement: 'bottom',
      title: 'Your Pipelines List',
      body: 'Create new pipelines from scratch or with AI, see each pipeline’s stage count, and click Configure to customize every workflow detail.',
      when: (a) => Boolean(a.canViewPipelines && !a.isMobile)
    },
    {
      id: 'admin-pipe-config-nav',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'stages',
      target: 'admin-pipe-config-nav',
      placement: 'right',
      title: 'Inside Pipeline Builder (Demo)',
      body: 'We opened Acme’s Sales Pipeline so you can preview how setup works—switch between Setup, Stages, Fields, Distribution, and Automations here.',
      when: (a) => Boolean(a.canViewPipelines && !a.isMobile)
    },
    {
      id: 'admin-pipe-stages',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'stages',
      target: 'admin-pipe-stages',
      placement: 'left',
      title: 'Stages & Won/Lost Markers',
      body: 'Reorder, rename, add, or copy-paste stages left to right. Mark your entry stage for incoming leads, plus Won and Lost stages so Analytics calculates win rates accurately.',
      when: (a) => Boolean(a.canViewPipelines && !a.isMobile)
    },
    {
      id: 'admin-pipe-fields',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'stages',
      target: 'admin-pipe-fields',
      placement: 'left',
      title: 'Custom Fields & Card Mapping',
      body: 'Map Meta lead-form questions or create custom properties, and choose which fields display directly on Lead Cards vs. inside Lead Details.',
      when: (a) => Boolean(a.canViewPipelines && !a.isMobile)
    },
    {
      id: 'admin-pipe-distribution',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'stages',
      target: 'admin-pipe-distribution',
      placement: 'left',
      title: 'Automatic Lead Distribution',
      body: 'Auto-assign incoming leads using Round-Robin rotation, Weighted Ratios, a Single Representative, or leave them in the Unassigned backlog to claim manually.',
      when: (a) => Boolean(a.canViewPipelines && !a.isMobile)
    },
    {
      id: 'admin-pipe-automations',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'stages',
      target: 'admin-pipe-automations',
      placement: 'left',
      title: 'Stage Automations',
      body: 'Trigger approved WhatsApp templates, Resend emails, or Meta Conversion API events automatically the moment a lead enters a stage.',
      when: (a) => Boolean(a.canViewPipelines && !a.isMobile)
    },
    // Admin -> Discovery
    {
      id: 'admin-tab-discovery',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'discovery',
      target: 'admin-tab-discovery',
      placement: 'right',
      title: 'Discovery Pipelines',
      body: 'Separate outbound prospecting pipelines powered by Google Places & custom webhooks—kept isolated from your inbound sales Dashboard and Analytics metrics.',
      when: (a) => Boolean((a.canViewPipelines || a.isAdmin) && !a.isMobile)
    },
    // Admin -> Backups
    {
      id: 'admin-tab-backups',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'backups',
      target: 'admin-tab-backups',
      placement: 'right',
      title: 'Backups & Recovery',
      body: 'Protect workspace data with daily automatic snapshots and on-demand manual exports you can download or restore anytime.',
      when: (a) => Boolean(a.isAdmin && !a.isMobile)
    },
    {
      id: 'admin-backups-header',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'backups',
      target: 'admin-backups-header',
      placement: 'bottom',
      title: 'Create or Upload Snapshots',
      body: 'Click Create Backup Now before big imports or pipeline edits, or Upload & Restore an external .json backup file.',
      when: (a) => Boolean(a.isAdmin && !a.isMobile)
    },
    {
      id: 'admin-backups-list',
      section: 'Admin',
      tab: 'Admin',
      subTab: 'backups',
      target: 'admin-backups-list',
      placement: 'bottom',
      title: 'Snapshot History',
      body: 'Inspect record counts and file size for every snapshot, download a local copy, or roll back safely in one click.',
      when: (a) => Boolean(a.isAdmin && !a.isMobile)
    },
    // Billing Page (permission-gated)
    {
      id: 'billing-plan-card',
      section: 'Billing',
      tab: 'Billing',
      target: 'billing-plan-card',
      placement: 'bottom',
      title: 'Workspace Plan & Autopay',
      body: 'Review your active seat count, per-seat rate, monthly total, renewal date, and Autopay or payment actions in one place.',
      when: (a) => Boolean(a.canManageBilling)
    },
    {
      id: 'billing-roster-card',
      section: 'Billing',
      tab: 'Billing',
      target: 'billing-roster-card',
      placement: 'bottom',
      scrollBlock: 'center',
      title: 'Active Team Roster',
      body: 'See every active billable seat in your workspace and jump straight to Admin → Users whenever you need to add or remove members.',
      when: (a) => Boolean(a.canManageBilling)
    },
    {
      id: 'billing-invoices-card',
      section: 'Billing',
      tab: 'Billing',
      target: 'billing-invoices-card',
      placement: 'top',
      scrollBlock: 'end',
      title: 'Payment & Billing History',
      body: 'Track every plan activation, seat add-on, and monthly renewal with status badges and Razorpay payment IDs.',
      when: (a) => Boolean(a.canManageBilling)
    },
    {
      id: 'ai-orb',
      section: 'AI Co-Pilot',
      tab: 'Dashboard',
      target: 'ai-orb',
      placement: 'left',
      title: 'Ask AI Co-Pilot (⌘K)',
      body: 'Open the AI Co-Pilot anytime to search leads, summarize follow-ups, compare Meta forms, or dictate quick post-call updates.',
      when: (a) => !a.isMobile
    }
  ];

  return allSteps.filter((step) => {
    try {
      return step.when(access);
    } catch {
      return false;
    }
  });
}

export const getPhase1TourSteps = getTourSteps;
