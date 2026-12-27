"use client";

import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import { Stamp } from "@/components/paper/Stamp";
import { playEnter, prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";

export interface PrivacyData {
  firstName: string;
  historyOptIn: boolean;
  loggedReads: number;
  linkedReturns: number;
  /** False for the demo readers, who have none. */
  hasPassword: boolean;
}

type Envelope = "history" | "export" | "delete" | "password";

async function call(
  url: string,
  init: RequestInit,
): Promise<{ ok: true; body: unknown } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, init);
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const p = (body ?? {}) as { detail?: string; title?: string };
      return { ok: false, error: p.detail ?? p.title ?? NETWORK_FAILURE };
    }
    return { ok: true, body };
  } catch {
    return { ok: false, error: NETWORK_FAILURE };
  }
}

/**
 * The privacy centre (DESIGN.md §4, "The vault"): a steel-grey room, each choice a sealed envelope.
 * Plain words, no dark patterns: turning history off is one click and is as easy as turning it on;
 * export downloads everything kept about you; delete asks once, then shreds the log. The vault dial
 * turns once on entry.
 */
export function PrivacyView({ data }: { data: PrivacyData }) {
  const [state, setState] = useState(data);
  const [stamps, setStamps] = useState<Partial<Record<Envelope, string>>>({});
  const [alerts, setAlerts] = useState<Partial<Record<Envelope, string>>>({});
  const [busy, setBusy] = useState<Envelope | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [said, setSaid] = useState("");
  const dial = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const deleteEnvelope = useRef<HTMLLIElement>(null);
  const keep = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!prefersReducedMotion()) {
      const S = MOTION.enter.spin;
      dial.current?.animate(
        [{ transform: `rotate(${S.from}deg)` }, { transform: "rotate(0deg)" }],
        { duration: S.duration, easing: S.ease, delay: MOTION.enter.start },
      );
    }
    let d = MOTION.enter.start;
    for (const node of root.current?.querySelectorAll("[data-enter]") ?? []) {
      playEnter(node, "rise", d);
      d += MOTION.enter.rise.step;
    }
  }, []);

  useEffect(() => {
    if (confirming) keep.current?.focus();
  }, [confirming]);

  const fail = (e: Envelope, error: string) => {
    setAlerts((a) => ({ ...a, [e]: error }));
    setSaid(error);
  };

  async function toggleHistory() {
    if (busy) return;
    setBusy("history");
    setAlerts((a) => ({ ...a, history: undefined }));
    const on = !state.historyOptIn;
    const r = await call("/api/v1/me/privacy/history", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ on }),
    });
    setBusy(null);
    if (!r.ok) return fail("history", r.error);
    setState((s) => ({ ...s, ...(r.body as Partial<PrivacyData>) }));
    setStamps((s) => ({ ...s, history: on ? "ON" : "OFF" }));
    setSaid(
      on
        ? "Reading history is on. Only you can see it."
        : "Reading history is off. Your log is hidden and nothing new is added.",
    );
  }

  async function exportData() {
    if (busy) return;
    setBusy("export");
    setAlerts((a) => ({ ...a, export: undefined }));
    try {
      const res = await fetch("/api/v1/me/export");
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "kosha-my-data.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStamps((s) => ({ ...s, export: "SEALED" }));
      setSaid("Your data is downloading as kosha-my-data.json.");
    } catch {
      fail("export", NETWORK_FAILURE);
    }
    setBusy(null);
  }

  async function deleteHistory() {
    if (busy) return;
    setBusy("delete");
    setAlerts((a) => ({ ...a, delete: undefined }));
    const r = await call("/api/v1/me/history/delete", {
      method: "POST",
      headers: { "idempotency-key": crypto.randomUUID() },
    });
    setBusy(null);
    setConfirming(false);
    if (!r.ok) return fail("delete", r.error);
    const { deletedReads, unlinkedReturns } = r.body as {
      deletedReads: number;
      unlinkedReturns: number;
    };
    shred(deleteEnvelope.current);
    setState((s) => ({ ...s, loggedReads: 0, linkedReturns: 0 }));
    setStamps((s) => ({ ...s, delete: "DELETED" }));
    setSaid(
      `Deleted ${deletedReads} ${deletedReads === 1 ? "book" : "books"} from your log and unlinked ${unlinkedReturns} returned ${unlinkedReturns === 1 ? "loan" : "loans"}.`,
    );
  }

  async function changePassword(current: string, next: string) {
    if (busy) return false;
    setBusy("password");
    setAlerts((a) => ({ ...a, password: undefined }));
    const r = await call("/api/v1/me/password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ current, next }),
    });
    setBusy(null);
    if (!r.ok) {
      fail("password", r.error);
      return false;
    }
    setStamps((s) => ({ ...s, password: "CHANGED" }));
    setSaid("Password changed. Your other devices are signed out.");
    return true;
  }

  const nothingToDelete = state.loggedReads === 0 && state.linkedReturns === 0;

  return (
    <div ref={root} className="vault">
      <div className="vault-side">
        <div ref={dial} className="vault-dial" aria-hidden="true">
          <div>your data</div>
        </div>
        <h1 className="vault-title">Privacy</h1>
        <p className="vault-lede">
          Kosha keeps only what you choose, {data.firstName}. Nothing about what
          you read is shared, and no one else can see it.
        </p>
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      <ul className="envelopes">
        <EnvelopeCard
          title="Reading history"
          line={
            state.historyOptIn
              ? `On · only you can see it · ${state.loggedReads} ${state.loggedReads === 1 ? "book" : "books"} in your log`
              : "Off · Kosha keeps no record of the books you return"
          }
          stamp={stamps.history}
          alert={alerts.history}
        >
          <button
            type="button"
            className="vault-btn"
            onClick={() => void toggleHistory()}
            aria-disabled={busy === "history" || undefined}
          >
            {state.historyOptIn ? "Turn off" : "Turn on"}
          </button>
        </EnvelopeCard>
        <EnvelopeCard
          title="Export my data"
          line="A file of your loans, holds, fines, settings and reading log"
          stamp={stamps.export}
          alert={alerts.export}
        >
          <button
            type="button"
            className="vault-btn"
            onClick={() => void exportData()}
            aria-disabled={busy === "export" || undefined}
          >
            Export
          </button>
        </EnvelopeCard>
        <EnvelopeCard
          ref={deleteEnvelope}
          title="Delete history"
          line={
            nothingToDelete
              ? "Nothing to delete: no reading log, no returned loans linked to you"
              : `Removes your reading log (${state.loggedReads}) and the link to ${state.linkedReturns} returned ${state.linkedReturns === 1 ? "loan" : "loans"}, for good`
          }
          stamp={stamps.delete}
          alert={alerts.delete}
          danger
        >
          {confirming ? (
            <fieldset className="vault-confirm">
              <legend>This can’t be undone. Delete it?</legend>
              <button
                type="button"
                className="vault-btn"
                data-tone="danger"
                onClick={() => void deleteHistory()}
                aria-disabled={busy === "delete" || undefined}
              >
                Yes, delete
              </button>
              <button
                ref={keep}
                type="button"
                className="vault-btn"
                data-tone="quiet"
                onClick={() => setConfirming(false)}
              >
                Keep it
              </button>
            </fieldset>
          ) : (
            <button
              type="button"
              className="vault-btn"
              data-tone="danger"
              onClick={() => setConfirming(true)}
              disabled={nothingToDelete}
            >
              Delete
            </button>
          )}
        </EnvelopeCard>
        {data.hasPassword && (
          <EnvelopeCard
            title="Password"
            line="Known only to you"
            stamp={stamps.password}
            alert={alerts.password}
          >
            <PasswordForm
              busy={busy === "password"}
              onChange={changePassword}
            />
          </EnvelopeCard>
        )}
      </ul>
    </div>
  );
}

