import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, HttpDawamApi } from './client';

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
});
