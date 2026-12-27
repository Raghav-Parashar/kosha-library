"use client";

import type { QueuePosition } from "@kosha/core";
import Link from "next/link";
import { useRef, useState } from "react";
import {
  dueNote,
  localDate,
  shortDay,
  stampDate,
} from "@/components/home/format";
import { DateSlip, type SlipEntry } from "@/components/paper/DateSlip";
import { NETWORK_FAILURE, renewLoan } from "@/components/paper/renew";
import { Stamp } from "@/components/paper/Stamp";
import { MOTION } from "@/design/motion";
import { waitText } from "./format";
import { ordinal, ordinalWord } from "./ordinal";
import type { BookData, BookYou } from "./types";

type YourHold = NonNullable<BookYou["hold"]>;

/** What POST /holds sends back that this page reads. */
interface PlacedHold {
  id: string;
  status: "waiting" | "ready" | string;
  position: number | null;
  readyUntil: string | null;
  pickupShelf: string | null;
  wait: { lowDays: number; highDays: number; isDemo: boolean } | null;
}

const primary =
  "min-h-11 rounded-control border border-teal bg-teal px-[18px] font-semibold text-[#f3ebdd] text-[15px] aria-disabled:opacity-60";

/**
 * Your actions on the book (spec §5). The click is the confirmation; there is no AI here.
 * Signed out: a way in. Not held: say so. On loan: your date slip and Renew. Held: your place.
 * Otherwise: Place a hold, which stamps your real place and adds your bar to the queue.
 */
export function BookActions({
  data,
  onHeld,
}: {
  data: BookData;
  onHeld: (you: QueuePosition | null) => void;
}) {
  const [hold, setHold] = useState<YourHold | null>(data.you?.hold ?? null);
  const [stamp, setStamp] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  // One key per attempt: a retry after a dropped connection can't place a second hold.
  const key = useRef<string | null>(null);

  // Only the demo library has readers to enter as.
  if (!data.signedIn && !data.demoSignIn)
    return (
      <p className="book-note">
        <Link href="/sign-in" className="underline underline-offset-2">
          Sign in to place a hold
        </Link>
      </p>
    );
  if (!data.signedIn)
    return (
      <p className="book-note">
        <Link href="/" className="underline underline-offset-2">
          Sign in as a demo reader to place a hold
        </Link>
      </p>
    );

  if (data.holdEditionId === null)
    return <p className="book-note">Kosha doesn’t hold a copy of this book.</p>;

  if (data.you?.loan) return <YourLoan data={data} loan={data.you.loan} />;

  async function place() {
    if (working || hold) return;
    setWorking(true);
    setAlert(null);
    key.current ??= crypto.randomUUID();
    let res: Response;
    try {
      res = await fetch("/api/v1/holds", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key.current,
        },
        body: JSON.stringify({ editionId: data.holdEditionId }),
      });
    } catch {
      setAlert(NETWORK_FAILURE);
      setWorking(false);
      return;
    }
    key.current = null;
    if (!res.ok) {
      const problem = (await res.json().catch(() => ({}))) as {
        detail?: string;
        title?: string;
      };
      setAlert(problem.detail ?? problem.title ?? NETWORK_FAILURE);
      setWorking(false);
      return;
    }
    const h = (await res.json().catch(() => null)) as PlacedHold | null;
    if (!h?.id) {
      // The hold may well be placed; a reload shows your real place. Never make one up.
      setAlert(
        "Your hold went in, but the page couldn’t read it. Reload to see your place.",
      );
      setWorking(false);
      return;
    }
    const demo =
      data.waitForNewHold?.isDemo ?? data.queue.positions.some((p) => p.isDemo);
    const wait = h.wait
      ? {
          lowDays: h.wait.lowDays,
          highDays: h.wait.highDays,
          isDemo: h.wait.isDemo,
        }
      : null;
    if (h.status === "ready") {
      const shelf = h.pickupShelf ?? data.pickupShelf;
      setStamp(`HOLD PLACED · SHELF ${shelf}`);
      setHold({
        id: h.id,
        status: "ready",
        position: null,
        readyUntil: h.readyUntil,
        pickupShelf: shelf,
        wait: null,
      });
    } else if (h.position === null) {
      setStamp("HOLD PLACED");
      setHold({
        id: h.id,
        status: "waiting",
        position: null,
        readyUntil: null,
        pickupShelf: null,
        wait,
      });
    } else {
      const position = h.position;
      setStamp(`YOU ARE ${ordinal(position)}`);
      setHold({
        id: h.id,
        status: "waiting",
        position,
        readyUntil: null,
        pickupShelf: null,
        wait,
      });
      onHeld({
        position,
        lowDays: wait?.lowDays ?? 0,
        highDays: wait?.highDays ?? 0,
        isDemo: wait?.isDemo ?? demo,
        you: true,
      });
    }
    setWorking(false);
  }

  return (
    <div className="book-act">
      {hold ? (
        <p className="book-standing" data-status={hold.status}>
          <i aria-hidden="true" />
          {standingText(hold, data.timezone)}
        </p>
      ) : (
        <button
          type="button"
          onClick={place}
          aria-disabled={working}
          className={primary}
        >
          {data.availability.available > 0 ? "Hold for pickup" : "Place a hold"}
        </button>
      )}
      {stamp && (
        <Stamp land rotate={MOTION.stamp.rotate.default} className="book-stamp">
          {stamp}
        </Stamp>
      )}
      {alert && (
        <p role="alert" className="book-alert text-madder">
          {alert}
        </p>
      )}
    </div>
  );
}

