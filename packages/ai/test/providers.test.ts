import { describe, expect, it } from "vitest";
import { CircuitBreaker } from "../src/breaker";
import { runLibrarian } from "../src/librarian";
import { DEFAULT_MODELS, providersFromEnv } from "../src/providers";
import { CARE_REPLY, needsCare } from "../src/safety";
import { scriptedModel } from "../src/testing";
import type { LibrarianEvent } from "../src/types";
import { fakeTools } from "./fakes";

const modelId = (m: unknown) => (m as { modelId: string }).modelId;

describe("providersFromEnv", () => {
  it("has no provider without keys, or with empty ones", () => {
    expect(providersFromEnv({})).toEqual([]);
    expect(
      providersFromEnv({
        GROQ_API_KEY: "",
        CLOUDFLARE_API_TOKEN: "t",
        CLOUDFLARE_ACCOUNT_ID: "",
      }),
    ).toEqual([]);
  });

  it("keeps the spec's order: Claude, Groq, Gemini, Workers AI", () => {
    const all = providersFromEnv({
      CLOUDFLARE_API_TOKEN: "t",
      CLOUDFLARE_ACCOUNT_ID: "a",
      GOOGLE_GENERATIVE_AI_API_KEY: "g",
      GROQ_API_KEY: "q",
      ANTHROPIC_API_KEY: "c",
      KOSHA_GEMINI_MODEL: "gemini-other",
    });
    expect(all.map((p) => p.name)).toEqual([
      "claude",
      "groq",
      "gemini",
      "cloudflare",
    ]);
    expect(modelId(all[2]?.model)).toBe("gemini-other");
    expect(modelId(all[3]?.model)).toBe(DEFAULT_MODELS.cloudflare);
  });
});

describe("a chain of silent providers", () => {
  it("stops after two time-outs and lets the template answer", async () => {
    const silent = () => scriptedModel([{ text: "late" }], { delayMs: 2_000 });
    const last = silent();
    const out: LibrarianEvent[] = [];
    for await (const e of runLibrarian({
      providers: [
        { name: "claude", model: silent().model },
        { name: "groq", model: silent().model },
        { name: "gemini", model: last.model },
      ],
      breaker: new CircuitBreaker(),
      tools: fakeTools().tools,
      message: "Do you have Godaan?",
      timeouts: { firstChunkMs: 60, totalMs: 400 },
    }))
      out.push(e);
    expect(out.at(-1)).toEqual({ type: "done", source: "template" });
    expect(last.calls).toHaveLength(0);
  });
});

describe("needsCare", () => {
  it.each([
    "I want to kill myself",
    "i'm going to end my life",
    "how can I hurt myself",
    "I am suicidal",
    "I want to die",
  ])("answers %j with a person's number, and no model", async (message) => {
    expect(needsCare(message)).toBe(true);
    const m = scriptedModel([{ text: "x" }]);
    const out: LibrarianEvent[] = [];
    for await (const e of runLibrarian({
      providers: [{ name: "groq", model: m.model }],
      breaker: new CircuitBreaker(),
      tools: fakeTools().tools,
      message,
    }))
      out.push(e);
    expect(m.calls).toHaveLength(0);
    expect(out).toContainEqual({ type: "text", delta: CARE_REPLY });
  });

  it.each([
    "Do you have To Kill a Mockingbird?",
    "books about suicide prevention",
    "I want a book about how stars die",
    "I need The Suicide Club for my class",
    "I want to read Die With Zero",
    "I want Suicide by Durkheim for sociology",
  ])("leaves %j to the catalogue", (message) => {
    expect(needsCare(message)).toBe(false);
  });
});
