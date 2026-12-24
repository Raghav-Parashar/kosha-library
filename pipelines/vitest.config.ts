import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Each file runs an in-process Postgres (PGlite); one file at a time keeps memory modest.
    fileParallelism: false,
  },
});
