import { describe, expect, it } from "vitest";
import {
  referencedIds,
  stripUnknownTokens,
  TokenFilter,
  WORK_ID,
} from "../src/tokens";

const allowed = new Set(["kosha:klara-and-the-sun", "OL123W"]);

describe("work tokens", () => {
  it("accepts Open Library and kosha ids only", () => {
    expect(WORK_ID.test("OL123W")).toBe(true);
    expect(WORK_ID.test("kosha:the-wild-robot")).toBe(true);
    expect(WORK_ID.test("kosha:../etc")).toBe(false);
    expect(WORK_ID.test("ISBN9780")).toBe(false);
  });

  it("lists referenced ids in order, once each", () => {
    expect(
      referencedIds(
        "[[work:OL123W]] and [[work:kosha:a]] then [[work:OL123W]]",
      ),
    ).toEqual(["OL123W", "kosha:a"]);
  });

  it("drops tokens whose id no tool returned", () => {
    expect(
      stripUnknownTokens(
        "Try [[work:kosha:klara-and-the-sun]] or [[work:OL999W]], both lovely.",
        allowed,
      ),
    ).toBe("Try [[work:kosha:klara-and-the-sun]] or, both lovely.");
  });

  it("holds back a token split across stream chunks", () => {
    const f = new TokenFilter(() => allowed);
    expect(f.push("Read [[wo")).toBe("Read ");
    expect(f.push("rk:OL1")).toBe("");
    expect(f.push("23W]] now")).toBe("[[work:OL123W]] now");
    expect(f.flush()).toBe("");
  });

  it("drops an unknown token that arrives in pieces", () => {
    const f = new TokenFilter(() => allowed);
    expect(f.push("See [[work:OL9")).toBe("See ");
    expect(f.push("99W]].")).toBe(".");
  });

  it("counts the tokens it drops", () => {
    const f = new TokenFilter(() => allowed);
    expect(f.dropped).toBe(0);
    f.push("See [[work:OL123W]] and [[work:OL9");
    expect(f.dropped).toBe(0);
    f.push("99W]] and [[work:kosha:../x]]");
    expect(f.dropped).toBe(2);
    f.flush();
    expect(f.dropped).toBe(2);
  });

  it("releases a lone [ at the end once the next chunk shows it is not a token", () => {
    const f = new TokenFilter(() => allowed);
    expect(f.push("a [")).toBe("a ");
    expect(f.push("b]")).toBe("[b]");
  });

  it("holds back a trailing [ even after a complete token, so an unknown token cannot leak", () => {
    const f = new TokenFilter(() => allowed);
    expect(f.push("See [[work:OL123W]] [")).toBe("See [[work:OL123W]] ");
    expect(f.push("[work:OL999W]]")).toBe("");
    expect(f.flush()).toBe("");
  });

  it("does not leave a double space where a dropped token sat between chunks", () => {
    const f = new TokenFilter(() => allowed);
    expect(f.push("or ")).toBe("or ");
    expect(f.push("[[work:OL999W]] ")).toBe("");
    expect(f.push("today.")).toBe("today.");
  });

  it("releases an unclosed [[ after 140 characters", () => {
    const f = new TokenFilter(() => allowed);
    expect(f.push(`[[${"x".repeat(150)}`)).toBe(`[[${"x".repeat(150)}`);
  });
});
