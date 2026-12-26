// Request and response schemas. Validation happens here, at the boundary; the rules live in core.
import { z } from "@hono/zod-openapi";

export const Uuid = z
  .uuid()
  .openapi({ example: "0b9d6c5e-3f1a-5c2b-9a7e-1d2c3b4a5f60" });
/** Young to old: who a book suits, or whose shelves an account sees. */
export const AgeBandSchema = z.enum(["child", "teen", "adult"]);
const DateTime = z.string().openapi({ format: "date-time" });
const LocalDate = z.string().openapi({ format: "date", example: "2026-12-10" });

export const Problem = z
  .object({
    type: z.string().openapi({ example: "urn:kosha:problem:copy_unavailable" }),
    title: z.string(),
    status: z.number().int(),
    detail: z.string().optional(),
    instance: z.string().optional(),
    code: z.string(),
    errors: z
      .array(z.object({ path: z.string(), message: z.string() }))
      .optional(),
  })
  .openapi("Problem");

export const problemResponses = (...statuses: number[]) =>
  Object.fromEntries(
    statuses.map((s) => [
      s,
      {
        description: "Problem details (RFC 9457)",
        content: { "application/problem+json": { schema: Problem } },
      },
    ]),
  );

export const PageQuery = z.object({
  cursor: z
    .string()
    .max(500)
    .optional()
    .openapi({ description: "Opaque cursor from `nextCursor`" }),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .openapi({ example: 20 }),
});

export const IdempotencyHeader = z.object({
  "idempotency-key": z.string().min(1).max(200).optional().openapi({
    description:
      "Unique per intended change; a retry with the same key replays the first response",
  }),
});

const page = <T extends z.ZodType>(item: T, name: string) =>
  z
    .object({ items: z.array(item), nextCursor: z.string().nullable() })
    .openapi(name);

export const Availability = z
  .object({
    copies: z.number().int(),
    available: z.number().int(),
    onLoan: z.number().int(),
    onHoldShelf: z.number().int(),
    holdsWaiting: z.number().int(),
  })
  .openapi("Availability");

export const Edition = z
  .object({
    id: Uuid,
    workId: z.string(),
    title: z.string(),
    subtitle: z.string().nullable(),
    authors: z.array(z.string()),
    authorLine: z.string(),
    year: z.number().int().nullable(),
    publisher: z.string().nullable(),
    language: z.string(),
    isbn13: z.string().nullable(),
    callNumber: z.string().nullable(),
    coverId: z.number().int().nullable(),
    availability: Availability,
  })
  .openapi("Edition");
export const EditionPage = page(Edition, "EditionPage");

export const SearchResults = z
  .object({
    items: z.array(Edition.extend({ score: z.number() })),
    total: z.number().int(),
    nextCursor: z.string().nullable(),
  })
  .openapi("SearchResults");

export const WaitEstimate = z
  .object({
    kind: z.literal("estimate"),
    days: z.number().int(),
    lowDays: z.number().int(),
    highDays: z.number().int(),
    position: z.number().int(),
    copies: z.number().int(),
    medianLoanDays: z.number(),
    isDemo: z.boolean().openapi({
      description: "True for the shared demo library: label it as demo data",
    }),
  })
  .openapi("WaitEstimate");

export const Work = z
  .object({
    workId: z.string(),
    title: z.string(),
    authorLine: z.string(),
    editions: z.array(Edition),
    availability: Availability,
    waitForNewHold: WaitEstimate.nullable(),
    discovery: z
      .object({
        subjects: z.array(z.string()),
        firstYear: z.number().int().nullable(),
        description: z.string().nullable(),
      })
      .nullable(),
  })
  .openapi("Work");

export const Copy = z
  .object({
    id: Uuid,
    editionId: Uuid,
    accessionNo: z.string(),
    barcode: z.string(),
    shelf: z.string(),
    status: z.enum([
      "available",
      "on_loan",
      "on_hold_shelf",
      "in_transit",
      "lost",
      "damaged",
      "withdrawn",
    ]),
  })
  .openapi("Copy");
export const CopyPage = page(Copy, "CopyPage");

const EditionRef = z.object({
  id: Uuid,
  workId: z.string(),
  title: z.string(),
  authorLine: z.string(),
  coverId: z.number().int().nullable(),
});

export const Loan = z
  .object({
    id: Uuid,
    memberId: Uuid.nullable(),
    copyId: Uuid,
    issuedAt: DateTime,
    dueAt: DateTime,
    dueDate: LocalDate,
    returnedAt: DateTime.nullable(),
    renewals: z.number().int(),
    isOverdue: z.boolean(),
    accruedFinePaise: z.number().int(),
    copy: z.object({
      id: Uuid,
      accessionNo: z.string(),
      barcode: z.string(),
      shelf: z.string(),
    }),
    edition: EditionRef,
  })
  .openapi("Loan");
