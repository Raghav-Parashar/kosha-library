// Text to vectors with bge-small-en-v1.5 on Cloudflare Workers AI (free daily allowance). Books and
// queries must use the same model and pooling, or distances between them mean nothing.

export const EMBEDDING_MODEL = "@cf/baai/bge-small-en-v1.5#cls";
export const EMBEDDING_SIZE = 384;

export type Embedder = (
  texts: string[],
  opts?: { timeoutMs?: number },
) => Promise<number[][]>;

export function cloudflareEmbedder(
  config: { accountId: string; token: string },
  fetcher: typeof fetch = fetch,
): Embedder {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/ai/run/@cf/baai/bge-small-en-v1.5`;
  return async (texts, opts = {}) => {
    const res = await fetcher(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ text: texts, pooling: "cls" }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
    if (!res.ok) throw new Error(`Workers AI answered ${res.status}`);
    const body = (await res.json()) as { result?: { data?: unknown } };
    const data = body.result?.data;
    if (
      !Array.isArray(data) ||
      data.length !== texts.length ||
      !data.every(
        (v) =>
          Array.isArray(v) &&
          v.length === EMBEDDING_SIZE &&
          v.every((x) => Number.isFinite(x)),
      )
    )
      throw new Error("Workers AI sent an unexpected reply");
    return data as number[][];
  };
}

export function embedderFromEnv(
  env: Record<string, string | undefined>,
): Embedder | undefined {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_API_TOKEN;
  return accountId && token
    ? cloudflareEmbedder({ accountId, token })
    : undefined;
}
