import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, HttpDawamApi } from './client';

describe('HttpDawamApi', () => {
  it('sends X-Dawam-Demo-Actor header and parses bootstrap JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          actor: { id: 'employee-1', role: 'employee', companyId: 'company-demo-1', employeeId: 'employee-1' },
          branch: { id: 'branch-1', name: 'Branch 1' },
          employees: [{ id: 'employee-1', displayName: 'Demo 1', companyId: 'company-demo-1', branchId: 'branch-1' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const api = new HttpDawamApi('http://127.0.0.1:3000/', fetchMock as unknown as typeof fetch);
    const res = await api.bootstrap('employee-1');

    expect(res.actor.id).toBe('employee-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:3000/api/v1/demo/bootstrap');
    expect(new Headers(init.headers).get('X-Dawam-Demo-Actor')).toBe('employee-1');
  });

  it('surfaces API error JSON without falling back', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'FORBIDDEN_KIOSK_PAYROLL', message: 'Kiosk cannot access payroll' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const api = new HttpDawamApi('http://127.0.0.1:3000', fetchMock as unknown as typeof fetch);
    await expect(api.payrollPreview('kiosk', 'employee-1', '2026-12')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 403,
      code: 'FORBIDDEN_KIOSK_PAYROLL',
      message: 'Kiosk cannot access payroll',
    });
  });

  it('throws ApiClientError with isNetworkError=true on network failure', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const api = new HttpDawamApi('http://127.0.0.1:3000', fetchMock as unknown as typeof fetch);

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
