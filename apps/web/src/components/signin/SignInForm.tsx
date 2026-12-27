"use client";

import Link from "next/link";
import { type FormEvent, useId, useRef, useState } from "react";
import { NETWORK_FAILURE } from "@/components/paper/renew";

/**
 * A card number and a password; or, the first time and after forgetting it, the one-time setup code
 * from the desk and a password of the member's own choosing.
 */
export function SignInForm({
  libraryName,
  startAtSetup,
}: {
  libraryName: string;
  startAtSetup: boolean;
}) {
  const [setup, setSetup] = useState(startAtSetup);
  const [card, setCard] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const first = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    let failed: string = NETWORK_FAILURE;
    try {
      const res = await fetch(`/api/v1/session/${setup ? "setup" : "card"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          setup
            ? { cardNumber: card, code, password }
            : { cardNumber: card, password },
        ),
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.member) {
        // A full load: every room reads the new session from the start.
        window.location.assign(
          body.member.role === "member" ? "/home" : "/desk",
        );
        return;
      }
      failed = body?.detail ?? body?.title ?? NETWORK_FAILURE;
    } catch {
      // Offline: the default message stands.
    }
    setError(failed);
    setBusy(false);
  }

  function switchTo(next: boolean) {
    setSetup(next);
    setError(null);
    setPassword("");
    first.current?.focus();
  }

  return (
    <div className="notice-card signin">
      <p className="notice-call">KOSHA MEMBER · {libraryName}</p>
      <h1>{setup ? "Choose your password" : "Sign in"}</h1>
      {setup && (
        <p className="signin-hint">
          The desk gave you a setup code with your card. It works once. Staff
          never see the password you choose.
        </p>
      )}
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Card number
          <input
            ref={first}
            type="text"
            name="username"
            autoComplete="username"
            autoCapitalize="characters"
            spellCheck={false}
            value={card}
            onChange={(e) => setCard(e.target.value)}
            required
          />
        </label>
        {setup && (
          <label>
            Setup code
            <input
              type="text"
              name="setup-code"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXXX-XXXXX"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          </label>
        )}
        <label>
          {setup ? "New password" : "Password"}
          <input
            type={show ? "text" : "password"}
            name="password"
            autoComplete={setup ? "new-password" : "current-password"}
            aria-describedby={setup ? `${id}-rule` : undefined}
            minLength={setup ? 10 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {setup && (
          <p id={`${id}-rule`} className="signin-hint">
            At least 10 characters. A few words together work well.
          </p>
        )}
        <label className="signin-show">
          <input
            type="checkbox"
            checked={show}
            onChange={(e) => setShow(e.target.checked)}
          />
          Show password
        </label>
        {error && (
          <p role="alert" className="signin-error">
            {error}
          </p>
        )}
        <button type="submit" className="signin-go" aria-disabled={busy}>
          {busy
            ? "One moment…"
            : setup
              ? "Set password and sign in"
              : "Sign in"}
        </button>
      </form>
      <p className="notice-links">
        <button type="button" onClick={() => switchTo(!setup)}>
          {setup
            ? "I already have a password"
            : "First time here, or forgot your password?"}
        </button>
        <Link href="/walk">Back to the shelves</Link>
      </p>
    </div>
  );
}
