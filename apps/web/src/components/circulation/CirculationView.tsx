"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { localDate, stampDate } from "@/components/home/format";
import { DateSlip, type SlipEntry } from "@/components/paper/DateSlip";
import { NETWORK_FAILURE } from "@/components/paper/renew";
import { CAMERA_PROBLEM } from "@/components/scan/camera";
import { useBarcodeCamera } from "@/components/scan/useBarcodeCamera";
import { playEnter, prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { PHONE } from "@/design/usePhone";
import type { CirculationData } from "@/server/circulation";

interface Member {
  id: string;
  displayName: string;
  cardNumber: string;
  activeLoans: number;
  overdueLoans: number;
  openHolds: number;
  openFinesPaise: number;
}

interface Copy {
  copyId: string;
  accessionNo: string;
  barcode: string;
  shelf: string;
  title: string;
  loan: { id: string; dueDate: string; isOverdue: boolean } | null;
}

type Slip = {
  heading: string;
  meta: string;
  entries: SlipEntry[];
  notes: string[];
};

type Problem = { detail?: string; title?: string };

const B = MOTION.interactions.scanBeam;

/** Library labels. ISBNs (EAN-13) are left out: every book has one, and it doesn't name a copy. */
const LABEL_FORMATS = ["code_128", "code_39"];
const pickLabel = (codes: string[]) =>
  codes.map((c) => c.trim()).find((c) => c.length > 0) ?? null;

async function getJson<T>(
  url: string,
): Promise<{ ok: true; body: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url);
    const body = (await res.json().catch(() => null)) as (T & Problem) | null;
    if (!res.ok || !body)
      return {
        ok: false,
        error: body?.detail ?? body?.title ?? NETWORK_FAILURE,
      };
    return { ok: true, body };
  } catch {
    return { ok: false, error: NETWORK_FAILURE };
  }
}

async function postJson<T>(
  url: string,
  key: string,
  body?: unknown,
): Promise<{ ok: true; body: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "idempotency-key": key,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json().catch(() => null)) as (T & Problem) | null;
    if (!res.ok || !json)
      return {
        ok: false,
        error: json?.detail ?? json?.title ?? NETWORK_FAILURE,
      };
    return { ok: true, body: json };
  } catch {
    return { ok: false, error: NETWORK_FAILURE };
  }
}

const rupees = (paise: number) => `₹${Math.round(paise / 100)}`;

/** The beam crosses the target; near the end the target flashes marigold (catalogue "Scan"). */
function playScan(target: HTMLElement | null): Promise<void> {
  if (!target || prefersReducedMotion()) return Promise.resolve();
  const beam = target.querySelector<HTMLElement>(".scan-beam");
  beam?.animate(
    [
      { top: "0%", opacity: 1 },
      { top: "100%", opacity: 1 },
      { top: "100%", opacity: 0 },
    ],
    { duration: B.duration, easing: "linear" },
  );
  return new Promise((resolve) =>
    setTimeout(() => {
      target.animate(
        [{ backgroundColor: B.flash }, { backgroundColor: "rgba(0,0,0,.25)" }],
        {
          duration: B.flashMs,
          easing: "ease-out",
        },
      );
      resolve();
    }, B.flashAt),
  );
}

/**
 * The circulation desk (DESIGN.md §4, "The counter"): two scan targets, a member card and then a
 * copy; the result is a date-due slip stamped on the spot. Return mode scans a copy and stamps it
 * back in. Works with a USB scanner (it types and presses Enter) or the keyboard; F2 focuses the
 * card, F3 the copy. On a phone it is "The counter, pocket size": two short rows and one Scan
 * button that opens the camera, reads one code and closes it again.
 */
