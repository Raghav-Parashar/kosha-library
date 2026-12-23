"use client";

import type { FineRule } from "@kosha/core";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { dayMonth } from "@/components/book/format";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import { Stamp } from "@/components/paper/Stamp";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import type { FinesData } from "@/server/fines";

type Fine = FinesData["fines"][number];

const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** The rule that produced a fine, in words: the receipt explains itself. */
export function ruleLines(r: FineRule): string[] {
  const late = `${r.lateOpenDays} open ${r.lateOpenDays === 1 ? "day" : "days"} late (due ${dayMonth(r.dueDate)}, back ${dayMonth(r.returnDate)})`;
  const grace = `rule: ${rupees(r.finePerDayPaise)} a day after ${r.graceDays} ${r.graceDays === 1 ? "day’s" : "days’"} grace (${r.memberType})`;
  const charged = `${r.chargeableDays} ${r.chargeableDays === 1 ? "day" : "days"} charged${r.capped ? `, capped at ${rupees(r.fineCapPaise)}` : ""}`;
  const closed =
    r.closedDaysSkipped.length > 0
      ? `closed days not counted: ${r.closedDaysSkipped.map(dayMonth).join(", ")}`
      : null;
  return [late, grace, charged, closed].filter((x): x is string => x !== null);
}

async function post(url: string, key: string, body?: unknown) {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "idempotency-key": key,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (res.ok) return null;
    const p = (await res.json().catch(() => ({}))) as {
      detail?: string;
      title?: string;
    };
    return p.detail ?? p.title ?? NETWORK_FAILURE;
  } catch {
    return NETWORK_FAILURE;
  }
}

/**
 * Fines (DESIGN.md §4, "The receipt book"): a pink carbon receipt book. Each fine shows the rule
 * that produced it; Collect records cash and tears the receipt off; Waive needs a reason, then
 * stamps WAIVED. Staff only. No payment is processed here.
 */
export function FinesView({ data }: { data: FinesData }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState("");
  const book = useRef<HTMLOListElement>(null);

  // Enter: the carbon sheet peels back to show the receipts.
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const P = MOTION.enter.peel;
    book.current?.animate(
      [{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0 0)" }],
      {
        duration: P.duration,
        easing: P.ease,
        delay: MOTION.enter.start,
        fill: "backwards",
      },
    );
  }, []);

  const open = data.fines.filter((f) => !gone.has(f.id));
  const total = open.reduce((n, f) => n + f.amountPaise, 0);

  return (
    <div className="mx-auto max-w-[760px] px-[max(4vw,16px)] pt-[clamp(24px,4vw,44px)] pb-24">
      <h1 className="fines-title">
        Fines{" "}
        <span className="fines-sub">
          {open.length} open · {rupees(total)}
          {data.isDemo && " · demo"}
        </span>
      </h1>
      <p className="fines-note">
        Each receipt shows the rule that made it. Collecting records cash at the
        desk; nothing is charged online. Waiving needs a reason, kept on the
        receipt.
      </p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      {data.fines.length === 0 ? (
        <p className="fines-note">No open fines.</p>
      ) : (
        <ol ref={book} className="receipts">
          {data.fines.map((f, i) => (
            <Receipt
              key={f.id}
              fine={f}
              number={i + 1}
              onCollected={() => {
                setGone((s) => new Set(s).add(f.id));
                setSaid(
                  `${rupees(f.amountPaise)} collected from ${f.memberName}.`,
                );
              }}
              onWaived={(reason) => {
                setGone((s) => new Set(s).add(f.id));
                setSaid(`Fine for ${f.memberName} waived: ${reason}.`);
              }}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

function Receipt({
  fine,
  number,
  onCollected,
  onWaived,
}: {
  fine: Fine;
  number: number;
  onCollected: () => void;
  onWaived: (reason: string) => void;
}) {
  const [state, setState] = useState<
    "open" | "waiving" | "working" | "paid" | "waived"
  >("open");
  const [alert, setAlert] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const el = useRef<HTMLLIElement>(null);
  const reasonInput = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (state === "waiving") reasonInput.current?.focus();
  }, [state]);

  async function collect() {
    if (state === "working") return;
    setState("working");
    setAlert(null);
    const err = await post(
      `/api/v1/fines/${fine.id}/collect`,
      `collect-${fine.id}`,
    );
    if (err) {
      setAlert(err);
      setState("open");
      return;
    }
    const T = MOTION.interactions.tearReceipt;
    if (el.current && !prefersReducedMotion())
      await el.current
        .animate(
          [
            { transform: "none", opacity: 1 },
            {
              transform: `translateY(${T.y}px) rotate(${T.rotate}deg)`,
              opacity: 0,
            },
          ],
          { duration: T.duration, easing: T.ease, fill: "forwards" },
        )
        .finished.catch(() => undefined);
    setState("paid");
    onCollected();
  }

  async function waive(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = reason.trim();
    if (r.length < 3) {
      setAlert("Give a reason (at least 3 characters) to waive a fine.");
      reasonInput.current?.focus();
      return;
    }
    setState("working");
    setAlert(null);
    const err = await post(
      `/api/v1/fines/${fine.id}/waive`,
      `waive-${fine.id}`,
      {
        reason: r,
      },
    );
    if (err) {
      setAlert(err);
      setState("waiving");
      return;
    }
    setState("waived");
    onWaived(r);
  }

  if (state === "paid") return null;
  const amount = rupees(fine.amountPaise);
  return (
    <li ref={el} className="receipt" data-state={state}>
      <div className="receipt-head">
        <span>FINE RECEIPT · No. {String(number).padStart(4, "0")}</span>
        <span>CARBON</span>
      </div>
      <h2 className="receipt-who">
        {fine.memberName}
        {fine.cardNumber && <span> · {fine.cardNumber}</span>}
      </h2>
      <div className="receipt-body">
        <div>{fine.title}</div>
        {ruleLines(fine.rule).map((l) => (
          <div key={l}>{l}</div>
        ))}
        <div className="receipt-total">Total {amount}</div>
      </div>
      {state === "waived" ? (
        <div className="receipt-waived">
          <Stamp land rotate={MOTION.stamp.rotate.default}>
            WAIVED
          </Stamp>
          <span>reason: {reason.trim()}</span>
        </div>
      ) : state === "waiving" || (state === "working" && reason) ? (
        <form className="receipt-waive" onSubmit={(e) => void waive(e)}>
          <label htmlFor={`reason-${fine.id}`}>Why waive it?</label>
          <textarea
            ref={reasonInput}
            id={`reason-${fine.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={2}
            required
            minLength={3}
          />
          <div className="receipt-actions">
            <button
              type="submit"
              className="receipt-btn"
              data-tone="madder"
              aria-disabled={state === "working" || undefined}
            >
              Waive with this reason
            </button>
            <button
              type="button"
              className="receipt-btn"
              onClick={() => setState("open")}
            >
              Keep the fine
            </button>
          </div>
        </form>
      ) : (
        <div className="receipt-actions">
          <button
            type="button"
            className="receipt-btn"
            data-tone="outline"
            onClick={() => setState("waiving")}
          >
            Waive…
          </button>
          <button
            type="button"
            className="receipt-btn"
            data-tone="madder"
            onClick={() => void collect()}
            aria-disabled={state === "working" || undefined}
          >
            Collect {amount}
          </button>
        </div>
      )}
      {alert && (
        <p role="alert" className="receipt-alert">
          {alert}
        </p>
      )}
      <div className="receipt-tear" aria-hidden="true" />
    </li>
  );
}
