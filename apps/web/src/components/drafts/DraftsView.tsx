"use client";

import type { CheckedSubject, DraftFields } from "@kosha/core";
import Link from "next/link";
import {
  type CSSProperties,
  type FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { bookHref } from "@/components/book/href";
import { SUITS } from "@/components/books/ageBands";
import { Stamp } from "@/components/paper/Stamp";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { useRuledAlign } from "@/design/ruled";
import type { DraftsData } from "@/server/drafts";
import { ListField } from "./ListField";
import { MarcFiles } from "./MarcFiles";
import { SubjectNotes } from "./SubjectNotes";
import { LOOKED_UP, mainEntry, post } from "./shared";

type Draft = DraftsData["drafts"][number];
type Filed = {
  workId: string;
  copies: { accessionNo: string; shelf: string }[];
  subjects: CheckedSubject[];
  title: string;
};

/** The drawer a card files into: the Dewey hundreds of its class, e.g. "800–899". */
function drawerFor(cls: string | null): string {
  const n = Number.parseInt(cls ?? "", 10);
  if (!Number.isFinite(n)) return "unsorted";
  const lo = Math.floor(n / 100) * 100;
  return `${String(lo).padStart(3, "0")}–${String(lo + 99).padStart(3, "0")}`;
}

/**
 * Catalogue drafts (DESIGN.md §4, "The catalogue room"): scan an ISBN and the record arrives as a
 * catalogue card with the red head line, typing itself; fields Kosha estimated are dotted and tagged
 * "check". The librarian corrects what's needed and approves: the card is stamped FILED and drops
 * into its drawer, and the copies are on the shelf. Staff only.
 */
export function DraftsView({ data }: { data: DraftsData }) {
  const [drafts, setDrafts] = useState<Draft[]>(data.drafts);
  const [at, setAt] = useState<string | null>(data.drafts[0]?.id ?? null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [filed, setFiled] = useState<Filed | null>(null);
  const [said, setSaid] = useState("");
  const isbn = useRef<HTMLInputElement>(null);
  const current = drafts.find((d) => d.id === at) ?? null;
  // False for the first render, which must match what the server sent.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => setLoaded(true), []);

  async function scan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = isbn.current?.value.trim() ?? "";
    if (!value || scanning) return;
    setScanning(true);
    setScanError(null);
    setFiled(null);
    const r = await post<Draft>("/api/v1/catalog/drafts", crypto.randomUUID(), {
      isbn: value,
    });
    setScanning(false);
    if (!r.ok) {
      setScanError(r.error);
      setSaid(r.error);
      return;
    }
    setDrafts((all) => [r.body, ...all.filter((d) => d.id !== r.body.id)]);
    setAt(r.body.id);
    if (isbn.current) isbn.current.value = "";
    setSaid(
      r.body.source === "manual"
        ? "No catalogue we asked knew that ISBN. Fill the card in by hand."
        : `Draft ready: ${r.body.fields.title}. Check the dotted fields, then approve.`,
    );
  }

  return (
    <div className="drafts">
      <div className="drafts-side">
        <h1 className="drafts-title">Catalogue drafts</h1>
        <p className="drafts-lede">
          Scan an ISBN: the record is drafted from an open catalogue. Dotted
          fields are Kosha’s estimates; check them before filing.
        </p>
        <form className="drafts-scan" onSubmit={(e) => void scan(e)}>
          <label htmlFor="draft-isbn">ISBN</label>
          <div>
            <input
              ref={isbn}
              id="draft-isbn"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Scan or type an ISBN"
              // biome-ignore lint/a11y/noAutofocus: the room starts at the scanner.
              autoFocus
            />
            <button
              type="submit"
              className="drafts-btn"
              aria-disabled={scanning || undefined}
            >
              {scanning ? "Drafting…" : "Draft"}
            </button>
          </div>
        </form>
        {scanError && (
          <p role="alert" className="drafts-error">
            {scanError}
          </p>
        )}
        {data.tryIsbns.length > 0 && (
          <p className="drafts-try">
            Asked for, not held:{" "}
            {data.tryIsbns.map((t) => (
              <code key={t.isbn} title={t.title}>
                {t.isbn}
              </code>
            ))}
          </p>
        )}
        <MarcFiles
          onDrafts={(made, message) => {
            const ids = new Set(made.map((d) => d.id));
            setDrafts((all) => [...made, ...all.filter((d) => !ids.has(d.id))]);
            if (made[0]) setAt(made[0].id);
            setFiled(null);
            setSaid(message);
          }}
        />
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
        <div className="drafts-count">
          {drafts.length} {drafts.length === 1 ? "draft" : "drafts"} waiting
          {drafts.some((d) => d.estimated.length > 0) &&
            ` · ${drafts.filter((d) => d.estimated.length > 0).length} need checking`}
        </div>
        {drafts.length > 1 && (
          <ul className="drafts-list">
            {drafts.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  aria-current={d.id === at || undefined}
                  onClick={() => {
                    setAt(d.id);
                    setFiled(null);
                  }}
                >
                  {d.fields.title || `ISBN ${d.isbn13}`}
                </button>
              </li>
            ))}
          </ul>
        )}
        {filed && (
          <output className="drafts-filed">
            Filed <Link href={bookHref(filed.workId)}>{filed.title}</Link>:{" "}
            {filed.copies.length}{" "}
            {filed.copies.length === 1 ? "copy" : "copies"} (
            {filed.copies.map((c) => c.accessionNo).join(", ")}) on{" "}
            {filed.copies[0]?.shelf}.
            <SubjectNotes subjects={filed.subjects} />
          </output>
        )}
      </div>

      {current ? (
        <DraftCard
          key={current.id}
          draft={current}
          arrivedLater={loaded}
          onFiled={(f) => {
            setFiled(f);
            setDrafts((all) => all.filter((d) => d.id !== current.id));
            setAt((a) => drafts.find((d) => d.id !== a)?.id ?? null);
            setSaid(`${f.title} filed with ${f.copies.length} copies.`);
          }}
          onDiscarded={() => {
            setDrafts((all) => all.filter((d) => d.id !== current.id));
            setAt(drafts.find((d) => d.id !== current.id)?.id ?? null);
            setSaid("Draft set aside.");
          }}
        />
      ) : (
        <div className="drafts-empty">
          <div className="drawer" aria-hidden="true">
            <span>no drafts</span>
          </div>
          <p>No drafts waiting. Scan an ISBN to start one.</p>
        </div>
      )}
    </div>
  );
}

