// The model names books only as [[work:ID]] tokens; the UI renders them from database rows.
// Tokens whose id no tool returned in the same turn are dropped (spec §7 step 3).

export const WORK_ID = /^(?:OL\d{1,12}W|kosha:[a-z0-9-]{1,100})$/;
const TOKEN = /\[\[work:([^\]\s]{1,120})\]\]/g;
const MAX_PENDING = 140;

export function referencedIds(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const id = m[1] as string;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export function stripUnknownTokens(
  text: string,
  allowed: ReadonlySet<string>,
): string {
  return text
    .replace(TOKEN, (whole, id: string) =>
      WORK_ID.test(id) && allowed.has(id) ? whole : "",
    )
    .replace(/ {2,}/g, " ")
    .replace(/ ([,.;:!?])/g, "$1");
}

/** Filters a text stream: holds back a possible partial token until it is complete. */
export class TokenFilter {
  private buf = "";
  private lastWasSpace = false;

  constructor(private readonly allowed: () => ReadonlySet<string>) {}

  push(delta: string): string {
    this.buf += delta;
    const cut = this.safeCut(this.buf);
    const out = this.buf.slice(0, cut);
    this.buf = this.buf.slice(cut);
    return out ? this.emit(stripUnknownTokens(out, this.allowed())) : "";
  }

  flush(): string {
    const out = stripUnknownTokens(this.buf, this.allowed());
    this.buf = "";
    return this.emit(out);
  }

  /** Collapses a space left by a dropped token onto the space already sent. */
  private emit(out: string): string {
    const text = this.lastWasSpace ? out.replace(/^ +/, "") : out;
    if (text) this.lastWasSpace = text.endsWith(" ");
    return text;
  }

  private safeCut(s: string): number {
    const open = s.lastIndexOf("[[");
    // An unclosed [[ is held back until it closes or grows past MAX_PENDING.
    if (
      open !== -1 &&
      s.indexOf("]]", open) === -1 &&
      s.length - open <= MAX_PENDING
    ) {
      return open;
    }
    // A trailing [ may begin a token in the next chunk, whatever came before it.
    return s.endsWith("[") ? s.length - 1 : s.length;
  }
}