function PasswordForm({
  busy,
  onChange,
}: {
  busy: boolean;
  onChange: (current: string, next: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [show, setShow] = useState(false);
  if (!open)
    return (
      <button type="button" className="vault-btn" onClick={() => setOpen(true)}>
        Change
      </button>
    );
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!(await onChange(current, next))) return;
    setCurrent("");
    setNext("");
    setOpen(false);
  }
  return (
    <form className="vault-password" onSubmit={(e) => void submit(e)}>
      <label>
        Current password
        <input
          // biome-ignore lint/a11y/noAutofocus: the member has just asked for this form
          autoFocus
          type={show ? "text" : "password"}
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          required
        />
      </label>
      <label>
        New password{" "}
        <small>at least 10 characters; your other devices are signed out</small>
        <input
          type={show ? "text" : "password"}
          autoComplete="new-password"
          minLength={10}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
        />
      </label>
      <label className="vault-show">
        <input
          type="checkbox"
          checked={show}
          onChange={(e) => setShow(e.target.checked)}
        />
        Show passwords
      </label>
      <div className="vault-confirm">
        <button type="submit" className="vault-btn" aria-disabled={busy}>
          {busy ? "Changing…" : "Change password"}
        </button>
        <button
          type="button"
          className="vault-btn"
          data-tone="quiet"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function EnvelopeCard({
  title,
  line,
  stamp,
  alert,
  danger,
  children,
  ref,
}: {
  title: string;
  line: string;
  stamp: string | undefined;
  alert: string | undefined;
  danger?: boolean;
  children: ReactNode;
  ref?: React.Ref<HTMLLIElement>;
}) {
  return (
    <li ref={ref} className="envelope" data-enter="rise">
      <h2 className="envelope-title">{title}</h2>
      <p className="envelope-line">{line}</p>
      {children}
      {stamp && (
        <div className="envelope-stamp">
          <Stamp
            land
            rotate={MOTION.stamp.rotate.default}
            ink={danger ? "#8E2F2A" : "#2B3438"}
          >
            {stamp}
          </Stamp>
        </div>
      )}
      {alert && (
        <p role="alert" className="envelope-alert">
          {alert}
        </p>
      )}
    </li>
  );
}

/** The envelope shreds into strips that fall away (catalogue "Delete history"). */
function shred(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return;
  const S = MOTION.interactions.shred;
  const strips = document.createElement("div");
  strips.className = "shred";
  strips.setAttribute("aria-hidden", "true");
  for (let i = 0; i < S.strips; i++) {
    const s = document.createElement("i");
    strips.append(s);
    s.animate(
      [
        { transform: "translateY(0)" },
        {
          transform: `translateY(${S.baseY + (i % 3) * S.yStep}px) rotate(${(i % 2 ? 1 : -1) * S.rotate}deg)`,
          opacity: 0,
        },
      ],
      {
        duration: S.duration,
        delay: S.delay + i * S.stagger,
        easing: S.ease,
        fill: "forwards",
      },
    );
  }
  el.append(strips);
  setTimeout(
    () => strips.remove(),
    S.delay + S.strips * S.stagger + S.duration + 100,
  );
}