/** "You're 4th in line · about 14–32 days (demo estimate)" or "Ready on shelf H-2 until Sat 12 Dec". */
function standingText(hold: YourHold, timezone: string): string {
  if (hold.status === "ready") {
    const until = hold.readyUntil
      ? ` until ${shortDay(hold.readyUntil, timezone)}`
      : "";
    return `Ready on shelf ${hold.pickupShelf ?? "H"}${until}`;
  }
  const place =
    hold.position !== null
      ? `You’re ${ordinalWord(hold.position)} in line`
      : "You’re in line";
  if (!hold.wait) return place;
  return `${place} · ${waitText(hold.wait)}${hold.wait.isDemo ? " (demo estimate)" : ""}`;
}

/** Your date slip for this book, and Renew: a new stamp lands on the next ruled line. */
function YourLoan({
  data,
  loan,
}: {
  data: BookData;
  loan: NonNullable<BookYou["loan"]>;
}) {
  const today = localDate(data.now, data.timezone);
  const [entries, setEntries] = useState<SlipEntry[]>(() => [
    {
      key: loan.dueDate,
      stamp: stampDate(loan.dueDate),
      note: loanNote(today, loan.dueDate, loan.renewals),
    },
  ]);
  const [renewals, setRenewals] = useState(loan.renewals);
  const [alert, setAlert] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  async function renew() {
    if (working) return;
    setWorking(true);
    setAlert(null);
    const r = await renewLoan(loan.id, renewals);
    if (r.ok) {
      setRenewals(r.renewals);
      setEntries((prev) => [
        ...prev.map((e) => ({ ...e, note: undefined, land: false })),
        {
          key: r.dueDate,
          stamp: stampDate(r.dueDate),
          note: <span className="text-on-shelf">renewed</span>,
          land: true,
          rotate: MOTION.stamp.rotate.pocket,
        },
      ]);
    } else {
      setAlert(r.refused);
    }
    setWorking(false);
  }

  return (
    <div className="book-loan">
      <DateSlip
        heading={`DATE DUE · ${data.title.toUpperCase()}`}
        entries={entries}
        lines={5}
        className="max-w-[340px]"
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={renew}
          aria-disabled={working}
          className={primary}
        >
          Renew
        </button>
        {alert && (
          <p role="alert" className="book-alert text-madder">
            {alert}
          </p>
        )}
      </div>
    </div>
  );
}

function loanNote(today: string, dueDate: string, renewals: number) {
  const n = dueNote(today, dueDate);
  const parts = [
    n.text
      ? n.tone === "overdue" && n.text.startsWith("overdue")
        ? { text: n.text, cls: "text-madder" }
        : { text: n.text, cls: "" }
      : null,
    renewals > 0
      ? {
          text: `renewed${renewals > 1 ? ` ×${renewals}` : ""}`,
          cls: "text-on-shelf",
        }
      : null,
  ].filter((p) => p !== null);
  if (parts.length === 0) return undefined;
  return (
    <>
      {parts.map((p, i) => (
        <span key={p.text} className={p.cls}>
          {i > 0 && " · "}
          {p.text}
        </span>
      ))}
    </>
  );
}
