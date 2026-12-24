import { hold, loan, searchLog } from "@kosha/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryRateLimiter } from "@/server/api/rate-limit";
import { apiHarness } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(() => h.close());

const headers = { accept: "application/json, text/event-stream" };

/** A JSON-RPC call; the reply may come as plain JSON or as one server-sent event. */
async function rpc(
  method: string,
  params: unknown,
  opts: { cookie?: string } = {},
) {
  const r = await h.call("POST", "/mcp", {
    headers,
    body: { jsonrpc: "2.0", id: 1, method, params },
    ...opts,
  });
  const data =
    typeof r.json === "string"
      ? JSON.parse(/^data: (.*)$/m.exec(r.json)?.[1] ?? "null")
      : r.json;
  return { status: r.status, data };
}
async function tool(name: string, args: unknown, opts = {}) {
  const { data } = await rpc("tools/call", { name, arguments: args }, opts);
  const text = data.result?.content?.[0]?.text ?? "";
  return { isError: data.result?.isError === true, text, data };
}

describe("catalogue over MCP", () => {
  it("introduces itself", async () => {
    const { status, data } = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(status).toBe(200);
    expect(data.result.serverInfo.name).toBe("kosha-catalogue");
  });

  it("offers three tools, all read-only", async () => {
    const { data } = await rpc("tools/list", {});
    const tools = data.result.tools as {
      name: string;
      annotations: { readOnlyHint: boolean };
    }[];
    expect(tools.map((t) => t.name).sort()).toEqual([
      "get_book",
      "search_catalog",
      "similar_books",
    ]);
    expect(tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
  });

  it("finds a book, tells about it and offers others like it", async () => {
    const found = JSON.parse(
      (await tool("search_catalog", { query: "wild robot" })).text,
    );
    const { workId } = found.books[0];
    expect(workId).toMatch(/^kosha:/);
    const about = JSON.parse((await tool("get_book", { workId })).text);
    expect(about.copies).toBeGreaterThan(0);
    if (about.estimatedWait)
      expect(typeof about.estimatedWait.demoEstimate).toBe("boolean");
    const like = JSON.parse((await tool("similar_books", { workId })).text);
    expect(like.books.length).toBeGreaterThan(0);
    expect(like.books.map((b: { workId: string }) => b.workId)).not.toContain(
      workId,
    );
  });

  it("refuses unknown books and bad input without internals", async () => {
    const r = await tool("get_book", { workId: "kosha:nope" });
    expect(r).toMatchObject({
      isError: true,
      text: "This library doesn't hold that book.",
    });
    const bad = await tool("search_catalog", { query: "" });
    expect(bad.isError || bad.data.error).toBeTruthy();
  });

  it("gives a signed-in member nothing more, and changes no loans or holds", async () => {
    const counts = async () => [
      await h.db.$count(loan),
      await h.db.$count(hold),
    ];
    const before = await counts();
    const { cookie } = await h.signIn("aisha");
    const args = { workId: "kosha:the-wild-robot" };
    const mine = await tool("get_book", args, { cookie });
    expect(mine.text).toBe((await tool("get_book", args)).text);
    expect(mine.text).not.toMatch(/aisha|ravi|member|card/i);
    expect(await counts()).toEqual(before);
    expect(await h.db.$count(searchLog)).toBeGreaterThan(0);
  });

  it("refuses other websites' origins and floods", async () => {
    const body = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };
    const evil = await h.call("POST", "/mcp", {
      headers: { ...headers, origin: "https://evil.example" },
      body,
    });
    expect(evil.status).toBe(403);
    const limited = await apiHarness({ rateLimiter: new MemoryRateLimiter() });
    try {
      let last = 0;
      for (let i = 0; i < 61; i++)
        last = (await limited.call("POST", "/mcp", { headers, body })).status;
      expect(last).toBe(429);
    } finally {
      await limited.close();
    }
  });
});
