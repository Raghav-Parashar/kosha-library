import { describe, expect, it, vi } from "vitest";
import { firstFound } from "@/server/isbn-lookup";

const book = { title: "Godaan", authors: ["Premchand"] };

describe("firstFound", () => {
  it("asks the next catalogue only when the first fails or knows nothing", async () => {
    const loc = vi.fn(async () => book);
    const down = firstFound([
      ["openlibrary", async () => Promise.reject(new Error("timeout"))],
      ["loc", loc],
    ]);
    expect(await down("9788126415342")).toEqual({ ...book, source: "loc" });
    loc.mockClear();
    const up = firstFound([
      ["openlibrary", async () => book],
      ["loc", loc],
    ]);
    expect(await up("9788126415342")).toMatchObject({ source: "openlibrary" });
    expect(loc).not.toHaveBeenCalled();
  });

  it("finds nothing when no catalogue does", async () => {
    const none = firstFound([
      ["openlibrary", async () => null],
      ["loc", async () => ({ title: "", authors: [] })],
    ]);
    expect(await none("9788126415342")).toBeNull();
  });
});
