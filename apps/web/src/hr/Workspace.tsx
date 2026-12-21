import { ReactNode, useEffect } from 'react';
import { Role } from '../api/types';
import { WorkspaceSection } from '../ui/Shell';
import { Messages } from '../ui/i18n';
import { AlertBanner, Card } from '../ui/primitives';
import { CompanySettings } from './CompanySettings';
import { Organization } from './Organization';
import { People } from './People';
import { HrController, HrReconciledRecord } from './useHr';

export interface WorkspaceProps {
  messages: Messages;
  role: Role;
  section: WorkspaceSection;
  hr: HrController;
  isOnline: boolean;
  onSelectSection: (section: WorkspaceSection) => void;
  legacyAttendancePanel: ReactNode;
  pendingSyncCount: number;
}

function recordSummaryName(record: HrReconciledRecord): string {
  if ('name' in record) return record.name;
  return record.displayName;
}

export function Workspace({
  messages,
  role,
  section,
  hr,
  isOnline,
  onSelectSection,
  legacyAttendancePanel,
  pendingSyncCount,
}: WorkspaceProps) {
  const locked = !isOnline || hr.connectivityLocked;

  // Fetch independently scoped, unfiltered overview totals whenever entering Overview online.
  useEffect(() => {
    if (section !== 'overview' || locked) return;
    if (!hr.company) void hr.loadCompany();
    void hr.loadOverviewTotals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, locked]);

  async function handleReconnect() {
    const ok = await hr.reconnectAndVerify();
    if (ok) {
      void hr.loadCompany();
      if (section === 'overview') {
        void hr.loadOverviewTotals();
      }
    }
  }

  const pending = hr.pendingWrite;
  const showPendingBanner = pending !== null && pending.status !== 'in_flight';
  // Never render reconciled protected records while locked or offline.
  const visibleReconciled = !locked ? hr.reconciledRecord : null;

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

      {hr.sessionEndedWriteNotice && (
        <AlertBanner
          variant="warn"
          title={messages.hrUnknownOutcomeTitle}
          action={
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => hr.clearPendingWrite()}
            >
              {messages.hrCloseBtn}
            </button>
          }
        >
          {messages.hrOutcomeSessionEndedBody}
        </AlertBanner>
      )}

      {showPendingBanner && pending && (
        <AlertBanner
          variant="warn"
          title={
            !locked && pending.status === 'found' && visibleReconciled
              ? messages.hrOutcomeFoundTitle
              : messages.hrUnknownOutcomeTitle
          }
          action={
            <div className="btn-row">
              {(pending.status === 'unknown' || locked) && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!isOnline || hr.reconnecting}
                  onClick={() => void hr.verifyPendingWriteOutcome()}
                >
                  {messages.hrVerifyOutcomeBtn}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => hr.clearPendingWrite()}
              >
                {messages.hrStartFreshCreateBtn}
              </button>
            </div>
          }
        >
          {(pending.status === 'unknown' || locked) && (
            <>
              {messages.hrUnknownOutcomeBody}{' '}
              <span className="mono">
                ({pending.entityType}/{pending.action}: {pending.id})
              </span>
            </>
          )}
          {!locked && pending.status === 'found' && visibleReconciled && (
            <>
              {pending.action === 'update'
                ? messages.hrUpdateOutcomeFoundBody
                : messages.hrOutcomeFoundBody}{' '}
              <strong>{recordSummaryName(visibleReconciled)}</strong>{' '}
              <span className="mono">
                ({visibleReconciled.id} ·{' '}
                {pending.previousVersion !== undefined
                  ? `v${pending.previousVersion} → v${visibleReconciled.version}`
                  : `v${visibleReconciled.version}`}
                )
              </span>
            </>
          )}
          {!locked && pending.status === 'not_found' && (
            <>
              {messages.hrOutcomeNotFoundBody}{' '}
              <span className="mono">({pending.id})</span>
            </>
          )}
        </AlertBanner>
      )}

      {section === 'overview' && (
        <>
          <div className="dawam-overview-hero">
            <Card title={messages.overviewTitle} fullWidth>
              <p className="muted dawam-overview-company">
                <strong>{locked ? messages.overviewNotLoaded : (hr.company?.displayName ?? messages.overviewNotLoaded)}</strong>
                {' · '}{messages.overviewSubtitle}
              </p>

              <div className="metrics-grid">
                <div className="metric-box">
                  <span className="label">{messages.overviewPeopleMetric}</span>
                  <span className="value">
                    {locked || hr.overviewTotals.employeesTotal === null
                      ? '—'
                      : hr.overviewTotals.employeesTotal}
                  </span>
                </div>
                <div className="metric-box">
                  <span className="label">{messages.overviewBranchesMetric}</span>
                  <span className="value">
                    {locked || hr.overviewTotals.branchesTotal === null
                      ? '—'
                      : hr.overviewTotals.branchesTotal}
                  </span>
                </div>
                <div className="metric-box">
                  <span className="label">{messages.overviewDepartmentsMetric}</span>
                  <span className="value">
                    {locked || hr.overviewTotals.departmentsTotal === null
                      ? '—'
                      : hr.overviewTotals.departmentsTotal}
                  </span>
                </div>
                <div className="metric-box">
                  <span className="label">{messages.overviewSyncMetric}</span>
                  <span className="value">{pendingSyncCount}</span>
                </div>
              </div>

              <div className="btn-row dawam-overview-actions">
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
          </div>

          <div className="dawam-overview-attendance">{legacyAttendancePanel}</div>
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
