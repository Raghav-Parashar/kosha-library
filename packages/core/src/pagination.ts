import { type AnyColumn, type SQL, sql } from "drizzle-orm";
import { DomainError } from "./errors";

export interface Page<T> {
  items: T[];
  /** Opaque; pass back as `cursor` for the next page. Null on the last page. */
  nextCursor: string | null;
}

export interface PageRequest {
  cursor?: string | undefined;
  limit?: number | undefined;
}

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit)));
}

export function encodeCursor(value: Record<string, string | number>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function decodeCursor<K extends string>(
  cursor: string | undefined,
  keys: readonly K[],
): Record<K, string | number> | null {
  if (!cursor) return null;
  try {
    const value = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as unknown;
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      if (
        keys.every(
          (k) => typeof obj[k] === "string" || typeof obj[k] === "number",
        )
      ) {
        return obj as Record<K, string | number>;
      }
    }
  } catch {
    // fall through
  }
  throw new DomainError("validation_failed", "Invalid cursor");
}

/** Splits a `limit + 1` fetch into a page and the cursor for the next one. */
export function toPage<T>(
  rows: T[],
  limit: number,
  cursorOf: (last: T) => Record<string, string | number>,
): Page<T> {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor:
      rows.length > limit && last ? encodeCursor(cursorOf(last)) : null,
  };
}

/** Keyset condition for `ORDER BY time DESC, id DESC`: rows strictly after the cursor. */
export function before(
  timeCol: AnyColumn,
  idCol: AnyColumn,
  cursor: Record<"t" | "id", string | number>,
): SQL {
  const t = new Date(String(cursor.t));
  if (Number.isNaN(t.getTime()) || !UUID.test(String(cursor.id))) {
    throw new DomainError("validation_failed", "Invalid cursor");
  }
  return sql`(${timeCol}, ${idCol}) < (${t.toISOString()}::timestamptz, ${String(cursor.id)}::uuid)`;
}
