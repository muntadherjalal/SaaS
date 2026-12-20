import { FormEvent, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { Messages } from '../ui/i18n';
import { AlertBanner, Card, EmptyState, StatusPill } from '../ui/primitives';
import {
  HrBranch,
  HrDepartment,
  HrEmployee,
  HrEmployeeUpdateInput,
  TextValidationFailure,
  validateOptionalJobTitle,
  validateRequiredText,
} from './types';
import { HrActionResult } from './useHr';

function validationMessage(reason: TextValidationFailure, m: Messages): string {
  switch (reason) {
    case 'required':
      return m.hrValidationRequiredText;
    case 'control_chars':
      return m.hrValidationControlChars;
    case 'max_length':
      return m.hrValidationMaxLength;
  }
}

function formatHrError(err: ApiClientError, m: Messages): string {
  if (err.status === 403) return m.hrForbiddenBody;
  if (err.status === 404) return m.hrNotFoundBody;
  if (err.status === 409 && err.code === 'VERSION_CONFLICT') return m.hrVersionConflictBody;
  return `${err.message} [${err.code}]`;
}

export interface OwnEmployeeProfileProps {
  messages: Messages;
  profile: HrEmployee | null;
  loading: boolean;
  error: ApiClientError | null;
  connectivityLocked: boolean;
  isOnline: boolean;
  reconnecting: boolean;
  onRefresh: () => Promise<void>;
  onReconnectVerify: () => Promise<void>;
}

export function OwnEmployeeProfile({
  messages,
  profile,
  loading,
  error,
  connectivityLocked,
  isOnline,
  reconnecting,
  onRefresh,
  onReconnectVerify,
}: OwnEmployeeProfileProps) {
  if (!isOnline || connectivityLocked) {
    return (
      <Card title={messages.profileMyTitle} fullWidth>
        <AlertBanner
          variant="warn"
          title={messages.hrOfflineBannerTitle}
          action={
            <button
              type="button"
              className="btn btn-primary"
              disabled={!isOnline || reconnecting}
              onClick={() => void onReconnectVerify()}
            >
              {reconnecting ? messages.hrReconnectVerifying : messages.hrReconnectVerifyBtn}
            </button>
          }
        >
          {messages.hrOfflineBannerBody}
        </AlertBanner>
      </Card>
    );
  }

  return (
    <Card
      title={messages.profileMyTitle}
      fullWidth
      badge={<StatusPill variant="neutral">{messages.hrReadOnlyBadge}</StatusPill>}
      actions={
        <button
          type="button"
          className="btn btn-secondary"
          disabled={loading}
          onClick={() => void onRefresh()}
        >
          {loading ? messages.hrLoading : messages.hrRefreshBtn}
        </button>
      }
    >
      {error && (
        <AlertBanner variant="err">{formatHrError(error, messages)}</AlertBanner>
      )}

      {loading && !profile ? (
        <p className="muted" role="status">
          {messages.hrLoading}
        </p>
      ) : profile ? (
        <dl className="detail-list">
          <div className="detail-item">
            <dt>{messages.profileDisplayNameLabel}</dt>
            <dd>{profile.displayName}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.peopleColId}</dt>
            <dd className="mono">{profile.id}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.peopleColBranch}</dt>
            <dd className="mono">{profile.branchId}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.peopleColDepartment}</dt>
            <dd>{profile.departmentId ?? messages.peopleUnassigned}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.peopleColJobTitle}</dt>
            <dd>{profile.jobTitle ?? messages.peopleNoJobTitle}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.hrVersionLabel}</dt>
            <dd className="tabular-nums">v{profile.version}</dd>
          </div>
        </dl>
      ) : (
        <EmptyState title={messages.hrEmpty} />
      )}
    </Card>
  );
}

export interface EmployeeProfileEditorProps {
  messages: Messages;
  employee: HrEmployee;
  canEdit: boolean;
  branches: HrBranch[];
  departments: HrDepartment[];
  disabled: boolean;
  onSave: (id: string, input: HrEmployeeUpdateInput) => Promise<HrActionResult<HrEmployee>>;
  onReloadLatest: (id: string) => Promise<void>;
  onClose: () => void;
}

