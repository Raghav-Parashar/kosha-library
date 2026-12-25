// Shared by the catalogue room (desk) and the phone scanner: the POST helper with an idempotency
// key and the main-entry heading of a catalogue card.
import { NETWORK_FAILURE } from "@/components/paper/renew";

export async function post<T>(url: string, key: string, body?: unknown) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "idempotency-key": key,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json().catch(() => null)) as
      | (T & { detail?: string; title?: string })
      | null;
    if (!res.ok || !json)
      return {
        ok: false as const,
        error: json?.detail ?? json?.title ?? NETWORK_FAILURE,
      };
    return { ok: true as const, body: json as T };
  } catch {
    return { ok: false as const, error: NETWORK_FAILURE };
  }
}

/** "Narayan, R. K." from "R. K. Narayan", as a catalogue card heads its main entry. */
export function mainEntry(author: string | undefined): string {
  if (!author) return "";
  if (author.includes(",")) return author;
  const parts = author.trim().split(/\s+/);
  const last = parts.pop();
  return parts.length ? `${last}, ${parts.join(" ")}` : (last ?? "");
}

/** The catalogues an ISBN is looked up in, by the draft's `source`. */
export const LOOKED_UP: Record<string, string> = {
  openlibrary: "Open Library",
  loc: "Library of Congress",
};
