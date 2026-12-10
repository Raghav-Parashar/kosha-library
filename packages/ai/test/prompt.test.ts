import { describe, expect, it } from "vitest";
import { INSTRUCTIONS } from "../src/prompt";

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

  it("keeps slips and narration out of the answer", () => {
    expect(INSTRUCTIONS).toContain(
      "- Only mention a slip after propose_hold or propose_renewal has returned slipReady.",
    );
    expect(INSTRUCTIONS).toContain(
      "- Call the tools you need before writing anything; write only the final answer.",
    );
  });
});
