"use client";

import type { Ledger, RegisterCard } from "@kosha/core";
import {
  type CSSProperties,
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
  const top = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLDivElement>(null);

  const cards = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s
      ? data.cards.filter(
          (c) =>
            c.displayName.toLowerCase().includes(s) ||
            c.cardNumber.toLowerCase().includes(s),
        )
      : data.cards;
  }, [q, data.cards]);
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
      </div>

      <LedgerPage
        ledger={ledger}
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
  onAgeBand,
}: {
  ledger: Ledger | undefined;
  loading: boolean;
  error: string | null;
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
        </>
      )}
    </section>
  );
}
