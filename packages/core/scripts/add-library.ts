// Adds an empty library: pnpm library:add --slug=north-campus --name="North Campus Library"
// Optional: --timezone=Asia/Kolkata --pickup-shelf=H-1 --admin="Asha Rao" (the first person at the
// desk: prints their card number and a one-time setup code)
import { parseArgs } from "node:util";
import { createCirculationDb } from "@kosha/db/client";
import { loadEnv, requireEnv } from "../../db/scripts/env";
import { createFirstAdmin } from "../src/accounts";
import type { Db } from "../src/context";
import { isDomainError } from "../src/errors";
import { createLibrary } from "../src/libraries";

loadEnv();
const { values } = parseArgs({
  // pnpm passes a bare "--" through.
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    slug: { type: "string" },
    name: { type: "string" },
    timezone: { type: "string" },
    "pickup-shelf": { type: "string" },
    admin: { type: "string" },
  },
});
if (!values.slug || !values.name) {
  console.error(
    'Usage: pnpm library:add --slug=north --name="North Library" --admin="Asha Rao"',
  );
  process.exit(1);
}
const circ = createCirculationDb(requireEnv("DATABASE_URL_CIRCULATION"), 1);
try {
  const lib = await createLibrary(circ.db as unknown as Db, {
    slug: values.slug,
    name: values.name,
    timezone: values.timezone,
    pickupShelf: values["pickup-shelf"],
  });
  console.log(`added ${lib.name} (${lib.slug}), ${lib.timezone}`);
  if (values.admin) {
    const first = await createFirstAdmin(circ.db as unknown as Db, {
      libraryId: lib.id,
      displayName: values.admin,
    });
    console.log(
      `first admin ${first.member.displayName}: card ${first.member.cardNumber}, setup code ${first.setupCode}`,
    );
    console.log(
      "  It works once, for 7 days, at /sign-in?setup. It is not stored: keep this line until it is used.",
    );
  }
  console.log(
    `To serve it, add <its address>=${lib.slug} to KOSHA_LIBRARY_HOSTS and redeploy.`,
  );
} catch (err) {
  if (!isDomainError(err)) throw err;
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await circ.pool.end();
}
