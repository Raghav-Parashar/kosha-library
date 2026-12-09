import { fileURLToPath } from "node:url";

export function migrationsFolder(
  database: "circulation" | "discovery",
): string {
  return fileURLToPath(new URL(`../drizzle/${database}`, import.meta.url));
}
