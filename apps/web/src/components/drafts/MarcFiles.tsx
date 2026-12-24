"use client";

import type { MarcImport } from "@kosha/core";
import { type ChangeEvent, useRef, useState } from "react";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import type { DraftsData } from "@/server/drafts";

type Draft = DraftsData["drafts"][number];
type Reply = { drafts: Draft[]; skipped: MarcImport["skipped"] };

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Records from another library system become drafts to check; the catalogue goes out the same way. */
export function MarcFiles({
  onDrafts,
}: {
  onDrafts: (drafts: Draft[], message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    message: string;
    skipped: Reply["skipped"];
  } | null>(null);

  async function read(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Cleared so that choosing the same file again counts as a change.
    e.target.value = "";
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/v1/catalog/drafts/marc", {
        method: "POST",
        headers: {
          "content-type": "application/marc",
          "idempotency-key": crypto.randomUUID(),
        },
        body: file,
      });
      const body = (await res.json().catch(() => null)) as
        | (Reply & { detail?: string; title?: string })
        | null;
      if (!res.ok || !body) {
        setError(body?.detail ?? body?.title ?? NETWORK_FAILURE);
        return;
      }
      const message = `${count(body.drafts.length, "draft")} to check${
        body.skipped.length > 0
          ? `, ${count(body.skipped.length, "record")} left out`
          : ""
      }.`;
      setResult({ message, skipped: body.skipped });
      onDrafts(body.drafts, message);
    } catch {
      setError(NETWORK_FAILURE);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="drafts-marc" aria-labelledby="marc-h">
      <h2 id="marc-h">MARC records</h2>
      <div className="drafts-marc-row">
        <input
          ref={input}
          type="file"
          accept=".mrc,.marc,application/marc"
          hidden
          onChange={(e) => void read(e)}
        />
        <button
          type="button"
          className="drafts-btn"
          aria-disabled={busy || undefined}
          onClick={() => !busy && input.current?.click()}
        >
          {busy ? "Reading…" : "Import a .mrc file"}
        </button>
        <a href="/api/v1/catalog/export.mrc" download>
          Export the catalogue
        </a>
      </div>
      {error && (
        <p role="alert" className="drafts-error">
          {error}
        </p>
      )}
      {result && <p>{result.message}</p>}
      {result && result.skipped.length > 0 && (
        <ul>
          {result.skipped.map((s) => (
            <li key={s.record}>
              Record {s.record}
              {s.title ? `, ${s.title}` : ""}: {s.reason}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
