import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import swSource from '../public/sw.js?raw';
import viteConfigSource from '../vite.config.ts?raw';
import App, {
  PENDING_LOGOUT_STORAGE_KEY,
  SESSION_ABSOLUTE_TIMEOUT_MS,
  SESSION_IDLE_TIMEOUT_MS,
  V4_TAB_SIGNAL_CHANNEL,
} from './App';
import { ApiClientError, HttpDawamApi } from './api/client';
import { FixtureDawamApi } from './api/fixtureClient';
import { DawamApi } from './api/types';
import { PayrollPanel } from './components/PayrollPanel';
import { PunchCard } from './components/PunchCard';
import { IndexedDbOutbox } from './outbox/indexedDbOutbox';
import { formatIqd } from './utils/format';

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

    expect(await screen.findByText(/جلسة موثقة · موظف \(employee\)/)).toBeInTheDocument();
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

    await screen.findByDisplayValue('موظف تجريبي ٢ (اصطناعي)');
    // employee-2 must NOT see or replay employee-1's queued item
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/لا توجد أحداث في صندوق الصادر المحلي حالياً/)).toBeInTheDocument();

    // Logout employee-2 and log back in as employee-1 -> queued item replays!
    const signOut = screen.getByRole('button', { name: /تسجيل الخروج/ });
    await waitFor(() => expect(signOut).toBeEnabled());
    await user.click(signOut);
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
    let logoutAttempts = 0;
    let meCalls = 0;
    let currentCsrf = 'csrf-emp1-a';
    const logoutCalls: Array<[string, RequestInit]> = [];

    const fetchMock = vi.fn().mockImplementation(async (url: string, init: RequestInit = {}) => {
      if (url === '/api/v1/auth/me') {
        meCalls += 1;
        return new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
            csrfToken: currentCsrf,
            sessionRef: 'synthetic-session-reference',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/demo/bootstrap') {
        return new Response(
          JSON.stringify({
            actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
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
            adjustmentsAmount: 50000,
            totalAmount: 950000,
            workedMinutes: 0,
            warnings: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/hr/company') {
        return new Response(
          JSON.stringify({
            id: 'company-1',
            displayName: 'شركة دوام التجريبية ١',
            preferredLocale: 'ar',
            accent: 'blue',
            version: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/v1/auth/logout') {
        logoutAttempts += 1;
        logoutCalls.push([url, init]);
        if (logoutAttempts === 1) {
          // First logout attempt returns 403 CSRF_INVALID -> must NOT unlock!
          currentCsrf = 'csrf-emp1-fresh';
          return new Response(
            JSON.stringify({ error: { code: 'CSRF_INVALID', message: 'Invalid CSRF' } }),
            { status: 403, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    });

    const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
    const user = userEvent.setup();

    const { unmount } = render(<App injectedApi={api} injectedOutbox={freshOutbox('logout-csrf-persist')} />);
    await screen.findByRole('heading', { name: /سجل حضوري المسجل على الخادم/ });

    await user.click(screen.getByRole('button', { name: /تسجيل الخروج/ }));

    // Verify X-Dawam-CSRF was sent on the logout request
    expect(logoutCalls).toHaveLength(1);
    expect(logoutCalls[0][0]).toBe('/api/v1/auth/logout');
    expect(new Headers(logoutCalls[0][1].headers).get('X-Dawam-CSRF')).toBe('csrf-emp1-a');

    // 403 CSRF_INVALID must keep UI locked and preserve non-sensitive pending logout marker
    expect(
      await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
    ).toBeInTheDocument();
    expect(localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY)).toBe('synthetic-session-reference');
    // Only the non-sensitive pending logout marker is stored; no tokens or credentials
    expect(localStorage.length).toBe(1);

    const meCallsBeforeReload = meCalls;

    // Simulate page reload by unmounting and rendering a fresh App instance
    unmount();
    render(<App injectedApi={api} injectedOutbox={freshOutbox('logout-csrf-persist-reload')} />);

    expect(
      await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
    ).toBeInTheDocument();
    // /me was NOT called on reload while lock marker is active
    expect(meCalls).toBe(meCallsBeforeReload);

    // Complete logout online: calls /me for fresh CSRF, then /logout with fresh CSRF
    await user.click(screen.getByRole('button', { name: /إكمال تسجيل الخروج/ }));
    expect(await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
    expect(localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY)).toBeNull();
    expect(meCalls).toBe(meCallsBeforeReload + 1);

    expect(logoutCalls).toHaveLength(2);
    expect(logoutCalls[1][0]).toBe('/api/v1/auth/logout');
    expect(new Headers(logoutCalls[1][1].headers).get('X-Dawam-CSRF')).toBe('csrf-emp1-fresh');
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

  // --- V4-003 Remediation Reproduction & Regression Tests (F01, F03) ---

  it('F01: discards delayed legacy attendance/payroll responses when another tab switches session without broadcast', async () => {
    const api = new FixtureDawamApi('employee-1');
    let resolveDelayedAttendance!: (value: Awaited<ReturnType<DawamApi['listAttendance']>>) => void;

    vi.spyOn(api, 'listAttendance').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelayedAttendance = resolve;
        }),
    );

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f01-delayed-legacy')} />);

    await waitFor(() => {
      expect(resolveDelayedAttendance).toBeDefined();
    });

    // Simulate another tab signing in as employee-2 on the shared cookie (no BroadcastChannel)
    api.switchServerActorForTest({
      id: 'employee-2',
      role: 'employee',
      companyId: 'company-1',
      employeeId: 'employee-2',
    });

    // Delayed response carries foreign employee-2 event while tab still thinks it is employee-1
    await act(async () => {
      resolveDelayedAttendance({
        events: [
          {
            id: 'evt-cross-tab-leak',
            clientEventId: 'leaked-cross-tab-cid',
            employeeId: 'employee-2',
            kind: 'IN',
            occurredAt: '2026-12-20T09:00:00.000Z',
            source: 'PHONE',
            verification: 'DEMO_QR',
            status: 'ACCEPTED',
            receivedAt: '2026-12-20T09:00:02.000Z',
          },
        ],
      });
    });

    // Must detect authority mismatch, discard stale result, and never render leaked cid
    expect(await screen.findByDisplayValue('موظف تجريبي ٢ (اصطناعي)')).toBeInTheDocument();
    expect(screen.queryByText('leaked-cross-tab-cid')).not.toBeInTheDocument();
  });

  it('F01: guards standalone payroll refresh against cross-tab actor/role change and clears stale data', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f01-payroll-refresh')} />);
    expect(await screen.findByRole('heading', { name: /معاينة الرواتب التجريبية/ })).toBeInTheDocument();
    // Wait until initial bootstrap + payroll preview have settled before switching server actor
    await screen.findAllByText(/د\.ع/);

    // Simulate another tab changing server session to kiosk (or employee-2) without broadcast
    api.switchServerActorForTest({
      id: 'employee-2',
      role: 'employee',
      companyId: 'company-1',
      employeeId: 'employee-2',
    });

    const payrollSpy = vi.spyOn(api, 'payrollPreview');
    await user.click(screen.getByRole('button', { name: /تحديث المعاينة/ }));

    // Must detect session switch before/after payroll refresh and switch view to employee-2
    expect(await screen.findByDisplayValue('موظف تجريبي ٢ (اصطناعي)')).toBeInTheDocument();
    // Must not have published employee-1 payroll under employee-2's session
    expect(payrollSpy).not.toHaveBeenCalledWith('employee-1', expect.anything());
  });

  it('F03: clears HR records and locks HR fail-closed on focus/visibility network error even while navigator.onLine is true', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f03-focus-network')} />);
    const nav = await screen.findByRole('navigation', { name: /تنقل مساحة العمل/ });
    await user.click(nav.querySelectorAll('button')[1]); // People
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();

    // navigator.onLine stays true, but /me fails with network error on focus return
    vi.spyOn(api, 'me').mockRejectedValueOnce(
      new ApiClientError('Connection refused', {
        status: 0,
        code: 'NETWORK_ERROR',
        isNetworkError: true,
      }),
    );

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(await screen.findByText(/بيانات الموارد البشرية مقفلة مؤقتاً/)).toBeInTheDocument();
    expect(screen.queryByText('موظف تجريبي ١ (اصطناعي)')).not.toBeInTheDocument();

    // Explicit reconnect /me verification unlocks and reloads
    await user.click(screen.getByRole('button', { name: /التحقق من الجلسة وإعادة التفعيل/ }));
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();
  });

  it('F03: prevents delayed focus /me verification from unlocking HR across an offline transition', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f03-delayed-across-offline')} />);
    const nav = await screen.findByRole('navigation', { name: /تنقل مساحة العمل/ });
    await user.click(nav.querySelectorAll('button')[1]); // People
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();

    // Start a delayed /me via focus while online
    let resolveDelayedMe!: (v: Awaited<ReturnType<DawamApi['me']>>) => void;
    vi.spyOn(api, 'me').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelayedMe = resolve;
        }),
    );

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => {
      expect(resolveDelayedMe).toBeDefined();
    });

    // Transition offline while that /me is still in flight
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(await screen.findByText(/بيانات الموارد البشرية مقفلة مؤقتاً/)).toBeInTheDocument();

    // Come back online and resolve the OLD pre-offline /me -> must NOT unlock HR
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      resolveDelayedMe({
        actor: { id: 'admin', role: 'admin', companyId: 'company-1' },
        csrfToken: 'csrf-old',
      });
    });

    expect(screen.getByText(/بيانات الموارد البشرية مقفلة مؤقتاً/)).toBeInTheDocument();
    expect(screen.queryByText('موظف تجريبي ١ (اصطناعي)')).not.toBeInTheDocument();
  });

  it('F01: discards in-flight standalone payrollPreview result if server session changes mid-request without BroadcastChannel', async () => {
    const origBC = globalThis.BroadcastChannel;
    // Simulate absent BroadcastChannel
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
    try {
      const api = new FixtureDawamApi('admin');
      const user = userEvent.setup();

      render(<App injectedApi={api} injectedOutbox={freshOutbox('f01-inflight-payroll')} />);
      expect(await screen.findByRole('heading', { name: /معاينة الرواتب التجريبية/ })).toBeInTheDocument();

      let resolveDelayedPayroll!: (v: Awaited<ReturnType<DawamApi['payrollPreview']>>) => void;
      vi.spyOn(api, 'payrollPreview').mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDelayedPayroll = resolve;
          }),
      );

      await user.click(screen.getByRole('button', { name: /تحديث المعاينة/ }));
      await waitFor(() => {
        expect(resolveDelayedPayroll).toBeDefined();
      });

      // Another tab signs in as employee-2 while payrollPreview is in flight
      api.switchServerActorForTest({
        id: 'employee-2',
        role: 'employee',
        companyId: 'company-1',
        employeeId: 'employee-2',
      });

      await act(async () => {
        resolveDelayedPayroll({
          employeeId: 'employee-1',
          month: '2026-12',
          currency: 'IQD',
          policy: 'monthly',
          baseAmount: 777777,
          adjustmentsAmount: 0,
          totalAmount: 777777,
          workedMinutes: 0,
          warnings: ['STALE_PAYROLL_LEAK'],
        });
      });

      expect(await screen.findByDisplayValue('موظف تجريبي ٢ (اصطناعي)')).toBeInTheDocument();
      expect(screen.queryByText('STALE_PAYROLL_LEAK')).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(globalThis, 'BroadcastChannel', { value: origBC, configurable: true });
    }
  });

  it('F03: locks HR on visibilitychange network error while online and prevents delayed reconnect /me from unlocking across offline transition', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('f03-visibility-reconnect')} />);
    const nav = await screen.findByRole('navigation', { name: /تنقل مساحة العمل/ });
    await user.click(nav.querySelectorAll('button')[1]); // People
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();

    // Simulate visibilitychange returning to 'visible' while /me fails with network error
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    vi.spyOn(api, 'me').mockRejectedValueOnce(
      new ApiClientError('Gateway timeout', { status: 0, code: 'NETWORK_ERROR', isNetworkError: true }),
    );
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(await screen.findByText(/بيانات الموارد البشرية مقفلة مؤقتاً/)).toBeInTheDocument();
    expect(screen.queryByText('موظف تجريبي ١ (اصطناعي)')).not.toBeInTheDocument();

    // Start explicit reconnect /me, then go offline before it resolves -> must NOT unlock!
    let resolveDelayedReconnect!: (v: Awaited<ReturnType<DawamApi['me']>>) => void;
    vi.spyOn(api, 'me').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelayedReconnect = resolve;
        }),
    );

    await user.click(screen.getByRole('button', { name: /التحقق من الجلسة وإعادة التفعيل/ }));
    await waitFor(() => {
      expect(resolveDelayedReconnect).toBeDefined();
    });

    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      resolveDelayedReconnect({
        actor: { id: 'admin', role: 'admin', companyId: 'company-1' },
        csrfToken: 'csrf-stale-reconnect',
      });
    });

    // Must remain locked until a fresh post-offline /me succeeds
    expect(screen.getByText(/بيانات الموارد البشرية مقفلة مؤقتاً/)).toBeInTheDocument();
    expect(screen.queryByText('موظف تجريبي ١ (اصطناعي)')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /التحقق من الجلسة وإعادة التفعيل/ }));
    expect(await screen.findByText('موظف تجريبي ١ (اصطناعي)')).toBeInTheDocument();
  });

  it('F01 (r2-A1): detects A-B-A same-actor session rotation without BroadcastChannel during payroll refresh and sends proof on kiosk bootstrap', async () => {
    const origBC = globalThis.BroadcastChannel;
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
    try {
      // 1. A-B-A rotation: employee-1 starts with csrf-A1, another tab logs out/in as employee-1 (csrf-A2)
      let currentServerCsrf = 'csrf-A1';
      let payrollResolve!: (res: Response) => void;
      const bootstrapHeadersSeen: Array<{ csrf: string | null; ctx: string | null }> = [];

      const fetchMock = vi.fn().mockImplementation((url: string, init: RequestInit = {}) => {
        const headers = new Headers(init.headers);
        if (url === '/api/v1/auth/me') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
                csrfToken: currentServerCsrf,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url === '/api/v1/demo/bootstrap') {
          bootstrapHeadersSeen.push({
            csrf: headers.get('X-Dawam-CSRF'),
            ctx: headers.get('X-Dawam-HR-Context'),
          });
          return Promise.resolve(
            new Response(
              JSON.stringify({
                actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
                branch: { id: 'branch-1', name: 'الفرع التجريبي الأول' },
                employees: [{ id: 'employee-1', displayName: 'موظف ١', companyId: 'company-1', branchId: 'branch-1' }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url === '/api/v1/attendance') {
          return Promise.resolve(
            new Response(JSON.stringify({ events: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.startsWith('/api/v1/payroll/preview')) {
          if (currentServerCsrf === 'csrf-A1' && !payrollResolve) {
            return Promise.resolve(
              new Response(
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
              ),
            );
          }
          if (currentServerCsrf === 'csrf-A1-wait') {
            return new Promise<Response>((resolve) => {
              payrollResolve = resolve;
            });
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({
                employeeId: 'employee-1',
                month: '2026-12',
                currency: 'IQD',
                policy: 'monthly',
                baseAmount: 950000,
                adjustmentsAmount: 0,
                totalAmount: 950000,
                workedMinutes: 0,
                warnings: [],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.startsWith('/api/v1/payroll/advances')) {
          return Promise.resolve(
            new Response(JSON.stringify({ advances: [], totalAmount: 0 }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url === '/api/v1/hr/company') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                id: 'company-1',
                displayName: 'شركة دوام التجريبية ١',
                preferredLocale: 'ar',
                accent: 'blue',
                timezone: 'Asia/Baghdad',
                maxShiftHours: 16,
                version: 1,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      });

      const api = new HttpDawamApi('', fetchMock as unknown as typeof fetch);
      const user = userEvent.setup();
      const { unmount } = render(<App injectedApi={api} injectedOutbox={freshOutbox('f01-aba-rotation')} />);
      await screen.findByRole('heading', { name: /معاينة الرواتب التجريبية/ });
      await screen.findAllByText(/د\.ع/);

      expect(bootstrapHeadersSeen[0]).toEqual({
        csrf: 'csrf-A1',
        ctx: '["employee-1","company-1","employee","employee-1"]',
      });

      // Trigger standalone payroll refresh, then rotate server session A1 -> B -> A2 mid-flight
      currentServerCsrf = 'csrf-A1-wait';
      // Pre-check /me still returns csrf-A1 so payrollPreview dispatches
      const origMe = api.me.bind(api);
      vi.spyOn(api, 'me').mockImplementationOnce(async () => ({
        actor: { id: 'employee-1', role: 'employee', companyId: 'company-1', employeeId: 'employee-1' },
        csrfToken: 'csrf-A1',
      }));
      await user.click(screen.getByRole('button', { name: /تحديث المعاينة/ }));
      await waitFor(() => {
        expect(payrollResolve).toBeDefined();
      });

      // Server finishes A-B-A rotation to csrf-A2
      currentServerCsrf = 'csrf-A2';
      vi.spyOn(api, 'me').mockImplementation(origMe);

      await act(async () => {
        payrollResolve(
          new Response(
            JSON.stringify({
              employeeId: 'employee-1',
              month: '2026-12',
              currency: 'IQD',
              policy: 'monthly',
              baseAmount: 123456,
              adjustmentsAmount: 0,
              totalAmount: 123456,
              workedMinutes: 0,
              warnings: ['ABA_STALE_RESULT'],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      });

      // Must discard ABA_STALE_RESULT and adopt csrf-A2 in a fresh generation
      expect(await screen.findByText(/تم اكتشاف تغير نطاق الجلسة/)).toBeInTheDocument();
      expect(screen.queryByText('ABA_STALE_RESULT')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(api.getCsrfToken()).toBe('csrf-A2');
      });
      unmount();

      // 2. Kiosk bootstrap sends X-Dawam-CSRF + canonical X-Dawam-HR-Context
      const kioskHeaders: Array<{ csrf: string | null; ctx: string | null }> = [];
      const kioskFetch = vi.fn().mockImplementation((url: string, init: RequestInit = {}) => {
        const headers = new Headers(init.headers);
        if (url === '/api/v1/auth/me') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                actor: { id: 'kiosk', role: 'kiosk', companyId: 'company-1' },
                csrfToken: 'csrf-kiosk-boot',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url === '/api/v1/demo/bootstrap') {
          kioskHeaders.push({
            csrf: headers.get('X-Dawam-CSRF'),
            ctx: headers.get('X-Dawam-HR-Context'),
          });
          return Promise.resolve(
            new Response(
              JSON.stringify({
                actor: { id: 'kiosk', role: 'kiosk', companyId: 'company-1' },
                branch: { id: 'branch-1', name: 'الفرع التجريبي الأول' },
                employees: [],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.startsWith('/api/v1/payroll/advances')) {
          return Promise.resolve(
            new Response(JSON.stringify({ advances: [], totalAmount: 0 }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url === '/api/v1/hr/company') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                id: 'company-1',
                displayName: 'شركة دوام التجريبية ١',
                preferredLocale: 'ar',
                accent: 'blue',
                timezone: 'Asia/Baghdad',
                maxShiftHours: 16,
                version: 1,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      });

      const kioskApi = new HttpDawamApi('', kioskFetch as unknown as typeof fetch);
      render(<App injectedApi={kioskApi} injectedOutbox={freshOutbox('f01-kiosk-proof')} />);
      await screen.findByText(/نطاق الكشك التجريبي/);
      await waitFor(() => {
        expect(kioskHeaders[0]).toEqual({
          csrf: 'csrf-kiosk-boot',
          ctx: '["kiosk","company-1","kiosk",null]',
        });
      });
    } finally {
      Object.defineProperty(globalThis, 'BroadcastChannel', { value: origBC, configurable: true });
    }
  });

  // --- MVP-WEB-FIX-001 Regression Tests (QA #3, #4, #5, #13) ---

  it('QA #3: locks an authenticated second tab on cross-tab offline logout via BroadcastChannel and storage events, blocking attendance/payroll and punching', async () => {
    const outbox = freshOutbox('qa3-cross-tab-offline-logout');
    const api = new FixtureDawamApi('employee-1');
    const postSpy = vi.spyOn(api, 'postAttendanceEvent');

    // Mock BroadcastChannel so we can simulate Tab 1 signalling Tab 2 while offline.
    const listeners: Array<() => void> = [];
    class FakeBroadcastChannel {
      name: string;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      constructor(name: string) {
        this.name = name;
        listeners.push(() => {
          this.onmessage?.(new MessageEvent('message', { data: { type: 'session_changed' } }));
        });
      }
      postMessage() {}
      close() {}
    }
    const origBC = globalThis.BroadcastChannel;
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      value: FakeBroadcastChannel,
      configurable: true,
    });

    try {
      const { unmount } = render(<App injectedApi={api} injectedOutbox={outbox} />);
      expect(await screen.findByRole('heading', { name: /سجل حضوري المسجل على الخادم/ })).toBeInTheDocument();
      expect(await screen.findByTestId('payroll-preview-scope')).toBeInTheDocument();

      // Tab 1 goes offline, writes pending logout marker, and broadcasts session_changed.
      Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
      localStorage.setItem(PENDING_LOGOUT_STORAGE_KEY, '1');
      await act(async () => {
        window.dispatchEvent(new Event('offline'));
        for (const notify of listeners) notify();
      });

      // Tab 2 must immediately enter offline_logout_locked and wipe attendance, payroll, and PunchCard.
      expect(
        await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/سجل حضوري المسجل على الخادم/)).not.toBeInTheDocument();
      expect(screen.queryByTestId('payroll-preview-scope')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /تسجيل دخول \(IN\)/ })).not.toBeInTheDocument();
      expect(postSpy).not.toHaveBeenCalled();

      unmount();
      localStorage.clear();
      Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });

      // Also verify cross-tab offline logout via window storage event when BroadcastChannel is absent.
      Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
      const api2 = new FixtureDawamApi('admin');
      render(<App injectedApi={api2} injectedOutbox={freshOutbox('qa3-storage-event')} />);
      expect(await screen.findByRole('heading', { name: /سجل الحضور على الخادم/ })).toBeInTheDocument();
      expect(await screen.findByTestId('payroll-preview-scope')).toBeInTheDocument();

      localStorage.setItem(PENDING_LOGOUT_STORAGE_KEY, '1');
      await act(async () => {
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: PENDING_LOGOUT_STORAGE_KEY,
            newValue: '1',
          }),
        );
      });

      expect(
        await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة/ }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/سجل الحضور على الخادم/)).not.toBeInTheDocument();
      expect(screen.queryByTestId('payroll-preview-scope')).not.toBeInTheDocument();
      expect(V4_TAB_SIGNAL_CHANNEL).toBe('dawam_v4_session_signal');
    } finally {
      Object.defineProperty(globalThis, 'BroadcastChannel', { value: origBC, configurable: true });
    }
  });

  it('QA #4: clears protected attendance and payroll DOM on offline/connectivity lock and reloads after verified reconnect', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('qa4-offline-clear')} />);
    expect(await screen.findByRole('heading', { name: /سجل الحضور على الخادم/ })).toBeInTheDocument();
    expect(await screen.findByTestId('payroll-preview-scope')).toBeInTheDocument();
    expect(screen.getByText('seed-1-in')).toBeInTheDocument();
    expect(screen.getAllByText(formatIqd(900000)).length).toBeGreaterThanOrEqual(1);

    // Go offline -> attendance rows and payroll amounts must disappear immediately from DOM.
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    expect(await screen.findByText(/بيانات الموارد البشرية مقفلة مؤقتاً/)).toBeInTheDocument();
    expect(screen.queryByText('seed-1-in')).not.toBeInTheDocument();
    expect(screen.queryByTestId('payroll-preview-scope')).not.toBeInTheDocument();
    expect(screen.queryByText(formatIqd(900000))).not.toBeInTheDocument();

    // Reconnecting online keeps protected data locked until explicit /me verification.
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText('seed-1-in')).not.toBeInTheDocument();
    expect(screen.queryByTestId('payroll-preview-scope')).not.toBeInTheDocument();

    // Explicit reconnect verification unlocks and reloads fresh attendance & payroll.
    await user.click(screen.getByRole('button', { name: /التحقق من الجلسة وإعادة التفعيل/ }));
    expect(await screen.findByText('seed-1-in')).toBeInTheDocument();
    expect(await screen.findByTestId('payroll-preview-scope')).toBeInTheDocument();
  });

  it('unlocks a peer on marker removal and never revokes a replacement session', async () => {
    const api = new FixtureDawamApi('employee-1');
    const logout = vi.spyOn(api, 'logout');
    localStorage.setItem(PENDING_LOGOUT_STORAGE_KEY, 'older-session-reference');
    const { unmount } = render(<App injectedApi={api} injectedOutbox={freshOutbox('different-session')} />);
    await userEvent.click(await screen.findByRole('button', { name: /إكمال تسجيل الخروج/ }));
    await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ });
    expect(logout).not.toHaveBeenCalled();
    expect((await api.me()).actor.id).toBe('employee-1');
    unmount();

    localStorage.setItem(PENDING_LOGOUT_STORAGE_KEY, 'peer-session');
    render(<App injectedApi={api} injectedOutbox={freshOutbox('peer-marker-removed')} />);
    await screen.findByRole('heading', { name: /تم قفل الواجهة محلياً/ });
    act(() => {
      localStorage.removeItem(PENDING_LOGOUT_STORAGE_KEY);
      window.dispatchEvent(new StorageEvent('storage', { key: PENDING_LOGOUT_STORAGE_KEY, oldValue: 'peer-session' }));
    });
    await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ });
    expect(logout).not.toHaveBeenCalled();
  });

  it('QA #4: expires an unattended focused tab after idle (30m default) and absolute (8h default) timeouts', async () => {
    expect(SESSION_IDLE_TIMEOUT_MS).toBe(30 * 60 * 1000);
    expect(SESSION_ABSOLUTE_TIMEOUT_MS).toBe(8 * 60 * 60 * 1000);

    // 1. Idle expiry wipes protected payroll/attendance on a focused tab without blur/visibilitychange.
    const idleApi = new FixtureDawamApi('admin');
    const { unmount } = render(
      <App
        injectedApi={idleApi}
        injectedOutbox={freshOutbox('qa4-idle-expiry')}
        sessionTimeouts={{ idleMs: 60, absoluteMs: 5000 }}
      />,
    );
    expect(await screen.findByTestId('payroll-preview-scope')).toBeInTheDocument();

    await waitFor(
      () => {
        expect(screen.getByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
      },
      { timeout: 1000 },
    );
    expect(screen.queryByTestId('payroll-preview-scope')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveAttribute('data-error-kind', 'session_expired');
    unmount();

    // 2. Absolute expiry triggers even when user activity keeps resetting the idle timer.
    const absApi = new FixtureDawamApi('employee-1');
    render(
      <App
        injectedApi={absApi}
        injectedOutbox={freshOutbox('qa4-absolute-expiry')}
        sessionTimeouts={{ idleMs: 120, absoluteMs: 180 }}
      />,
    );
    expect(await screen.findByTestId('payroll-preview-scope')).toBeInTheDocument();

    // Keep firing activity every 40ms so idle (120ms) never triggers, verifying absolute (180ms) expires it.
    const activityTicker = window.setInterval(() => {
      window.dispatchEvent(new Event('keydown'));
    }, 40);
    try {
      await waitFor(
        () => {
          expect(screen.getByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();
        },
        { timeout: 1500 },
      );
      expect(screen.queryByTestId('payroll-preview-scope')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveAttribute('data-error-kind', 'session_expired');
    } finally {
      window.clearInterval(activityTicker);
    }
  });

  it('QA #5: clears stale payroll immediately on employee/month change, discards late stale responses, and hides mismatched PayrollPanel previews', async () => {
    const api = new FixtureDawamApi('admin');
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('qa5-stale-payroll')} />);
    const scopeEl = await screen.findByTestId('payroll-preview-scope');
    expect(scopeEl).toHaveTextContent('employee-1');
    expect(scopeEl).toHaveTextContent('2026-12');
    expect(screen.getAllByText(formatIqd(900000)).length).toBeGreaterThanOrEqual(1);

    // Intercept next payrollPreview so we can verify previous employee's salary is cleared immediately while loading.
    let resolveEmp2!: (v: Awaited<ReturnType<DawamApi['payrollPreview']>>) => void;
    const payrollSpy = vi.spyOn(api, 'payrollPreview').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveEmp2 = resolve;
        }),
    );

    await user.selectOptions(screen.getByLabelText('الموظف'), 'employee-2');

    // employee-1's 900,000 IQD must NOT remain displayed under employee-2!
    expect(screen.queryByText(formatIqd(900000))).not.toBeInTheDocument();
    expect(screen.queryByTestId('payroll-preview-scope')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(resolveEmp2).toBeDefined();
    });
    expect(payrollSpy).toHaveBeenCalledWith('employee-2', '2026-12', expect.anything());

    // Change month to 2026-11 BEFORE employee-2 / 2026-12 resolves; resolve the stale 2026-12 response late.
    fireEvent.change(screen.getByLabelText('الشهر'), { target: { value: '2026-11' } });
    await act(async () => {
      resolveEmp2({
        employeeId: 'employee-2',
        month: '2026-12',
        currency: 'IQD',
        policy: 'hourly',
        baseAmount: 333333,
        adjustmentsAmount: 0,
        totalAmount: 333333,
        workedMinutes: 120,
        warnings: ['STALE_DEC_PREVIEW'],
      });
    });

    // Late 2026-12 preview must be discarded; 2026-11 preview for employee-2 renders cleanly.
    await waitFor(() => {
      const updatedScope = screen.getByTestId('payroll-preview-scope');
      expect(updatedScope).toHaveTextContent('employee-2');
      expect(updatedScope).toHaveTextContent('2026-11');
    });
    expect(screen.queryByText('STALE_DEC_PREVIEW')).not.toBeInTheDocument();
    expect(screen.queryByText(formatIqd(333333))).not.toBeInTheDocument();

    // Direct PayrollPanel guard: never renders amounts when preview employeeId or month mismatches selection.
    render(
      <PayrollPanel
        role="admin"
        employees={[
          { id: 'employee-1', displayName: 'موظف ١', companyId: 'company-1', branchId: 'branch-1' },
          { id: 'employee-2', displayName: 'موظف ٢', companyId: 'company-1', branchId: 'branch-1' },
        ]}
        selectedEmployeeId="employee-2"
        month="2026-11"
        preview={{
          employeeId: 'employee-1',
          month: '2026-12',
          currency: 'IQD',
          policy: 'monthly',
          baseAmount: 888888,
          adjustmentsAmount: 0,
          totalAmount: 888888,
          workedMinutes: 0,
          warnings: [],
        }}
        loading={false}
        onChangeEmployee={vi.fn()}
        onChangeMonth={vi.fn()}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(screen.queryByText(formatIqd(888888))).not.toBeInTheDocument();
  });

  it('QA #13: disables PunchCard submission with no fallback to employee-1 when employees is empty', async () => {
    const onSubmitPunch = vi.fn().mockResolvedValue(undefined);
    render(<PunchCard mode="kiosk" employees={[]} onSubmitPunch={onSubmitPunch} />);

    const select = screen.getByLabelText(/الموظف التجريبي في الفرع/) as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(select).toBeDisabled();
    expect(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /تسجيل خروج \(OUT\)/ })).toBeDisabled();
    expect(onSubmitPunch).not.toHaveBeenCalled();
  });

  it('QA #13: purges synced outbox rows on logout while preserving unsynced pending rows for same-actor reauth', async () => {
    const outbox = freshOutbox('qa13-logout-purge-synced');
    const api = new FixtureDawamApi('employee-1');
    const user = userEvent.setup();
    const scope = {
      companyId: 'company-1',
      actorId: 'employee-1',
      apiOrigin: window.location.origin,
    };

    render(<App injectedApi={api} injectedOutbox={outbox} />);
    await screen.findByText(/تسجيل الحضور والانصراف/);

    // Submit an online punch so it becomes 'synced' in IndexedDB.
    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));
    await waitFor(async () => {
      const items = await outbox.list(scope);
      expect(items).toHaveLength(1);
      expect(items[0].status).toBe('synced');
    });

    // Also enqueue an unsynced pending record directly (simulating an unsent punch).
    const pending = await outbox.enqueue(scope, {
      employeeId: 'employee-1',
      kind: 'OUT',
      occurredAt: '2026-12-20T15:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    // Logout online -> synced row must be deleted from IndexedDB, pending row preserved.
    await user.click(screen.getByRole('button', { name: /تسجيل الخروج/ }));
    expect(await screen.findByRole('heading', { name: /تسجيل الدخول إلى دوام/ })).toBeInTheDocument();

    const remaining = await outbox.list(scope);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].clientEventId).toBe(pending.clientEventId);
    expect(remaining[0].status).toBe('pending');
  });

  it('MVP-003: displays daily payroll preview, records and deducts salary advances, and edits company timezone & max shift hours', async () => {
    const api = new FixtureDawamApi('admin');
    api.setEmployeePayPolicyForTest('employee-1', 'daily', 50_000);
    const user = userEvent.setup();

    render(<App injectedApi={api} injectedOutbox={freshOutbox('mvp003-admin')} />);

    // Preview-only badge, Asia/Baghdad timezone default, daily policy with 1 worked day = 50,000 IQD
    expect(await screen.findByText('يومي')).toBeInTheDocument();
    expect(screen.getByText('معاينة فقط')).toBeInTheDocument();
    expect(screen.getByText(/وقت الحدث \(Asia\/Baghdad\)/)).toBeInTheDocument();
    expect(screen.getAllByText(formatIqd(50_000)).length).toBeGreaterThanOrEqual(1);

    // Record a 15,000 IQD salary advance and verify immediate deduction in preview (50,000 - 15,000 = 35,000)
    await user.type(screen.getByLabelText(/مبلغ السلفة/), '15000');
    await user.type(screen.getByLabelText(/ملاحظة/), 'سلفة تشغيلية');
    await user.click(screen.getByRole('button', { name: 'تسجيل سلفة' }));

    expect(await screen.findByText('سلفة تشغيلية')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText(formatIqd(35_000)).length).toBeGreaterThanOrEqual(1);
    });

    // Update company timezone and maxShiftHours in Company Settings
    await user.click(screen.getAllByRole('button', { name: 'إعدادات الشركة' })[0]);
    const tzInput = await screen.findByLabelText(/المنطقة الزمنية للشركة/);
    const maxShiftInput = screen.getByLabelText(/الحد الأقصى للوردية/);
    expect((tzInput as HTMLInputElement).value).toBe('Asia/Baghdad');
    expect((maxShiftInput as HTMLInputElement).value).toBe('16');

    await user.clear(tzInput);
    await user.type(tzInput, 'Asia/Riyadh');
    await user.clear(maxShiftInput);
    await user.type(maxShiftInput, '12');
    await user.click(screen.getByRole('button', { name: 'حفظ التغييرات' }));
    expect(await screen.findByText('تم حفظ إعدادات عرض الشركة بنجاح.')).toBeInTheDocument();

    // Return to Attendance & Payroll and verify table uses updated company timezone
    await user.click(screen.getByRole('button', { name: 'الحضور والرواتب' }));
    expect(await screen.findByText(/وقت الحدث \(Asia\/Riyadh\)/)).toBeInTheDocument();
  });

  it('MVP-003: renders employee salary advances read-only without add-advance controls', async () => {
    const api = new FixtureDawamApi('employee-1');
    render(<App injectedApi={api} injectedOutbox={freshOutbox('mvp003-employee-advances')} />);

    expect(await screen.findByText('معاينة فقط')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'تسجيل سلفة' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/مبلغ السلفة/)).not.toBeInTheDocument();
  });
});