export const LoanPage = page(Loan, "LoanPage");

export const ReturnResult = z
  .object({
    loan: Loan,
    fine: z.object({ id: Uuid, amountPaise: z.number().int() }).nullable(),
    handedToHold: z.object({ holdId: Uuid, readyUntil: DateTime }).nullable(),
  })
  .openapi("ReturnResult");

export const Hold = z
  .object({
    id: Uuid,
    memberId: Uuid,
    editionId: Uuid,
    status: z.enum(["waiting", "ready", "fulfilled", "expired", "cancelled"]),
    createdAt: DateTime,
    readyAt: DateTime.nullable(),
    readyUntil: DateTime.nullable(),
    pickupShelf: z.string().nullable(),
    copyId: Uuid.nullable(),
    edition: EditionRef,
    position: z.number().int().nullable(),
    wait: WaitEstimate.nullable(),
  })
  .openapi("Hold");
export const HoldPage = page(Hold, "HoldPage");

export const Fine = z
  .object({
    id: Uuid,
    memberId: Uuid,
    loanId: Uuid,
    amountPaise: z.number().int(),
    status: z.enum(["open", "paid", "waived"]),
    reason: z.string().nullable(),
    rule: z
      .record(z.string(), z.unknown())
      .openapi({ description: "Snapshot of the policy and calendar used" }),
    createdAt: DateTime,
    resolvedAt: DateTime.nullable(),
    edition: z
      .object({ id: Uuid, title: z.string(), authorLine: z.string() })
      .nullable(),
  })
  .openapi("Fine");
export const FinePage = page(Fine, "FinePage");

export const Kpis = z
  .object({
    isDemo: z.boolean(),
    asOf: DateTime,
    activeLoans: z.number().int(),
    overdueLoans: z.number().int(),
    issuedToday: z.number().int(),
    returnedToday: z.number().int(),
    holdsWaiting: z.number().int(),
    holdsReady: z.number().int(),
    openFinesCount: z.number().int(),
    openFinesPaise: z.number().int(),
    copies: z.number().int(),
    copiesAvailable: z.number().int(),
  })
  .openapi("Kpis");

export const PurchaseOrder = z
  .object({
    id: Uuid,
    editionId: Uuid,
    title: z.string(),
    author: z.string().nullable(),
    isbn13: z.string().nullable(),
    copies: z.number().int(),
    note: z.string(),
    status: z.literal("ordered"),
    createdAt: DateTime,
  })
  .openapi("PurchaseOrder");

export const BuyNext = z
  .object({
    items: z.array(
      z.object({
        editionId: Uuid,
        workId: z.string(),
        title: z.string(),
        authorLine: z.string(),
        holds: z.number().int(),
        copies: z.number().int(),
        holdsPerCopy: z.number(),
        suggestedCopies: z.number().int(),
      }),
    ),
  })
  .openapi("BuyNext");

export const NotFoundSearches = z
  .object({
    items: z.array(
      z.object({
        query: z.string(),
        searches: z.number().int(),
        lastDay: LocalDate,
      }),
    ),
  })
  .openapi("NotFoundSearches");

export const SessionInfo = z
  .object({
    signedIn: z.boolean(),
    member: z
      .object({
        id: Uuid,
        displayName: z.string(),
        cardNumber: z.string(),
        role: z.enum(["member", "librarian", "admin"]),
        memberType: z.enum(["student", "faculty", "staff"]),
        historyOptIn: z.boolean(),
        endpaperSeed: z.number().int(),
        persona: z.string().nullable(),
      })
      .nullable(),
  })
  .openapi("Session");

export const ChatBody = z
  .object({
    message: z.string().trim().min(1).max(500),
    history: z
      .array(
        z.object({
          role: z.enum(["member", "librarian"]),
          text: z.string().max(1000),
        }),
      )
      .max(6)
      .optional(),
    /** Guided demo questions ask for the template answer. */
    mode: z.enum(["live", "template"]).optional(),
  })
  .openapi("ChatBody");

export const ConfirmResult = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("hold"), hold: Hold }),
    z.object({ kind: z.literal("renew"), loan: Loan }),
  ])
  .openapi("ConfirmResult");

export const AiAction = z
  .object({
    id: Uuid,
    kind: z.enum(["hold", "renew"]),
    status: z.enum(["pending", "confirmed", "cancelled", "expired"]),
    expiresAt: z.string(),
  })
  .openapi("AiAction");
