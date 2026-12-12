"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { bookHref, rememberOpener } from "@/components/book/href";
import { shortDay } from "@/components/home/format";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import { Stamp } from "@/components/paper/Stamp";
import { playEnter } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { StampWheel } from "./StampWheel";
import type { DeskBuyRow, DeskData } from "./types";

/** Stack colours, as in the artifact's buy-next mock: madder, endpaper blue, waitlist amber. */
const STACK = ["#8E2F2A", "#2c5a85", "#B7781B"];
/** A stack taller than this many books says "and more" instead of growing off the panel. */
const MAX_STACK = 14;

/**
 * The Command centre (DESIGN.md §4, "The circulation office"): KPIs are date-stamp wheels that roll
 * to their numbers; buy-next is a stack per title, one book per hold per copy, with Order filing a
 * purchase slip; searched-but-not-found is a spike of anonymised queries. Staff only.
 */
export function DeskView({ data }: { data: DeskData }) {
  const root = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(data.buyNext);
  const [filed, setFiled] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let d = MOTION.enter.start;
    for (const node of el.querySelectorAll("[data-enter]")) {
      playEnter(node, "rise", d);
      d += MOTION.enter.rise.step;
    }
  }, []);

  const maxSearch = Math.max(1, ...data.notFound.map((n) => n.searches));

  return (
    <div
      ref={root}
      className="mx-auto max-w-[1180px] px-[max(4vw,16px)] pt-[clamp(24px,4vw,44px)] pb-24"
    >
      <h1
        data-enter="rise"
        className="m-0 text-[clamp(30px,4vw,40px)] text-[#f1e6d0]"
      >
        Command centre{" "}
        <span className="desk-sub">
          {data.libraryName} · {shortDay(data.now, data.timezone)}
          {data.isDemo && " · demo figures"}
        </span>
      </h1>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>

      <section aria-label="Today at the desk" className="desk-kpis">
        {data.kpis.map((k, i) => (
          <div key={k.label} className="desk-kpi" data-enter="rise">
            <div className="desk-kpi-label">{k.label}</div>
            <StampWheel
              value={k.value}
              index={i}
              delay={MOTION.enter.start}
              className={`desk-kpi-wheel tone-${k.tone}`}
            />
          </div>
        ))}
      </section>

      <div className="desk-panels">
        <section
          aria-labelledby="buy-next"
          className="desk-panel"
          data-enter="rise"
        >
          <h2 id="buy-next" className="desk-h">
            Buy next{" "}
            <span className="desk-h-note">ranked by holds per copy</span>
          </h2>
          {filed && (
            <div className="desk-filed">
              <Stamp land rotate={MOTION.stamp.rotate.default}>
                {filed}
              </Stamp>
            </div>
          )}
          {rows.length === 0 ? (
            <p className="desk-empty">No one is waiting on any title.</p>
          ) : (
            <ol className="desk-rows">
              {rows.map((r) => (
                <BuyRow
                  key={r.editionId}
                  row={r}
                  onOrdered={(n) => {
                    setRows((all) =>
                      all.map((x) =>
                        x.editionId === r.editionId
                          ? { ...x, onOrder: true }
                          : x,
                      ),
                    );
                    setFiled("PURCHASE SLIP FILED");
                    setSaid(
                      `Purchase slip filed: ${n} ${n === 1 ? "copy" : "copies"} of ${r.title}.`,
                    );
                  }}
                />
              ))}
            </ol>
          )}
        </section>

        <section
          aria-labelledby="not-found"
          className="desk-panel"
          data-enter="rise"
        >
          <h2 id="not-found" className="desk-h">
            Searched, not found
          </h2>
          <p className="desk-h-sub">
            anonymised · last {data.notFoundDays} days
          </p>
          {data.notFound.length === 0 ? (
            <p className="desk-empty">Every search found something.</p>
          ) : (
            <ol className="desk-rows">
              {data.notFound.map((n, i) => (
                <li key={n.query} className="desk-row desk-miss">
                  <span className="desk-miss-q">“{n.query}”</span>
                  <span className="desk-miss-n">
                    <i
                      aria-hidden="true"
                      style={
                        {
                          width: `${Math.max(6, (n.searches / maxSearch) * 120)}px`,
                          "--i": i,
                        } as CSSProperties
                      }
                    />
                    <b>
                      {n.searches}
                      <span className="sr-only"> searches</span>
                    </b>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

function BuyRow({
  row,
  onOrdered,
}: {
  row: DeskBuyRow;
  onOrdered: (copies: number) => void;
}) {
  const [working, setWorking] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const copies = Math.max(1, row.suggestedCopies);
  const stack = Math.round(row.holdsPerCopy);

  async function order() {
    if (working || row.onOrder) return;
    setWorking(true);
    setAlert(null);
    key.current ??= crypto.randomUUID();
    let res: Response;
    try {
      res = await fetch("/api/v1/purchase-orders", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key.current,
        },
        body: JSON.stringify({ editionId: row.editionId, copies }),
      });
    } catch {
      setAlert(NETWORK_FAILURE);
      setWorking(false);
      return;
    }
    key.current = null;
    if (!res.ok) {
      const p = (await res.json().catch(() => ({}))) as {
        detail?: string;
        title?: string;
      };
      setAlert(p.detail ?? p.title ?? NETWORK_FAILURE);
      setWorking(false);
      return;
    }
    setWorking(false);
    onOrdered(copies);
  }

  return (
    <li className="desk-row desk-buy">
      <span className="min-w-0">
        <Link
          href={bookHref(row.workId)}
          onClick={(e) => rememberOpener(e.currentTarget)}
          className="desk-buy-title"
        >
          {row.title}
        </Link>
        <span className="desk-buy-meta">
          {row.holds} {row.holds === 1 ? "hold" : "holds"} / {row.copies}{" "}
          {row.copies === 1 ? "copy" : "copies"}
          {row.suggestedCopies === 0 && " · queue is short"}
        </span>
      </span>
      <span
        className="desk-stack"
        role="img"
        aria-label={`${row.holdsPerCopy} holds per copy`}
      >
        {Array.from({ length: Math.min(stack, MAX_STACK) }, (_, k) => (
          <i
            // biome-ignore lint/suspicious/noArrayIndexKey: books in a stack have no identity
            key={k}
            style={{
              height: `${22 + (k % 3) * 6}px`,
              background: STACK[k % 3],
            }}
          />
        ))}
        {stack > MAX_STACK && (
          <span className="desk-stack-more">+{stack - MAX_STACK}</span>
        )}
      </span>
      <span className="desk-buy-act">
        {row.onOrder ? (
          <span className="desk-onorder">
            <i aria-hidden="true" />
            on order
          </span>
        ) : (
          <button
            type="button"
            className="desk-order"
            data-quiet={row.suggestedCopies === 0 || undefined}
            onClick={() => void order()}
            aria-disabled={working || undefined}
            aria-label={`Order ${copies} more ${copies === 1 ? "copy" : "copies"} of ${row.title}`}
          >
            Order {copies}
          </button>
        )}
      </span>
      {alert && (
        <p role="alert" className="desk-alert">
          {alert}
        </p>
      )}
    </li>
  );
}
