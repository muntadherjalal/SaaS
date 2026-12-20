import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { Role } from '../api/types';
import { Messages } from '../ui/i18n';
import { AlertBanner, Card, EmptyState, Modal, StatusPill } from '../ui/primitives';
import {
  DEFAULT_HR_PAGE_SIZE,
  HrBranch,
  HrDepartment,
  MAX_TEXT_CODE_POINTS,
  TextValidationFailure,
  countCodePoints,
  generateSecureUuidV4,
  hasControlOrBidiChars,
  validateRequiredText,
} from './types';
import { HrController } from './useHr';

type OrgTab = 'branches' | 'departments';

function validationMsg(reason: TextValidationFailure, m: Messages): string {
  switch (reason) {
    case 'required':
      return m.hrValidationRequiredText;
    case 'control_chars':
      return m.hrValidationControlChars;
    case 'max_length':
      return m.hrValidationMaxLength;
  }
}

function formatWriteErr(err: ApiClientError, m: Messages): string {
  if (err.status === 403) return m.hrForbiddenBody;
  if (err.status === 404) return m.hrNotFoundBody;
  if (err.status === 409 && err.code === 'NAME_CONFLICT') return m.hrNameConflictBody;
  if (err.status === 409 && err.code === 'VERSION_CONFLICT') return m.hrVersionConflictBody;
  if (err.status === 409 && err.code === 'ID_CONFLICT') return m.hrIdConflictBody;
  return `${err.message} [${err.code}]`;
}

export interface OrganizationProps {
  messages: Messages;
  role: Role;
  hr: HrController;
  isOnline: boolean;
}

