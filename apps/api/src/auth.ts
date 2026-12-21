import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { sessionCookie } from './config.ts';
import { ApiError } from './domain.ts';
import type { Actor } from './fixtures.ts';
import { LoginLimits } from './login-limits.ts';
import { dummyVerifier, isPasswordVerifier, verifyPassword } from './password.ts';
import type { PasswordVerifier } from './password.ts';

export type Principal = {
  id: string;
  role: Actor['role'];
  companyId: string;
  branch: { id: string; name: string; companyId: string };
  employeeId: string | null;
  employee: { id: string; companyId: string; branchId: string } | null;
};

export type Credentials = { principal: Principal; enabled: boolean; password: PasswordVerifier };
export type Session = { principal: Principal; nonce: Buffer; deadlineMs: number };
export type NewSession = { digest: Buffer; nonce: Buffer; previous: Buffer | undefined };

export interface AuthRepository {
  findCredentials(username: string): Promise<Credentials | undefined>;
  issueSession(credentials: Credentials, session: NewSession): Promise<Principal | undefined>;
  findSession(digest: Buffer): Promise<Session | undefined>;
  touchSession(digest: Buffer, expected: Principal): Promise<Session | undefined>;
  revokeSession(digest: Buffer): Promise<boolean>;
}

export type AuthenticatedSession = { principal: Principal; csrfToken: string; deadlineMs: number; sessionRef: string };

export const cookieName = sessionCookie;
export const cookieAttributes = 'HttpOnly; SameSite=Strict; Path=/';
const usernamePattern = /^[a-z][a-z0-9-]{0,63}$/;

function validPrincipal(principal: Principal): boolean {
  if (!principal || typeof principal.id !== 'string' || !usernamePattern.test(principal.id) ||
      typeof principal.companyId !== 'string' || !principal.companyId ||
      !principal.branch || typeof principal.branch.id !== 'string' || !principal.branch.id ||
      typeof principal.branch.name !== 'string' || !principal.branch.name ||
      principal.branch.companyId !== principal.companyId) return false;

  switch (principal.role) {
    case 'employee':
      return typeof principal.employeeId === 'string' && principal.employeeId === principal.id &&
        principal.employee?.id === principal.employeeId &&
        principal.employee.companyId === principal.companyId && principal.employee.branchId === principal.branch.id;
    case 'admin':
    case 'accountant':
    case 'kiosk':
      return principal.employeeId === null && principal.employee === null;
    default:
      return false;
  }
}

export function publicActor(principal: Principal): Actor {
  const { id, role, companyId, employeeId } = principal;
  return employeeId === null ? { id, role, companyId } : { id, role, companyId, employeeId };
}

function decodeToken(value: string | undefined): Buffer | undefined {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return undefined;
  const token = Buffer.from(value, 'base64url');
  return token.length === 32 && token.toString('base64url') === value ? token : undefined;
}

export function cookieToken(header: string | undefined): Buffer | undefined {
  let value: string | undefined;
  for (const part of header?.split(';') ?? []) {
    const separator = part.indexOf('=');
    if ((separator < 0 ? part : part.slice(0, separator)).trim() !== cookieName) continue;
    if (separator < 0 || value !== undefined) return undefined;
    value = part.slice(separator + 1).trim();
  }
  return decodeToken(value);
}

function digest(token: Buffer): Buffer {
  return createHash('sha256').update(token).digest();
}

function csrf(token: Buffer, nonce: Buffer): Buffer {
  return createHmac('sha256', token).update('dawam-v2-csrf\0').update(nonce).digest();
}

function requireSession(session: Session | undefined): Session {
  if (!session || !validPrincipal(session.principal) || !Buffer.isBuffer(session.nonce) || session.nonce.length !== 32) {
    throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
  }
  return session;
}

function checkCsrf(token: Buffer, nonce: Buffer, header: string | undefined): void {
  const supplied = decodeToken(header);
  if (!supplied || !timingSafeEqual(csrf(token, nonce), supplied)) {
    throw new ApiError(403, 'CSRF_INVALID', 'The CSRF token is invalid.');
  }
}

export class AuthService {
  private readonly repository: AuthRepository;
  private readonly limits: LoginLimits;
  private readonly verify: typeof verifyPassword;
  private readonly dummy = dummyVerifier();

  constructor(repository: AuthRepository, limits = new LoginLimits(), verify = verifyPassword) {
    this.repository = repository;
    this.limits = limits;
    this.verify = verify;
  }

  async login(usernameInput: string, password: string, ip: string, previous: Buffer | undefined) {
    const username = usernameInput.trim().toLowerCase();
    const finish = this.limits.reserve(username, ip);
    if (!finish) throw new ApiError(429, 'AUTH_RATE_LIMIT', 'Too many sign-in attempts. Try again later.');

    let outcome: 'invalid' | 'success' | 'error' = 'error';
    try {
      const found = await this.repository.findCredentials(username);
      const eligible = found?.enabled === true && validPrincipal(found.principal) &&
        found.principal.id === username && isPasswordVerifier(found.password) ? found : undefined;
      const verified = await this.verify(password, eligible?.password ?? this.dummy);
      if (verified && eligible) {
        const token = randomBytes(32);
        const nonce = randomBytes(32);
        const principal = await this.repository.issueSession(eligible, {
          digest: digest(token), nonce, previous: previous && digest(previous),
        });
        if (principal && validPrincipal(principal)) {
          const session = await this.inspectSession(token);
          outcome = 'success';
          return { ...session, cookie: token.toString('base64url') };
        }
      }
      outcome = 'invalid';
      throw new ApiError(401, 'AUTH_INVALID', 'Invalid username or password.');
    } finally {
      finish(outcome);
    }
  }

  async inspectSession(token: Buffer | undefined, csrfProof?: { header: string | undefined }): Promise<AuthenticatedSession> {
    if (!token) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
    const session = requireSession(await this.repository.findSession(digest(token)));
    if (csrfProof) checkCsrf(token, session.nonce, csrfProof.header);
    return {
      principal: session.principal,
      csrfToken: csrf(token, session.nonce).toString('base64url'),
      deadlineMs: session.deadlineMs,
      sessionRef: digest(session.nonce).toString('base64url'),
    };
  }

  async refreshSession(token: Buffer | undefined, expected: AuthenticatedSession): Promise<AuthenticatedSession> {
    if (!token) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
    const session = await this.repository.touchSession(digest(token), expected.principal);
    if (!session) {
      await this.inspectSession(token);
      throw new ApiError(409, 'SESSION_SCOPE_CHANGED', 'The signed-in account context has changed.');
    }
    requireSession(session);
    return {
      principal: session.principal,
      csrfToken: csrf(token, session.nonce).toString('base64url'),
      deadlineMs: session.deadlineMs,
      sessionRef: expected.sessionRef,
    };
  }

  async logout(token: Buffer | undefined, header: string | undefined): Promise<void> {
    if (!token) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
    const key = digest(token);
    const session = requireSession(await this.repository.findSession(key));
    checkCsrf(token, session.nonce, header);
    if (!await this.repository.revokeSession(key)) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
  }
}
