import { describe, expect, it } from "vitest";
import { INSTRUCTIONS, MAX_HISTORY, modelMessages } from "../src/prompt";
import type { Turn } from "../src/types";

describe("modelMessages", () => {
  it("sends only the last four turns of history", () => {
    const history: Turn[] = Array.from({ length: 6 }, (_, n) => ({
      role: n % 2 ? "librarian" : "member",
      text: `turn ${n}`,
    }));
    const sent = modelMessages(history, "now");
    expect(MAX_HISTORY).toBe(4);
    expect(sent).toHaveLength(5);
    expect(sent[0]).toMatchObject({ content: "turn 2" });
  });

  it("drops turns that are empty once cleaned", () => {
    const sent = modelMessages(
      [
        { role: "member", text: "Is Godaan in?" },
        { role: "librarian", text: " \u200b " },
        { role: "member", text: "" },
        { role: "librarian", text: "Yes, on the shelf." },
      ],
      "Thanks",
    );
    expect(sent).toEqual([
      { role: "user", content: "Is Godaan in?" },
      { role: "assistant", content: "Yes, on the shelf." },
      { role: "user", content: "Thanks" },
    ]);
  });

  it("starts with the member: leading librarian turns are dropped", () => {
    const sent = modelMessages(
      [
        { role: "librarian", text: "Earlier answer." },
        { role: "member", text: "Is Godaan in?" },
        { role: "librarian", text: "Yes." },
      ],
      "Thanks",
    );
    expect(sent[0]).toEqual({ role: "user", content: "Is Godaan in?" });
    expect(sent).toHaveLength(3);
  });

  it("drops a librarian turn left first by the history cut", () => {
    const history: Turn[] = Array.from({ length: 5 }, (_, n) => ({
      role: n % 2 ? "librarian" : "member",
      text: `turn ${n}`,
    }));
    // The last four turns start with a librarian turn ("turn 1").
    const sent = modelMessages(history, "now");
    expect(sent[0]).toEqual({ role: "user", content: "turn 2" });
  });
});

describe("INSTRUCTIONS", () => {
  it("asks for English unless the member writes in Devanagari", () => {
    expect(INSTRUCTIONS).toContain(
      "- Reply in English. Use Hindi only when the member's own message is written in Devanagari.",
    );
    expect(INSTRUCTIONS).not.toContain("Reply in Hindi only if");
  });

  it("asks for bare book tokens", () => {
    expect(INSTRUCTIONS).toContain(
      "- Write each book as [[work:ID]] exactly, with no quotes or other punctuation around it.",
    );
  });

  it("never lets the model name what no tool returned", () => {
    expect(INSTRUCTIONS).toContain(
      "- Never name a book, author or date that a tool did not return in this turn.",
    );
  });

  it("asks for book ids from this turn's tools only", () => {
    expect(INSTRUCTIONS).toContain(
      "- Book ids are valid only from tool results in this turn; call search_catalog or my_loans again rather than reusing an id from earlier messages.",
    );
  });

  it("keeps slips and narration out of the answer", () => {
    expect(INSTRUCTIONS).toContain(
      "- Only mention a slip after propose_hold or propose_renewal has returned slipReady.",
    );
    expect(INSTRUCTIONS).toContain(
      "- Call the tools you need before writing anything; write only the final answer.",
    );
  });
});
