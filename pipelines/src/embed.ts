// pnpm pipeline:embed: vectors for works that lack an up-to-date one.
import { embedderFromEnv } from "@kosha/ai";
import { createDiscoveryDb } from "@kosha/db/client";
import { loadEnv, requireEnv } from "../../packages/db/scripts/env";
import { embedWorks } from "./embed-works";

loadEnv();
const embed = embedderFromEnv(process.env);
if (!embed) {
  console.error(
    "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Workers AI, free) in apps/web/.env.local.",
  );
  process.exit(1);
}
const { db, pool } = createDiscoveryDb(requireEnv("DATABASE_URL_DISCOVERY"), 1);
try {
  console.log(`embedded ${await embedWorks(db, embed, console.log)} works`);
} finally {
  await pool.end();
}
