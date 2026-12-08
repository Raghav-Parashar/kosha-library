// In-process Postgres (PGlite + pg_trgm + pgvector) with migrations applied. Tests only.
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as circulation from "./circulation";
import * as discovery from "./discovery";
import { migrationsFolder } from "./paths";

export async function createTestCirculationDb() {
  const client = await PGlite.create({ extensions: { pg_trgm } });
  const db = drizzle(client, { schema: circulation });
  await migrate(db, { migrationsFolder: migrationsFolder("circulation") });
  return { db, client, close: () => client.close() };
}

export async function createTestDiscoveryDb() {
  const client = await PGlite.create({ extensions: { pg_trgm, vector } });
  const db = drizzle(client, { schema: discovery });
  await migrate(db, { migrationsFolder: migrationsFolder("discovery") });
  return { db, client, close: () => client.close() };
}
