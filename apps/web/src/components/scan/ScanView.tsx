"use client";

import type { CheckedSubject, DraftFields } from "@kosha/core";
import Link from "next/link";
import {
  type CSSProperties,
  type FormEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { bookHref } from "@/components/book/href";
import { ListField } from "@/components/drafts/ListField";
import { SubjectNotes } from "@/components/drafts/SubjectNotes";
import { LOOKED_UP, mainEntry, post } from "@/components/drafts/shared";
import { Stamp } from "@/components/paper/Stamp";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import type { DraftsData } from "@/server/drafts";
import { CAMERA_PROBLEM } from "./camera";
import { booklandIsbn } from "./isbn";
import { useBarcodeCamera } from "./useBarcodeCamera";

type Draft = DraftsData["drafts"][number];
type Filed = {
  workId: string;
  title: string;
  copies: { accessionNo: string; shelf: string }[];
  subjects: CheckedSubject[];
};

const ISBN_FORMATS = ["ean_13"];
const pickIsbn = (codes: string[]) =>
  codes.map(booklandIsbn).find((c) => c !== null) ?? null;
const E = MOTION.enter;
const I = MOTION.interactions;

/**
 * Scan to catalogue (DESIGN.md §4, "In the stacks"): a phone in the stacks. The camera looks
 * through a marigold frame; when an ISBN barcode locks, Kosha drafts the record from Open Library
 * and a catalogue card slides up as a sheet, its estimated fields dotted and tagged "check".
 * "Approve and add" files it (the same API as the catalogue room) and the sheet goes back down for
 * the next book. A USB scanner or the keyboard works too. Staff only.
 */
export function ScanView({ data }: { data: DraftsData }) {
  const [queue, setQueue] = useState<Draft[]>(data.drafts);
  const [sheet, setSheet] = useState<Draft | null>(data.drafts[0] ?? null);
  const [locked, setLocked] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [filed, setFiled] = useState<Filed | null>(null);
  const [said, setSaid] = useState("");
  const [shelf, setShelf] = useState("");
  const [entered, setEntered] = useState(false);

  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLElement>(null);
  const typed = useRef<HTMLInputElement>(null);

  const {
    camera,
    start,
    stop: stopCamera,
  } = useBarcodeCamera({
    video,
    formats: ISBN_FORMATS,
    pick: pickIsbn,
    paused: drafting || sheet !== null,
    onRead: (isbn) => {
      setLocked(isbn);
      flash(frame.current);
      void draft(isbn);
    },
  });

  // Enter: the scan line sweeps three times; a draft already waiting slides up after it.
  useEffect(() => {
    setEntered(true);
    if (prefersReducedMotion()) return;
    line.current?.animate([{ top: "0%" }, { top: "100%" }], {
      duration: E.scanv.duration,
      iterations: E.scanv.iterations,
      direction: "alternate",
      easing: E.scanv.ease,
    });
  }, []);

  // While the camera is looking, the line keeps sweeping (the entrance's motion, held).
  useEffect(() => {
    if (camera !== "live" || sheet || drafting || prefersReducedMotion())
      return;
    const a = line.current?.animate([{ top: "0%" }, { top: "100%" }], {
      duration: E.scanv.duration,
      iterations: Number.POSITIVE_INFINITY,
      direction: "alternate",
      easing: E.scanv.ease,
    });
    return () => a?.cancel();
  }, [camera, sheet, drafting]);

  async function draft(isbn: string) {
    setDrafting(true);
    setProblem(null);
    setFiled(null);
    setSaid(`ISBN ${isbn} read. Drafting the record.`);
    const r = await post<Draft>("/api/v1/catalog/drafts", crypto.randomUUID(), {
      isbn,
    });
    setDrafting(false);
    if (!r.ok) {
      setProblem(r.error);
      setSaid(r.error);
      setLocked(null);
      return;
    }
    setQueue((q) => [r.body, ...q.filter((d) => d.id !== r.body.id)]);
    setSheet(r.body);
    setSaid(
      r.body.source === "manual"
        ? "No catalogue we asked knew that ISBN. Fill the card in by hand."
        : `Draft ready: ${r.body.fields.title}. Check the dotted fields, then approve and add.`,
    );
  }

  async function startCamera() {
    setProblem(null);
    if (await start()) setSaid("Camera on. Hold the barcode inside the frame.");
  }

  function typedScan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = typed.current?.value.trim() ?? "";
    if (!raw || drafting) return;
    // The server accepts ISBN-10 too and checks it; locally only show the 13-digit form when valid.
    setLocked(booklandIsbn(raw) ?? raw);
    if (typed.current) typed.current.value = "";
    void draft(raw);
  }

  function closeSheet(next: Filed | null, message: string) {
    const gone = sheet?.id;
    const rest = queue.filter((d) => d.id !== gone);
    setQueue(rest);
    setSheet(null);
    setLocked(null);
    setFiled(next);
    setSaid(message);
    // Keyboard users go back to where the next ISBN comes from.
    requestAnimationFrame(() => {
      if (camera !== "live") typed.current?.focus();
    });
  }

  const status = drafting
    ? `${locked ?? ""} ✓ · drafting…`
    : locked
      ? `${locked} ✓`
      : camera === "live"
        ? "Hold the barcode inside the frame"
        : camera === "starting"
          ? "Opening the camera…"
          : "Start the camera, or type the ISBN";
  const cameraProblem =
    camera !== "off" && camera !== "starting" && camera !== "live"
      ? CAMERA_PROBLEM[camera]
      : null;
  const waiting = queue.filter((d) => d.id !== sheet?.id).length;

  return (
    <div className="pscan">
      <aside className="pscan-aside">
        <h1 className="pscan-title">Scan to catalogue</h1>
        <p>
          A phone in the stacks: point it at a book’s barcode and the record is
          drafted from an open catalogue. Dotted fields are Kosha’s estimates;
          check them, say which shelf, and add it.
        </p>
        <p>
          At the desk, the same drafts wait in{" "}
          <Link href="/desk/drafts">Catalogue drafts</Link>.
        </p>
      </aside>

      <div className="pscan-device">
        <section className="pscan-camera" aria-label="Camera">
          <video
            ref={video}
            className="pscan-video"
            data-live={camera === "live" || undefined}
            muted
            playsInline
            aria-label="Camera view"
          />
          <div ref={frame} className="pscan-frame">
            {camera !== "live" && (
              <div className="pscan-bars" aria-hidden="true" />
            )}
            <i ref={line} className="pscan-line" aria-hidden="true" />
          </div>
          <p className="pscan-status" data-locked={locked ? true : undefined}>
            {status}
          </p>
        </section>

        <div className="pscan-controls" inert={sheet !== null}>
          {camera === "live" ? (
            <button
              type="button"
              className="pscan-btn"
              data-tone="quiet"
              onClick={stopCamera}
            >
              Stop the camera
            </button>
          ) : (
            <button
              type="button"
              className="pscan-btn"
              data-tone="marigold"
              aria-disabled={camera === "starting" || undefined}
              onClick={() => void startCamera()}
            >
              {camera === "starting" ? "Opening the camera…" : "Start camera"}
            </button>
          )}
          {cameraProblem && (
            <p role="alert" className="pscan-problem">
              {cameraProblem}
            </p>
          )}
          <form className="pscan-typed" onSubmit={typedScan}>
            <label htmlFor="pscan-isbn">Or type the ISBN</label>
            <div>
              <input
                ref={typed}
                id="pscan-isbn"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="go"
                placeholder="978…"
              />
              <button
                type="submit"
                className="pscan-btn"
                data-tone="teal"
                aria-disabled={drafting || undefined}
              >
                Draft
              </button>
            </div>
          </form>
          {problem && (
            <p role="alert" className="pscan-problem">
              {problem}
            </p>
          )}
          {data.tryIsbns.length > 0 && (
            <p className="pscan-try">
              Asked for, not held:{" "}
              {data.tryIsbns.map((t) => (
                <code key={t.isbn} title={t.title}>
                  {t.isbn}
                </code>
              ))}
            </p>
          )}
          {filed && (
            <output className="pscan-filed">
              Added <Link href={bookHref(filed.workId)}>{filed.title}</Link>:{" "}
              {filed.copies.map((c) => c.accessionNo).join(", ")} on{" "}
              {filed.copies[0]?.shelf}.
              <SubjectNotes subjects={filed.subjects} />
            </output>
          )}
          {waiting > 0 && !sheet && (
            <button
              type="button"
              className="pscan-waiting"
              onClick={() => setSheet(queue[0] ?? null)}
            >
              {waiting} {waiting === 1 ? "draft" : "drafts"} waiting · open the
              newest
            </button>
          )}
        </div>

        {sheet && entered && (
          <ScanSheet
            key={sheet.id}
            draft={sheet}
            delay={
              sheet.id === data.drafts[0]?.id && !filed ? E.sheet.delay : 0
            }
            shelf={shelf}
            onShelf={setShelf}
            onFiled={(f) =>
              closeSheet(
                f,
                `${f.title} added: ${f.copies.length} ${f.copies.length === 1 ? "copy" : "copies"} on ${f.copies[0]?.shelf}.`,
              )
            }
            onAside={() => closeSheet(null, "Draft set aside.")}
            onLater={() => {
              setSheet(null);
              setLocked(null);
              setSaid("Draft kept for later.");
            }}
          />
        )}
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      </div>
    </div>
  );
}