function DraftCard({
  draft,
  arrivedLater,
  onFiled,
  onDiscarded,
}: {
  draft: Draft;
  /** Drafted on this page; false for one already waiting when the page was sent. */
  arrivedLater: boolean;
  onFiled: (f: Filed) => void;
  onDiscarded: () => void;
}) {
  const [f, setF] = useState<DraftFields>(draft.fields);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [copies, setCopies] = useState(1);
  const [shelf, setShelf] = useState("");
  const [state, setState] = useState<"edit" | "working" | "stamped">("edit");
  const [alert, setAlert] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useRuledAlign(card);

  const estimated = (k: keyof DraftFields) =>
    draft.estimated.includes(k) && !checked.has(k);
  const set = <K extends keyof DraftFields>(k: K, v: DraftFields[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setChecked((c) => new Set(c).add(k));
  };

  // Enter: the main entry and title type themselves onto the card (a count in state, so React
  // keeps owning the text; edits during the typing just show in full).
  // A card sent with the page starts untyped on the server and in the browser alike, so the two
  // agree; one that prefers no motion is then shown whole.
  const [typedN, setTypedN] = useState(() =>
    arrivedLater && prefersReducedMotion() ? Number.POSITIVE_INFINITY : 0,
  );
  useEffect(() => {
    if (prefersReducedMotion()) setTypedN(Number.POSITIVE_INFINITY);
  }, []);
  const typing = typedN !== Number.POSITIVE_INFINITY;
  useEffect(() => {
    if (!typing) return;
    const t = setInterval(
      () => setTypedN((n) => (n > 400 ? Number.POSITIVE_INFINITY : n + 1)),
      MOTION.enter.type.msPerChar,
    );
    return () => clearInterval(t);
  }, [typing]);
  const edited = checked.size > 0;
  const typedOut = (text: string, offset: number) =>
    edited ? text : text.slice(0, Math.max(0, typedN - offset));

  async function approve() {
    if (state !== "edit") return;
    if (!f.title.trim()) return setAlert("Give the card a title first.");
    if (!shelf.trim()) return setAlert("Say which shelf the copies go on.");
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
        ageBand: f.ageBand ?? null,
      },
      copies,
      shelf: shelf.trim(),
    });
    if (!r.ok) {
      setAlert(r.error);
      setState("edit");
      return;
    }
    setState("stamped");
    const M = MOTION.interactions.fileCard;
    if (card.current && !prefersReducedMotion()) {
      await new Promise((res) => setTimeout(res, M.delay));
      await card.current
        .animate(
          [
            { transform: "none", opacity: 1 },
            {
              transform: `translate(${M.x}px, ${M.y}px) scale(${M.scale})`,
              opacity: 0,
            },
          ],
          { duration: M.duration, easing: M.ease, fill: "forwards" },
        )
        .finished.catch(() => undefined);
    }
    onFiled({ ...r.body, title: f.title });
  }

  async function discard() {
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
    onDiscarded();
  }

  const authorsText = f.authors.join(", ");
  return (
    <div className="drafts-work">
      <div className="drafts-stage">
        <div
          ref={card}
          className="ruled catalogue-record"
          style={
            {
              "--L": "24px",
              "--rc": "rgba(44,74,122,.22)",
              lineHeight: "24px",
            } as CSSProperties
          }
        >
          <div data-first className="record-call">
            <span
              className={estimated("callNumberClass") ? "check" : undefined}
            >
              {f.callNumberClass || "—"}
            </span>
            <span
              className={estimated("callNumberCutter") ? "check" : undefined}
            >
              {f.callNumberCutter || "—"}
            </span>
          </div>
          <div aria-hidden="true">&nbsp;</div>
          {(() => {
            const entry = mainEntry(f.authors[0]) || "Author unknown";
            const titleLine = `${f.title || "Untitled"}${f.subtitle ? `: ${f.subtitle}` : ""}${authorsText ? ` / ${authorsText}.` : "."}`;
            return (
              <>
                <div>
                  <span className="sr-only">{entry}</span>
                  <span aria-hidden="true">
                    {typedOut(entry, 0) || "\u00a0"}
                  </span>
                </div>
                <div>
                  <span className="sr-only">{titleLine}</span>
                  <span aria-hidden="true">
                    {typedOut(titleLine, entry.length) || "\u00a0"}
                  </span>
                </div>
              </>
            );
          })()}
          <div>
            {[f.publisher, f.year].filter(Boolean).join(", ") ||
              "Publisher, year"}
            {f.pages ? `. ${f.pages} p.` : ""}
          </div>
          <div>ISBN {draft.isbn13}</div>
          {f.subjects.slice(0, 3).map((s, i) => (
            <div key={s}>
              {i + 1}. {s}
            </div>
          ))}
          <div className="record-foot">
            {LOOKED_UP[draft.source]
              ? `${LOOKED_UP[draft.source]}${draft.lookupMs !== null ? ` · ${(draft.lookupMs / 1000).toFixed(1)} s` : ""}`
              : draft.source === "marc"
                ? "MARC import"
                : "by hand"}
          </div>
          {state === "stamped" && (
            <div className="record-stamp">
              <Stamp land rotate={MOTION.stamp.rotate.default}>
                FILED
              </Stamp>
            </div>
          )}
        </div>
        <div className="drawer" aria-hidden="true">
          <span>{drawerFor(f.callNumberClass)}</span>
        </div>
      </div>

      <form
        className="drafts-form"
        onSubmit={(e) => {
          e.preventDefault();
          void approve();
        }}
      >
        <fieldset disabled={state !== "edit"}>
          <legend className="sr-only">Correct the record</legend>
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
          <div className="drafts-row">
            <label>
              Publisher
              <input
                value={f.publisher ?? ""}
                onChange={(e) => set("publisher", e.target.value || null)}
              />
            </label>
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
          </div>
          <div className="drafts-row">
            <label>
              Class{" "}
              {estimated("callNumberClass") && (
                <small className="check">estimate</small>
              )}
              <input
                value={f.callNumberClass ?? ""}
                onChange={(e) => set("callNumberClass", e.target.value || null)}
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
          <div className="drafts-row">
            <label>
              Copies
              <input
                type="number"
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
            <label>
              Shelf
              <input
                value={shelf}
                onChange={(e) => setShelf(e.target.value)}
                placeholder="e.g. B-6"
                required
              />
            </label>
          </div>
          <label>
            Suits <small>unmarked books are hidden from young readers</small>
            <select
              value={f.ageBand ?? ""}
              onChange={(e) =>
                set(
                  "ageBand",
                  (e.target.value || null) as DraftFields["ageBand"],
                )
              }
            >
              {SUITS.map(([v, text]) => (
                <option key={v} value={v}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <div className="drafts-actions">
            <button type="submit" className="drafts-btn" data-tone="madder">
              Approve and file
            </button>
            <button
              type="button"
              className="drafts-btn"
              data-tone="quiet"
              onClick={() => void discard()}
            >
              Set aside
            </button>
          </div>
        </fieldset>
        {alert && (
          <p role="alert" className="drafts-error">
            {alert}
          </p>
        )}
      </form>
    </div>
  );
}
