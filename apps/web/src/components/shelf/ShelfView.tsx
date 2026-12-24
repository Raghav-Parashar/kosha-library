"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { dayMonth, waitText } from "@/components/book/format";
import { bookHref, rememberOpener } from "@/components/book/href";
import { ordinalWord } from "@/components/book/ordinal";
import { clothFor } from "@/components/books/fromEdition";
import {
  dueNote,
  localDate,
  shortDay,
  stampDate,
} from "@/components/home/format";
import { DateSlip, type SlipEntry } from "@/components/paper/DateSlip";
import { NETWORK_FAILURE, renewLoan } from "@/components/paper/renew";
import { playEnter, prefersReducedMotion, wait } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { useRuledAlign } from "@/design/ruled";
import type { ShelfData, ShelfHold, ShelfLoan } from "./types";

type Slip = {
  entries: SlipEntry[];
  dueDate: string;
  renewals: number;
  renewed: boolean;
  refused?: string;
  working?: boolean;
};

/**
 * My shelf (DESIGN.md §4, "Card pockets"): every loan is a date slip in a kraft pocket, holds are
 * reserve slips, and the reading log (only if the member keeps history) is a ruled page. Slips rise
 * out of their pockets on entry and lift on hover; Renew stamps the new date on the next ruled line.
 * On a phone a ready hold comes first, as a cloth card with its ribbon, and the pockets stack as you
 * scroll, each leaving its slip's heading in view.
 */
