import {
  ApiErrorBody,
  AttendanceEvent,
  AttendanceEventInput,
  AttendanceListResponse,
  AuthSessionResponse,
  BootstrapResponse,
  DawamApi,
  HealthResponse,
  LoginRequest,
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

export function isAuthFailureError(err: unknown): boolean {
  if (!(err instanceof ApiClientError)) return false;
  if (err.status === 401) return true;
  if (err.status === 403 && err.code === 'CSRF_INVALID') return true;
  return false;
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
  private csrfToken: string | null = null;

  constructor(baseUrl: string = '', fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.fetchImpl = fetchImpl;
  }

  getCsrfToken(): string | null {
    return this.csrfToken;
  }

  clearSession(): void {
    this.csrfToken = null;
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    options: { includeCsrf?: boolean } = {},
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    if (init.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }
    if (options.includeCsrf && this.csrfToken) {
      headers.set('X-Dawam-CSRF', this.csrfToken);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(this.url(path), {
        ...init,
        headers,
        credentials: 'same-origin',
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
      const error = new ApiClientError(message, {
        status: response.status,
        code,
      });
      if (isAuthFailureError(error)) {
        this.csrfToken = null;
      }
      throw error;
    }

    return parsed as T;
  }

  health(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/health', { method: 'GET' });
  }

  async login(input: LoginRequest): Promise<AuthSessionResponse> {
    const res = await this.request<AuthSessionResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    this.csrfToken = res.csrfToken;
    return res;
  }

  async me(): Promise<AuthSessionResponse> {
    const res = await this.request<AuthSessionResponse>('/api/v1/auth/me', {
      method: 'GET',
    });
    this.csrfToken = res.csrfToken;
    return res;
  }

  async logout(): Promise<void> {
    try {
      await this.request<void>(
        '/api/v1/auth/logout',
        { method: 'POST' },
        { includeCsrf: true },
      );
    } finally {
      this.csrfToken = null;
    }
  }

  bootstrap(): Promise<BootstrapResponse> {
    return this.request<BootstrapResponse>('/api/v1/demo/bootstrap', { method: 'GET' });
  }

  postAttendanceEvent(input: AttendanceEventInput): Promise<AttendanceEvent> {
    return this.request<AttendanceEvent>(
      '/api/v1/attendance/events',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      { includeCsrf: true },
    );
  }

  listAttendance(): Promise<AttendanceListResponse> {
    return this.request<AttendanceListResponse>('/api/v1/attendance', { method: 'GET' });
  }

  payrollPreview(employeeId: string, month: string): Promise<PayrollPreview> {
    const params = new URLSearchParams({ employeeId, month });
    return this.request<PayrollPreview>(`/api/v1/payroll/preview?${params.toString()}`, {
      method: 'GET',
    });
  }
}
