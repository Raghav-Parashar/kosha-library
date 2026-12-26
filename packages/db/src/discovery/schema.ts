// Discovery database (spec §4): the wide catalogue, AI enrichment, embeddings and similarity.
// Works are shared across libraries; collections belong to one library.
import { type SQL, sql } from "drizzle-orm";
import {
  boolean,
  halfvec,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, instant, tsvector } from "../columns";

export const EMBEDDING_DIMENSIONS = 384;

export const work = pgTable(
  "work",
  {
    /** Open Library work id ("OL…W") when known, else `kosha:<slug>`. */
    id: text("id").primaryKey(),
    olWorkId: text("ol_work_id").unique(),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    authors: text("authors").array().notNull().default(sql`'{}'::text[]`),
    authorLine: text("author_line").notNull().default(""),
    subjects: text("subjects").array().notNull().default(sql`'{}'::text[]`),
    subjectLine: text("subject_line").notNull().default(""),
    firstYear: integer("first_year"),
    coverId: integer("cover_id"),
    description: text("description"),
    language: text("language").notNull().default("en"),
    /** From reading-log counts; drives "popular" ordering. */
    popularity: integer("popularity").notNull().default(0),
    source: text("source").notNull().default("open-library"),
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english'::regconfig, coalesce(${work.title}, '') || ' ' || coalesce(${work.subtitle}, '')), 'A') || setweight(to_tsvector('simple'::regconfig, ${work.authorLine}), 'B') || setweight(to_tsvector('english'::regconfig, ${work.subjectLine}), 'C')`,
    ),
    createdAt: createdAt(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("work_search_gin").using("gin", t.search),
    index("work_title_trgm").using("gin", t.title.op("gin_trgm_ops")),
    index("work_author_trgm").using("gin", t.authorLine.op("gin_trgm_ops")),
    index("work_popularity_idx").on(t.popularity),
  ],
);

/** Offline AI enrichment. Kept apart from `work` and never overwrites it. */
export const workAi = pgTable("work_ai", {
  workId: text("work_id")
    .primaryKey()
    .references(() => work.id, { onDelete: "cascade" }),
  moods: text("moods").array().notNull().default(sql`'{}'::text[]`),
  themes: text("themes").array().notNull().default(sql`'{}'::text[]`),
  ageBandEst: text("age_band_est"),
  contentNotes: text("content_notes")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  summary: text("summary"),
  model: text("model").notNull(),
  generatedAt: instant("generated_at").notNull(),
  verified: boolean("verified").notNull().default(false),
});

export const workEmbedding = pgTable(
  "work_embedding",
  {
    workId: text("work_id")
      .primaryKey()
      .references(() => work.id, { onDelete: "cascade" }),
    embedding: halfvec("embedding", {
      dimensions: EMBEDDING_DIMENSIONS,
    }).notNull(),
    model: text("model").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("work_embedding_hnsw").using(
      "hnsw",
      t.embedding.op("halfvec_cosine_ops"),
    ),
  ],
);

export const workSimKind = pgEnum("work_sim_kind", ["co_borrow", "content"]);

export const workSim = pgTable(
  "work_sim",
  {
    /** Circulation `library.id`: one library's borrowing never shapes another's suggestions. */
    libraryId: uuid("library_id").notNull(),
    workId: text("work_id")
      .notNull()
      .references(() => work.id, { onDelete: "cascade" }),
    otherWorkId: text("other_work_id")
      .notNull()
      .references(() => work.id, { onDelete: "cascade" }),
    kind: workSimKind("kind").notNull(),
    score: real("score").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.libraryId, t.workId, t.otherWorkId, t.kind] }),
    index("work_sim_rank_idx").on(t.libraryId, t.workId, t.kind, t.score),
  ],
);

export const collection = pgTable(
  "collection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Circulation `library.id`; a cross-database reference, so no foreign key. */
    libraryId: uuid("library_id").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("collection_library_slug_uq").on(t.libraryId, t.slug)],
);

export const collectionItem = pgTable(
  "collection_item",
  {
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collection.id, { onDelete: "cascade" }),
    workId: text("work_id")
      .notNull()
      .references(() => work.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** The librarian's tent-card note. */
    note: text("note"),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.workId] })],
);
