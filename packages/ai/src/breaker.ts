// One breaker per provider (spec §3): open for `openMs` after a failure, then one trial call
// (half-open). In memory, per server instance.

export class CircuitBreaker {
  private readonly open = new Map<string, { until: number; trial: boolean }>();

  constructor(
    private readonly openMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  canTry(name: string): boolean {
    const s = this.open.get(name);
    if (!s) return true;
    if (this.now() < s.until || s.trial) return false;
    s.trial = true;
    return true;
  }

  success(name: string): void {
    this.open.delete(name);
  }

  /** Ends a trial with no verdict (caller left). The cool-off restarts, so it cannot be used to hammer a provider. */
  release(name: string): void {
    const s = this.open.get(name);
    if (!s) return;
    s.trial = false;
    s.until = Math.max(s.until, this.now() + this.openMs);
  }

  failure(name: string): void {
    this.open.set(name, { until: this.now() + this.openMs, trial: false });
  }
}
