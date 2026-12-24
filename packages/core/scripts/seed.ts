// Seeds the demo library: pnpm db:seed [--anchor=YYYY-MM-DD]
// Daily demo reset (drops and re-seeds the demo library only): pnpm db:reset
import { work } from "@kosha/db";
import { createCirculationDb, createDiscoveryDb } from "@kosha/db/client";
import { sql } from "drizzle-orm";
import { loadEnv, requireEnv } from "../../db/scripts/env";
import type { Db } from "../src/context";
import { isLocalDate } from "../src/dates";
import { seedDemoCollections } from "../src/demo/collections";
import { DEMO_ANCHOR, demoWorks, resetDemo, seedDemo } from "../src/demo/seed";

loadEnv();
const reset = process.argv.includes("--reset");
const anchorArg = process.argv
  .find((a) => a.startsWith("--anchor="))
  ?.slice("--anchor=".length);
const anchor = anchorArg ?? process.env.DEMO_ANCHOR ?? DEMO_ANCHOR;
if (!isLocalDate(anchor)) {
  console.error(`Bad --anchor: ${anchor} (want YYYY-MM-DD)`);
  process.exit(1);
}

let libraryId: string | undefined;
const circ = createCirculationDb(requireEnv("DATABASE_URL_CIRCULATION"), 2);
try {
  const db = circ.db as unknown as Db;
  const summary = reset
    ? await resetDemo(db, { anchor })
    : await seedDemo(db, { anchor });
  libraryId = summary.libraryId;
  console.log(
    `${reset ? "reset" : "seeded"} Central Library (anchor ${summary.anchor}):`,
  );
  console.log(
    `  ${summary.editions} editions, ${summary.copies} copies, ${summary.members} members, ` +
      `${summary.activeLoans} active + ${summary.returnedLoans} returned loans, ${summary.holds} holds, ${summary.fines} fines`,
  );
} finally {
  await circ.pool.end();
}

if (process.env.DATABASE_URL_DISCOVERY) {
  const disc = createDiscoveryDb(process.env.DATABASE_URL_DISCOVERY, 1);
  try {
    const rows = demoWorks();
    await disc.db
      .insert(work)
      .values(rows)
      .onConflictDoUpdate({
        target: work.id,
        set: {
          title: sql`excluded.title`,
          authors: sql`excluded.authors`,
          authorLine: sql`excluded.author_line`,
          // Works matched to Open Library keep the subjects the pipeline merged in.
          subjects: sql`case when ${work.olWorkId} is null then excluded.subjects else ${work.subjects} end`,
          subjectLine: sql`case when ${work.olWorkId} is null then excluded.subject_line else ${work.subjectLine} end`,
          updatedAt: sql`now()`,
        },
      });
    console.log(`  discovery: ${rows.length} works upserted`);
    if (libraryId) {
      const n = await seedDemoCollections(disc.db as never, libraryId);
      console.log(`  discovery: ${n} collections`);
    }
  } finally {
    await disc.pool.end();
  }
}
