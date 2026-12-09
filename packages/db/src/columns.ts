import { customType, timestamp } from "drizzle-orm/pg-core";

/** Postgres `tsvector`; always a generated column, never written by the app. */
export const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

/** `timestamptz` that maps to a JS `Date`. */
export const instant = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

/** `created_at timestamptz not null default now()`. */
export const createdAt = () => instant("created_at").notNull().defaultNow();
