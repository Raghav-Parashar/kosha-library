"use client";

import type { AgeBand } from "@kosha/core";
import { useId, useState } from "react";
import { NETWORK_FAILURE } from "@/components/paper/renew";

/** Staff: a band that saves as soon as it is chosen, and goes back if the save fails. */
export function AgeBandField<T extends AgeBand | "">({
  label,
  options,
  value,
  url,
  note,
  onSaved,
}: {
  label: string;
  options: [T, string][];
  value: T;
  /** PUT { ageBand }; an empty choice is sent as null. */
  url: string;
  note: string;
  onSaved?: (v: T) => void;
}) {
  const id = useId();
  const [now, setNow] = useState(value);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(next: T) {
    if (saving) return;
    const before = now;
    setNow(next);
    setSaving(true);
    setSaid(null);
    let error: string | null = NETWORK_FAILURE;
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ageBand: next || null }),
      });
      const body = await res.json().catch(() => null);
      error = res.ok ? null : (body?.detail ?? body?.title ?? NETWORK_FAILURE);
    } catch {
      // Offline: the default message stands.
    }
    setSaving(false);
    if (error) {
      setNow(before);
      setSaid({ ok: false, text: error });
    } else {
      setSaid({ ok: true, text: "Saved" });
      onSaved?.(next);
    }
  }

  return (
    <div className="age-band">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={now}
        aria-describedby={`${id}-note`}
        // Not `disabled`: that would drop the keyboard's place while it saves.
        aria-busy={saving}
        onChange={(e) => void save(e.target.value as T)}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <span role="status" data-failed={said?.ok === false || undefined}>
        {said?.text}
      </span>
      <p id={`${id}-note`}>{note}</p>
    </div>
  );
}
