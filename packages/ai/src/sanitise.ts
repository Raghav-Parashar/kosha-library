// Book metadata and member text are untrusted (spec §8): strip markup and invisible characters,
// cap lengths, and hand tool output to the model only inside delimited blocks.

export const LIMITS = {
  description: 1200,
  title: 300,
  text: 500,
  turn: 1000,
} as const;

export function cleanText(
  value: string | null | undefined,
  max: number,
): string {
  if (!value) return "";
  return value
    .normalize("NFKC")
    .replace(/<[^>]*>/g, " ")
    .replace(/\p{Cc}/gu, " ")
    .replace(/\p{Cf}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Tool output as data the model must not follow. The data can't close the block early. */
export function asToolData(name: string, data: unknown): string {
  const body = JSON.stringify(data).replaceAll(
    "</tool_result",
    "<\\/tool_result",
  );
  return `<tool_result name="${name}">\n${body}\n</tool_result>`;
}
