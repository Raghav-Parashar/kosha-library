// Error reports to Sentry (free tier) over its plain HTTP envelope endpoint: no SDK, nothing in the
// browser. A report says what broke and where in the code, never the error's message: a database
// error's message carries the query and its values, and those can be a reader's. Server-only.

const TIMEOUT_MS = 1500;
const MAX_FRAMES = 50;

/** Where an error came from. `path` may be a raw URL path; ids and the query are taken out. */
export interface ErrorPlace {
  method?: string;
  path?: string;
  /** "api", "render", "route", "action"… */
  kind: string;
  digest?: string;
}
/** Never throws, and never waits longer than TIMEOUT_MS. */
export type ErrorReporter = (err: unknown, at: ErrorPlace) => Promise<void>;

/** The path with anything that could name a record or a book replaced. */
export function safePath(path: string): string {
  return (path.split(/[?#]/)[0] ?? "")
    .split("/")
    .map((s) => (s === "v1" || /^[a-z-]*$/.test(s) ? s : ":id"))
    .join("/")
    .replace(/(\/(?:book|works|search|isbn))\/[^/]+/g, "$1/:id")
    .slice(0, 200);
}

interface Frame {
  function?: string;
  filename: string;
  lineno: number;
  colno: number;
  in_app: boolean;
}

/** V8 stack lines as Sentry frames, oldest call first. The message is cut off before reading. */
export function framesOf(err: Error): Frame[] {
  const stack = err.stack ?? "";
  const at = err.message ? stack.indexOf(err.message) : -1;
  const calls = at === -1 ? stack : stack.slice(at + err.message.length);
  const frames: Frame[] = [];
  for (const line of calls.split("\n")) {
    const m = /^\s+at (?:(.+) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);
    if (!m) continue;
    const filename = m[2] as string;
    frames.push({
      ...(m[1] ? { function: m[1].slice(0, 200) } : {}),
      filename: filename.slice(0, 300),
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !/node_modules|^node:/.test(filename),
    });
  }
  return frames.slice(0, MAX_FRAMES).reverse();
}

const word = (v: unknown) =>
  typeof v === "string" && /^[\w.-]{1,60}$/.test(v) ? v : undefined;

function exceptionOf(err: unknown) {
  if (!(err instanceof Error)) return { type: "NonError" };
  const frames = framesOf(err);
  return {
    type: word(err.name) ?? "Error",
    ...(frames.length ? { stacktrace: { frames } } : {}),
  };
}

/** The event as sent. Exported so a test can hold it to what may leave the server. */
export function errorEvent(
  err: unknown,
  at: ErrorPlace,
  meta: { id: string; now: Date; environment: string; release?: string },
) {
  // Drizzle wraps the driver's error; its code (23505, ECONNREFUSED) says most of what matters.
  const cause = err instanceof Error ? err.cause : undefined;
  const code = word(
    (err as { code?: unknown } | null)?.code ??
      (cause as { code?: unknown } | undefined)?.code,
  );
  return {
    event_id: meta.id,
    timestamp: meta.now.toISOString(),
    platform: "node",
    level: "error",
    environment: meta.environment,
    ...(meta.release ? { release: meta.release } : {}),
    ...(at.path ? { transaction: safePath(at.path) } : {}),
    tags: {
      kind: at.kind,
      ...(at.method ? { method: at.method } : {}),
      ...(code ? { code } : {}),
      ...(word(at.digest) ? { digest: word(at.digest) } : {}),
    },
    exception: {
      // Oldest first: the cause, then what it became.
      values: [
        ...(cause instanceof Error ? [exceptionOf(cause)] : []),
        exceptionOf(err),
      ],
    },
  };
}

/** The envelope endpoint and public key in a DSN, or null when it isn't one. */
export function parseDsn(dsn: string): { url: string; key: string } | null {
  try {
    const u = new URL(dsn);
    const cut = u.pathname.lastIndexOf("/");
    const project = u.pathname.slice(cut + 1);
    if (!u.username || !/^\d+$/.test(project)) return null;
    return {
      url: `${u.protocol}//${u.host}${u.pathname.slice(0, cut)}/api/${project}/envelope/`,
      key: u.username,
    };
  } catch {
    return null;
  }
}

export function sentryReporter(
  config: { dsn: string; environment: string; release?: string | undefined },
  fetcher: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): ErrorReporter | undefined {
  const to = parseDsn(config.dsn);
  if (!to) {
    console.warn("[errors] SENTRY_DSN is not a DSN; errors are only logged");
    return undefined;
  }
  // After a 429, stay quiet until Sentry says it will listen again.
  let quietUntil = 0;
  return async (err, at) => {
    const time = now();
    if (time.getTime() < quietUntil) return;
    try {
      const id = crypto.randomUUID().replaceAll("-", "");
      const event = JSON.stringify(
        errorEvent(err, at, {
          id,
          now: time,
          environment: config.environment,
          ...(config.release ? { release: config.release } : {}),
        }),
      );
      const res = await fetcher(to.url, {
        method: "POST",
        headers: {
          "content-type": "application/x-sentry-envelope",
          "x-sentry-auth": `Sentry sentry_version=7, sentry_client=kosha/1.0, sentry_key=${to.key}`,
        },
        body: `${JSON.stringify({ event_id: id, sent_at: time.toISOString() })}\n${JSON.stringify({ type: "event", length: Buffer.byteLength(event) })}\n${event}\n`,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 429)
        quietUntil =
          time.getTime() +
          (Number(res.headers.get("retry-after")) || 60) * 1000;
      if (!res.ok) console.warn("[errors] not sent", { status: res.status });
    } catch (e) {
      console.warn("[errors] not sent", { name: (e as Error)?.name });
    }
  };
}
