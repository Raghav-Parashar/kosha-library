"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { shelfBookFrom } from "@/components/books/fromEdition";
import { Shelf } from "@/components/books/Shelf";
import { DateSlip, type SlipEntry } from "@/components/paper/DateSlip";
import { playEnter, wait } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { dueNote, greeting, localDate, shortDay, stampDate } from "./format";
import type { HomeData, HomeLoan } from "./types";

type RenewState = { entries: SlipEntry[]; refused?: string; dueDate: string };

const REFUSALS: Record<string, string> = {
  holds_waiting: "Can’t renew: someone is waiting for it.",
  renewal_limit_reached: "No renewals left on this loan.",
  demo_write_limit: "The demo’s daily limit is reached. Try again tomorrow.",
};

/** The note after a due date: overdue / tomorrow / weekday, and how often it was renewed. */
function slipNote(today: string, dueDate: string, renewals = 0) {
  const n = dueNote(today, dueDate);
  const renewed =
    renewals > 0 ? (
      <span className="text-on-shelf">
        renewed{renewals > 1 ? ` ×${renewals}` : ""}
      </span>
    ) : null;
  if (!n.text) return renewed ?? undefined;
  return (
    <>
      <b
        className={
          n.tone === "overdue" ? "text-madder" : "font-normal text-[#5c554b]"
        }
      >
        {n.text}
      </b>
      {renewed && <> · {renewed}</>}
    </>
  );
}

