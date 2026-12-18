import {
  ApiErrorBody,
  AttendanceEvent,
  AttendanceEventInput,
  AttendanceListResponse,
  BootstrapResponse,
  DawamApi,
  DemoActor,
  HealthResponse,
  PayrollPreview,
} from './types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly isNetworkError: boolean;

  constructor(message: string, options: { status: number; code: string; isNetworkError?: boolean }) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options.status;
    this.code = options.code;
    this.isNetworkError = Boolean(options.isNetworkError);
  }
}

export function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

export class HttpDawamApi implements DawamApi {
  readonly kind = 'api' as const;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(baseUrl: string, fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.fetchImpl = fetchImpl;
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private async request<T>(path: string, init: RequestInit = {}, actor?: DemoActor): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    if (init.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }
    if (actor) {
      headers.set('X-Dawam-Demo-Actor', actor);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(this.url(path), {
        ...init,
        headers,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Network request failed';
      throw new ApiClientError(`تعذر الاتصال بالخادم (${detail})`, {
        status: 0,
        code: 'NETWORK_ERROR',
        isNetworkError: true,
      });
    }

    let parsed: unknown = null;
    const text = await response.text();
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        if (!response.ok) {
          throw new ApiClientError(`استجابة غير صالحة من الخادم (${response.status})`, {
            status: response.status,
            code: 'INVALID_RESPONSE',
          });
        }
        throw new ApiClientError('تعذر قراءة استجابة JSON من الخادم', {
          status: response.status,
          code: 'INVALID_JSON',
        });
      }
    }

    if (!response.ok) {
      const apiErr = parsed as Partial<ApiErrorBody> | null;
      const code = apiErr?.error?.code ?? `HTTP_${response.status}`;
      const message = apiErr?.error?.message ?? `فشل الطلب (${response.status})`;
      throw new ApiClientError(message, {
        status: response.status,
        code,
      });
    }

    return parsed as T;
  }

  health(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/health');
  }

  bootstrap(actor: DemoActor): Promise<BootstrapResponse> {
    return this.request<BootstrapResponse>('/api/v1/demo/bootstrap', { method: 'GET' }, actor);
  }

  postAttendanceEvent(actor: DemoActor, input: AttendanceEventInput): Promise<AttendanceEvent> {
    return this.request<AttendanceEvent>(
      '/api/v1/attendance/events',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      actor,
    );
  }

  listAttendance(actor: DemoActor): Promise<AttendanceListResponse> {
    return this.request<AttendanceListResponse>('/api/v1/attendance', { method: 'GET' }, actor);
  }

  payrollPreview(actor: DemoActor, employeeId: string, month: string): Promise<PayrollPreview> {
    const params = new URLSearchParams({ employeeId, month });
    return this.request<PayrollPreview>(
      `/api/v1/payroll/preview?${params.toString()}`,
      { method: 'GET' },
      actor,
    );
  }
}
