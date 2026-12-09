import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/discovery/schema.ts"],
  out: "./drizzle/discovery",
  dbCredentials: { url: process.env.DATABASE_URL_DISCOVERY ?? "" },
});
