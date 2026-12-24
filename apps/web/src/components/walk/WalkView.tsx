"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type CSSProperties,
  type FormEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { bookHref, rememberOpener } from "@/components/book/href";
import { AvailabilityLabel } from "@/components/books/AvailabilityLabel";
import { statusOf } from "@/components/books/fromEdition";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { BAY, layoutStacks, type StackBook, walkTo, walkZ } from "./layout";
import type { StacksScene } from "./scene";

const S = MOTION.stacks;

const callNo = (b: StackBook) => [b.cls, b.cutter].filter(Boolean).join(" ");

/**
 * Walk the shelves (DESIGN.md §4, "The stacks"): a three.js aisle of the library's own books in
 * call-number order. Scrolling walks it; a search lights its books on the shelf before you reach
 * them, and any spine opens its page. The canvas is a view, never the only way in: the search
 * results are buttons and links, and the whole aisle is a shelf list below.
 */
export function WalkView({
  books,
  initialQuery,
}: {
  books: StackBook[];
  initialQuery: string;
}) {
  const router = useRouter();
  const layout = useMemo(() => layoutStacks(books), [books]);
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<StacksScene | null>(null);
  const searches = useRef(0);
  /** Where the cursor rests on the canvas, while it is there. */
  const cursor = useRef<{ x: number; y: number } | null>(null);
  /** The walk under reduced motion, where scrolling doesn't move the aisle. */
  const [still, setStill] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "none">("loading");
  const [bay, setBay] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [lit, setLit] = useState<number[]>([]);
  const [asked, setAsked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const showBay = useCallback(
    (walk: number) => {
      const z = walkZ(walk, layout.bays.length) - 1.15;
      setBay(
        Math.min(layout.bays.length - 1, Math.max(0, Math.floor(-z / BAY))),
      );
    },
    [layout],
  );

  // Scroll walks the aisle. three.js loads here, and only here.
  useEffect(() => {
    const el = canvas.current;
    const sec = section.current;
    if (!el || !sec || layout.books.length === 0) return;
    const calm = prefersReducedMotion();
    setStill(calm);
    let gone = false;
    const onScroll = () => {
      const r = sec.getBoundingClientRect();
      const room = r.height - (el.parentElement?.clientHeight ?? 0);
      if (room <= 0) return;
      const top = Number.parseFloat(
        getComputedStyle(sec).getPropertyValue("--header-h"),
      );
      const p = Math.min(1, Math.max(0, ((top || 0) - r.top) / room));
      scene.current?.setProgress(p);
      showBay(Math.min(1, p / S.walkUntil));
    };
    const onResize = () => scene.current?.resize();
    void (async () => {
      try {
        const [{ createStacks }] = await Promise.all([
          import("./scene"),
          document.fonts.ready,
        ]);
        if (gone) return;
        const css = getComputedStyle(el);
        scene.current = createStacks(el, books, layout, {
          still: calm,
          // What the caption names is always what a click opens, even as the aisle moves.
          onFrame: () => {
            const c = cursor.current;
            if (!c || !scene.current) return;
            const at = scene.current.pick(c.x, c.y);
            setHover(at);
            scene.current.setHover(at);
          },
          fonts: {
            display: css.getPropertyValue("--font-display") || "serif",
            mono: css.getPropertyValue("--font-mono") || "monospace",
          },
        });
        setState("ready");
        if (!calm) onScroll();
      } catch {
        if (!gone) setState("none");
      }
    })();
    if (!calm) addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onResize);
    const onLost = () => setState("none");
    el.addEventListener("webglcontextlost", onLost);
    return () => {
      gone = true;
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onResize);
      el.removeEventListener("webglcontextlost", onLost);
      scene.current?.dispose();
      scene.current = null;
    };
  }, [books, layout, showBay]);

  useEffect(() => {
    if (state === "ready") scene.current?.setLit(new Set(lit));
  }, [lit, state]);

  const search = useCallback(
    async (q: string) => {
      const mine = ++searches.current;
      setError(null);
      if (!q) {
        setLit([]);
        setAsked(null);
        return;
      }
      try {
        const res = await fetch(
          `/api/v1/search?${new URLSearchParams({ q, limit: "20" })}`,
        );
        const body = (await res.json().catch(() => null)) as {
          items?: { workId: string }[];
          detail?: string;
        } | null;
        if (mine !== searches.current) return;
        if (!res.ok || !body?.items) {
          setError(body?.detail ?? "The search didn’t go through. Try again.");
          return;
        }
        const found = new Set(body.items.map((i) => i.workId));
        setLit(
          layout.books.flatMap((p, i) =>
            found.has(books[p.book]?.workId ?? "") ? [i] : [],
          ),
        );
        setAsked(q);
      } catch {
        if (mine === searches.current)
          setError("The search didn’t go through. Try again.");
      }
    },
    [books, layout],
  );

  useEffect(() => {
    if (initialQuery) void search(initialQuery);
  }, [initialQuery, search]);

  function onSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    const url = new URL(location.href);
    if (q) url.searchParams.set("q", q);
    else url.searchParams.delete("q");
    history.replaceState(history.state, "", url);
    void search(q);
  }

  /** Stand at a place in the aisle: by scrolling there, or at once under reduced motion. */
  function goTo(z: number) {
    const walk = walkTo(z, layout.bays.length);
    const sec = section.current;
    const stage = canvas.current?.parentElement;
    if (!sec || !stage) return;
    if (still) {
      scene.current?.setProgress(walk * S.walkUntil, true);
      showBay(walk);
      return;
    }
    const top = Number.parseFloat(
      getComputedStyle(sec).getPropertyValue("--header-h"),
    );
    scrollTo({
      top:
        scrollY +
        sec.getBoundingClientRect().top -
        (top || 0) +
        walk * S.walkUntil * (sec.offsetHeight - stage.clientHeight),
      behavior: "smooth",
    });
  }

  function pickAt(e: MouseEvent<HTMLCanvasElement>): number | null {
    const r = e.currentTarget.getBoundingClientRect();
    return scene.current?.pick(e.clientX - r.left, e.clientY - r.top) ?? null;
  }
  function onMove(e: MouseEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    scene.current?.setLook(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      ((e.clientY - r.top) / r.height) * 2 - 1,
    );
    cursor.current = { x: e.clientX - r.left, y: e.clientY - r.top };
    const at = pickAt(e);
    setHover(at);
    scene.current?.setHover(at);
  }
  function onLeave() {
    cursor.current = null;
    setHover(null);
    scene.current?.setHover(null);
    scene.current?.setLook(0, 0);
  }

  const bookAt = (i: number | null) =>
    i === null ? undefined : books[layout.books[i]?.book ?? -1];
  const here = layout.bays[bay];
  const pointed = bookAt(hover);
  const signs = layout.bays.flatMap((b, i) => (b.sign ? [{ ...b, i }] : []));

  if (layout.books.length === 0)
    return (
      <div className="walk-list">
        <h1 className="walk-title">Walk the shelves</h1>
        <p>There are no classed books on the shelves yet.</p>
      </div>
    );

  return (
    <>
      <section
        ref={section}
        className="walk"
        data-state={state}
        data-still={still || undefined}
        aria-label="The aisle"
        style={{ "--walk-vh": S.sectionVh } as CSSProperties}
      >
        <div className="walk-stage">
          <canvas
            ref={canvas}
            role="img"
            aria-label="The aisle, drawn. The same books are in the shelf list below."
            data-pointing={hover !== null || undefined}
            onMouseMove={onMove}
            onMouseLeave={onLeave}
            onClick={(e) => {
              const b = bookAt(pickAt(e));
              if (b) router.push(bookHref(b.workId));
            }}
          />
          <div className="walk-panel">
            <h1 className="walk-title">Walk the shelves</h1>
            <form className="walk-search" onSubmit={onSearch}>
              <label htmlFor="walk-q" className="sr-only">
                Light up books on the shelf
              </label>
              <input
                id="walk-q"
                name="q"
                type="search"
                defaultValue={initialQuery}
                placeholder="Light up a title, author or subject"
                autoComplete="off"
                maxLength={200}
              />
              <button type="submit">Light</button>
            </form>
            <p className="walk-said" aria-live="polite">
              {error ??
                (asked === null
                  ? state === "none"
                    ? "Search to find a book’s place in the shelf list."
                    : still
                      ? "Choose a class below to stand in front of it."
                      : "Scroll to walk. Any spine opens its page."
                  : lit.length === 0
                    ? `Nothing on these shelves for “${asked}”.`
                    : `${lit.length} ${lit.length === 1 ? "book is" : "books are"} lit for “${asked}”.`)}
            </p>
            {lit.length > 0 && (
              <ul className="walk-found">
                {lit.map((i) => {
                  const b = bookAt(i);
                  const at = layout.books[i];
                  if (!b || !at) return null;
                  return (
                    <li key={`${b.workId}-${i}`}>
                      <Link
                        href={bookHref(b.workId)}
                        onClick={(e) => rememberOpener(e.currentTarget)}
                      >
                        {b.title}
                      </Link>
                      <span>
                        {callNo(b)} · {statusOf(b.availability).statusText}
                      </span>
                      {state === "ready" && (
                        <button
                          type="button"
                          onClick={() => goTo(at.z)}
                          aria-label={`Walk to ${b.title}`}
                        >
                          Walk to it
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {state === "loading" && (
            <p className="walk-wait">Finding the light switch…</p>
          )}
          {state === "none" && (
            <p className="walk-wait">
              This browser can’t draw the aisle. The same shelves are listed
              below.
            </p>
          )}
          {state === "ready" && (
            <div className="walk-foot">
              {here && (
                <div className="walk-here">
                  <b>{String(here.hundred).padStart(3, "0")}</b> {here.name}
                </div>
              )}
              <nav className="walk-signs" aria-label="Dewey classes">
                {signs.map((s) => (
                  <button
                    key={s.hundred}
                    type="button"
                    aria-current={here?.hundred === s.hundred || undefined}
                    aria-label={`${String(s.hundred).padStart(3, "0")}, ${s.name}`}
                    onClick={() => goTo(-(s.i + 0.5) * BAY)}
                  >
                    {String(s.hundred).padStart(3, "0")}
                  </button>
                ))}
              </nav>
            </div>
          )}
          {pointed && (
            <div className="walk-pointed" aria-hidden="true">
              <b>{pointed.title}</b>
              <span>{pointed.authorLine}</span>
              <span>
                {callNo(pointed)} · {statusOf(pointed.availability).statusText}
              </span>
            </div>
          )}
        </div>
      </section>

      <section className="walk-list" aria-labelledby="walk-list-h">
        <h2 id="walk-list-h">Shelf list</h2>
        <p>
          The same {layout.books.length} books, in the same order. Volumes in
          the aisle with no title are only there to dress the shelves.
        </p>
        {signs.map((s) => {
          const on = layout.books.filter(
            (p) => layout.bays[p.bay]?.hundred === s.hundred,
          );
          return (
            <details key={s.hundred}>
              <summary>
                <b>{String(s.hundred).padStart(3, "0")}</b> {s.name}
                <span>
                  {on.length} {on.length === 1 ? "book" : "books"}
                </span>
              </summary>
              <ul>
                {on.map((p) => {
                  const b = books[p.book];
                  if (!b) return null;
                  const st = statusOf(b.availability);
                  return (
                    <li key={`${b.workId}-${p.book}`}>
                      <code>{callNo(b)}</code>
                      <Link
                        href={bookHref(b.workId)}
                        onClick={(e) => rememberOpener(e.currentTarget)}
                      >
                        {b.title}
                      </Link>
                      <AvailabilityLabel availability={st.availability}>
                        {st.statusText}
                      </AvailabilityLabel>
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        })}
      </section>
    </>
  );
}
