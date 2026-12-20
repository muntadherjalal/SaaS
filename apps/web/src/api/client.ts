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
  ProtectedRequestOptions,
  SessionProofSnapshot,
  buildHrContextHeader,
  isSameActorTuple,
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
  /** Atomic proof tuple bound to one sessionGeneration and one verified actor. */
  private activeProof: SessionProofSnapshot | null = null;
  private logoutCsrfToken: string | null = null;
  private sessionGeneration = 0;

  constructor(baseUrl: string = '', fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args)) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.fetchImpl = fetchImpl;
  }

  getCsrfToken(): string | null {
    return this.activeProof?.csrfToken ?? null;
  }

  getLogoutCsrfToken(): string | null {
    return this.logoutCsrfToken;
  }

  getVerifiedActor(): BootstrapActor | null {
    return this.activeProof ? { ...this.activeProof.actor } : null;
  }

  getActiveProof(): SessionProofSnapshot | null {
    if (!this.activeProof) return null;
    return {
      generation: this.activeProof.generation,
      actor: { ...this.activeProof.actor },
      csrfToken: this.activeProof.csrfToken,
    };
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
      this.logoutCsrfToken = this.activeProof?.csrfToken ?? null;
      this.activeProof = null;
    } else if (mode === 'active') {
      this.logoutCsrfToken = null;
      if (this.activeProof) {
        this.activeProof = {
          generation: this.sessionGeneration,
          actor: { ...this.activeProof.actor },
          csrfToken: this.activeProof.csrfToken,
        };
      }
    } else {
      this.activeProof = null;
      this.logoutCsrfToken = null;
    }
    return this.sessionGeneration;
  }

  /**
   * Explicitly adopts a verified /me or /login session into the current (or specified) generation.
   * Used when transitioning to a newly verified actor/session after advancing generation.
   */
  adoptSession(session: AuthSessionResponse, expectedGeneration?: number): boolean {
    const targetGen = expectedGeneration ?? this.sessionGeneration;
    if (targetGen !== this.sessionGeneration) return false;
    const normalizedActor = normalizeActor(session.actor);
    this.activeProof = {
      generation: this.sessionGeneration,
      actor: normalizedActor,
      csrfToken: session.csrfToken,
    };
    this.logoutCsrfToken = null;
    return true;
  }

  clearSession(): void {
    this.advanceSessionGeneration({ preserveCsrf: 'none' });
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  /**
   * Resolves and validates an atomic proof snapshot before dispatching any protected V4 endpoint
   * (both HR and legacy protected routes). Never falls back to cookie-only requests and never
   * borrows a different actor's or different generation's proof.
   */
  private resolveBoundProof(options?: ProtectedRequestOptions): SessionProofSnapshot {
    const requestGen = options?.generation ?? this.sessionGeneration;
    const current = this.activeProof;
    if (!current || requestGen !== this.sessionGeneration || current.generation !== this.sessionGeneration) {
      throw new ApiClientError('المصادقة وربط الجلسة مطلوبان قبل تنفيذ الطلب المحمي', {
        status: 401,
        code: 'AUTH_REQUIRED',
      });
    }
    if (options?.expectedActor && !isSameActorTuple(current.actor, options.expectedActor)) {
      throw new ApiClientError('تغير نطاق الجلسة مقارنة بالهوية المتوقعة للطلب', {
        status: 409,
        code: 'SESSION_SCOPE_CHANGED',
      });
    }
    if (options?.csrfToken && current.csrfToken !== options.csrfToken) {
      throw new ApiClientError('رمز التحقق للجلسة لم يعد مطابقاً للجلسة النشطة', {
        status: 403,
        code: 'CSRF_INVALID',
      });
    }
    return {
      generation: current.generation,
      actor: { ...current.actor },
      csrfToken: current.csrfToken,
    };
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    options: {
      csrfMode?: 'none' | 'logout';
      requireSessionProof?: boolean;
      protectedOptions?: ProtectedRequestOptions;
      generation?: number;
    } = {},
  ): Promise<T> {
    const requestGen = options.protectedOptions?.generation ?? options.generation ?? this.sessionGeneration;
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    if (init.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }

    let boundProof: SessionProofSnapshot | null = null;
    if (options.requireSessionProof) {
      boundProof = this.resolveBoundProof({
        ...options.protectedOptions,
        generation: requestGen,
      });
      headers.set('X-Dawam-CSRF', boundProof.csrfToken);
      headers.set('X-Dawam-HR-Context', buildHrContextHeader(boundProof.actor));
    } else if (options.csrfMode === 'logout' && requestGen === this.sessionGeneration) {
      const tokenForLogout = this.logoutCsrfToken ?? this.activeProof?.csrfToken ?? null;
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
        ...(options.requireSessionProof ? { cache: 'no-store' as RequestCache } : {}),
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
      if (
        (isAuthFailureError(error) || isSessionScopeChangedError(error)) &&
        requestGen === this.sessionGeneration
      ) {
        if (options.csrfMode === 'logout') {
          this.logoutCsrfToken = null;
        }
        // Only invalidate activeProof if it still holds the same failed proof token (or unauthenticated).
        if (!boundProof || this.activeProof?.csrfToken === boundProof.csrfToken) {
          this.activeProof = null;
        }
      }
      throw error;
    }

    return parsed as T;
  }

  /**
   * Shared HR request entry point bound atomically to the active session-generation proof.
   * Sends both session-bound X-Dawam-CSRF and canonical X-Dawam-HR-Context on GET and POST.
   */
  requestHr<T>(
    path: string,
    init: RequestInit = {},
    options?: ProtectedRequestOptions,
  ): Promise<T> {
    return this.request<T>(path, init, {
      requireSessionProof: true,
      protectedOptions: options,
    });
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
      this.activeProof = {
        generation: gen,
        actor: normalizedActor,
        csrfToken: res.csrfToken,
      };
      this.logoutCsrfToken = null;
    }
    return { ...res, actor: normalizedActor };
  }

  /**
   * Verifies server session via /api/v1/auth/me.
   * Atomic proof guard:
   * - If no activeProof exists for this generation, binds the returned actor+CSRF atomically.
   * - If activeProof exists for a DIFFERENT actor tuple, clears activeProof (never installs
   *   another actor's proof into the current generation — caller must advance generation and adopt).
   * - If activeProof exists for the SAME actor tuple with a DIFFERENT CSRF token (A-B-A rotation),
   *   clears activeProof so stale in-flight flows cannot borrow the rotated session's proof.
   */
  async me(): Promise<AuthSessionResponse> {
    const gen = this.sessionGeneration;
    const res = await this.request<AuthSessionResponse>(
      '/api/v1/auth/me',
      { method: 'GET' },
      { generation: gen },
    );
    const normalizedActor = normalizeActor(res.actor);
    if (gen === this.sessionGeneration) {
      if (this.activeProof === null) {
        this.activeProof = {
          generation: gen,
          actor: normalizedActor,
          csrfToken: res.csrfToken,
        };
        this.logoutCsrfToken = null;
      } else if (
        !isSameActorTuple(this.activeProof.actor, normalizedActor) ||
        this.activeProof.csrfToken !== res.csrfToken
      ) {
        // Different actor OR A-B-A session rotation on server: invalidate current proof
        // instead of mutating it in-place for concurrent callers in the same generation.
        this.activeProof = null;
      }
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
      this.activeProof = null;
      this.logoutCsrfToken = null;
    }
  }

  bootstrap(options?: ProtectedRequestOptions): Promise<BootstrapResponse> {
    return this.request<BootstrapResponse>(
      '/api/v1/demo/bootstrap',
      { method: 'GET' },
      { requireSessionProof: true, protectedOptions: options },
    );
  }

  postAttendanceEvent(
    input: AttendanceEventInput,
    options?: ProtectedRequestOptions,
  ): Promise<AttendanceEvent> {
    return this.request<AttendanceEvent>(
      '/api/v1/attendance/events',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      { requireSessionProof: true, protectedOptions: options },
    );
  }

  listAttendance(options?: ProtectedRequestOptions): Promise<AttendanceListResponse> {
    return this.request<AttendanceListResponse>(
      '/api/v1/attendance',
      { method: 'GET' },
      { requireSessionProof: true, protectedOptions: options },
    );
  }

  payrollPreview(
    employeeId: string,
    month: string,
    options?: ProtectedRequestOptions,
  ): Promise<PayrollPreview> {
    const params = new URLSearchParams({ employeeId, month });
    return this.request<PayrollPreview>(
      `/api/v1/payroll/preview?${params.toString()}`,
      { method: 'GET' },
      { requireSessionProof: true, protectedOptions: options },
    );
  }
}
