import { ReactNode, useEffect } from 'react';
import { Role } from '../api/types';
import { WorkspaceSection } from '../ui/Shell';
import { Messages } from '../ui/i18n';
import { AlertBanner, Card } from '../ui/primitives';
import { CompanySettings } from './CompanySettings';
import { Organization } from './Organization';
import { People } from './People';
import { HrController } from './useHr';

export interface WorkspaceProps {
  messages: Messages;
  role: Role;
  section: WorkspaceSection;
  hr: HrController;
  isOnline: boolean;
  onSelectSection: (section: WorkspaceSection) => void;
  legacyAttendancePanel: ReactNode;
}

export function Workspace({
  messages,
  role,
  section,
  hr,
  isOnline,
  onSelectSection,
  legacyAttendancePanel,
}: WorkspaceProps) {
  const locked = !isOnline || hr.connectivityLocked;

  // Load real authorized summary totals on overview when online and unlocked.
  useEffect(() => {
    if (section !== 'overview' || locked) return;
    if (!hr.company) void hr.loadCompany();
    if (!hr.branches) void hr.loadBranches({ page: 1, pageSize: 25 });
    if (!hr.departments) void hr.loadDepartments({ page: 1, pageSize: 25 });
    if (!hr.employees) void hr.loadEmployees({ page: 1, pageSize: 25 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, locked]);

  async function handleReconnect() {
    const ok = await hr.reconnectAndVerify();
    if (ok) {
      void hr.loadCompany();
      if (section === 'overview') {
        void hr.loadBranches({ page: 1, pageSize: 25 });
        void hr.loadDepartments({ page: 1, pageSize: 25 });
        void hr.loadEmployees({ page: 1, pageSize: 25 });
      }
    }
  }

  return (
    <>
      {locked && (
        <AlertBanner
          variant="warn"
          title={messages.hrOfflineBannerTitle}
          action={
            <button
              type="button"
              className="btn btn-primary"
              disabled={!isOnline || hr.reconnecting}
              onClick={() => void handleReconnect()}
            >
              {hr.reconnecting ? messages.hrReconnectVerifying : messages.hrReconnectVerifyBtn}
            </button>
          }
        >
          {messages.hrOfflineBannerBody}
        </AlertBanner>
      )}

      {section === 'overview' && (
        <>
          <Card title={messages.overviewTitle} fullWidth>
            <p className="muted">{messages.overviewSubtitle}</p>

            <div className="metrics-grid">
              <div className="metric-box">
                <span className="label">{messages.overviewCompanyMetric}</span>
                <span className="value">
                  {locked
                    ? messages.overviewNotLoaded
                    : (hr.company?.displayName ?? messages.overviewNotLoaded)}
                </span>
              </div>
              <div className="metric-box">
                <span className="label">{messages.overviewPeopleMetric}</span>
                <span className="value">
                  {locked || hr.employees == null ? '—' : hr.employees.total}
                </span>
              </div>
              <div className="metric-box">
                <span className="label">{messages.overviewBranchesMetric}</span>
                <span className="value">
                  {locked || hr.branches == null ? '—' : hr.branches.total}
                </span>
              </div>
              <div className="metric-box">
                <span className="label">{messages.overviewDepartmentsMetric}</span>
                <span className="value">
                  {locked || hr.departments == null ? '—' : hr.departments.total}
                </span>
              </div>
            </div>

            <div className="btn-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onSelectSection('people')}
              >
                {messages.navPeople}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onSelectSection('organization')}
              >
                {messages.navOrganization}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onSelectSection('company')}
              >
                {messages.navCompany}
              </button>
            </div>

            <p className="field-hint">{messages.overviewSyntheticNote}</p>
          </Card>

          {legacyAttendancePanel}
        </>
      )}

      {section === 'people' && (
        <People messages={messages} role={role} hr={hr} isOnline={isOnline} />
      )}

      {section === 'organization' && (
        <Organization messages={messages} role={role} hr={hr} isOnline={isOnline} />
      )}

      {section === 'attendance' && legacyAttendancePanel}

      {section === 'company' && (
        <CompanySettings messages={messages} role={role} hr={hr} isOnline={isOnline} />
      )}
    </>
  );
}
