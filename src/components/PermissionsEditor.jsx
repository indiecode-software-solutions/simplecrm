import { useEffect, useRef, useState } from 'react';
import { isReducedMotionActive } from '../lib/motionSettings';
import {
  UserCheck,
  GitFork,
  LayoutDashboard,
  BarChart3,
  CalendarClock,
  FileChartPie,
  Shield,
  Check,
  ChevronDown,
  MessageSquare,
  UserCog,
  Award,
  CreditCard
} from 'lucide-react';
import { normalizePermissions } from '../lib/permissions';
import CustomSelect from './common/CustomSelect';

function PermCheck({ label, checked, onChange, disabled = false, className = '', compact = false }) {
  return (
    <label
      className={`perm-check ${checked ? 'is-checked' : ''} ${disabled ? 'is-disabled' : ''} ${compact ? 'perm-check-compact' : ''} ${className}`.trim()}
    >
      <input
        type="checkbox"
        className="perm-check-input"
        checked={Boolean(checked)}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
      />
      <span className="perm-check-box" aria-hidden="true">
        <Check size={10} strokeWidth={2.4} />
      </span>
      <span className="perm-check-label">{label}</span>
    </label>
  );
}

function PermissionActionsDropdown({ items = [], disabled = false, className = '' }) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapRef = useRef(null);
  const enabledItems = items.filter((item) => !item.disabled);
  const selectedCount = enabledItems.filter((item) => item.checked).length;
  const totalCount = enabledItems.length;
  const summary = totalCount === 0
    ? 'No permissions'
    : selectedCount === 0
      ? 'No access'
      : `${selectedCount} of ${totalCount} selected`;

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutsideClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setIsOpen(false);
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div ref={wrapRef} className={`perm-actions-dropdown ${isOpen ? 'is-open' : ''} ${className}`.trim()}>
      <button
        type="button"
        className={`perm-actions-trigger ${isOpen ? 'active' : ''} ${disabled ? 'disabled' : ''}`}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={isOpen}
      >
        <span className="perm-actions-trigger-label">{summary}</span>
        <ChevronDown size={14} strokeWidth={1.8} className={`perm-actions-trigger-chevron ${isOpen ? 'open' : ''}`} />
      </button>

      {isOpen && (
        <div className="perm-actions-menu" role="menu" aria-label="Permissions">
          {items.map((item) => (
            <PermCheck
              key={item.key}
              label={item.label}
              checked={item.checked}
              disabled={Boolean(item.disabled)}
              title={item.title}
              className={item.className || ''}
              compact
              onChange={(next) => {
                if (item.onChange) item.onChange(next);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const LEADS_SCOPE_OPTIONS = [
  { value: 'assigned', label: 'Only Assigned' },
  { value: 'all', label: 'All Leads' }
];

const MESSAGES_SCOPE_OPTIONS = [
  { value: 'assigned', label: 'Only Assigned' },
  { value: 'all', label: 'All Contacts' }
];

const DASHBOARD_SCOPE_OPTIONS = [
  { value: 'assigned', label: 'Only Assigned' },
  { value: 'all', label: 'Company-wide' }
];

const ANALYTICS_SCOPE_OPTIONS = [
  { value: 'assigned', label: 'Only Assigned' },
  { value: 'all', label: 'Company-wide' }
];

const FOLLOWUPS_SCOPE_OPTIONS = [
  { value: 'self', label: 'Only Self' },
  { value: 'all', label: 'All Follow-ups' }
];

const WORK_REPORTS_SCOPE_OPTIONS = [
  { value: 'self', label: 'Only Self' },
  { value: 'all', label: 'All Team Members' }
];

export default function PermissionsEditor({
  permissions,
  onChange,
  role = 'member',
  canGrantBilling = true,
  isBillingOwner = false,
  isLastBillingManager = false,
  showRoleRow = false,
  roleValue,
  roleOptions = [],
  onRoleChange,
  isRoleLocked = false,
  roleLockReason = '',
  showSalesRepRow = false,
  salesRepValue = false,
  onSalesRepChange
}) {
  const isAdmin = role === 'admin';
  const perms = normalizePermissions({ role, permissions });
  const [rowsExpandedSettled, setRowsExpandedSettled] = useState(!isAdmin);
  const [billingExpandedSettled, setBillingExpandedSettled] = useState(isAdmin);
  const [prevIsAdmin, setPrevIsAdmin] = useState(isAdmin);

  if (prevIsAdmin !== isAdmin) {
    setPrevIsAdmin(isAdmin);
    const prefersReducedMotion = isReducedMotionActive();
    setRowsExpandedSettled(!isAdmin && Boolean(prefersReducedMotion));
    setBillingExpandedSettled(isAdmin && Boolean(prefersReducedMotion));
  }

  const clipRowsOverflow = !rowsExpandedSettled;
  const clipBillingOverflow = !billingExpandedSettled;

  const handleRowsTransitionEnd = (e) => {
    if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows' && !isAdmin) {
      setRowsExpandedSettled(true);
    }
  };

  const handleBillingTransitionEnd = (e) => {
    if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows' && isAdmin) {
      setBillingExpandedSettled(true);
    }
  };

  const updateSection = (section, updates) => {
    if (isAdmin && !(section === 'analytics' && 'include_in_leaderboard' in updates)) return;
    onChange({
      ...perms,
      [section]: {
        ...perms[section],
        ...updates
      }
    });
  };

  const updateAdminField = (field, value) => {
    if (field === 'manage_billing') {
      if (!canGrantBilling || isBillingOwner || (isLastBillingManager && !value)) return;
    } else if (isAdmin) {
      return;
    }
    onChange({
      ...perms,
      admin: {
        ...perms.admin,
        [field]: value
      }
    });
  };

  return (
    <div className="perm-matrix-container">
      <div className={`perm-sections-stack ${isAdmin ? 'is-admin-collapsed' : ''} ${!showSalesRepRow ? 'no-sales-rep' : ''}`}>
        {showRoleRow && (
          <div className="perm-section-row perm-role-row">
            <div className="perm-col-module">
              <UserCog size={15} strokeWidth={1.8} className="perm-section-icon" />
              <span className="perm-section-name">Role</span>
            </div>
            <div className="perm-col-scope perm-scope-empty">
              <span className="perm-scope-na">—</span>
            </div>
            <div className="perm-col-actions">
              <div
                className="perm-role-tooltip-wrap"
                data-tooltip={isRoleLocked ? roleLockReason : undefined}
                data-tooltip-pos={isRoleLocked ? 'right-edge' : undefined}
              >
                <CustomSelect
                  value={roleValue || role || 'member'}
                  onChange={(val) => !isRoleLocked && onRoleChange && onRoleChange(val)}
                  options={roleOptions}
                  disabled={isRoleLocked}
                  className="admin-scope-select perm-role-select perm-always-enabled"
                />
              </div>
            </div>
          </div>
        )}

        <div
          className={`perm-collapsible-rows ${isAdmin ? 'is-collapsed' : ''} ${clipRowsOverflow ? 'clip-overflow' : ''}`}
          aria-hidden={isAdmin}
          inert={isAdmin}
          onTransitionEnd={handleRowsTransitionEnd}
        >
          <div className="perm-collapsible-rows-inner">

        <div className="perm-section-row">
          <div className="perm-col-module">
            <UserCheck size={15} strokeWidth={1.8} className="perm-section-icon" />
            <span className="perm-section-name">Leads</span>
          </div>
          <div className="perm-col-scope">
            <CustomSelect
              value={perms.leads.scope}
              onChange={(val) => updateSection('leads', { scope: val })}
              options={LEADS_SCOPE_OPTIONS}
              disabled={isAdmin}
              className="admin-scope-select"
            />
          </div>
          <div className="perm-col-actions">
            <PermissionActionsDropdown
              disabled={isAdmin}
              items={[
                { key: 'view', label: 'View', checked: perms.leads.view, onChange: (v) => updateSection('leads', { view: v }) },
                { key: 'edit', label: 'Edit', checked: perms.leads.edit, onChange: (v) => updateSection('leads', { edit: v }) },
                { key: 'edit_closed_value', label: 'Edit Won Value', checked: Boolean(perms.leads.edit_closed_value), onChange: (v) => updateSection('leads', { edit_closed_value: v }) },
                { key: 'delete', label: 'Delete', checked: perms.leads.delete, onChange: (v) => updateSection('leads', { delete: v }) }
              ]}
            />
          </div>
        </div>

        <div className="perm-section-row">
          <div className="perm-col-module">
            <MessageSquare size={15} strokeWidth={1.8} className="perm-section-icon" />
            <span className="perm-section-name">Messages</span>
          </div>
          <div className="perm-col-scope">
            <CustomSelect
              value={perms.messages?.scope || 'assigned'}
              onChange={(val) => updateSection('messages', { scope: val })}
              options={MESSAGES_SCOPE_OPTIONS}
              disabled={isAdmin}
              className="admin-scope-select"
            />
          </div>
          <div className="perm-col-actions">
            <PermissionActionsDropdown
              disabled={isAdmin}
              items={[
                { key: 'view', label: 'View', checked: perms.messages?.view, onChange: (v) => updateSection('messages', { view: v }) }
              ]}
            />
          </div>
        </div>

        <div className="perm-section-row">
          <div className="perm-col-module">
            <GitFork size={15} strokeWidth={1.8} className="perm-section-icon" />
            <span className="perm-section-name">Pipelines</span>
          </div>
          <div className="perm-col-scope perm-scope-empty">
            <span className="perm-scope-na">—</span>
          </div>
          <div className="perm-col-actions">
            <PermissionActionsDropdown
              disabled={isAdmin}
              items={[
                { key: 'view', label: 'View', checked: perms.pipeline.view, onChange: (v) => updateSection('pipeline', { view: v }) },
                { key: 'edit', label: 'Edit', checked: perms.pipeline.edit, onChange: (v) => updateSection('pipeline', { edit: v }) },
                { key: 'delete', label: 'Delete', checked: perms.pipeline.delete, onChange: (v) => updateSection('pipeline', { delete: v }) }
              ]}
            />
          </div>
        </div>

        <div className="perm-section-row">
          <div className="perm-col-module">
            <LayoutDashboard size={15} strokeWidth={1.8} className="perm-section-icon" />
            <span className="perm-section-name">Dashboard</span>
          </div>
          <div className="perm-col-scope">
            <CustomSelect
              value={perms.dashboard.scope || 'assigned'}
              onChange={(val) => updateSection('dashboard', { scope: val })}
              options={DASHBOARD_SCOPE_OPTIONS}
              disabled={isAdmin}
              className="admin-scope-select"
            />
          </div>
          <div className="perm-col-actions">
            <PermissionActionsDropdown
              disabled={isAdmin}
              items={[
                { key: 'view', label: 'View', checked: perms.dashboard.view, onChange: (v) => updateSection('dashboard', { view: v }) },
                { key: 'deals', label: 'Deals', checked: perms.dashboard.view_deals !== false, onChange: (v) => updateSection('dashboard', { view_deals: v }) },
                { key: 'activity', label: 'Activity', checked: perms.dashboard.view_activity !== false, onChange: (v) => updateSection('dashboard', { view_activity: v }) }
              ]}
            />
          </div>
        </div>

        <div className="perm-section-row">
          <div className="perm-col-module">
            <BarChart3 size={15} strokeWidth={1.8} className="perm-section-icon" />
            <span className="perm-section-name">Analytics</span>
          </div>
          <div className="perm-col-scope">
            <CustomSelect
              value={perms.analytics?.scope || 'assigned'}
              onChange={(val) => updateSection('analytics', { scope: val })}
              options={ANALYTICS_SCOPE_OPTIONS}
              disabled={isAdmin}
              className="admin-scope-select"
            />
          </div>
          <div className="perm-col-actions">
            <PermissionActionsDropdown
              disabled={false}
              items={[
                { key: 'view', label: 'View', checked: perms.analytics?.view !== false, onChange: (v) => updateSection('analytics', { view: v }), disabled: isAdmin },
                { key: 'leaderboard', label: 'Leaderboard', checked: perms.analytics?.include_in_leaderboard, onChange: (v) => updateSection('analytics', { include_in_leaderboard: v }), className: 'perm-leaderboard-btn perm-always-enabled', title: 'Include in Sales Leaderboard, SLA metrics, and Team Allocation' }
              ]}
            />
          </div>
        </div>

        <div className="perm-section-row">
          <div className="perm-col-module">
            <CalendarClock size={15} strokeWidth={1.8} className="perm-section-icon" />
            <span className="perm-section-name">Follow-ups</span>
          </div>
          <div className="perm-col-scope">
            <CustomSelect
              value={perms.followups?.scope || 'self'}
              onChange={(val) => updateSection('followups', { scope: val })}
              options={FOLLOWUPS_SCOPE_OPTIONS}
              disabled={isAdmin}
              className="admin-scope-select"
            />
          </div>
          <div className="perm-col-actions">
            <PermissionActionsDropdown
              disabled={isAdmin}
              items={[
                { key: 'view', label: 'View', checked: perms.followups?.view !== false, onChange: (v) => updateSection('followups', { view: v }) },
                { key: 'delete', label: 'Delete', checked: perms.followups?.delete !== false, onChange: (v) => updateSection('followups', { delete: v }) }
              ]}
            />
          </div>
        </div>

        <div className="perm-section-row">
          <div className="perm-col-module">
            <FileChartPie size={15} strokeWidth={1.8} className="perm-section-icon" />
            <span className="perm-section-name">Work Reports</span>
          </div>
          <div className="perm-col-scope">
            <CustomSelect
              value={perms.work_reports?.scope || 'self'}
              onChange={(val) => updateSection('work_reports', { scope: val })}
              options={WORK_REPORTS_SCOPE_OPTIONS}
              disabled={isAdmin}
              className="admin-scope-select"
            />
          </div>
          <div className="perm-col-actions">
            <PermissionActionsDropdown
              disabled={isAdmin}
              items={[
                { key: 'view', label: 'View', checked: perms.work_reports?.view !== false, onChange: (v) => updateSection('work_reports', { view: v }) }
              ]}
            />
          </div>
        </div>

        <div className="perm-section-row">
          <div className="perm-col-module">
            <Shield size={15} strokeWidth={1.8} className="perm-section-icon" />
            <span className="perm-section-name">Admin</span>
          </div>
          <div className="perm-col-scope perm-scope-empty">
            <span className="perm-scope-na">—</span>
          </div>
          <div className="perm-col-actions">
            <PermissionActionsDropdown
              disabled={false}
              items={[
                { key: 'users', label: 'Users', checked: perms.admin.manage_users, onChange: (v) => updateAdminField('manage_users', v), disabled: isAdmin },
                { key: 'routing', label: 'Routing', checked: perms.admin.manage_routing, onChange: (v) => updateAdminField('manage_routing', v), disabled: isAdmin },
                { key: 'meta', label: 'Meta Ads', checked: perms.admin.manage_meta, onChange: (v) => updateAdminField('manage_meta', v), disabled: isAdmin },
                { key: 'ad_budget', label: 'Ad Budget', checked: perms.admin.view_ad_budget, onChange: (v) => updateAdminField('view_ad_budget', v), disabled: isAdmin, title: 'Allow viewing Meta ad budget and spend metrics' },
                { key: 'billing', label: 'Billing', checked: perms.admin.manage_billing, onChange: (v) => updateAdminField('manage_billing', v), disabled: !canGrantBilling || isBillingOwner || isLastBillingManager, className: 'perm-billing-btn perm-always-enabled', title: isBillingOwner ? 'Workspace owner always retains billing access' : isLastBillingManager ? 'At least one user in the workspace must retain billing access' : !canGrantBilling ? 'Only billing managers can grant or revoke billing access' : 'Allow managing workspace seats, Razorpay billing, and granting billing access' }
              ]}
            />
          </div>
        </div>

          </div>
        </div>

        <div
          className={`perm-admin-billing-collapse ${isAdmin ? 'is-open' : ''} ${clipBillingOverflow ? 'clip-overflow' : ''} ${!showSalesRepRow ? 'is-last-when-open' : ''}`}
          aria-hidden={!isAdmin}
          inert={!isAdmin}
          onTransitionEnd={handleBillingTransitionEnd}
        >
          <div className="perm-admin-billing-collapse-inner">
            <div className="perm-section-row perm-admin-billing-row">
              <div className="perm-col-module">
                <CreditCard size={15} strokeWidth={1.8} className="perm-section-icon" />
                <span className="perm-section-name">Billing</span>
              </div>
              <div className="perm-col-scope perm-scope-empty">
                <span className="perm-scope-na">—</span>
              </div>
              <div className="perm-col-actions">
                <PermissionActionsDropdown
                  disabled={false}
                  items={[
                    {
                      key: 'billing',
                      label: 'Manage billing',
                      checked: perms.admin.manage_billing,
                      onChange: (v) => updateAdminField('manage_billing', v),
                      disabled: !canGrantBilling || isBillingOwner || isLastBillingManager,
                      className: 'perm-billing-btn perm-always-enabled',
                      title: isBillingOwner
                        ? 'Workspace owner always retains billing access'
                        : isLastBillingManager
                          ? 'At least one user in the workspace must retain billing access'
                          : !canGrantBilling
                            ? 'Only billing managers can grant or revoke billing access'
                            : 'Allow managing workspace seats, Razorpay billing, and granting billing access'
                    }
                  ]}
                />
              </div>
            </div>
          </div>
        </div>

        {showSalesRepRow && (
          <div className="perm-section-row perm-sales-rep-row">
            <div className="perm-col-module">
              <Award size={15} strokeWidth={1.8} className="perm-section-icon" />
              <span className="perm-section-name">Sales representative</span>
            </div>
            <div className="perm-col-scope perm-scope-empty">
              <span className="perm-scope-na">—</span>
            </div>
            <div className="perm-col-actions">
              <PermissionActionsDropdown
                items={[
                  { key: 'included', label: 'Included', checked: salesRepValue, onChange: (v) => onSalesRepChange && onSalesRepChange(v), className: 'perm-always-enabled', title: 'Include in leaderboard, SLA metrics, team allocation, and default to own leads' }
                ]}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