export function Organization({ messages, role, hr, isOnline }: OrganizationProps) {
  const canEdit = role === 'admin';
  const locked = !isOnline || hr.connectivityLocked;

  const [tab, setTab] = useState<OrgTab>('branches');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [page, setPage] = useState(1);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Create form state with stable session-only ID per logical submission (never silently regenerated).
  const [createName, setCreateName] = useState('');
  const [draftCreateId, setDraftCreateId] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  // Rename modal state
  const [renameTarget, setRenameTarget] = useState<{
    kind: 'branch' | 'department';
    record: HrBranch | HrDepartment;
  } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<ApiClientError | null>(null);
  const [renameValidationError, setRenameValidationError] = useState<string | null>(null);
  const [renameSuccess, setRenameSuccess] = useState<string | null>(null);

  const fetchActive = useCallback(async () => {
    if (tab === 'branches') {
      await hr.loadBranches({
        page,
        pageSize: DEFAULT_HR_PAGE_SIZE,
        q: appliedQ || undefined,
      });
    } else {
      await hr.loadDepartments({
        page,
        pageSize: DEFAULT_HR_PAGE_SIZE,
        q: appliedQ || undefined,
      });
    }
  }, [hr, tab, page, appliedQ]);

  useEffect(() => {
    if (locked) {
      setRenameTarget(null);
      return;
    }
    void fetchActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, tab, page, appliedQ]);

  function switchTab(next: OrgTab) {
    setTab(next);
    setPage(1);
    setSearchInput('');
    setAppliedQ('');
    setSearchError(null);
    setCreateName('');
    setDraftCreateId(null);
    setCreateError(null);
    setCreateSuccess(null);
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setSearchError(null);
    const trimmed = searchInput.trim();
    if (trimmed.length > 0) {
      if (hasControlOrBidiChars(trimmed)) {
        setSearchError(messages.hrValidationControlChars);
        return;
      }
      if (countCodePoints(trimmed) > MAX_TEXT_CODE_POINTS) {
        setSearchError(messages.hrValidationMaxLength);
        return;
      }
    }
    setPage(1);
    setAppliedQ(trimmed);
  }

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || locked || createBusy) return;

    setCreateError(null);
    setCreateSuccess(null);

    const valid = validateRequiredText(createName);
    if (!valid.ok) {
      setCreateError(validationMsg(valid.reason, messages));
      return;
    }

    // Generate secure UUIDv4 once per logical submission; reuse existing draftCreateId if retrying after explicit 404 check.
    let submissionId = draftCreateId;
    if (!submissionId) {
      try {
        submissionId = generateSecureUuidV4();
        setDraftCreateId(submissionId);
      } catch {
        setCreateError(messages.hrSecureUuidUnavailable);
        return;
      }
    }

    setCreateBusy(true);
    try {
      const result =
        tab === 'branches'
          ? await hr.createBranch({ id: submissionId, name: valid.value })
          : await hr.createDepartment({ id: submissionId, name: valid.value });

      if (result.ok) {
        setCreateName('');
        setDraftCreateId(null);
        setCreateSuccess(
          tab === 'branches'
            ? messages.orgBranchCreatedNotice
            : messages.orgDepartmentCreatedNotice,
        );
        await fetchActive();
        await hr.loadReferenceLookups();
      } else if (result.unknownOutcome) {
        // Keep draftCreateId so the logical submission ID is never silently regenerated.
        setCreateError(null);
      } else if (result.error) {
        // On NAME_CONFLICT or validation error, allow editing name without losing ID or regenerating silently.
        setCreateError(formatWriteErr(result.error, messages));
      }
    } finally {
      setCreateBusy(false);
    }
  }

  function openRename(kind: 'branch' | 'department', record: HrBranch | HrDepartment) {
    setRenameTarget({ kind, record });
    setRenameValue(record.name);
    setRenameError(null);
    setRenameValidationError(null);
    setRenameSuccess(null);
  }

  async function handleRenameSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || !renameTarget || locked || renameBusy) return;

    setRenameError(null);
    setRenameValidationError(null);
    const valid = validateRequiredText(renameValue);
    if (!valid.ok) {
      setRenameValidationError(validationMsg(valid.reason, messages));
      return;
    }

    setRenameBusy(true);
    try {
      const res =
        renameTarget.kind === 'branch'
          ? await hr.updateBranch(renameTarget.record.id, {
              name: valid.value,
              version: renameTarget.record.version,
            })
          : await hr.updateDepartment(renameTarget.record.id, {
              name: valid.value,
              version: renameTarget.record.version,
            });
      if (res.ok && res.data) {
        setRenameSuccess(
          renameTarget.kind === 'branch'
            ? messages.orgBranchRenamedNotice
            : messages.orgDepartmentRenamedNotice,
        );
        setRenameTarget(null);
        await fetchActive();
        await hr.loadReferenceLookups();
      } else if (res.error) {
        setRenameError(res.error);
      }
    } finally {
      setRenameBusy(false);
    }
  }

  async function handleReloadRenameTarget() {
    if (!renameTarget || locked) return;
    const fresh =
      renameTarget.kind === 'branch'
        ? await hr.loadBranches({
            page,
            pageSize: DEFAULT_HR_PAGE_SIZE,
            q: appliedQ || undefined,
          })
        : await hr.loadDepartments({
            page,
            pageSize: DEFAULT_HR_PAGE_SIZE,
            q: appliedQ || undefined,
          });
    const updated = fresh?.items.find((item) => item.id === renameTarget.record.id);
    if (updated) {
      setRenameTarget({ kind: renameTarget.kind, record: updated });
      setRenameValue(updated.name);
      setRenameError(null);
    }
  }

  const activeData = tab === 'branches' ? hr.branches : hr.departments;
  const activeLoading = tab === 'branches' ? hr.branchesLoading : hr.departmentsLoading;
  const activeError = tab === 'branches' ? hr.branchesError : hr.departmentsError;
  const totalPages = activeData
    ? Math.max(1, Math.ceil(activeData.total / activeData.pageSize))
    : 1;

  const isRenameVersionConflict =
    renameError?.status === 409 && renameError.code === 'VERSION_CONFLICT';

  return (
    <Card
      title={messages.orgTitle}
      fullWidth
      badge={
        <StatusPill variant={canEdit ? 'accent' : 'neutral'}>
          {canEdit ? messages.hrAdminWriteBadge : messages.hrReadOnlyBadge}
        </StatusPill>
      }
      actions={
        <button
          type="button"
          className="btn btn-secondary"
          disabled={locked || activeLoading}
          onClick={() => void fetchActive()}
        >
          {messages.hrRefreshBtn}
        </button>
      }
    >
      <p className="muted">{messages.orgSubtitle}</p>

      <div className="btn-row" role="tablist" aria-label={messages.orgTitle}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'branches'}
          className="dawam-tab-btn"
          onClick={() => switchTab('branches')}
        >
          {messages.orgBranchesTab}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'departments'}
          className="dawam-tab-btn"
          onClick={() => switchTab('departments')}
        >
          {messages.orgDepartmentsTab}
        </button>
      </div>

      {hr.sessionEndedCreateNotice && (
        <AlertBanner
          variant="warn"
          title={messages.hrUnknownOutcomeTitle}
          action={
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => hr.clearPendingCreate()}
            >
              {messages.hrCloseBtn}
            </button>
          }
        >
          {messages.hrOutcomeSessionEndedBody}
        </AlertBanner>
      )}

      {hr.pendingCreate && (
        <AlertBanner
          variant="warn"
          title={
            hr.pendingCreate.status === 'found'
              ? messages.hrOutcomeFoundTitle
              : messages.hrUnknownOutcomeTitle
          }
          action={
            <div className="btn-row">
              {hr.pendingCreate.status === 'unknown' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!isOnline || hr.reconnecting}
                  onClick={() => void hr.verifyPendingCreateOutcome()}
                >
                  {messages.hrVerifyOutcomeBtn}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  hr.clearPendingCreate();
                  setDraftCreateId(null);
                  setCreateName('');
                }}
              >
                {messages.hrStartFreshCreateBtn}
              </button>
            </div>
          }
        >
          {hr.pendingCreate.status === 'unknown' && (
            <>
              {messages.hrUnknownOutcomeBody}{' '}
              <span className="mono">({hr.pendingCreate.id})</span>
            </>
          )}
          {hr.pendingCreate.status === 'found' && hr.pendingCreate.foundRecord && (
            <>
              {messages.hrOutcomeFoundBody}{' '}
              <strong>{hr.pendingCreate.foundRecord.name}</strong>{' '}
              <span className="mono">({hr.pendingCreate.foundRecord.id})</span>
            </>
          )}
          {hr.pendingCreate.status === 'not_found' && (
            <>
              {messages.hrOutcomeNotFoundBody}{' '}
              <span className="mono">({hr.pendingCreate.id})</span>
            </>
          )}
        </AlertBanner>
      )}

      {renameSuccess && <AlertBanner variant="ok">{renameSuccess}</AlertBanner>}

      {canEdit && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="controls-grid"
          aria-label={
            tab === 'branches' ? messages.orgCreateBranchTitle : messages.orgCreateDepartmentTitle
          }
        >
          <div className="field">
            <label htmlFor="hr-org-create-name">
              {tab === 'branches' ? messages.orgBranchNameLabel : messages.orgDepartmentNameLabel}
            </label>
            <input
              id="hr-org-create-name"
              type="text"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              disabled={locked || createBusy}
              maxLength={MAX_TEXT_CODE_POINTS}
            />
          </div>
          <div className="btn-row">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={locked || createBusy}
            >
              {createBusy
                ? messages.hrSavingBtn
                : tab === 'branches'
                  ? messages.orgCreateBranchBtn
                  : messages.orgCreateDepartmentBtn}
            </button>
            {draftCreateId && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={createBusy}
                onClick={() => {
                  setDraftCreateId(null);
                  setCreateError(null);
                }}
              >
                {messages.hrStartFreshCreateBtn}
              </button>
            )}
          </div>
        </form>
      )}

      {createSuccess && <AlertBanner variant="ok">{createSuccess}</AlertBanner>}
      {createError && <AlertBanner variant="err">{createError}</AlertBanner>}

      <form onSubmit={handleSearchSubmit} className="controls-grid">
        <div className="field">
          <label htmlFor="hr-org-search">{messages.hrSearchBtn}</label>
          <input
            id="hr-org-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={messages.hrSearchPlaceholder}
            disabled={locked}
            maxLength={MAX_TEXT_CODE_POINTS}
          />
        </div>
        <div className="btn-row">
          <button type="submit" className="btn btn-secondary" disabled={locked || activeLoading}>
            {messages.hrSearchBtn}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={locked}
            onClick={() => {
              setSearchInput('');
              setAppliedQ('');
              setPage(1);
              setSearchError(null);
            }}
          >
            {messages.hrClearFiltersBtn}
          </button>
        </div>
      </form>

      {searchError && <AlertBanner variant="err">{searchError}</AlertBanner>}
      {activeError && (
        <AlertBanner variant="err">{formatWriteErr(activeError, messages)}</AlertBanner>
      )}

      {activeLoading && !activeData ? (
        <p className="muted" role="status">
          {messages.hrLoading}
        </p>
      ) : !activeData || activeData.items.length === 0 ? (
        <EmptyState title={messages.hrEmpty} />
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>
                    {tab === 'branches'
                      ? messages.orgBranchNameLabel
                      : messages.orgDepartmentNameLabel}
                  </th>
                  <th>{messages.peopleColId}</th>
                  <th>{messages.hrVersionLabel}</th>
                  {canEdit && <th>{messages.peopleColActions}</th>}
                </tr>
              </thead>
              <tbody>
                {activeData.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong>
                    </td>
                    <td className="mono">{item.id}</td>
                    <td className="tabular-nums">v{item.version}</td>
                    {canEdit && (
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={locked}
                          onClick={() =>
                            openRename(tab === 'branches' ? 'branch' : 'department', item)
                          }
                        >
                          {messages.hrEditBtn}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination-bar">
            <span className="muted tabular-nums">
              {`${messages.hrTotalCount}: ${activeData.total} · ${messages.hrPageInfo} ${activeData.page} / ${totalPages}`}
            </span>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={locked || page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {messages.hrPrevPage}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={locked || page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                {messages.hrNextPage}
              </button>
            </div>
          </div>
        </>
      )}

      <p className="field-hint">{messages.orgNoDeleteHint}</p>

      <Modal
        open={renameTarget !== null}
        title={
          renameTarget?.kind === 'branch'
            ? messages.orgRenameBranchTitle
            : messages.orgRenameDepartmentTitle
        }
        closeLabel={messages.hrCloseBtn}
        busy={renameBusy}
        onClose={() => setRenameTarget(null)}
      >
        {renameTarget && (
          <form
            onSubmit={(e) => void handleRenameSubmit(e)}
            style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
          >
            {renameValidationError && <AlertBanner variant="err">{renameValidationError}</AlertBanner>}
            {renameError && (
              <AlertBanner
                variant={isRenameVersionConflict ? 'warn' : 'err'}
                title={isRenameVersionConflict ? messages.hrVersionConflictTitle : undefined}
                action={
                  isRenameVersionConflict ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={renameBusy || locked}
                      onClick={() => void handleReloadRenameTarget()}
                    >
                      {messages.hrReloadLatestBtn}
                    </button>
                  ) : undefined
                }
              >
                {formatWriteErr(renameError, messages)}
              </AlertBanner>
            )}

            <div className="field">
              <label htmlFor="hr-org-rename-input">
                {renameTarget.kind === 'branch'
                  ? messages.orgBranchNameLabel
                  : messages.orgDepartmentNameLabel}
              </label>
              <input
                id="hr-org-rename-input"
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                disabled={renameBusy || locked}
                maxLength={MAX_TEXT_CODE_POINTS}
              />
            </div>

            <p className="muted tabular-nums">
              {`${messages.hrVersionLabel}: v${renameTarget.record.version}`}
            </p>

            <div className="btn-row">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={renameBusy || locked}
              >
                {renameBusy ? messages.hrSavingBtn : messages.hrSaveBtn}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={renameBusy}
                onClick={() => setRenameTarget(null)}
              >
                {messages.hrCancelBtn}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
}
