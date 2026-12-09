import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/circulation/auth.ts", "./src/circulation/schema.ts"],
  out: "./drizzle/circulation",
  dbCredentials: { url: process.env.DATABASE_URL_CIRCULATION ?? "" },
});