/** A marigold flash on the frame when a barcode locks (the desk's scan flash). */
function flash(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return;
  el.animate(
    [{ backgroundColor: I.scanBeam.flash }, { backgroundColor: "transparent" }],
    { duration: I.scanBeam.flashMs, easing: "ease-out" },
  );
}

/**
 * The draft as a sheet over the lower half of the screen. Drag its handle up for the whole record
 * and the fields to correct, down to put it away; the handle is also a button.
 */
function ScanSheet({
  draft,
  delay,
  shelf,
  onShelf,
  onFiled,
  onAside,
  onLater,
}: {
  draft: Draft;
  delay: number;
  shelf: string;
  onShelf: (s: string) => void;
  onFiled: (f: Filed) => void;
  onAside: () => void;
  onLater: () => void;
}) {
  const [f, setF] = useState<DraftFields>(draft.fields);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [copies, setCopies] = useState(1);
  const [open, setOpen] = useState(draft.source === "manual");
  const [state, setState] = useState<"edit" | "working" | "stamped">("edit");
  const [alert, setAlert] = useState<string | null>(null);
  const el = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; dy: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const shelfInput = useRef<HTMLInputElement>(null);

  // Enter: the sheet slides up out of the bottom of the screen.
  useEffect(() => {
    if (prefersReducedMotion()) return;
    el.current?.animate(
      [{ transform: "translateY(100%)" }, { transform: "none" }],
      {
        delay,
        duration: E.sheet.duration,
        easing: E.sheet.ease,
        fill: "backwards",
      },
    );
  }, [delay]);

  const estimated = (k: keyof DraftFields) =>
    draft.estimated.includes(k) && !checked.has(k);
  const set = <K extends keyof DraftFields>(k: K, v: DraftFields[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setChecked((c) => new Set(c).add(k));
  };

  function onDown(e: PointerEvent<HTMLButtonElement>) {
    drag.current = { y: e.clientY, dy: 0, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onMove(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || !el.current) return;
    d.dy = e.clientY - d.y;
    if (Math.abs(d.dy) > 4) d.moved = true;
    el.current.style.translate = `0 ${Math.max(open ? 0 : -9999, d.dy)}px`;
  }
  function onUp() {
    const d = drag.current;
    drag.current = null;
    if (!d || !el.current) return;
    el.current.style.translate = "";
    dragged.current = d.moved;
    if (!d.moved) return; // a tap: the click handler toggles
    const snap = I.sheetDrag.snapPx;
    if (d.dy < -snap) setOpen(true);
    else if (d.dy > snap) {
      if (open) setOpen(false);
      else void slideAway().then(onLater);
    }
  }

  async function slideAway() {
    if (!el.current || prefersReducedMotion()) return;
    await el.current
      .animate([{ transform: "none" }, { transform: "translateY(100%)" }], {
        duration: I.sheetAway.duration,
        easing: I.sheetAway.ease,
        fill: "forwards",
      })
      .finished.catch(() => undefined);
  }

  async function approve() {
    if (state !== "edit") return;
    if (!f.title.trim()) {
      setOpen(true);
      return setAlert("Give the card a title first.");
    }
    if (!shelf.trim()) {
      setAlert("Say which shelf the copies go on.");
      shelfInput.current?.focus();
      return;
    }
    setState("working");
    setAlert(null);
    const r = await post<{
      workId: string;
      copies: { accessionNo: string; shelf: string }[];
      subjects: CheckedSubject[];
    }>(`/api/v1/catalog/drafts/${draft.id}/file`, `file-${draft.id}`, {
      fields: {
        title: f.title,
        subtitle: f.subtitle,
        authors: f.authors,
        publisher: f.publisher,
        year: f.year,
        pages: f.pages,
        subjects: f.subjects,
        callNumberClass: f.callNumberClass,
        callNumberCutter: f.callNumberCutter,
      },
      copies,
      shelf: shelf.trim(),
    });
    if (!r.ok) {
      setAlert(r.error);
      setState("edit");
      return;
    }
    // Stamp FILED, then at +700 ms the sheet goes down (MOTION.interactions.sheetAway).
    setState("stamped");
    if (!prefersReducedMotion())
      await new Promise((res) => setTimeout(res, I.sheetAway.delay));
    await slideAway();
    onFiled({ ...r.body, title: f.title });
  }

  async function aside() {
    if (state !== "edit") return;
    setState("working");
    const r = await post(
      `/api/v1/catalog/drafts/${draft.id}/discard`,
      `discard-${draft.id}`,
    );
    if (!r.ok) {
      setAlert(r.error);
      setState("edit");
      return;
    }
    await slideAway();
    onAside();
  }

  const head = LOOKED_UP[draft.source]
    ? `Draft ready${draft.lookupMs !== null ? ` · ${(draft.lookupMs / 1000).toFixed(1)} s` : ""} · ${LOOKED_UP[draft.source]}`
    : draft.source === "marc"
      ? "Draft ready · MARC import"
      : "Nothing found · fill in by hand";
  return (
    <section
      ref={el}
      className="pscan-sheet"
      data-open={open || undefined}
      aria-label={`Draft: ${f.title || `ISBN ${draft.isbn13}`}`}
    >
      <button
        type="button"
        className="pscan-handle"
        aria-expanded={open}
        aria-label={open ? "Show less of the record" : "Show the whole record"}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onClick={() => {
          if (dragged.current) dragged.current = false;
          else setOpen((o) => !o);
        }}
      >
        <span aria-hidden="true" />
      </button>
      <div
        className="ruled pscan-card"
        style={
          {
            "--L": "24px",
            "--rc": "rgba(44,74,122,.2)",
          } as CSSProperties
        }
      >
        <div
          className="pscan-head"
          data-manual={draft.source === "manual" || undefined}
        >
          {head}
        </div>
        <div aria-hidden="true">&nbsp;</div>
        <div className="pscan-book">{f.title || "Untitled"}</div>
        <div>
          {[mainEntry(f.authors[0]) || "Author unknown", f.year]
            .filter(Boolean)
            .join(" · ")}
        </div>
        <div>
          {f.callNumberClass || f.callNumberCutter ? (
            <>
              <span
                className={estimated("callNumberClass") ? "check" : undefined}
              >
                {f.callNumberClass || "—"}
              </span>{" "}
              <span
                className={estimated("callNumberCutter") ? "check" : undefined}
              >
                {f.callNumberCutter || "—"}
              </span>
            </>
          ) : (
            <span className="pscan-missing">no call number yet</span>
          )}
        </div>
        <div className="pscan-isbn">ISBN {draft.isbn13}</div>
        {open &&
          f.subjects.slice(0, 3).map((s, i) => (
            <div key={s}>
              {i + 1}. {s}
            </div>
          ))}
        {state === "stamped" && (
          <div className="pscan-stamp">
            <Stamp land rotate={MOTION.stamp.rotate.default}>
              FILED
            </Stamp>
          </div>
        )}
      </div>

      <form
        className="pscan-form"
        onSubmit={(e) => {
          e.preventDefault();
          void approve();
        }}
      >
        <fieldset disabled={state !== "edit"}>
          <legend className="sr-only">Shelve and correct the record</legend>
          <div className="pscan-row">
            <label>
              Shelf
              <input
                ref={shelfInput}
                value={shelf}
                onChange={(e) => onShelf(e.target.value)}
                placeholder="e.g. F-3"
                autoComplete="off"
                required
              />
            </label>
            <label className="pscan-copies">
              Copies
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={20}
                value={copies}
                onChange={(e) =>
                  setCopies(
                    Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                  )
                }
              />
            </label>
          </div>
          {open && (
            <>
              <label>
                Title
                <input
                  value={f.title}
                  onChange={(e) => set("title", e.target.value)}
                  required
                />
              </label>
              <ListField
                label={
                  <>
                    Authors <small>separate with commas</small>
                  </>
                }
                values={f.authors}
                separator=","
                max={6}
                onChange={(v) => set("authors", v)}
              />
              <ListField
                label={
                  <>
                    Subjects <small>separate with semicolons</small>
                  </>
                }
                values={f.subjects}
                separator=";"
                max={8}
                onChange={(v) => set("subjects", v)}
              />
              <div className="pscan-row">
                <label>
                  Class{" "}
                  {estimated("callNumberClass") && (
                    <small className="check">estimate</small>
                  )}
                  <input
                    value={f.callNumberClass ?? ""}
                    onChange={(e) =>
                      set("callNumberClass", e.target.value || null)
                    }
                  />
                </label>
                <label>
                  Cutter{" "}
                  {estimated("callNumberCutter") && (
                    <small className="check">estimate</small>
                  )}
                  <input
                    value={f.callNumberCutter ?? ""}
                    onChange={(e) =>
                      set("callNumberCutter", e.target.value || null)
                    }
                  />
                </label>
              </div>
              <label>
                Year
                <input
                  inputMode="numeric"
                  value={f.year ?? ""}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    set("year", Number.isFinite(n) ? n : null);
                  }}
                />
              </label>
            </>
          )}
          {alert && (
            <p role="alert" className="pscan-problem" data-on="paper">
              {alert}
            </p>
          )}
          <button type="submit" className="pscan-btn" data-tone="teal">
            {state === "working" ? "Adding…" : "Approve and add"}
          </button>
          <div className="pscan-quiet">
            <button
              type="button"
              onClick={() => void slideAway().then(onLater)}
            >
              Later
            </button>
            <button type="button" onClick={() => void aside()}>
              Set aside
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
