// The privacy centre acts only on the member's own record.
import { loan, readingLog } from "@kosha/db";
import { and, count, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readingLogFor } from "../src/history";
import {
  deleteMyHistory,
  exportMyData,
  privacyStatus,
  setHistoryOptIn,
} from "../src/privacy";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;

describe("privacy centre", () => {
  it("history off hides the log at once; on shows it again", async () => {
    expect((await privacyStatus(t.db, t.aisha)).historyOptIn).toBe(true);
    const off = await setHistoryOptIn(t.db, t.aisha, false);
    expect(off.historyOptIn).toBe(false);
    expect((await readingLogFor(t.db, t.aisha)).items).toEqual([]);
    expect(off.loggedReads).toBeGreaterThan(0);
    await setHistoryOptIn(t.db, t.aisha, true);
    expect((await readingLogFor(t.db, t.aisha)).items.length).toBeGreaterThan(
      0,
    );
  });

  it("export holds your own loans, holds, fines and log, and no one else's ids", async () => {
    const x = await exportMyData(t.db, t.aisha, demoNow());
    expect(x.member).toMatchObject({
      displayName: "Aisha S.",
      cardNumber: "CL-S-24-0142",
    });
    expect(x.loans.length).toBeGreaterThan(0);
    expect(x.holds.length).toBeGreaterThan(0);
    expect(x.readingLog.length).toBeGreaterThan(0);
    expect(JSON.stringify(x)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it("delete removes your log and unlinks your returns; loans you hold and others' data stay", async () => {
    const othersLogs = await n(
      t.db
        .select({ n: count() })
        .from(readingLog)
        .where(ne(readingLog.memberId, t.aisha.memberId)),
    );
    const active = await n(
      t.db
        .select({ n: count() })
        .from(loan)
        .where(
          and(eq(loan.memberId, t.aisha.memberId), isNull(loan.returnedAt)),
        ),
    );
    const r = await deleteMyHistory(t.db, t.aisha);
    expect(r.deletedReads).toBeGreaterThan(0);
    const s = await privacyStatus(t.db, t.aisha);
    expect(s).toMatchObject({ loggedReads: 0, linkedReturns: 0 });
    expect(
      await n(
        t.db
          .select({ n: count() })
          .from(loan)
          .where(
            and(
              eq(loan.memberId, t.aisha.memberId),
              isNotNull(loan.returnedAt),
            ),
          ),
      ),
    ).toBe(0);
    expect(
      await n(
        t.db
          .select({ n: count() })
          .from(loan)
          .where(
            and(eq(loan.memberId, t.aisha.memberId), isNull(loan.returnedAt)),
          ),
      ),
    ).toBe(active);
    expect(
      await n(
        t.db
          .select({ n: count() })
          .from(readingLog)
          .where(ne(readingLog.memberId, t.aisha.memberId)),
      ),
    ).toBe(othersLogs);
  });
});
