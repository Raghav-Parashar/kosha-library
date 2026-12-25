"use client";

import {
  type CSSProperties,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { dayMonth } from "@/components/book/format";
import { stampDate } from "@/components/home/format";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import { Stamp } from "@/components/paper/Stamp";
import { playEnter } from "@/design/animate";
import { MOTION } from "@/design/motion";
import type { ReportsData } from "@/server/reports";

const BOOK = ["#8E2F2A", "#123F3D", "#B7781B", "#2c5a85"];
/** A stack taller than this many books says "+N" instead of leaving the chart. */
const MAX_BOOKS = 12;

type Tip = { x: number; y: number; text: string } | null;

const days = (w: { lowDays: number; highDays: number }) =>
  w.lowDays === w.highDays
    ? `about ${w.highDays} days`
    : `about ${w.lowDays}–${w.highDays} days`;

/**
 * Reports and buy-next (DESIGN.md §4, "Acquisitions"): holds per copy drawn as stacks of books,
 * loans as a strip of date stamps, searched-not-found anonymised. Every figure says where it came
 * from; the exact value follows the cursor. The order slip files a purchase order. Staff only.
 */
export function ReportsView({ data }: { data: ReportsData }) {
  const root = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);

  // Enter: stacks build up book by book.
  useEffect(() => {
    let d = MOTION.enter.start;
    for (const node of root.current?.querySelectorAll("[data-enter]") ?? []) {
      playEnter(node, "rise", d);
      d += 30;
    }
  }, []);

  const showTip = (e: PointerEvent<HTMLElement>, text: string) => {
    const box = chart.current?.getBoundingClientRect();
    if (!box) return;
    setTip({ x: e.clientX - box.left + 14, y: e.clientY - box.top - 10, text });
  };

  const maxDay = Math.max(
    1,
    ...data.activity.days.flatMap((d) => [d.issued, d.returned]),
  );

  return (
    <div ref={root} className="reports">
      <h1 className="reports-title">
        Acquisitions{" "}
        <span className="reports-sub">
          {dayMonth(data.now.slice(0, 10))}
          {data.isDemo && " · demo figures"}
        </span>
      </h1>

      <div className="reports-grid">
        <section className="reports-panel" aria-labelledby="stacks-h">
          <h2 id="stacks-h" className="reports-h">
            Holds per copy, top titles
          </h2>
          <p className="reports-source">
            each book = one hold waiting per copy · from open holds and
            circulating copies
          </p>
          {/* biome-ignore lint/a11y/useSemanticElements: a chart, not a set of form fields. */}
          <div
            ref={chart}
            className="stacks"
            role="group"
            aria-labelledby="stacks-h"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls sideways on a phone, so the keyboard must reach it.
            tabIndex={0}
            onPointerLeave={() => setTip(null)}
          >
            {data.buy.length === 0 && (
              <p className="reports-source">No one is waiting on any title.</p>
            )}
            {data.buy.map((r) => {
              const n = Math.round(r.holdsPerCopy);
              const exact = `${r.title}: ${r.holds} ${r.holds === 1 ? "hold" : "holds"} on ${r.copies} ${r.copies === 1 ? "copy" : "copies"} = ${r.holdsPerCopy} per copy`;
              return (
                <figure
                  key={r.editionId}
                  className="stack"
                  onPointerMove={(e) => showTip(e, exact)}
                >
                  <div className="stack-books" role="img" aria-label={exact}>
                    {n > MAX_BOOKS && (
                      <span className="stack-more">+{n - MAX_BOOKS}</span>
                    )}
                    {Array.from({ length: Math.min(n, MAX_BOOKS) }, (_, k) => (
                      <i
                        // biome-ignore lint/suspicious/noArrayIndexKey: books in a stack have no identity
                        key={k}
                        data-enter="rise"
                        style={
                          {
                            background: BOOK[k % 4],
                            width: `${80 - (k % 2) * 8}px`,
                          } as CSSProperties
                        }
                      />
                    ))}
                  </div>
                  <figcaption>
                    {r.title}
                    <b>{r.holdsPerCopy} per copy</b>
                    {r.onOrder && (
                      <span className="stack-onorder">on order</span>
                    )}
                  </figcaption>
                </figure>
              );
            })}
            {tip && (
              <div
                className="reports-tip"
                style={{ left: tip.x, top: tip.y }}
                aria-hidden="true"
              >
                {tip.text}
              </div>
            )}
          </div>
        </section>

        {data.forecast && <OrderSlip forecast={data.forecast} now={data.now} />}

        <section
          className="reports-panel reports-wide"
          aria-labelledby="strip-h"
        >
          <h2 id="strip-h" className="reports-h">
            Loans, last 14 days
          </h2>
          <p className="reports-source">
            {data.activity.issued} issued · {data.activity.returned} returned ·
            from the loan records, by library day
          </p>
          <ol className="date-strip">
            {data.activity.days.map((d) => (
              <li
                key={d.day}
                title={`${dayMonth(d.day)}: ${d.issued} issued, ${d.returned} returned`}
              >
                <span className="date-strip-bars" aria-hidden="true">
                  <i
                    data-kind="out"
                    style={{ height: `${(d.issued / maxDay) * 100}%` }}
                  />
                  <i
                    data-kind="in"
                    style={{ height: `${(d.returned / maxDay) * 100}%` }}
                  />
                </span>
                <span className="date-strip-stamp">{stampDate(d.day)}</span>
                <span className="date-strip-n">
                  {d.issued}/{d.returned}
                  <span className="sr-only">
                    {" "}
                    issued and returned on {dayMonth(d.day)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <p className="reports-key">
            <i data-kind="out" /> issued <i data-kind="in" /> returned
          </p>
        </section>

        <section className="reports-panel" aria-labelledby="miss-h">
          <h2 id="miss-h" className="reports-h">
            Searched, not found
          </h2>
          <p className="reports-source">
            anonymised: the words and the day only, never who · last{" "}
            {data.missDays} days
          </p>
          <ol className="reports-misses">
            {data.misses.map((m) => (
              <li key={m.query}>
                <span>“{m.query}”</span>
                <b>{m.searches}</b>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function OrderSlip({
  forecast: f,
  now,
}: {
  forecast: NonNullable<ReportsData["forecast"]>;
  now: string;
}) {
  const [state, setState] = useState<"open" | "working" | "filed">("open");
  const [alert, setAlert] = useState<string | null>(null);
  const today = stampDate(now.slice(0, 10));

  async function confirm() {
    if (state !== "open") return;
    setState("working");
    setAlert(null);
    try {
      const res = await fetch("/api/v1/purchase-orders", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `order-${f.editionId}-${f.extra}`,
        },
        body: JSON.stringify({ editionId: f.editionId, copies: f.extra }),
      });
      if (!res.ok) {
        const p = (await res.json().catch(() => ({}))) as {
          detail?: string;
          title?: string;
        };
        setAlert(p.detail ?? p.title ?? NETWORK_FAILURE);
        setState("open");
        return;
      }
      setState("filed");
    } catch {
      setAlert(NETWORK_FAILURE);
      setState("open");
    }
  }

  return (
    <section className="order-slip" aria-labelledby="slip-h">
      <div className="order-slip-kind">PROPOSED ACTION · ORDER SLIP</div>
      <h2 id="slip-h" className="order-slip-title">
        Buy {f.extra} more {f.extra === 1 ? "copy" : "copies"} of {f.title}
      </h2>
      <p className="order-slip-why">
        {f.waiting} waiting on {f.copies} {f.copies === 1 ? "copy" : "copies"}.
        {f.waitNow && f.waitAfter && (
          <>
            {" "}
            The last place waits {days(f.waitNow)} today; with {f.extra} more,{" "}
            {days(f.waitAfter)} ({f.isDemo ? "demo estimate" : "estimate"}).
          </>
        )}
      </p>
      <p className="reports-source">
        from the holds queue, current loans and the median loan length
      </p>
      {state === "filed" ? (
        <Stamp land rotate={MOTION.stamp.rotate.default}>
          ORDER FILED · {today}
        </Stamp>
      ) : (
        <button
          type="button"
          className="order-slip-btn"
          onClick={() => void confirm()}
          aria-disabled={state === "working" || undefined}
        >
          Confirm purchase
        </button>
      )}
      {alert && (
        <p role="alert" className="order-slip-alert">
          {alert}
        </p>
      )}
    </section>
  );
}
