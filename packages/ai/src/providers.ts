// The provider chain (spec §7): Claude, Groq, Gemini Flash-Lite, then Cloudflare Workers AI, each only
// when its key is set. The template is always last and lives in librarian.ts.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { Source } from "./types";

export interface ProviderEntry {
  name: Exclude<Source, "template">;
  model: LanguageModel;
}

export const DEFAULT_MODELS = {
  claude: "claude-haiku-5-5",
  // Groq free tier, tool calling. Listed by GET /openai/v1/models for the project key on
  // 2026-12-10; tool calling and first text in ~0.7 s. openai/gpt-oss-120b made four tool calls
  // and returned no text in the same trial. Override with KOSHA_GROQ_MODEL.
  groq: "qwen/qwen3.8-27b",
  // Stable, free of charge on the free tier, no shutdown date announced (Google's docs, 2026-12-25).
  gemini: "gemini-3.5-flash-lite",
  // Supports tool calling (Cloudflare's docs, 2026-12-25). 10,000 free neurons a day, shared with
  // the embeddings.
  cloudflare: "@cf/google/gemma-4-26b-a4b-it",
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
  if (env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const google = createGoogle({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY });
    out.push({
      name: "gemini",
      model: google(env.KOSHA_GEMINI_MODEL || DEFAULT_MODELS.gemini),
    });
  }
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN) {
    const cloudflare = createOpenAICompatible({
      name: "cloudflare",
      apiKey: env.CLOUDFLARE_API_TOKEN,
      baseURL: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/ai/v1`,
    });
    out.push({
      name: "cloudflare",
      model: cloudflare.chatModel(
        env.KOSHA_CLOUDFLARE_MODEL || DEFAULT_MODELS.cloudflare,
      ),
    });
  }
  return out;
}
