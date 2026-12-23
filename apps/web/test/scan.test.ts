import { describe, expect, it } from "vitest";
import { booklandIsbn, makeLock } from "@/components/scan/isbn";

describe("phone scanner: which barcodes are books", () => {
  it("accepts a Bookland EAN-13 with a right check digit", () => {
    expect(booklandIsbn("9780143414926")).toBe("9780143414926");
    expect(booklandIsbn("979-10-90636-07-1")).toBe("9791090636071");
  });
  it("ignores other EAN-13s, wrong check digits and short codes", () => {
    expect(booklandIsbn("5901234123457")).toBeNull(); // a grocery barcode
    expect(booklandIsbn("9780143414927")).toBeNull();
    expect(booklandIsbn("51995")).toBeNull(); // a price add-on
    expect(booklandIsbn("014341492X")).toBeNull(); // ISBN-10s are never barcodes
  });
});

describe("phone scanner: a value locks on two reads in a row", () => {
  it("needs the same read twice, and a gap or a different read resets it", () => {
    const lock = makeLock();
    expect(lock("9780143414926")).toBeNull();
    expect(lock("9780143414926")).toBe("9780143414926");
    expect(lock(null)).toBeNull();
    expect(lock("9780143414926")).toBeNull();
    expect(lock("9781786330895")).toBeNull();
    expect(lock("9781786330895")).toBe("9781786330895");
  });
});
