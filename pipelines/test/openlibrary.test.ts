import { describe, expect, it } from "vitest";
import {
  cleanDescription,
  matchWork,
  mergeSubjects,
  plain,
  type SearchDoc,
} from "../src/openlibrary";

const doc = (n: number, d: Partial<SearchDoc>): SearchDoc => ({
  key: `/works/OL${n}W`,
  title: "The God of Small Things",
  author_name: ["Arundhati Roy"],
  ...d,
});
const roy = { title: "The God of Small Things", authors: ["Arundhati Roy"] };

describe("matchWork", () => {
  it("takes the most-read record of the same book", () => {
    const m = matchWork(roy, [
      doc(1, { readinglog_count: 0 }),
      doc(2, { readinglog_count: 1493 }),
    ]);
    expect(m?.key).toBe("/works/OL2W");
  });
  it("refuses study guides, other authors and odd keys", () => {
    expect(
      matchWork(roy, [
        doc(1, { title: "A Reader's Guide to the God of Small Things" }),
        doc(2, { author_name: ["Julie Mullaney"] }),
        doc(3, { key: "/books/OL3M" }),
      ]),
    ).toBeNull();
  });
  it("sees past subtitles, wherever they are kept", () => {
    const aima = {
      title: "Artificial Intelligence: A Modern Approach",
      authors: ["Stuart Russell"],
    };
    const by = { author_name: ["Stuart J. Russell", "Peter Norvig"] };
    expect(
      matchWork(aima, [
        doc(1, {
          ...by,
          title: "Artificial Intelligence",
          subtitle: "A Modern Approach",
        }),
      ])?.key,
    ).toBe("/works/OL1W");
    expect(
      matchWork(aima, [doc(1, { ...by, title: "Artificial Intelligence" })]),
    ).toBeNull();
    expect(
      matchWork({ title: "Godaan", authors: ["Premchand"] }, [
        doc(4, {
          title: "Godaan - Masterpiece of Hindi Literature",
          author_name: ["Munshi Premchand"],
        }),
      ])?.key,
    ).toBe("/works/OL4W");
  });
});

describe("untrusted text", () => {
  it("strips markup, links, source notes and hidden characters", () => {
    expect(
      cleanDescription({
        value:
          "A <b>robot</b> learns to\u200b live among [animals](http://x.test) on an island. ([source][1])\r\n\r\n----------\r\nAlso contained in: X",
      }),
    ).toBe("A robot learns to live among animals on an island.");
  });
  it("cuts long text at a sentence, and drops stubs", () => {
    const long = cleanDescription("This is one sentence of it. ".repeat(80));
    expect(long?.length).toBeLessThanOrEqual(1200);
    expect(long?.endsWith(".")).toBe(true);
    expect(cleanDescription("Good book.")).toBeNull();
    expect(cleanDescription(42)).toBeNull();
    expect(
      cleanDescription(`its a very nice book ${"and sweet ".repeat(6)}`),
    ).toBeNull();
  });
  it("keeps our subjects first and drops codes and repeats", () => {
    expect(
      mergeSubjects(
        ["Kerala"],
        [
          "kerala",
          "nyt:fiction=2011-05-08",
          "Twins",
          "Accessible book",
          "823.914",
        ],
      ),
    ).toEqual(["Kerala", "Twins"]);
  });
  it("compares without accents, articles or punctuation", () => {
    expect(plain("The Café & Bar's")).toBe("cafe and bars");
  });
});

describe("noise found in the first full import", () => {
  it("drops headings in other languages and bookshop codes", () => {
    expect(
      mergeSubjects(
        ["Résumés"],
        [
          "Théorie du signal",
          "Syste  mes d'exploitation",
          "JUVENILE FICTION / Robots",
          "Computers - Operating Systems",
          "Robots",
        ],
      ),
    ).toEqual(["Résumés", "Robots"]);
  });
  it("drops quoted reviews, footnote marks and cover credits", () => {
    const text = "A novel about a boy who starts at a new school.";
    expect(cleanDescription(`> Wizard Book n. ${text}`)).toBeNull();
    expect(cleanDescription(`A novel,[2] ${text}`)).toBe(`A novel, ${text}`);
    expect(cleanDescription(`${text}--Back cover`)).toBe(text);
    expect(cleanDescription(`# The #1 bestseller. ${text}`)).toBe(
      `The #1 bestseller. ${text}`,
    );
  });
});
