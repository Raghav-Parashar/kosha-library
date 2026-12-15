// Links into the Book page, and the handoff from the spine (or card) that opened it to the dialog:
// the dialog flies a ghost from the opener's rect and gives focus back to it on close.

export function bookHref(workId: string): string {
  return `/book/${encodeURIComponent(workId)}`;
}

interface Opener {
  el: HTMLElement;
  rect: DOMRect;
  at: number;
}

let opener: Opener | null = null;

/** Call on click of anything that opens a book. */
export function rememberOpener(el: HTMLElement): void {
  opener = { el, rect: el.getBoundingClientRect(), at: performance.now() };
}

/** A ghost only makes sense straight after the click; an old opener belongs to another visit. */
const FRESH_MS = 2000;

/** The opener of the book being opened now, if it was remembered just now. */
export function freshOpener(): Opener | null {
  if (!opener || performance.now() - opener.at > FRESH_MS) return null;
  return opener;
}
