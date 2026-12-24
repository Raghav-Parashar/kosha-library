// pnpm pipeline:import [--limit=N]: Open Library facts for every work not matched yet.
import { createDiscoveryDb } from "@kosha/db/client";
import { loadEnv, requireEnv } from "../../packages/db/scripts/env";
import { enrichWorks } from "./enrich";
import { openLibraryClient } from "./openlibrary";

loadEnv();
const limit = Number(
  process.argv.find((a) => a.startsWith("--limit="))?.slice(8),
);
const { db, pool } = createDiscoveryDb(requireEnv("DATABASE_URL_DISCOVERY"), 1);
try {
  const r = await enrichWorks(
    db,
    openLibraryClient(process.env.OPEN_LIBRARY_CONTACT),
    { ...(limit > 0 && { limit }), log: console.log },
  );
  console.log(`\nmatched ${r.matched}`);
  console.log(`no sure match (left as they are): ${r.unmatched.join("; ")}`);
  if (r.failed.length) console.log(`failed, run again: ${r.failed.join("; ")}`);
} finally {
  await pool.end();
}
