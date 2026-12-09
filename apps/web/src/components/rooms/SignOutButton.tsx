"use client";

import { useState } from "react";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      aria-disabled={busy}
      onClick={async () => {
        if (busy) return;
        setBusy(true);
        await fetch("/api/v1/session/sign-out", { method: "POST" }).catch(
          () => undefined,
        );
        window.location.assign("/");
      }}
      className="min-h-9 rounded-control border border-ink/20 bg-transparent px-3 font-medium text-[14px] text-ink"
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
