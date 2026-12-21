import type { AuthRepository, Credentials, NewSession, Principal, Session } from '../src/auth.ts';
import { findSeedAccount, tenants } from '../src/fixtures.ts';
import { hashPassword } from '../src/password.ts';

export const testPassword = 'synthetic-login-test-only';
const password = hashPassword(testPassword);
const usernames = ['admin', 'accountant', 'employee-1', 'employee-2', 'kiosk', 'employee-3', 'admin-2'];

export class MemoryAuthRepository implements AuthRepository {
  private readonly accounts = new Map<string, Principal>();
  private readonly disabled = new Set<string>();
  private readonly sessions = new Map<string, {
    username: string; nonce: Buffer; lastSeen: number; expiry: number;
  }>();
  private readonly now: () => number;

  constructor(now = Date.now) {
    this.now = now;
    for (const username of usernames) {
      const account = findSeedAccount(username)!;
      const tenant = tenants.find((item) => item.id === account.companyId)!;
      const employee = account.employeeId ? {
        id: account.employeeId, companyId: account.companyId, branchId: account.branchId,
      } : null;
      this.accounts.set(username, {
        id: username, companyId: account.companyId, role: account.role,
        branch: { ...tenant.branch, companyId: account.companyId }, employeeId: account.employeeId ?? null, employee,
      });
    }
  }

  setEnabled(username: string, enabled: boolean): void {
    if (enabled) this.disabled.delete(username);
    else {
      this.disabled.add(username);
      for (const [key, session] of this.sessions) {
        if (session.username === username) this.sessions.delete(key);
      }
    }
  }

  async findCredentials(username: string): Promise<Credentials | undefined> {
    const principal = this.accounts.get(username);
    return principal && { principal, enabled: !this.disabled.has(username), password: await password };
  }

  async issueSession(credentials: Credentials, session: NewSession): Promise<Principal | undefined> {
    const username = credentials.principal.id;
    const principal = this.accounts.get(username);
    if (!principal || this.disabled.has(username)) return undefined;
    if (session.previous) this.sessions.delete(session.previous.toString('hex'));
    const now = this.now();
    this.sessions.set(session.digest.toString('hex'), {
      username, nonce: session.nonce, lastSeen: now, expiry: now + 8 * 60 * 60_000,
    });
    return principal;
  }

  async findSession(digest: Buffer): Promise<Session | undefined> {
    const session = this.sessions.get(digest.toString('hex'));
    if (!session || this.now() >= session.expiry || this.now() - session.lastSeen >= 30 * 60_000 ||
        this.disabled.has(session.username)) return undefined;
    return { principal: this.accounts.get(session.username)!, nonce: session.nonce, deadlineMs: Math.min(session.expiry, session.lastSeen + 30 * 60_000) };
  }

  async touchSession(digest: Buffer, expected: Principal): Promise<Session | undefined> {
    const session = await this.findSession(digest);
    const row = this.sessions.get(digest.toString('hex'));
    if (!session || !row) return undefined;
    const { principal } = session;
    if (principal.id !== expected.id || principal.role !== expected.role || principal.companyId !== expected.companyId ||
        principal.branch.id !== expected.branch.id || principal.employeeId !== expected.employeeId) return undefined;
    row.lastSeen = this.now();
    return session;
  }

  async revokeSession(digest: Buffer): Promise<boolean> {
    if (!await this.findSession(digest)) return false;
    return this.sessions.delete(digest.toString('hex'));
  }
}
