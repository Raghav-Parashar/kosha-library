// Deterministic demo library ("Central Library") for the shared demo (spec §9).
// The same anchor date always produces the same rows and ids, so tests, screenshots and the daily
// reset agree. Dates are computed with the same calendar and fine rules the app uses.
import { createHash } from "node:crypto";
import {
  closedDay,
  copy,
  edition,
  fine,
  hold,
  library,
  loan,
  member,
  notification,
  policy,
  purchaseRequest,
  readingLog,
  searchLog,
  user,
  type work,
} from "@kosha/db";
import { eq } from "drizzle-orm";
import { type Db, inTransaction } from "../context";
import {
  addDays,
  type Calendar,
  dueDateFor,
  endOfLocalDay,
  type LocalDate,
  startOfLocalDay,
} from "../dates";
import { computeFine, type Policy } from "../rules";
import {
  authorMark,
  CATALOGUE,
  type CatalogueEntry,
  shelfFor,
} from "./catalogue";

/** The demo's "today". Loans, holds and fines are dated from it; holidays keep their real dates. */
export const DEMO_ANCHOR: LocalDate = "2026-12-09";
export const DEMO_LIBRARY_SLUG = "central";
export const DEMO_TIMEZONE = "Asia/Kolkata";
export const DEMO_PICKUP_SHELF = "H-2";

export const PERSONAS = {
  aisha: {
    userId: "demo-aisha",
    email: "aisha.s@central-library.example",
    name: "Aisha S.",
    cardNumber: "CL-S-24-0142",
    role: "member",
    memberType: "student",
    historyOptIn: true,
  },
  ravi: {
    userId: "demo-ravi",
    email: "ravi.k@central-library.example",
    name: "Ravi K.",
    cardNumber: "CL-L-0007",
    role: "librarian",
    memberType: "staff",
    historyOptIn: false,
  },
} as const;
export type PersonaKey = keyof typeof PERSONAS;

const POLICIES: Omit<Policy, never>[] = [
  {
    memberType: "student",
    loanDays: 14,
    maxLoans: 4,
    maxRenewals: 2,
    maxHolds: 5,
    finePerDayPaise: 200,
    graceDays: 1,
    fineCapPaise: 10_000,
    maxOpenFinesPaise: 5_000,
    holdShelfDays: 3,
  },
  {
    memberType: "faculty",
    loanDays: 30,
    maxLoans: 10,
    maxRenewals: 3,
    maxHolds: 10,
    finePerDayPaise: 100,
    graceDays: 2,
    fineCapPaise: 5_000,
    maxOpenFinesPaise: 10_000,
    holdShelfDays: 5,
  },
  {
    memberType: "staff",
    loanDays: 21,
    maxLoans: 6,
    maxRenewals: 2,
    maxHolds: 5,
    finePerDayPaise: 100,
    graceDays: 1,
    fineCapPaise: 5_000,
    maxOpenFinesPaise: 5_000,
    holdShelfDays: 3,
  },
];

/** Closed days relative to the default anchor: Christmas, the winter break, New Year, Republic Day. */
/** Holidays that fall on the same date every year. */
const YEARLY_CLOSED: [monthDay: string, reason: string][] = [
  ["01-01", "New Year's Day"],
  ["01-26", "Republic Day"],
  ["08-15", "Independence Day"],
  ["10-02", "Gandhi Jayanti"],
  ["12-25", "Christmas"],
  ["12-26", "Winter break"],
  ["12-27", "Winter break"],
  ["12-28", "Winter break"],
  ["12-29", "Winter break"],
  ["12-30", "Winter break"],
  ["12-31", "Winter break"],
];
/** Festivals that move with the moon: only dates we know, never worked out. */
const MOVING_CLOSED: [LocalDate, string][] = [
  ["2026-11-24", "Guru Nanak Jayanti"],
];

/** Closed days for the years around the anchor. Holidays keep their real dates; only loans move. */
function closedDaysAround(anchor: LocalDate): [LocalDate, string][] {
  const year = Number(anchor.slice(0, 4));
  return [
    ...[year - 1, year, year + 1].flatMap((y) =>
      YEARLY_CLOSED.map(([d, reason]): [LocalDate, string] => [
        `${y}-${d}`,
        reason,
      ]),
    ),
    ...MOVING_CLOSED,
  ].sort(([a], [b]) => a.localeCompare(b));
}

