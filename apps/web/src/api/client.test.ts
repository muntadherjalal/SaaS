import { describe, expect, it, vi } from 'vitest';
import { createHrClient } from '../hr/client';
import { ApiClientError, HttpDawamApi, isSessionRevokedError } from './client';

describe('HttpDawamApi (V2 Auth)', () => {
  it('calls relative URLs with same-origin credentials and no legacy demo actor header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
          csrfToken: 'csrf-token-1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    const res = await api.login({ username: 'employee-1', password: 'synthetic-test-password-123' });

    expect(res.actor.id).toBe('employee-1');
    expect(api.getCsrfToken()).toBe('csrf-token-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/auth/login');
    expect(init.credentials).toBe('same-origin');
    const headers = new Headers(init.headers);
    expect(headers.get('X-Dawam-Demo-Actor')).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('sends X-Dawam-CSRF on attendance POST and logout, and clears token on logout', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-me-token',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'evt-1',
            clientEventId: 'cid-1',
            employeeId: 'employee-1',
            kind: 'IN',
            occurredAt: '2026-12-18T08:00:00.000Z',
            source: 'PHONE',
            verification: 'DEMO_QR',
            status: 'ACCEPTED',
            receivedAt: '2026-12-18T08:00:01.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    await api.me();

    await api.postAttendanceEvent({
      clientEventId: 'cid-1',
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T08:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const [, postInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(new Headers(postInit.headers).get('X-Dawam-CSRF')).toBe('csrf-me-token');

    await api.logout();
    const [logoutUrl, logoutInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(logoutUrl).toBe('/api/v1/auth/logout');
    expect(logoutInit.method).toBe('POST');
    expect(new Headers(logoutInit.headers).get('X-Dawam-CSRF')).toBe('csrf-me-token');
    expect(api.getCsrfToken()).toBeNull();
  });

  it('clears in-memory CSRF token on 401 or 403 CSRF_INVALID', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'kiosk', role: 'kiosk', companyId: 'company-1' },
            csrfToken: 'csrf-kiosk',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'CSRF_INVALID', message: 'Invalid CSRF token' },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    await api.me();
    expect(api.getCsrfToken()).toBe('csrf-kiosk');

    await expect(
      api.postAttendanceEvent({
        clientEventId: 'cid-2',
        employeeId: 'employee-1',
        kind: 'IN',
        occurredAt: '2026-12-18T08:00:00.000Z',
        source: 'KIOSK',
        verification: 'DEMO_PIN',
      }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 403,
      code: 'CSRF_INVALID',
    });

    expect(api.getCsrfToken()).toBeNull();
  });

  it('throws ApiClientError with isNetworkError=true on network failure', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);

    try {
      await api.health();
      expect.fail('Expected network error');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      expect((err as ApiClientError).isNetworkError).toBe(true);
      expect((err as ApiClientError).code).toBe('NETWORK_ERROR');
    }
  });

  it('guards CSRF updates and 401 clearing against stale session generations', async () => {
    let resolveStaleMe!: (res: Response) => void;
    let resolveStaleProtected!: (res: Response) => void;

    const fetchMock = vi
      .fn()
      // 0. Establish initial gen-0 session proof before starting concurrent gen-0 calls
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-initial-gen0',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 1. Stale me() in gen 0
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveStaleMe = resolve;
          }),
      )
      // 2. Stale protected call in gen 0 that will return 401 later
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveStaleProtected = resolve;
          }),
      )
      // 3. New login() in gen 1
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-2', role: 'employee', companyId: 'company-1', employeeId: 'employee-2' },
            csrfToken: 'csrf-new-gen1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    await api.me();
    const staleMePromise = api.me();
    const staleProtectedPromise = api.listAttendance();

    // Advance session generation (e.g., logout/login switch)
    api.advanceSessionGeneration();
    await api.login({ username: 'employee-2', password: 'synthetic-test-password-123' });
    expect(api.getCsrfToken()).toBe('csrf-new-gen1');

    // Now resolve stale gen-0 responses
    resolveStaleMe(
      new Response(
        JSON.stringify({
          actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
          csrfToken: 'csrf-stale-gen0',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await staleMePromise;
    expect(api.getCsrfToken()).toBe('csrf-new-gen1');

    resolveStaleProtected(
      new Response(
        JSON.stringify({ error: { code: 'AUTH_REQUIRED', message: 'Expired' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await expect(staleProtectedPromise).rejects.toMatchObject({ status: 401 });
    // Stale 401 must NOT wipe the new session's CSRF token
    expect(api.getCsrfToken()).toBe('csrf-new-gen1');
  });

  it('retains CSRF token on logout network error and distinguishes 401 from 403 CSRF_INVALID', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-logout-test',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockRejectedValueOnce(new TypeError('Offline'));

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    await api.me();
    await expect(api.logout()).rejects.toMatchObject({ isNetworkError: true });
    expect(api.getCsrfToken()).toBe('csrf-logout-test');

    expect(
      isSessionRevokedError(new ApiClientError('Unauthorized', { status: 401, code: 'AUTH_REQUIRED' })),
    ).toBe(true);
    expect(
      isSessionRevokedError(new ApiClientError('Bad CSRF', { status: 403, code: 'CSRF_INVALID' })),
    ).toBe(false);
  });

  it('retains only logout CSRF snapshot on preserveCsrf=logout and blocks older responses from replacing active token', async () => {
    let resolveOlderMe!: (res: Response) => void;
    const fetchMock = vi
      .fn()
      // 1. Initial login sets csrf-active-1
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-active-1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 2. Older in-flight me() started before logout
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveOlderMe = resolve;
          }),
      )
      // 3. logout() succeeds 204
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    await api.login({ username: 'employee-1', password: 'synthetic-test-password-123' });
    const olderMePromise = api.me();

    // Advance generation for logout: active csrfToken cleared, logoutCsrfToken snapshot retained
    api.advanceSessionGeneration({ preserveCsrf: 'logout' });
    expect(api.getCsrfToken()).toBeNull();
    expect(api.getLogoutCsrfToken()).toBe('csrf-active-1');

    // Older me() resolves with stale token -> must NOT replace active csrfToken
    resolveOlderMe(
      new Response(
        JSON.stringify({
          actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
          csrfToken: 'csrf-stale-me',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await olderMePromise;
    expect(api.getCsrfToken()).toBeNull();

    // Logout still sends the retained logout CSRF snapshot and clears it on 204
    await api.logout();
    const [, logoutInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(new Headers(logoutInit.headers).get('X-Dawam-CSRF')).toBe('csrf-active-1');
    expect(api.getLogoutCsrfToken()).toBeNull();
  });

  it('sends session-bound X-Dawam-CSRF and canonical X-Dawam-HR-Context on HR GET and POST, fails closed without session, and clears on 409 SESSION_SCOPE_CHANGED', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'admin', role: 'admin', companyId: 'company-1' },
            csrfToken: 'csrf-hr-1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'company-1',
            displayName: 'Dawam Synthetic Co',
            preferredLocale: 'ar',
            accent: 'blue',
            version: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'SESSION_SCOPE_CHANGED', message: 'Scope changed' },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);

    // Fail closed before /me or login
    await expect(api.requestHr('/api/v1/hr/company', { method: 'GET' })).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await api.me();
    expect(api.getVerifiedActor()).toEqual({ id: 'admin', role: 'admin', companyId: 'company-1' });

    await api.requestHr('/api/v1/hr/company', { method: 'GET' });
    const [hrUrl, hrInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(hrUrl).toBe('/api/v1/hr/company');
    expect(hrInit.credentials).toBe('same-origin');
    expect(hrInit.cache).toBe('no-store');
    const hrHeaders = new Headers(hrInit.headers);
    expect(hrHeaders.get('X-Dawam-CSRF')).toBe('csrf-hr-1');
    expect(hrHeaders.get('X-Dawam-HR-Context')).toBe('["admin","company-1","admin",null]');

    await expect(
      api.requestHr('/api/v1/hr/company/update', { method: 'POST', body: '{}' }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'SESSION_SCOPE_CHANGED',
    });
    expect(api.getCsrfToken()).toBeNull();
    expect(api.getVerifiedActor()).toBeNull();
  });

  it('F02: classifies response-body stream interruption as NETWORK_ERROR with isNetworkError=true', async () => {
    const interruptedResponse = {
      ok: true,
      status: 200,
      text: vi.fn().mockRejectedValue(new TypeError('Body stream interrupted')),
    } as unknown as Response;

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'admin', role: 'admin', companyId: 'company-1' },
            csrfToken: 'csrf-stream-1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(interruptedResponse);

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    await api.me();

    await expect(
      api.requestHr('/api/v1/hr/branches', { method: 'POST', body: '{}' }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 0,
      code: 'NETWORK_ERROR',
      isNetworkError: true,
    });
  });

  it('F01 (r2-A1): sends X-Dawam-CSRF and canonical X-Dawam-HR-Context on all 4 legacy protected endpoints with no cookie-only fallback', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'kiosk', role: 'kiosk', companyId: 'company-1' },
            csrfToken: 'csrf-kiosk-a1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'kiosk', role: 'kiosk', companyId: 'company-1' },
            branch: { id: 'branch-1', name: 'B1' },
            employees: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ events: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            employeeId: 'employee-1',
            month: '2026-12',
            currency: 'IQD',
            policy: 'monthly',
            baseAmount: 0,
            adjustmentsAmount: 0,
            totalAmount: 0,
            workedMinutes: 0,
            warnings: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'e-1',
            clientEventId: 'cid-k1',
            employeeId: 'employee-1',
            kind: 'IN',
            occurredAt: '2026-12-20T08:00:00.000Z',
            source: 'KIOSK',
            verification: 'DEMO_PIN',
            status: 'ACCEPTED',
            receivedAt: '2026-12-20T08:00:01.000Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);

    // Fail closed with zero fetch calls before verified proof (no cookie-only fallback)
    await expect(api.bootstrap()).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    await expect(api.listAttendance()).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    await expect(api.payrollPreview('employee-1', '2026-12')).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
    await expect(
      api.postAttendanceEvent({
        clientEventId: 'cid-k0',
        employeeId: 'employee-1',
        kind: 'IN',
        occurredAt: '2026-12-20T08:00:00.000Z',
        source: 'KIOSK',
        verification: 'DEMO_PIN',
      }),
    ).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    expect(fetchMock).not.toHaveBeenCalled();

    await api.me();
    await api.bootstrap();
    await api.listAttendance();
    await api.payrollPreview('employee-1', '2026-12');
    await api.postAttendanceEvent({
      clientEventId: 'cid-k1',
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-20T08:00:00.000Z',
      source: 'KIOSK',
      verification: 'DEMO_PIN',
    });

    for (const callIdx of [1, 2, 3, 4]) {
      const [, init] = fetchMock.mock.calls[callIdx] as [string, RequestInit];
      const headers = new Headers(init.headers);
      expect(headers.get('X-Dawam-CSRF')).toBe('csrf-kiosk-a1');
      expect(headers.get('X-Dawam-HR-Context')).toBe('["kiosk","company-1","kiosk",null]');
      expect(init.cache).toBe('no-store');
      expect(init.credentials).toBe('same-origin');
    }
  });

  it('F01 (r2-A1): never borrows another actor or rotated A-B-A proof from concurrent /me results and rejects stale proof', async () => {
    const fetchMock = vi
      .fn()
      // 1. Login as actor A
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-A1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 2. Concurrent /me returns actor B on shared cookie
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-2', role: 'employee', companyId: 'company-1', employeeId: 'employee-2' },
            csrfToken: 'csrf-B1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 3. Re-login as actor A (A-B-A)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-A1-again',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 4. Concurrent /me returns actor A with rotated token csrf-A2 (A-B-A rotation)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-A2-rotated',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    await api.login({ username: 'employee-1', password: 'synthetic-password-123' });

    // Stale expectedActor or stale csrfToken fails closed before fetch
    await expect(
      api.listAttendance({
        expectedActor: { id: 'employee-2', role: 'employee', companyId: 'company-1', employeeId: 'employee-2' },
      }),
    ).rejects.toMatchObject({ status: 409, code: 'SESSION_SCOPE_CHANGED' });
    await expect(api.listAttendance({ csrfToken: 'csrf-stale' })).rejects.toMatchObject({
      status: 403,
      code: 'CSRF_INVALID',
    });

    // Concurrent /me observes actor B -> activeProof is invalidated (NOT overwritten with B's proof!)
    const meB = await api.me();
    expect(meB.actor.id).toBe('employee-2');
    expect(api.getActiveProof()).toBeNull();
    await expect(api.listAttendance()).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Explicit generation advance + adoptSession binds B cleanly in new generation
    api.advanceSessionGeneration({ preserveCsrf: 'none' });
    expect(api.adoptSession(meB)).toBe(true);
    expect(api.getCsrfToken()).toBe('csrf-B1');

    // Now test A-B-A rotation: activeProof has csrf-A1-again, concurrent /me returns csrf-A2-rotated
    api.advanceSessionGeneration({ preserveCsrf: 'none' });
    await api.login({ username: 'employee-1', password: 'synthetic-password-123' });
    expect(api.getCsrfToken()).toBe('csrf-A1-again');

    const meA2 = await api.me();
    expect(meA2.csrfToken).toBe('csrf-A2-rotated');
    // Proof is cleared rather than silently mutating in-place for concurrent callers
    expect(api.getActiveProof()).toBeNull();
    await expect(api.bootstrap()).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
  });

  it('F01 (r2-A1): keeps proof invalidated across TWO consecutive B /me responses and TWO rotated A /me responses, blocking HR reads/writes before dispatch', async () => {
    const actorA = { id: 'admin', role: 'admin' as const, companyId: 'company-1' };
    const actorB = { id: 'accountant', role: 'accountant' as const, companyId: 'company-1' };

    const fetchMock = vi
      .fn()
      // 1. Login as actor A (csrf-A1)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ actor: actorA, csrfToken: 'csrf-A1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 2. First concurrent /me returns B (csrf-B1)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ actor: actorB, csrfToken: 'csrf-B1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 3. SECOND concurrent /me ALSO returns B (csrf-B1) — must NOT repopulate activeProof!
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ actor: actorB, csrfToken: 'csrf-B1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 4. Fresh login as actor A (csrf-A1b) in a new generation
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ actor: actorA, csrfToken: 'csrf-A1b' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 5. First concurrent /me returns rotated A (csrf-A2)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ actor: actorA, csrfToken: 'csrf-A2' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 6. SECOND concurrent /me ALSO returns rotated A (csrf-A2) — must NOT repopulate activeProof!
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ actor: actorA, csrfToken: 'csrf-A2' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    const hr = createHrClient(api);

    await api.login({ username: 'admin', password: 'synthetic-password-123' });
    const genA = api.getSessionGeneration();
    const optsA = { generation: genA, expectedActor: actorA, csrfToken: 'csrf-A1' };

    // Two consecutive B /me responses in A's generation
    await api.me();
    expect(api.getActiveProof()).toBeNull();
    const secondMeB = await api.me();
    expect(secondMeB.actor.id).toBe('accountant');
    expect(api.getActiveProof()).toBeNull();

    // HR reads and writes bound to A (and even unbound calls) MUST be blocked BEFORE dispatch
    await expect(hr.getCompany(optsA)).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    await expect(hr.listEmployees({ page: 1 }, optsA)).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
    await expect(
      hr.updateCompany(
        { displayName: 'Should Not Send', preferredLocale: 'ar', accent: 'blue', version: 1 },
        optsA,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    await expect(
      hr.createBranch({ id: '22222222-2222-4222-8222-222222222222', name: 'Blocked' }, optsA),
    ).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    // Even if caller omitted options, poisoned generation blocks before dispatch
    await expect(hr.getCompany()).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Even after advancing generation and adopting B, A's stale optsA is still blocked BEFORE dispatch
    api.advanceSessionGeneration({ preserveCsrf: 'none' });
    expect(api.adoptSession(secondMeB)).toBe(true);
    await expect(hr.listEmployees({ page: 1 }, optsA)).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
    await expect(
      hr.updateCompany(
        { displayName: 'Wrong Actor', preferredLocale: 'ar', accent: 'blue', version: 1 },
        { generation: api.getSessionGeneration(), expectedActor: actorA, csrfToken: 'csrf-A1' },
      ),
    ).rejects.toMatchObject({ status: 409, code: 'SESSION_SCOPE_CHANGED' });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Now test TWO consecutive rotated A /me responses (csrf-A2) while UI expects A (csrf-A1b)
    api.advanceSessionGeneration({ preserveCsrf: 'none' });
    await api.login({ username: 'admin', password: 'synthetic-password-123' });
    const genA2 = api.getSessionGeneration();
    const optsA1b = { generation: genA2, expectedActor: actorA, csrfToken: 'csrf-A1b' };

    await api.me();
    expect(api.getActiveProof()).toBeNull();
    const secondMeA2 = await api.me();
    expect(secondMeA2.csrfToken).toBe('csrf-A2');
    expect(api.getActiveProof()).toBeNull();

    // HR reads and writes bound to A1b are blocked BEFORE dispatch
    await expect(hr.listBranches({ page: 1 }, optsA1b)).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
    await expect(
      hr.createDepartment({ id: '33333333-3333-4333-8333-333333333333', name: 'Blocked' }, optsA1b),
    ).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    expect(fetchMock).toHaveBeenCalledTimes(6);

    // Even if rotated A2 is explicitly adopted in same/new gen, old csrf-A1b option is blocked before dispatch
    api.adoptSession(secondMeA2);
    await expect(
      hr.listBranches({ page: 1 }, { generation: api.getSessionGeneration(), expectedActor: actorA, csrfToken: 'csrf-A1b' }),
    ).rejects.toMatchObject({ status: 403, code: 'CSRF_INVALID' });
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });
});
