// Applies migrations to both databases: pnpm db:migrate
import { migrateCirculation, migrateDiscovery } from "../src/client";
import { loadEnv, requireEnv } from "./env";

loadEnv();
await migrateCirculation(requireEnv("DATABASE_URL_CIRCULATION"));
console.log("circulation: migrated");
if (process.env.DATABASE_URL_DISCOVERY) {
  await migrateDiscovery(process.env.DATABASE_URL_DISCOVERY);
  console.log("discovery: migrated");
} else {
  console.log("discovery: skipped (DATABASE_URL_DISCOVERY not set)");
}
