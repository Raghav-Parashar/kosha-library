// Proposals (spec §4): the AI fills in a slip; only the member's own confirm changes anything.
import { aiAction, auditLog, hold } from "@kosha/db";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { listLoans } from "../src/loans";
import {
  cancelProposal,
  confirmProposal,
  createProposal,
} from "../src/proposals";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeEach(async () => {
  t = await seededDb();
});

async function code(p: Promise<unknown>) {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
}

describe("proposals", () => {
  it("a hold proposal changes nothing until the member confirms it", async () => {
    const editionId = t.editionId("klara-and-the-sun");
    const p = await createProposal(
      t.db,
      t.aisha,
      { kind: "hold", editionId },
      demoNow(),
    );
    expect(p.status).toBe("pending");
    expect(p.expiresAt.getTime() - demoNow().getTime()).toBe(30 * 60_000);
    const before = await t.db
      .select()
      .from(hold)
      .where(
        and(eq(hold.memberId, t.aisha.memberId), eq(hold.editionId, editionId)),
      );
    expect(before).toHaveLength(0);

    const r = await confirmProposal(t.db, t.aisha, p.id, demoNow());
    expect(r.kind).toBe("hold");
    const [row] = await t.db
      .select()
      .from(aiAction)
      .where(eq(aiAction.id, p.id));
    expect(row?.status).toBe("confirmed");
    const audits = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "ai_action.confirm"));
    expect(audits).toHaveLength(1);
  });

  it("refuses a second confirm", async () => {
    const p = await createProposal(
      t.db,
      t.aisha,
      { kind: "hold", editionId: t.editionId("klara-and-the-sun") },
      demoNow(),
    );
    await confirmProposal(t.db, t.aisha, p.id, demoNow());
    expect(await code(confirmProposal(t.db, t.aisha, p.id, demoNow()))).toBe(
      "action_not_pending",
    );
  });

  it("another member, even staff, cannot see or confirm it", async () => {
    const p = await createProposal(
      t.db,
      t.aisha,
      { kind: "hold", editionId: t.editionId("klara-and-the-sun") },
      demoNow(),
    );
    expect(
      await code(
        confirmProposal(t.db, await t.otherMember(0), p.id, demoNow()),
      ),
    ).toBe("not_found");
    expect(await code(confirmProposal(t.db, t.ravi, p.id, demoNow()))).toBe(
      "not_found",
    );
    expect(await code(cancelProposal(t.db, t.ravi, p.id, demoNow()))).toBe(
      "not_found",
    );
  });

  it("expires after 30 minutes", async () => {
    const p = await createProposal(
      t.db,
      t.aisha,
      { kind: "hold", editionId: t.editionId("klara-and-the-sun") },
      demoNow(),
    );
    const later = new Date(demoNow().getTime() + 31 * 60_000);
    expect(await code(confirmProposal(t.db, t.aisha, p.id, later))).toBe(
      "action_not_pending",
    );
    const [row] = await t.db
      .select()
      .from(aiAction)
      .where(eq(aiAction.id, p.id));
    expect(row?.status).toBe("expired");
  });

  it("a core refusal leaves the proposal pending", async () => {
    // Aisha already has Godaan on loan.
    const p = await createProposal(
      t.db,
      t.aisha,
      { kind: "hold", editionId: t.editionId("godaan") },
      demoNow(),
    );
    expect(await code(confirmProposal(t.db, t.aisha, p.id, demoNow()))).toBe(
      "already_on_loan",
    );
    const [row] = await t.db
      .select()
      .from(aiAction)
      .where(eq(aiAction.id, p.id));
    expect(row?.status).toBe("pending");
  });

  it("renews the member's own loan on confirm", async () => {
    const loans = await listLoans(t.db, t.aisha, {
      status: "active",
      now: demoNow(),
    });
    const clean = loans.items.find((l) => l.edition.title === "Clean Code");
    const p = await createProposal(
      t.db,
      t.aisha,
      { kind: "renew", loanId: clean?.id as string },
      demoNow(),
    );
    const r = await confirmProposal(t.db, t.aisha, p.id, demoNow());
    expect(r.kind === "renew" && r.loan.renewals).toBe(1);
  });

  it("cannot propose renewing someone else's loan", async () => {
    const theirs = await listLoans(t.db, await t.otherMember(0), {
      status: "active",
      now: demoNow(),
    });
    expect(
      await code(
        createProposal(
          t.db,
          t.aisha,
          { kind: "renew", loanId: theirs.items[0]?.id as string },
          demoNow(),
        ),
      ),
    ).toBe("not_found");
  });

  it("cancel closes it", async () => {
    const p = await createProposal(
      t.db,
      t.aisha,
      { kind: "hold", editionId: t.editionId("klara-and-the-sun") },
      demoNow(),
    );
    expect((await cancelProposal(t.db, t.aisha, p.id, demoNow())).status).toBe(
      "cancelled",
    );
    expect(await code(confirmProposal(t.db, t.aisha, p.id, demoNow()))).toBe(
      "action_not_pending",
    );
  });
});
