"use client";

import { useEffect, useState } from "react";
import { Shelf } from "@/components/books/Shelf";
import type { ShelfBook } from "@/components/books/types";
import {
  LibrarianMessage,
  useWordReveal,
} from "@/components/librarian/LibrarianMessage";
import { ProposedAction } from "@/components/librarian/ProposedAction";
import { DateSlip, type SlipEntry } from "@/components/paper/DateSlip";
import { DEMO_BOOKS } from "@/demo/books";
import { wait } from "@/design/animate";
import { MOTION } from "@/design/motion";

export function ShelfDemo() {
  const [opened, setOpened] = useState<ShelfBook | null>(null);
  return (
    <div className="rounded-[18px] bg-gradient-to-b from-[#efe4cf] to-[#e6d7bb] px-[clamp(12px,3vw,40px)] pt-4 pb-3">
      <Shelf books={DEMO_BOOKS} label="Demo shelf" onOpen={setOpened} />
      <output className="block mt-2 mb-0 min-h-6 text-[14px] text-[#4a443c]">
        {opened
          ? `${opened.title}: the book page opens here in the Book page room.`
          : ""}
      </output>
    </div>
  );
}

const LOANS = [
  {
    id: "godaan",
    heading: "DATE DUE · GODAAN",
    meta: "ACC-19033",
    due: "10 DEC",
    renewed: "24 DEC",
  },
  {
    id: "clean-code",
    heading: "DATE DUE · CLEAN CODE",
    meta: "ACC-40571",
    due: "13 DEC",
    renewed: "27 DEC",
  },
];

export function DateSlipDemo() {
  const [entries, setEntries] = useState<Record<string, SlipEntry[]>>(() =>
    Object.fromEntries(
      LOANS.map((l) => [l.id, [{ key: l.due, stamp: l.due }]]),
    ),
  );
  const [renewed, setRenewed] = useState(false);

  async function renewBoth() {
    setRenewed(true);
    for (const [i, loan] of LOANS.entries()) {
      if (i > 0) await wait(MOTION.pocket.renewStagger);
      setEntries((prev) => ({
        ...prev,
        [loan.id]: [
          ...(prev[loan.id] ?? []),
          {
            key: loan.renewed,
            stamp: loan.renewed,
            note: "renewed",
            land: true,
            rotate: -2,
          },
        ],
      }));
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-5">
        {LOANS.map((loan) => (
          <DateSlip
            key={loan.id}
            heading={loan.heading}
            meta={loan.meta}
            entries={entries[loan.id] ?? []}
            className="w-[min(100%,260px)] shadow-[0_8px_14px_-10px_rgba(0,0,0,.4)]"
          />
        ))}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={renewBoth}
          disabled={renewed}
          className="min-h-11 rounded-control border border-teal bg-teal px-[18px] font-semibold text-[15px] text-[#f3ebdd] disabled:opacity-60"
        >
          {renewed ? "Renewed" : "Renew both"}
        </button>
        <span className="font-mono text-[13px]">
          demo rule: renewal adds 14 days
        </span>
      </div>
    </div>
  );
}

const ANSWER =
  "The Wild Robot is the best fit. It’s tender and sad in places, and written for ages 8 to 12. Two copies are on shelf J-PB right now.";
const ASIDE =
  "For an older reader, Klara and the Sun is quieter and more grown-up. Three people are waiting for it.";

export function AskDemo() {
  const V = MOTION.enquiry.voice;
  const [run, setRun] = useState(0);
  const [pocket, setPocket] = useState(1);
  const [slipOpen, setSlipOpen] = useState(false);
  const main = useWordReveal(ANSWER, V.msPerWord, V.startDelay, run);
  const asideStart =
    V.startDelay + ANSWER.split(" ").length * V.msPerWord + V.secondDelay;
  const aside = useWordReveal(ASIDE, V.secondMsPerWord, asideStart, run);
  const streaming = !(main.done && aside.done);

  // Open the slip once the answer has finished (MOTION.holdSlip.arrive.afterStreamMs).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `run` restarts the ask
  useEffect(() => {
    if (streaming) return;
    const t = setTimeout(
      () => setSlipOpen(true),
      MOTION.holdSlip.arrive.afterStreamMs,
    );
    return () => clearTimeout(t);
  }, [streaming, run]);

  return (
    <div>
      <LibrarianMessage
        answer={main.shown}
        aside={aside.shown}
        streaming={streaming}
        sources="Sources: library catalogue only · 3 tool calls"
      >
        <ProposedAction
          open={slipOpen}
          title="Place a hold on Klara and the Sun"
          fields={[
            ["member", "Aisha S."],
            ["pickup", "Central Library"],
            ["est. wait", "~9 days · 4th in line"],
          ]}
          stampText="HOLD PLACED · 09 DEC"
          doneMessage="Hold placed on Klara and the Sun."
          onConfirm={() => wait(300)}
          onFiled={() => {
            setSlipOpen(false);
            setPocket((n) => n + 1);
          }}
          onDismiss={() => setSlipOpen(false)}
        />
        <div className="mt-3 flex items-center gap-2.5 font-mono text-[13px] text-ink-2">
          <i
            aria-hidden="true"
            className="h-[30px] w-10 rounded-[2px_2px_6px_6px] bg-kraft shadow-[inset_0_8px_0_rgba(0,0,0,.08)]"
          />
          <span>Holds in your pocket: {pocket}</span>
        </div>
      </LibrarianMessage>
      <button
        type="button"
        onClick={() => {
          setSlipOpen(false);
          setRun((n) => n + 1);
        }}
        className="mt-3 min-h-11 rounded-control border border-ink/25 bg-sheet px-[18px] font-semibold text-[15px] text-ink"
      >
        Ask again
      </button>
    </div>
  );
}