/** The reading room (DESIGN.md §4 Home): ready hold, date slips, a short shelf. */
export function HomeView({ data }: { data: HomeData }) {
  const today = localDate(data.now, data.timezone);
  const ready = data.holds.filter((h) => h.status === "ready");
  const waiting = data.holds.filter((h) => h.status === "waiting");
  const [slips, setSlips] = useState<Record<string, RenewState>>(() =>
    Object.fromEntries(
      data.loans.map((l) => [
        l.id,
        {
          dueDate: l.dueDate,
          entries: [
            {
              key: l.dueDate,
              stamp: stampDate(l.dueDate),
              note: slipNote(today, l.dueDate, l.renewals),
            },
          ],
        },
      ]),
    ),
  );
  const [renewing, setRenewing] = useState<"idle" | "working" | "done">("idle");

  const dueThisWeek = Object.values(slips).filter((s) => {
    const n = dueNote(today, s.dueDate);
    return n.tone !== "plain";
  }).length;

  // Entrance: greeting rises, the ready ribbon drops, slips rise out of their pockets.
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

  async function renewAll() {
    if (renewing !== "idle") return;
    setRenewing("working");
    for (const [i, loan] of data.loans.entries()) {
      if (i > 0) await wait(MOTION.pocket.renewStagger);
      await renewOne(loan);
    }
    setRenewing("done");
  }

  async function renewOne(loan: HomeLoan) {
    const res = await fetch(`/api/v1/loans/${loan.id}/renew`, {
      method: "POST",
      headers: { "Idempotency-Key": `renew-${loan.id}-${loan.renewals}` },
    });
    if (!res.ok) {
      const problem = (await res.json().catch(() => ({}))) as {
        code?: string;
        title?: string;
      };
      const refused =
        REFUSALS[problem.code ?? ""] ??
        problem.title ??
        "That didn’t go through. Try again.";
      setSlips((s) => ({
        ...s,
        [loan.id]: { ...(s[loan.id] as RenewState), refused },
      }));
      return;
    }
    const renewed = (await res.json()) as { dueDate: string };
    setSlips((s) => {
      const prev = s[loan.id] as RenewState;
      return {
        ...s,
        [loan.id]: {
          dueDate: renewed.dueDate,
          entries: [
            ...prev.entries.map((e) => ({
              ...e,
              note: undefined,
              land: false,
            })),
            {
              key: renewed.dueDate,
              stamp: stampDate(renewed.dueDate),
              note: <span className="text-on-shelf">renewed</span>,
              land: true,
              rotate: -2,
            },
          ],
        },
      };
    });
  }

  const recs = data.recommendations;
  const books = recs.items.map(shelfBookFrom);
  const summary = [
    ready.length
      ? `${ready.length} ${ready.length === 1 ? "hold" : "holds"} ready on the pickup shelf`
      : null,
    data.loans.length
      ? dueThisWeek
        ? `${dueThisWeek} ${dueThisWeek === 1 ? "book" : "books"} due this week`
        : `${data.loans.length} on loan`
      : "Nothing on loan",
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
        className="m-0 text-[clamp(38px,5.5vw,56px)] text-[#1c1a17]"
      >
        {greeting(data.now, data.timezone)}, {data.firstName}
      </h1>
      <p data-enter="rise" className="mt-2 mb-8 text-[#5c554b] text-[16px]">
        {summary}
      </p>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section aria-label="Holds" className="flex flex-col gap-4">
          {ready.map((h) => (
            <article
              key={h.id}
              data-enter="rise"
              className="cloth relative flex gap-[18px] overflow-hidden rounded-[12px] p-5 text-[#f3ebdd]"
              style={{ "--c": "#123F3D" } as CSSProperties}
            >
              <i
                className="ready-ribbon"
                data-drop={ribbon || undefined}
                aria-hidden="true"
              />
              <div
                className="cloth flex h-[118px] w-[82px] flex-none items-start rounded-[2px_6px_6px_2px] px-2.5 py-2 pl-3.5 font-display text-[#f3e6c4] text-[13px] leading-tight shadow-[inset_6px_0_0_rgba(0,0,0,.22),0_10px_16px_-8px_rgba(0,0,0,.6)]"
                style={{ "--c": "#b0472c" } as CSSProperties}
                aria-hidden="true"
              >
                {h.title}
              </div>
              <div className="min-w-0 pr-8">
                <div className="font-mono font-semibold text-[13px] text-marigold">
                  Ready for pickup
                </div>
                <h2 className="m-0 mt-0.5 text-[clamp(24px,3vw,30px)] text-[#f3ebdd]">
                  {h.title}
                </h2>
                <div className="text-[14px] opacity-85">{h.authorLine}</div>
                <div className="mt-2 text-[15px]">
                  Shelf {h.pickupShelf ?? "at the desk"}
                  {h.readyUntil &&
                    ` · hold until ${shortDay(h.readyUntil, data.timezone)}`}
                </div>
              </div>
            </article>
          ))}
          {waiting.length > 0 && (
            <div
              data-enter="rise"
              className="rounded-[4px] border border-[#1c1a17]/15 bg-[#fffdf6] px-4 py-3"
            >
              <div className="font-mono font-semibold text-[#5c554b] text-[11px] tracking-[.06em]">
                RESERVE SLIPS
              </div>
              <ul className="m-0 mt-1 list-none p-0">
                {waiting.map((h) => (
                  <li
                    key={h.id}
                    className="flex flex-wrap justify-between gap-x-3 py-1 text-[#1c1a17] text-[15px]"
                  >
                    <span>{h.title}</span>
                    <span className="font-mono text-[#5c554b] text-[13px]">
                      {h.position
                        ? `${ordinal(h.position)} in line`
                        : "waiting"}
                      {h.waitDays !== null &&
                        ` · ~${h.waitDays} days (estimate${h.waitIsDemo ? ", demo" : ""})`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {ready.length === 0 && waiting.length === 0 && (
            <p data-enter="rise" className="m-0 text-[#5c554b]">
              No holds right now. When a book you’re waiting for comes in, it
              will be here with its ribbon.
            </p>
          )}
        </section>

        <section aria-label="Due dates">
          {data.loans.length === 0 ? (
            <p data-enter="rise" className="m-0 text-[#5c554b]">
              Nothing on loan. Borrow at the desk, or place a hold and we’ll set
              it aside.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,230px),1fr))] gap-3">
                {data.loans.map((l) => {
                  const s = slips[l.id] as RenewState;
                  return (
                    <div key={l.id} data-enter="slipup">
                      <DateSlip
                        heading={`DATE DUE · ${l.title.toUpperCase()}`}
                        meta={l.accessionNo}
                        entries={s.entries}
                        lines={4}
                        className="shadow-[0_8px_14px_-10px_rgba(0,0,0,.4)]"
                      />
                      {s.refused && (
                        <p className="mt-1.5 mb-0 text-[14px] text-madder">
                          {s.refused}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={renewAll}
                  aria-disabled={renewing !== "idle"}
                  className="min-h-11 rounded-control border border-teal bg-teal px-[18px] font-semibold text-[#f3ebdd] text-[15px] aria-disabled:opacity-60"
                >
                  {renewing === "working"
                    ? "Renewing…"
                    : renewing === "done"
                      ? "Renewed"
                      : data.loans.length === 1
                        ? "Renew"
                        : data.loans.length === 2
                          ? "Renew both"
                          : "Renew all"}
                </button>
                <span className="font-mono text-[#5c554b] text-[13px]">
                  a renewal adds the loan period again
                </span>
              </div>
            </>
          )}
        </section>
      </div>

      {books.length > 0 && (
        <section data-enter="rise" aria-label="Suggestions" className="mt-12">
          <h2 className="mb-1 text-[clamp(24px,3vw,30px)] text-[#1c1a17]">
            {recs.kind === "because"
              ? `Because you borrowed ${recs.anchorTitle}`
              : "Popular in the library this month"}
          </h2>
          <p className="mt-0 mb-2 text-[#5c554b] text-[14px]">
            {recs.kind === "because"
              ? "Same author or subjects, from this library’s shelves. Based on your reading history, which you chose to keep."
              : "What other readers borrowed recently. No reading history is used."}
          </p>
          <div className="rounded-[18px] bg-gradient-to-b from-[#efe4cf] to-[#e6d7bb] px-[clamp(12px,3vw,40px)] pt-2 pb-3">
            <Shelf books={books} label="Suggested books" />
          </div>
        </section>
      )}
    </div>
  );
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}
