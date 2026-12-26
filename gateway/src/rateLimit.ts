export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  allow(key: string): boolean {
    const current = this.now();
    const recent = (this.hits.get(key) ?? []).filter((stamp) => current - stamp < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(current);
    this.hits.set(key, recent);
    if (this.hits.size > 1000) this.prune(current);
    return true;
  }

  private prune(current: number): void {
    for (const [key, stamps] of this.hits) {
      const recent = stamps.filter((stamp) => current - stamp < this.windowMs);
      if (!recent.length) this.hits.delete(key);
      else this.hits.set(key, recent);
    }
  }
}
