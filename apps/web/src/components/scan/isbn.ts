// Client-side ISBN check for the phone scanner (the server checks again with toIsbn13). A book's
// barcode is an EAN-13 in "Bookland": it starts 978 or 979 and its check digit is right. Anything
// else in the frame (a price add-on, a library barcode, a cereal box) is ignored.

/** The ISBN-13 in a scanned EAN-13, or null when it isn't a book's barcode. */
export function booklandIsbn(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, "");
  if (!/^97[89]\d{10}$/.test(s)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 ? 3 : 1);
  return String((10 - (sum % 10)) % 10) === s[12] ? s : null;
}

/**
 * A scanner sees the same barcode many times a second and now and then misreads one. A value
 * locks only when two reads in a row agree.
 */
export function makeLock(): (value: string | null) => string | null {
  let last: string | null = null;
  return (value) => {
    if (value && value === last) return value;
    last = value;
    return null;
  };
}
