import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  countLabel,
  describeActivity,
  formatActivityType,
  formatDateTime,
  formatTime
} from '../lib/reportFormat';

// A4 page at 96dpi: 794 x 1123 px. The page has a 1px border and 40px/20px
// padding, so the printable content box is 712px wide and 1023px tall.
const PAGE_CONTENT_H = 1023;
const PAGE_SAFETY = 14;
const PAGE_CAP = PAGE_CONTENT_H - PAGE_SAFETY;
const BLOCK_GAP = 22;
const LEAD_GROUP_GAP = 16;
const PIPELINE_GAP = 14;

function ReportSection({ title, children }) {
  return (
    <section className="report-section">
      <h3 className="report-section-title">{title}</h3>
      {children}
    </section>
  );
}

function StatusBadge({ tone, children }) {
  return <span className={`report-badge is-${tone}`}>{children}</span>;
}

function renderPipelineCard(pl) {
  return (
    <div key={String(pl.id)} className="report-pipeline-card" data-pipeline-card={String(pl.id)}>
      <div className="report-pipeline-card-head">
        <span className="report-pipeline-card-name">{pl.name}</span>
        <span className="report-pipeline-card-total">{pl.total}</span>
      </div>
      <div className="report-pipeline-card-body">
        {pl.stages.length === 0 ? (
          <div className="report-pipeline-empty">No leads in this pipeline.</div>
        ) : (
          pl.stages.map(([stageName, count]) => (
            <div key={stageName} className="report-pipeline-stage-row">
              <span className="report-pipeline-stage-name">{stageName}</span>
              <span className="report-pipeline-stage-count">{count}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function renderTableBlock(block, rows, continued) {
  const title = continued ? `${block.title} (continued)` : block.title;
  return (
    <ReportSection title={title}>
      <div className="report-section-body">
        {rows.length === 0 ? (
          <div className="report-empty">{block.emptyText}</div>
        ) : (
          <div className="report-table-wrap">
            <table className="report-doc-table">
              <thead>
                <tr>
                  {block.headers.map((h) => (
                    <th
                      key={h.key}
                      className={h.key === 'srNo' ? 'is-sr-no' : undefined}
                      style={h.align === 'right' ? { textAlign: 'right' } : undefined}
                    >
                      {h.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <React.Fragment key={row.key}>{row.nodes}</React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ReportSection>
  );
}

function renderLeadGroupsBlock(block, groupChunks, continued) {
  const title = continued ? `${block.title} (continued)` : block.title;
  return (
    <ReportSection title={title}>
      <div className="report-section-body">
        {groupChunks.length === 0 ? (
          <div className="report-empty">{block.emptyText}</div>
        ) : (
          <div className="report-lead-groups">
            {groupChunks.map((chunk) => (
              <div
                key={chunk.group.key}
                className={`report-lead-group${chunk.continued ? ' is-continued' : ''}`}
                data-lead-group={chunk.group.key}
              >
                {!chunk.continued && (
                  <div className="report-lead-group-title">
                    <span>{chunk.group.pipelineName}</span>
                    <span className="report-lead-group-count">{chunk.group.totalCount}</span>
                  </div>
                )}
                <div className="report-table-wrap">
                  <table className="report-doc-table report-lead-table">
                    <colgroup>
                      {block.scopeAll ? (
                        <>
                          <col style={{ width: '5%' }} />
                          <col style={{ width: '20%' }} />
                          <col style={{ width: '29%' }} />
                          <col style={{ width: '17%' }} />
                          <col style={{ width: '15%' }} />
                          <col style={{ width: '14%' }} />
                        </>
                      ) : (
                        <>
                          <col style={{ width: '6%' }} />
                          <col style={{ width: '24%' }} />
                          <col style={{ width: '35%' }} />
                          <col style={{ width: '19%' }} />
                          <col style={{ width: '16%' }} />
                        </>
                      )}
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="is-sr-no">#</th>
                        <th>Lead</th>
                        <th>Contact</th>
                        <th>Stage</th>
                        {block.scopeAll && <th>Assigned To</th>}
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chunk.leads.map((item) => (
                        <React.Fragment key={item.key}>{item.node}</React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ReportSection>
  );
}

function renderPipelinesFull(block) {
  return (
    <ReportSection title={block.title}>
      <div className="report-pipeline-masonry">{block.cards.map((card) => card.node)}</div>
    </ReportSection>
  );
}

function renderPipelinesChunk(block, columns, continued) {
  const title = continued ? `${block.title} (continued)` : block.title;
  return (
    <ReportSection title={title}>
      <div className="report-pipeline-columns">
        {columns.map((col, idx) => (
          <div key={idx} className="report-pipeline-col">
            {col.map((card) => card.node)}
          </div>
        ))}
      </div>
    </ReportSection>
  );
}

function renderFullBlock(block) {
  if (block.kind === 'atomic') return block.node;
  if (block.kind === 'table') return renderTableBlock(block, block.rows, false);
  if (block.kind === 'leadGroups') {
    return renderLeadGroupsBlock(
      block,
      block.groups.map((group) => ({ group, leads: group.leads, continued: false })),
      false
    );
  }
  if (block.kind === 'pipelines') return renderPipelinesFull(block);
  return null;
}

function renderPageItem(item) {
  if (item.type === 'node') return item.node;
  if (item.type === 'tableChunk') return renderTableBlock(item.block, item.rows, item.continued);
  if (item.type === 'leadGroupsChunk') return renderLeadGroupsBlock(item.block, item.groups, item.continued);
  if (item.type === 'pipelinesChunk') return renderPipelinesChunk(item.block, item.columns, item.continued);
  return null;
}

function buildReportModel(report, userId) {
  const meta = report.meta;
  const isPerformanceReport = meta.mode === 'performance';
  const showDetailedLists = meta.mode === 'detailed' || (meta.mode === 'performance' && !report.scopeAll);
  const isDailyReport = meta.granularity === 'daily';

  const performanceRows = isPerformanceReport
    ? report.scopeAll
      ? report.teamPerformance
      : report.teamPerformance.filter((row) => String(row.id) === String(report.targetUser?.id))
    : [];

  const newLeadsByPipeline = (() => {
    if (!report.newLeadsList?.length) return [];
    const groups = new Map();
    for (const lead of report.newLeadsList) {
      const key = lead.pipelineName || 'Unassigned pipeline';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(lead);
    }
    return Array.from(groups.entries())
      .map(([pipelineName, leads]) => ({ pipelineName, leads }))
      .sort((a, b) => b.leads.length - a.leads.length || a.pipelineName.localeCompare(b.pipelineName));
  })();

  const summaryText = (() => {
    if (meta.mode === 'performance') {
      const rows = performanceRows;
      const totalActivities = rows.reduce((sum, r) => sum + r.activities, 0);
      const totalNewLeads = rows.reduce((sum, r) => sum + r.newLeads, 0);
      const totalCompleted = rows.reduce((sum, r) => sum + r.completedFollowUps, 0);
      const top = rows[0];
      const topText = top && top.activities > 0
        ? ` Top activity volume: ${top.name} (${countLabel(top.activities, 'interaction', 'interactions')}).`
        : '';
      return `${countLabel(totalNewLeads, 'new lead', 'new leads')} added, ${countLabel(totalActivities, 'interaction', 'interactions')} logged, and ${countLabel(totalCompleted, 'follow-up', 'follow-ups')} completed across ${countLabel(rows.length, 'team member', 'team members')}.${topText}`;
    }
    return `${countLabel(report.newLeadsCount, 'new lead', 'new leads')} added, ${countLabel(report.activitiesCount, 'interaction', 'interactions')} logged, ${countLabel(report.completedCount, 'follow-up', 'follow-ups')} completed, and ${countLabel(report.overdueCount, 'overdue follow-up', 'overdue follow-ups')} across ${countLabel(report.totalLeads, 'active lead', 'active leads')}.`;
  })();

  const focusText = (() => {
    if (report.overdueCount > 0) {
      return `Prioritize ${countLabel(report.overdueCount, 'overdue follow-up', 'overdue follow-ups')} first${report.untouchedCount > 0 ? ` and reach out to ${countLabel(report.untouchedCount, 'untouched lead', 'untouched leads')} waiting over 24h` : ''}.`;
    }
    if (report.untouchedCount > 0) {
      return `Follow up with ${countLabel(report.untouchedCount, 'untouched lead', 'untouched leads')} waiting over 24h to keep response times fast.`;
    }
    return 'Pipeline is up to date. Focus on advancing active prospects to the next stage.';
  })();

  const focusTitle = meta.granularity === 'daily'
    ? 'Next-Day Focus'
    : meta.granularity === 'weekly'
      ? 'Next-Week Focus'
      : 'Next-Month Focus';

  const reportForText = report.scopeAll
    ? 'Workspace — All team members'
    : String(report.targetUser?.id) === String(userId)
      ? `${report.targetUser?.name || report.preparedFor} — Personal`
      : `${report.targetUser?.name || 'Employee'} — ${report.targetUser?.role === 'admin' ? 'Admin' : 'Employee'}`;

  const isCurrentFallback = report.snapshotMode === 'current_fallback';
  const isHistoricalSnapshot = report.snapshotMode === 'snapshot' && Boolean(report.snapshotDate);
  const pipelineSectionTitle = isHistoricalSnapshot
    ? `Pipeline Breakdown (As of ${report.snapshotDate})`
    : isCurrentFallback
      ? 'Pipeline Breakdown (Current Snapshot)'
      : 'Pipeline Breakdown';

  const metricItems = [
    { label: 'New Leads', value: report.newLeadsCount },
    { label: 'Activities', value: report.activitiesCount },
    { label: 'Completed', value: report.completedCount },
    { label: isCurrentFallback ? 'Overdue (Now)' : 'Overdue', value: report.overdueCount, danger: report.overdueCount > 0 },
    { label: isCurrentFallback ? 'Total Leads (Now)' : 'Total Leads', value: report.totalLeads },
    { label: isCurrentFallback ? 'Untouched >24h (Now)' : 'Untouched >24h', value: report.untouchedCount },
    { label: 'Due in Period', value: report.dueInRangeCount },
    { label: 'Stage Moves', value: report.stageChangesCount }
  ];

  const blocks = [];

  blocks.push({
    key: 'title',
    kind: 'atomic',
    node: <h2 className="report-doc-title">{meta.title}</h2>
  });

  blocks.push({
    key: 'meta',
    kind: 'atomic',
    node: (
      <div className="report-meta-grid">
        {[
          ['REPORT FOR', reportForText],
          ['PERIOD', report.periodLabel],
          ['DATE RANGE', report.startDate === report.endDate ? report.startDate : `${report.startDate} → ${report.endDate}`],
          ['ACTIVITIES IN PERIOD', report.activitiesCount]
        ].map(([key, value]) => (
          <div key={key} className="report-meta-cell">
            <strong>{key} :</strong> <span>{value}</span>
          </div>
        ))}
      </div>
    )
  });

  blocks.push({
    key: 'summary',
    kind: 'atomic',
    node: (
      <ReportSection title="Executive Summary">
        <div className="report-section-body is-padded">{summaryText}</div>
      </ReportSection>
    )
  });

  blocks.push({
    key: 'metrics',
    kind: 'atomic',
    node: (
      <ReportSection title="Key Metrics">
        <div className="report-metrics-grid">
          {metricItems.map((m) => (
            <div key={m.label} className="report-metric-cell">
              <div className={`report-metric-value ${m.danger ? 'is-danger' : ''}`}>{m.value}</div>
              <div className="report-metric-label">{m.label}</div>
            </div>
          ))}
        </div>
      </ReportSection>
    )
  });

  if (isPerformanceReport && performanceRows.length > 0) {
    blocks.push({
      key: 'performance',
      kind: 'table',
      title: report.scopeAll ? 'Team Performance' : 'Employee Performance',
      emptyText: 'No employee performance data for this period.',
      headers: [
        { key: 'srNo', label: '#' },
        { key: 'employee', label: 'Employee' },
        { key: 'active', label: 'Active Leads', align: 'right' },
        { key: 'new', label: 'New Leads', align: 'right' },
        { key: 'activities', label: 'Activities', align: 'right' },
        { key: 'moves', label: 'Stage Moves', align: 'right' },
        { key: 'completed', label: 'Completed', align: 'right' },
        { key: 'due', label: 'Due', align: 'right' },
        { key: 'overdue', label: 'Overdue', align: 'right' },
        { key: 'untouched', label: 'Untouched', align: 'right' },
        { key: 'won', label: 'Won', align: 'right' },
        { key: 'lost', label: 'Lost', align: 'right' },
        { key: 'completion', label: 'Completion', align: 'right' }
      ],
      rows: performanceRows.map((row, idx) => ({
        key: String(row.id),
        nodes: (
          <tr data-row-group={String(row.id)}>
            <td className="is-sr-no">{idx + 1}</td>
            <td>
              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{row.name}</div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{row.role === 'admin' ? 'Admin' : 'Member'}</div>
            </td>
            <td className="is-num">{row.activeLeads}</td>
            <td className="is-num">{row.newLeads}</td>
            <td className="is-num">{row.activities}</td>
            <td className="is-num">{row.stageChanges}</td>
            <td className="is-num">{row.completedFollowUps}</td>
            <td className="is-num">{row.dueFollowUps}</td>
            <td className="is-num" style={row.overdueFollowUps > 0 ? { color: 'var(--status-danger-text)' } : undefined}>
              {row.overdueFollowUps}
            </td>
            <td className="is-num" style={row.untouchedLeads > 0 ? { color: 'var(--status-warning-text-muted)' } : undefined}>
              {row.untouchedLeads}
            </td>
            <td className="is-num">{row.wonLeads}</td>
            <td className="is-num">{row.lostLeads}</td>
            <td className="is-num">{row.completionRate}%</td>
          </tr>
        )
      }))
    });
  }

  if (report.pipelineBreakdowns.length === 0) {
    blocks.push({
      key: 'pipelines',
      kind: 'atomic',
      node: (
        <ReportSection title={pipelineSectionTitle}>
          <div className="report-section-body is-padded-sm">No active pipelines allocated.</div>
        </ReportSection>
      )
    });
  } else {
    blocks.push({
      key: 'pipelines',
      kind: 'pipelines',
      title: pipelineSectionTitle,
      cards: report.pipelineBreakdowns.map((pl) => ({
        key: String(pl.id),
        node: renderPipelineCard(pl)
      }))
    });
  }

  blocks.push({
    key: 'activityBreakdown',
    kind: 'table',
    title: 'Activity Breakdown',
    emptyText: 'No activities logged in this period.',
    headers: [
      { key: 'srNo', label: '#' },
      { key: 'type', label: 'Activity Type' },
      { key: 'count', label: 'Count', align: 'right' }
    ],
    rows: report.activityBreakdown.map((item, idx) => ({
      key: `${item.type}-${idx}`,
      nodes: (
        <tr data-row-group={`${item.type}-${idx}`}>
          <td className="is-sr-no">{idx + 1}</td>
          <td>{formatActivityType(item.type)}</td>
          <td className="is-num">{item.count}</td>
        </tr>
      )
    }))
  });

  blocks.push({
    key: 'priorityFollowUps',
    kind: 'table',
    title: 'Priority Follow-ups',
    emptyText: 'No overdue or due follow-ups in this period.',
    headers: [
      { key: 'srNo', label: '#' },
      { key: 'lead', label: 'Lead' },
      { key: 'due', label: 'Due' },
      { key: 'status', label: 'Status', align: 'right' }
    ],
    rows: report.priorityFollowUps.slice(0, meta.mode === 'basic' ? 8 : 25).map((f, idx) => ({
      key: String(f.id),
      nodes: (
        <>
          <tr className="report-followup-main-row" data-row-group={String(f.id)}>
            <td className="is-sr-no">{idx + 1}</td>
            <td style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>{f.leadName}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(f.dueDate, report.timeZone)}</td>
            <td style={{ textAlign: 'right' }}>
              {f.status === 'overdue' ? (
                <StatusBadge tone="overdue">Overdue</StatusBadge>
              ) : (
                <StatusBadge tone="pending">Pending</StatusBadge>
              )}
            </td>
          </tr>
          <tr className="report-followup-task-row" data-row-group={String(f.id)}>
            <td className="is-sr-no" />
            <td colSpan={3}>{f.title}</td>
          </tr>
        </>
      )
    }))
  });

  if (showDetailedLists && report.dailyBreakdown.length > 0) {
    blocks.push({
      key: 'dailyBreakdown',
      kind: 'table',
      title: 'Daily Breakdown',
      emptyText: '',
      headers: [
        { key: 'srNo', label: '#' },
        { key: 'date', label: 'Date' },
        { key: 'newLeads', label: 'New Leads', align: 'right' },
        { key: 'activities', label: 'Activities', align: 'right' },
        { key: 'completed', label: 'Completed Follow-ups', align: 'right' }
      ],
      rows: report.dailyBreakdown.map((day, idx) => ({
        key: day.date,
        nodes: (
          <tr data-row-group={day.date}>
            <td className="is-sr-no">{idx + 1}</td>
            <td style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>{day.date}</td>
            <td className="is-num">{day.newLeads}</td>
            <td className="is-num">{day.activities}</td>
            <td className="is-num">{day.completedFollowUps}</td>
          </tr>
        )
      }))
    });
  }

  if (showDetailedLists) {
    if (newLeadsByPipeline.length === 0) {
      blocks.push({
        key: 'newLeads',
        kind: 'atomic',
        node: (
          <ReportSection title="New Leads in Period">
            <div className="report-section-body">
              <div className="report-empty">No new leads added in this period.</div>
            </div>
          </ReportSection>
        )
      });
    } else {
      blocks.push({
        key: 'newLeads',
        kind: 'leadGroups',
        title: 'New Leads in Period',
        emptyText: 'No new leads added in this period.',
        scopeAll: report.scopeAll,
        groups: newLeadsByPipeline.map((group) => ({
          key: group.pipelineName,
          pipelineName: group.pipelineName,
          totalCount: countLabel(group.leads.length, 'lead', 'leads'),
          leads: group.leads.map((lead, idx) => {
            const rowKey = `${group.pipelineName}-${lead.id}`;
            return {
              key: rowKey,
              node: (
                <tr data-row-group={rowKey}>
                  <td className="is-sr-no">{idx + 1}</td>
                  <td style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>{lead.name}</td>
                  <td>
                    <div className="report-contact-line">{lead.phone || '—'}</div>
                    <div className="report-contact-line">{lead.email || '—'}</div>
                  </td>
                  <td>{lead.stageLabel || '—'}</td>
                  {report.scopeAll && <td>{lead.assignedTo}</td>}
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {isDailyReport ? (
                      formatTime(lead.createdAt, report.timeZone)
                    ) : (() => {
                      const parts = formatDateTime(lead.createdAt, report.timeZone).split(/,\s*/);
                      return parts.length >= 2 ? (
                        <>
                          <div className="report-contact-line">{parts[0]}</div>
                          <div className="report-contact-line" style={{ color: 'var(--ink-muted)' }}>{parts.slice(1).join(', ')}</div>
                        </>
                      ) : (
                        parts[0]
                      );
                    })()}
                  </td>
                </tr>
              )
            };
          })
        }))
      });
    }

    blocks.push({
      key: 'activityLog',
      kind: 'table',
      title: 'Activity Log',
      emptyText: 'No activities logged in this period.',
      headers: [
        { key: 'srNo', label: '#' },
        { key: 'time', label: isDailyReport ? 'Time' : 'Date / Time' },
        ...(report.scopeAll ? [{ key: 'user', label: 'User' }] : []),
        { key: 'activity', label: 'Activity' },
        { key: 'lead', label: 'Lead' },
        { key: 'details', label: 'Details' }
      ],
      rows: report.activitiesList.map((activity, idx) => ({
        key: String(activity.id),
        nodes: (
          <tr data-row-group={String(activity.id)}>
            <td className="is-sr-no">{idx + 1}</td>
            <td style={{ whiteSpace: 'nowrap' }}>
              {isDailyReport
                ? formatTime(activity.createdAt, report.timeZone)
                : formatDateTime(activity.createdAt, report.timeZone)}
            </td>
            {report.scopeAll && <td>{activity.userName}</td>}
            <td>{formatActivityType(activity.type)}</td>
            <td style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>{activity.leadName}</td>
            <td>{describeActivity(activity)}</td>
          </tr>
        )
      }))
    });

    blocks.push({
      key: 'completedFollowUps',
      kind: 'table',
      title: 'Completed Follow-ups',
      emptyText: 'No follow-ups completed in this period.',
      headers: [
        { key: 'srNo', label: '#' },
        { key: 'lead', label: 'Lead' },
        { key: 'task', label: 'Task' },
        { key: 'completed', label: 'Completed' },
        ...(report.scopeAll ? [{ key: 'by', label: 'By' }] : [])
      ],
      rows: report.completedFollowUps.map((f, idx) => ({
        key: String(f.id),
        nodes: (
          <tr data-row-group={String(f.id)}>
            <td className="is-sr-no">{idx + 1}</td>
            <td style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>{f.leadName}</td>
            <td>{f.title}</td>
            <td>{formatDateTime(f.completedAt, report.timeZone)}</td>
            {report.scopeAll && <td>{f.createdBy}</td>}
          </tr>
        )
      }))
    });

    blocks.push({
      key: 'pendingFollowUps',
      kind: 'table',
      title: 'Pending & Overdue Follow-ups',
      emptyText: 'No pending or overdue follow-ups.',
      headers: [
        { key: 'srNo', label: '#' },
        { key: 'lead', label: 'Lead' },
        { key: 'due', label: 'Due' },
        { key: 'status', label: 'Status', align: 'right' }
      ],
      rows: report.pendingFollowUps.map((f, idx) => ({
        key: String(f.id),
        nodes: (
          <>
            <tr className="report-followup-main-row" data-row-group={String(f.id)}>
              <td className="is-sr-no">{idx + 1}</td>
              <td style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>{f.leadName}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(f.dueDate, report.timeZone)}</td>
              <td style={{ textAlign: 'right' }}>
                {f.status === 'overdue' ? (
                  <StatusBadge tone="overdue">Overdue</StatusBadge>
                ) : (
                  <StatusBadge tone="pending">Pending</StatusBadge>
                )}
              </td>
            </tr>
            <tr className="report-followup-task-row" data-row-group={String(f.id)}>
              <td className="is-sr-no" />
              <td colSpan={3}>{f.title}</td>
            </tr>
          </>
        )
      }))
    });
  }

  blocks.push({
    key: 'focus',
    kind: 'atomic',
    node: (
      <ReportSection title={focusTitle}>
        <div className="report-section-body is-padded">{focusText}</div>
      </ReportSection>
    )
  });

  return blocks;
}

function measureBlocks(blocks, root) {
  const result = {};
  for (const block of blocks) {
    const wrapper = root.querySelector(`[data-measure-block="${block.key}"]`);
    if (!wrapper) {
      result[block.key] = { height: 0 };
      continue;
    }
    const first = wrapper.firstElementChild;
    const height = first ? first.getBoundingClientRect().height : 0;

    if (block.kind === 'table') {
      const rowMap = new Map();
      wrapper.querySelectorAll('tr[data-row-group]').forEach((tr) => {
        const key = tr.getAttribute('data-row-group');
        rowMap.set(key, (rowMap.get(key) || 0) + tr.getBoundingClientRect().height);
      });
      const rows = block.rows.map((rowGroup) => ({
        ...rowGroup,
        height: rowMap.get(rowGroup.key) || 0
      }));
      const rowsHeight = rows.reduce((sum, row) => sum + row.height, 0);
      result[block.key] = {
        height,
        overhead: Math.max(0, height - rowsHeight),
        rows
      };
    } else if (block.kind === 'leadGroups') {
      const groupEls = Array.from(wrapper.querySelectorAll('[data-lead-group]'));
      let totalGroupHeight = 0;
      const groups = block.groups.map((group, idx) => {
        const el = groupEls.find((node) => node.getAttribute('data-lead-group') === group.key) || groupEls[idx];
        if (!el) return { key: group.key, group, overhead: 0, rows: [] };
        const groupHeight = el.getBoundingClientRect().height;
        totalGroupHeight += groupHeight;
        const rowHeights = new Map();
        el.querySelectorAll('tr[data-row-group]').forEach((tr) => {
          const key = tr.getAttribute('data-row-group');
          rowHeights.set(key, (rowHeights.get(key) || 0) + tr.getBoundingClientRect().height);
        });
        const rows = group.leads.map((lead) => ({
          ...lead,
          height: rowHeights.get(lead.key) || 0
        }));
        const rowsHeight = rows.reduce((sum, row) => sum + row.height, 0);
        const titleEl = el.querySelector('.report-lead-group-title');
        const titleHeight = titleEl ? titleEl.getBoundingClientRect().height : 0;
        return {
          key: group.key,
          group,
          overhead: Math.max(0, groupHeight - rowsHeight),
          titleHeight,
          rows
        };
      });
      const gaps = Math.max(0, groups.length - 1) * LEAD_GROUP_GAP;
      result[block.key] = {
        height,
        overhead: Math.max(0, height - totalGroupHeight - gaps),
        groups,
        hasRows: groups.some((group) => group.rows.length > 0)
      };
    } else if (block.kind === 'pipelines') {
      const masonry = wrapper.querySelector('.report-pipeline-masonry');
      const masonryHeight = masonry ? masonry.getBoundingClientRect().height : 0;
      const cardHeights = new Map();
      wrapper.querySelectorAll('[data-pipeline-card]').forEach((el) => {
        cardHeights.set(el.getAttribute('data-pipeline-card'), el.getBoundingClientRect().height);
      });
      const cards = block.cards.map((card) => ({
        ...card,
        height: cardHeights.get(card.key) || 0
      }));
      result[block.key] = {
        height,
        overhead: Math.max(0, height - masonryHeight),
        cards
      };
    } else {
      result[block.key] = { height };
    }
  }
  return result;
}

function paginateBlocks(blocks, measurement) {
  const pages = [{ items: [] }];
  let pageIdx = 0;
  let pageHeight = 0;

  const currentItems = () => pages[pageIdx].items;
  const newPage = () => {
    pages.push({ items: [] });
    pageIdx += 1;
    pageHeight = 0;
  };
  const gapForNewItem = () => (currentItems().length > 0 ? BLOCK_GAP : 0);

  const placeAtomic = (node, key, height) => {
    let gap = gapForNewItem();
    if (currentItems().length > 0 && pageHeight + gap + height > PAGE_CAP) {
      newPage();
      gap = 0;
    }
    currentItems().push({ type: 'node', key, node });
    pageHeight += gap + height;
  };

  for (const block of blocks) {
    const m = measurement[block.key] || { height: 0 };

    if (block.kind === 'atomic') {
      placeAtomic(block.node, block.key, m.height);
      continue;
    }

    if (block.kind === 'table') {
      if (!m.rows || m.rows.length === 0) {
        placeAtomic(renderTableBlock(block, [], false), block.key, m.height);
        continue;
      }
      let idx = 0;
      let chunkIdx = 0;
      while (idx < m.rows.length) {
        let gap = gapForNewItem();
        if (currentItems().length > 0 && pageHeight + gap + m.overhead + m.rows[idx].height > PAGE_CAP) {
          newPage();
          gap = 0;
        }
        const available = PAGE_CAP - pageHeight - gap;
        let used = m.overhead;
        const chunk = [];
        while (idx < m.rows.length) {
          const rowHeight = m.rows[idx].height;
          if (chunk.length > 0 && used + rowHeight > available) break;
          chunk.push(m.rows[idx]);
          used += rowHeight;
          idx += 1;
        }
        currentItems().push({
          type: 'tableChunk',
          key: `${block.key}-${chunkIdx}`,
          block,
          rows: chunk,
          continued: chunkIdx > 0
        });
        pageHeight += gap + used;
        chunkIdx += 1;
        if (idx < m.rows.length) newPage();
      }
      continue;
    }

    if (block.kind === 'leadGroups') {
      if (!m.groups || m.groups.length === 0 || !m.hasRows) {
        placeAtomic(renderLeadGroupsBlock(block, [], false), block.key, m.height);
        continue;
      }

      let gi = 0;
      let ri = 0;
      let chunkCount = 0;
      let item = null;
      let entry = null;

      const startChunk = () => {
        const gap = gapForNewItem();
        const it = {
          type: 'leadGroupsChunk',
          key: `${block.key}-${chunkCount}`,
          block,
          groups: [],
          continued: chunkCount > 0,
          height: m.overhead
        };
        currentItems().push(it);
        pageHeight += gap + m.overhead;
        item = it;
        entry = null;
        chunkCount += 1;
      };

      while (gi < m.groups.length) {
        const mg = m.groups[gi];
        if (!mg.rows || mg.rows.length === 0) {
          gi += 1;
          continue;
        }
        const rowObj = mg.rows[ri];
        // Continuation groups omit the pipeline title, so don't reserve space
        // for it when measuring rows that start mid-group on a new page.
        const groupOverhead = Math.max(
          0,
          mg.overhead - (ri > 0 ? mg.titleHeight || 0 : 0)
        );

        if (!item) {
          const gap = gapForNewItem();
          const minNeeded = gap + m.overhead + groupOverhead + rowObj.height;
          if (currentItems().length > 0 && pageHeight + minNeeded > PAGE_CAP) newPage();
          startChunk();
        }

        let needNewGroup = !entry || entry.groupKey !== mg.key;
        let extra = needNewGroup
          ? (item.groups.length > 0 ? LEAD_GROUP_GAP : 0) + groupOverhead + rowObj.height
          : rowObj.height;

        if (pageHeight + extra > PAGE_CAP && item.groups.length > 0) {
          newPage();
          startChunk();
          needNewGroup = true;
          extra = (item.groups.length > 0 ? LEAD_GROUP_GAP : 0) + groupOverhead + rowObj.height;
        }

        if (needNewGroup) {
          const extraOverhead = (item.groups.length > 0 ? LEAD_GROUP_GAP : 0) + groupOverhead;
          entry = {
            groupKey: mg.key,
            group: mg.group,
            leads: [],
            continued: ri > 0
          };
          item.groups.push(entry);
          item.height += extraOverhead;
          pageHeight += extraOverhead;
        }

        entry.leads.push(rowObj);
        item.height += rowObj.height;
        pageHeight += rowObj.height;
        ri += 1;
        if (ri >= mg.rows.length) {
          gi += 1;
          ri = 0;
          entry = null;
        }
      }
      continue;
    }

    if (block.kind === 'pipelines') {
      if (!m.cards || m.cards.length === 0) {
        placeAtomic(renderPipelinesFull(block), block.key, m.height);
        continue;
      }

      let ci = 0;
      let chunkCount = 0;
      let item = null;
      let colHeights = [0, 0];

      const startChunk = () => {
        const gap = gapForNewItem();
        const it = {
          type: 'pipelinesChunk',
          key: `${block.key}-${chunkCount}`,
          block,
          columns: [[], []],
          continued: chunkCount > 0,
          height: m.overhead
        };
        currentItems().push(it);
        pageHeight += gap + m.overhead;
        item = it;
        colHeights = [0, 0];
        chunkCount += 1;
      };

      while (ci < m.cards.length) {
        const card = m.cards[ci];
        if (!item) {
          const gap = gapForNewItem();
          if (currentItems().length > 0 && pageHeight + gap + m.overhead + card.height > PAGE_CAP) {
            newPage();
          }
          startChunk();
        }

        const col = colHeights[0] <= colHeights[1] ? 0 : 1;
        const addedHeight = (colHeights[col] > 0 ? PIPELINE_GAP : 0) + card.height;
        const nextColHeights = [...colHeights];
        nextColHeights[col] += addedHeight;
        const nextItemHeight = m.overhead + Math.max(nextColHeights[0], nextColHeights[1]);
        const delta = nextItemHeight - item.height;

        if (pageHeight + delta > PAGE_CAP && (colHeights[0] > 0 || colHeights[1] > 0)) {
          newPage();
          startChunk();
          continue;
        }

        item.columns[col].push(card);
        colHeights = nextColHeights;
        item.height = nextItemHeight;
        pageHeight += delta;
        ci += 1;
      }
    }
  }

  return pages;
}

export default function WorkReportDocument({ report, userId }) {
  const blocks = useMemo(() => buildReportModel(report, userId), [report, userId]);
  const measureRef = useRef(null);
  const pagesWrapRef = useRef(null);
  const pageRefs = useRef([]);
  const thumbNavRef = useRef(null);
  const thumbRefs = useRef([]);
  const [pages, setPages] = useState([]);
  const [activePage, setActivePage] = useState(0);
  const [fontTick, setFontTick] = useState(0);
  const [mobileScale, setMobileScale] = useState(1);

  useEffect(() => {
    const el = pagesWrapRef.current;
    if (!el) return;
    const recalc = () => {
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 900;
      if (!isMobile) {
        setMobileScale(1);
        return;
      }
      const w = el.clientWidth;
      if (w > 0 && w < 794) {
        setMobileScale(w / 794);
      } else {
        setMobileScale(1);
      }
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
  }, [pages.length]);

  useEffect(() => {
    let mounted = true;
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (mounted) setFontTick((tick) => tick + 1);
      });
    }
    return () => {
      mounted = false;
    };
  }, []);

  useLayoutEffect(() => {
    const root = measureRef.current;
    if (!root) return;
    const measurement = measureBlocks(blocks, root);
    setPages(paginateBlocks(blocks, measurement));
  }, [blocks, fontTick]);

  useEffect(() => {
    if (!pages.length) return;
    pageRefs.current.length = pages.length;
    const elements = pageRefs.current.filter(Boolean);
    if (!elements.length) return;
    let frame = null;

    const getVisibleBounds = () => {
      let top = 0;
      let bottom = typeof window !== 'undefined' ? window.innerHeight : 800;
      let node = elements[0]?.parentElement;
      while (node && node !== document.body && node !== document.documentElement) {
        const style = window.getComputedStyle(node);
        const oy = style.overflowY;
        if (oy === 'auto' || oy === 'scroll' || oy === 'hidden' || oy === 'clip') {
          const r = node.getBoundingClientRect();
          if (r.height > 0) {
            top = Math.max(top, r.top);
            bottom = Math.min(bottom, r.bottom);
          }
        }
        node = node.parentElement;
      }
      if (bottom <= top) {
        top = 0;
        bottom = window.innerHeight;
      }
      return { top, bottom };
    };

    const updateActivePage = () => {
      const bounds = getVisibleBounds();
      const focalY = bounds.top + Math.min(180, (bounds.bottom - bounds.top) * 0.35);
      let bestIdx = 0;
      let bestOverlap = -1;
      let bestDist = Infinity;

      elements.forEach((el, idx) => {
        const rect = el.getBoundingClientRect();
        const overlap = Math.max(0, Math.min(rect.bottom, bounds.bottom) - Math.max(rect.top, bounds.top));
        const dist = (rect.top <= focalY && rect.bottom >= focalY)
          ? 0
          : Math.min(Math.abs(rect.top - focalY), Math.abs(rect.bottom - focalY));

        if (
          overlap > bestOverlap + 2 ||
          (Math.abs(overlap - bestOverlap) <= 2 && dist < bestDist)
        ) {
          bestOverlap = overlap;
          bestDist = dist;
          bestIdx = idx;
        }
      });

      setActivePage((prev) => (prev === bestIdx ? prev : bestIdx));
    };

    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        updateActivePage();
      });
    };

    updateActivePage();
    // Capture scroll events across any scrollable ancestor (.admin-view-container,
    // .settings-content-pane, .dashboard-main-section, or document/window).
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [pages, mobileScale]);

  // Keep the active preview visible inside the preview panel. The preview
  // panel scrolls independently, so scrolling it never moves the report.
  useLayoutEffect(() => {
    const nav = thumbNavRef.current;
    const activeThumb = thumbRefs.current[activePage];
    if (!nav || !activeThumb) return;

    const recalc = () => {
      const navHeight = nav.clientHeight;
      const thumbHeight = activeThumb.offsetHeight;
      const thumbTop = activeThumb.offsetTop;
      const maxScroll = Math.max(0, nav.scrollHeight - navHeight);
      const centered = thumbTop - (navHeight - thumbHeight) / 2;
      const nextTop = Math.max(0, Math.min(maxScroll, centered));
      nav.scrollTo({ top: nextTop, behavior: 'smooth' });
    };

    recalc();
    window.addEventListener('resize', recalc);
    return () => window.removeEventListener('resize', recalc);
  }, [activePage, pages]);

  const scrollToPage = (index) => {
    setActivePage(index);
    pageRefs.current[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const totalPages = pages.length;
  const renderPageItems = (page) => page.items.map((item, itemIndex) => (
    <React.Fragment key={`${item.key}-${itemIndex}`}>
      {renderPageItem(item)}
    </React.Fragment>
  ));
  const footerText = (pageIndex) => `${report.meta.title} - Page ${pageIndex + 1} of ${totalPages}`;

  return (
    <>
      <div ref={measureRef} className="report-measure-root" aria-hidden="true">
        {blocks.map((block) => (
          <div key={block.key} data-measure-block={block.key} className="report-measure-block">
            {renderFullBlock(block)}
          </div>
        ))}
      </div>

      {totalPages > 0 && (
        <div className="report-workspace">
          <div className="report-pages" ref={pagesWrapRef}>
            {pages.map((page, pageIndex) => {
              const pageNode = (
                <article
                  className={`report-page${mobileScale === 1 && pageIndex < 7 ? ' is-reveal' : ''}`}
                  style={mobileScale === 1 ? { '--reveal-index': Math.min(pageIndex, 7) } : undefined}
                  ref={mobileScale === 1 ? (el) => { pageRefs.current[pageIndex] = el; } : undefined}
                >
                  <div className="report-page-content">{renderPageItems(page)}</div>
                  <div className="report-page-footer">
                    <span>{footerText(pageIndex)}</span>
                  </div>
                </article>
              );

              if (mobileScale < 1) {
                return (
                  <div
                    key={pageIndex}
                    className="report-page-scale-slot"
                    style={{ width: '100%', height: `${Math.round(1123 * mobileScale)}px` }}
                    ref={(el) => {
                      pageRefs.current[pageIndex] = el;
                    }}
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
                      {pageNode}
                    </div>
                  </div>
                );
              }

              return <React.Fragment key={pageIndex}>{pageNode}</React.Fragment>;
            })}
          </div>

          {totalPages > 1 && typeof document !== 'undefined' && createPortal(
            <nav className="report-mobile-page-rail" aria-label="Scroll pages">
              {pages.map((_, pageIndex) => (
                <button
                  key={pageIndex}
                  type="button"
                  className={`report-mobile-page-pip ${activePage === pageIndex ? 'is-active' : ''}`}
                  onClick={() => scrollToPage(pageIndex)}
                  aria-label={`Jump to page ${pageIndex + 1} of ${totalPages}`}
                >
                  {pageIndex + 1}
                </button>
              ))}
            </nav>,
            document.body
          )}

          <aside className="report-page-nav" aria-label="Report pages" ref={thumbNavRef}>
            <div className="report-page-nav-track">
              {pages.map((page, pageIndex) => (
                <div
                  key={pageIndex}
                  ref={(el) => {
                    thumbRefs.current[pageIndex] = el;
                  }}
                  className={`report-thumb${activePage === pageIndex ? ' is-active' : ''}${pageIndex < 8 ? ' is-reveal' : ''}`}
                  style={{ '--reveal-index': Math.min(pageIndex, 7) }}
                  role="button"
                  tabIndex={0}
                  onClick={() => scrollToPage(pageIndex)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      scrollToPage(pageIndex);
                    }
                  }}
                  aria-label={`Go to page ${pageIndex + 1}`}
                >
                  <div className="report-thumb-frame">
                    <div className="report-thumb-page">
                      <div className="report-page">
                        <div className="report-page-content">{renderPageItems(page)}</div>
                        <div className="report-page-footer">
                          <span>{footerText(pageIndex)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <span className="report-thumb-label">Page {pageIndex + 1}</span>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
