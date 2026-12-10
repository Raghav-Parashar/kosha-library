// Reads the librarian's server-sent events from a fetch Response (POST, so not EventSource).
import type { LibrarianEvent } from "@kosha/ai";

export async function* readEvents(
  res: Response,
): AsyncGenerator<LibrarianEvent> {
  const reader = res.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) return;
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let end = buf.indexOf("\n\n");
    while (end !== -1) {
      const block = buf.slice(0, end);
      buf = buf.slice(end + 2);
      const data = block
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data) yield JSON.parse(data) as LibrarianEvent;
      end = buf.indexOf("\n\n");
    }
  }
}
