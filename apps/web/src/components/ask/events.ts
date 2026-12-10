// Reads the librarian's server-sent events from a fetch Response (POST, so not EventSource).
import type { LibrarianEvent } from "@kosha/ai";

function parseBlock(block: string): LibrarianEvent | null {
  const data = block
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  try {
    return JSON.parse(data) as LibrarianEvent;
  } catch {
    return null;
  }
}

export async function* readEvents(
  res: Response,
): AsyncGenerator<LibrarianEvent> {
  const reader = res.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) return;
  let buf = "";
  let warned = false;
  let finished = false;
  const next = (block: string): LibrarianEvent | null => {
    const e = parseBlock(block);
    if (!e && block.includes("data:") && !warned) {
      warned = true;
      console.warn("[ask] skipped a malformed event");
    }
    return e;
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      buf = (buf + value).replace(/\r\n/g, "\n");
      let end = buf.indexOf("\n\n");
      while (end !== -1) {
        const block = buf.slice(0, end);
        buf = buf.slice(end + 2);
        const e = next(block);
        if (e) yield e;
        end = buf.indexOf("\n\n");
      }
    }
    if (buf.trim()) {
      const e = next(buf);
      if (e) yield e;
    }
  } finally {
    if (finished) reader.releaseLock();
    else await reader.cancel().catch(() => {});
  }
}
