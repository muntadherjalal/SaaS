import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Role } from '../api/types';
import { Messages } from '../ui/i18n';
import { AlertBanner, Card, EmptyState, Modal, StatusPill } from '../ui/primitives';
import { EmployeeProfileEditor } from './EmployeeProfile';
import {
  DEFAULT_HR_PAGE_SIZE,
  HrEmployee,
  HrEmployeeUpdateInput,
  countCodePoints,
  hasControlOrBidiChars,
  MAX_TEXT_CODE_POINTS,
} from './types';
import { HrController } from './useHr';

export interface PeopleProps {
  messages: Messages;
  role: Role;
  hr: HrController;
  isOnline: boolean;
}

export function People({ messages, role, hr, isOnline }: PeopleProps) {
  const canEdit = role === 'admin';
  const locked = !isOnline || hr.connectivityLocked;

  const [searchInput, setSearchInput] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [branchId, setBranchId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedEmployee, setSelectedEmployee] = useState<HrEmployee | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const fetchList = useCallback(
    async (opts?: { page?: number; q?: string; branchId?: string; departmentId?: string }) => {
      await hr.loadEmployees({
        page: opts?.page ?? page,
        pageSize: DEFAULT_HR_PAGE_SIZE,
        q: (opts?.q ?? appliedQ) || undefined,
        branchId: (opts?.branchId ?? branchId) || undefined,
        departmentId: (opts?.departmentId ?? departmentId) || undefined,
      });
    },
    [hr, page, appliedQ, branchId, departmentId],
  );

  useEffect(() => {
    if (locked) {
      setSelectedEmployee(null);
      return;
    }
    void hr.loadReferenceLookups();
    void fetchList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, page, appliedQ, branchId, departmentId]);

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

  function handleClearFilters() {
    setSearchInput('');
    setAppliedQ('');
    setBranchId('');
    setDepartmentId('');
    setPage(1);
    setSearchError(null);
  }

  async function handleInspect(emp: HrEmployee) {
    if (locked) return;
    setDetailError(null);
    setDetailLoading(true);
    try {
      const res = await hr.getEmployeeDetail(emp.id);
      if (res.ok && res.data) {
        setSelectedEmployee(res.data);
      } else if (res.error) {
        setDetailError(
          res.error.status === 404
            ? messages.hrNotFoundBody
            : res.error.status === 403
              ? messages.hrForbiddenBody
              : `${res.error.message} [${res.error.code}]`,
        );
      }
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleSaveEmployee(id: string, input: HrEmployeeUpdateInput) {
    const res = await hr.updateEmployee(id, input);
    if (res.ok && res.data) {
      setSelectedEmployee(res.data);
      await fetchList();
    }
    return res;
  }

  async function handleReloadLatest(id: string) {
    const res = await hr.getEmployeeDetail(id);
    if (res.ok && res.data) {
      setSelectedEmployee(res.data);
    }
  }

  const data = hr.employees;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const branchNameById = new Map(hr.branchLookup.map((b) => [b.id, b.name]));
  const deptNameById = new Map(hr.departmentLookup.map((d) => [d.id, d.name]));

  return (
    <Card
      title={messages.peopleTitle}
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
          disabled={locked || hr.employeesLoading}
          onClick={() => void fetchList()}
        >
          {messages.hrRefreshBtn}
        </button>
      }
    >
      <p className="muted">{messages.peopleSubtitle}</p>

      {canEdit && (
        <AlertBanner variant="warn" role="status">
          {messages.peopleCreateGatedNotice}
        </AlertBanner>
      )}

      <form onSubmit={handleSearchSubmit} className="controls-grid">
        <div className="field">
          <label htmlFor="hr-people-search">{messages.hrSearchBtn}</label>
          <input
            id="hr-people-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={messages.hrSearchPlaceholder}
            disabled={locked}
            maxLength={MAX_TEXT_CODE_POINTS}
          />
        </div>

        <div className="field">
          <label htmlFor="hr-people-branch-filter">{messages.peopleFilterBranch}</label>
          <select
            id="hr-people-branch-filter"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setPage(1);
            }}
            disabled={locked}
          >
            <option value="">{messages.peopleAllBranches}</option>
            {hr.branchLookup.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="hr-people-dept-filter">{messages.peopleFilterDepartment}</label>
          <select
            id="hr-people-dept-filter"
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setPage(1);
            }}
            disabled={locked}
          >
            <option value="">{messages.peopleAllDepartments}</option>
            {hr.departmentLookup.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={locked || hr.employeesLoading}>
            {messages.hrSearchBtn}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={locked}
            onClick={handleClearFilters}
          >
            {messages.hrClearFiltersBtn}
          </button>
        </div>
      </form>

      {searchError && <AlertBanner variant="err">{searchError}</AlertBanner>}
      {detailError && <AlertBanner variant="err">{detailError}</AlertBanner>}
      {hr.employeesError && (
        <AlertBanner variant="err">
          {hr.employeesError.status === 403
            ? messages.hrForbiddenBody
            : hr.employeesError.status === 404
              ? messages.hrNotFoundBody
              : `${hr.employeesError.message} [${hr.employeesError.code}]`}
        </AlertBanner>
      )}

      {hr.employeesLoading && !data ? (
        <p className="muted" role="status">
          {messages.hrLoading}
        </p>
      ) : !data || data.items.length === 0 ? (
        <EmptyState title={messages.hrEmpty} />
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{messages.peopleColName}</th>
                  <th>{messages.peopleColId}</th>
                  <th>{messages.peopleColBranch}</th>
                  <th>{messages.peopleColDepartment}</th>
                  <th>{messages.peopleColJobTitle}</th>
                  <th>{messages.hrVersionLabel}</th>
                  <th>{messages.peopleColActions}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((emp) => (
                  <tr key={emp.id}>
                    <td>
                      <strong>{emp.displayName}</strong>
                    </td>
                    <td className="mono">{emp.id}</td>
                    <td>{branchNameById.get(emp.branchId) ?? emp.branchId}</td>
                    <td>
                      {emp.departmentId
                        ? (deptNameById.get(emp.departmentId) ?? emp.departmentId)
                        : messages.peopleUnassigned}
                    </td>
                    <td>{emp.jobTitle ?? messages.peopleNoJobTitle}</td>
                    <td className="tabular-nums">v{emp.version}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={locked || detailLoading}
                        onClick={() => void handleInspect(emp)}
                      >
                        {canEdit ? messages.hrEditBtn : messages.hrViewBtn}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination-bar">
            <span className="muted tabular-nums">
              {`${messages.hrTotalCount}: ${data.total} · ${messages.hrPageInfo} ${data.page} / ${totalPages}`}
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

      <Modal
        open={selectedEmployee !== null}
        title={canEdit ? messages.profileEditTitle : messages.profileDetailTitle}
        closeLabel={messages.hrCloseBtn}
        onClose={() => setSelectedEmployee(null)}
      >
        {selectedEmployee && (
          <EmployeeProfileEditor
            messages={messages}
            employee={selectedEmployee}
            canEdit={canEdit}
            branches={hr.branchLookup}
            departments={hr.departmentLookup}
            disabled={locked || hr.hasUnresolvedWrite}
            onSave={handleSaveEmployee}
            onReloadLatest={handleReloadLatest}
            onClose={() => setSelectedEmployee(null)}
          />
        )}
      </Modal>
    </Card>
  );
}
