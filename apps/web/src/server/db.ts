// Lazily created connection pools, reused across requests and dev reloads. Server-only.
import type { Db } from "@kosha/core";
import { createCirculationDb, createDiscoveryDb } from "@kosha/db/client";

type Pools = {
  circulation?: { url: string; client: ReturnType<typeof createCirculationDb> };
  discovery?: { url: string; client: ReturnType<typeof createDiscoveryDb> };
};
const cache = globalThis as typeof globalThis & { __koshaPools?: Pools };
const pools: Pools = cache.__koshaPools ?? {};
cache.__koshaPools = pools;

export function circulationDb(url: string): Db {
  if (pools.circulation?.url !== url) {
    pools.circulation = { url, client: createCirculationDb(url) };
  }
  return pools.circulation.client.db as unknown as Db;
}

export function discoveryDb(url: string) {
  if (pools.discovery?.url !== url) {
    pools.discovery = { url, client: createDiscoveryDb(url) };
  }
  return pools.discovery.client.db;
}
