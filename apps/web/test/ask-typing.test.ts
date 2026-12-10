import { afterEach, describe, expect, it, vi } from "vitest";
import { typeQuestion } from "@/components/ask/typeQuestion";

// The desk's chip path is `if (await typeQuestion(...)) ask(...)`, and unmounting bumps the
// typing token. The web tests run in node (no DOM), so this drives that path directly.
function chip(text: string, token: { current: number }) {
  const mine = ++token.current;
  const typed: string[] = [];
  const done = typeQuestion(text, {
    setText: (t) => typed.push(t),
    isCurrent: () => mine === token.current,
    pause: (ms) => new Promise((r) => setTimeout(r, ms)),
    msPerChar: 24,
    instant: false,
  }).then(async (ok) => {
    if (ok) await fetch("/api/v1/ai/chat", { method: "POST" });
  });
  return { typed, done };
}

describe("typeQuestion", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("types the whole question, then lets the desk ask", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => new Response(null));
    vi.stubGlobal("fetch", fetch);
    const { typed, done } = chip("Renew Clean Code", { current: 0 });
    await vi.runAllTimersAsync();
    await done;
    expect(typed.at(-1)).toBe("Renew Clean Code");
    expect(fetch).toHaveBeenCalledWith("/api/v1/ai/chat", { method: "POST" });
  });

  it("never asks when the desk unmounts mid-typing", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => new Response(null));
    vi.stubGlobal("fetch", fetch);
    const token = { current: 0 };
    const { typed, done } = chip("Is Klara and the Sun available?", token);
    await vi.advanceTimersByTimeAsync(24 * 5);
    token.current++; // the unmount cleanup
    await vi.runAllTimersAsync();
    await done;
    expect(typed.length).toBeLessThan("Is Klara and the Sun available?".length);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("stops at once under reduced motion when already stale", async () => {
    const setText = vi.fn();
    const ok = await typeQuestion("What’s due this week?", {
      setText,
      isCurrent: () => false,
      pause: async () => {},
      msPerChar: 24,
      instant: true,
    });
    expect(ok).toBe(false);
    expect(setText).not.toHaveBeenCalled();
  });
});
