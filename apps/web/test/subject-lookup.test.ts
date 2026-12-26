import { afterEach, describe, expect, it, vi } from "vitest";
import { subjectLookup } from "@/server/subject-lookup";

const KNOWN: Record<string, string> = {
  Movies: "Motion pictures",
  "Artificial intelligence": "Artificial intelligence",
  "Bronte, Emily": "Brontë, Emily",
};
const asked: string[] = [];
const serve = (status?: number) =>
  vi.stubGlobal("fetch", async (url: string) => {
    const label = decodeURIComponent(url.split("/label/")[1] ?? "");
    asked.push(label);
    if (status) return new Response(null, { status });
    const heading = KNOWN[label];
    return heading
      ? new Response(null, {
          status: 302,
          headers: { "x-preflabel-encoded": encodeURIComponent(heading) },
        })
      : new Response("no", { status: 404 });
  });
afterEach(() => {
  asked.length = 0;
  vi.unstubAllGlobals();
});

describe("subjectLookup", () => {
  it("finds the heading, by another name or in sentence case", async () => {
    serve();
    expect(await subjectLookup("Movies")).toBe("Motion pictures");
    expect(await subjectLookup("Artificial Intelligence")).toBe(
      "Artificial intelligence",
    );
    expect(await subjectLookup("Bronte, Emily")).toBe("Brontë, Emily");
  });
  it("says null for words it doesn't know, asking each spelling once", async () => {
    serve();
    expect(await subjectLookup("Self-help")).toBeNull();
    expect(asked).toEqual(["Self-help"]);
    expect(await subjectLookup("a/b?c")).toBeNull();
    expect(asked.slice(1)).toEqual(["a/b?c", "A/b?c"]);
  });
  it("throws when the service is troubled, so nothing is called unknown by mistake", async () => {
    for (const status of [200, 429, 503]) {
      serve(status);
      await expect(subjectLookup("Movies")).rejects.toThrow();
    }
  });
});
