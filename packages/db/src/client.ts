// node-postgres clients for local Postgres and Neon. Server-only.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as circulation from "./circulation";
import * as discovery from "./discovery";
import { migrationsFolder } from "./paths";

export function createCirculationDb(connectionString: string, max = 5) {
  const pool = new pg.Pool({ connectionString, max });
  return { db: drizzle(pool, { schema: circulation }), pool };
}

export function createDiscoveryDb(connectionString: string, max = 3) {
  const pool = new pg.Pool({ connectionString, max });
  return { db: drizzle(pool, { schema: discovery }), pool };
}

export async function migrateCirculation(connectionString: string) {
  const { db, pool } = createCirculationDb(connectionString, 1);
  try {
    await migrate(db, { migrationsFolder: migrationsFolder("circulation") });
  } finally {
    await pool.end();
  }
}

export async function migrateDiscovery(connectionString: string) {
  const { db, pool } = createDiscoveryDb(connectionString, 1);
  try {
    await migrate(db, { migrationsFolder: migrationsFolder("discovery") });
  } finally {
    await pool.end();
  }
}
