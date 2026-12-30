import { describe, expect, it } from "vitest";
import { routeMessage } from "../src/router";

describe("routeMessage", () => {
  it.each([
    ["Do you have Klara and the Sun?", "find", "Klara and the Sun"],
    ["books by Premchand", "find", "Premchand"],
    ["Is Atomic Habits available?", "availability", "Atomic Habits"],
    ["how long is the wait for Atomic Habits", "availability", "Atomic Habits"],
    ["Can I reserve Klara and the Sun", "hold", "Klara and the Sun"],
    [
      "Place a hold on The Psychology of Money please",
      "hold",
      "The Psychology of Money",
    ],
    ["Something like The Wild Robot", "recommend", "The Wild Robot"],
    ["If I liked Godaan what should I read next?", "recommend", "Godaan"],
    ["Renew Clean Code", "renew", "Clean Code"],
    ["What's due this week?", "my_loans", ""],
    ["my loans", "my_loans", ""],
    ["machine learning", "find", "machine learning"],
    ["hello", "general", ""],
    [
      "something like the wild robot for my 12 year old cousin",
      "recommend",
      "the wild robot",
    ],
    ["Renew my Godaan", "renew", "Godaan"],
    ["books on machine learning for a beginner", "find", "machine learning"],
    ["Is there a wait for the wild robot?", "availability", "the wild robot"],
    [
      "Is Klara and the Sun available? Can you hold it for me?",
      "hold",
      "Klara and the Sun",
    ],
    ["Do you have Godaan? I need it for class.", "find", "Godaan"],
    ["books by J. K. Rowling", "find", "J K Rowling"],
    [
      "Is Mr. Penumbra's 24-Hour Bookstore available?",
      "availability",
      "Mr Penumbra's 24-Hour Bookstore",
    ],
    ["Do you have Mrs. Dalloway?", "find", "Mrs Dalloway"],
    ["what fines do I owe?", "my_fines", ""],
    ["do I have any late fees", "my_fines", ""],
    ["when is the library open tomorrow?", "opening", "tomorrow"],
    ["Are you open on Sunday?", "opening", "sunday"],
    ["library timings", "opening", ""],
    ["how many books can I borrow", "rules", ""],
    ["how long can I keep a book?", "rules", ""],
    ["how much is the fine for a late book?", "rules", ""],
    ["show my holds", "my_holds", ""],
    ["is anything ready for me", "my_holds", ""],
    ["where can I find Godaan?", "availability", "Godaan"],
    ["python books", "find", "python"],
    ["recommend a hindi novel", "recommend", "hindi"],
    // Titles that sound like questions about the library stay titles.
    ["Is A Fine Balance available?", "availability", "Fine Balance"],
    ["Do you have Open?", "find", "Open"],
    ["The Midnight Library", "find", "The Midnight Library"],
    ["Hold Me Tight", "hold", "Tight"],
    ["my hold on Dune", "hold", "Dune"],
  ] as const)("%s → %s (%s)", (message, intent, query) => {
    expect(routeMessage(message)).toEqual({ intent, query });
  });
});
