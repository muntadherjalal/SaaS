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
    expect(document.documentElement.dataset.accent).toBe('blue');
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
});
