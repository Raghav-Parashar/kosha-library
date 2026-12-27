#!/usr/bin/env bash
# The end-to-end checks against throwaway databases, so the demo library is never touched.
# Needs `pnpm db:up`, a finished `pnpm build` and google-chrome. No live AI: the template answers.
set -euo pipefail
cd "$(dirname "$0")/../.."
port="${E2E_PORT:-3010}"
psql() { docker exec kosha-postgres psql -qU kosha -d postgres -v ON_ERROR_STOP=1 -c "set client_min_messages=warning" "$@"; }
drop() {
  for db in kosha_e2e_circulation kosha_e2e_discovery; do
    psql -c "DROP DATABASE IF EXISTS $db WITH (FORCE)"
  done
}
server=""
finish() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  drop
}
drop
trap finish EXIT
psql -c "CREATE DATABASE kosha_e2e_circulation" -c "CREATE DATABASE kosha_e2e_discovery"

export DATABASE_URL_CIRCULATION=postgres://kosha:kosha@localhost:54330/kosha_e2e_circulation
export DATABASE_URL_DISCOVERY=postgres://kosha:kosha@localhost:54330/kosha_e2e_discovery
export BETTER_AUTH_URL="http://localhost:$port" KOSHA_DEMO_MODE=true
BETTER_AUTH_SECRET="$(openssl rand -hex 32)"
export BETTER_AUTH_SECRET
# Empty values win over apps/web/.env.local.
for name in ANTHROPIC_API_KEY GROQ_API_KEY GOOGLE_GENERATIVE_AI_API_KEY CLOUDFLARE_API_TOKEN \
  RESEND_API_KEY UPSTASH_REDIS_REST_URL SENTRY_DSN LANGFUSE_SECRET_KEY KOSHA_LIBRARY_HOSTS; do
  export "$name="
done

pnpm db:migrate
pnpm --filter @kosha/core db:seed --anchor="$(TZ=Asia/Kolkata date +%F)"
(cd apps/web && exec node_modules/.bin/next start -p "$port") &
server=$!
for _ in $(seq 60); do
  curl -sf -o /dev/null "http://localhost:$port/api/v1/health" && break
  sleep 0.5
done
node tools/deploy/check.mjs "http://localhost:$port"
node tools/e2e/run.mjs "http://localhost:$port"
