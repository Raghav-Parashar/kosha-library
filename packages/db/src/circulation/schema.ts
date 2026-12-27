// Circulation database (spec §4). Every table carries `library_id`, so a second library is a row, not a rewrite.
import { type SQL, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, instant, tsvector } from "../columns";
import { user } from "./auth";

export const memberRole = pgEnum("member_role", [
  "member",
  "librarian",
  "admin",
]);
export const memberType = pgEnum("member_type", [
  "student",
  "faculty",
  "staff",
]);
export const ageBand = pgEnum("age_band", ["child", "teen", "adult"]);
export const copyStatus = pgEnum("copy_status", [
  "available",
  "on_loan",
  "on_hold_shelf",
  "in_transit",
  "lost",
  "damaged",
  "withdrawn",
]);
export const holdStatus = pgEnum("hold_status", [
  "waiting",
  "ready",
  "fulfilled",
  "expired",
  "cancelled",
]);
export const fineStatus = pgEnum("fine_status", ["open", "paid", "waived"]);
export const purchaseRequestStatus = pgEnum("purchase_request_status", [
  "open",
  "ordered",
  "received",
  "declined",
]);
export const aiActionStatus = pgEnum("ai_action_status", [
  "pending",
  "confirmed",
  "cancelled",
  "expired",
]);

export const library = pgTable("library", {
  /** This row's id is the `library_id` every other table points at. */
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  /** IANA zone used for due dates, fines and the calendar. */
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  /** Where ready holds wait for pickup. */
  pickupShelf: text("pickup_shelf").notNull().default("H-1"),
  /** Demo libraries label their figures (wait times, KPIs) as demo data. */
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

const libraryId = () =>
  uuid("library_id")
    .notNull()
    .references(() => library.id, { onDelete: "cascade" });

export const member = pgTable(
  "member",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    /** Better Auth user; null for patrons who have never signed in. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    displayName: text("display_name").notNull(),
    cardNumber: text("card_number").notNull(),
    role: memberRole("role").notNull().default("member"),
    memberType: memberType("member_type").notNull().default("student"),
    ageBand: ageBand("age_band").notNull().default("adult"),
    historyOptIn: boolean("history_opt_in").notNull().default(false),
    endpaperSeed: integer("endpaper_seed").notNull().default(0),
    /** Set only on the demo personas ("aisha", "ravi"). */
    demoPersona: text("demo_persona"),
    /** SHA-256 of a one-time code from the desk, with which the member sets a password. */
    setupCodeHash: text("setup_code_hash"),
    setupCodeExpiresAt: instant("setup_code_expires_at"),
    /** Wrong passwords or codes in a row; at the limit the card is locked for a while. */
    failedSignIns: integer("failed_sign_ins").notNull().default(0),
    lockedUntil: instant("locked_until"),
    /** Where notices and password links go, once the member has confirmed it. Theirs to set. */
    email: text("email"),
    emailVerifiedAt: instant("email_verified_at"),
    /** An address waiting to be confirmed, and the SHA-256 of the link's token. */
    pendingEmail: text("pending_email"),
    emailTokenHash: text("email_token_hash"),
    emailTokenExpiresAt: instant("email_token_expires_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("member_library_card_uq").on(t.libraryId, t.cardNumber),
    uniqueIndex("member_library_user_uq").on(t.libraryId, t.userId),
    uniqueIndex("member_library_persona_uq").on(t.libraryId, t.demoPersona),
  ],
);

export const edition = pgTable(
  "edition",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    /** Cross-database key into discovery `work.id`: an Open Library work id when known, else `kosha:<slug>`. */
    workId: text("work_id").notNull(),
    olWorkId: text("ol_work_id"),
    olEditionId: text("ol_edition_id"),
    isbn13: text("isbn13"),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    authors: text("authors").array().notNull().default(sql`'{}'::text[]`),
    /** Authors joined for display and search ("R. K. Narayan"). */
    authorLine: text("author_line").notNull().default(""),
    subjects: text("subjects").array().notNull().default(sql`'{}'::text[]`),
    language: text("language").notNull().default("en"),
    publisher: text("publisher"),
    year: integer("year"),
    pages: integer("pages"),
    callNumberClass: text("call_number_class"),
    callNumberCutter: text("call_number_cutter"),
    coverId: integer("cover_id"),
    /** The youngest readers it suits, as a librarian judged it. Null: nobody has said, so only adults see it. */
    ageBand: ageBand("age_band"),
    source: text("source").notNull().default("manual"),
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english'::regconfig, coalesce(${edition.title}, '') || ' ' || coalesce(${edition.subtitle}, '')), 'A') || setweight(to_tsvector('simple'::regconfig, ${edition.authorLine}), 'B')`,
    ),
    createdAt: createdAt(),
  },
  (t) => [
    index("edition_library_work_idx").on(t.libraryId, t.workId),
    uniqueIndex("edition_library_isbn_uq")
      .on(t.libraryId, t.isbn13)
      .where(sql`${t.isbn13} is not null`),
    index("edition_search_gin").using("gin", t.search),
    index("edition_title_trgm").using("gin", t.title.op("gin_trgm_ops")),
    index("edition_author_trgm").using("gin", t.authorLine.op("gin_trgm_ops")),
  ],
);

