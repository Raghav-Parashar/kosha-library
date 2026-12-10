import { describe, expect, it } from "vitest";
import { CircuitBreaker } from "../src/breaker";

describe("CircuitBreaker", () => {
  it("opens on failure, lets one trial through after the cool-off, closes on success", () => {
    let t = 0;
    const b = new CircuitBreaker(60_000, () => t);
    expect(b.canTry("groq")).toBe(true);
    b.failure("groq");
    expect(b.canTry("groq")).toBe(false);
    t = 60_001;
    expect(b.canTry("groq")).toBe(true); // the one trial
    expect(b.canTry("groq")).toBe(false); // others wait for it
    b.success("groq");
    expect(b.canTry("groq")).toBe(true);
  });

  it("re-arms the cool-off when a trial is released", () => {
    let t = 0;
    const b = new CircuitBreaker(60_000, () => t);
    b.failure("groq");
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
    b.failure("groq");
    expect(b.canTry("claude")).toBe(true);
  });
});
