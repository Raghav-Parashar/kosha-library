// Command centre: "Order" on a buy-next row files a purchase slip. Staff only.
import { purchaseRequest } from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { editionsOnOrder, orderCopies } from "../src/purchases";
import { buyNext } from "../src/reports";
import { seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

const refused = async (p: Promise<unknown>, code: string) =>
  expect(p).rejects.toMatchObject({ code });

describe("orderCopies", () => {
  it("files an ordered purchase slip for the top buy-next title, with its queue", async () => {
    const [top] = await buyNext(t.db, t.ravi);
    expect(top).toBeDefined();
    const o = await orderCopies(t.db, t.ravi, {
      editionId: top?.editionId as string,
      copies: 3,
    });
    expect(o).toMatchObject({
      editionId: top?.editionId,
      title: top?.title,
      copies: 3,
      status: "ordered",
    });
    expect(o.note).toContain(`${top?.holds} holds`);
    const [row] = await t.db
      .select()
      .from(purchaseRequest)
      .where(eq(purchaseRequest.id, o.id));
    expect(row).toMatchObject({ status: "ordered", editionId: top?.editionId });
    expect(await editionsOnOrder(t.db, t.ravi)).toContain(top?.editionId);
  });

  it("is staff only", async () => {
    const [top] = await buyNext(t.db, t.ravi);
    await refused(
      orderCopies(t.db, t.aisha, {
        editionId: top?.editionId as string,
        copies: 1,
      }),
      "forbidden",
    );
    await refused(editionsOnOrder(t.db, t.aisha), "forbidden");
  });

  it("refuses silly counts and unknown editions", async () => {
    const [top] = await buyNext(t.db, t.ravi);
    for (const copies of [0, -1, 1.5, 51])
      await refused(
        orderCopies(t.db, t.ravi, {
          editionId: top?.editionId as string,
          copies,
        }),
        "validation_failed",
      );
    await refused(
      orderCopies(t.db, t.ravi, {
        editionId: "00000000-0000-4000-8000-000000000000",
        copies: 1,
      }),
      "not_found",
    );
  });
});
