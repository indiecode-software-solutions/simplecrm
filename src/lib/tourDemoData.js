/**
 * Virtual "Acme" demo workspace data for the first-login Guided Tour sandbox.
 * Purely in-memory: never reads from or writes to Supabase.
 */

export function createAcmeDemoData(currentUser = {}) {
  const now = Date.now();
  const minAgo = (m) => new Date(now - m * 60 * 1000).toISOString();
  const hrsAgo = (h) => new Date(now - h * 60 * 60 * 1000).toISOString();
  const daysAgo = (d) => new Date(now - d * 24 * 60 * 60 * 1000).toISOString();
  const daysFromNow = (d, hour = 11) => {
    const dt = new Date(now + d * 24 * 60 * 60 * 1000);
    dt.setHours(hour, 0, 0, 0);
    return dt.toISOString();
  };

  const selfName = String(currentUser?.name || currentUser?.email || 'You').trim();
  const selfEmail = String(currentUser?.email || 'you@acme.com').trim();
  const selfId = String(currentUser?.id || 'demo-user-self');

  const todayDateStr = (() => {
    const d = new Date(now);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const company = {
    id: 'demo-acme',
    name: 'Acme',
    slug: 'acme-demo'
  };

  const pipelinesList = [
    {
      id: 'demo-pipe-sales',
      company_id: 'demo-acme',
      name: 'Sales Pipeline',
      pipeline_type: 'sales',
      is_default: true,
      track_revenue: true,
      default_deal_value: 85000,
      require_deal_value: false,
      stages: [
        { id: 'new', label: 'New Leads', order: 0, is_entry: true, is_won: false, is_lost: false },
        { id: 'contacted', label: 'Contacted', order: 1, is_entry: false, is_won: false, is_lost: false },
        { id: 'qualified', label: 'Qualified', order: 2, is_entry: false, is_won: false, is_lost: false },
        { id: 'proposal', label: 'Proposal Sent', order: 3, is_entry: false, is_won: false, is_lost: false },
        { id: 'won', label: 'Won', order: 4, is_entry: false, is_won: true, is_lost: false },
        { id: 'lost', label: 'Lost', order: 5, is_entry: false, is_won: false, is_lost: true }
      ],
      lead_distribution: {
        mode: 'round_robin',
        default_assignee: selfName,
        user_rules: [
          { id: selfId, name: selfName, email: selfEmail, role: currentUser?.role || 'admin', enabled: true, weight: 25 },
          { id: 'demo-user-1', name: 'Aarav Mehta', email: 'aarav@acme.com', role: 'member', enabled: true, weight: 25 },
          { id: 'demo-user-2', name: 'Priya Nair', email: 'priya@acme.com', role: 'member', enabled: true, weight: 25 },
          { id: 'demo-user-3', name: 'Rohan Kulkarni', email: 'rohan@acme.com', role: 'member', enabled: true, weight: 25 }
        ]
      },
      stage_automations: [
        {
          id: 'demo-auto-wa-1',
          stage_id: 'new',
          channel: 'whatsapp',
          enabled: true,
          template_name: 'welcome_intro',
          trigger: 'on_enter'
        },
        {
          id: 'demo-auto-email-1',
          stage_id: 'proposal',
          channel: 'email',
          enabled: true,
          template_name: 'Welcome Brochure',
          trigger: 'on_enter'
        }
      ]
    },
    {
      id: 'demo-pipe-enterprise',
      company_id: 'demo-acme',
      name: 'Enterprise Partnerships',
      pipeline_type: 'sales',
      is_default: false,
      track_revenue: true,
      stages: [
        { id: 'inbound', label: 'Inbound', order: 0, is_entry: true, is_won: false, is_lost: false },
        { id: 'discovery', label: 'Discovery', order: 1, is_entry: false, is_won: false, is_lost: false },
        { id: 'proposal', label: 'Proposal', order: 2, is_entry: false, is_won: false, is_lost: false },
        { id: 'onboarded', label: 'Onboarded', order: 3, is_entry: false, is_won: true, is_lost: false }
      ]
    }
  ];

  const usersList = [
    {
      id: selfId,
      name: selfName,
      email: selfEmail,
      role: currentUser?.role || 'admin'
    },
    { id: 'demo-user-1', name: 'Aarav Mehta', email: 'aarav@acme.com', role: 'member' },
    { id: 'demo-user-2', name: 'Priya Nair', email: 'priya@acme.com', role: 'member' },
    { id: 'demo-user-3', name: 'Rohan Kulkarni', email: 'rohan@acme.com', role: 'member' }
  ];

  const leads = [
    // 4 leads created today (3 assigned to currentUser so assigned-only reps see rich data)
    {
      id: 'demo-lead-1',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Ananya Deshmukh',
      phone: '+91 98201 44120',
      email: 'ananya@zenithfit.in',
      city: 'Mumbai',
      stage: 'new',
      source: 'Meta Ads',
      channel: 'meta',
      form_id: 'demo_form_1',
      form_name: 'Q4 Growth Lead Form',
      assigned_to: selfName,
      value: 85000,
      date: todayDateStr,
      created_at: minAgo(12),
      notes: 'Requested pricing deck for 15-seat rollout. Prefers WhatsApp updates before 6 PM.',
      custom_fields: {
        team_size: '15–25 seats',
        timeline: 'This month',
        company: 'ZenithFit Studios',
        budget: '₹85,000 / year'
      }
    },
    {
      id: 'demo-lead-2',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Vikramaditya Rao',
      phone: '+91 98450 22918',
      email: 'vikram@buildstack.co',
      city: 'Bengaluru',
      stage: 'new',
      source: 'WhatsApp',
      channel: 'whatsapp',
      assigned_to: selfName,
      value: 140000,
      date: todayDateStr,
      created_at: minAgo(45),
      notes: 'Clicked WhatsApp ad asking for live demo.'
    },
    {
      id: 'demo-lead-3',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Sneha Chatterjee',
      phone: '+91 98300 77312',
      email: 'sneha@brightleaf.in',
      city: 'Kolkata',
      stage: 'contacted',
      source: 'Website',
      channel: 'website',
      assigned_to: selfName,
      value: 62000,
      date: todayDateStr,
      created_at: hrsAgo(2),
      notes: 'Intro call done — wants team permissions walkthrough.'
    },
    {
      id: 'demo-lead-4',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Kabir Malhotra',
      phone: '+91 98111 60542',
      email: 'kabir@northstar.in',
      city: 'Delhi',
      stage: 'new',
      source: 'Meta Ads',
      channel: 'meta',
      form_id: 'demo_form_2',
      form_name: 'Instagram Lead Ad',
      assigned_to: 'Aarav Mehta',
      value: 95000,
      date: todayDateStr,
      created_at: hrsAgo(4),
      notes: 'Interested in automated follow-up reminders.'
    },
    // Earlier leads across Contacted, Qualified, Proposal, Won, Lost
    {
      id: 'demo-lead-5',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Meera Iyer',
      phone: '+91 98400 88412',
      email: 'meera@solarisstudio.in',
      city: 'Chennai',
      stage: 'qualified',
      source: 'Meta Ads',
      channel: 'meta',
      form_id: 'demo_form_1',
      assigned_to: selfName,
      value: 210000,
      created_at: daysAgo(1)
    },
    {
      id: 'demo-lead-6',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Siddharth Joshi',
      phone: '+91 98220 31567',
      email: 'sid@craftworks.in',
      city: 'Pune',
      stage: 'proposal',
      source: 'Website',
      channel: 'website',
      assigned_to: selfName,
      value: 320000,
      created_at: daysAgo(2)
    },
    {
      id: 'demo-lead-7',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Neha Kapoor',
      phone: '+91 98104 99821',
      email: 'neha@velvetliving.in',
      city: 'Gurugram',
      stage: 'won',
      source: 'Direct',
      channel: 'direct',
      assigned_to: selfName,
      value: 450000,
      created_at: daysAgo(3)
    },
    {
      id: 'demo-lead-8',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Arjun Verma',
      phone: '+91 98290 55410',
      email: 'arjun@apexauto.in',
      city: 'Jaipur',
      stage: 'contacted',
      source: 'WhatsApp',
      channel: 'whatsapp',
      assigned_to: 'Priya Nair',
      value: 110000,
      created_at: daysAgo(2)
    },
    {
      id: 'demo-lead-9',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Ishita Banerjee',
      phone: '+91 98310 22019',
      email: 'ishita@meridianlabs.in',
      city: 'Hyderabad',
      stage: 'qualified',
      source: 'Meta Ads',
      channel: 'meta',
      form_id: 'demo_form_1',
      assigned_to: 'Aarav Mehta',
      value: 175000,
      created_at: daysAgo(4)
    },
    {
      id: 'demo-lead-10',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Karan Singhania',
      phone: '+91 98200 11298',
      email: 'karan@novacare.in',
      city: 'Mumbai',
      stage: 'proposal',
      source: 'Website',
      channel: 'website',
      assigned_to: 'Rohan Kulkarni',
      value: 260000,
      created_at: daysAgo(5)
    },
    {
      id: 'demo-lead-11',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Tanvi Deshpande',
      phone: '+91 98230 66712',
      email: 'tanvi@kinetix.in',
      city: 'Pune',
      stage: 'won',
      source: 'Meta Ads',
      channel: 'meta',
      form_id: 'demo_form_2',
      assigned_to: 'Priya Nair',
      value: 280000,
      created_at: daysAgo(6)
    },
    {
      id: 'demo-lead-12',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Devansh Patel',
      phone: '+91 98250 33194',
      email: 'devansh@orbittech.in',
      city: 'Ahmedabad',
      stage: 'lost',
      source: 'Direct',
      channel: 'direct',
      assigned_to: selfName,
      value: 75000,
      created_at: daysAgo(8)
    },
    {
      id: 'demo-lead-13',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Riya Menon',
      phone: '+91 98470 90342',
      email: 'riya@coastalhomes.in',
      city: 'Kochi',
      stage: 'contacted',
      source: 'Meta Ads',
      channel: 'meta',
      form_id: 'demo_form_1',
      assigned_to: 'Rohan Kulkarni',
      value: 125000,
      created_at: daysAgo(3)
    },
    {
      id: 'demo-lead-14',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-sales',
      name: 'Aditya Kulkarni',
      phone: '+91 98860 44219',
      email: 'aditya@summitfoods.in',
      city: 'Bengaluru',
      stage: 'qualified',
      source: 'Website',
      channel: 'website',
      assigned_to: selfName,
      value: 190000,
      created_at: daysAgo(5)
    },
    // Enterprise Partnerships pipeline leads (so Pipeline Switcher is live in demo mode)
    {
      id: 'demo-lead-ent-1',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-enterprise',
      name: 'Meghna Subramanian',
      phone: '+91 98451 77820',
      email: 'meghna@vectorretail.in',
      city: 'Bengaluru',
      stage: 'inbound',
      source: 'Direct',
      channel: 'direct',
      assigned_to: selfName,
      value: 650000,
      date: todayDateStr,
      created_at: hrsAgo(3),
      notes: 'Multi-branch rollout across 12 retail outlets.'
    },
    {
      id: 'demo-lead-ent-2',
      company_id: 'demo-acme',
      pipeline_id: 'demo-pipe-enterprise',
      name: 'Nikhil Bhargava',
      phone: '+91 98110 34210',
      email: 'nikhil@atlaslogistics.in',
      city: 'Delhi',
      stage: 'discovery',
      source: 'Website',
      channel: 'website',
      assigned_to: selfName,
      value: 920000,
      created_at: daysAgo(2),
      notes: 'Evaluating API & WhatsApp webhook automation.'
    }
  ];

  const deals = [
    {
      id: 'demo-deal-1',
      company_id: 'demo-acme',
      company: 'Velvet Living',
      stage: 'Won',
      value: 450000,
      period: 'Today',
      assigned_to: selfName,
      created_at: hrsAgo(1)
    },
    {
      id: 'demo-deal-2',
      company_id: 'demo-acme',
      company: 'Craftworks India',
      stage: 'Proposal Sent',
      value: 320000,
      period: 'Today',
      assigned_to: selfName,
      created_at: hrsAgo(3)
    },
    {
      id: 'demo-deal-3',
      company_id: 'demo-acme',
      company: 'Kinetix Systems',
      stage: 'Won',
      value: 280000,
      period: 'This Week',
      assigned_to: 'Priya Nair',
      created_at: daysAgo(2)
    },
    {
      id: 'demo-deal-4',
      company_id: 'demo-acme',
      company: 'NovaCare Clinics',
      stage: 'Proposal Sent',
      value: 260000,
      period: 'This Month',
      assigned_to: 'Rohan Kulkarni',
      created_at: daysAgo(5)
    }
  ];

  const activities = [
    {
      id: 'demo-act-1',
      lead_name: 'Ananya Deshmukh',
      to_stage: 'New Leads',
      assigned_to: selfName,
      created_at: minAgo(12)
    },
    {
      id: 'demo-act-2',
      lead_name: 'Sneha Chatterjee',
      to_stage: 'Contacted',
      assigned_to: selfName,
      created_at: minAgo(38)
    },
    {
      id: 'demo-act-3',
      lead_name: 'Meera Iyer',
      to_stage: 'Qualified',
      assigned_to: selfName,
      created_at: hrsAgo(1)
    },
    {
      id: 'demo-act-4',
      lead_name: 'Siddharth Joshi',
      to_stage: 'Proposal Sent',
      assigned_to: selfName,
      created_at: hrsAgo(2)
    },
    {
      id: 'demo-act-5',
      lead_name: 'Neha Kapoor',
      to_stage: 'Won',
      assigned_to: selfName,
      created_at: hrsAgo(3)
    },
    {
      id: 'demo-act-6',
      lead_name: 'Ishita Banerjee',
      to_stage: 'Qualified',
      assigned_to: 'Aarav Mehta',
      created_at: hrsAgo(5)
    }
  ];

  const adBudget = {
    accountId: 'act_demo_acme',
    name: 'Acme Growth Ads',
    prepaidBalance: 14850,
    remainingSpendCap: 14850,
    todayInsights: { spend: 1240 },
    amountSpent: 482000,
    currency: 'INR',
    statusBadge: 'healthy',
    isExhausted: false,
    dailyInsights: [1120, 1340, 980, 1410, 1180, 1290, 1240].map((spend, idx, arr) => {
      const d = new Date(now - (arr.length - idx) * 24 * 60 * 60 * 1000);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return { date: dateStr, spend };
    })
  };

  const waMessages = [
    {
      id: 'demo-wa-1',
      lead_id: 'demo-lead-2',
      lead_name: 'Vikramaditya Rao',
      phone: '919845022918',
      direction: 'inbound',
      message_body: 'Hi! Can we schedule a quick 15-minute walkthrough today at 4 PM?',
      created_at: minAgo(6)
    },
    {
      id: 'demo-wa-out-1',
      lead_id: 'demo-lead-2',
      lead_name: 'Vikramaditya Rao',
      phone: '919845022918',
      direction: 'outbound',
      status: 'read',
      sent_by: selfName,
      is_automated: false,
      message_body: 'Hi Vikram! Thanks for reaching out to Acme. Would you like a quick product walkthrough today?',
      created_at: minAgo(32)
    },
    {
      id: 'demo-wa-2',
      lead_id: 'demo-lead-1',
      lead_name: 'Ananya Deshmukh',
      phone: '919820144120',
      direction: 'inbound',
      message_body: 'Please share the brochure and pricing for 15 team seats.',
      created_at: minAgo(24)
    },
    {
      id: 'demo-wa-out-2',
      lead_id: 'demo-lead-1',
      lead_name: 'Ananya Deshmukh',
      phone: '919820144120',
      direction: 'outbound',
      status: 'read',
      sent_by: selfName,
      is_automated: true,
      template_name: 'welcome_intro',
      message_body: 'Hi Ananya Deshmukh, thanks for reaching out to Acme! When is a good time for a quick walkthrough?',
      created_at: minAgo(40)
    },
    {
      id: 'demo-wa-3',
      lead_id: 'demo-lead-5',
      lead_name: 'Meera Iyer',
      phone: '919840088412',
      direction: 'inbound',
      message_body: 'Looks good — can you confirm WhatsApp Cloud API is included?',
      created_at: hrsAgo(1)
    },
    {
      id: 'demo-wa-4',
      lead_id: 'demo-lead-6',
      lead_name: 'Siddharth Joshi',
      phone: '919822031567',
      direction: 'inbound',
      message_body: 'We reviewed the proposal internally. Let’s finalize tomorrow.',
      created_at: hrsAgo(2)
    },
    {
      id: 'demo-wa-5',
      lead_id: 'demo-lead-8',
      lead_name: 'Arjun Verma',
      phone: '919829055410',
      direction: 'inbound',
      message_body: 'Following up on the quote for our Jaipur branch.',
      created_at: hrsAgo(3)
    }
  ];

  const emailLogs = [
    {
      id: 'demo-email-1',
      lead_id: 'demo-lead-1',
      lead_name: 'Ananya Deshmukh',
      lead_email: 'ananya@zenithfit.in',
      pipeline_id: 'demo-pipe-sales',
      stage_id: 'new',
      template_name: 'Welcome Deck',
      subject: 'Acme CRM — 15-Seat Overview & Pricing',
      body: '<p>Hi Ananya,</p><p>Thanks for your interest in Acme! Attached is our quick overview covering pipelines, WhatsApp replies, and team permissions for 15 seats.</p><p>Best,<br/>Acme Team</p>',
      status: 'sent',
      is_automated: true,
      created_at: minAgo(10)
    },
    {
      id: 'demo-email-2',
      lead_id: 'demo-lead-2',
      lead_name: 'Vikramaditya Rao',
      lead_email: 'vikram@buildstack.co',
      pipeline_id: 'demo-pipe-sales',
      stage_id: 'new',
      template_name: 'Demo Confirmation',
      subject: 'Your 15-Minute Walkthrough with Acme',
      body: '<p>Hi Vikram,</p><p>Looking forward to our quick walkthrough today at 4 PM. Feel free to reply here if you would like to add any teammates.</p><p>Best,<br/>Acme Team</p>',
      status: 'sent',
      is_automated: false,
      created_at: minAgo(18)
    },
    {
      id: 'demo-email-3',
      lead_id: 'demo-lead-6',
      lead_name: 'Siddharth Joshi',
      lead_email: 'sid@craftworks.in',
      pipeline_id: 'demo-pipe-sales',
      stage_id: 'proposal',
      template_name: 'Proposal Follow-up',
      subject: 'Proposal Summary — Craftworks India',
      body: '<p>Hi Siddharth,</p><p>Sharing the updated annual rollout proposal for Craftworks India. Let us know once your team finishes reviewing.</p><p>Regards,<br/>Acme Team</p>',
      status: 'sent',
      is_automated: false,
      created_at: hrsAgo(4)
    }
  ];

  const waTemplates = [
    {
      name: 'welcome_intro',
      status: 'APPROVED',
      bodyText: 'Hi {{1}}, thanks for reaching out to Acme! When is a good time for a quick walkthrough?'
    },
    {
      name: 'proposal_followup',
      status: 'APPROVED',
      bodyText: 'Hi {{1}}, checking in on the proposal we shared earlier.'
    }
  ];

  const leadById = new Map(leads.map((l) => [l.id, l]));
  const toDateKey = (iso) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const makeFollowUp = (id, leadId, title, dueDate, status = 'pending') => {
    const lead = leadById.get(leadId) || null;
    return {
      id,
      company_id: 'demo-acme',
      lead_id: leadId,
      lead_name: lead?.name || 'Contact',
      lead,
      title,
      due_date: dueDate,
      status,
      completed: status === 'completed',
      assigned_to: selfName
    };
  };

  const followUps = [
    makeFollowUp('demo-fu-1', 'demo-lead-3', 'Send team permissions summary', daysFromNow(-1, 15), 'pending'),
    makeFollowUp('demo-fu-2', 'demo-lead-1', 'Call Ananya about 15-seat rollout', daysFromNow(0, 15), 'pending'),
    makeFollowUp('demo-fu-3', 'demo-lead-2', 'Confirm demo link with Vikram', daysFromNow(0, 16), 'pending'),
    makeFollowUp('demo-fu-4', 'demo-lead-14', 'Intro qualification call completed', daysFromNow(0, 10), 'completed'),
    makeFollowUp('demo-fu-5', 'demo-lead-5', 'Share WhatsApp API checklist', daysFromNow(1, 11), 'pending'),
    makeFollowUp('demo-fu-6', 'demo-lead-6', 'Proposal sign-off call', daysFromNow(2, 14), 'pending'),
    makeFollowUp('demo-fu-7', 'demo-lead-7', 'Kickoff onboarding call', daysFromNow(3, 10), 'pending')
  ];

  const toNoonIso = (dateKey) => {
    const [y, m, d] = String(dateKey).split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0).toISOString();
  };

  const makeTodo = (id, title, dueKey, stageId, priority, createdAt, completedAt = null) => ({
    id,
    company_id: 'demo-acme',
    user_id: selfId,
    title,
    description: '',
    stageId,
    priority,
    dueDate: toNoonIso(dueKey),
    due_date: dueKey,
    completed: stageId === 'done',
    completedAt: stageId === 'done' ? completedAt || hrsAgo(2) : null,
    createdAt,
    created_at: createdAt,
    createdBy: selfName,
    sortOrder: 0,
    listId: null,
    leadId: null,
    leadName: ''
  });

  const todos = [
    makeTodo('demo-todo-1', 'Review Q4 Meta Lead Ad CPL', toDateKey(daysAgo(1)), 'todo', 'high', daysAgo(2)),
    makeTodo('demo-todo-2', 'Prepare weekly pipeline review', toDateKey(daysFromNow(1, 11)), 'todo', 'medium', hrsAgo(1)),
    makeTodo('demo-todo-3', 'Send revised proposal to Craftworks', todayDateStr, 'working', 'urgent', hrsAgo(3)),
    makeTodo('demo-todo-4', 'Update Q4 onboarding checklist', todayDateStr, 'working', 'medium', hrsAgo(4)),
    makeTodo('demo-todo-5', 'Share welcome WhatsApp template with team', todayDateStr, 'done', 'low', hrsAgo(5), hrsAgo(2))
  ];

  const settingsDemo = {
    profile: {
      name: selfName,
      email: selfEmail,
      personal_email: '',
      phone: '+91 98201 55410',
      personal_phone: '',
      job_title: 'Sales Manager',
      timezone: 'Asia/Kolkata',
      date_of_birth: '',
      blood_group: '',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
      bio: 'Managing inbound sales, pipeline conversion, and customer onboarding at Acme.',
      avatar_url: ''
    },
    messageTemplates: [
      {
        id: 'demo-tpl-1',
        channel: 'whatsapp',
        name: 'Intro & Pricing Deck',
        subject: '',
        body: 'Hi {{name}}, thanks for reaching out to Acme! Sharing our quick pricing overview—let me know when is a good time for a 10-min walkthrough.'
      },
      {
        id: 'demo-tpl-2',
        channel: 'whatsapp',
        name: 'Callback Reminder',
        subject: '',
        body: "Hi {{name}}, checking in before our scheduled call today. Reply here if you'd like to adjust the time."
      },
      {
        id: 'demo-tpl-3',
        channel: 'email',
        name: 'Welcome Brochure',
        subject: 'Acme CRM — Overview for {{name}}',
        body: 'Hi {{name}},\n\nGreat speaking with you today. Please find our rollout overview and next steps below.\n\nBest,\nAcme Team'
      }
    ],
    workReport: {
      reportType: 'daily_basic',
      meta: {
        value: 'daily_basic',
        label: 'Daily Basic Report',
        title: 'DAILY WORK REPORT',
        granularity: 'daily',
        mode: 'basic'
      },
      dateStr: todayDateStr,
      periodLabel: todayDateStr,
      startDate: todayDateStr,
      endDate: todayDateStr,
      startIso: daysAgo(1),
      endIso: new Date(now).toISOString(),
      timeZone: 'Asia/Kolkata',
      snapshotMode: 'live',
      snapshotDate: todayDateStr,
      isAdmin: true,
      scopeAll: true,
      targetUser: null,
      preparedFor: selfName,
      scopeLabel: 'Workspace-wide',
      teamMembers: usersList,
      stageNameMap: {
        new: 'New Leads',
        contacted: 'Contacted',
        qualified: 'Qualified',
        proposal: 'Proposal Sent',
        won: 'Won',
        lost: 'Lost'
      },
      totalLeads: leads.length,
      newLeadsToday: 4,
      newLeadsCount: 4,
      activitiesCount: activities.length,
      completedToday: 1,
      completedCount: 1,
      overdueCount: 1,
      dueTodayCount: 2,
      dueInRangeCount: 3,
      untouchedCount: 1,
      stageChangesCount: 5,
      wonLeadsCount: 2,
      lostLeadsCount: 1,
      pipelineBreakdowns: [
        {
          id: 'demo-pipe-sales',
          name: 'Sales Pipeline',
          total: 14,
          stages: [
            ['New Leads', 3],
            ['Contacted', 3],
            ['Qualified', 3],
            ['Proposal Sent', 2],
            ['Won', 2],
            ['Lost', 1]
          ]
        },
        {
          id: 'demo-pipe-enterprise',
          name: 'Enterprise Partnerships',
          total: 2,
          stages: [
            ['Inbound', 1],
            ['Discovery', 1]
          ]
        }
      ],
      activityBreakdown: [
        ['stage_change', 5],
        ['lead_created', 4]
      ],
      newLeadsList: leads.slice(0, 4).map((l) => ({
        id: l.id,
        name: l.name,
        phone: l.phone,
        email: l.email,
        stage: l.stage,
        source: l.source,
        assignedTo: l.assigned_to,
        createdAt: l.created_at
      })),
      activitiesList: activities.map((a) => ({
        id: a.id,
        leadName: a.lead_name,
        type: 'stage_change',
        description: `Moved to ${a.to_stage}`,
        createdAt: a.created_at,
        userName: a.assigned_to
      })),
      completedFollowUps: [
        {
          id: 'demo-fu-4',
          leadName: 'Aditya Kulkarni',
          title: 'Intro qualification call completed',
          dueDate: daysFromNow(0, 10),
          completedAt: hrsAgo(1)
        }
      ],
      pendingFollowUps: [
        {
          id: 'demo-fu-1',
          leadName: 'Sneha Chatterjee',
          title: 'Send team permissions summary',
          dueDate: daysFromNow(-1, 15),
          status: 'overdue'
        },
        {
          id: 'demo-fu-2',
          leadName: 'Ananya Deshmukh',
          title: 'Call Ananya about 15-seat rollout',
          dueDate: daysFromNow(0, 15),
          status: 'due'
        }
      ],
      priorityFollowUps: [
        {
          id: 'demo-fu-1',
          leadName: 'Sneha Chatterjee',
          title: 'Send team permissions summary',
          dueDate: daysFromNow(-1, 15),
          status: 'overdue'
        },
        {
          id: 'demo-fu-2',
          leadName: 'Ananya Deshmukh',
          title: 'Call Ananya about 15-seat rollout',
          dueDate: daysFromNow(0, 15),
          status: 'due'
        }
      ],
      followUps: [],
      dailyBreakdown: [],
      teamPerformance: []
    },
    recycleBinItems: [
      {
        id: 'demo-rb-1',
        entity_type: 'lead',
        title: 'Raghavendra Kulkarni',
        subtitle: '+91 98210 11842 · raghav@kulkarnigroup.in',
        pipeline_name: 'Sales Pipeline',
        stage_label: 'Contacted',
        deleted_by_name: selfName,
        deleted_at: daysAgo(2),
        expires_at: daysFromNow(28, 12),
        assigned_to: selfName,
        related_payload: [{ id: 'demo-rel-fu-1' }]
      },
      {
        id: 'demo-rb-2',
        entity_type: 'follow_up',
        title: 'Follow up on trial feedback',
        subtitle: 'Devansh Patel · +91 98250 33194',
        pipeline_name: 'Sales Pipeline',
        stage_label: 'Pending',
        deleted_by_name: 'Aarav Mehta',
        deleted_at: daysAgo(5),
        expires_at: daysFromNow(25, 12),
        assigned_to: 'Aarav Mehta',
        related_payload: []
      }
    ]
  };

  const adminDemo = {
    users: [
      {
        id: selfId,
        company_id: 'demo-acme',
        name: selfName,
        email: selfEmail,
        role: currentUser?.role || 'admin',
        has_password: true,
        can_manage_billing: true,
        incentive_rate_percent: 5,
        created_at: daysAgo(45)
      },
      {
        id: 'demo-user-1',
        company_id: 'demo-acme',
        name: 'Aarav Mehta',
        email: 'aarav@acme.com',
        role: 'member',
        has_password: true,
        incentive_rate_percent: 5,
        created_at: daysAgo(30)
      },
      {
        id: 'demo-user-2',
        company_id: 'demo-acme',
        name: 'Priya Nair',
        email: 'priya@acme.com',
        role: 'member',
        has_password: true,
        incentive_rate_percent: 5,
        created_at: daysAgo(21)
      },
      {
        id: 'demo-user-3',
        company_id: 'demo-acme',
        name: 'Rohan Kulkarni',
        email: 'rohan@acme.com',
        role: 'member',
        has_password: true,
        incentive_rate_percent: 4,
        created_at: daysAgo(12)
      }
    ],
    csvPreview: {
      fileName: 'acme_q4_prospects.csv',
      headers: ['Full Name', 'Phone Number', 'Work Email', 'City', 'Company'],
      rows: [
        { 'Full Name': 'Riya Deshpande', 'Phone Number': '+91 98201 33411', 'Work Email': 'riya@horizonfit.in', City: 'Pune', Company: 'Horizon Fit' },
        { 'Full Name': 'Varun Nair', 'Phone Number': '+91 98450 91204', 'Work Email': 'varun@northpeak.co', City: 'Bengaluru', Company: 'NorthPeak' },
        { 'Full Name': 'Tanya Khanna', 'Phone Number': '+91 98111 77420', 'Work Email': 'tanya@velvetdecor.in', City: 'Delhi', Company: 'Velvet Decor' },
        { 'Full Name': 'Omkar Patil', 'Phone Number': '+91 98220 66510', 'Work Email': 'omkar@craftlab.in', City: 'Mumbai', Company: 'CraftLab' }
      ],
      mapping: {
        name: 'Full Name',
        phone: 'Phone Number',
        email: 'Work Email',
        city: 'City'
      }
    },
    metaConfig: {
      app_id: 'demo_meta_app',
      app_secret: '',
      access_token: 'EAADemoTokenPreview1234',
      user_access_token: 'EAADemoUserTokenPreview1234',
      verify_token: 'demo_verify',
      ad_account_id: 'act_demo_acme',
      lead_form_ids: 'demo_form_1, demo_form_2',
      page_id: '109823412000',
      is_connected: true,
      connected_page_name: 'Acme Marketing Page',
      connected_account_name: 'Acme Growth Ads',
      dataset_id: '884920112233',
      capi_enabled: true,
      test_event_code: ''
    },
    connectedForms: [
      {
        id: 'demo-cf-1',
        company_id: 'demo-acme',
        form_id: 'demo_form_1',
        form_name: 'Q4 Growth Lead Form',
        page_id: '109823412000',
        page_name: 'Acme Marketing Page',
        pipeline_id: 'demo-pipe-sales',
        is_active: true,
        leads_count: 112,
        created_at: daysAgo(20)
      },
      {
        id: 'demo-cf-2',
        company_id: 'demo-acme',
        form_id: 'demo_form_2',
        form_name: 'Instagram Lead Ad',
        page_id: '109823412000',
        page_name: 'Acme Marketing Page',
        pipeline_id: 'demo-pipe-sales',
        is_active: true,
        leads_count: 64,
        created_at: daysAgo(9)
      }
    ],
    whatsappConfig: {
      is_connected: true,
      account_name: 'Acme Support',
      display_number: '+91 98201 00100',
      phone_id: 'demo_wa_phone_1',
      waba_id: 'demo_waba_1',
      token: 'EAADemoWaToken1234',
      templates: waTemplates
    },
    emailConfig: {
      provider: 'resend',
      api_key: 're_demo_acme_9912',
      from_name: 'Acme Team',
      from_email: 'hello@acme.com',
      reply_to: 'sales@acme.com',
      is_connected: true
    },
    emailTemplates: [
      {
        id: 'demo-em-tpl-1',
        name: 'Welcome Brochure',
        subject: 'Acme CRM — Overview for {{name}}',
        body_html: '<p>Hi {{name}},</p><p>Thanks for connecting with Acme! Sharing our quick rollout overview below.</p><p>Best,<br/>Acme Team</p>',
        body: 'Hi {{name}},\n\nThanks for connecting with Acme! Sharing our quick rollout overview below.\n\nBest,\nAcme Team'
      },
      {
        id: 'demo-em-tpl-2',
        name: 'Proposal Follow-up',
        subject: 'Checking in on your Acme proposal',
        body_html: '<p>Hi {{name}},</p><p>Just checking in on the proposal we shared. Reply anytime if you have questions.</p>',
        body: 'Hi {{name}},\n\nJust checking in on the proposal we shared. Reply anytime if you have questions.'
      }
    ],
    backups: [
      {
        id: 'demo-bkp-1',
        backup_name: 'Daily Auto-Backup',
        backup_type: 'auto',
        created_by: 'System',
        created_at: hrsAgo(6),
        file_size_bytes: 184320,
        record_counts: { leads: 16, follow_ups: 7, pipelines: 2, users: 4 }
      },
      {
        id: 'demo-bkp-2',
        backup_name: 'Pre-Q4 Manual Snapshot',
        backup_type: 'manual',
        created_by: selfName,
        created_at: daysAgo(3),
        file_size_bytes: 162800,
        record_counts: { leads: 14, follow_ups: 5, pipelines: 2, users: 4 }
      }
    ]
  };

  const billingDemo = {
    company: {
      id: 'demo-acme',
      name: 'Acme',
      slug: 'acme-demo',
      subscription_status: 'active',
      price_per_seat_inr: 999,
      current_period_end: daysFromNow(24, 12),
      razorpay_subscription_id: 'sub_demo_acme_01',
      is_billing_exempt: false
    },
    activeUsersCount: 4,
    teamMembers: adminDemo.users,
    transactions: [
      {
        id: 'demo-tx-1',
        created_at: daysAgo(6),
        transaction_type: 'monthly_renewal',
        seats_delta: 4,
        amount_inr: 3996,
        status: 'paid',
        razorpay_payment_id: 'pay_DemoAcme9421'
      },
      {
        id: 'demo-tx-2',
        created_at: daysAgo(36),
        transaction_type: 'initial_activation',
        seats_delta: 4,
        amount_inr: 3996,
        status: 'paid',
        razorpay_payment_id: 'pay_DemoAcme8104'
      }
    ]
  };

  return {
    company,
    pipelinesList,
    usersList,
    leads,
    deals,
    activities,
    adBudget,
    waMessages,
    emailLogs,
    waTemplates,
    waReadMap: {},
    followUps,
    todos,
    settingsDemo,
    adminDemo,
    billingDemo
  };
}
