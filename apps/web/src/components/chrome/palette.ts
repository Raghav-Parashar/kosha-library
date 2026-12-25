// What the command drawer offers for a typed query: rooms by name, then books, then the librarian.

export interface PaletteItem {
  id: string;
  group: "Rooms" | "Books" | "Librarian";
  label: string;
  detail?: string;
  href: string;
}

const MEMBER_ROOMS: [string, string, string][] = [
  ["Home", "/home", "today reading room"],
  ["My shelf", "/shelf", "loans renew due holds history"],
  ["Collections", "/collections", "display table"],
  ["The stacks", "/walk", "walk shelves aisle"],
  ["Ask Kosha", "/ask", "search librarian enquiry"],
  ["Privacy", "/privacy", "history export delete data"],
];
const STAFF_ROOMS: [string, string, string][] = [
  ["Desk", "/desk", "command centre today"],
  ["Circulation", "/desk/circulation", "check out return issue loan"],
  ["Catalogue drafts", "/desk/drafts", "isbn marc import export"],
  ["Scan", "/desk/scan", "camera isbn phone"],
  ["Holds", "/desk/holds", "pickup shelf collect"],
  ["Fines", "/desk/fines", "waive receipt"],
  ["Members", "/desk/members", "register card"],
  ["Reports", "/desk/reports", "buy next order acquisitions"],
  ["Policies", "/desk/policies", "rules calendar closed holidays"],
  ["Ask Kosha", "/ask", "search librarian enquiry"],
];

/** Rooms whose name or keywords have a word starting with every word typed. All of them for "". */
export function matchRooms(query: string, staff: boolean): PaletteItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (staff ? STAFF_ROOMS : MEMBER_ROOMS)
    .filter(([name, , more]) => {
      const have = `${name} ${more}`.toLowerCase().split(" ");
      return words.every((w) => have.some((h) => h.startsWith(w)));
    })
    .map(([label, href]) => ({ id: href, group: "Rooms", label, href }));
}

export function askItem(query: string): PaletteItem[] {
  const q = query.trim();
  return q
    ? [
        {
          id: "ask",
          group: "Librarian",
          label: `Look up “${q}” at the enquiry desk`,
          href: `/ask?${new URLSearchParams({ q })}`,
        },
      ]
    : [];
}

/** The next highlighted row, wrapping at both ends. */
export function step(at: number, by: 1 | -1, count: number): number {
  return count === 0 ? -1 : (at + by + count) % count;
}
