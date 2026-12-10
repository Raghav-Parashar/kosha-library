// One breaker per provider (spec §3). Faults come in two kinds:
// - hard: provider-wide (rate limits, 5xx, bad key, timeouts, network). The breaker opens at once.
// - ambiguous: ones a single asker might provoke (empty answers, other 4xx, stream errors). They
//   count toward `threshold`; the count restarts when the last one is older than `openMs`.
// Once open, it stays so for `openMs`, then lets one trial call through (half-open). A failed
// trial re-opens it at once. In memory, per server instance.

export type FaultKind = "hard" | "ambiguous";

interface State {
  /** Ambiguous faults in the current run. */
  faults: number;
  lastFault: number;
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

  failure(name: string, kind: FaultKind = "hard"): void {
    const now = this.now();
    const s = this.states.get(name) ?? {
      faults: 0,
      lastFault: 0,
      until: 0,
      trial: false,
    };
    const wasOpen = s.until !== 0;
    s.trial = false;
    if (kind === "ambiguous") {
      s.faults =
        s.faults > 0 && now - s.lastFault <= this.openMs ? s.faults + 1 : 1;
      s.lastFault = now;
    }
    // A failed trial (or any fault while open) re-opens at once.
    if (kind === "hard" || wasOpen || s.faults >= this.threshold)
      s.until = now + this.openMs;
    this.states.set(name, s);
  }

  /** Ends a trial with no verdict. Re-arms the cool-off if open; never changes counts. */
  release(name: string): void {
    const s = this.states.get(name);
    if (!s) return;
    s.trial = false;
    if (s.until !== 0) s.until = Math.max(s.until, this.now() + this.openMs);
  }
}
