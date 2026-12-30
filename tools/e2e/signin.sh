#!/usr/bin/env bash
# Real sign-in, end to end, in a second library on throwaway databases: the first admin sets a
# password, registers a member at the desk, and the member signs in, confirms an email address, resets
# a forgotten password by its link and closes the account, by keyboard, at 1440px and 390px.
# Needs `pnpm db:up` and google-chrome. It builds the app itself, because a deployment that serves
# several libraries is built knowing their addresses, and puts the ordinary build back afterwards.
set -euo pipefail
cd "$(dirname "$0")/../.."
port="${E2E_PORT:-3011}"
psql() { docker exec kosha-postgres psql -qU kosha -d "${2:-postgres}" -v ON_ERROR_STOP=1 -c "set client_min_messages=warning" -c "$1"; }
drop() {
  for db in kosha_signin_circulation kosha_signin_discovery; do
    psql "DROP DATABASE IF EXISTS $db WITH (FORCE)"
  done
}
server=""
sink=""
finish() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  if [ -n "$sink" ]; then kill "$sink" 2>/dev/null || true; fi
  rm -f "$mail"
  drop
  # CI throws the build away; a laptop wants the ordinary one back.
  if [ -z "${CI:-}" ]; then (unset KOSHA_LIBRARY_HOSTS BETTER_AUTH_URL; pnpm -s build >/dev/null 2>&1) || echo "Run pnpm build again."; fi
}
mail="$(mktemp)"
drop
trap finish EXIT
psql "CREATE DATABASE kosha_signin_circulation"
psql "CREATE DATABASE kosha_signin_discovery"

export DATABASE_URL_CIRCULATION=postgres://kosha:kosha@localhost:54330/kosha_signin_circulation
export DATABASE_URL_DISCOVERY=postgres://kosha:kosha@localhost:54330/kosha_signin_discovery
export BETTER_AUTH_URL="http://localhost:$port" KOSHA_DEMO_MODE=true
export KOSHA_LIBRARY_HOSTS="north.localhost:$port=north"
BETTER_AUTH_SECRET="$(openssl rand -hex 32)"
export BETTER_AUTH_SECRET
# Messages go to a file on this machine, never to a mail service.
export RESEND_API_URL="http://127.0.0.1:$((port + 1))" KOSHA_EMAIL_FROM="Kosha <library@example.test>"
export RESEND_API_KEY="unused-by-the-local-sink"
for name in ANTHROPIC_API_KEY GROQ_API_KEY GOOGLE_GENERATIVE_AI_API_KEY CLOUDFLARE_API_TOKEN \
  UPSTASH_REDIS_REST_URL SENTRY_DSN LANGFUSE_SECRET_KEY; do
  export "$name="
done

pnpm -s db:migrate >/dev/null
pnpm -s --filter @kosha/core db:seed --anchor="$(TZ=Asia/Kolkata date +%F)" >/dev/null
added="$(pnpm -s library:add --slug=north --name="North Campus Library" --admin="Asha Rao")"
# "first admin Asha Rao: card L27-12345, setup code ABCDE-FGHJK"
card="$(sed -n 's/.*: card \([^,]*\), setup code .*/\1/p' <<<"$added")"
code="$(sed -n 's/.*setup code \(.*\)$/\1/p' <<<"$added")"
[ -n "$card" ] && [ -n "$code" ] || { echo "no first admin in: $added"; exit 1; }
# Three books, so the new library's shelves aren't bare.
psql "insert into edition(library_id,work_id,title,authors,author_line,call_number_class,call_number_cutter,source) select n.id,e.work_id,e.title,e.authors,e.author_line,e.call_number_class,e.call_number_cutter,'demo-seed' from edition e, library n where n.slug='north' and e.work_id in ('kosha:godaan','kosha:clean-code','kosha:malgudi-days')" kosha_signin_circulation
psql "insert into copy(library_id,edition_id,accession_no,barcode,shelf) select library_id,id,left(id::text,8),left(id::text,8),'A' from edition where library_id=(select id from library where slug='north')" kosha_signin_circulation

pnpm -s build >/dev/null
(cd apps/web && exec node_modules/.bin/next start -p "$port" >/dev/null 2>&1) &
server=$!
for _ in $(seq 60); do
  curl -sf -o /dev/null "http://localhost:$port/api/v1/health" && break
  sleep 0.5
done
node tools/e2e/mail-sink.mjs "$((port + 1))" "$mail" &
sink=$!
ADMIN_CARD="$card" ADMIN_CODE="$code" MAIL="$mail" node tools/e2e/signin.mjs "$port"
