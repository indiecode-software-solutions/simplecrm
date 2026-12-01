import {
  Workflow,
  ClipboardCheck,
  ClipboardList,
  Ticket,
  Store,
  QrCode,
  GraduationCap,
  Megaphone,
  Sparkles
} from 'lucide-react';
import OperationsPlaceholderView from './OperationsPlaceholderView';
import OperationsOverviewView from './OperationsOverviewView';
import ChecklistsTasksView from './ChecklistsTasksView';
import AuditsComplianceView from './AuditsComplianceView';
import IssuesTicketsView from './IssuesTicketsView';
import VisualMerchandisingView from './VisualMerchandisingView';
import AssetManagementView from './AssetManagementView';
import FrontlineTrainingView from './FrontlineTrainingView';
import BroadcastsCommunicationsView from './BroadcastsCommunicationsView';
import AiInsightsView from './AiInsightsView';

export const OPERATIONS_SUBTABS = [
  { id: 'overview', label: 'Overview', icon: Workflow, badge: 'Hub' },
  { id: 'checklists', label: 'Checklists & Tasks', icon: ClipboardCheck, badge: 'Core' },
  { id: 'audits', label: 'Audits & Compliance', icon: ClipboardList, badge: 'Core' },
  { id: 'issues', label: 'Issues & Tickets', icon: Ticket, badge: 'Core' },
  { id: 'merchandising', label: 'Visual Merchandising', icon: Store, badge: 'Retail' },
  { id: 'assets', label: 'Asset Management', icon: QrCode, badge: 'Ops' },
  { id: 'training', label: 'Frontline Training', icon: GraduationCap, badge: 'People' },
  { id: 'broadcasts', label: 'Broadcasts', icon: Megaphone, badge: 'Comms' },
  { id: 'ai-insights', label: 'AI Insights', icon: Sparkles, badge: 'AI' }
];

export default function OperationsRootView({ subTab = 'overview', onNavigate }) {
  const currentSubTab = subTab || 'overview';

  return (
    <div className="settings-workspace-layout operations-workspace-layout">
      {/* Secondary Operations Sub-navigation inside Operations Workspace */}
      <aside className="settings-subnav-pane operations-subnav-pane" aria-label="Operations Navigation">
        <ul className="settings-subnav-list operations-subnav-list">
          {OPERATIONS_SUBTABS.map((sub) => {
            const SubIcon = sub.icon;
            const isActive = currentSubTab === sub.id;
            return (
              <li key={sub.id}>
                <button
                  type="button"
                  className={`settings-subnav-btn operations-subnav-btn ${isActive ? 'active' : ''}`}
                  onClick={() => onNavigate && onNavigate(sub.id)}
                  title={sub.label}
                >
                  <SubIcon size={19} strokeWidth={1.75} />
                  <span className="operations-subnav-btn-label">{sub.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Main Operations Content Pane */}
      <div key={currentSubTab} className="settings-content-pane tab-pane-animated operations-content-pane">
        {currentSubTab === 'overview' ? (
          <OperationsOverviewView onNavigate={(targetId) => onNavigate && onNavigate(targetId)} />
        ) : currentSubTab === 'checklists' ? (
          <ChecklistsTasksView />
        ) : currentSubTab === 'audits' ? (
          <AuditsComplianceView />
        ) : currentSubTab === 'issues' ? (
          <IssuesTicketsView />
        ) : currentSubTab === 'merchandising' ? (
          <VisualMerchandisingView />
        ) : currentSubTab === 'assets' ? (
          <AssetManagementView />
        ) : currentSubTab === 'training' ? (
          <FrontlineTrainingView />
        ) : currentSubTab === 'broadcasts' ? (
          <BroadcastsCommunicationsView />
        ) : currentSubTab === 'ai-insights' ? (
          <AiInsightsView />
        ) : (
          <OperationsPlaceholderView
            tab={currentSubTab}
            onNavigate={(targetId) => onNavigate && onNavigate(targetId)}
          />
        )}
      </div>
    </div>
  );
}
