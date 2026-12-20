import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import swSource from '../public/sw.js?raw';
import viteConfigSource from '../vite.config.ts?raw';
import App, { PENDING_LOGOUT_STORAGE_KEY } from './App';
import { ApiClientError, HttpDawamApi } from './api/client';
import { FixtureDawamApi } from './api/fixtureClient';
import { DawamApi } from './api/types';
import { PunchCard } from './components/PunchCard';
import { IndexedDbOutbox } from './outbox/indexedDbOutbox';

function freshOutbox(name: string) {
  return new IndexedDbOutbox(`app_v2_test_${name}_${Date.now()}_${Math.random().toString(16).slice(2)}`);
}

describe('Dawam V2-002 App', () => {
  afterEach(() => {
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    localStorage.clear();
    sessionStorage.clear();
  });

  it('gates protected views behind /me and renders Arabic RTL login without demo actor/fixture selectors', async () => {
    const api = new FixtureDawamApi(); // unauthenticated initially
    const meSpy = vi.spyOn(api, 'me');
    const bootstrapSpy = vi.spyOn(api, 'bootstrap');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('gate-401')} />);

    expect(await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
    expect(meSpy).toHaveBeenCalledTimes(1);
    expect(bootstrapSpy).not.toHaveBeenCalled();

    // No demo actor selector or fixture mode selector in V2 UI.
    expect(screen.queryByLabelText(/الممثل التجريبي/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/مصدر البيانات/)).not.toBeInTheDocument();
    expect(screen.queryByText(/سجل الحضور على الخادم/)).not.toBeInTheDocument();
    expect(screen.queryByText(/معاينة الرواتب التجريبية/)).not.toBeInTheDocument();
  });

  it('handles login success, invalid credentials (401), and rate-limit lock (429)', async () => {
    const api = new FixtureDawamApi();
    const loginSpy = vi.spyOn(api, 'login');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('login-states')} />);
    await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ });

    // Invalid credentials
    await user.type(screen.getByLabelText(/اسم المستخدم/), 'employee-1');
    await user.type(screen.getByLabelText(/كلمة المرور/), 'wrong-password');
    await user.click(screen.getByRole('button', { name: /^تسجيل الدخول$/ }));

    const invalidAlert = await screen.findByRole('alert');
    expect(invalidAlert).toHaveAttribute('data-error-kind', 'invalid');
    expect(invalidAlert).toHaveTextContent(/فشل تسجيل الدخول/);

    // Rate-limit / locked state (429)
    loginSpy.mockRejectedValueOnce(
      new ApiClientError('محاولات كثيرة جداً', { status: 429, code: 'AUTH_RATE_LIMIT' }),
    );
    await user.click(screen.getByRole('button', { name: /^تسجيل الدخول$/ }));
    const lockedAlert = await screen.findByRole('alert');
    expect(lockedAlert).toHaveAttribute('data-error-kind', 'locked');
    expect(lockedAlert).toHaveTextContent(/الحساب مقيد مؤقتاً/);

    // Valid login
    await user.clear(screen.getByLabelText(/كلمة المرور/));
    await user.type(screen.getByLabelText(/كلمة المرور/), 'synthetic-pass-12345');
    await user.click(screen.getByRole('button', { name: /^تسجيل الدخول$/ }));

    expect(await screen.findByText(/جلسة موثقة \(employee\)/)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /سجل حضوري المسجل على الخادم/ })).toBeInTheDocument();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('enforces kiosk UI scope (no payroll or attendance log) from server-derived role', async () => {
    const api = new FixtureDawamApi('kiosk');
    render(<App injectedApi={api} injectedOutbox={freshOutbox('kiosk')} />);

    expect(
      await screen.findByRole('heading', { name: /كشك الفرع — تسجيل حضور اصطناعي/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/نطاق الكشك التجريبي/)).toBeInTheDocument();
    expect(screen.queryByText(/معاينة الرواتب التجريبية/)).not.toBeInTheDocument();
    expect(screen.queryByText(/سجل الحضور على الخادم/)).not.toBeInTheDocument();
    expect((screen.getByLabelText(/طريقة التحقق التجريبية/) as HTMLSelectElement).value).toBe('DEMO_PIN');
  });

  it('allows admin to view tenant attendance and payroll preview in IQD', async () => {
    const api = new FixtureDawamApi('admin');
    render(<App injectedApi={api} injectedOutbox={freshOutbox('admin')} />);

    expect(await screen.findByRole('heading', { name: /سجل الحضور على الخادم/ })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /معاينة الرواتب التجريبية/ })).toBeInTheDocument();
    expect((await screen.findAllByText(/د\.ع/)).length).toBeGreaterThanOrEqual(3);
  });

  it('fails closed on offline cold load and blocks login/submission', async () => {
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    const api = new FixtureDawamApi('employee-1');
    const meSpy = vi.spyOn(api, 'me');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('cold-offline')} />);

    expect(await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
    expect(meSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^تسجيل الدخول$/ })).toBeDisabled();
    expect(screen.queryByText(/تسجيل الحضور والانصراف/)).not.toBeInTheDocument();
  });

  it('clears sensitive state on logout and locks UI on offline logout until online completion', async () => {
    const api = new FixtureDawamApi('employee-1');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('offline-logout')} />);
    await screen.findByRole('heading', { name: /سجل حضوري المسجل على الخادم/ });

    // Go offline before logout
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    await user.click(screen.getByRole('button', { name: /تسجيل الخروج/ }));

    expect(
      await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/سجل حضوري المسجل على الخادم/)).not.toBeInTheDocument();
    expect(screen.queryByText(/معاينة الرواتب التجريبية/)).not.toBeInTheDocument();

    const completeBtn = screen.getByRole('button', { name: /إكمال تسجيل الخروج/ });
    expect(completeBtn).toBeDisabled();

    // Reconnect and complete server revocation
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    expect(completeBtn).not.toBeDisabled();
    await user.click(completeBtn);

    expect(await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
  });

  it('queues offline punch in authenticated tab, isolates across accounts, and replays after same-actor reauth', async () => {
    const outbox = freshOutbox('cross-account-replay');
    const api = new FixtureDawamApi('employee-1');
    const postSpy = vi.spyOn(api, 'postAttendanceEvent');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={outbox} />);
    await screen.findByText(/تسجيل الحضور والانصراف/);

    // Go offline in authenticated tab and queue a punch as employee-1
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));

    let queuedId = '';
    await waitFor(async () => {
      const items = await outbox.list({
        companyId: 'company-1',
        actorId: 'employee-1',
        apiOrigin: window.location.origin,
      });
      expect(items).toHaveLength(1);
      expect(items[0].status).toBe('pending');
      queuedId = items[0].clientEventId;
    });
    expect(postSpy).not.toHaveBeenCalled();

    // Simulate logout (online) and login as employee-2
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    // Note: test logout before triggering online event by clicking logout while online state is false -> or reset session
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    // Wait for employee-1 replay on reconnect
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(postSpy.mock.calls[0][0].clientEventId).toBe(queuedId);
    });

    // Now test cross-account isolation: queue another item for employee-1 offline, logout, login as employee-2
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    await user.click(screen.getByRole('button', { name: /تسجيل خروج \(OUT\)/ }));

    let emp1PendingId = '';
    await waitFor(async () => {
      const items = await outbox.list({
        companyId: 'company-1',
        actorId: 'employee-1',
        apiOrigin: window.location.origin,
      });
      const pending = items.find((i) => i.status === 'pending');
      expect(pending).toBeDefined();
      emp1PendingId = pending!.clientEventId;
    });

    // Lock via offline logout, come online, complete logout, and sign in as employee-2
    await user.click(screen.getByRole('button', { name: /تسجيل الخروج/ }));
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await user.click(await screen.findByRole('button', { name: /إكمال تسجيل الخروج/ }));
    await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ });

    await user.type(screen.getByLabelText(/اسم المستخدم/), 'employee-2');
    await user.type(screen.getByLabelText(/كلمة المرور/), 'synthetic-pass-12345');
    await user.click(screen.getByRole('button', { name: /^تسجيل الدخول$/ }));

    await screen.findByText(/جلسة موثقة \(employee\)/);
    // employee-2 must NOT see or replay employee-1's queued item
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/لا توجد أحداث في صندوق الصادر المحلي حالياً/)).toBeInTheDocument();

    // Logout employee-2 and log back in as employee-1 -> queued item replays!
    await user.click(screen.getByRole('button', { name: /تسجيل الخروج/ }));
    await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ });
    await user.type(screen.getByLabelText(/اسم المستخدم/), 'employee-1');
    await user.type(screen.getByLabelText(/كلمة المرور/), 'synthetic-pass-12345');
    await user.click(screen.getByRole('button', { name: /^تسجيل الدخول$/ }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledTimes(2);
      expect(postSpy.mock.calls[1][0].clientEventId).toBe(emp1PendingId);
    });
  });

  it('halts replay and returns to login on 401 during protected action', async () => {
    const outbox = freshOutbox('401-halt');
    const api: DawamApi = {
      kind: 'api',
      health: vi.fn().mockResolvedValue({ status: 'ok' }),
      login: vi.fn(),
      me: vi.fn().mockResolvedValue({
        actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
        csrfToken: 'csrf-1',
      }),
      logout: vi.fn(),
      bootstrap: vi.fn().mockResolvedValue({
        actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
        branch: { id: 'branch-1', name: 'الفرع التجريبي الأول' },
        employees: [{ id: 'employee-1', displayName: 'موظف ١', companyId: 'company-1', branchId: 'branch-1' }],
      }),
      listAttendance: vi.fn().mockResolvedValue({ events: [] }),
      payrollPreview: vi.fn().mockResolvedValue({
        employeeId: 'employee-1',
        month: '2026-12',
        currency: 'IQD',
        policy: 'monthly',
        baseAmount: 900000,
        adjustmentsAmount: 50000,
        totalAmount: 950000,
        workedMinutes: 0,
        warnings: [],
      }),
      postAttendanceEvent: vi.fn().mockRejectedValue(
        new ApiClientError('Session expired', { status: 401, code: 'AUTH_REQUIRED' }),
      ),
    };
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={outbox} />);
    await screen.findByText(/تسجيل الحضور والانصراف/);

    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));

    expect(await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveAttribute('data-error-kind', 'session_expired');
  });

  it('prevents incompatible submission before enqueue in PunchCard', async () => {
    const onSubmitPunch = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(
      <PunchCard
        mode="employee"
        employees={[
          { id: 'employee-1', displayName: 'موظف ١', companyId: 'company-1', branchId: 'branch-1' },
        ]}
        fixedEmployeeId="employee-1"
        onSubmitPunch={onSubmitPunch}
      />,
    );

    const methodSelect = screen.getByLabelText(/طريقة التحقق التجريبية/) as HTMLSelectElement;
    fireEvent.change(methodSelect, { target: { value: 'DEMO_PIN' } });

    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));
    expect(onSubmitPunch).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('طريقة التحقق غير متوافقة');
  });

  it('excludes /api, /api/*, and /health from service worker cache and uses isolated v4 own-cache lookup', () => {
    expect(swSource).toContain("const SHELL_CACHE = 'dawam-shell-v4'");
    expect(swSource).toContain("url.pathname === '/api' || url.pathname.startsWith('/api/')");
    expect(swSource).toContain("url.pathname === '/health'");
    expect(swSource).toContain("request.headers.has('X-Dawam-CSRF')");
    expect(swSource).toContain("request.headers.has('X-Dawam-HR-Context')");
    expect(swSource).not.toContain('caches.match(');
    expect(swSource).toContain('event.waitUntil(safeCachePut(');
  });

  it('enforces strictPort 5175 on loopback 127.0.0.1 for server and preview with /api and /health proxy to 3003', () => {
    expect(viteConfigSource).toContain("host: '127.0.0.1'");
    expect(viteConfigSource).toContain('port: 5175');
    expect(viteConfigSource).toContain('strictPort: true');
    expect(viteConfigSource).toContain("target: 'http://127.0.0.1:3003'");
    expect(viteConfigSource).toContain('preview:');
    expect(viteConfigSource).toContain('proxy: API_PROXY');
  });

  it('sends X-Dawam-CSRF on online logout, keeps lock on 403 CSRF_INVALID, and persists offline logout lock across reloads', async () => {
    const fetchMock = vi
      .fn()
      // 1. Initial /me
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-emp1-a',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 2. bootstrap
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            branch: { id: 'branch-1', name: 'الفرع التجريبي الأول' },
            employees: [{ id: 'employee-1', displayName: 'موظف ١', companyId: 'company-1', branchId: 'branch-1' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 3. listAttendance
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ events: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // 4. payrollPreview
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            employeeId: 'employee-1',
            month: '2026-12',
            currency: 'IQD',
            policy: 'monthly',
            baseAmount: 900000,
            adjustmentsAmount: 50000,
            totalAmount: 950000,
            workedMinutes: 0,
            warnings: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 5. First logout attempt returns 403 CSRF_INVALID -> must NOT unlock!
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'CSRF_INVALID', message: 'Invalid CSRF' } }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 6. On completion after reload: /me refreshes CSRF
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: 'csrf-emp1-fresh',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      // 7. Completion /logout succeeds with 204
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    const user = userEvent.setup();

    const { unmount } = render(<App injectedApi={api} injectedOutbox={freshOutbox('logout-csrf-persist')} />);
    await screen.findByRole('heading', { name: /سجل حضوري المسجل على الخادم/ });

    await user.click(screen.getByRole('button', { name: /تسجيل الخروج/ }));

    // Verify X-Dawam-CSRF was sent on the logout request
    const [logoutUrl, logoutInit] = fetchMock.mock.calls[4] as [string, RequestInit];
    expect(logoutUrl).toBe('/api/v1/auth/logout');
    expect(new Headers(logoutInit.headers).get('X-Dawam-CSRF')).toBe('csrf-emp1-a');

    // 403 CSRF_INVALID must keep UI locked and preserve non-sensitive pending logout marker
    expect(
      await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
    ).toBeInTheDocument();
    expect(localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY)).toBe('1');
    // Only the non-sensitive pending logout marker is stored; no tokens or credentials
    expect(localStorage.length).toBe(1);

    // Simulate page reload by unmounting and rendering a fresh App instance
    unmount();
    render(<App injectedApi={api} injectedOutbox={freshOutbox('logout-csrf-persist-reload')} />);

    expect(
      await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
    ).toBeInTheDocument();
    // /me was NOT called on reload while lock marker is active
    expect(fetchMock).toHaveBeenCalledTimes(5);

    // Complete logout online: calls /me for fresh CSRF, then /logout with fresh CSRF
    await user.click(screen.getByRole('button', { name: /إكمال تسجيل الخروج/ }));
    expect(await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
    expect(localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY)).toBeNull();

    const [completeLogoutUrl, completeLogoutInit] = fetchMock.mock.calls[6] as [string, RequestInit];
    expect(completeLogoutUrl).toBe('/api/v1/auth/logout');
    expect(new Headers(completeLogoutInit.headers).get('X-Dawam-CSRF')).toBe('csrf-emp1-fresh');
  });

  it('ignores delayed bootstrap responses from a prior session after logout', async () => {
    let resolveDelayedBootstrap!: (value: Awaited<ReturnType<DawamApi['bootstrap']>>) => void;
    const delayedBootstrapPromise = new Promise<Awaited<ReturnType<DawamApi['bootstrap']>>>((resolve) => {
      resolveDelayedBootstrap = resolve;
    });

    const api: DawamApi = {
      kind: 'api',
      health: vi.fn().mockResolvedValue({ status: 'ok' }),
      login: vi.fn(),
      me: vi.fn().mockResolvedValue({
        actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
        csrfToken: 'csrf-1',
      }),
      logout: vi.fn().mockResolvedValue(undefined),
      bootstrap: vi.fn().mockReturnValueOnce(delayedBootstrapPromise),
      listAttendance: vi.fn().mockResolvedValue({ events: [] }),
      payrollPreview: vi.fn(),
      postAttendanceEvent: vi.fn(),
    };
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('stale-bootstrap-race')} />);
    await screen.findByText(/تسجيل الخروج/);

    // Logout while bootstrap() is still in flight
    await user.click(screen.getByRole('button', { name: /تسجيل الخروج/ }));
    await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ });

    // Now resolve the delayed bootstrap from the old session
    await act(async () => {
      resolveDelayedBootstrap({
        actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
        branch: { id: 'branch-1', name: 'الفرع المسرب' },
        employees: [{ id: 'employee-1', displayName: 'موظف ١', companyId: 'company-1', branchId: 'branch-1' }],
      });
    });

    // Old branch name / protected UI must NOT appear
    expect(screen.queryByText(/الفرع المسرب/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
  });

  it('fails closed without claiming durable lock when localStorage setItem/getItem fails', async () => {
    const api = new FixtureDawamApi('employee-1');
    const user = userEvent.setup();

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    const { unmount } = render(<App injectedApi={api} injectedOutbox={freshOutbox('storage-fail')} />);
    await screen.findByRole('heading', { name: /سجل حضوري المسجل على الخادم/ });

    // Go offline and logout while localStorage.setItem throws
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    await user.click(screen.getByRole('button', { name: /تسجيل الخروج/ }));

    expect(
      await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/قفل مؤقت في الذاكرة فقط/)).toBeInTheDocument();
    expect(screen.getByText(/لن يستمر القفل تلقائياً بعد إعادة التحميل/)).toBeInTheDocument();

    setItemSpy.mockRestore();
    unmount();

    // Also verify readPendingLogoutMarker error on mount fails closed without calling /me
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError');
    });
    const meSpy = vi.spyOn(api, 'me');

    render(<App injectedApi={api} injectedOutbox={freshOutbox('storage-read-fail')} />);
    expect(
      await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/قفل مؤقت في الذاكرة فقط/)).toBeInTheDocument();
    expect(meSpy).not.toHaveBeenCalled();

    getItemSpy.mockRestore();
  });
});