export function CirculationView({ data }: { data: CirculationData }) {
  const [mode, setMode] = useState<"checkout" | "return">("checkout");
  const [member, setMember] = useState<Member | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const cardInput = useRef<HTMLInputElement>(null);
  const copyInput = useRef<HTMLInputElement>(null);
  const cardTarget = useRef<HTMLDivElement>(null);
  const copyTarget = useRef<HTMLDivElement>(null);
  const sweep = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const today = localDate(data.now, data.timezone);
  const wantsCard = mode === "checkout" && !member;
  const { camera, start, stop } = useBarcodeCamera({
    video,
    formats: LABEL_FORMATS,
    pick: pickLabel,
    paused: busy,
    // One tap, one code: the camera closes as soon as it has read something.
    onRead: (code) => {
      stop();
      void (wantsCard ? readCard(code, true) : readCopy(code, true));
    },
  });
  const cameraOpen = camera === "starting" || camera === "live";

  // Enter: one scan line sweeps the counter; on a phone the rows slide up instead.
  useEffect(() => {
    if (prefersReducedMotion()) return;
    if (matchMedia(PHONE).matches) {
      let d = MOTION.enter.start;
      for (const el of root.current?.querySelectorAll("[data-slide]") ?? []) {
        playEnter(el, "slipup", d);
        d += MOTION.enter.slipup.step;
      }
      return;
    }
    const S = MOTION.enter.sweep;
    sweep.current?.animate(
      [
        { top: "0%", opacity: 1 },
        { top: "100%", opacity: 1 },
      ],
      { duration: S.duration, easing: S.ease, delay: MOTION.enter.start },
    );
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        cardInput.current?.focus();
      } else if (e.key === "F3") {
        e.preventDefault();
        copyInput.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function switchMode(m: "checkout" | "return") {
    stop();
    setMode(m);
    setSlip(null);
    setCopyError(null);
    setMemberError(null);
    requestAnimationFrame(() =>
      (m === "checkout" && !member ? cardInput : copyInput).current?.focus(),
    );
  }

  function scanCard(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void readCard(cardInput.current?.value.trim() ?? "");
  }

  /** `byCamera`: the Scan button keeps the focus, so no on-screen keyboard opens. */
  async function readCard(card: string, byCamera = false) {
    if (!card || busy) return;
    setBusy(true);
    setMemberError(null);
    const [r] = await Promise.all([
      getJson<Member>(`/api/v1/desk/member?card=${encodeURIComponent(card)}`),
      playScan(cardTarget.current),
    ]);
    setBusy(false);
    if (!r.ok) {
      setMember(null);
      setMemberError(r.error);
      setSaid(r.error);
      return;
    }
    setMember(r.body);
    setSlip(null);
    setSaid(`${r.body.displayName}. Scan a copy.`);
    if (cardInput.current) cardInput.current.value = "";
    if (!byCamera) copyInput.current?.focus();
  }

  function scanCopy(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void readCopy(copyInput.current?.value.trim() ?? "");
  }

  async function readCopy(code: string, byCamera = false) {
    if (!code || busy) return;
    if (mode === "checkout" && !member) {
      setCopyError("Scan the member’s card first.");
      cardInput.current?.focus();
      return;
    }
    setBusy(true);
    setCopyError(null);
    const [found] = await Promise.all([
      getJson<Copy>(`/api/v1/desk/copy?barcode=${encodeURIComponent(code)}`),
      playScan(copyTarget.current),
    ]);
    if (!found.ok) {
      setBusy(false);
      setCopyError(found.error);
      setSaid(found.error);
      return;
    }
    const c = found.body;
    if (mode === "checkout" && member) {
      const r = await postJson<{ dueDate: string }>(
        "/api/v1/loans",
        crypto.randomUUID(),
        { barcode: c.barcode, memberId: member.id },
      );
      setBusy(false);
      if (!r.ok) {
        setCopyError(r.error);
        setSaid(r.error);
        return;
      }
      setSlip({
        heading: `DATE DUE · ${c.title.toUpperCase()}`,
        meta: c.accessionNo,
        entries: [
          {
            key: r.body.dueDate,
            stamp: stampDate(r.body.dueDate),
            note: `checked out ${stampDate(today)}`,
            land: true,
            rotate: MOTION.stamp.rotate.default,
          },
        ],
        notes: [],
      });
      setMember({ ...member, activeLoans: member.activeLoans + 1 });
      setSaid(
        `${c.title} lent to ${member.displayName}, due ${stampDate(r.body.dueDate)}.`,
      );
    } else {
      if (!c.loan) {
        setBusy(false);
        setCopyError(`${c.title} (${c.accessionNo}) isn’t on loan.`);
        return;
      }
      const r = await postJson<{
        fine: { amountPaise: number } | null;
        handedToHold: { readyUntil: string } | null;
      }>(`/api/v1/loans/${c.loan.id}/return`, `return-${c.loan.id}`);
      setBusy(false);
      if (!r.ok) {
        setCopyError(r.error);
        setSaid(r.error);
        return;
      }
      const notes = [
        r.body.fine
          ? `Returned late: a fine of ${rupees(r.body.fine.amountPaise)} was added.`
          : null,
        r.body.handedToHold
          ? "Someone is waiting: put it on the hold shelf."
          : `Back to the shelf: ${c.shelf}.`,
      ].filter((n): n is string => n !== null);
      setSlip({
        heading: `RETURNED · ${c.title.toUpperCase()}`,
        meta: c.accessionNo,
        entries: [
          {
            key: `due-${c.loan.dueDate}`,
            stamp: stampDate(c.loan.dueDate),
            note: c.loan.isOverdue ? "was due" : "due",
            land: false,
          },
          {
            key: `in-${today}`,
            stamp: `IN ${stampDate(today)}`,
            land: true,
            rotate: MOTION.stamp.rotate.default,
          },
        ],
        notes,
      });
      setSaid(`${c.title} returned. ${notes.join(" ")}`);
    }
    if (copyInput.current) copyInput.current.value = "";
    if (!byCamera) copyInput.current?.focus();
  }

  function nextMember() {
    setMember(null);
    setSlip(null);
    setCopyError(null);
    // On a phone the card row was folded away; focus it once it is back.
    requestAnimationFrame(() => cardInput.current?.focus());
  }

  return (
    <div ref={root} className="circ">
      <div ref={sweep} className="circ-sweep" aria-hidden="true" />
      <div className="circ-head">
        <h1 className="circ-title">
          <span className="max-sm:hidden">Circulation desk</span>
          <span className="sm:hidden">Desk checkout</span>
        </h1>
        <fieldset className="circ-modes">
          <legend className="sr-only">Desk mode</legend>
          {(["checkout", "return"] as const).map((m) => (
            <label key={m} data-on={mode === m || undefined}>
              <input
                type="radio"
                name="circ-mode"
                value={m}
                checked={mode === m}
                onChange={() => switchMode(m)}
              />
              {m === "checkout" ? "Check out" : "Return"}
            </label>
          ))}
        </fieldset>
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>

      <div className="circ-grid" data-mode={mode}>
        {mode === "checkout" && (
          <div
            ref={cardTarget}
            className="scan-target"
            data-slide
            data-done={member ? true : undefined}
          >
            <i className="scan-beam" aria-hidden="true" />
            <form onSubmit={(e) => scanCard(e)}>
              <label htmlFor="circ-card" className="scan-label">
                1 · Member card <kbd>F2</kbd>
              </label>
              <div className="scan-bars" aria-hidden="true" />
              <input
                ref={cardInput}
                id="circ-card"
                className="scan-input"
                autoComplete="off"
                placeholder="Scan or type a card number"
                // biome-ignore lint/a11y/noAutofocus: the desk starts at the card scanner.
                autoFocus
              />
            </form>
            {member && (
              <div className="scan-result">
                <b>{member.displayName}</b> · {member.cardNumber}
                <span className="circ-tick" aria-hidden="true">
                  {" "}
                  ✓
                </span>
                <span className="scan-standing">
                  {member.activeLoans} on loan · {member.openHolds}{" "}
                  {member.openHolds === 1 ? "hold" : "holds"}
                  {member.overdueLoans > 0 && (
                    <em className="scan-warn">
                      {" "}
                      · {member.overdueLoans} overdue
                    </em>
                  )}
                  {member.openFinesPaise > 0 && (
                    <em className="scan-warn">
                      {" "}
                      · {rupees(member.openFinesPaise)} in fines
                    </em>
                  )}
                </span>
                <button
                  type="button"
                  className="scan-next"
                  onClick={nextMember}
                >
                  Next member
                </button>
              </div>
            )}
            {memberError && (
              <p role="alert" className="scan-error">
                {memberError}
              </p>
            )}
          </div>
        )}

        <div ref={copyTarget} className="scan-target" data-slide>
          <i className="scan-beam" aria-hidden="true" />
          <form onSubmit={(e) => scanCopy(e)}>
            <label htmlFor="circ-copy" className="scan-label">
              {mode === "checkout" ? "2 · Copy" : "Copy coming back"}{" "}
              <kbd>F3</kbd>
            </label>
            <div className="scan-bars" aria-hidden="true" />
            <input
              ref={copyInput}
              id="circ-copy"
              className="scan-input"
              autoComplete="off"
              placeholder="Scan or type a barcode"
              // biome-ignore lint/a11y/noAutofocus: in return mode the desk starts at the copy scanner.
              autoFocus={mode === "return"}
            />
          </form>
          {copyError && (
            <p role="alert" className="scan-error">
              {copyError}
            </p>
          )}
        </div>

        <div className="circ-scan" data-slide>
          <div className="circ-cam" data-open={cameraOpen || undefined}>
            <video ref={video} muted playsInline aria-label="Camera view" />
            <i className="circ-cam-line" aria-hidden="true" />
          </div>
          <button
            type="button"
            className="circ-scan-btn"
            data-open={cameraOpen || undefined}
            onClick={() => (cameraOpen ? stop() : void start())}
          >
            {cameraOpen
              ? "Stop the camera"
              : wantsCard
                ? "Scan the card"
                : "Scan the copy"}
          </button>
          {camera !== "off" && !cameraOpen && (
            <p role="alert" className="scan-error">
              {CAMERA_PROBLEM[camera as keyof typeof CAMERA_PROBLEM]}
            </p>
          )}
        </div>

        <div className="circ-slip" data-slide>
          {slip ? (
            <>
              <DateSlip
                heading={slip.heading}
                meta={slip.meta}
                entries={slip.entries}
                lines={6}
              />
              {slip.notes.map((n) => (
                <p key={n} className="circ-note">
                  {n}
                </p>
              ))}
            </>
          ) : (
            <DateSlip
              heading={mode === "checkout" ? "DATE DUE" : "RETURNED"}
              entries={[]}
              lines={6}
            />
          )}
        </div>
      </div>

      <p className="circ-help">
        Works with a USB scanner or by typing.
        <span className="max-sm:hidden"> Keyboard: F2 member, F3 copy.</span>
      </p>
      {data.demo && (
        <div className="circ-demo">
          <span>Demo cards:</span>
          {data.demo.cards.map((c) => (
            <code key={c.cardNumber} title={c.label}>
              {c.cardNumber}
            </code>
          ))}
          <span>Copies on the shelf:</span>
          {data.demo.barcodes.map((b) => (
            <code key={b.barcode} title={b.title}>
              {b.barcode}
            </code>
          ))}
        </div>
      )}
    </div>
  );
}
