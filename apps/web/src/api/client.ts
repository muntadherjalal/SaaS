import {
  ApiErrorBody,
  AttendanceEvent,
  AttendanceEventInput,
  AttendanceListResponse,
  AuthSessionResponse,
  BootstrapActor,
  BootstrapResponse,
  DawamApi,
  HealthResponse,
  LoginRequest,
  PayrollPreview,
  buildHrContextHeader,
  normalizeActor,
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

export function isSessionScopeChangedError(err: unknown): boolean {
  return err instanceof ApiClientError && err.status === 409 && err.code === 'SESSION_SCOPE_CHANGED';
}

/**
 * Only HTTP 401 confirms the server session is no longer active.
 * A 403 CSRF_INVALID response is NOT proof of session revocation.
 */
export function isSessionRevokedError(err: unknown): boolean {
  return err instanceof ApiClientError && err.status === 401;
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
  private logoutCsrfToken: string | null = null;
  private verifiedActor: BootstrapActor | null = null;
  private sessionGeneration = 0;

  constructor(baseUrl: string = '', fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.fetchImpl = fetchImpl;
  }

  getCsrfToken(): string | null {
    return this.csrfToken;
  }

  getLogoutCsrfToken(): string | null {
    return this.logoutCsrfToken;
  }

  getVerifiedActor(): BootstrapActor | null {
    return this.verifiedActor ? { ...this.verifiedActor } : null;
  }

  getSessionGeneration(): number {
    return this.sessionGeneration;
  }

  advanceSessionGeneration(
    options: { preserveCsrf?: 'none' | 'logout' | 'active' } = {},
  ): number {
    const mode = options.preserveCsrf ?? 'none';
    this.sessionGeneration += 1;
    if (mode === 'logout') {
      this.logoutCsrfToken = this.csrfToken;
      this.csrfToken = null;
      this.verifiedActor = null;
    } else if (mode === 'active') {
      this.logoutCsrfToken = null;
    } else {
      this.csrfToken = null;
      this.logoutCsrfToken = null;
      this.verifiedActor = null;
    }
    return this.sessionGeneration;
  }

  clearSession(): void {
    this.advanceSessionGeneration({ preserveCsrf: 'none' });
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    options: {
      csrfMode?: 'none' | 'active' | 'logout';
      requireHrProof?: boolean;
      generation?: number;
    } = {},
  ): Promise<T> {
    const requestGen = options.generation ?? this.sessionGeneration;
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    if (init.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }

    if (options.requireHrProof) {
      const snapshotCsrf = requestGen === this.sessionGeneration ? this.csrfToken : null;
      const snapshotActor = requestGen === this.sessionGeneration ? this.verifiedActor : null;
      if (!snapshotCsrf || !snapshotActor) {
        throw new ApiClientError('المصادقة مطلوبة قبل الوصول إلى بيانات الموارد البشرية', {
          status: 401,
          code: 'AUTH_REQUIRED',
        });
      }
      headers.set('X-Dawam-CSRF', snapshotCsrf);
      headers.set('X-Dawam-HR-Context', buildHrContextHeader(snapshotActor));
    } else if (options.csrfMode === 'active' && this.csrfToken && requestGen === this.sessionGeneration) {
      headers.set('X-Dawam-CSRF', this.csrfToken);
    } else if (options.csrfMode === 'logout' && requestGen === this.sessionGeneration) {
      const tokenForLogout = this.logoutCsrfToken ?? this.csrfToken;
      if (tokenForLogout) {
        headers.set('X-Dawam-CSRF', tokenForLogout);
      }
    }

    let response: Response;
    try {
      response = await this.fetchImpl(this.url(path), {
        ...init,
        headers,
        credentials: 'same-origin',
        ...(options.requireHrProof ? { cache: 'no-store' as RequestCache } : {}),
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
    let text: string;
    try {
      text = await response.text();
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Response stream interrupted';
      throw new ApiClientError(`انقطع الاتصال أثناء قراءة استجابة الخادم (${detail})`, {
        status: 0,
        code: 'NETWORK_ERROR',
        isNetworkError: true,
      });
    }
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
      if ((isAuthFailureError(error) || isSessionScopeChangedError(error)) && requestGen === this.sessionGeneration) {
        if (options.csrfMode === 'logout') {
          this.logoutCsrfToken = null;
        }
        this.csrfToken = null;
        this.verifiedActor = null;
      }
      throw error;
    }

    return parsed as T;
  }

  /**
   * Shared HR request entry point bound to the active session-generation snapshot.
   * Sends both session-bound X-Dawam-CSRF and canonical X-Dawam-HR-Context on GET and POST.
   */
  requestHr<T>(path: string, init: RequestInit = {}): Promise<T> {
    const gen = this.sessionGeneration;
    return this.request<T>(path, init, { requireHrProof: true, generation: gen });
  }

  health(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/health', { method: 'GET' });
  }

  async login(input: LoginRequest): Promise<AuthSessionResponse> {
    const gen = this.sessionGeneration;
    const res = await this.request<AuthSessionResponse>(
      '/api/v1/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      { generation: gen },
    );
    const normalizedActor = normalizeActor(res.actor);
    if (gen === this.sessionGeneration) {
      this.csrfToken = res.csrfToken;
      this.logoutCsrfToken = null;
      this.verifiedActor = normalizedActor;
    }
    return { ...res, actor: normalizedActor };
  }

  async me(): Promise<AuthSessionResponse> {
    const gen = this.sessionGeneration;
    const res = await this.request<AuthSessionResponse>(
      '/api/v1/auth/me',
      { method: 'GET' },
      { generation: gen },
    );
    const normalizedActor = normalizeActor(res.actor);
    if (gen === this.sessionGeneration) {
      this.csrfToken = res.csrfToken;
      this.logoutCsrfToken = null;
      this.verifiedActor = normalizedActor;
    }
    return { ...res, actor: normalizedActor };
  }

  async logout(): Promise<void> {
    const gen = this.sessionGeneration;
    await this.request<void>(
      '/api/v1/auth/logout',
      { method: 'POST' },
      { csrfMode: 'logout', generation: gen },
    );
    if (gen === this.sessionGeneration) {
      this.csrfToken = null;
      this.logoutCsrfToken = null;
      this.verifiedActor = null;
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
      { csrfMode: 'active' },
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
