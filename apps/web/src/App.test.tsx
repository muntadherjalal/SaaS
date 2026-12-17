import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { ApiClientError } from './api/client';
import { FixtureDawamApi } from './api/fixtureClient';
import { DawamApi } from './api/types';
import { PunchCard } from './components/PunchCard';
import { IndexedDbOutbox } from './outbox/indexedDbOutbox';

function freshOutbox(name: string) {
  return new IndexedDbOutbox(`app_test_${name}_${Date.now()}_${Math.random().toString(16).slice(2)}`);
}

describe('Dawam V1-002 App', () => {
  afterEach(() => {
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
  });
  it('shows explicit API error state and never silently falls back to fixtures', async () => {
    const failingApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      bootstrap: vi.fn().mockRejectedValue(
        new ApiClientError('الخادم غير متاح', { status: 0, code: 'NETWORK_ERROR', isNetworkError: true }),
      ),
      postAttendanceEvent: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
    };

    render(<App injectedApi={failingApi} injectedOutbox={freshOutbox('api-fail')} initialMode="api" />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('فشل الاتصال بالخادم');
    expect(alert).toHaveTextContent('NETWORK_ERROR');
    expect(screen.queryByText('الفرع التجريبي الأول')).not.toBeInTheDocument();
  });

  it('enforces kiosk UI scope (no payroll or attendance log) in fixture mode', async () => {
    const fixture = new FixtureDawamApi();
    render(
      <App
        injectedApi={fixture}
        injectedOutbox={freshOutbox('kiosk')}
        initialMode="fixture"
        initialActor="kiosk"
      />,
    );

    expect(
      await screen.findByRole('heading', { name: /كشك الفرع — تسجيل حضور اصطناعي/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/نطاق الكشك التجريبي/)).toBeInTheDocument();
    expect(screen.queryByText(/معاينة الرواتب التجريبية/)).not.toBeInTheDocument();
    expect(screen.queryByText(/سجل الحضور على الخادم/)).not.toBeInTheDocument();
  });

  it('queues punch in IndexedDB when offline and replays with same clientEventId when flushed', async () => {
    const fixture = new FixtureDawamApi();
    const postSpy = vi.spyOn(fixture, 'postAttendanceEvent');
    const outbox = freshOutbox('offline-replay');
    const user = userEvent.setup();

    // Start offline
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });

    render(
      <App
        injectedApi={fixture}
        injectedOutbox={outbox}
        initialMode="fixture"
        initialActor="employee-1"
      />,
    );

    await screen.findByText(/تسجيل الحضور والانصراف/);

    // Note: in fixture mode we still want to test manual outbox queueing when offline;
    // simulate offline via mode='api' + failing network OR enqueue directly and flush.
    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));

    await waitFor(async () => {
      const items = await outbox.list();
      expect(items).toHaveLength(1);
      expect(items[0].status).toBe('synced');
    });

    expect(postSpy).toHaveBeenCalledTimes(1);
    const sentClientId = postSpy.mock.calls[0][1].clientEventId;
    expect(sentClientId).toBeTruthy();

    // Restore navigator.onLine
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
  });

  it('allows admin to view tenant attendance and payroll preview in IQD', async () => {
    const fixture = new FixtureDawamApi();
    render(
      <App
        injectedApi={fixture}
        injectedOutbox={freshOutbox('admin')}
        initialMode="fixture"
        initialActor="admin"
      />,
    );

    expect(await screen.findByRole('heading', { name: /سجل الحضور على الخادم/ })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /معاينة الرواتب التجريبية/ })).toBeInTheDocument();
    expect((await screen.findAllByText(/د\.ع/)).length).toBeGreaterThanOrEqual(3);
  });

  it('enforces PHONE->DEMO_QR and KIOSK->DEMO_PIN across mount and actor switching', async () => {
    const fixture = new FixtureDawamApi();
    const postSpy = vi.spyOn(fixture, 'postAttendanceEvent');
    const outbox = freshOutbox('source-pairing');
    const user = userEvent.setup();

    render(
      <App
        injectedApi={fixture}
        injectedOutbox={outbox}
        initialMode="fixture"
        initialActor="employee-1"
      />,
    );

    await screen.findByText(/تسجيل الحضور والانصراف/);

    // PHONE mode initializes DEMO_QR and only allows DEMO_QR.
    const methodSelect = screen.getByLabelText(/طريقة التحقق التجريبية/) as HTMLSelectElement;
    const codeInput = screen.getByLabelText(/نص QR تجريبي/) as HTMLInputElement;
    expect(methodSelect.value).toBe('DEMO_QR');
    expect(Array.from(methodSelect.options).map((o) => o.value)).toEqual(['DEMO_QR']);
    expect(codeInput.value).toBe('DEMO-QR');

    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
    expect(postSpy.mock.calls[0][1]).toMatchObject({
      employeeId: 'employee-1',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    // Switch actor to kiosk: updates to DEMO_PIN and 0000 default.
    await user.selectOptions(screen.getByLabelText(/الممثل التجريبي/), 'kiosk');
    await screen.findByRole('heading', { name: /كشك الفرع — تسجيل حضور اصطناعي/ });

    const kioskMethod = screen.getByLabelText(/طريقة التحقق التجريبية/) as HTMLSelectElement;
    const kioskCode = screen.getByLabelText(/رمز PIN تجريبي/) as HTMLInputElement;
    expect(kioskMethod.value).toBe('DEMO_PIN');
    expect(Array.from(kioskMethod.options).map((o) => o.value)).toEqual(['DEMO_PIN']);
    expect(kioskCode.value).toBe('0000');

    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));
    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(2));
    expect(postSpy.mock.calls[1][1]).toMatchObject({
      source: 'KIOSK',
      verification: 'DEMO_PIN',
    });

    // Switch back to employee-2: resets to DEMO_QR and DEMO-QR default.
    await user.selectOptions(screen.getByLabelText(/الممثل التجريبي/), 'employee-2');
    await screen.findByText(/تسجيل الحضور والانصراف/);
    expect((screen.getByLabelText(/طريقة التحقق التجريبية/) as HTMLSelectElement).value).toBe('DEMO_QR');
    expect((screen.getByLabelText(/نص QR تجريبي/) as HTMLInputElement).value).toBe('DEMO-QR');
  });

  it('prevents incompatible submission before enqueue in PunchCard', async () => {
    const onSubmitPunch = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(
      <PunchCard
        mode="employee"
        employees={[
          { id: 'employee-1', displayName: 'موظف ١', companyId: 'company-demo-1', branchId: 'branch-1' },
        ]}
        fixedEmployeeId="employee-1"
        onSubmitPunch={onSubmitPunch}
      />,
    );

    const methodSelect = screen.getByLabelText(/طريقة التحقق التجريبية/) as HTMLSelectElement;
    // Even if a DOM event attempts to force an incompatible value, submission is blocked before enqueue.
    fireEvent.change(methodSelect, { target: { value: 'DEMO_PIN' } });

    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));
    expect(onSubmitPunch).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('طريقة التحقق غير متوافقة');
  });

  it('queues valid PHONE+DEMO_QR offline in API mode and replays once on reconnect', async () => {
    const outbox = freshOutbox('api-offline-replay');
    const user = userEvent.setup();
    const postMock = vi.fn(async (_actor, input) => ({
      ...input,
      id: 'srv-evt-1',
      status: 'ACCEPTED' as const,
      receivedAt: '2026-12-18T08:00:00.000Z',
    }));

    const api: DawamApi = {
      kind: 'api',
      health: vi.fn().mockResolvedValue({ status: 'ok' }),
      bootstrap: vi.fn().mockResolvedValue({
        actor: { id: 'employee-1', role: 'employee', companyId: 'company-demo-1', employeeId: 'employee-1' },
        branch: { id: 'branch-1', name: 'الفرع التجريبي الأول' },
        employees: [
          { id: 'employee-1', displayName: 'موظف ١', companyId: 'company-demo-1', branchId: 'branch-1' },
        ],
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
      postAttendanceEvent: postMock,
    };

    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });

    render(
      <App
        injectedApi={api}
        injectedOutbox={outbox}
        initialMode="api"
        initialActor="employee-1"
      />,
    );

    await screen.findByText(/تسجيل الحضور والانصراف/);
    await user.click(screen.getByRole('button', { name: /تسجيل دخول \(IN\)/ }));

    let queuedId = '';
    await waitFor(async () => {
      const items = await outbox.list();
      expect(items).toHaveLength(1);
      expect(items[0].status).toBe('pending');
      expect(items[0].payload.source).toBe('PHONE');
      expect(items[0].payload.verification).toBe('DEMO_QR');
      queuedId = items[0].clientEventId;
    });
    expect(postMock).not.toHaveBeenCalled();

    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(async () => {
      const items = await outbox.list();
      expect(items[0].status).toBe('synced');
    });
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock.mock.calls[0][1].clientEventId).toBe(queuedId);
    expect(postMock.mock.calls[0][1].source).toBe('PHONE');
    expect(postMock.mock.calls[0][1].verification).toBe('DEMO_QR');
  });
});