const OTHER_MEMBERS: [name: string, type: "student" | "faculty"][] = [
  ["Arjun M.", "student"],
  ["Priya R.", "student"],
  ["Kabir S.", "student"],
  ["Meera N.", "student"],
  ["Rohan D.", "student"],
  ["Ananya P.", "student"],
  ["Vikram T.", "student"],
  ["Zoya H.", "student"],
  ["Siddharth B.", "student"],
  ["Neha G.", "student"],
  ["Farhan Q.", "student"],
  ["Ishita V.", "student"],
  ["Aditya K.", "student"],
  ["Sana F.", "student"],
  ["Karthik R.", "student"],
  ["Divya L.", "student"],
  ["Manish J.", "student"],
  ["Pooja C.", "student"],
  ["Yash A.", "student"],
  ["Tanvi W.", "student"],
  ["Harpreet S.", "student"],
  ["Lakshmi I.", "student"],
  ["Nikhil O.", "student"],
  ["Riya E.", "student"],
  ["Dev U.", "student"],
  ["Fatima Z.", "student"],
  ["Gaurav Y.", "student"],
  ["Shreya X.", "student"],
  ["Dr. Meenakshi Iyer", "faculty"],
  ["Prof. Sanjay Rao", "faculty"],
  ["Dr. Anil Kapoor", "faculty"],
  ["Prof. Nandini Ghosh", "faculty"],
];

/** Deterministic UUID (v5-shaped) from a name. */
export function stableId(...parts: (string | number)[]): string {
  const h = createHash("sha1")
    .update(["kosha-demo", ...parts].join(":"))
    .digest();
  h[6] = ((h[6] as number) & 0x0f) | 0x50;
  h[8] = ((h[8] as number) & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T,
  };
}

export const workIdFor = (slug: string) => `kosha:${slug}`;

export interface SeedOptions {
  anchor?: LocalDate | undefined;
}

export interface SeedSummary {
  libraryId: string;
  anchor: LocalDate;
  editions: number;
  copies: number;
  members: number;
  activeLoans: number;
  returnedLoans: number;
  holds: number;
  fines: number;
  personas: Record<PersonaKey, { userId: string; memberId: string }>;
}

type CopyRow = typeof copy.$inferInsert & { id: string; editionId: string };
type LoanRow = typeof loan.$inferInsert & { id: string };
type HoldRow = typeof hold.$inferInsert & { id: string };
type FineRow = typeof fine.$inferInsert;

