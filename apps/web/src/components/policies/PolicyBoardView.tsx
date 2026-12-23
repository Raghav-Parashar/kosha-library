"use client";

import type { PolicyBoard, PolicyNotice } from "@kosha/core";
import {
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import { Stamp } from "@/components/paper/Stamp";
import { MOTION } from "@/design/motion";

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;
const TILT = [-2, 1.5, -1];
const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const WHO: Record<string, string> = {
  student: "Students",
  faculty: "Faculty",
  staff: "Staff",
};

function noticeLines(p: PolicyNotice): string[] {
  return [
    `Loans: ${p.loanDays} days, up to ${p.maxLoans} at a time`,
    `Renewals: ${p.maxRenewals}, if no one is waiting`,
    `Holds: up to ${p.maxHolds}; kept ${p.holdShelfDays} days on the pickup shelf`,
    `Fines: ${rupees(p.finePerDayPaise)} a day after ${p.graceDays} ${p.graceDays === 1 ? "day’s" : "days’"} grace, capped at ${rupees(p.fineCapPaise)}`,
    `Borrowing pauses above ${rupees(p.maxOpenFinesPaise)} in open fines`,
  ];
}

/** "2026-12" → the 1st..last of that month as YYYY-MM-DD, and how many blanks before the 1st (Mon first). */
function monthGrid(ym: string) {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = Array.from(
    { length: n },
    (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`,
  );
  const title = new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(first);
  return { lead, days, title };
}

function shiftMonth(ym: string, by: number): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Policies and calendar (DESIGN.md §4, "The notice board"): the loan and fine rules for each kind of
 * member as pinned notices, and a wall calendar where clicking a day stamps it CLOSED (or opens it
 * again). New due dates skip closed days; loans already out keep theirs. Staff only.
 */
export function PolicyBoardView({ data }: { data: PolicyBoard }) {
  const root = useRef<HTMLDivElement>(null);
  const [closed, setClosed] = useState<Map<string, string>>(
    () => new Map(data.closed.map((c) => [c.day, c.reason])),
  );
  const [stamped, setStamped] = useState<string | null>(null);
  const [month, setMonth] = useState(data.today.slice(0, 7));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let d = MOTION.enter.start;
    const P = MOTION.enter.pinned;
    for (const node of root.current?.querySelectorAll("[data-enter]") ?? []) {
      node.animate?.(
        [
          { opacity: 0, translate: `0 ${P.y}px`, scale: P.scale },
          { opacity: 1, translate: "0 0", scale: 1 },
        ],
        { duration: P.duration, easing: P.ease, delay: d, fill: "backwards" },
      );
      d += P.step;
    }
  }, []);

  const grid = useMemo(() => monthGrid(month), [month]);

  async function toggle(day: string) {
    if (busy || day < data.today) return;
    const close = !closed.has(day);
    setBusy(day);
    setAlert(null);
    try {
      const res = await fetch(`/api/v1/calendar/${day}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          closed: close,
          ...(close && reason.trim() ? { reason: reason.trim() } : {}),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        reason: string | null;
        dueThatDay: number;
        detail?: string;
        title?: string;
      } | null;
      if (!res.ok || !body) {
        setAlert(body?.detail ?? body?.title ?? NETWORK_FAILURE);
        return;
      }
      setClosed((m) => {
        const n = new Map(m);
        if (close) n.set(day, body.reason ?? "Closed");
        else n.delete(day);
        return n;
      });
      setStamped(close ? day : null);
      const label = new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${day}T12:00:00Z`));
      setNote(
        close
          ? `${label} is closed. New due dates skip it.${body.dueThatDay ? ` ${body.dueThatDay} ${body.dueThatDay === 1 ? "loan is" : "loans are"} already due that day and keep ${body.dueThatDay === 1 ? "its date" : "their dates"}.` : ""}`
          : `${label} is open again.`,
      );
    } catch {
      setAlert(NETWORK_FAILURE);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div ref={root} className="board">
      <h1 className="board-title">Policies and calendar</h1>
      <div className="board-grid">
        <div className="notices">
          {data.policies.map((p, i) => (
            <section
              key={p.memberType}
              className="notice"
              data-enter
              style={{ "--tilt": `${TILT[i % 3]}deg` } as CSSProperties}
              aria-labelledby={`notice-${p.memberType}`}
            >
              <i className="pin" aria-hidden="true" />
              <h2 id={`notice-${p.memberType}`}>
                {WHO[p.memberType] ?? p.memberType}
              </h2>
              <ul>
                {noticeLines(p).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <section
          className="wall-calendar"
          data-enter
          aria-labelledby="cal-title"
        >
          <i className="pin" aria-hidden="true" />
          <div className="cal-head">
            <button
              type="button"
              className="cal-nav"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              aria-label="Previous month"
            >
              ‹
            </button>
            <h2 id="cal-title">{grid.title}</h2>
            <button
              type="button"
              className="cal-nav"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              aria-label="Next month"
            >
              ›
            </button>
          </div>
          <div className="cal-grid">
            {WEEKDAYS.map((d, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: weekday initials repeat
              <b key={i} aria-hidden="true">
                {d}
              </b>
            ))}
            {Array.from({ length: grid.lead }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: blank cells before the 1st
              <span key={`b${i}`} aria-hidden="true" />
            ))}
            {grid.days.map((day) => {
              const why = closed.get(day);
              const past = day < data.today;
              const n = Number(day.slice(8));
              return (
                <button
                  key={day}
                  type="button"
                  className="cal-day"
                  data-closed={why ? true : undefined}
                  data-today={day === data.today || undefined}
                  disabled={past || busy === day}
                  onClick={() => void toggle(day)}
                  aria-pressed={!!why}
                  aria-label={`${n} ${grid.title}${why ? `, closed: ${why}` : ""}${past ? ", past" : why ? ". Open it again" : ". Close it"}`}
                  title={why ?? undefined}
                >
                  {n}
                  {why &&
                    (stamped === day ? (
                      <Stamp land rotate={-8} className="cal-closed">
                        CLOSED
                      </Stamp>
                    ) : (
                      <span className="cal-closed stamp">CLOSED</span>
                    ))}
                </button>
              );
            })}
          </div>
          <label className="cal-reason">
            Reason for the next day you close
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={80}
              placeholder="e.g. Staff training"
            />
          </label>
          <p className="cal-help">
            Due dates skip closed days automatically. Loans already out keep the
            dates they were given.
          </p>
          <p className="sr-only" aria-live="polite">
            {note}
          </p>
          {note && <p className="cal-note">{note}</p>}
          {alert && (
            <p role="alert" className="cal-alert">
              {alert}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
