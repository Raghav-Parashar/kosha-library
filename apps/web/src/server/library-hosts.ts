// KOSHA_LIBRARY_HOSTS: "north.example.org=north,east.example.org=east". Also read by next.config.ts.

export type LibraryHosts = Readonly<Record<string, string>>;

const PAIR = /^([a-z0-9.-]+(?::\d+)?)=([a-z0-9-]+)$/;

/** Throws on a pair it can't read: a typo must not quietly serve the wrong library. */
export function parseLibraryHosts(value: string | undefined): LibraryHosts {
  const out: Record<string, string> = {};
  for (const part of (value ?? "").split(",")) {
    const pair = part.trim().toLowerCase();
    if (!pair) continue;
    const m = PAIR.exec(pair);
    if (!m)
      throw new Error(`KOSHA_LIBRARY_HOSTS: "${pair}" is not host=library`);
    out[m[1] as string] = m[2] as string;
  }
  return out;
}

export function slugForHost(
  hosts: LibraryHosts,
  host: string | null | undefined,
): string | undefined {
  const key = host?.toLowerCase();
  return key && Object.hasOwn(hosts, key) ? hosts[key] : undefined;
}
