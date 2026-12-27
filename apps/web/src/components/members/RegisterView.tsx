"use client";

import type { Ledger, RegisterCard } from "@kosha/core";
import {
  type CSSProperties,
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { dayMonth } from "@/components/book/format";
import { AgeBandField } from "@/components/books/AgeBandField";
import { READS_AS } from "@/components/books/ageBands";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import { playEnter, prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { useRuledAlign } from "@/design/ruled";

export interface RegisterData {
  cards: RegisterCard[];
  first: Ledger | null;
  /** False in the demo library: its members are fixed, and it has no passwords. */
  canRegister: boolean;
  /** Only an admin registers staff. */
  admin: boolean;
}

/** A setup code just made. It lives in this page's memory only: leave the page and it is gone. */
interface Issued {
  cardNumber: string;
  setupCode: string;
  expiresAt: string;
}

async function send<T>(
  url: string,
  body?: unknown,
): Promise<{ ok: true; body: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      ...(body
        ? {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const json = await res.json().catch(() => null);
    if (res.ok && json) return { ok: true, body: json as T };
    return {
      ok: false,
      error: json?.detail ?? json?.title ?? NETWORK_FAILURE,
    };
  } catch {
    return { ok: false, error: NETWORK_FAILURE };
  }
}

const rupees = (paise: number) => `₹${Math.round(paise / 100)}`;
/** Cards drawn behind the top one: a file, not a list. */
const DEPTH = 3;

/**
 * Members (DESIGN.md §4, "The register"): a rotary card file beside a ledger page of the member's
 * loans and holds. Next flips the top card away to the back of the file. A member's reading history
 * is never shown here: the ledger says only whether they keep it. Staff only.
 */
export function RegisterView({ data }: { data: RegisterData }) {
  const [at, setAt] = useState(0);
  const [q, setQ] = useState("");
  const [ledgers, setLedgers] = useState<Record<string, Ledger>>(() =>
    data.first ? { [data.first.id]: data.first } : {},
  );
  const [error, setError] = useState<string | null>(null);
  const [flipping, setFlipping] = useState(false);
  const [all, setAll] = useState(data.cards);
  const [issued, setIssued] = useState<Record<string, Issued>>({});
  const top = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLDivElement>(null);

  const cards = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s
      ? all.filter(
          (c) =>
            c.displayName.toLowerCase().includes(s) ||
            c.cardNumber.toLowerCase().includes(s),
        )
      : all;
  }, [q, all]);
  const n = cards.length;
  const current = n ? cards[((at % n) + n) % n] : undefined;

  // Enter: the cards fan in.
  useEffect(() => {
    let d = MOTION.enter.start;
    for (const node of file.current?.querySelectorAll("[data-enter]") ?? []) {
      playEnter(node, "rise", d);
      d += MOTION.enter.rise.step;
    }
  }, []);

  useEffect(() => {
    if (!current || ledgers[current.id]) return;
    let live = true;
    setError(null);
    fetch(`/api/v1/desk/members/${current.id}/ledger`)
      .then(async (r) => {
        const body = await r.json().catch(() => null);
        if (!live) return;
        if (!r.ok || !body)
          setError(body?.detail ?? body?.title ?? NETWORK_FAILURE);
        else setLedgers((l) => ({ ...l, [current.id]: body as Ledger }));
      })
      .catch(() => live && setError(NETWORK_FAILURE));
    return () => {
      live = false;
    };
  }, [current, ledgers]);

  async function step(by: 1 | -1) {
    if (flipping || n < 2) return;
    const N = MOTION.interactions.nextMember;
    if (by === 1 && top.current && !prefersReducedMotion()) {
      setFlipping(true);
      await top.current
        .animate(
          [
            { transform: "rotateX(0deg)", opacity: 1 },
            { transform: `rotateX(${N.rotateX}deg)`, opacity: 0 },
          ],
          { duration: N.duration, easing: N.ease },
        )
        .finished.catch(() => undefined);
      setFlipping(false);
    }
    setAt((a) => a + by);
  }

  const ledger = current ? ledgers[current.id] : undefined;
  const behind = Array.from(
    { length: Math.min(DEPTH, Math.max(0, n - 1)) },
    (_, i) => i + 1,
  );

  return (
    <div className="register">
      <div className="register-file-col">
        <h1 className="register-title">Members</h1>
        <label className="register-find">
          <span>Find by name or card</span>
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            autoComplete="off"
            placeholder="e.g. Aisha or CL-S-24"
          />
        </label>
        <section
          ref={file}
          className="register-file"
          aria-label={
            current
              ? `Member ${(((at % n) + n) % n) + 1} of ${n}`
              : "No members"
          }
        >
          {behind.reverse().map((i) => (
            <div
              key={i}
              className="register-card register-card-behind"
              style={{ "--i": i } as CSSProperties}
              data-enter="rise"
              aria-hidden="true"
            />
          ))}
          {current ? (
            <div
              ref={top}
              className="register-card"
              data-enter="rise"
              key={current.id}
            >
              <div className="register-card-no">
                KOSHA MEMBER · {current.cardNumber}
              </div>
              <div className="register-card-name">{current.displayName}</div>
              <div className="register-card-line">
                {current.activeLoans}{" "}
                {current.activeLoans === 1 ? "loan" : "loans"} ·{" "}
                {current.openHolds} {current.openHolds === 1 ? "hold" : "holds"}
                {current.overdueLoans > 0 && (
                  <span className="register-warn">
                    {" "}
                    · {current.overdueLoans} overdue
                  </span>
                )}
              </div>
              <div className="register-card-since">
                {current.memberType}
                {current.role !== "member" && ` · ${current.role}`} · since{" "}
                {dayMonth(current.since)} {current.since.slice(0, 4)}
              </div>
            </div>
          ) : (
            <div className="register-card">
              <div className="register-card-name">No match</div>
            </div>
          )}
          <div className="register-rail" aria-hidden="true" />
        </section>
        <div className="register-nav">
          <button
            type="button"
            className="register-btn"
            onClick={() => void step(-1)}
            disabled={n < 2}
          >
            Previous
          </button>
          <button
            type="button"
            className="register-btn"
            data-tone="gilt"
            onClick={() => void step(1)}
            disabled={n < 2}
          >
            Next member
          </button>
        </div>
        {data.canRegister ? (
          <NewMember
            admin={data.admin}
            onRegistered={(card, code) => {
              const next = [...all, card].sort(
                (a, b) =>
                  a.displayName.localeCompare(b.displayName) ||
                  a.cardNumber.localeCompare(b.cardNumber),
              );
              setAll(next);
              setQ("");
              setAt(next.findIndex((c) => c.id === card.id));
              setIssued((i) => ({ ...i, [card.id]: code }));
            }}
          />
        ) : (
          <p className="register-note">
            The demo library’s members are fixed. In a library of your own, you
            register members here and hand each a setup code.
          </p>
        )}
      </div>

      <LedgerPage
        ledger={ledger}
        canIssue={data.canRegister}
        issued={current ? issued[current.id] : undefined}
        onClosed={(id) => {
          setAll((cards) => cards.filter((c) => c.id !== id));
          setAt(0);
        }}
        onIssued={(id, code) => {
          setIssued((i) => ({ ...i, [id]: code }));
          setLedgers((l) => {
            const was = l[id];
            return was
              ? {
                  ...l,
                  [id]: {
                    ...was,
                    signIn: { state: "code", codeExpires: code.expiresAt },
                  },
                }
              : l;
          });
        }}
        loading={!!current && !ledger && !error}
        error={error}
        onAgeBand={(id, ageBand) =>
          setLedgers((l) => {
            const was = l[id];
            return was ? { ...l, [id]: { ...was, ageBand } } : l;
          })
        }
      />
    </div>
  );
}

function LedgerPage({
  ledger,
  loading,
  error,
  canIssue,
  issued,
  onIssued,
  onClosed,
  onAgeBand,
}: {
  ledger: Ledger | undefined;
  loading: boolean;
  error: string | null;
  canIssue: boolean;
  issued: Issued | undefined;
  onIssued: (memberId: string, code: Issued) => void;
  onClosed: (memberId: string) => void;
  onAgeBand: (memberId: string, ageBand: Ledger["ageBand"]) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useRuledAlign(ref);
  return (
    <section
      ref={ref}
      aria-live="polite"
      aria-busy={loading}
      className="ruled register-ledger"
      style={
        {
          "--L": "30px",
          "--rc": "rgba(90,31,29,.25)",
          lineHeight: "30px",
        } as CSSProperties
      }
    >
      {error ? (
        <p data-first role="alert" className="register-warn">
          {error}
        </p>
      ) : !ledger ? (
        <p data-first className="register-quiet">
          Opening the ledger…
        </p>
      ) : (
        <>
          <h2 data-first className="register-ledger-name">
            {ledger.displayName}
          </h2>
          <div className="register-ledger-h">loans</div>
          {ledger.loans.length === 0 && (
            <div className="register-quiet">none</div>
          )}
          {ledger.loans.map((l) => (
            <div key={l.accessionNo}>
              {l.title} · due {dayMonth(l.dueDate)}
              {l.isOverdue && <span className="register-warn"> · overdue</span>}
            </div>
          ))}
          <div className="register-ledger-h">holds</div>
          {ledger.holds.length === 0 && (
            <div className="register-quiet">none</div>
          )}
          {ledger.holds.map((h, i) => (
            <div key={`${h.title}-${h.status}-${i > 0 ? i : ""}`}>
              {h.title} ·{" "}
              {h.status === "ready"
                ? `ready, ${h.pickupShelf ?? "the desk"}`
                : "waiting"}
            </div>
          ))}
          <div className="register-ledger-h">fines</div>
          <div>
            {ledger.openFinesPaise > 0
              ? `${rupees(ledger.openFinesPaise)} open`
              : "none open"}
          </div>
          <div className="register-ledger-h">history</div>
          <div className="register-quiet">
            {ledger.keepsHistory
              ? "kept, and shown only to the member"
              : "not kept (the member chose not to)"}
          </div>
          <div className="register-ledger-h">sign-in</div>
          <SignInLines
            key={ledger.id}
            ledger={ledger}
            canIssue={canIssue}
            issued={issued}
            onIssued={(code) => onIssued(ledger.id, code)}
          />
          <div className="register-ledger-h">shelves</div>
          <AgeBandField
            key={ledger.id}
            label="Reads as"
            options={READS_AS}
            value={ledger.ageBand}
            url={`/api/v1/desk/members/${ledger.id}/age-band`}
            note="A child or teen sees only books marked for them. Staff accounts see everything."
            onSaved={(v) => onAgeBand(ledger.id, v)}
          />
          {canIssue && ledger.signIn.state !== "demo" && (
            <>
              <div className="register-ledger-h">account</div>
              <CloseLines
                key={ledger.id}
                ledger={ledger}
                onClosed={() => onClosed(ledger.id)}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}

const HOW: Record<Ledger["signIn"]["state"], string> = {
  demo: "a demo reader, who enters from the cover",
  password: "has a password",
  code: "a setup code is waiting",
  none: "can’t sign in yet",
};

/** How the member gets in, and a new setup code when they can't. Each row is one ruled line. */
function SignInLines({
  ledger,
  canIssue,
  issued,
  onIssued,
}: {
  ledger: Ledger;
  canIssue: boolean;
  issued: Issued | undefined;
  onIssued: (code: Issued) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { state, codeExpires } = ledger.signIn;

  async function issue() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await send<{ setupCode: string; expiresAt: string }>(
      `/api/v1/desk/members/${ledger.id}/setup-code`,
    );
    setBusy(false);
    setAsking(false);
    if (r.ok) onIssued({ cardNumber: ledger.cardNumber, ...r.body });
    else setError(r.error);
  }

  return (
    <>
      <div className="register-quiet">
        {HOW[state]}
        {state === "code" && codeExpires
          ? `, good until ${dayMonth(codeExpires.slice(0, 10))}`
          : ""}
        {ledger.hasEmail
          ? " · has a confirmed email address"
          : " · no email address, so notices wait at the desk"}
      </div>
      {issued && (
        <output className="register-code">
          Card <b>{issued.cardNumber}</b> · setup code <b>{issued.setupCode}</b>
        </output>
      )}
      {issued && (
        <div className="register-quiet">
          Hand it over now: it is shown only this once. They choose their
          password at Sign in, under “First time here”.
        </div>
      )}
      {canIssue &&
        state !== "demo" &&
        (asking ? (
          <div className="register-ask">
            <span>This ends their password and signs them out. Go on?</span>
            <button
              type="button"
              className="ledger-btn"
              data-tone="danger"
              aria-disabled={busy}
              onClick={() => void issue()}
            >
              Yes, new code
            </button>
            <button
              type="button"
              className="ledger-btn"
              onClick={() => setAsking(false)}
            >
              Keep it
            </button>
          </div>
        ) : (
          <div>
            <button
              type="button"
              className="ledger-btn"
              aria-disabled={busy}
              onClick={() =>
                state === "password" ? setAsking(true) : void issue()
              }
            >
              New setup code
            </button>
          </div>
        ))}
      {error && (
        <div role="alert" className="register-warn">
          {error}
        </div>
      )}
    </>
  );
}

/** Close a member's account. Asked twice: it can't be undone. */
function CloseLines({
  ledger,
  onClosed,
}: {
  ledger: Ledger;
  onClosed: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function close() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await send<{ closed: true }>(
      `/api/v1/desk/members/${ledger.id}/close`,
    );
    setBusy(false);
    setAsking(false);
    if (r.ok) onClosed();
    else setError(r.error);
  }

  return (
    <>
      {asking ? (
        <div className="register-ask">
          <span>
            This removes {ledger.displayName} and their records for good. Go on?
          </span>
          <button
            type="button"
            className="ledger-btn"
            data-tone="danger"
            aria-disabled={busy}
            onClick={() => void close()}
          >
            Yes, close it
          </button>
          <button
            type="button"
            className="ledger-btn"
            onClick={() => setAsking(false)}
          >
            Keep it
          </button>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="ledger-btn"
            data-tone="danger"
            onClick={() => setAsking(true)}
          >
            Close account
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="register-warn">
          {error}
        </div>
      )}
    </>
  );
}

const TYPES = [
  ["student", "Student"],
  ["faculty", "Faculty"],
  ["staff", "Staff"],
] as const;
const ROLES = [
  ["member", "Member"],
  ["librarian", "Librarian"],
  ["admin", "Admin"],
] as const;

/** Register a member at the desk. The answer carries their card number and a one-time setup code. */
function NewMember({
  admin,
  onRegistered,
}: {
  admin: boolean;
  onRegistered: (card: RegisterCard, code: Issued) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<(typeof TYPES)[number][0]>("student");
  const [band, setBand] = useState<Ledger["ageBand"]>("adult");
  const [role, setRole] = useState<(typeof ROLES)[number][0]>("member");
  const [cardNumber, setCardNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await send<{
      member: {
        id: string;
        displayName: string;
        cardNumber: string;
        memberType: string;
        role: string;
      };
      setupCode: string;
      expiresAt: string;
    }>("/api/v1/desk/members", {
      displayName: name,
      memberType: type,
      ageBand: band,
      ...(admin ? { role } : {}),
      ...(cardNumber.trim() ? { cardNumber: cardNumber.trim() } : {}),
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    const { member, setupCode, expiresAt } = r.body;
    onRegistered(
      {
        ...member,
        since: new Date().toISOString().slice(0, 10),
        activeLoans: 0,
        overdueLoans: 0,
        openHolds: 0,
      },
      { cardNumber: member.cardNumber, setupCode, expiresAt },
    );
    setName("");
    setCardNumber("");
    setOpen(false);
  }

  if (!open)
    return (
      <button
        type="button"
        className="register-btn register-new-open"
        onClick={() => setOpen(true)}
      >
        Register a member
      </button>
    );
  return (
    <form className="register-new" onSubmit={(e) => void submit(e)}>
      <h2>Register a member</h2>
      <label>
        Name
        <input
          // biome-ignore lint/a11y/noAutofocus: the librarian has just asked for this form
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
          maxLength={80}
          required
        />
      </label>
      <div className="register-new-row">
        <label>
          Type
          <select
            value={type}
            onChange={(e) => setType(e.target.value as typeof type)}
          >
            {TYPES.map(([v, text]) => (
              <option key={v} value={v}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reads as
          <select
            value={band}
            onChange={(e) => setBand(e.target.value as typeof band)}
          >
            {READS_AS.map(([v, text]) => (
              <option key={v} value={v}>
                {text}
              </option>
            ))}
          </select>
        </label>
      </div>
      {admin && (
        <label>
          Role
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as typeof role)}
          >
            {ROLES.map(([v, text]) => (
              <option key={v} value={v}>
                {text}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Card number <small>leave empty for a new one</small>
        <input
          value={cardNumber}
          onChange={(e) => setCardNumber(e.target.value)}
          autoComplete="off"
          maxLength={24}
        />
      </label>
      {error && (
        <p role="alert" className="register-new-error">
          {error}
        </p>
      )}
      <div className="register-nav">
        <button
          type="submit"
          className="register-btn"
          data-tone="gilt"
          aria-disabled={busy}
        >
          {busy ? "Registering…" : "Register"}
        </button>
        <button
          type="button"
          className="register-btn"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