export function ShelfView({ data }: { data: ShelfData }) {
  const today = localDate(data.now, data.timezone);
  const [slips, setSlips] = useState<Record<string, Slip>>(() =>
    Object.fromEntries(
      data.loans.map((l) => [
        l.id,
        {
          dueDate: l.dueDate,
          renewals: l.renewals,
          renewed: false,
          entries: [{ key: l.dueDate, stamp: stampDate(l.dueDate) }],
        },
      ]),
    ),
  );
  const [holds, setHolds] = useState(data.holds);
  const [allState, setAllState] = useState<"idle" | "working" | "done">("idle");
  const [said, setSaid] = useState("");

  // Entrance: the heading rises, slips rise out of their pockets one after another.
  const root = useRef<HTMLDivElement>(null);
  const [ribbon, setRibbon] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let d = MOTION.enter.start;
    for (const node of el.querySelectorAll("[data-enter]")) {
      const kind = (node as HTMLElement).dataset.enter as "rise" | "slipup";
      playEnter(node, kind, d);
      d +=
        kind === "slipup" ? MOTION.enter.slipup.step : MOTION.enter.rise.step;
    }
    const t = setTimeout(() => setRibbon(true), MOTION.enter.ribbon.extraDelay);
    return () => clearTimeout(t);
  }, []);

  async function renew(loan: ShelfLoan) {
    const s = slips[loan.id];
    if (!s || s.working) return;
    setSlips((all) => ({
      ...all,
      [loan.id]: {
        ...(all[loan.id] as Slip),
        working: true,
        refused: undefined,
      },
    }));
    const r = await renewLoan(loan.id, s.renewals);
    setSlips((all) => {
      const prev = all[loan.id] as Slip;
      if (!r.ok)
        return {
          ...all,
          [loan.id]: { ...prev, working: false, refused: r.refused },
        };
      return {
        ...all,
        [loan.id]: {
          dueDate: r.dueDate,
          renewals: r.renewals,
          renewed: true,
          working: false,
          entries: [
            ...prev.entries.map((e) => ({ ...e, land: false })),
            {
              key: r.dueDate,
              stamp: stampDate(r.dueDate),
              note: <span className="text-on-shelf">renewed</span>,
              land: true,
              rotate: MOTION.stamp.rotate.pocket,
            },
          ],
        },
      };
    });
    setSaid(
      r.ok
        ? `${loan.title} renewed, now due ${stampDate(r.dueDate)}.`
        : `${loan.title}: ${r.refused}`,
    );
  }

  async function renewAll() {
    if (allState !== "idle") return;
    setAllState("working");
    for (const [i, loan] of data.loans.entries()) {
      if (i > 0) await wait(MOTION.pocket.renewStagger);
      await renew(loan);
    }
    setAllState("done");
  }

  const ready = holds.filter((h) => h.status === "ready");
  const waiting = holds.filter((h) => h.status === "waiting");
  const notes = Object.values(slips)
    .filter((s) => !s.renewed)
    .map((s) => dueNote(today, s.dueDate).text);
  const overdue = notes.filter((t) => t.startsWith("overdue")).length;
  const dueSoon = notes.filter((t) => t === "today" || t === "tomorrow").length;
  const summary = [
    data.loans.length ? `${data.loans.length} on loan` : "Nothing on loan",
    overdue ? `${overdue} overdue` : null,
    dueSoon ? `${dueSoon} due by tomorrow` : null,
    ready.length ? `${ready.length} ready to collect` : null,
    waiting.length ? `${waiting.length} waiting` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      ref={root}
      className="mx-auto max-w-[1180px] px-[max(5vw,16px)] pt-[clamp(28px,5vw,56px)] pb-24"
    >
      <h1
        data-enter="rise"
        className="m-0 text-[clamp(38px,5.5vw,56px)] text-room-ink"
      >
        My shelf
      </h1>
      <p data-enter="rise" className="mt-2 mb-8 text-[#5c4a33] text-[16px]">
        {summary}
      </p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>

      {ready.length > 0 && (
        <ul className="ready-cards" aria-label="Ready for pickup">
          {ready.map((h) => (
            <li key={h.id} className="cloth ready-card" data-enter="rise">
              <div className="pocket-kicker">Ready for pickup</div>
              <Link
                href={bookHref(h.workId)}
                onClick={(e) => rememberOpener(e.currentTarget)}
                className="pocket-title"
              >
                {h.title}
              </Link>
              <div className="ready-card-where">
                Shelf {h.pickupShelf ?? "at the desk"}
                {h.readyUntil &&
                  ` · until ${shortDay(h.readyUntil, data.timezone)}`}
              </div>
              <i
                className="ready-ribbon"
                data-drop={ribbon || undefined}
                aria-hidden="true"
              />
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="shelf-loans">
        <h2 id="shelf-loans" className="shelf-h">
          On loan
        </h2>
        {data.loans.length === 0 ? (
          <p className="shelf-empty">
            Nothing on loan. Borrow at the desk, or place a hold from any book.
          </p>
        ) : (
          <>
            <ul className="pockets">
              {data.loans.map((l, i) => (
                <LoanPocket
                  key={l.id}
                  at={i}
                  loan={l}
                  slip={slips[l.id] as Slip}
                  today={today}
                  onRenew={() => void renew(l)}
                />
              ))}
            </ul>
            {data.loans.length > 1 && (
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void renewAll()}
                  aria-disabled={allState !== "idle"}
                  className="shelf-primary"
                >
                  {allState === "working"
                    ? "Renewing…"
                    : allState === "done"
                      ? "Renewed"
                      : "Renew all"}
                </button>
                <span className="font-mono text-[#5c4a33] text-[13px]">
                  a renewal adds the loan period again, if no one is waiting
                </span>
              </div>
            )}
          </>
        )}
      </section>

      <section
        aria-labelledby="shelf-holds"
        className="mt-14"
        data-only-ready={
          (ready.length > 0 && waiting.length === 0) || undefined
        }
      >
        <h2 id="shelf-holds" className="shelf-h">
          Holds
        </h2>
        {holds.length === 0 ? (
          <p className="shelf-empty">
            No holds. Place one from any book, and it waits here as a reserve
            slip.
          </p>
        ) : (
          <ul className="pockets">
            {[...ready, ...waiting].map((h) =>
              h.status === "ready" ? (
                <ReadyPocket
                  key={h.id}
                  hold={h}
                  timezone={data.timezone}
                  ribbon={ribbon}
                />
              ) : (
                <ReservePocket
                  key={h.id}
                  at={waiting.indexOf(h)}
                  hold={h}
                  onCancelled={() => {
                    setHolds((all) => all.filter((x) => x.id !== h.id));
                    setSaid(`Your hold on ${h.title} is cancelled.`);
                  }}
                />
              ),
            )}
          </ul>
        )}
      </section>

      <section aria-labelledby="shelf-log" className="mt-14">
        <h2 id="shelf-log" className="shelf-h">
          Reading log
        </h2>
        <ReadingLog history={data.history} />
      </section>
    </div>
  );
}

function LoanPocket({
  at,
  loan,
  slip,
  today,
  onRenew,
}: {
  /** Place in the phone's stack of pockets. */
  at: number;
  loan: ShelfLoan;
  slip: Slip;
  today: string;
  onRenew: () => void;
}) {
  const note = dueNote(today, slip.dueDate);
  const due = slip.renewed
    ? `due ${dayMonth(slip.dueDate)}`
    : note.text
      ? note.tone === "overdue" && note.text.startsWith("overdue")
        ? note.text
        : `due ${note.text}`
      : `due ${dayMonth(slip.dueDate)}`;
  const tone = slip.renewed ? "renewed" : note.tone;
  return (
    <li className="pocket" style={{ "--i": at } as CSSProperties}>
      <div className="pocket-slip" data-enter="slipup">
        <DateSlip
          heading={`DATE DUE · ${loan.title.toUpperCase()}`}
          meta={loan.accessionNo}
          entries={slip.entries}
          lines={8}
          pitch={22}
        />
      </div>
      <div className="pocket-front">
        <Link
          href={bookHref(loan.workId)}
          onClick={(e) => rememberOpener(e.currentTarget)}
          className="pocket-title"
        >
          {loan.title}
        </Link>
        <div className="pocket-author">{loan.authorLine}</div>
        <div className="pocket-due" data-tone={tone}>
          <i aria-hidden="true" />
          {due}
        </div>
        <button
          type="button"
          className="pocket-btn"
          onClick={onRenew}
          aria-disabled={slip.working || undefined}
          aria-label={`Renew ${loan.title}`}
        >
          Renew
        </button>
        {slip.refused && (
          <p role="alert" className="pocket-alert">
            {slip.refused}
          </p>
        )}
      </div>
    </li>
  );
}

function ReadyPocket({
  hold,
  timezone,
  ribbon,
}: {
  hold: ShelfHold;
  timezone: string;
  ribbon: boolean;
}) {
  return (
    <li className="pocket" data-kind="ready">
      <div className="pocket-slip pocket-book" data-enter="slipup">
        <div
          aria-hidden="true"
          className="cloth pocket-cover"
          style={{ "--c": clothFor(hold.workId) } as CSSProperties}
        >
          {hold.title}
        </div>
        <i
          className="ready-ribbon"
          data-drop={ribbon || undefined}
          aria-hidden="true"
        />
      </div>
      <div className="pocket-front">
        <div className="pocket-kicker">Ready for pickup</div>
        <Link
          href={bookHref(hold.workId)}
          onClick={(e) => rememberOpener(e.currentTarget)}
          className="pocket-title"
        >
          {hold.title}
        </Link>
        <div className="pocket-author">
          Shelf {hold.pickupShelf ?? "at the desk"}
          {hold.readyUntil && ` · until ${shortDay(hold.readyUntil, timezone)}`}
        </div>
        <div className="pocket-due" data-tone="ready">
          <i aria-hidden="true" />
          your hold is in
        </div>
      </div>
    </li>
  );
}

function ReservePocket({
  at,
  hold,
  onCancelled,
}: {
  at: number;
  hold: ShelfHold;
  onCancelled: () => void;
}) {
  const [step, setStep] = useState<"idle" | "confirm" | "working" | "gone">(
    "idle",
  );
  const [alert, setAlert] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const li = useRef<HTMLLIElement>(null);
  const keep = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (step === "confirm") keep.current?.focus();
  }, [step]);

  async function cancel() {
    if (step === "working") return;
    setStep("working");
    setAlert(null);
    key.current ??= crypto.randomUUID();
    let res: Response;
    try {
      res = await fetch(`/api/v1/holds/${hold.id}/cancel`, {
        method: "POST",
        headers: { "idempotency-key": key.current },
      });
    } catch {
      setAlert(NETWORK_FAILURE);
      setStep("confirm");
      return;
    }
    if (!res.ok) {
      key.current = null;
      const p = (await res.json().catch(() => ({}))) as {
        detail?: string;
        title?: string;
      };
      setAlert(p.detail ?? p.title ?? NETWORK_FAILURE);
      setStep("idle");
      return;
    }
    setStep("gone");
    // The slip goes back into the pocket and the pocket folds away (catalogue "Not now").
    const el = li.current;
    if (el && !prefersReducedMotion()) {
      await el
        .animate(
          [
            { transform: "scaleY(1)", opacity: 1 },
            { transform: "scaleY(0)", opacity: 0 },
          ],
          { duration: 350, easing: "ease-in", fill: "forwards" },
        )
        .finished.catch(() => undefined);
    }
    onCancelled();
  }

  const place =
    hold.position !== null
      ? `${ordinalWord(hold.position)} in line`
      : "in line";
  return (
    <li
      ref={li}
      className="pocket"
      data-kind="reserve"
      style={{ "--i": at } as CSSProperties}
    >
      <div className="pocket-slip" data-enter="slipup">
        <DateSlip
          heading={`RESERVE SLIP · ${hold.title.toUpperCase()}`}
          entries={[]}
          rows={[
            place,
            ...(hold.wait
              ? [`${waitText(hold.wait)}${hold.wait.isDemo ? " (demo)" : ""}`]
              : []),
          ]}
          lines={8}
          pitch={22}
        />
      </div>
      <div className="pocket-front">
        <Link
          href={bookHref(hold.workId)}
          onClick={(e) => rememberOpener(e.currentTarget)}
          className="pocket-title"
        >
          {hold.title}
        </Link>
        <div className="pocket-author">{hold.authorLine}</div>
        <div className="pocket-due" data-tone="waiting">
          <i aria-hidden="true" />
          {`You’re ${place}`}
          {hold.wait &&
            ` · ${waitText(hold.wait)}${hold.wait.isDemo ? " (demo estimate)" : " (estimate)"}`}
        </div>
        {step === "idle" || step === "gone" ? (
          <button
            type="button"
            className="pocket-btn"
            onClick={() => setStep("confirm")}
            aria-label={`Cancel your hold on ${hold.title}`}
            disabled={step === "gone"}
          >
            Cancel hold
          </button>
        ) : (
          <fieldset className="pocket-confirm">
            <legend>Cancel this hold?</legend>
            <button
              type="button"
              className="pocket-btn pocket-btn-danger"
              onClick={() => void cancel()}
              aria-disabled={step === "working" || undefined}
            >
              Yes, cancel
            </button>
            <button
              ref={keep}
              type="button"
              className="pocket-btn"
              onClick={() => setStep("idle")}
            >
              Keep it
            </button>
          </fieldset>
        )}
        {alert && (
          <p role="alert" className="pocket-alert">
            {alert}
          </p>
        )}
      </div>
    </li>
  );
}

/** The reading log: one returned book per ruled line, newest first. Only the member sees it. */
function ReadingLog({ history }: { history: ShelfData["history"] }) {
  const ref = useRef<HTMLDivElement>(null);
  useRuledAlign(ref);
  if (!history.optedIn)
    return (
      <p className="shelf-empty">
        Reading history is off. Kosha keeps no record of the books you return,
        so there is nothing to show here.{" "}
        <Link href="/privacy" className="underline underline-offset-2">
          Change this in Privacy
        </Link>
      </p>
    );
  if (history.items.length === 0)
    return (
      <p className="shelf-empty">
        Nothing returned yet. Books you return will be listed here, for you
        only.
      </p>
    );
  return (
    <div
      ref={ref}
      className="ruled reading-log"
      style={
        {
          "--L": "30px",
          "--rc": "rgba(90,31,29,.22)",
          lineHeight: "30px",
        } as CSSProperties
      }
    >
      <div data-first className="reading-log-head">
        <span>READING LOG</span>
        <span>
          only you can see this ·{" "}
          <Link href="/privacy" className="underline underline-offset-2">
            privacy
          </Link>
        </span>
      </div>
      <ol className="m-0 list-none p-0">
        {history.items.map((e) => (
          <li key={`${e.workId}-${e.returned}`} className="reading-log-row">
            <span className="reading-log-date">{stampDate(e.returned)}</span>
            <Link
              href={bookHref(e.workId)}
              onClick={(ev) => rememberOpener(ev.currentTarget)}
              className="reading-log-title"
            >
              {e.title}
            </Link>
            <span className="reading-log-author">{e.authorLine}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
