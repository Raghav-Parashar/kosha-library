// Drizzle schemas and clients for the circulation and discovery databases.
// See docs/superpowers/specs/2026-12-09-kosha-library-design.md §4.
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as circulation from "./circulation";
import * as discovery from "./discovery";

export { circulation, discovery };
export * from "./circulation";
export {
  collection,
  collectionItem,
  EMBEDDING_DIMENSIONS,
  work,
  workAi,
  workEmbedding,
  workSim,
  workSimKind,
} from "./discovery";

export type CirculationSchema = typeof circulation;
export type DiscoverySchema = typeof discovery;

/** Any Drizzle Postgres database (node-postgres in the app, PGlite in tests) holding the circulation schema. */
export type CirculationDb = PgDatabase<PgQueryResultHKT, CirculationSchema>;
export type DiscoveryDb = PgDatabase<PgQueryResultHKT, DiscoverySchema>;

/** Rows from `db.execute(sql…)`, whichever driver ran it. */
export function rowsOf<T>(result: unknown): T[] {
  return (result as { rows: T[] }).rows;
}
