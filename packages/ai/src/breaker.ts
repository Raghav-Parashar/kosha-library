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

  /** Ends a trial that proved nothing: stays open, so the next call after the cool-off may try. */
  release(name: string): void {
    const s = this.open.get(name);
    if (s) s.trial = false;
  }

  failure(name: string): void {
    this.open.set(name, { until: this.now() + this.openMs, trial: false });
  }
}
