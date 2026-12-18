type UsernameWindow = { until: number; failures: number; pending: number };
type IpWindow = { until: number; attempts: number; pending: number; carried: number };
type LoginOutcome = 'invalid' | 'success' | 'error';

const windowMs = 15 * 60_000;

export class LoginLimits {
  private readonly usernames = new Map<string, UsernameWindow>();
  private readonly ips = new Map<string, IpWindow>();
  private readonly now: () => number;
  private readonly usernameCapacity: number;
  private readonly ipCapacity: number;
  private active = 0;

  constructor(now = () => performance.now(), usernameCapacity = 1024, ipCapacity = 64) {
    this.now = now;
    this.usernameCapacity = usernameCapacity;
    this.ipCapacity = ipCapacity;
  }

  reserve(username: string, ip: string): ((outcome: LoginOutcome) => void) | undefined {
    if (this.active >= 2) return undefined;
    const now = this.now();
    let account = this.usernames.get(username);
    let client = this.ips.get(ip);
    if (account && now >= account.until) {
      account.until = now + windowMs;
      account.failures = 0;
    }
    if (client && now >= client.until) {
      client.until = now + windowMs;
      client.attempts = 0;
      client.carried = client.pending;
    }
    if ((account && account.failures + account.pending >= 5) || (client && client.attempts + client.carried >= 30)) {
      return undefined;
    }
    if (!account && this.usernames.size >= this.usernameCapacity) {
      for (const [key, bucket] of this.usernames) {
        if (now >= bucket.until && bucket.pending === 0) this.usernames.delete(key);
      }
      if (this.usernames.size >= this.usernameCapacity) return undefined;
    }
    if (!client && this.ips.size >= this.ipCapacity) {
      for (const [key, bucket] of this.ips) {
        if (now >= bucket.until && bucket.pending === 0) this.ips.delete(key);
      }
      if (this.ips.size >= this.ipCapacity) return undefined;
    }

    if (!account) {
      account = { until: now + windowMs, failures: 0, pending: 0 };
      this.usernames.set(username, account);
    }
    if (!client) {
      client = { until: now + windowMs, attempts: 0, pending: 0, carried: 0 };
      this.ips.set(ip, client);
    }

    const reserved = account;
    const deadline = reserved.until;
    const ipDeadline = client.until;
    reserved.pending++;
    client.attempts++;
    client.pending++;
    this.active++;
    return (outcome) => {
      reserved.pending--;
      client.pending--;
      if (client.until !== ipDeadline) client.carried--;
      this.active--;
      if (reserved.until !== deadline || this.now() >= deadline) return;
      if (outcome === 'success') reserved.failures = 0;
      if (outcome === 'invalid') reserved.failures++;
    };
  }
}
