// AI proposals (spec §4): a model fills in a slip as a pending ai_action; only the member's own
// confirm runs it, through the same rules as any other hold or renewal.
import { aiAction } from "@kosha/db";
import { and, eq } from "drizzle-orm";
import type { Actor } from "./actor";
import { readerBand } from "./ages";
import { getEdition } from "./catalog";
import { audit, type Db, inTransaction } from "./context";
import { DomainError } from "./errors";
import { type HoldView, placeHold } from "./holds";
import { getLoan, type LoanView, renewLoan } from "./loans";
import { UUID } from "./pagination";

export const PROPOSAL_TTL_MS = 30 * 60_000;

export type ProposalInput =
  { kind: "hold"; editionId: string } | { kind: "renew"; loanId: string };

export interface ProposalRecord {
  id: string;
  kind: "hold" | "renew";
  status: "pending" | "confirmed" | "cancelled" | "expired";
  expiresAt: Date;
}

export type ConfirmResult =
  { kind: "hold"; hold: HoldView } | { kind: "renew"; loan: LoanView };

type Row = typeof aiAction.$inferSelect;

const record = (r: Row): ProposalRecord => ({
  id: r.id,
  kind: r.kind as ProposalRecord["kind"],
  status: r.status,
  expiresAt: r.expiresAt,
});

function parsePayload(p: unknown): ProposalInput {
  const o = (p ?? {}) as Record<string, unknown>;
  if (o.kind === "hold" && typeof o.editionId === "string")
    return { kind: "hold", editionId: o.editionId };
  if (o.kind === "renew" && typeof o.loanId === "string")
    return { kind: "renew", loanId: o.loanId };
  throw new DomainError("invalid_state", "Unknown proposal");
}

/** The actor's own action. Anyone else's, staff included, is not_found so ids don't leak. */
async function ownAction(db: Db, actor: Actor, id: string): Promise<Row> {
  if (!UUID.test(id)) throw new DomainError("not_found");
  const [row] = await db
    .select()
    .from(aiAction)
    .where(
      and(
        eq(aiAction.id, id),
        eq(aiAction.libraryId, actor.libraryId),
        eq(aiAction.memberId, actor.memberId),
      ),
    );
  if (!row) throw new DomainError("not_found");
  return row;
}

export async function createProposal(
  db: Db,
  actor: Actor,
  input: ProposalInput,
  now = new Date(),
): Promise<ProposalRecord> {
  if (input.kind === "hold") {
    await getEdition(db, actor.libraryId, input.editionId, readerBand(actor));
  } else {
    const l = await getLoan(db, actor, input.loanId, now);
    if (l.memberId !== actor.memberId || l.returnedAt)
      throw new DomainError("not_found");
  }
  const [row] = await db
    .insert(aiAction)
    .values({
      libraryId: actor.libraryId,
      memberId: actor.memberId,
      kind: input.kind,
      payload: input,
      expiresAt: new Date(now.getTime() + PROPOSAL_TTL_MS),
    })
    .returning();
  if (!row) throw new Error("ai_action insert returned nothing");
  return record(row);
}

export async function confirmProposal(
  db: Db,
  actor: Actor,
  id: string,
  now = new Date(),
): Promise<ConfirmResult> {
  const row = await ownAction(db, actor, id);
  if (row.status === "pending" && row.expiresAt <= now) {
    await db
      .update(aiAction)
      .set({ status: "expired" })
      .where(and(eq(aiAction.id, id), eq(aiAction.status, "pending")));
    throw new DomainError(
      "action_not_pending",
      "This suggestion has expired. Ask again for a fresh slip.",
    );
  }
  if (row.status !== "pending") throw new DomainError("action_not_pending");

  return inTransaction(db, async (tx) => {
    const [locked] = await tx
      .select()
      .from(aiAction)
      .where(and(eq(aiAction.id, id), eq(aiAction.status, "pending")))
      .for("update");
    if (!locked) throw new DomainError("action_not_pending");
    const payload = parsePayload(locked.payload);
    const result: ConfirmResult =
      payload.kind === "hold"
        ? {
            kind: "hold",
            hold: await placeHold(tx, actor, {
              editionId: payload.editionId,
              now,
            }),
          }
        : {
            kind: "renew",
            loan: await renewLoan(tx, actor, { loanId: payload.loanId, now }),
          };
    await tx
      .update(aiAction)
      .set({
        status: "confirmed",
        confirmedAt: now,
        result:
          result.kind === "hold"
            ? { holdId: result.hold.id }
            : { loanId: result.loan.id },
      })
      .where(eq(aiAction.id, id));
    await audit(tx, actor, "ai_action.confirm", "ai_action", id, {
      kind: payload.kind,
    });
    return result;
  });
}

export async function cancelProposal(
  db: Db,
  actor: Actor,
  id: string,
  _now = new Date(),
): Promise<ProposalRecord> {
  const row = await ownAction(db, actor, id);
  if (row.status !== "pending") throw new DomainError("action_not_pending");
  const [updated] = await db
    .update(aiAction)
    .set({ status: "cancelled" })
    .where(and(eq(aiAction.id, id), eq(aiAction.status, "pending")))
    .returning();
  if (!updated) throw new DomainError("action_not_pending");
  await audit(db, actor, "ai_action.cancel", "ai_action", id, {
    kind: row.kind,
  });
  return record(updated);
}