export const copy = pgTable(
  "copy",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    editionId: uuid("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "no action" }),
    accessionNo: text("accession_no").notNull(),
    barcode: text("barcode").notNull(),
    shelf: text("shelf").notNull(),
    status: copyStatus("status").notNull().default("available"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("copy_library_accession_uq").on(t.libraryId, t.accessionNo),
    uniqueIndex("copy_library_barcode_uq").on(t.libraryId, t.barcode),
    index("copy_edition_idx").on(t.editionId, t.status),
  ],
);

export const loan = pgTable(
  "loan",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    copyId: uuid("copy_id")
      .notNull()
      .references(() => copy.id, { onDelete: "no action" }),
    /** Null once the loan is unlinked from the member (30 days after return). */
    memberId: uuid("member_id").references(() => member.id, {
      onDelete: "set null",
    }),
    issuedAt: instant("issued_at").notNull(),
    dueAt: instant("due_at").notNull(),
    returnedAt: instant("returned_at"),
    renewals: integer("renewals").notNull().default(0),
    issuedBy: uuid("issued_by").references(() => member.id, {
      onDelete: "set null",
    }),
    idempotencyKey: text("idempotency_key"),
    createdAt: createdAt(),
  },
  (t) => [
    /** One active loan per copy: the database refuses a second even if a lock is missed. */
    uniqueIndex("loan_one_active_per_copy_uq")
      .on(t.copyId)
      .where(sql`${t.returnedAt} is null`),
    uniqueIndex("loan_idempotency_uq")
      .on(t.libraryId, t.memberId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("loan_member_active_idx").on(t.memberId, t.returnedAt),
    index("loan_library_due_idx").on(t.libraryId, t.dueAt),
    check("loan_renewals_nonneg", sql`${t.renewals} >= 0`),
  ],
);

export const hold = pgTable(
  "hold",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    editionId: uuid("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    status: holdStatus("status").notNull().default("waiting"),
    /** Copy set aside for this hold once it is ready. */
    copyId: uuid("copy_id").references(() => copy.id, { onDelete: "set null" }),
    readyAt: instant("ready_at"),
    readyUntil: instant("ready_until"),
    pickupShelf: text("pickup_shelf"),
    closedAt: instant("closed_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("hold_queue_idx").on(t.editionId, t.status, t.createdAt),
    index("hold_member_idx").on(t.memberId, t.status),
    /** A member has at most one open hold per edition. */
    uniqueIndex("hold_one_open_per_member_uq")
      .on(t.memberId, t.editionId)
      .where(sql`${t.status} in ('waiting', 'ready')`),
    /** A copy is set aside for at most one ready hold. */
    uniqueIndex("hold_one_ready_per_copy_uq")
      .on(t.copyId)
      .where(sql`${t.status} = 'ready'`),
  ],
);

export const fine = pgTable(
  "fine",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    loanId: uuid("loan_id")
      .notNull()
      .references(() => loan.id, { onDelete: "cascade" }),
    /** Kept on the fine so it survives the loan being unlinked from the member. */
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    amountPaise: integer("amount_paise").notNull(),
    /** Snapshot of the policy and calendar maths that produced the amount. */
    rule: jsonb("rule").notNull(),
    status: fineStatus("status").notNull().default("open"),
    reason: text("reason"),
    resolvedAt: instant("resolved_at"),
    resolvedBy: uuid("resolved_by").references(() => member.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (t) => [
    index("fine_member_status_idx").on(t.memberId, t.status),
    uniqueIndex("fine_one_per_loan_uq").on(t.loanId),
    check("fine_amount_positive", sql`${t.amountPaise} > 0`),
  ],
);

export const policy = pgTable(
  "policy",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    memberType: memberType("member_type").notNull(),
    loanDays: integer("loan_days").notNull(),
    maxLoans: integer("max_loans").notNull(),
    maxRenewals: integer("max_renewals").notNull(),
    maxHolds: integer("max_holds").notNull().default(5),
    finePerDayPaise: integer("fine_per_day_paise").notNull(),
    graceDays: integer("grace_days").notNull().default(0),
    fineCapPaise: integer("fine_cap_paise").notNull(),
    /** Checkout is refused while open fines exceed this. */
    maxOpenFinesPaise: integer("max_open_fines_paise").notNull(),
    holdShelfDays: integer("hold_shelf_days").notNull(),
  },
  (t) => [uniqueIndex("policy_library_type_uq").on(t.libraryId, t.memberType)],
);

export const closedDay = pgTable(
  "closed_day",
  {
    libraryId: libraryId(),
    day: date("day", { mode: "string" }).notNull(),
    reason: text("reason").notNull(),
  },
  (t) => [primaryKey({ columns: [t.libraryId, t.day] })],
);

export const purchaseRequest = pgTable("purchase_request", {
  id: uuid("id").primaryKey().defaultRandom(),
  libraryId: libraryId(),
  memberId: uuid("member_id").references(() => member.id, {
    onDelete: "set null",
  }),
  /** Set when staff order more copies of an edition the library already holds (buy next). */
  editionId: uuid("edition_id").references(() => edition.id, {
    onDelete: "set null",
  }),
  title: text("title").notNull(),
  author: text("author"),
  isbn13: text("isbn13"),
  note: text("note"),
  status: purchaseRequestStatus("status").notNull().default("open"),
  createdAt: createdAt(),
});

export const catalogDraftStatus = pgEnum("catalog_draft_status", [
  "draft",
  "filed",
  "discarded",
]);

/**
 * A catalogue record waiting for a librarian (DESIGN.md: Catalogue drafts). `fields` holds the
 * merged record; `estimated` names the fields Kosha guessed (shown dotted with a "check" tag).
 * Filing creates the edition and its copies.
 */
export const catalogDraft = pgTable(
  "catalog_draft",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    isbn13: text("isbn13").notNull(),
    status: catalogDraftStatus("status").notNull().default("draft"),
    /** Where the record came from: openlibrary, marc, manual. */
    source: text("source").notNull(),
    fields: jsonb("fields").notNull(),
    estimated: text("estimated").array().notNull().default(sql`'{}'::text[]`),
    lookupMs: integer("lookup_ms"),
    createdBy: uuid("created_by").references(() => member.id, {
      onDelete: "set null",
    }),
    editionId: uuid("edition_id").references(() => edition.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    filedAt: instant("filed_at"),
  },
  (t) => [
    index("catalog_draft_library_status_idx").on(t.libraryId, t.status),
    uniqueIndex("catalog_draft_open_isbn_uq")
      .on(t.libraryId, t.isbn13)
      .where(sql`${t.status} = 'draft'`),
  ],
);

/** Anonymised: no member, no session, no IP. Day bucket only. */
export const searchLog = pgTable(
  "search_log",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    libraryId: libraryId(),
    query: text("query").notNull(),
    resultCount: integer("result_count").notNull(),
    day: date("day", { mode: "string" }).notNull(),
  },
  (t) => [index("search_log_library_day_idx").on(t.libraryId, t.day)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    libraryId: libraryId(),
    actorMemberId: uuid("actor_member_id").references(() => member.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_entity_idx").on(t.libraryId, t.entity, t.entityId)],
);

/** Pending AI proposals; only a person's confirmation executes them. */
export const aiAction = pgTable(
  "ai_action",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    status: aiActionStatus("status").notNull().default("pending"),
    result: jsonb("result"),
    expiresAt: instant("expires_at").notNull(),
    confirmedAt: instant("confirmed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_action_member_idx").on(t.memberId, t.status)],
);

/** Written only while the member has `history_opt_in` on. */
export const readingLog = pgTable(
  "reading_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    editionId: uuid("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    workId: text("work_id").notNull(),
    borrowedAt: instant("borrowed_at").notNull(),
    returnedAt: instant("returned_at").notNull(),
  },
  (t) => [index("reading_log_member_idx").on(t.memberId, t.returnedAt)],
);

/** Outbox for hold-ready and overdue notices. Demo personas never receive email. */
export const notification = pgTable(
  "notification",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    libraryId: libraryId(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    sentAt: instant("sent_at"),
    /** Set when it will never be sent: a demo persona, no verified address, or no longer true. */
    skippedReason: text("skipped_reason"),
    createdAt: createdAt(),
  },
  (t) => [index("notification_unsent_idx").on(t.libraryId, t.sentAt)],
);

/** Stored responses for mutations sent with an `Idempotency-Key`. */
export const idempotencyRecord = pgTable(
  "idempotency_record",
  {
    libraryId: libraryId(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => member.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    requestHash: text("request_hash").notNull(),
    /** Null while the first request is still running. */
    statusCode: integer("status_code"),
    responseBody: jsonb("response_body"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.libraryId, t.memberId, t.key] })],
);

/** Daily write counter for demo persona sessions. */
export const demoQuota = pgTable(
  "demo_quota",
  {
    libraryId: libraryId(),
    sessionId: text("session_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    writes: integer("writes").notNull().default(0),
    /** Librarian answers asked today (KOSHA_AI_TURNS_PER_DAY); past it, the template answers. */
    aiTurns: integer("ai_turns").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.libraryId, t.sessionId, t.day] })],
);
