// Every /api/v1 request goes to the Hono app in src/server/api.
import { connection } from "next/server";
import { getApiHandler } from "@/server/api";

async function handle(request: Request): Promise<Response> {
  // Always per request: no prerendering or caching of API responses.
  await connection();
  return getApiHandler()(request);
}

export {
  handle as DELETE,
  handle as GET,
  handle as OPTIONS,
  handle as PATCH,
  handle as POST,
  handle as PUT,
};
