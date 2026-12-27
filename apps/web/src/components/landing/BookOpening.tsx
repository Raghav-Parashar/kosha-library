"use client";

import {
  type CSSProperties,
  type FocusEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { KoshaMark } from "@/components/brand/KoshaMark";
import { Endpaper } from "@/components/marbling/Endpaper";
import { prefersReducedMotion } from "@/design/animate";
import { easeInOutCubic, MOTION, seg } from "@/design/motion";
import s from "./book.module.css";
import { FirstPage, LibraryFirstPage, type Persona } from "./FirstPage";

const C = MOTION.coverOpen;
/** Below this scale the two-page spread is unreadable: show one page at a time. */
const MIN_SPREAD_SCALE = 0.62;
/** Where the plate is fully in view (keyboard focus scrolls here). */
const PLATE_RAW = { spread: 1.35, single: 1.62 };

type Mode = "spread" | "single";

/**
 * Phone camera: the cover turns over the right page, then the view pans left to
 * the endpaper, holds, and pans back before the flyleaf turns. 0 = right page,
 * 1 = left page.
 */
function camera(raw: number, reduce: boolean): number {
  if (reduce) return raw > 1.1 && raw < 1.5 ? 1 : 0;
  if (raw < 1.1 || raw >= 1.6) return 0;
  if (raw < 1.3) return easeInOutCubic(seg(raw, 1.1, 1.3));
  if (raw < 1.45) return 1;
  return 1 - easeInOutCubic(seg(raw, 1.45, 1.6));
}

type CaptionId = "cover" | "endpaperAndPlate" | "endpaper" | "plate" | "first";

function captionFor(raw: number, mode: Mode): CaptionId {
  if (mode === "spread") {
    const [a, b] = C.captions;
    return raw < a ? "cover" : raw < b ? "endpaperAndPlate" : "first";
  }
  if (raw < 0.95) return "cover";
  if (raw < 1.15) return "plate";
  if (raw < 1.5) return "endpaper";
  if (raw < 2.1) return "plate";
  return "first";
}

const CAPTIONS: Record<Exclude<CaptionId, "first">, [string, string]> = {
  cover: [
    "The cover.",
    "Bookcloth, a blind frame, gilt that follows your cursor. Scroll to open.",
  ],
  endpaperAndPlate: [
    "The endpaper and the plate.",
    "Drag to comb the marbled ink, click to drop a colour. Choose a reader, or keep scrolling.",
  ],
  endpaper: [
    "The endpaper.",
    "Live marbling: drag to comb the ink, tap to drop a colour.",
  ],
  plate: ["The ex libris plate.", "Choose a reader, or keep scrolling."],
};

const FIRST_CAPTION: Record<Persona, [string, string]> = {
  aisha: [
    "The first page.",
    "Aisha’s shelf today: a ready hold with its ribbon, two date slips, a short shelf of suggestions.",
  ],
  ravi: [
    "The first page.",
    "Ravi’s desk today: what’s on loan, overdue and waiting, and what to buy next.",
  ],
};

/** A library of one's own has no demo readers: its plate signs members in. */
const OWN_CAPTIONS: Record<CaptionId, [string, string]> = {
  cover: CAPTIONS.cover,
  endpaperAndPlate: [
    "The endpaper and the plate.",
    "Drag to comb the marbled ink, click to drop a colour. Sign in, or keep scrolling.",
  ],
  endpaper: CAPTIONS.endpaper,
  plate: ["The ex libris plate.", "Sign in, or keep scrolling."],
  first: ["The first page.", "Where everything is kept."],
};

/**
 * Landing (DESIGN.md §4): the closed book opens on scroll. Without `library` it is the demo, with
 * its two readers; with one, the same book carries that library's name and a way in.
 */
export function BookOpening({ library }: { library?: { name: string } }) {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const lift = useRef<HTMLDivElement>(null);
  const spread = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  const fly = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const firstPage = useRef<HTMLElement>(null);
  const raw = useRef(0);
  const mode = useRef<Mode>("spread");

  const [caption, setCaption] = useState<CaptionId>("cover");
  const [ribbon, setRibbon] = useState(false);
  const [persona, setPersona] = useState<Persona>("aisha");
  /** Which persona the server has signed in (HttpOnly session cookie), if any. */
  const [signedIn, setSignedIn] = useState<Persona | null>(null);

  /** Scroll position (document px) for a given progress through the book. */
  const scrollFor = useCallback((r: number) => {
    const el = section.current;
    if (!el) return 0;
    const top = el.getBoundingClientRect().top + scrollY;
    return top + (r / C.rawScale) * (el.offsetHeight - innerHeight);
  }, []);

  const frame = useCallback(() => {
    const el = section.current;
    if (!el || !cover.current || !fly.current || !spread.current) return;
    const reduce = prefersReducedMotion();
    const total = el.offsetHeight - innerHeight;
    const r =
      Math.max(0, Math.min(1, -el.getBoundingClientRect().top / total)) *
      C.rawScale;
    raw.current = r;

    const e1 = reduce
      ? r > C.reduced.cover
        ? 1
        : 0
      : easeInOutCubic(seg(r, C.cover.from, C.cover.to));
    const e2 = reduce
      ? r > C.reduced.flyleaf
        ? 1
        : 0
      : easeInOutCubic(seg(r, C.flyleaf.from, C.flyleaf.to));

    cover.current.style.transform = `rotateY(${-180 * e1}deg)`;
    fly.current.style.transform = `rotateY(${-180 * e2}deg)`;
    cover.current.style.zIndex = e1 > C.zSwapAt ? "11" : "30";
    fly.current.style.zIndex = e2 > C.zSwapAt ? "12" : "20";
    for (const sh of cover.current.querySelectorAll<HTMLElement>(`.${s.shade}`))
      sh.style.opacity = String(Math.sin(Math.PI * e1) * C.shade.max);
    for (const sh of fly.current.querySelectorAll<HTMLElement>(`.${s.shade}`))
      sh.style.opacity = String(Math.sin(Math.PI * e2) * C.shade.max);

    const tx =
      mode.current === "spread"
        ? C.closedShiftX * (1 - e1)
        : -250 + 500 * camera(r, reduce);
    spread.current.style.transform = `translateX(${tx}px)`;

    if (contents.current) contents.current.inert = e2 < C.zSwapAt;
    setCaption(captionFor(r, mode.current));
    if (r > C.readyRibbonAt) setRibbon(true);
  }, []);

  // Fit the book to the stage; switch to one page at a time on small screens.
  useLayoutEffect(() => {
    const fitBook = () => {
      const st = stage.current;
      const w = wrap.current;
      if (!st || !w) return;
      const h = st.clientHeight - C.book.fitPad;
      const spreadScale = Math.min(
        (innerWidth * C.book.fitWidth) / C.book.width,
        h / C.book.height,
      );
      mode.current = spreadScale < MIN_SPREAD_SCALE ? "single" : "spread";
      const scale =
        mode.current === "spread"
          ? spreadScale
          : Math.min(
              (innerWidth * C.book.fitWidth) / (C.book.width / 2),
              h / C.book.height,
            );
      w.style.transform = `scale(${scale})`;
      frame();
    };
    fitBook();
    addEventListener("resize", fitBook);
    return () => removeEventListener("resize", fitBook);
  }, [frame]);

  // Scrub the leaves from the scroll position. Browsers deliver scroll events
  // at most once per frame, so draw directly: a deferred rAF can be paused
  // (background tab) and would then swallow every later scroll.
  useEffect(() => {
    addEventListener("scroll", frame, { passive: true });
    addEventListener("scrollend", frame);
    return () => {
      removeEventListener("scroll", frame);
      removeEventListener("scrollend", frame);
    };
  }, [frame]);

  // Enter: the cover lifts 2° as if picked up.
  useEffect(() => {
    const el = lift.current;
    if (!el || prefersReducedMotion() || raw.current > C.cover.from) return;
    const L = C.lift;
    el.animate(
      [
        { transform: "none" },
        { transform: `translateY(${L.y}px) rotate(${L.deg}deg)`, offset: 0.5 },
        { transform: "none" },
      ],
      { duration: L.duration, delay: L.delay, easing: L.ease },
    );
  }, []);

  const smooth = (): ScrollBehavior =>
    prefersReducedMotion() ? "auto" : "smooth";

  /** Scroll to `top`, then redraw: an instant jump may deliver no scroll event. */
  const jumpTo = (top: number) => {
    scrollTo({ top, behavior: smooth() });
    requestAnimationFrame(frame);
  };

  const openAs = (p: Persona) => {
    setPersona(p);
    // Sign in as the persona while the page turns. The session lives in an HttpOnly cookie.
    fetch("/api/v1/session/persona", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ persona: p }),
    })
      .then((r) => setSignedIn(r.ok ? p : null))
      .catch(() => setSignedIn(null));
    jumpTo(scrollFor(C.rawScale * C.personaScrollTo));
    // Move focus to the reader's first page: screen readers hear it, and the
    // turned-away plate button no longer holds focus.
    firstPage.current?.focus({ preventScroll: true });
  };

  // Keyboard users reach the plate's buttons even while the cover is closed.
  // Only for keyboard focus: a window regaining focus re-fires `focus` too.
  const showPlate = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.matches(":focus-visible")) return;
    const r = raw.current;
    const want = PLATE_RAW[mode.current];
    const visible =
      mode.current === "spread" ? r > 1.15 && r < 1.55 : r > 1.55 && r < 1.65;
    if (!visible) jumpTo(scrollFor(want));
  };

  const [title, text] = library
    ? OWN_CAPTIONS[caption]
    : caption === "first"
      ? FIRST_CAPTION[persona]
      : CAPTIONS[caption];
  const libraryName = library?.name ?? "Central Library";
  /** Turn to the first page; the demo also signs its reader in on the way. */
  const turnToFirst = () => {
    if (!library) return openAs(persona);
    jumpTo(scrollFor(C.rawScale * C.personaScrollTo));
    firstPage.current?.focus({ preventScroll: true });
  };

  return (
    <section
      ref={section}
      className={s.section}
      style={{ height: `${C.sectionVh}vh` }}
      aria-label="Kosha Library: a book that opens as you scroll"
    >
      <div ref={stage} className={s.stage}>
        <div className="skylight" aria-hidden="true" />
        <div ref={wrap} className={s.wrap}>
          <div ref={lift} className={s.lift}>
            <div ref={spread} className={s.spread}>
              <section
                ref={firstPage}
                className={s.rightPage}
                tabIndex={-1}
                aria-label={
                  library
                    ? `Inside ${library.name}`
                    : persona === "ravi"
                      ? "Ravi’s desk today"
                      : "Aisha’s shelf today"
                }
              >
                {library ? (
                  <LibraryFirstPage name={library.name} />
                ) : (
                  <FirstPage
                    persona={persona}
                    ribbon={ribbon}
                    signedIn={signedIn === persona}
                  />
                )}
              </section>

              <div ref={fly} className={s.leaf}>
                <div className={`${s.face} ${s.flyleaf}`}>
                  <div className={s.plate}>
                    <div className={s.exLibris}>Ex libris</div>
                    <KoshaMark
                      size={64}
                      className="mx-auto mt-3 mb-1.5 block"
                    />
                    <div className={s.plateName}>
                      Kosha
                      <small lang="hi">कोश · {libraryName}</small>
                    </div>
                    <p className={s.motto}>
                      This library belongs to everyone who reads in it.
                    </p>
                    {library ? (
                      <div className={s.personas}>
                        <a
                          href="/sign-in"
                          className={`${s.persona} ${s.personaPrimary}`}
                          onFocus={showPlate}
                        >
                          Sign in with your library card
                        </a>
                        <a
                          href="/walk"
                          className={s.persona}
                          onFocus={showPlate}
                        >
                          Walk the shelves
                        </a>
                      </div>
                    ) : (
                      <div className={s.personas}>
                        <button
                          type="button"
                          className={`${s.persona} ${s.personaPrimary}`}
                          onClick={() => openAs("aisha")}
                          onFocus={showPlate}
                        >
                          Open as Aisha · member
                        </button>
                        <button
                          type="button"
                          className={s.persona}
                          onClick={() => openAs("ravi")}
                          onFocus={showPlate}
                        >
                          Run the desk as Ravi · librarian
                        </button>
                      </div>
                    )}
                    <div className={s.hint}>
                      {library
                        ? "or keep scrolling to turn the page"
                        : "demo personas · or keep scrolling to turn the page"}
                    </div>
                  </div>
                  <i
                    className={s.shade}
                    style={{
                      background: `linear-gradient(90deg, rgba(0,0,0,${C.shade.flyleafAlpha}), rgba(0,0,0,0) 70%)`,
                    }}
                  />
                </div>
                <div
                  ref={contents}
                  className={`${s.face} ${s.back} ${s.contents}`}
                >
                  <h3>Contents</h3>
                  <div lang="hi" className={s.contentsHindi}>
                    विषय-सूची
                  </div>
                  <ol className={s.toc}>
                    <li>
                      <button
                        type="button"
                        className={s.tocItem}
                        onClick={turnToFirst}
                      >
                        {library
                          ? "Where everything is kept"
                          : persona === "ravi"
                            ? "The desk today"
                            : "Your shelf today"}
                        <i />
                        <b>1</b>
                      </button>
                    </li>
                    {[
                      "Search and Ask Kosha",
                      "Browse the shelf",
                      "Loans and holds",
                      "Collections",
                      "Privacy centre",
                      "Librarian’s desk",
                    ].map((entry, i) => (
                      <li key={entry} className={s.tocItem}>
                        {entry}
                        <i />
                        <b>{i + 2}</b>
                      </li>
                    ))}
                  </ol>
                  <i
                    className={s.shade}
                    style={{
                      background: `linear-gradient(90deg, rgba(0,0,0,${C.shade.flyleafAlpha}), rgba(0,0,0,0) 70%)`,
                    }}
                  />
                </div>
              </div>

              <div ref={cover} className={s.leaf}>
                <div
                  className={`${s.face} ${s.cover} cloth`}
                  style={{ "--c": "#123F3D" } as CSSProperties}
                >
                  <div className={s.frame} />
                  <KoshaMark variant="gilt" build="session" size={150} />
                  <div className={`${s.coverTitle} gilt`}>Kosha</div>
                  <div lang="hi" className={`${s.coverHindi} gilt`}>
                    कोश
                  </div>
                  <div className={`${s.coverSub} gilt`}>
                    {libraryName.toUpperCase()}
                  </div>
                  <i
                    className={s.shade}
                    style={{
                      background: `linear-gradient(90deg, rgba(0,0,0,${C.shade.coverAlpha}), rgba(0,0,0,0) 70%)`,
                    }}
                  />
                </div>
                <div className={`${s.face} ${s.back} ${s.endpaper}`}>
                  <Endpaper width={500} height={640} seed={11} />
                  <span className={s.tip}>
                    drag to comb · click to drop ink
                  </span>
                  <i
                    className={s.shade}
                    style={{
                      background: `linear-gradient(90deg, rgba(0,0,0,${C.shade.coverAlpha}), rgba(0,0,0,0) 70%)`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
        <p className={s.caption}>
          <b>{title}</b> {text}
        </p>
      </div>
    </section>
  );
}
