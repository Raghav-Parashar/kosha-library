// One breaker per provider (spec §3): after `threshold` failures in a row it opens for `openMs`,
// then lets one trial call through (half-open). A single bad request cannot pause a provider for
// everyone. In memory, per server instance.

interface State {
  failures: number;
  /** 0 while closed; otherwise when the cool-off ends. */
  until: number;
  trial: boolean;
}

export class CircuitBreaker {
  private readonly states = new Map<string, State>();

  constructor(
    private readonly openMs = 60_000,
    private readonly now: () => number = Date.now,
    private readonly threshold = 3,
  ) {}

  canTry(name: string): boolean {
    const s = this.states.get(name);
    if (!s || s.until === 0) return true;
    if (this.now() < s.until || s.trial) return false;
    s.trial = true;
    return true;
  }

  success(name: string): void {
    this.states.delete(name);
  }

  failure(name: string): void {
    const s = this.states.get(name) ?? { failures: 0, until: 0, trial: false };
    s.failures++;
    s.trial = false;
    if (s.failures >= this.threshold) s.until = this.now() + this.openMs;
    this.states.set(name, s);
  }

  /** Ends a trial with no verdict. Re-arms the cool-off if open; never touches a closed breaker's count. */
  release(name: string): void {
    const s = this.states.get(name);
    if (!s || s.until === 0) return;
    s.trial = false;
    s.until = Math.max(s.until, this.now() + this.openMs);
  }
}
