"use client";

import type { BookCard, Proposal, Source, Turn } from "@kosha/ai";
import Link from "next/link";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { bookHref, rememberOpener } from "@/components/book/href";
import {
  LibrarianMessage,
  useWordReveal,
} from "@/components/librarian/LibrarianMessage";
import { ProposedAction } from "@/components/librarian/ProposedAction";
import { prefersReducedMotion, wait } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { usePhone } from "@/design/usePhone";
import {
  answerSegments,
  HISTORY_TURNS,
  type Segment,
  withTurn,
} from "./answer";
import { CatalogueCard } from "./CatalogueCard";
import { confirmRequest } from "./confirm";
import { readEvents } from "./events";
import { typeQuestion } from "./typeQuestion";
import { useCatalogueMotion } from "./useCatalogueMotion";

const GUIDED = [
  "Is Klara and the Sun available?",
  "Something like The Wild Robot",
  "What’s due this week?",
  "Renew Clean Code",
];

const SOURCE_LINE: Record<Source, string> = {
  template: "Kosha’s quick answer · library catalogue only",
  groq: "Answered with Groq · library catalogue only",
  claude: "Answered with Claude · library catalogue only",
  gemini: "Answered with Gemini · library catalogue only",
  cloudflare: "Answered with Workers AI · library catalogue only",
};

const TOO_QUICK = "You’re asking quickly. Give it a minute.";
const NO_ANSWER = "The librarian couldn’t answer just now.";
const NOT_THROUGH = "That didn't go through. Try again.";

const E = MOTION.enquiry;

/** An edition as `GET /api/v1/search` returns it (schemas.ts `Edition`). */
interface SearchItem {
  id: string;
  workId: string;
  title: string;
  authorLine: string;
  year: number | null;
  callNumber: string | null;
  isbn13: string | null;
  availability: BookCard["availability"];
}

interface Problem {
  title?: string;
  detail?: string;
}

type ConfirmBody =
  | { kind: "hold"; hold: { createdAt: string } }
  | { kind: "renew"; loan: { dueDate: string } };

/** "10 DEC", in the library's day (the demo library is in India). */
function stampDay(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: "Asia/Kolkata",
  })
    .format(new Date(iso))
    .toUpperCase();
}

/** A local date (YYYY-MM-DD) as a stamp, read at noon so no time zone moves the day. */
function dayFromLocal(date: string): string {
  return stampDay(`${date}T12:00:00+05:30`);
}

/** The answer's prose with book titles set as citations. Keys are the segments' text offsets. */
function AnswerText({ segments }: { segments: Segment[] }) {
  const keyed: { key: string; segment: Segment }[] = [];
  let at = 0;
  for (const segment of segments) {
    keyed.push({ key: `${segment.kind}-${at}`, segment });
    at += segment.kind === "text" ? segment.text.length : 1;
  }
  return (
    <>
      {keyed.map(({ key, segment }) =>
        segment.kind === "text" ? (
          <span key={key}>{segment.text}</span>
        ) : (
          <Link
            key={key}
            href={bookHref(segment.card.workId)}
            onClick={(e) => rememberOpener(e.currentTarget)}
            className="underline decoration-1 decoration-[rgba(28,26,23,.35)] underline-offset-4 hover:decoration-current"
          >
            <cite className="font-display not-italic">
              {segment.card.title}
            </cite>
          </Link>
        ),
      )}
    </>
  );
}

/**
 * The enquiry desk (DESIGN.md §4, Search and Ask Kosha): one brass holder. Typing riffles
 * catalogue cards from the index; Enter asks the librarian, whose answer is AI-marked on the
 * sheet; hold and renewal slips run only when the member stamps them. On a phone it reads as a
 * conversation: the question in a bubble, the answer, its book cards inline, then the slip.
 */