/** Inserts the demo library. Fails if it already exists; use `resetDemo` to rebuild it. */
export async function seedDemo(
  db: Db,
  opts: SeedOptions = {},
): Promise<SeedSummary> {
  const anchor = opts.anchor ?? DEMO_ANCHOR;
  const tz = DEMO_TIMEZONE;
  const day = (offset: number) => addDays(anchor, offset);
  /** An instant `offset` days from the anchor at hh:mm local time. */
  const at = (offset: number, hh: number, mm = 0) =>
    new Date(
      startOfLocalDay(day(offset), tz).getTime() + (hh * 60 + mm) * 60_000,
    );
  const rand = prng(20261209);

  const libraryId = stableId("library", DEMO_LIBRARY_SLUG);
  const closedDays = closedDaysAround(anchor);
  const calendar: Calendar = {
    timeZone: tz,
    closed: new Set(closedDays.map(([d]) => d)),
  };
  const policyOf = (t: Policy["memberType"]) =>
    POLICIES.find((p) => p.memberType === t) as Policy;

  // Members. They joined before the demo's story starts: students in the year on their card.
  const joinedAt = (type: Policy["memberType"], i: number) =>
    startOfLocalDay(
      addDays(type === "student" ? "2024-08-05" : "2022-07-04", i % 12),
      tz,
    );
  const members: (typeof member.$inferInsert & {
    id: string;
    memberType: Policy["memberType"];
  })[] = [];
  const personaIds = {} as SeedSummary["personas"];
  for (const [key, p] of Object.entries(PERSONAS) as [
    PersonaKey,
    (typeof PERSONAS)[PersonaKey],
  ][]) {
    const id = stableId("member", key);
    personaIds[key] = { userId: p.userId, memberId: id };
    members.push({
      id,
      libraryId,
      userId: p.userId,
      displayName: p.name,
      cardNumber: p.cardNumber,
      role: p.role,
      memberType: p.memberType,
      historyOptIn: p.historyOptIn,
      endpaperSeed: key === "aisha" ? 142 : 7,
      demoPersona: key,
      createdAt: joinedAt(p.memberType, key === "aisha" ? 0 : 1),
    });
  }
  OTHER_MEMBERS.forEach(([name, type], i) => {
    members.push({
      id: stableId("member", i),
      libraryId,
      displayName: name,
      cardNumber:
        type === "faculty"
          ? `CL-F-${String(101 + i)}`
          : `CL-S-24-${String(200 + i * 7).padStart(4, "0")}`,
      memberType: type,
      historyOptIn: i % 3 === 0,
      endpaperSeed: 1000 + i,
      createdAt: joinedAt(type, i),
    });
  });
  const aisha = personaIds.aisha.memberId;
  const others = members.filter((m) => !m.demoPersona);
  const otherStudents = others.filter((m) => m.memberType === "student");

  // Editions and copies
  const editions: (typeof edition.$inferInsert & {
    id: string;
    entry: CatalogueEntry;
  })[] = [];
  const copies: CopyRow[] = [];
  const copiesBySlug = new Map<string, CopyRow[]>();
  let accession = 24_001;
  for (const entry of CATALOGUE) {
    const id = stableId("edition", entry.slug);
    editions.push({
      id,
      entry,
      libraryId,
      workId: workIdFor(entry.slug),
      title: entry.title,
      subtitle: entry.subtitle ?? null,
      authors: entry.authors,
      authorLine: entry.authors.join(", "),
      subjects: entry.subjects,
      language: entry.language,
      publisher: entry.publisher,
      year: entry.year,
      callNumberClass: entry.ddc,
      callNumberCutter: authorMark(entry.authors),
      ageBand: entry.ageBand,
      source: "demo-seed",
    });
    const list: CopyRow[] = [];
    for (let n = 1; n <= entry.copies; n++) {
      const accessionNo = String(accession++);
      list.push({
        id: stableId("copy", entry.slug, n),
        libraryId,
        editionId: id,
        accessionNo,
        barcode: `KL${accessionNo}`,
        shelf: shelfFor(entry.ddc),
        status: "available",
      });
    }
    copies.push(...list);
    copiesBySlug.set(entry.slug, list);
  }
  const copiesOf = (slug: string) => copiesBySlug.get(slug) ?? [];
  const slugOf = new Map(editions.map((e) => [e.id, e.entry.slug]));
  const editionOf = (slug: string) => stableId("edition", slug);

  const loans: LoanRow[] = [];
  const holds: HoldRow[] = [];
  const fines: FineRow[] = [];
  const readings: (typeof readingLog.$inferInsert)[] = [];
  const notes: (typeof notification.$inferInsert)[] = [];
  const activeByMember = new Map<string, number>();
  /** Day offset from which each copy is busy (its current loan or hold), so history ends before it. */
  const busyFrom = new Map<string, number>();
  let n = 0;

  const memberById = new Map(members.map((m) => [m.id, m]));
  const lend = (
    c: CopyRow,
    memberId: string,
    issuedOffset: number,
    hh: number,
    mm = 0,
  ) => {
    const m = memberById.get(memberId);
    if (!m) throw new Error("unknown member");
    const issued = day(issuedOffset);
    const due = dueDateFor(calendar, issued, policyOf(m.memberType).loanDays);
    const row: LoanRow = {
      id: stableId("loan", "active", c.id),
      libraryId,
      copyId: c.id,
      memberId,
      issuedAt: at(issuedOffset, hh, mm),
      dueAt: endOfLocalDay(due, tz),
      issuedBy: personaIds.ravi.memberId,
    };
    loans.push(row);
    c.status = "on_loan";
    busyFrom.set(c.id, issuedOffset);
    activeByMember.set(memberId, (activeByMember.get(memberId) ?? 0) + 1);
    return row;
  };
  const placeHold = (
    slug: string,
    memberId: string,
    createdOffset: number,
    hh: number,
  ) => {
    const row: HoldRow = {
      id: stableId("hold", slug, memberId),
      libraryId,
      memberId,
      editionId: editionOf(slug),
      status: "waiting",
      createdAt: at(createdOffset, hh, (n++ * 7) % 60),
    };
    holds.push(row);
    return row;
  };
  const makeReady = (
    h: HoldRow,
    c: CopyRow,
    readyOffset: number,
    hh: number,
  ) => {
    const m = memberById.get(h.memberId);
    if (!m) throw new Error("unknown member");
    const readyAt = at(readyOffset, hh);
    const readyUntil = endOfLocalDay(
      dueDateFor(
        calendar,
        day(readyOffset),
        policyOf(m.memberType).holdShelfDays,
      ),
      tz,
    );
    Object.assign(h, {
      status: "ready",
      copyId: c.id,
      readyAt,
      readyUntil,
      pickupShelf: DEMO_PICKUP_SHELF,
    });
    c.status = "on_hold_shelf";
    busyFrom.set(c.id, readyOffset);
    notes.push({
      libraryId,
      memberId: h.memberId,
      kind: "hold_ready",
      payload: {
        holdId: h.id,
        editionId: h.editionId,
        readyUntil: readyUntil.toISOString(),
        pickupShelf: DEMO_PICKUP_SHELF,
      },
      createdAt: readyAt,
    });
  };

  // ---- The demo story (spec §9 and the step-4 brief) ----
  // Aisha: Godaan due 10 Dec and Clean Code due 13 Dec.
  lend(copiesOf("godaan")[0] as CopyRow, aisha, -13, 11, 20);
  lend(copiesOf("clean-code")[0] as CopyRow, aisha, -10, 16, 5);
  // The Wild Robot went to Aisha's hold this morning: pickup shelf H-2 until 12 Dec.
  const robot = copiesOf("the-wild-robot")[0] as CopyRow;
  makeReady(placeHold("the-wild-robot", aisha, -18, 14), robot, 0, 9);
  // Klara and the Sun: both copies out, three people waiting.
  const klaraBorrowers = [otherStudents[0], otherStudents[1]];
  for (const [i, c] of copiesOf("klara-and-the-sun").entries()) {
    lend(c, klaraBorrowers[i]?.id as string, i === 0 ? -8 : -3, 12);
  }
  for (const [i, m] of otherStudents.slice(2, 5).entries()) {
    placeHold("klara-and-the-sun", m.id, -7 + i * 2, 10 + i);
  }
  // Atomic Habits: 14 holds on 2 copies.
  const habitsBorrowers = [otherStudents[5], others[others.length - 1]];
  for (const [i, c] of copiesOf("atomic-habits").entries()) {
    lend(c, habitsBorrowers[i]?.id as string, i === 0 ? -11 : -6, 15);
  }
  const habitsQueue = others
    .filter((m) => !habitsBorrowers.includes(m))
    .slice(0, 14);
  for (const [i, m] of habitsQueue.entries()) {
    placeHold("atomic-habits", m.id, -30 + i * 2, 9 + (i % 8));
  }
  // The Psychology of Money: both copies out, four waiting.
  for (const [i, c] of copiesOf("psychology-of-money").entries()) {
    lend(c, otherStudents[10 + i]?.id as string, -9 + i * 4, 13);
  }
  for (const [i, m] of otherStudents.slice(14, 18).entries()) {
    placeHold("psychology-of-money", m.id, -6 + i, 11);
  }
  // Two ready holds for others, and one left uncollected past its date (lazy expiry clears it on read).
  const readyCases: [slug: string, who: number, readyOffset: number][] = [
    ["sapiens", 20, -2],
    ["the-alchemist", 21, -1],
    ["nineteen-eighty-four", 22, -5],
  ];
  for (const [slug, who, readyOffset] of readyCases) {
    const m = otherStudents[who];
    const c = copiesOf(slug)[0];
    if (m && c)
      makeReady(placeHold(slug, m.id, readyOffset - 6, 12), c, readyOffset, 10);
  }

  // Aisha's own history (she opted in to reading history). Those copies are kept out of the random loans.
  const aishaHistory: [slug: string, issued: number, returned: number][] = [
    ["malgudi-days", -75, -62],
    ["swami-and-friends", -60, -50],
    ["the-guide", -48, -36],
    ["five-point-someone", -34, -24],
    ["wings-of-fire", -22, -15],
  ];
  const reserved = new Set<string>();
  for (const [slug, issuedOffset, returnedOffset] of aishaHistory) {
    const list = copiesOf(slug);
    const c = list[list.length - 1] as CopyRow;
    reserved.add(c.id);
    // Generated history on this copy stops before Aisha borrowed it.
    busyFrom.set(c.id, issuedOffset);
    const row: LoanRow = {
      id: stableId("loan", "aisha", slug),
      libraryId,
      copyId: c.id,
      memberId: returnedOffset < -30 ? null : aisha,
      issuedAt: at(issuedOffset, 13, 15),
      dueAt: endOfLocalDay(dueDateFor(calendar, day(issuedOffset), 14), tz),
      returnedAt: at(returnedOffset, 11, 40),
      issuedBy: personaIds.ravi.memberId,
    };
    loans.push(row);
    readings.push({
      libraryId,
      memberId: aisha,
      editionId: c.editionId,
      workId: workIdFor(slug),
      borrowedAt: row.issuedAt,
      returnedAt: row.returnedAt as Date,
    });
  }

  // ---- Other active loans across the collection ----
  const story = new Set([
    "godaan",
    "clean-code",
    "the-wild-robot",
    "klara-and-the-sun",
    "atomic-habits",
    "psychology-of-money",
  ]);
  const pool = copies.filter(
    (c) =>
      c.status === "available" &&
      !reserved.has(c.id) &&
      !story.has(slugOf.get(c.editionId) ?? ""),
  );
  for (let i = 0; i < 48; i++) {
    const c = rand.pick(pool);
    const m = rand.pick(others);
    const max = policyOf(m.memberType).maxLoans;
    if (c.status !== "available" || (activeByMember.get(m.id) ?? 0) >= max - 1)
      continue;
    if (holds.some((h) => h.memberId === m.id && h.editionId === c.editionId))
      continue;
    lend(c, m.id, -rand.int(1, 32), rand.int(10, 17), rand.int(0, 59));
  }

  // ---- History: back-to-back returned loans per copy, ending before the copy's current use ----
  const lateMembers = new Set([otherStudents[10]?.id, otherStudents[12]?.id]);
  for (const c of copies) {
    const isStory = story.has(slugOf.get(c.editionId) ?? "");
    if (!isStory && rand.next() > 0.25) continue;
    let start = -150 + rand.int(0, 25);
    const end = (busyFrom.get(c.id) ?? 0) - 1;
    let k = 0;
    while (start < end - 4) {
      const m = rand.pick(others);
      const p = policyOf(m.memberType);
      const length = lateMembers.has(m.id)
        ? p.loanDays + rand.int(3, 12)
        : rand.int(4, p.loanDays + 3);
      const returnedOffset = Math.min(start + length, end);
      const issued = day(start);
      const due = dueDateFor(calendar, issued, p.loanDays);
      const returnedAt = at(returnedOffset, rand.int(10, 17), rand.int(0, 59));
      const row: LoanRow = {
        id: stableId("loan", "history", c.id, k++),
        libraryId,
        copyId: c.id,
        // Unlinked from the member 30 days after return (spec §4).
        memberId: returnedOffset < -30 ? null : m.id,
        issuedAt: at(start, rand.int(10, 17), rand.int(0, 59)),
        dueAt: endOfLocalDay(due, tz),
        returnedAt,
        issuedBy: personaIds.ravi.memberId,
      };
      loans.push(row);
      const f = computeFine(calendar, p, due, day(returnedOffset));
      if (f.amountPaise > 0) {
        const paid = returnedOffset < -20 && rand.next() < 0.8;
        fines.push({
          id: stableId("fine", row.id),
          libraryId,
          loanId: row.id,
          memberId: m.id,
          amountPaise: f.amountPaise,
          rule: f.rule,
          status: paid ? "paid" : "open",
          createdAt: returnedAt,
          resolvedAt: paid ? at(returnedOffset + rand.int(0, 5), 12) : null,
          resolvedBy: paid ? personaIds.ravi.memberId : null,
        });
      }
      start = returnedOffset + rand.int(3, 28);
    }
  }
  // One waived fine, with the reason the librarian recorded.
  const toWaive = fines.find((f) => f.status === "paid");
  if (toWaive)
    Object.assign(toWaive, {
      status: "waived",
      reason: "Medical leave; certificate seen at the desk",
    });

  // Anonymised search log: what people looked for, and what the shelves didn't have.
  const searches: [q: string, results: number, times: number][] = [
    ["atomic habits", 1, 9],
    ["karumanchi", 1, 6],
    ["os galvin", 1, 4],
    ["premchand", 4, 5],
    ["r k narayan", 7, 4],
    ["klara", 1, 3],
    ["machine learning", 4, 3],
    ["ikigai", 0, 6],
    ["rich dad poor dad", 0, 5],
    ["gate cse previous year papers", 0, 4],
    ["the silent patient", 0, 3],
    ["rd sharma class 12", 0, 2],
    ["think and grow rich", 0, 2],
    ["verity colleen hoover", 0, 1],
  ];
  const logs: (typeof searchLog.$inferInsert)[] = [];
  for (const [q, results, times] of searches) {
    for (let i = 0; i < times; i++)
      logs.push({
        libraryId,
        query: q,
        resultCount: results,
        day: day(-((i * 3 + q.length) % 14)),
      });
  }

  // ---- Write it all in one transaction ----
  await inTransaction(db, async (tx) => {
    const [existing] = await tx
      .select({ id: library.id })
      .from(library)
      .where(eq(library.slug, DEMO_LIBRARY_SLUG));
    if (existing)
      throw new Error(
        `Library "${DEMO_LIBRARY_SLUG}" already exists; use resetDemo()`,
      );
    await tx.insert(library).values({
      id: libraryId,
      slug: DEMO_LIBRARY_SLUG,
      name: "Central Library",
      timezone: tz,
      pickupShelf: DEMO_PICKUP_SHELF,
      isDemo: true,
    });
    await tx.insert(policy).values(
      POLICIES.map((p) => ({
        ...p,
        id: stableId("policy", p.memberType),
        libraryId,
      })),
    );
    await tx
      .insert(closedDay)
      .values(closedDays.map(([day, reason]) => ({ libraryId, day, reason })));
    for (const p of Object.values(PERSONAS)) {
      await tx
        .insert(user)
        .values({
          id: p.userId,
          name: p.name,
          email: p.email,
          emailVerified: true,
        })
        .onConflictDoNothing();
    }
    await tx.insert(member).values(members);
    await insertChunks(
      tx,
      edition,
      editions.map(({ entry: _entry, ...e }) => e),
    );
    await insertChunks(tx, copy, copies);
    await insertChunks(tx, loan, loans);
    await insertChunks(tx, hold, holds);
    await insertChunks(tx, fine, fines);
    if (readings.length) await tx.insert(readingLog).values(readings);
    if (notes.length) await tx.insert(notification).values(notes);
    await insertChunks(tx, searchLog, logs);
    await tx.insert(purchaseRequest).values([
      {
        libraryId,
        memberId: aisha,
        title: "Ikigai",
        author: "Héctor García; Francesc Miralles",
        note: "Several friends asked for it",
      },
      {
        libraryId,
        memberId: others[28]?.id ?? null,
        title: "GATE CSE previous year papers",
        note: "For the January batch",
      },
      {
        libraryId,
        title: "The Silent Patient",
        author: "Alex Michaelides",
        status: "ordered",
      },
    ]);
  });

  return {
    libraryId,
    anchor,
    editions: editions.length,
    copies: copies.length,
    members: members.length,
    activeLoans: loans.filter((l) => !l.returnedAt).length,
    returnedLoans: loans.filter((l) => l.returnedAt).length,
    holds: holds.length,
    fines: fines.length,
    personas: personaIds,
  };
}

