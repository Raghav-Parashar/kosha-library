// Setting up a library. One deployment can serve several: each is a row, and every other row names it.
import { library, policy } from "@kosha/db";
import { type Db, inTransaction } from "./context";
import { DomainError } from "./errors";
import type { Policy } from "./rules";

/** The loan rules a new library starts with; the demo library runs on them too. */
export const STARTER_POLICIES: Policy[] = [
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

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Adds an empty library with the starter rules. Run by whoever holds the database (pnpm library:add);
 * no API route calls it, so it takes no Actor.
 */
export async function createLibrary(
  db: Db,
  input: {
    slug: string;
    name: string;
    timezone?: string | undefined;
    pickupShelf?: string | undefined;
  },
): Promise<typeof library.$inferSelect> {
  const name = input.name.trim();
  if (!SLUG.test(input.slug) || input.slug.length > 60)
    throw new DomainError(
      "validation_failed",
      "The slug is lower-case letters, digits and single hyphens.",
    );
  if (!name || name.length > 80)
    throw new DomainError(
      "validation_failed",
      "The name is 1 to 80 characters.",
    );
  if (input.timezone && !isTimeZone(input.timezone))
    throw new DomainError(
      "validation_failed",
      "The time zone is an IANA name such as Asia/Kolkata.",
    );
  return inTransaction(db, async (tx) => {
    const [made] = await tx
      .insert(library)
      .values({
        slug: input.slug,
        name,
        ...(input.timezone ? { timezone: input.timezone } : {}),
        ...(input.pickupShelf ? { pickupShelf: input.pickupShelf } : {}),
      })
      .onConflictDoNothing()
      .returning();
    if (!made)
      throw new DomainError(
        "validation_failed",
        `There is already a library called ${input.slug}.`,
      );
    await tx
      .insert(policy)
      .values(STARTER_POLICIES.map((p) => ({ ...p, libraryId: made.id })));
    return made;
  });
}

/** Every library, for the jobs that run for each of them. */
export async function listLibraries(db: Db) {
  return db
    .select({ id: library.id, slug: library.slug })
    .from(library)
    .orderBy(library.slug);
}
