// Notices by email through Resend's HTTP API (free tier). Server-only.
import type { Sender } from "@kosha/core";

const RESEND = "https://api.resend.com/emails";
/** Resend allows 10 requests a second per account. */
const PACE_MS = 150;

export function resendSender(
  config: { apiKey: string; from: string; apiUrl?: string | undefined },
  fetcher: typeof fetch = fetch,
): Sender {
  return async (m) => {
    const res = await fetcher(config.apiUrl ?? RESEND, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        "content-type": "application/json",
        // A retry after a lost reply must not send the notice twice.
        "idempotency-key": `kosha-notice/${m.id}`,
      },
      body: JSON.stringify({
        from: config.from,
        to: [m.to],
        subject: m.subject,
        text: m.text,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      // The status only: a reply can repeat the reader's address.
      console.warn("[email] not sent", { status: res.status });
      throw new Error(`email refused (${res.status})`);
    }
    await new Promise((r) => setTimeout(r, PACE_MS));
  };
}
