import type { Instrumentation } from "next";

/** Errors thrown while a page renders. The API reports its own (server/api/app.ts). */
export const onRequestError: Instrumentation.onRequestError = async (
  err,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME === "edge" || !process.env.SENTRY_DSN) return;
  const { reportRenderError } = await import("@/server/render-errors");
  await reportRenderError(err, {
    kind: context.routeType,
    method: request.method,
    // The route's file path (/book/[id]), not the address: that names the book.
    path: context.routePath,
    ...(typeof err === "object" && err !== null && "digest" in err
      ? { digest: String(err.digest) }
      : {}),
  });
};
