import crypto from "node:crypto";

export function normalizeIp(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
}

function sameSecret(presented: string, expected: string): boolean {
  const left = Buffer.from(presented);
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function loginClientIp(
  req: { socket: { remoteAddress?: string }; header(name: string): string | undefined },
  serviceKey: string,
): string {
  const peer = normalizeIp(req.socket.remoteAddress ?? "unknown") || "unknown";
  if (!serviceKey) return peer;
  const presented = req.header("x-service-key") ?? "";
  const forwarded = req.header("x-forwarded-for");
  if (!forwarded || !sameSecret(presented, serviceKey)) return peer;
  const first = forwarded.split(",")[0]?.trim();
  return first ? normalizeIp(first) : peer;
}

export class LoginGuard {
  private readonly pairs = new Map<string, { failures: number; blockedUntil: number }>();
  private readonly ipFailures = new Map<string, number[]>();
  private readonly ipInFlight = new Map<string, number>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  retryAfter(ip: string, username: string): number | null {
    const current = this.now();
    const recent = this.recent(ip, current);
    const inFlight = this.ipInFlight.get(ip) ?? 0;
    if (recent.length + inFlight >= 30) {
      const oldest = recent[0] ?? current;
      return Math.max(1, Math.ceil((oldest + 60_000 - current) / 1000));
    }
    const state = this.pairs.get(this.key(ip, username));
    if (state && state.blockedUntil > current) {
      return Math.max(1, Math.ceil((state.blockedUntil - current) / 1000));
    }
    return null;
  }

  begin(ip: string): void {
    this.ipInFlight.set(ip, (this.ipInFlight.get(ip) ?? 0) + 1);
  }

  end(ip: string): void {
    this.ipInFlight.set(ip, Math.max(0, (this.ipInFlight.get(ip) ?? 1) - 1));
  }

  succeed(ip: string, username: string): void {
    this.pairs.delete(this.key(ip, username));
  }

  fail(ip: string, username: string): void {
    const current = this.now();
    const recent = this.recent(ip, current);
    recent.push(current);
    this.ipFailures.set(ip, recent);
    const key = this.key(ip, username);
    const state = this.pairs.get(key) ?? { failures: 0, blockedUntil: 0 };
    state.failures += 1;
    if (state.failures >= 5) {
      const delaySec = Math.min(60, 2 ** (state.failures - 5));
      state.blockedUntil = current + delaySec * 1000;
    }
    this.pairs.set(key, state);
  }

  private key(ip: string, username: string): string {
    return `${ip}\n${username}`;
  }

  private recent(ip: string, current: number): number[] {
    const recent = (this.ipFailures.get(ip) ?? []).filter((stamp) => current - stamp < 60_000);
    this.ipFailures.set(ip, recent);
    return recent;
  }
}
