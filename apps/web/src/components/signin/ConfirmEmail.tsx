"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { NETWORK_FAILURE } from "@/components/paper/renew";

/**
 * The token rides after the # of the link, so it reaches no server until this button is pressed. A
 * button, not the page load: a mail scanner that opens links confirms nothing.
 */
export function ConfirmEmail() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<"ready" | "busy" | "done">("ready");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setToken(window.location.hash.slice(1)), []);

  async function confirm() {
    if (state !== "ready" || !token) return;
    setState("busy");
    setError(null);
    let failed: string | null = NETWORK_FAILURE;
    try {
      const res = await fetch("/api/v1/session/email/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await res.json().catch(() => null);
      failed = res.ok ? null : (body?.detail ?? body?.title ?? NETWORK_FAILURE);
    } catch {
      // Offline: the default message stands.
    }
    if (failed) {
      setError(failed);
      setState("ready");
    } else setState("done");
  }

  return (
    <div className="notice-card signin">
      <p className="notice-call">KOSHA MEMBER</p>
      <h1>{state === "done" ? "Address confirmed" : "Confirm your email"}</h1>
      {state === "done" ? (
        <p role="status">
          Hold and overdue notices will come to this address, and a link if you
          forget your password.
        </p>
      ) : token === "" ? (
        <p>
          This page needs the link from the message we sent. Open that link
          again, or add your address once more from Privacy.
        </p>
      ) : (
        <>
          <p>
            Press the button to tell the library this address is yours. If you
            didn’t ask for this, close the page and nothing happens.
          </p>
          {error && (
            <p role="alert" className="signin-error">
              {error}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void confirm();
            }}
          >
            <button
              type="submit"
              className="signin-go"
              aria-disabled={state === "busy" || token === null}
            >
              {state === "busy" ? "One moment…" : "Confirm this address"}
            </button>
          </form>
        </>
      )}
      <p className="notice-links">
        <Link href="/privacy">Privacy</Link>
        <Link href="/">Back to the cover</Link>
      </p>
    </div>
  );
}
