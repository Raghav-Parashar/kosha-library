"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { clothFor } from "@/components/books/fromEdition";
import { shortDay } from "@/components/home/format";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import { playEnter, prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import type { PickupData } from "@/server/pickup";

type Slot = PickupData["ready"][number];

/**
 * Holds and the pickup shelf (DESIGN.md §4, "The pickup shelf"): pigeonholes of banded books with
 * marigold slips; holds that lapse today glow; Mark collected lends the copy to the member who held
 * it (a checkout, which fulfils the hold) and slides the book out, leaving a gap. Staff only.
 */
export function PickupView({ data }: { data: PickupData }) {
  const root = useRef<HTMLDivElement>(null);
  const [collected, setCollected] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState("");

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let d = MOTION.enter.start;
    for (const node of el.querySelectorAll("[data-enter]")) {
      const kind = (node as HTMLElement).dataset.enter as "rise" | "drop";
      playEnter(node, kind, d);
      d += kind === "drop" ? MOTION.enter.drop.step : MOTION.enter.rise.step;
    }
  }, []);

  const expiring = data.ready.filter(
    (r) => r.expiresToday && !collected.has(r.holdId),
  ).length;
  const left = data.ready.length - collected.size;

  return (
    <div
      ref={root}
      className="mx-auto max-w-[1180px] px-[max(4vw,16px)] pt-[clamp(24px,4vw,44px)] pb-24"
    >
      <h1 data-enter="rise" className="pickup-title">
        Pickup shelf{" "}
        <span className="pickup-sub">
          {left} ready
          {expiring > 0 && ` · ${expiring} lapse today`} · {data.waiting}{" "}
          waiting for a copy
          {data.isDemo && " · demo"}
        </span>
      </h1>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      {data.ready.length === 0 ? (
        <p className="pickup-empty">
          Nothing on the pickup shelf. Returned copies with someone waiting land
          here.
        </p>
      ) : (
        <ul className="pigeonholes">
          {data.ready.map((r) => (
            <Pigeonhole
              key={r.holdId}
              slot={r}
              timezone={data.timezone}
              gone={collected.has(r.holdId)}
              onCollected={() => {
                setCollected((s) => new Set(s).add(r.holdId));
                setSaid(`${r.title} collected by ${r.memberName}.`);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Pigeonhole({
  slot,
  timezone,
  gone,
  onCollected,
}: {
  slot: Slot;
  timezone: string;
  gone: boolean;
  onCollected: () => void;
}) {
  const [working, setWorking] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const book = useRef<HTMLDivElement>(null);

  async function collect() {
    if (working || gone || !slot.copyId) return;
    setWorking(true);
    setAlert(null);
    let res: Response;
    try {
      res = await fetch("/api/v1/loans", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `collect-${slot.holdId}`,
        },
        body: JSON.stringify({ copyId: slot.copyId, memberId: slot.memberId }),
      });
    } catch {
      setAlert(NETWORK_FAILURE);
      setWorking(false);
      return;
    }
    if (!res.ok) {
      const p = (await res.json().catch(() => ({}))) as {
        detail?: string;
        title?: string;
      };
      setAlert(p.detail ?? p.title ?? NETWORK_FAILURE);
      setWorking(false);
      return;
    }
    const C = MOTION.interactions.collect;
    if (book.current && !prefersReducedMotion())
      await book.current
        .animate(
          [
            { transform: "translateY(0)", opacity: 1 },
            { transform: `translateY(${C.y}px)`, opacity: 0 },
          ],
          { duration: C.duration, easing: C.ease, fill: "forwards" },
        )
        .finished.catch(() => undefined);
    setWorking(false);
    onCollected();
  }

  const until = slot.readyUntil ? shortDay(slot.readyUntil, timezone) : null;
  return (
    <li
      className="pigeonhole"
      data-expiring={(slot.expiresToday && !gone) || undefined}
    >
      <span className="pigeonhole-label">{slot.pickupShelf ?? "H"}</span>
      {gone ? (
        <span className="pigeonhole-gap">collected</span>
      ) : (
        <div ref={book} className="pigeonhole-book">
          <span
            className="pigeonhole-spine cloth"
            style={{ "--c": clothFor(slot.workId) } as CSSProperties}
            aria-hidden="true"
          >
            <i />
            <span>{slot.title}</span>
            <i />
          </span>
          <div className="pigeonhole-slip" data-enter="drop">
            <b>{slot.memberName}</b>
            <span>{slot.cardNumber}</span>
            <span className="pigeonhole-title">{slot.title}</span>
            {until && <span>until {until}</span>}
            {slot.expiresToday && (
              <span className="pigeonhole-expires">
                <i aria-hidden="true" />
                lapses today
              </span>
            )}
          </div>
        </div>
      )}
      {!gone && (
        <button
          type="button"
          className="pigeonhole-collect"
          onClick={() => void collect()}
          aria-disabled={working || !slot.copyId || undefined}
          aria-label={`Mark collected: ${slot.title}, for ${slot.memberName}`}
        >
          Mark collected
        </button>
      )}
      {alert && (
        <p role="alert" className="pigeonhole-alert">
          {alert}
        </p>
      )}
    </li>
  );
}
