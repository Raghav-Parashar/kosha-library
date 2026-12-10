/** Parses a text/event-stream body into its events' JSON data. */
// biome-ignore lint/suspicious/noExplicitAny: test convenience
export function parseSse(body: string): { event: string; data: any }[] {
  return body
    .split("\n\n")
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split("\n");
      const event =
        lines
          .find((l) => l.startsWith("event:"))
          ?.slice(6)
          .trim() ?? "message";
      const data = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("\n");
      return { event, data: data ? JSON.parse(data) : null };
    });
}
