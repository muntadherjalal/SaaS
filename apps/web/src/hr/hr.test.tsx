import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { ApiClientError, HttpDawamApi } from '../api/client';
import { FixtureDawamApi } from '../api/fixtureClient';
import { IndexedDbOutbox } from '../outbox/indexedDbOutbox';
import { getMessages } from '../ui/i18n';
import { buildHrQueryString, createHrClient } from './client';
import {
  generateSecureUuidV4,
  isValidLookupId,
  isValidUuidV4,
  validateOptionalJobTitle,
  validateRequiredText,
} from './types';

function freshOutbox(name: string) {
  return new IndexedDbOutbox(`hr_v4_test_${name}_${Date.now()}_${Math.random().toString(16).slice(2)}`);
}

describe('V4-002b Core HR Client, Validation, and Screens', () => {
  afterEach(() => {
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.accent;
  });

  it('validates HR text, lookup IDs, query serialization, and fails explicitly without secure crypto.randomUUID', () => {
    expect(validateRequiredText('  فرع بغداد  ')).toEqual({ ok: true, value: 'فرع بغداد' });
    expect(validateRequiredText('   ')).toEqual({ ok: false, reason: 'required' });
    expect(validateRequiredText('bad\u202Etext')).toEqual({ ok: false, reason: 'control_chars' });
    expect(validateRequiredText('a'.repeat(121))).toEqual({ ok: false, reason: 'max_length' });

    expect(validateOptionalJobTitle('   ')).toEqual({ ok: true, value: null });
    expect(validateOptionalJobTitle('Lead\u0007Eng')).toEqual({ ok: false, reason: 'control_chars' });

    expect(isValidLookupId('employee-1')).toBe(true);
    expect(isValidLookupId('me')).toBe(false);
    expect(isValidLookupId('../secret')).toBe(false);

    const uuid = generateSecureUuidV4();
    expect(isValidUuidV4(uuid)).toBe(true);

    // Query building produces clean single-key query parameters
    expect(
      buildHrQueryString({ page: 2, pageSize: 25, q: '  ops  ', branchId: 'branch-1' }),
    ).toBe('?page=2&pageSize=25&q=ops&branchId=branch-1');

    // No weak fallback when crypto.randomUUID is absent
    const originalCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', {
      value: {},
      configurable: true,
    });
    try {
      expect(() => generateSecureUuidV4()).toThrow('SECURE_UUID_UNAVAILABLE');
    } finally {
      Object.defineProperty(globalThis, 'crypto', {
        value: originalCrypto,
        configurable: true,
      });
    }
  });

  it('sends exact HR DTO payloads and headers via shared HttpDawamApi and does not expose createEmployee', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'admin', role: 'admin', companyId: 'company-1' },
            csrfToken: 'csrf-admin-hr',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'employee-1',
                displayName: 'موظف ١',
                branchId: 'branch-1',
                departmentId: 'dept-ops',
                jobTitle: 'منسق',
                version: 1,
              },
            ],
            total: 1,
            page: 1,
            pageSize: 25,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    const hr = createHrClient(api);
    expect('createEmployee' in hr).toBe(false);

    await api.me();
    const list = await hr.listEmployees({ page: 1, pageSize: 25, q: 'موظف', branchId: 'branch-1' });
    expect(list.total).toBe(1);

    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(
      '/api/v1/hr/employees?page=1&pageSize=25&q=%D9%85%D9%88%D8%B8%D9%81&branchId=branch-1',
    );
    const headers = new Headers(init.headers);
    expect(headers.get('X-Dawam-CSRF')).toBe('csrf-admin-hr');
    expect(headers.get('X-Dawam-HR-Context')).toBe('["admin","company-1","admin",null]');
  });

  it('allows admin to search, inspect, and edit existing employee profiles (including version conflict recovery) without employee creation UI', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('admin-people')} />);

    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navPeople }));

    expect(await screen.findByRole('heading', { name: m.peopleTitle })).toBeInTheDocument();
    // Employee create gate remains blocked: gated notice shown, no create employee button
    expect(screen.getByText(m.peopleCreateGatedNotice)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /إنشاء موظف|إضافة موظف|Create employee/i })).not.toBeInTheDocument();

    // Wait for directory rows
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();

    // Open edit modal for employee-1
    const editButtons = screen.getAllByRole('button', { name: m.hrEditBtn });
    await user.click(editButtons[0]);

    const dialog = await screen.findByRole('dialog', { name: m.profileEditTitle });
    const nameInput = within(dialog).getByLabelText(m.profileDisplayNameLabel);
    const deptSelect = within(dialog).getByLabelText(m.profileDepartmentLabel);
    const jobInput = within(dialog).getByLabelText(m.profileJobTitleLabel);

    // Simulate concurrent server edit -> 409 VERSION_CONFLICT
    api.bumpServerVersionForTest('employee', 'employee-1');
    await user.clear(nameInput);
    await user.type(nameInput, 'أحمد محدث');
    await user.selectOptions(deptSelect, 'dept-fin');
    await user.clear(jobInput);
    await user.type(jobInput, 'مشرف مالي');
    await user.click(within(dialog).getByRole('button', { name: m.hrSaveBtn }));

    expect(await within(dialog).findByText(m.hrVersionConflictTitle)).toBeInTheDocument();

    // Explicit reload latest record, then save successfully
    await user.click(within(dialog).getByRole('button', { name: m.hrReloadLatestBtn }));
    await waitFor(() => {
      expect(within(dialog).getByText('v2')).toBeInTheDocument();
    });

    await user.clear(within(dialog).getByLabelText(m.profileDisplayNameLabel));
    await user.type(within(dialog).getByLabelText(m.profileDisplayNameLabel), 'أحمد المحدث');
    await user.selectOptions(within(dialog).getByLabelText(m.profileDepartmentLabel), '');
    await user.click(within(dialog).getByRole('button', { name: m.hrSaveBtn }));

    expect(await within(dialog).findByText(m.profileSavedNotice)).toBeInTheDocument();
    expect(within(dialog).getByText('v3')).toBeInTheDocument();
    // Never persisted HR payloads in browser storage
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('allows admin to create and rename branches/departments, handles 409 NAME_CONFLICT, and reconciles lost create response without auto-retry', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('admin-org')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navOrganization }));

    expect(await screen.findByRole('heading', { name: m.orgTitle })).toBeInTheDocument();
    expect(await screen.findByText('الفرع التجريبي الأول')).toBeInTheDocument();

    // Create a new branch
    const createInput = screen.getByLabelText(m.orgBranchNameLabel);
    await user.type(createInput, 'فرع البصرة');
    await user.click(screen.getByRole('button', { name: m.orgCreateBranchBtn }));
    expect(await screen.findByText(m.orgBranchCreatedNotice)).toBeInTheDocument();
    expect(await screen.findByText('فرع البصرة')).toBeInTheDocument();

    // Duplicate branch name -> 409 NAME_CONFLICT
    await user.type(screen.getByLabelText(m.orgBranchNameLabel), 'فرع البصرة');
    await user.click(screen.getByRole('button', { name: m.orgCreateBranchBtn }));
    expect(await screen.findByText(m.hrNameConflictBody)).toBeInTheDocument();

    // Switch to Departments tab and simulate lost response during create
    await user.click(screen.getByRole('tab', { name: m.orgDepartmentsTab }));
    expect(await screen.findByText('العمليات')).toBeInTheDocument();

    let capturedDeptId = '';
    const originalRequestHr = api.requestHr.bind(api);
    const requestHrSpy = vi.spyOn(api, 'requestHr').mockImplementation(async (path, init) => {
      if (path === '/api/v1/hr/departments' && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { id: string; name: string };
        capturedDeptId = parsed.id;
        // Simulate server committing the record before connection drops
        api.seedServerOrgRecordForTest('department', {
          id: parsed.id,
          name: parsed.name,
          version: 1,
        });
        throw new ApiClientError('Network dropped', {
          status: 0,
          code: 'NETWORK_ERROR',
          isNetworkError: true,
        });
      }
      return originalRequestHr(path, init);
    });

    await user.type(screen.getByLabelText(m.orgDepartmentNameLabel), 'الموارد البشرية');
    await user.click(screen.getByRole('button', { name: m.orgCreateDepartmentBtn }));

    // Outcome must be marked UNKNOWN, HR locked, no auto-retry, and ID preserved in memory only
    expect(await screen.findByText(m.hrUnknownOutcomeTitle)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(capturedDeptId))).toBeInTheDocument();
    expect(localStorage.length).toBe(0);

    // Explicit reconciliation verifies via /me + GET /departments/:id and shows server record
    requestHrSpy.mockRestore();
    await user.click(screen.getByRole('button', { name: m.hrVerifyOutcomeBtn }));
    expect(await screen.findByText(m.hrOutcomeFoundTitle)).toBeInTheDocument();
    expect(screen.getAllByText('الموارد البشرية').length).toBeGreaterThanOrEqual(1);
  });

  it('handles branch rename 409 VERSION_CONFLICT with reload latest and 404 lost-create verification', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('org-conflict-404')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navOrganization }));
    expect(await screen.findByText('الفرع التجريبي الأول')).toBeInTheDocument();

    // Open rename modal, bump server version concurrently, verify 409 VERSION_CONFLICT recovery
    await user.click(screen.getByRole('button', { name: m.hrEditBtn }));
    const dialog = await screen.findByRole('dialog', { name: m.orgRenameBranchTitle });
    api.bumpServerVersionForTest('branch', 'branch-1');

    const renameInput = within(dialog).getByLabelText(m.orgBranchNameLabel);
    await user.clear(renameInput);
    await user.type(renameInput, 'الفرع الرئيسي المحدث');
    await user.click(within(dialog).getByRole('button', { name: m.hrSaveBtn }));

    expect(await within(dialog).findByText(m.hrVersionConflictTitle)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: m.hrReloadLatestBtn }));
    await waitFor(() => {
      expect(within(dialog).getByText(`${m.hrVersionLabel}: v2`)).toBeInTheDocument();
    });

    await user.clear(within(dialog).getByLabelText(m.orgBranchNameLabel));
    await user.type(within(dialog).getByLabelText(m.orgBranchNameLabel), 'الفرع الرئيسي المحدث');
    await user.click(within(dialog).getByRole('button', { name: m.hrSaveBtn }));
    expect(await screen.findByText(m.orgBranchRenamedNotice)).toBeInTheDocument();

    // Lost create where server never committed -> verify outcome returns 404 not_found
    const originalRequestHr = api.requestHr.bind(api);
    let droppedId = '';
    const spy = vi.spyOn(api, 'requestHr').mockImplementation(async (path, init) => {
      if (path === '/api/v1/hr/branches' && init?.method === 'POST') {
        droppedId = (JSON.parse(String(init.body)) as { id: string }).id;
        throw new ApiClientError('Connection reset', {
          status: 0,
          code: 'NETWORK_ERROR',
          isNetworkError: true,
        });
      }
      return originalRequestHr(path, init);
    });

    await user.type(screen.getByLabelText(m.orgBranchNameLabel), 'فرع النجف');
    await user.click(screen.getByRole('button', { name: m.orgCreateBranchBtn }));
    expect(await screen.findByText(m.hrUnknownOutcomeTitle)).toBeInTheDocument();

    spy.mockRestore();
    await user.click(screen.getByRole('button', { name: m.hrVerifyOutcomeBtn }));
    expect(
      await screen.findByText((content) => content.includes(m.hrOutcomeNotFoundBody)),
    ).toBeInTheDocument();
    expect(screen.getByText(new RegExp(droppedId))).toBeInTheDocument();
  });

  it('allows admin to update company display settings, applies accent/displayName, and clears protected company context on sign-out', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('admin-company')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navCompany }));

    expect(await screen.findByRole('heading', { name: m.companyTitle })).toBeInTheDocument();
    const nameInput = await screen.findByLabelText(m.companyDisplayNameLabel);
    const accentSelect = screen.getByLabelText(m.companyAccentLabel);

    await user.clear(nameInput);
    await user.type(nameInput, 'مجموعة النور التجريبية');
    await user.selectOptions(accentSelect, 'teal');
    await user.click(screen.getByRole('button', { name: m.hrSaveBtn }));

    expect(await screen.findByText(m.companySavedNotice)).toBeInTheDocument();
    expect(document.documentElement.dataset.accent).toBe('teal');
    expect(screen.getByRole('heading', { name: /مجموعة النور التجريبية/ })).toBeInTheDocument();

    // Sign out clears company display name and resets accent back to default blue
    await user.click(screen.getByRole('button', { name: m.logoutAction }));
    await screen.findByRole('heading', { name: m.loginTitle });
    expect(document.documentElement.dataset.accent).toBeUndefined();
    expect(screen.queryByText(/مجموعة النور التجريبية/)).not.toBeInTheDocument();
  });

  it('enforces read-only HR directory for accountant and own profile read for employee', async () => {
    const m = getMessages('ar');
    const user = userEvent.setup();

    // Accountant: read-only HR views
    const accApi = new FixtureDawamApi('accountant');
    const { unmount } = render(<App injectedApi={accApi} injectedOutbox={freshOutbox('acc-ro')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navPeople }));
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: m.hrEditBtn })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: m.hrViewBtn }).length).toBeGreaterThanOrEqual(1);

    await user.click(within(nav).getByRole('button', { name: m.navOrganization }));
    expect(await screen.findByText('الفرع التجريبي الأول')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: m.orgCreateBranchBtn })).not.toBeInTheDocument();
    unmount();

    // Employee: own profile read via GET /api/v1/hr/employees/me
    const empApi = new FixtureDawamApi('employee-1');
    render(<App injectedApi={empApi} injectedOutbox={freshOutbox('emp-profile')} />);
    const empNav = await screen.findByRole('navigation', { name: m.navEmployeeLabel });
    await user.click(within(empNav).getByRole('button', { name: m.navMyProfile }));

    expect(await screen.findByRole('heading', { name: m.profileMyTitle })).toBeInTheDocument();
    expect(await screen.findByText('منسق عمليات')).toBeInTheDocument();
    expect(screen.queryByText('موظف تجريبي ٢ (اصطناعي)')).not.toBeInTheDocument();
  });

  it('clears HR records immediately on offline transition, discards stale delayed HR responses after logout, and handles 409 SESSION_SCOPE_CHANGED', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('offline-clear')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navPeople }));
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();

    // Go offline -> sensitive HR records cleared immediately and HR locked
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    expect(await screen.findByText(m.hrOfflineBannerTitle)).toBeInTheDocument();
    expect(screen.queryByText('موظف تجريبي ١ (اصطناعي)')).not.toBeInTheDocument();

    // Come back online -> HR remains locked until explicit /me session verification
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.getByText(m.hrOfflineBannerTitle)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: m.hrReconnectVerifyBtn }));
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();

    // Trigger 409 SESSION_SCOPE_CHANGED on HR call -> clears HR state and notifies user without auto-retry
    const originalRequestHr = api.requestHr.bind(api);
    let scopeRejectOnce = true;
    vi.spyOn(api, 'requestHr').mockImplementation(async (path, init) => {
      if (scopeRejectOnce && path.startsWith('/api/v1/hr/employees')) {
        scopeRejectOnce = false;
        throw new ApiClientError('Session scope changed', {
          status: 409,
          code: 'SESSION_SCOPE_CHANGED',
        });
      }
      return originalRequestHr(path, init);
    });

    await user.click(screen.getByRole('button', { name: m.hrRefreshBtn }));
    expect(await screen.findByText(m.hrScopeChangedNotice)).toBeInTheDocument();
  });

  it('discards late HR responses that resolve after logout', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    let resolveDelayedEmployees!: (value: unknown) => void;
    const originalRequestHr = api.requestHr.bind(api);
    vi.spyOn(api, 'requestHr').mockImplementation((path, init) => {
      if (path.startsWith('/api/v1/hr/employees')) {
        return new Promise((resolve) => {
          resolveDelayedEmployees = resolve;
        }) as ReturnType<typeof originalRequestHr>;
      }
      return originalRequestHr(path, init);
    });

    render(<App injectedApi={api} injectedOutbox={freshOutbox('stale-hr-race')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navPeople }));

    await waitFor(() => {
      expect(resolveDelayedEmployees).toBeDefined();
    });

    // Logout while HR list request is still in flight
    await user.click(screen.getByRole('button', { name: m.logoutAction }));
    await screen.findByRole('heading', { name: m.loginTitle });

    // Late HR response arrives after logout -> must never leak into DOM
    await act(async () => {
      resolveDelayedEmployees({
        items: [
          {
            id: 'leaked-emp',
            displayName: 'موظف مسرب بعد الخروج',
            branchId: 'branch-1',
            departmentId: null,
            jobTitle: null,
            version: 1,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 25,
      });
    });

    expect(screen.queryByText('موظف مسرب بعد الخروج')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: m.loginTitle })).toBeInTheDocument();
  });

  // --- V4-003 Remediation Reproduction & Regression Tests (F02, F04, F05) ---

  it('F02: preserves submitted create ID when going offline BEFORE request settlement and handles late success without unlocking', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f02-offline-before-settle')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navOrganization }));
    expect(await screen.findByText('الفرع التجريبي الأول')).toBeInTheDocument();

    let dispatchedId = '';
    let resolveInFlightCreate!: (v: unknown) => void;
    const originalRequestHr = api.requestHr.bind(api);
    const spy = vi.spyOn(api, 'requestHr').mockImplementation((path, init) => {
      if (path === '/api/v1/hr/branches' && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { id: string; name: string };
        dispatchedId = parsed.id;
        // Server commits record, but response is delayed
        api.seedServerOrgRecordForTest('branch', {
          id: parsed.id,
          name: parsed.name,
          version: 1,
        });
        return new Promise((resolve) => {
          resolveInFlightCreate = resolve;
        }) as ReturnType<typeof originalRequestHr>;
      }
      return originalRequestHr(path, init);
    });

    await user.type(screen.getByLabelText(m.orgBranchNameLabel), 'فرع أربيل');
    await user.click(screen.getByRole('button', { name: m.orgCreateBranchBtn }));

    await waitFor(() => {
      expect(dispatchedId).toBeTruthy();
      expect(resolveInFlightCreate).toBeDefined();
    });

    // Go offline BEFORE the POST settles -> epoch changes, ID MUST STILL be preserved!
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    expect(await screen.findByText(m.hrUnknownOutcomeTitle)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(dispatchedId))).toBeInTheDocument();
    expect(localStorage.length).toBe(0);

    // Late success resolves while offline -> must remain locked/uncertain until explicit /me + read
    await act(async () => {
      resolveInFlightCreate({ id: dispatchedId, name: 'فرع أربيل', version: 1 });
    });
    expect(screen.getByText(m.hrUnknownOutcomeTitle)).toBeInTheDocument();

    // Reconnect and verify via /me + GET /branches/:id
    spy.mockRestore();
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    await user.click(screen.getByRole('button', { name: m.hrVerifyOutcomeBtn }));
    expect(await screen.findByText(m.hrOutcomeFoundTitle)).toBeInTheDocument();
    expect(screen.getAllByText('فرع أربيل').length).toBeGreaterThanOrEqual(1);
  });

  it('F02: preserves uncertain update outcome on network loss and clears safely on logout', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f02-uncertain-update')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navCompany }));
    const nameInput = await screen.findByLabelText(m.companyDisplayNameLabel);

    const originalRequestHr = api.requestHr.bind(api);
    const spy = vi.spyOn(api, 'requestHr').mockImplementation(async (path, init) => {
      if (path === '/api/v1/hr/company/update' && init?.method === 'POST') {
        throw new ApiClientError('Response body truncated', {
          status: 0,
          code: 'NETWORK_ERROR',
          isNetworkError: true,
        });
      }
      return originalRequestHr(path, init);
    });

    await user.clear(nameInput);
    await user.type(nameInput, 'شركة معدلة غير مؤكدة');
    await user.click(screen.getByRole('button', { name: m.hrSaveBtn }));

    // Uncertain update outcome must be surfaced and HR locked
    expect(await screen.findByText(m.hrUnknownOutcomeTitle)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: m.hrVerifyOutcomeBtn })).toBeInTheDocument();
    expect(localStorage.length).toBe(0);

    // Verify outcome via /me + GET /company
    spy.mockRestore();
    await user.click(screen.getByRole('button', { name: m.hrVerifyOutcomeBtn }));
    expect(await screen.findByText(m.hrOutcomeFoundTitle)).toBeInTheDocument();

    // Logout clears pending write state cleanly
    await user.click(screen.getByRole('button', { name: m.logoutAction }));
    await screen.findByRole('heading', { name: m.loginTitle });
    expect(screen.queryByText(m.hrOutcomeFoundTitle)).not.toBeInTheDocument();
  });

  it('F04: keeps Overview totals unfiltered after navigating from filtered People and Organization views', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f04-overview-totals')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });

    // Confirm initial unfiltered Overview counts: 2 employees, 1 branch, 2 departments
    await waitFor(() => {
      const metrics = screen
        .getByRole('heading', { name: m.overviewTitle })
        .closest('section')!
        .querySelector('.metrics-grid') as HTMLElement;
      expect(within(metrics).getByText(m.overviewPeopleMetric).nextElementSibling).toHaveTextContent('2');
      expect(within(metrics).getByText(m.overviewBranchesMetric).nextElementSibling).toHaveTextContent('1');
      expect(within(metrics).getByText(m.overviewDepartmentsMetric).nextElementSibling).toHaveTextContent('2');
    });

    // Navigate to People and apply a search filter that matches only 1 employee
    await user.click(within(nav).getByRole('button', { name: m.navPeople }));
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();
    await user.type(screen.getByLabelText(m.hrSearchBtn), 'employee-1');
    await user.click(screen.getByRole('button', { name: m.hrSearchBtn }));
    await waitFor(() => {
      expect(screen.queryByText('موظف تجريبي ٢ (اصطناعي)')).not.toBeInTheDocument();
    });

    // Navigate to Organization -> Departments and filter to 1 department
    await user.click(within(nav).getByRole('button', { name: m.navOrganization }));
    await user.click(screen.getByRole('tab', { name: m.orgDepartmentsTab }));
    expect(await screen.findByText('العمليات')).toBeInTheDocument();
    await user.type(screen.getByLabelText(m.hrSearchBtn), 'المالية');
    await user.click(screen.getByRole('button', { name: m.hrSearchBtn }));
    await waitFor(() => {
      expect(screen.queryByText('العمليات')).not.toBeInTheDocument();
    });

    // Return to Overview -> totals MUST STILL be the unfiltered company totals (2 employees, 1 branch, 2 departments), NOT 1!
    await user.click(within(nav).getByRole('button', { name: m.navOverview }));
    await waitFor(() => {
      const metrics = screen
        .getByRole('heading', { name: m.overviewTitle })
        .closest('section')!
        .querySelector('.metrics-grid') as HTMLElement;
      expect(within(metrics).getByText(m.overviewPeopleMetric).nextElementSibling).toHaveTextContent('2');
      expect(within(metrics).getByText(m.overviewBranchesMetric).nextElementSibling).toHaveTextContent('1');
      expect(within(metrics).getByText(m.overviewDepartmentsMetric).nextElementSibling).toHaveTextContent('2');
    });
  });

  it('F05: loads safe company defaults on startup for employee and kiosk, respects personal locale override, clears on logout, and reloads on reconnect', async () => {
    const user = userEvent.setup();

    // Employee startup loads company defaults immediately without clicking Profile tab
    const empApi = new FixtureDawamApi('employee-1');
    empApi.setCompanyDefaultsForTest('company-1', {
      displayName: 'Al-Noor Synthetic Group',
      preferredLocale: 'en',
      accent: 'purple',
    });

    const { unmount: unmountEmp } = render(
      <App injectedApi={empApi} injectedOutbox={freshOutbox('f05-emp-defaults')} />,
    );

    expect(await screen.findByRole('heading', { name: /Al-Noor Synthetic Group/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.documentElement.dataset.accent).toBe('purple');
      expect(document.documentElement.lang).toBe('en');
      expect(document.documentElement.dir).toBe('ltr');
    });

    // Personal locale override takes precedence over company preferredLocale
    const localeSelect = screen.getByLabelText(getMessages('en').localeLabel);
    await user.selectOptions(localeSelect, 'ar');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');

    // Offline clears company defaults; explicit reconnect /me reloads them
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    await waitFor(() => {
      expect(document.documentElement.dataset.accent).toBeUndefined();
      expect(screen.queryByRole('heading', { name: /Al-Noor Synthetic Group/ })).not.toBeInTheDocument();
    });

    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await user.click(screen.getByRole('button', { name: getMessages('ar').hrReconnectVerifyBtn }));
    expect(await screen.findByRole('heading', { name: /Al-Noor Synthetic Group/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.documentElement.dataset.accent).toBe('purple');
      // Personal Arabic override still preserved
      expect(document.documentElement.lang).toBe('ar');
    });

    // Logout clears company defaults
    await user.click(screen.getByRole('button', { name: getMessages('ar').logoutAction }));
    await screen.findByRole('heading', { name: getMessages('ar').loginTitle });
    expect(document.documentElement.dataset.accent).toBeUndefined();
    expect(screen.queryByText(/Al-Noor Synthetic Group/)).not.toBeInTheDocument();
    unmountEmp();
    localStorage.clear();

    // Kiosk startup also loads safe company defaults immediately
    const kioskApi = new FixtureDawamApi('kiosk');
    kioskApi.setCompanyDefaultsForTest('company-1', {
      displayName: 'Kiosk Branch Co',
      preferredLocale: 'en',
      accent: 'teal',
    });

    render(<App injectedApi={kioskApi} injectedOutbox={freshOutbox('f05-kiosk-defaults')} />);
    expect(await screen.findByRole('heading', { name: /Kiosk Branch Co/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.documentElement.dataset.accent).toBe('teal');
      expect(document.documentElement.lang).toBe('en');
    });
  });

  it('F02 & F05: clears uncertain write on scope change and loads company defaults for admin and accountant', async () => {
    const user = userEvent.setup();

    // Accountant loads company defaults (en + amber) on startup
    const accApi = new FixtureDawamApi('accountant');
    accApi.setCompanyDefaultsForTest('company-1', {
      displayName: 'Accountant Co',
      preferredLocale: 'en',
      accent: 'amber',
    });
    const { unmount } = render(
      <App injectedApi={accApi} injectedOutbox={freshOutbox('f05-accountant-defaults')} />,
    );
    expect(await screen.findByRole('heading', { name: /Accountant Co/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.documentElement.dataset.accent).toBe('amber');
      expect(document.documentElement.lang).toBe('en');
    });
    unmount();

    // Admin scope change during uncertain create clears pending ID and shows session-ended notice
    const adminApi = new FixtureDawamApi('admin');
    const m = getMessages('ar');
    render(<App injectedApi={adminApi} injectedOutbox={freshOutbox('f02-scope-change')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navOrganization }));
    expect(await screen.findByText('الفرع التجريبي الأول')).toBeInTheDocument();

    const originalRequestHr = adminApi.requestHr.bind(adminApi);
    let droppedId = '';
    const spy = vi.spyOn(adminApi, 'requestHr').mockImplementation(async (path, init) => {
      if (path === '/api/v1/hr/branches' && init?.method === 'POST') {
        droppedId = (JSON.parse(String(init.body)) as { id: string }).id;
        throw new ApiClientError('Network dropped', {
          status: 0,
          code: 'NETWORK_ERROR',
          isNetworkError: true,
        });
      }
      return originalRequestHr(path, init);
    });

    await user.type(screen.getByLabelText(m.orgBranchNameLabel), 'فرع كربلاء');
    await user.click(screen.getByRole('button', { name: m.orgCreateBranchBtn }));
    expect(await screen.findByText(m.hrUnknownOutcomeTitle)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(droppedId))).toBeInTheDocument();

    // Server session changes to accountant before verification -> pending ID must be cleared cleanly!
    spy.mockRestore();
    adminApi.switchServerActorForTest({ id: 'accountant', role: 'accountant', companyId: 'company-1' });
    await user.click(screen.getByRole('button', { name: m.hrVerifyOutcomeBtn }));

    expect(await screen.findByText(/جلسة موثقة · المحاسب \(accountant\)/)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(droppedId))).not.toBeInTheDocument();
  });

  it('F02-F03 (r2-A1): clears reconciled foundRecord on second offline transition, preserves minimal metadata across routes, blocks overlapping writes, and ignores late response after dismissal', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f02-f03-r2a1')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navOrganization }));
    expect(await screen.findByText('الفرع التجريبي الأول')).toBeInTheDocument();

    // 1. Start a branch create that stays in-flight when browser goes offline
    let dispatchedId = '';
    let resolveLateCreate!: (v: unknown) => void;
    const originalRequestHr = api.requestHr.bind(api);
    const spy = vi.spyOn(api, 'requestHr').mockImplementation((path, init, opts) => {
      if (path === '/api/v1/hr/branches' && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { id: string; name: string };
        dispatchedId = parsed.id;
        api.seedServerOrgRecordForTest('branch', {
          id: parsed.id,
          name: parsed.name,
          version: 1,
        });
        return new Promise((resolve) => {
          resolveLateCreate = resolve;
        }) as ReturnType<typeof originalRequestHr>;
      }
      return originalRequestHr(path, init, opts);
    });

    await user.type(screen.getByLabelText(m.orgBranchNameLabel), 'فرع السليمانية الحساس');
    await user.click(screen.getByRole('button', { name: m.orgCreateBranchBtn }));
    await waitFor(() => {
      expect(dispatchedId).toBeTruthy();
      expect(resolveLateCreate).toBeDefined();
    });

    // Offline before settlement -> uncertain metadata retained, sensitive branch name NOT rendered
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(await screen.findByText(m.hrUnknownOutcomeTitle)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(dispatchedId))).toBeInTheDocument();

    // Reconnect and reconcile -> server record shown
    spy.mockRestore();
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await user.click(screen.getByRole('button', { name: m.hrVerifyOutcomeBtn }));
    expect(await screen.findByText(m.hrOutcomeFoundTitle)).toBeInTheDocument();
    expect(screen.getAllByText('فرع السليمانية الحساس').length).toBeGreaterThanOrEqual(1);

    // 2. Navigate to Company Settings while write is still unresolved (not dismissed!) ->
    //    banner persists across route navigation AND new writes on Company Settings are blocked!
    await user.click(within(nav).getByRole('button', { name: m.navCompany }));
    expect(await screen.findByRole('heading', { name: m.companyTitle })).toBeInTheDocument();
    expect(screen.getByText(m.hrOutcomeFoundTitle)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: m.hrSaveBtn })).toBeDisabled();

    // 3. SECOND offline transition AFTER reconciliation ->
    //    reconciledRecord MUST be cleared immediately and NEVER rendered while locked!
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    await waitFor(() => {
      expect(screen.queryByText('فرع السليمانية الحساس')).not.toBeInTheDocument();
      expect(screen.queryByText(m.hrOutcomeFoundTitle)).not.toBeInTheDocument();
    });
    // Minimal scoped recovery ID metadata is still retained for fresh /me + read after reconnect
    expect(screen.getByText(new RegExp(dispatchedId))).toBeInTheDocument();

    // 4. Explicit dismissal clears unresolved tracking; late settlement of old dispatchId is ignored
    await user.click(screen.getByRole('button', { name: m.hrStartFreshCreateBtn }));
    expect(screen.queryByText(new RegExp(dispatchedId))).not.toBeInTheDocument();

    await act(async () => {
      resolveLateCreate({ id: dispatchedId, name: 'فرع السليمانية الحساس', version: 1 });
    });
    // Late response must NEVER restore dismissed tracking or render sensitive data
    expect(screen.queryByText('فرع السليمانية الحساس')).not.toBeInTheDocument();
    expect(screen.queryByText(new RegExp(dispatchedId))).not.toBeInTheDocument();
  });

  it('F02-F03 (r2-A1): shows explicit mutable-record non-proof warning on uncertain update reconciliation', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f02-mutable-update-warning')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navCompany }));
    const nameInput = await screen.findByLabelText(m.companyDisplayNameLabel);

    const originalRequestHr = api.requestHr.bind(api);
    const spy = vi.spyOn(api, 'requestHr').mockImplementation(async (path, init, opts) => {
      if (path === '/api/v1/hr/company/update' && init?.method === 'POST') {
        throw new ApiClientError('Connection dropped mid-update', {
          status: 0,
          code: 'NETWORK_ERROR',
          isNetworkError: true,
        });
      }
      return originalRequestHr(path, init, opts);
    });

    await user.clear(nameInput);
    await user.type(nameInput, 'اسم غير مؤكد');
    await user.click(screen.getByRole('button', { name: m.hrSaveBtn }));
    expect(await screen.findByText(m.hrUnknownOutcomeTitle)).toBeInTheDocument();

    spy.mockRestore();
    await user.click(screen.getByRole('button', { name: m.hrVerifyOutcomeBtn }));
    expect(await screen.findByText(m.hrOutcomeFoundTitle)).toBeInTheDocument();
    // Explicit disclaimer that finding a mutable record does not prove the original update committed
    expect(
      screen.getByText((content) => content.includes(m.hrUpdateOutcomeFoundBody)),
    ).toBeInTheDocument();
  });

  it('F02-F03 (r2-A1): blocks overlapping HR writes synchronously with global single-flight lock and unique dispatchId', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();
    const m = getMessages('ar');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f02-overlapping-writes')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navOrganization }));
    expect(await screen.findByText('الفرع التجريبي الأول')).toBeInTheDocument();

    let resolveFirstCreate!: (v: unknown) => void;
    let postCallCount = 0;
    const originalRequestHr = api.requestHr.bind(api);
    vi.spyOn(api, 'requestHr').mockImplementation((path, init, opts) => {
      if (path === '/api/v1/hr/branches' && init?.method === 'POST') {
        postCallCount += 1;
        return new Promise((resolve) => {
          resolveFirstCreate = resolve;
        }) as ReturnType<typeof originalRequestHr>;
      }
      return originalRequestHr(path, init, opts);
    });

    await user.type(screen.getByLabelText(m.orgBranchNameLabel), 'فرع متزامن ١');
    await user.click(screen.getByRole('button', { name: m.orgCreateBranchBtn }));
    await waitFor(() => {
      expect(resolveFirstCreate).toBeDefined();
    });

    // Navigate to Company Settings while branch create is STILL in-flight ->
    // global single-flight lock must disable Company Settings Save button!
    await user.click(within(nav).getByRole('button', { name: m.navCompany }));
    await screen.findByRole('heading', { name: m.companyTitle });
    expect(screen.getByRole('button', { name: m.hrSaveBtn })).toBeDisabled();
    expect(postCallCount).toBe(1);

    // Resolve first create -> single-flight lock releases and Company Settings Save re-enables!
    await act(async () => {
      resolveFirstCreate({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'فرع متزامن ١',
        version: 1,
      });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: m.hrSaveBtn })).not.toBeDisabled();
    });
  });

  it('F01 (r2-A1): useHr binds every HR read and write to calling UI ProtectedRequestOptions and blocks dispatch after two B /me or rotated A /me responses', async () => {
    const m = getMessages('ar');
    const user = userEvent.setup();
    const actorA = { id: 'admin', role: 'admin' as const, companyId: 'company-1' };
    const actorB = { id: 'accountant', role: 'accountant' as const, companyId: 'company-1' };

    let serverActor: typeof actorA | typeof actorB = actorA;
    let serverCsrf = 'csrf-admin-A1';
    const dispatchedHrHeaders: Array<{ url: string; csrf: string | null; ctx: string | null }> = [];

    const fetchMock = vi.fn().mockImplementation(async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (url === '/api/v1/auth/me') {
        return new Response(JSON.stringify({ actor: serverActor, csrfToken: serverCsrf }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/v1/demo/bootstrap') {
        return new Response(
          JSON.stringify({
            actor: serverActor,
            branch: { id: 'branch-1', name: 'الفرع التجريبي الأول' },
            employees: [{ id: 'employee-1', displayName: 'موظف ١', companyId: 'company-1', branchId: 'branch-1' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/attendance') {
        return new Response(JSON.stringify({ events: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/v1/payroll/preview')) {
        return new Response(
          JSON.stringify({
            employeeId: 'employee-1',
            month: '2026-12',
            currency: 'IQD',
            policy: 'monthly',
            baseAmount: 900000,
            adjustmentsAmount: 0,
            totalAmount: 900000,
            workedMinutes: 0,
            warnings: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/v1/hr/')) {
        dispatchedHrHeaders.push({
          url,
          csrf: headers.get('X-Dawam-CSRF'),
          ctx: headers.get('X-Dawam-HR-Context'),
        });
      }
      if (url === '/api/v1/hr/company') {
        return new Response(
          JSON.stringify({
            id: 'company-1',
            displayName: 'شركة دوام ١',
            preferredLocale: 'ar',
            accent: 'blue',
            version: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/v1/hr/branches')) {
        return new Response(
          JSON.stringify({
            items: [{ id: 'branch-1', name: 'الفرع الأول', version: 1 }],
            total: 1,
            page: 1,
            pageSize: 25,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/v1/hr/departments')) {
        return new Response(
          JSON.stringify({ items: [], total: 0, page: 1, pageSize: 25 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/v1/hr/employees')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'employee-1',
                displayName: 'موظف ١',
                branchId: 'branch-1',
                departmentId: null,
                jobTitle: null,
                version: 1,
              },
            ],
            total: 1,
            page: 1,
            pageSize: 25,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    });

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    const { unmount } = render(<App injectedApi={api} injectedOutbox={freshOutbox('f01-hr-two-b')} />);
    const nav = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav).getByRole('button', { name: m.navPeople }));
    expect(await screen.findByText('موظف ١')).toBeInTheDocument();

    // Every initial HR call carried A's accepted CSRF and canonical context
    expect(dispatchedHrHeaders.length).toBeGreaterThan(0);
    for (const h of dispatchedHrHeaders) {
      expect(h.csrf).toBe('csrf-admin-A1');
      expect(h.ctx).toBe('["admin","company-1","admin",null]');
    }

    // Two consecutive B /me responses arrive while UI still expects A (admin / csrf-admin-A1)
    serverActor = actorB;
    serverCsrf = 'csrf-accountant-B1';
    await api.me();
    await api.me();
    expect(api.getActiveProof()).toBeNull();

    const hrCountBeforeRefresh = dispatchedHrHeaders.length;
    await user.click(screen.getByRole('button', { name: m.hrRefreshBtn }));

    // Mismatched HR read was blocked before dispatch — NEVER sent with B's token/context!
    expect(dispatchedHrHeaders.slice(hrCountBeforeRefresh).some((h) => h.csrf === 'csrf-accountant-B1')).toBe(
      false,
    );
    unmount();

    // Now test rotated A token (csrf-admin-A2) across two /me responses before HR write
    serverActor = actorA;
    serverCsrf = 'csrf-admin-A1';
    dispatchedHrHeaders.length = 0;

    const api2 = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    render(<App injectedApi={api2} injectedOutbox={freshOutbox('f01-hr-rotated-a')} />);
    const nav2 = await screen.findByRole('navigation', { name: m.navWorkspaceLabel });
    await user.click(within(nav2).getByRole('button', { name: m.navOrganization }));
    expect(await screen.findByText('الفرع الأول')).toBeInTheDocument();

    // Server rotates A's token to csrf-admin-A2 and two /me responses occur
    serverCsrf = 'csrf-admin-A2';
    await api2.me();
    await api2.me();
    expect(api2.getActiveProof()).toBeNull();

    // Attempt HR write (Create Branch) while UI still expects csrf-admin-A1:
    // verifyBeforeWrite detects token rotation and reconciles — NO POST /branches is dispatched!
    await user.type(screen.getByLabelText(m.orgBranchNameLabel), 'فرع لا يجب إرساله');
    await user.click(screen.getByRole('button', { name: m.orgCreateBranchBtn }));

    expect(await screen.findByText(m.hrScopeChangedNotice)).toBeInTheDocument();
    const branchPosts = dispatchedHrHeaders.filter(
      (h) => h.url === '/api/v1/hr/branches' && h.csrf === 'csrf-admin-A2',
    );
    expect(branchPosts).toHaveLength(0);
  });
});
