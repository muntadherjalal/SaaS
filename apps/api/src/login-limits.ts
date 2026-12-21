type AccountWindow = { failures: number; pending: number };
type ClientWindow = { until: number; attempts: number; pending: number; accounts: Map<string, AccountWindow> };
type LoginOutcome = 'invalid' | 'success' | 'error';

const windowMs = 15 * 60_000;

export class LoginLimits {
  private readonly clients = new Map<string, ClientWindow>();
  private readonly now: () => number;
  private readonly clientCapacity: number;
  private active = 0;

  constructor(now = () => performance.now(), clientCapacity = 256) {
    this.now = now;
    this.clientCapacity = clientCapacity;
  }

  reserve(username: string, ip: string): ((outcome: LoginOutcome) => void) | undefined {
    // Bound process-wide work while leaving room for clients outside a saturated IP.
    if (this.active >= 16) return undefined;
    const now = this.now();
    let client = this.clients.get(ip);
    if (!client) {
      if (this.clients.size >= this.clientCapacity) {
        // A full tracking table must not globally reject new IPs. Keep active reservations.
        for (const [key, bucket] of this.clients) {
          if (bucket.pending !== 0) continue;
          this.clients.delete(key);
          break;
        }
        if (this.clients.size >= this.clientCapacity) return undefined;
      }
      client = { until: now + windowMs, attempts: 0, pending: 0, accounts: new Map() };
    } else if (now >= client.until) {
      client.until = now + windowMs;
      client.attempts = client.pending;
      for (const [key, account] of client.accounts) {
        if (account.pending === 0) client.accounts.delete(key);
        else account.failures = 0;
      }
    }

    const account = client.accounts.get(username) ?? { failures: 0, pending: 0 };
    if (client.pending >= 8 || account.pending >= 2 || client.attempts >= 30 || account.failures + account.pending >= 5) return undefined;
    client.accounts.set(username, account);
    this.clients.delete(ip);
    this.clients.set(ip, client);
    client.attempts++;
    client.pending++;
    account.pending++;
    this.active++;

    const deadline = client.until;
    return (outcome) => {
      this.active--;
      client.pending--;
      account.pending--;
      if (client.until !== deadline || this.now() >= deadline) return;
      if (outcome === 'success') account.failures = 0;
      if (outcome === 'invalid') account.failures++;
    };
  }
}