async function insertChunks<T extends Record<string, unknown>>(
  tx: Db,
  table: Parameters<Db["insert"]>[0],
  rows: T[],
  size = 500,
) {
  for (let i = 0; i < rows.length; i += size) {
    await tx.insert(table).values(rows.slice(i, i + size) as never);
  }
}

/** Daily demo reset (spec §9): drop the demo library and everything in it, then seed it again. */
export async function resetDemo(
  db: Db,
  opts: SeedOptions = {},
): Promise<SeedSummary> {
  return inTransaction(db, async (tx) => {
    // Every circulation table cascades from `library`; persona users and their sessions stay.
    await tx.delete(library).where(eq(library.slug, DEMO_LIBRARY_SLUG));
    return seedDemo(tx, opts);
  });
}

/** Discovery rows for the starter catalogue, so `works/:id` has a home before the pipelines run. */
export function demoWorks(): (typeof work.$inferInsert)[] {
  return CATALOGUE.map((e) => ({
    id: workIdFor(e.slug),
    title: e.title,
    subtitle: e.subtitle ?? null,
    authors: e.authors,
    authorLine: e.authors.join(", "),
    subjects: e.subjects,
    subjectLine: e.subjects.join(", "),
    firstYear: e.year,
    language: e.language,
    popularity: e.copies * 10,
    source: "demo-seed",
  }));
}
