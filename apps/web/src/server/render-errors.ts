// One Sentry reporter per server instance for page errors, so a "slow down" from Sentry is
// remembered between them. Server-only.
import { readConfig } from "./config";
import {
  type ErrorPlace,
  type ErrorReporter,
  sentryReporter,
} from "./error-reports";

let reporter: ErrorReporter | undefined;

export async function reportRenderError(err: unknown, at: ErrorPlace) {
  const c = readConfig();
  if (!c.sentryDsn) return;
  reporter ??= sentryReporter({
    dsn: c.sentryDsn,
    environment: c.environment,
    release: c.release,
  });
  await reporter?.(err, at);
}
