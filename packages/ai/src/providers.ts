// The provider chain (spec §1, §3): Claude first only when ANTHROPIC_API_KEY is set, then Groq
// when GROQ_API_KEY is set. The template is always last and lives in librarian.ts.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

export interface ProviderEntry {
  name: "claude" | "groq";
  model: LanguageModel;
}

export const DEFAULT_MODELS = {
  claude: "claude-haiku-5-5",
  // Groq free tier, tool calling. Listed by GET /openai/v1/models for the project key on
  // 2026-12-10; tool calling and first text in ~0.7 s. openai/gpt-oss-120b made four tool calls
  // and returned no text in the same trial. Override with KOSHA_GROQ_MODEL.
  groq: "qwen/qwen3.8-27b",
} as const;

export function providersFromEnv(
  env: Record<string, string | undefined>,
): ProviderEntry[] {
  const out: ProviderEntry[] = [];
  if (env.ANTHROPIC_API_KEY) {
    const anthropic = createAnthropic({ apiKey: env.ANTHROPIC_API_KEY });
    out.push({
      name: "claude",
      model: anthropic(env.KOSHA_CLAUDE_MODEL || DEFAULT_MODELS.claude),
    });
  }
  if (env.GROQ_API_KEY) {
    const groq = createGroq({ apiKey: env.GROQ_API_KEY });
    out.push({
      name: "groq",
      model: groq(env.KOSHA_GROQ_MODEL || DEFAULT_MODELS.groq),
    });
  }
  return out;
}
