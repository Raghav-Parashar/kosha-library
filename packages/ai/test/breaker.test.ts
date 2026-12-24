import { describe, expect, it } from "vitest";
import { CircuitBreaker } from "../src/breaker";

describe("CircuitBreaker", () => {
  it("opens on a hard fault, lets one trial through after the cool-off, closes on success", () => {
    let t = 0;
    const b = new CircuitBreaker(60_000, () => t);
    expect(b.canTry("groq")).toBe(true);
    b.failure("groq", "hard");
    expect(b.canTry("groq")).toBe(false);
    t = 60_001;
    expect(b.canTry("groq")).toBe(true); // the one trial
    expect(b.canTry("groq")).toBe(false); // others wait for it
    b.success("groq");
    expect(b.canTry("groq")).toBe(true);
  });

  it("treats a fault of unstated kind as hard", () => {
    const b = new CircuitBreaker(60_000, () => 0);
    b.failure("groq");
    expect(b.canTry("groq")).toBe(false);
  });

  it("re-arms the cool-off when a trial is released", () => {
    let t = 0;
    const b = new CircuitBreaker(60_000, () => t);
    b.failure("groq", "hard");
    t = 60_001;
    expect(b.canTry("groq")).toBe(true);
    b.release("groq");
    expect(b.canTry("groq")).toBe(false);
    t = 120_002;
    expect(b.canTry("groq")).toBe(true);
  });

  it("ignores release on a closed breaker", () => {
    const b = new CircuitBreaker(60_000, () => 0);
    b.release("groq");
    expect(b.canTry("groq")).toBe(true);
  });

  it("keeps providers separate", () => {
    const b = new CircuitBreaker(60_000, () => 0);
    b.failure("groq", "hard");
    expect(b.canTry("claude")).toBe(true);
  });

  it("stays closed after two ambiguous faults and opens on the third within openMs", () => {
    let t = 0;
    const b = new CircuitBreaker(60_000, () => t);
    b.failure("groq", "ambiguous");
    t = 20_000;
    b.failure("groq", "ambiguous");
    expect(b.canTry("groq")).toBe(true);
    t = 40_000;
    b.failure("groq", "ambiguous");
    expect(b.canTry("groq")).toBe(false);
    t = 100_001;
    expect(b.canTry("groq")).toBe(true);
  });

  it("restarts the ambiguous count when the last one is older than openMs", () => {
    let t = 0;
    const b = new CircuitBreaker(60_000, () => t);
    b.failure("groq", "ambiguous");
    b.failure("groq", "ambiguous");
    t = 60_001;
    b.failure("groq", "ambiguous");
    expect(b.canTry("groq")).toBe(true);
    b.failure("groq", "ambiguous");
    expect(b.canTry("groq")).toBe(true);
    b.failure("groq", "ambiguous");
    expect(b.canTry("groq")).toBe(false);
  });

  it("starts the count again after a success", () => {
    const b = new CircuitBreaker(60_000, () => 0);
    b.failure("groq", "ambiguous");
    b.failure("groq", "ambiguous");
    b.success("groq");
    b.failure("groq", "ambiguous");
    b.failure("groq", "ambiguous");
    expect(b.canTry("groq")).toBe(true);
  });

  it.each(["hard", "ambiguous"] as const)(
    "re-opens at once when the half-open trial has a %s fault",
    (kind) => {
      let t = 0;
      const b = new CircuitBreaker(60_000, () => t);
      b.failure("groq", "hard");
      t = 60_001;
      expect(b.canTry("groq")).toBe(true);
      b.failure("groq", kind);
      expect(b.canTry("groq")).toBe(false);
      t = 120_002;
      expect(b.canTry("groq")).toBe(true);
    },
  );

  it("does not change a closed breaker's count on release", () => {
    const b = new CircuitBreaker(60_000, () => 0);
    b.failure("groq", "ambiguous");
    b.failure("groq", "ambiguous");
    b.release("groq");
    expect(b.canTry("groq")).toBe(true);
    b.failure("groq", "ambiguous");
    expect(b.canTry("groq")).toBe(false);
  });

  it("does not change the count when a trial is released", () => {
    let t = 0;
    const b = new CircuitBreaker(60_000, () => t);
    b.failure("groq", "ambiguous");
    b.failure("groq", "ambiguous");
    b.failure("groq", "ambiguous");
    t = 60_001;
    expect(b.canTry("groq")).toBe(true);
    b.release("groq");
    t = 120_002;
    expect(b.canTry("groq")).toBe(true);
    b.success("groq");
    b.failure("groq", "ambiguous");
    expect(b.canTry("groq")).toBe(true);
  });
});
