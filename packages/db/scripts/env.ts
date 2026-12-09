// Loads apps/web/.env.local (then the repo .env) for CLI scripts, without overriding real env vars.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function loadEnv() {
  for (const rel of ["../../../apps/web/.env.local", "../../../.env"]) {
    const path = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(path)) process.loadEnvFile(path);
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(
      `${name} is not set. See docs/backend.md (local Postgres: pnpm db:up).`,
    );
    process.exit(1);
  }
  return value;
}
