import { describe, expect, it } from "vitest";
import { askItem, matchRooms, step } from "@/components/chrome/palette";

describe("command drawer", () => {
  it("finds rooms by the start of a name or a keyword", () => {
    expect(matchRooms("renew", false).map((r) => r.href)).toEqual(["/shelf"]);
    expect(matchRooms("MARC", true).map((r) => r.href)).toEqual([
      "/desk/drafts",
    ]);
    expect(matchRooms("pick sh", true)[0]?.href).toBe("/desk/holds");
  });
  it("never offers staff rooms to members", () => {
    expect(matchRooms("", false).some((r) => r.href.startsWith("/desk"))).toBe(
      false,
    );
  });
  it("takes any words to the enquiry desk, safely encoded", () => {
    expect(askItem("  ")).toEqual([]);
    expect(askItem("c++ & you")[0]?.href).toBe("/ask?q=c%2B%2B+%26+you");
  });
  it("wraps the highlight", () => {
    expect(step(2, 1, 3)).toBe(0);
    expect(step(0, -1, 3)).toBe(2);
    expect(step(0, 1, 0)).toBe(-1);
  });
});
