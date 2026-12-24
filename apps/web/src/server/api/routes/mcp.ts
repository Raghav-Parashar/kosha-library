// The read-only catalogue over MCP (see server/mcp.ts). Public, like the search page.
import { serveMcp } from "../../mcp";
import type { App } from "../context";
import { clientIp, rateLimit } from "../guards";

export function registerMcp(app: App) {
  app.all("/mcp", async (c) => {
    await rateLimit(c, "mcp", clientIp(c));
    return serveMcp(c.get("deps"), c.get("libraryId"), c.req.raw);
  });
}
