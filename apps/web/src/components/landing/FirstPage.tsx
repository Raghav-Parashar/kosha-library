"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useState } from "react";
import { DateSlip } from "@/components/paper/DateSlip";
import s from "./book.module.css";

export type Persona = "aisha" | "ravi";

function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Greets by the visitor's local time once mounted (server renders evening). */
function useGreeting(): string {
  const [text, setText] = useState("Good evening");
  useEffect(() => setText(greeting(new Date().getHours())), []);
  return text;
}

const BECAUSE: [string, string, number][] = [
  ["#2c5a85", "Malgudi Days", 120],
  ["#7a2131", "Swami and Friends", 110],
  ["#3e6b3a", "A Fine Balance", 124],
  ["#b9781b", "Train to Pakistan", 114],
  ["#4b3d74", "The God of Small Things", 122],
  ["#1f2d4d", "The English Teacher", 108],
];

/**
 * The reader's first page, revealed when the flyleaf turns. DEMO DATA: this is
 * the landing preview of the demo personas, labelled as such; the real Home
 * room reads the signed-in member's loans and holds from the API.
 */
export function FirstPage({
  persona,
  ribbon,
  signedIn = false,
}: {
  persona: Persona;
  /** True once the server has signed this persona in: the reading room is open. */
  signedIn?: boolean;
  ribbon: boolean;
}) {
  const hello = useGreeting();
  if (persona === "ravi") return <RaviPage hello={hello} signedIn={signedIn} />;
  return (
    <div className={s.first}>
      <h4 className={s.greeting}>{hello}, Aisha</h4>
      <p className={s.sub}>
        1 hold ready on the pickup shelf · 2 books due this week
      </p>
      <div
        className={`${s.ready} cloth`}
        style={{ "--c": "#123F3D" } as CSSProperties}
        data-ribbon={ribbon || undefined}
      >
        <i className={s.ribbon} aria-hidden="true" />
        <div
          className={`${s.miniCover} cloth`}
          style={{ "--c": "#b0472c" } as CSSProperties}
        >
          The Wild Robot
        </div>
        <div>
          <div className={s.readyKicker}>Ready for pickup</div>
          <div className={s.readyTitle}>The Wild Robot</div>
          <div className={s.readyMeta}>Shelf H-2 · hold until Sat 12 Dec</div>
        </div>
      </div>
      <div className={s.slips}>
        <DateSlip
          heading="DATE DUE · GODAAN"
          entries={[
            {
              key: "10-dec",
              stamp: "10 DEC",
              note: <b className="text-madder">tomorrow</b>,
            },
          ]}
          lines={2}
          pitch={22}
        />
        <DateSlip
          heading="DATE DUE · CLEAN CODE"
          entries={[{ key: "13-dec", stamp: "13 DEC", note: "Sun" }]}
          lines={2}
          pitch={22}
        />
      </div>
      <div className={s.because}>Because you borrowed The Guide</div>
      <div className={s.spines}>
        {BECAUSE.map(([color, title, height]) => (
          <span
            key={title}
            className={s.miniSpine}
            style={{ background: color, height }}
          >
            <i />
            <span>{title}</span>
            <i />
          </span>
        ))}
      </div>
      {signedIn && (
        <Link href="/home" className={s.enter}>
          Open your reading room
        </Link>
      )}
      <span className={s.demoMark}>demo shelf</span>
    </div>
  );
}

function RaviPage({ hello, signedIn }: { hello: string; signedIn: boolean }) {
  return (
    <div className={s.first}>
      <h4 className={s.greeting}>{hello}, Ravi</h4>
      <p className={s.sub}>Central Library · the desk today</p>
      <div className={s.kpis}>
        {[
          ["On loan", "1,284"],
          ["Overdue", "37"],
          ["Holds waiting", "112"],
          ["Pickups ready", "18"],
        ].map(([label, value]) => (
          <div key={label} className={s.kpi}>
            <span>{label}</span>
            <b style={label === "Overdue" ? { color: "#8E2F2A" } : undefined}>
              {value}
            </b>
          </div>
        ))}
      </div>
      <div className={s.because}>Buy next</div>
      <div>
        {[
          ["Atomic Habits", "14 holds / 2 copies"],
          ["Data Structures, Karumanchi", "9 holds / 3 copies"],
          ["The Psychology of Money", "7 holds / 1 copy"],
        ].map(([title, meta]) => (
          <div key={title} className={s.buyRow}>
            <span>{title}</span>
            <span>{meta}</span>
          </div>
        ))}
      </div>
      <div className={s.because}>Searched, not found</div>
      <div>
        {[
          ["“gate 2027 previous papers”", "41×"],
          ["“rd sharma class 12”", "23×"],
        ].map(([q, n]) => (
          <div key={q} className={s.buyRow}>
            <span>{q}</span>
            <span>{n}</span>
          </div>
        ))}
      </div>
      {signedIn && (
        <Link href="/desk" className={s.enter}>
          Open the desk
        </Link>
      )}
      <span className={s.demoMark}>demo desk</span>
    </div>
  );
}

const OPEN_TO_ALL: [href: string, room: string, what: string][] = [
  ["/walk", "The stacks", "every book, by its class"],
  ["/collections", "Collections", "the display tables"],
  ["/ask", "Ask Kosha", "search the card drawer"],
];
const FOR_MEMBERS: [room: string, what: string][] = [
  ["Your shelf", "loans, holds and due dates"],
  ["The librarian", "answers from the catalogue"],
  ["Privacy", "what is kept, and only what you choose"],
];

/**
 * The first page of a library of one's own: where things are, and the way in. It shows no figures:
 * only the demo's first page may, because those are labelled as invented.
 */
export function LibraryFirstPage({ name }: { name: string }) {
  return (
    <div className={s.first}>
      <h4 className={s.greeting}>Welcome</h4>
      <p className={s.sub}>{name}</p>
      <div className={s.because}>Open to everyone</div>
      <div>
        {OPEN_TO_ALL.map(([href, room, what]) => (
          <Link key={href} href={href} className={`${s.buyRow} ${s.roomRow}`}>
            <span>{room}</span>
            <span>{what}</span>
          </Link>
        ))}
      </div>
      <div className={s.because}>With your library card</div>
      <div>
        {FOR_MEMBERS.map(([room, what]) => (
          <div key={room} className={s.buyRow}>
            <span>{room}</span>
            <span>{what}</span>
          </div>
        ))}
      </div>
      <Link href="/sign-in" className={s.enter}>
        Sign in
      </Link>
    </div>
  );
}
