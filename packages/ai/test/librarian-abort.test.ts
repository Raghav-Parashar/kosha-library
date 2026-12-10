// The catch path of runLibrarian when the caller has gone. The SDK reports its own aborts as an
// abort part, so a throw is staged here: the stream throws just as the caller aborts.
import { beforeEach, expect, it, vi } from "vitest";
import { CircuitBreaker } from "../src/breaker";
import { runLibrarian } from "../src/librarian";
import { scriptedModel } from "../src/testing";
import type { LibrarianEvent } from "../src/types";
import { fakeTools } from "./fakes";

const staged = vi.hoisted(() => ({ ctl: new AbortController() }));

vi.mock("ai", async (original) => ({
  ...(await original<typeof import("ai")>()),
  streamText: () => ({
    stream: (async function* () {
      staged.ctl.abort();
      yield* [];
      throw new Error("socket closed");
    })(),
  }),
}));

beforeEach(() => {
  staged.ctl = new AbortController();
});

it("says nothing more and leaves the breaker alone when an abort arrives as a throw", async () => {
  const breaker = new CircuitBreaker();
  const failure = vi.spyOn(breaker, "failure");
  const release = vi.spyOn(breaker, "release");
  const ev: LibrarianEvent[] = [];
  for await (const e of runLibrarian({
    providers: [{ name: "groq", model: scriptedModel([]).model }],
    breaker,
    tools: fakeTools().tools,
    message: "Do you have Godaan?",
    signal: staged.ctl.signal,
  }))
    ev.push(e);
  expect(ev.map((e) => e.type)).toEqual(["intent"]);
  expect(failure).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledWith("groq");
});