export function EmployeeProfileEditor({
  messages,
  employee,
  canEdit,
  branches,
  departments,
  disabled,
  onSave,
  onReloadLatest,
  onClose,
}: EmployeeProfileEditorProps) {
  const [displayName, setDisplayName] = useState(employee.displayName);
  const [departmentId, setDepartmentId] = useState<string>(employee.departmentId ?? '');
  const [jobTitle, setJobTitle] = useState(employee.jobTitle ?? '');
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<ApiClientError | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(employee.displayName);
    setDepartmentId(employee.departmentId ?? '');
    setJobTitle(employee.jobTitle ?? '');
    setFieldError(null);
    setServerError(null);
  }, [employee.id, employee.version, employee.displayName, employee.departmentId, employee.jobTitle]);

  const branchName =
    branches.find((b) => b.id === employee.branchId)?.name ?? employee.branchId;
  const currentDeptName = employee.departmentId
    ? (departments.find((d) => d.id === employee.departmentId)?.name ?? employee.departmentId)
    : messages.peopleUnassigned;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || disabled || busy) return;

    setFieldError(null);
    setServerError(null);
    setSavedNotice(null);

    const validName = validateRequiredText(displayName);
    if (!validName.ok) {
      setFieldError(validationMessage(validName.reason, messages));
      return;
    }

    const validJob = validateOptionalJobTitle(jobTitle);
    if (!validJob.ok) {
      setFieldError(validationMessage(validJob.reason, messages));
      return;
    }

    setBusy(true);
    try {
      const result = await onSave(employee.id, {
        displayName: validName.value,
        departmentId: departmentId === '' ? null : departmentId,
        jobTitle: validJob.value,
        version: employee.version,
      });
      if (result.ok) {
        setSavedNotice(messages.profileSavedNotice);
      } else if (result.error) {
        setServerError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  const isVersionConflict =
    serverError?.status === 409 && serverError.code === 'VERSION_CONFLICT';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <dl className="detail-list">
        <div className="detail-item">
          <dt>{messages.peopleColId}</dt>
          <dd className="mono">{employee.id}</dd>
        </div>
        <div className="detail-item">
          <dt>{messages.profileBranchLabel}</dt>
          <dd>{branchName}</dd>
        </div>
        <div className="detail-item">
          <dt>{messages.hrVersionLabel}</dt>
          <dd className="tabular-nums">v{employee.version}</dd>
        </div>
      </dl>

      {!canEdit ? (
        <dl className="detail-list">
          <div className="detail-item">
            <dt>{messages.profileDisplayNameLabel}</dt>
            <dd>{employee.displayName}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.profileDepartmentLabel}</dt>
            <dd>{currentDeptName}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.profileJobTitleLabel}</dt>
            <dd>{employee.jobTitle ?? messages.peopleNoJobTitle}</dd>
          </div>
        </dl>
      ) : (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
        >
          {savedNotice && <AlertBanner variant="ok">{savedNotice}</AlertBanner>}

          {fieldError && <AlertBanner variant="err">{fieldError}</AlertBanner>}

          {serverError && (
            <AlertBanner
              variant={isVersionConflict ? 'warn' : 'err'}
              title={isVersionConflict ? messages.hrVersionConflictTitle : undefined}
              action={
                isVersionConflict ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy || disabled}
                    onClick={() => void onReloadLatest(employee.id)}
                  >
                    {messages.hrReloadLatestBtn}
                  </button>
                ) : undefined
              }
            >
              {formatHrError(serverError, messages)}
            </AlertBanner>
          )}

          <div className="field">
            <label htmlFor="hr-emp-display-name">{messages.profileDisplayNameLabel}</label>
            <input
              id="hr-emp-display-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={busy || disabled}
              aria-invalid={fieldError ? 'true' : undefined}
              maxLength={120}
            />
          </div>

          <div className="field">
            <label htmlFor="hr-emp-department">{messages.profileDepartmentLabel}</label>
            <select
              id="hr-emp-department"
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              disabled={busy || disabled}
            >
              <option value="">{messages.peopleUnassigned}</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="hr-emp-job-title">{messages.profileJobTitleLabel}</label>
            <input
              id="hr-emp-job-title"
              type="text"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              disabled={busy || disabled}
              placeholder={messages.profileJobTitlePlaceholder}
              maxLength={120}
            />
          </div>

          <p className="field-hint">{messages.profileBranchImmutableHint}</p>
          <p className="field-hint">{messages.profileNoPayEditHint}</p>

          <div className="btn-row">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || disabled}
            >
              {busy ? messages.hrSavingBtn : messages.hrSaveBtn}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={onClose}
            >
              {messages.hrCancelBtn}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
