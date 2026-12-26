// Every librarian tool call goes in the audit log (spec §8): which tools ran, whether each worked and
// which slips came of it. Never what was asked or which book, so the log is no reading history.
import type { LibrarianTools, Source } from "@kosha/ai";
import { type Actor, audit, type Db } from "@kosha/core";

export function auditedTools(tools: LibrarianTools, db: Db, actor: Actor) {
  const calls: { tool: string; ok: boolean; actionId?: string }[] = [];
  const logged = Object.fromEntries(
    Object.entries(tools).map(([tool, run]) => [
      tool,
      async (...args: unknown[]) => {
        const call: (typeof calls)[number] = { tool, ok: false };
        calls.push(call);
        const result = await (run as (...a: unknown[]) => Promise<unknown>)(
          ...args,
        );
        call.ok = true;
        if (result && typeof result === "object" && "actionId" in result)
          call.actionId = String(result.actionId);
        return result;
      },
    ]),
  ) as unknown as LibrarianTools;

  return {
    calls: calls as readonly { tool: string; ok: boolean }[],
    tools: logged,
    /** One row per turn. The answer has gone out already, so a failed write is only reported. */
    async record(source: Source | "stopped", cached = false) {
      if (calls.length === 0) return;
      try {
        await audit(db, actor, "ai.tools", "ai_turn", crypto.randomUUID(), {
          source,
          ...(cached ? { cached } : {}),
          calls,
        });
      } catch (err) {
        console.warn("[ai] audit failed", { name: (err as Error)?.name });
      }
    },
  };
}