export function EnquiryDesk({
  initialQuery,
  signedIn,
  demoSignIn,
  initialPocket,
}: {
  initialQuery: string;
  signedIn: boolean;
  /** Only the demo library has readers to enter as. */
  demoSignIn: boolean;
  initialPocket: number;
}) {
  const phone = usePhone();
  const input = useRef<HTMLInputElement>(null);
  const bubble = useRef<HTMLParagraphElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const searchAbort = useRef<AbortController | null>(null);
  const askAbort = useRef<AbortController | null>(null);
  const run = useRef(0);
  const typing = useRef(0);
  /** The text just asked: the debounced search skips it so it can't overwrite the answer's cards. */
  const askedText = useRef<string | null>(null);
  const pendingProposals = useRef<Proposal[]>([]);
  /** Slips whose Confirm is in flight or stamped but not yet filed: a new ask keeps them. */
  const confirming = useRef(new Set<string>());
  const alive = useRef(true);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  /** Bumped by each search and each ask: a search issued earlier never lands afterwards. */
  const searchSeq = useRef(0);

  const [query, setQuery] = useState(initialQuery);
  const [cards, setCards] = useState<BookCard[]>([]);
  const [searchedFor, setSearchedFor] = useState<string | null>(null);
  const [cardMap, setCardMap] = useState<Map<string, BookCard>>(new Map());
  const [liveText, setLiveText] = useState("");
  const [pacedText, setPacedText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [stamps, setStamps] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [history, setHistory] = useState<Turn[]>([]);
  const [pocket, setPocket] = useState(initialPocket);
  const [runKey, setRunKey] = useState(0);

  const shownCards = cards.slice(0, E.riffle.max);
  useCatalogueMotion(
    list,
    shownCards.map((c) => c.workId),
  );

  // A template answer is paced (MOTION.enquiry.voice); a live answer shows as it streams.
  const reveal = useWordReveal(
    pacedText,
    E.voice.msPerWord,
    E.voice.startDelay,
    runKey,
  );
  const answer = pacedText ? reveal.shown : liveText;
  // `shown === pacedText` guards the one render before the reveal restarts, when `done` is stale.
  const answerDone =
    !streaming &&
    (pacedText ? reveal.done && reveal.shown === pacedText : true);

  // Slips arrive after the answer has finished (MOTION.holdSlip.arrive.afterStreamMs).
  useEffect(() => {
    if (!answerDone || pendingProposals.current.length === 0) return;
    const t = setTimeout(
      () => {
        const next = pendingProposals.current;
        pendingProposals.current = [];
        setProposals((kept) => [...kept, ...next]);
      },
      prefersReducedMotion() ? 0 : MOTION.holdSlip.arrive.afterStreamMs,
    );
    return () => clearTimeout(t);
  }, [answerDone]);

  // ---- Search as you type: the index only, no AI ----
  const search = useCallback(async (q: string) => {
    const text = q.trim();
    if (text && text === askedText.current) return;
    searchAbort.current?.abort();
    if (!text) {
      setCards([]);
      setSearchedFor(null);
      return;
    }
    const ac = new AbortController();
    searchAbort.current = ac;
    const seq = ++searchSeq.current;
    try {
      const res = await fetch(
        `/api/v1/search?${new URLSearchParams({ q: text, limit: "8" })}`,
        { signal: ac.signal },
      );
      if (!res.ok) return;
      const body = (await res.json()) as { items: SearchItem[] };
      if (ac.signal.aborted || seq !== searchSeq.current) return;
      setCards(
        body.items.map((e) => ({
          workId: e.workId,
          editionId: e.id,
          title: e.title,
          authorLine: e.authorLine,
          year: e.year,
          callNumber: e.callNumber,
          isbn13: e.isbn13,
          availability: e.availability,
        })),
      );
      setSearchedFor(text);
    } catch {
      // Aborted by a newer keystroke, or the network dropped: the drawer keeps its cards.
    }
  }, []);

  useEffect(() => {
    searchTimer.current = setTimeout(() => search(query), E.searchDebounce);
    return () => clearTimeout(searchTimer.current);
  }, [query, search]);

  useEffect(() => {
    input.current?.focus();
  }, []);

  // Leaving the desk stops everything: no typing chip, search or answer outlives it.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      typing.current++;
      run.current++;
      searchSeq.current++;
      clearTimeout(searchTimer.current);
      askAbort.current?.abort();
      searchAbort.current?.abort();
    };
  }, []);

  // ---- Ask the librarian ----
  const ask = useCallback(
    async (message: string, mode?: "template") => {
      const text = message.trim();
      if (!text || !alive.current) return;
      setAsked(text);
      if (!signedIn) {
        setNeedsSignIn(true);
        return;
      }
      // The answer's cards own the drawer now: drop every search issued before this ask.
      askedText.current = text;
      clearTimeout(searchTimer.current);
      searchSeq.current++;
      searchAbort.current?.abort();
      askAbort.current?.abort();
      const ac = new AbortController();
      askAbort.current = ac;
      const id = ++run.current;
      setError(null);
      setLiveText("");
      setPacedText("");
      setSource(null);
      setProposals((all) =>
        all.filter((x) => confirming.current.has(x.actionId)),
      );
      setStreaming(true);
      pendingProposals.current = [];
      const seen = new Map<string, BookCard>();
      let full = "";
      let textEvents = 0;
      let replaced = false;
      try {
        const res = await fetch("/api/v1/ai/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            message: text,
            history: history.slice(-HISTORY_TURNS),
            ...(mode ? { mode } : {}),
          }),
          signal: ac.signal,
        });
        if (!res.ok) {
          const p = (await res.json().catch(() => null)) as Problem | null;
          if (id !== run.current) return;
          setError(
            res.status === 429
              ? TOO_QUICK
              : (p?.detail ?? p?.title ?? NO_ANSWER),
          );
          return;
        }
        for await (const ev of readEvents(res)) {
          if (id !== run.current) return;
          switch (ev.type) {
            case "cards":
              // The drawer shows this event's cards; tokens may name any card seen this turn.
              for (const c of ev.items) seen.set(c.workId, c);
              setCardMap(new Map(seen));
              setCards(ev.items.slice(0, E.riffle.max));
              setSearchedFor(null);
              break;
            case "text":
              full += ev.delta;
              textEvents++;
              // The first chunk waits: a template answer arrives whole and is paced on done.
              if (textEvents > 1) setLiveText(full);
              break;
            case "replace":
              // The librarian swapped what was shown (narration, a false claim) for the answer.
              full = ev.text;
              replaced = true;
              setLiveText(full);
              setPacedText("");
              break;
            case "proposal":
              pendingProposals.current.push(ev.proposal);
              break;
            case "error":
              setError(ev.message);
              break;
            case "done":
              setSource(ev.source);
              if (ev.source === "template" && textEvents === 1 && !replaced) {
                setPacedText(full);
                setRunKey((k) => k + 1);
              } else {
                setLiveText(full);
              }
              // The answer ends here; the server may keep the stream open a moment for its records.
              setStreaming(false);
              // Titles, not tokens: ids are valid only from this turn's tools.
              setHistory((h) => withTurn(h, text, full, seen));
              break;
          }
        }
      } catch {
        if (id === run.current && !ac.signal.aborted) setError(NO_ANSWER);
      } finally {
        if (id === run.current) setStreaming(false);
      }
    },
    [history, signedIn],
  );

  /** Guided questions type themselves into the holder (MOTION.enquiry.typeMsPerChar), then ask. */
  async function askGuided(q: string) {
    const mine = ++typing.current;
    const typed = await typeQuestion(q, {
      setText: setQuery,
      isCurrent: () => mine === typing.current,
      pause: wait,
      msPerChar: E.typeMsPerChar,
      instant: prefersReducedMotion(),
    });
    if (!typed) return;
    if (!phone) input.current?.focus();
    await ask(q, "template");
  }

  // ---- Proposals: only a person's click runs them ----
  async function confirm(p: Proposal) {
    confirming.current.add(p.actionId);
    try {
      await placeConfirm(p);
    } catch (e) {
      confirming.current.delete(p.actionId);
      throw e;
    }
  }

  async function placeConfirm(p: Proposal) {
    let res: Response;
    try {
      res = await fetch(
        `/api/v1/ai/actions/${p.actionId}/confirm`,
        confirmRequest(),
      );
    } catch {
      throw new Error(NOT_THROUGH);
    }
    const body = (await res.json().catch(() => null)) as
      | ConfirmBody
      | Problem
      | null;
    if (!res.ok || !body || !("kind" in body)) {
      const prob = body as Problem | null;
      throw new Error(
        res.status === 429
          ? TOO_QUICK
          : (prob?.detail ?? prob?.title ?? NOT_THROUGH),
      );
    }
    setStamps((s) => ({
      ...s,
      [p.actionId]:
        body.kind === "hold"
          ? `HOLD PLACED · ${stampDay(body.hold.createdAt)}`
          : `RENEWED · ${dayFromLocal(body.loan.dueDate)}`,
    }));
  }

  function dismiss(p: Proposal) {
    confirming.current.delete(p.actionId);
    void fetch(`/api/v1/ai/actions/${p.actionId}/cancel`, {
      method: "POST",
    }).catch(() => {
      // The proposal expires on its own after 30 minutes.
    });
    setProposals((all) => all.filter((x) => x.actionId !== p.actionId));
  }

  /** A filed or folded slip takes its focused button with it: hand focus back to the holder. */
  function refocusIfLost() {
    requestAnimationFrame(() => {
      // On a phone the question takes it, so no on-screen keyboard covers the answer.
      if (!document.activeElement || document.activeElement === document.body)
        (phone ? bubble : input).current?.focus();
    });
  }

  // ---- Keyboard: holder → cards → holder ----
  function onHolderKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      typing.current++;
      // Put the phone's keyboard away: the answer is under it.
      if (phone) input.current?.blur();
      void ask(query);
    } else if (e.key === "ArrowDown") {
      const first = list.current?.querySelector<HTMLElement>(
        ".catalogue-card-link",
      );
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  function onListKey(e: KeyboardEvent<HTMLUListElement>) {
    // Arrows move between the cards' book links; from a card's Ask button they move from its card.
    const links = [
      ...(list.current?.querySelectorAll<HTMLElement>(".catalogue-card-link") ??
        []),
    ];
    const at = links.findIndex((l) =>
      l.closest("li")?.contains(document.activeElement),
    );
    if (at === -1) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      links[at + 1]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (at === 0) input.current?.focus();
      else links[at - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      input.current?.focus();
    }
  }

  const trimmed = query.trim();
  const segments = answerSegments(answer, cardMap);
  /** On a phone the answer's own cards sit inside the answer; search results stay by the holder. */
  const inline =
    phone && asked !== null && !needsSignIn && searchedFor === null;
  const cardList = (
    <ul
      ref={list}
      className="catalogue"
      aria-label="Catalogue cards"
      onKeyDown={onListKey}
    >
      {shownCards.map((c) => (
        <li key={c.workId} data-key={c.workId}>
          <CatalogueCard
            card={c}
            onAsk={(card) => {
              typing.current++;
              void ask(`Is ${card.title} available?`);
            }}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="desk">
      <div className="desk-drawer">
        <div className="brass-holder">
          <input
            ref={input}
            enterKeyHint="send"
            value={query}
            onChange={(e) => {
              typing.current++;
              askedText.current = null;
              setQuery(e.target.value);
            }}
            onKeyDown={onHolderKey}
            aria-label="Ask Kosha or search the catalogue. Press Enter to ask the librarian."
            placeholder="Ask Kosha or search the catalogue"
            maxLength={200}
            autoComplete="off"
          />
        </div>
        <fieldset
          className="desk-questions min-w-0"
          aria-label="Questions to try"
        >
          {GUIDED.map((q) => (
            <button key={q} type="button" onClick={() => void askGuided(q)}>
              {q}
            </button>
          ))}
        </fieldset>
        {!inline && cardList}
        {trimmed && searchedFor === trimmed && shownCards.length > 0 && (
          <Link
            href={`/walk?${new URLSearchParams({ q: trimmed })}`}
            className="desk-walk"
          >
            See these on the shelves
          </Link>
        )}
        {trimmed && searchedFor === trimmed && shownCards.length === 0 && (
          <p className="mt-2 mb-0 text-[14px] text-[#f3ebdd] max-sm:text-ink">
            No cards in the drawer for that yet. Press Enter to ask the
            librarian.
          </p>
        )}
      </div>

      <div className="librarian desk-sheet">
        {asked !== null && (
          <p ref={bubble} tabIndex={-1} className="ask-bubble">
            <span className="sr-only">You asked: </span>
            {asked}
          </p>
        )}
        {asked === null ? (
          <p className="m-0 font-voice text-[22px] text-ink-2 italic leading-[1.4]">
            Type to search the drawer. Press Enter, or pick a question, and the
            librarian answers here.
          </p>
        ) : needsSignIn && !demoSignIn ? (
          <p className="m-0 text-[16px] text-ink">
            <Link href="/sign-in" className="font-semibold text-teal underline">
              Sign in
            </Link>{" "}
            to ask Kosha. Searching the drawer works without signing in.
          </p>
        ) : needsSignIn ? (
          <p className="m-0 text-[16px] text-ink">
            <Link href="/" className="font-semibold text-teal underline">
              Sign in as a demo reader
            </Link>{" "}
            to ask Kosha. Searching the drawer works without signing in.
          </p>
        ) : (
          <LibrarianMessage
            answer={<AnswerText segments={segments} />}
            streaming={streaming || !answerDone}
            {...(source && answerDone ? { sources: SOURCE_LINE[source] } : {})}
          >
            {error && (
              <p role="alert" className="mt-3 mb-0 text-[15px] text-madder">
                {error}
              </p>
            )}
            {inline && answerDone && cardList}
            {proposals.map((p) => (
              <ProposedAction
                key={p.actionId}
                open
                kind={
                  p.kind === "hold"
                    ? "PROPOSED ACTION · HOLD SLIP"
                    : "PROPOSED ACTION · RENEWAL SLIP"
                }
                title={
                  p.kind === "hold"
                    ? `Place a hold on ${p.slip.title}`
                    : `Renew ${p.slip.title}`
                }
                fields={p.slip.fields}
                confirmLabel={
                  p.kind === "hold" ? "Confirm hold" : "Confirm renewal"
                }
                stampText={
                  stamps[p.actionId] ??
                  (p.kind === "hold" ? "HOLD PLACED" : "RENEWED")
                }
                doneMessage={
                  p.kind === "hold"
                    ? `Hold placed on ${p.slip.title}`
                    : `${p.slip.title} renewed`
                }
                onConfirm={() => confirm(p)}
                onFiled={() => {
                  confirming.current.delete(p.actionId);
                  if (p.kind === "hold") setPocket((n) => n + 1);
                  setProposals((all) =>
                    all.filter((x) => x.actionId !== p.actionId),
                  );
                  refocusIfLost();
                }}
                onDismiss={() => {
                  dismiss(p);
                  refocusIfLost();
                }}
              />
            ))}
          </LibrarianMessage>
        )}
        {signedIn && (
          <div className="pocket-count">
            <i aria-hidden="true" />
            <output aria-live="polite">Holds in your pocket: {pocket}</output>
          </div>
        )}
      </div>
    </div>
  );
}
