# Backend: running it locally

The data foundations from spec phase 4: two Postgres databases, the circulation rules in `packages/core`, Better Auth sessions with demo personas, and the `/api/v1` API. Architecture and rules are in [the system spec](superpowers/specs/2026-12-09-kosha-library-design.md) (§3–6, §8–10).

## Quick start

Requires Node 24, pnpm 11 and Docker.

```bash
pnpm install
```

```bash
pnpm db:up
```

That starts Postgres 17 with pgvector on port **54330**, with three databases: `kosha_circulation`, `kosha_discovery` and `kosha_test`.

Create `apps/web/.env.local` (it is git-ignored):

```
DATABASE_URL_CIRCULATION=postgres://kosha:kosha@localhost:54330/kosha_circulation
DATABASE_URL_DISCOVERY=postgres://kosha:kosha@localhost:54330/kosha_discovery
BETTER_AUTH_URL=http://localhost:3000
```

Then migrate and seed:

```bash
pnpm db:migrate
```

```bash
pnpm db:seed
```

```bash
pnpm dev
```

Check it with `curl localhost:3000/api/v1/health`. The OpenAPI document is at `/api/v1/openapi.json`.

## Commands

| Command | What it does |
|---|---|
| `pnpm db:up` | Starts the local Postgres + pgvector container (`docker-compose.yml`). The compose project (`kosha-library`) and volume (`kosha-library-pg`) have fixed names, so every checkout and worktree shares one database. |
| `pnpm db:migrate` | Applies the Drizzle migrations to both databases. Safe to rerun. |
| `pnpm db:seed` | Seeds the "Central Library" demo. It refuses if the library already exists. Pass `-- --anchor=YYYY-MM-DD` to shift every date. |
| `pnpm db:reset` | The daily demo reset: it drops the demo library (everything cascades from `library`) and seeds it again. Persona users and their sessions survive. |
| `pnpm db:generate` | Generates a new migration after you edit a schema in `packages/db/src`. |
| `pnpm test` | Runs every test. They use PGlite (in-process Postgres with pg_trgm and pgvector), so no server is needed. |

For the concurrency test on a real Postgres (ten parallel connections racing for one copy), run:

```bash
TEST_DATABASE_URL=postgres://kosha:kosha@localhost:54330/kosha_test pnpm --filter @kosha/core test
```

It resets the demo library in that database, so point it only at a throwaway database.

## Environment

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL_CIRCULATION` | none | Required. Without it the API answers `/health` and returns a 503 problem for everything else. |
| `DATABASE_URL_DISCOVERY` | none | Optional. It adds discovery fields to `works/:id`. |
| `BETTER_AUTH_SECRET` | dev-only fallback | Required in production (`openssl rand -base64 32`). |
| `BETTER_AUTH_URL` | the Vercel address, else `http://localhost:3000` | The origin cookies and Origin checks use. |
| `KOSHA_TRUSTED_ORIGINS` | none | Extra trusted origins, comma-separated. |
| `KOSHA_DEMO_MODE` | `true` outside production | Turns on persona sign-in. In production you must set it to `true` explicitly. |
| `KOSHA_DEMO_WRITES_PER_DAY` | `20` | Write cap per persona session per day. |
| `KOSHA_LIBRARY_SLUG` | `central` | The library served at every address not listed below. |
| `KOSHA_LIBRARY_HOSTS` | none | More libraries by address, `host=library`, comma-separated. Read at build time too. |
| `CRON_SECRET` | none | Enables `GET /api/v1/internal/daily` and `/internal/demo-reset` with `Authorization: Bearer …` (Vercel Cron). |
| `RESEND_API_KEY`, `KOSHA_EMAIL_FROM` | none | Both turn on email: notices, address confirmation and password links. Without them notices wait in the outbox. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | none | Both move rate limits and the librarian's recent answers to shared Redis. |
| `DEMO_ANCHOR` | `2026-12-09` | The demo's "today" for the seed and the reset. `today` uses the current date in IST. |
| `ANTHROPIC_API_KEY` | none | Turns Claude on as the first provider in the chain. |
| `GROQ_API_KEY` | none | Turns Groq on as the next provider. |
| `GOOGLE_GENERATIVE_AI_API_KEY` | none | Turns Gemini on after Groq. Its free tier uses what is sent to improve Google's products. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | none | Both turn on Workers AI as the last model, and search by meaning. |
| `KOSHA_GEMINI_MODEL`, `KOSHA_CLOUDFLARE_MODEL` | see "AI librarian" | Override those models. |
| `KOSHA_CLAUDE_MODEL` | `claude-haiku-5-5` | Overrides Claude's model. |
| `KOSHA_GROQ_MODEL` | `qwen/qwen3.8-27b` | Overrides Groq's model. |
| `KOSHA_AI_TURNS_PER_DAY` | `30` | Live model turns per persona session per day. Past it the template answers. |
| `SENTRY_DSN` | none | Sends unexpected server errors to Sentry (see "Monitoring"). |
| `LANGFUSE_SECRET_KEY`, `LANGFUSE_PROJECT_ID` | none | Both send one trace a librarian turn to Langfuse. |
| `LANGFUSE_BASE_URL` | `https://cloud.langfuse.com` | Langfuse's EU region. US: `https://us.cloud.langfuse.com`. |

## What is in each package

- **`packages/db`** holds the Drizzle schemas and migrations (`drizzle/circulation`, `drizzle/discovery`), the node-postgres clients and migrators (`@kosha/db/client`) and the PGlite test harness (`@kosha/db/testing`).
  - **Circulation tables:** `library`, `member`, `edition`, `copy`, `loan`, `hold`, `fine`, `policy`, `closed_day`, `purchase_request`, `search_log`, `audit_log`, `ai_action`, `reading_log`, `notification` (the hold-ready outbox), `idempotency_record` and `demo_quota`, plus the Better Auth tables `user`, `session`, `account` and `verification`. Every circulation table carries `library_id`. The auth tables don't, because identity is global and membership is per library.
  - **Guarantees enforced by the database:** at most one active loan per copy (a partial unique index), one open hold per member per edition, one ready hold per copy and one fine per loan.
  - **Discovery tables:** `work`, `work_ai`, `work_embedding` (`halfvec(384)` with an HNSW cosine index), `work_sim`, `collection` and `collection_item`. GIN full-text and pg_trgm indexes cover titles and authors in both databases.
  - **Cross-database key:** `edition.work_id` points at `work.id`. It holds an Open Library work id when one is known, else `kosha:<slug>`. The seed uses `kosha:` ids and never invents Open Library ids or ISBNs.
- **`packages/core`** holds the framework-free rules. Every function takes an `Actor` built from the session.
  - Pure maths: `dates.ts` (local dates, due dates past closed days) and `rules.ts` (fines with grace, cap and calendar; policy checks; predicted wait).
  - Transactional rules: `loans.ts`, `holds.ts`, `fines.ts`, `catalog.ts` and `reports.ts`.
  - The seed and reset live in `demo/` (`@kosha/core/demo`). They sit in core, not db, so seeded due dates, ready-until dates and fines come from the same rules the app uses.
- **`apps/web/src/server`** holds the server-only wiring: `config.ts`, `db.ts` (lazy pools), `auth.ts` (Better Auth) and `api/` (the Hono app).
- **`apps/web/src/app/api/v1/[[...route]]/route.ts`** is the single Next route handler that mounts the app.

## Circulation rules (spec §5)

- **Checkout** is a desk action, so it is staff only. Members get `forbidden`; they borrow by placing holds. The librarian picks the borrower with `memberId`. It runs in one transaction.
  - It locks the member row, then the copy row (`FOR UPDATE`).
  - If the copy sits on the hold shelf past its `ready_until`, that hold expires first.
  - It then checks the loan limit, open fines against the threshold, and whether another member's ready hold is attached to the copy.
  - The due date is `issue date + loan days`, pushed past closed days, ending at 23:59:59.999 IST.
  - An idempotency key is required. A retry with the same key returns the same loan.
  - The partial unique index is the backstop if a lock is ever missed.
- **Return** is staff only too: it is recorded with the book in hand, so a member can't mark a book returned while still holding it (that would clear the fine and hand a copy they still have to the next hold). It closes the loan and computes the fine, then hands the copy on.
  - Only open days after the due date count as late; the first `grace_days` are free; the rest are charged per day up to the cap.
  - The fine stores a JSON snapshot of the rule it used.
  - Members who opted in get a `reading_log` row.
  - The copy goes to the oldest waiting hold (`ready`, `pickup_shelf`, `ready_until` = today + hold-shelf days, past closed days) and a `hold_ready` notification is queued. With nobody waiting, the copy goes back on the shelf.
- **Renewal** is allowed only under the renewal limit, when the loan is not overdue, and when nobody is waiting.
- **Holds:** a member has at most `max_holds` open holds, one per edition, and none for a book they already have. A copy on the shelf goes straight to the hold shelf. Ready holds past `ready_until` expire lazily on reads and checkouts, or when `expireReadyHolds` sweeps them, and their copy passes to the next person.
- **Predicted wait** is always `kind: "estimate"`, with a low–high range and `isDemo` set for the demo library.
  - Formula: the hold at position *p* on *c* copies is served in round ⌈p/c⌉, after the remaining days of the loan that ends soonest for its slot, plus (round − 1) median loan lengths.
- **Authorisation:**
  - Members can read their own loans, holds and fines, renew their own loans, and place and cancel their own holds. Another member's record answers `not_found`, so ids don't leak, and naming another member in a list filter is `forbidden`.
  - Checkout, return, fine collection and waivers, and reports are staff only (`forbidden` for members).
  - Staff (`librarian`, `admin`) reach everything in their own library and nothing in another.
- **Privacy:** `unlinkReturnedLoans` clears `member_id` on loans returned more than 30 days ago. `search_log` stores only the normalised query text, the result count and the day.

## Demo policies and calendar

| Member type | Loan days | Max loans | Renewals | Max holds | Fine per day | Grace | Fine cap | Checkout blocked above | Hold shelf |
|---|---|---|---|---|---|---|---|---|---|
| Student | 14 | 4 | 2 | 5 | ₹2 | 1 day | ₹100 | ₹50 open | 3 days |
| Faculty | 30 | 10 | 3 | 10 | ₹1 | 2 days | ₹50 | ₹100 open | 5 days |
| Staff | 21 | 6 | 2 | 5 | ₹1 | 1 day | ₹50 | ₹50 open | 3 days |

The library is closed on 24 Nov (Guru Nanak Jayanti), 25 Dec (Christmas), 26–31 Dec (winter break), 1 Jan and 26 Jan.

## Demo state (anchor 9 Dec 2026)

- **Central Library:** 192 real titles and 400 copies. Accession numbers start at 24001 and barcodes are `KL` followed by the accession number. Call numbers are Dewey class plus a three-letter author mark (`005.1 COR`), and shelves are `A-1` to `L-10`. Pickup is shelf `H-2`.
- **Aisha S.** (student, reading history on):
  - Godaan is due 10 Dec and Clean Code is due 13 Dec.
  - The Wild Robot is ready on H-2 until 12 Dec.
  - Her history holds five returned books. The three returned more than 30 days ago are unlinked from her on the loan record but kept in her opted-in reading log.
- **Ravi K.:** the librarian.
- **Queues:**
  - Klara and the Sun: both copies out, 3 waiting.
  - Atomic Habits: both copies out, 14 waiting (top of buy-next).
  - The Psychology of Money: both copies out, 4 waiting.
  - Ready holds for others: two current, one already past `ready_until` (lazy expiry clears it).
- **Other members:** 32 more (28 students, 4 faculty), with about 50 active loans (some overdue) and about 520 returned loans over the last five months. Fines come from late returns: open, paid and one waived.
- **Search log:** anonymised entries, including not-found searches such as "ikigai" and "gate cse previous year papers".

## API (`/api/v1`)

Errors are RFC 9457 `application/problem+json` with a stable `code`, for example `copy_unavailable`, `loan_limit_reached`, `holds_waiting` or `demo_write_limit`. Lists return `{ items, nextCursor }`; pass `cursor` back for the next page. Mutations accept `Idempotency-Key`, and checkout requires it. A retry replays the first response with `Idempotent-Replayed: true`; the same key with a different body is a 422. Identity comes only from the `kosha.session_token` cookie; any user or member id in a body or query is never treated as the acting identity.

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/health` | anyone | Liveness plus a database check |
| GET | `/openapi.json` | anyone | OpenAPI 3.1, generated from the zod schemas |
| GET | `/session` | anyone | The signed-in member, or `signedIn: false` |
| POST | `/session/persona` | anyone (demo mode) | `{ "persona": "aisha" \| "ravi" }` sets the HttpOnly cookie |
| POST | `/session/sign-out` | signed in | Clears the session |
| GET/POST | `/auth/*` | | Better Auth's own endpoints |
| GET | `/search?q=&cursor=&limit=` | anyone | Keyword + trigram search, then subjects and language, typo-tolerant, logged anonymously |
| GET | `/works/{id}` | anyone | Editions, availability and the estimated wait for a new hold |
| GET | `/editions?workId=&cursor=&limit=` | anyone | |
| GET | `/editions/{id}` | anyone | |
| GET | `/copies?editionId=&barcode=&cursor=&limit=` | anyone | |
| GET | `/loans?status=active\|returned\|overdue\|all&memberId=` | signed in | `memberId` is for staff only |
| GET | `/loans/{id}` | owner or staff | |
| POST | `/loans` | staff | Desk checkout `{ copyId \| barcode, memberId }`; Idempotency-Key required; 403 for members |
| POST | `/loans/{id}/return` | staff | Desk return: the loan, any fine, and the hold it went to; 403 for members |
| POST | `/loans/{id}/renew` | owner or staff | |
| GET | `/holds?status=open\|closed\|all&memberId=` | signed in | Includes queue position and wait estimate |
| GET | `/holds/{id}` | owner or staff | |
| POST | `/holds` | signed in | `{ editionId, memberId? }` |
| POST | `/holds/{id}/cancel` | owner or staff | |
| GET | `/fines?status=open\|paid\|waived\|all&memberId=` | signed in | Amounts in paise |
| GET | `/fines/{id}` | owner or staff | Includes the rule snapshot |
| POST | `/fines/{id}/collect` | staff | Records a cash payment |
| POST | `/fines/{id}/waive` | staff | `{ "reason": "…" }` is required |
| GET | `/reports/kpis` | staff | Labelled `isDemo` |
| GET | `/reports/buy-next?limit=` | staff | Ranked by holds per copy |
| GET | `/reports/not-found-searches?days=&limit=` | staff | |
| POST | `/session/card` | anyone | Body `{ cardNumber, password }`. Sets the session cookie |
| POST | `/session/setup` | anyone | Body `{ cardNumber, code, password }`: spends a setup code, sets the password, signs in |
| POST | `/me/password` | signed in | Body `{ current, next }` |
| POST | `/session/reset` | anyone | Body `{ cardNumber }`. Mails a password link if the card has a confirmed address; always 202 |
| POST | `/session/email/confirm` | anyone | Body `{ token }` from the confirmation link |
| GET, PUT, DELETE | `/me/email` | signed in | Your address. PUT `{ email, password }` sends the link; DELETE `{ password }` removes it |
| POST | `/me/close` | signed in | Body `{ password }`. Closes your account |
| POST | `/desk/members/{id}/close` | staff | Closes a member's account |
| POST | `/desk/members` | staff | Registers a member; answers with the setup code, once |
| POST | `/desk/members/{id}/setup-code` | staff | A new setup code; ends the old password and sessions |
| POST | `/ai/chat` | signed in | Body `{ message, history?, mode? }`. Streams server-sent events (see "AI librarian"). `mode: "template"` skips the models |
| POST | `/ai/actions/{id}/confirm` | owner | Runs the pending hold or renewal with the session's actor; `Idempotency-Key` accepted |
| POST | `/ai/actions/{id}/cancel` | owner | "Not now": cancels the pending proposal |
| GET | `/internal/demo-reset` | cron | `Authorization: Bearer $CRON_SECRET`, compared in constant time; not in the OpenAPI document |

Example session:

```bash
curl -c jar -H 'content-type: application/json' -d '{"persona":"aisha"}' localhost:3000/api/v1/session/persona
```

```bash
curl -b jar localhost:3000/api/v1/loans
```

At the desk, as Ravi (`memberId` is the borrower's member id, from `/loans?status=all` or `/holds` as staff):

```bash
curl -c desk -H 'content-type: application/json' -d '{"persona":"ravi"}' localhost:3000/api/v1/session/persona
```

```bash
curl -b desk -H 'content-type: application/json' -H "Idempotency-Key: $(uuidgen)" -d '{"barcode":"KL24001","memberId":"<member id>"}' localhost:3000/api/v1/loans
```

## AI librarian

`packages/ai` answers the Ask room (spec: [Search and Ask Kosha](superpowers/specs/2026-12-10-search-ask-kosha-design.md)). It never writes to the library: it proposes, and a person confirms.

- **Provider chain.** Claude when `ANTHROPIC_API_KEY` is set, Groq when `GROQ_API_KEY` is set, Gemini when `GOOGLE_GENERATIVE_AI_API_KEY` is set, Workers AI when both `CLOUDFLARE_*` values are set, and the fixed template always last. No new provider is tried after 16 s. With no key every ask is answered by the template and `done.source` is `template`.
  - Defaults are `claude-haiku-5-5`, `qwen/qwen3.8-27b`, `gemini-3.5-flash-lite` and `@cf/google/gemma-4-26b-a4b-it`; override them with `KOSHA_CLAUDE_MODEL`, `KOSHA_GROQ_MODEL`, `KOSHA_GEMINI_MODEL` and `KOSHA_CLOUDFLARE_MODEL`. Gemini and Workers AI have not been tried with a real key yet. Groq's old default, `llama-3.3-70b-versatile`, no longer exists.
  - Groq's free tier allows about 7,000 input tokens a minute, so only a handful of live answers fit in a minute. Past that Groq answers 429 and the template takes over.
- **Circuit breaker.** One per provider, in memory per server instance. 429, 5xx, 401, 403, timeouts and network errors pause a provider for 60 s at once. Empty answers, other 4xx, stream errors and answers the guard rejects pause it only after 3 within 60 s. Then one trial call is let through.
- **Grounding guard.** Library questions must call a tool first, and an answer is kept only if it cites a book a tool returned this turn, drops no tokens, claims no hold or renewal without a matching proposal, names no date `my_loans` didn't return (a written year must match) unless it echoes a date the member wrote this turn exactly as written, and gives no wait `check_availability` didn't return. Otherwise the template replaces it. A true demo wait the answer didn't label is kept, with " (Wait times here are demo estimates.)" added.
- **Holds already had.** `propose_hold` makes no slip when the member already has an open hold on the book or has it on loan; the template says so ("You already have a hold on …", "You already have … on loan").
- **Budget.** `KOSHA_AI_TURNS_PER_DAY` (default 30) caps live model turns per persona session per day (`demo_quota.ai_turns`). Past it, the turn is answered by the template. `0` turns live AI off for every ask; an empty or invalid value means 30. Template-mode asks and asks with no provider cost nothing.
- **Answers from records.** Questions about the reader's own fines and holds, the days the library is open, and the borrowing rules for their card are answered from the library's records in fixed words, with or without a model (`FACT_INTENTS` in `packages/ai/src/router.ts`). No model is offered those tools, and such a question is never logged as a book the library lacks.
- **Recent answers.** A repeated question is answered again without a model call for up to an hour (`packages/ai/src/answer-cache.ts`), in Redis or in memory. It costs no turn, and `done` carries `cached: true`.
  - An answer is used again only while every book it names has the same copies, queue and wait as when it was written. Otherwise the model is asked.
  - Never kept: answers that looked at the member's loans or holds, made a slip or named a date, and anything asked mid-conversation. Libraries and age bands never share answers.
  - Questions match on their words, not on meaning as the spec had it: "Is Emma available?" and "Is Persuasion available?" are too alike for that.
- **Audit.** Each turn that uses tools writes one `ai.tools` row: which tools ran, whether each worked, who answered and the ids of any slips. It never holds the question or the book.
- **Care.** A first-person message about self-harm gets a fixed reply with the Tele-MANAS (14416) and emergency (112) numbers. No model or tool runs.
- **Rate limit.** The `ai` bucket allows 10 asks a minute per user.
- **Events.** `/ai/chat` sends `text/event-stream`:

| Event | Data |
|---|---|
| `intent` | `{ intent }` |
| `cards` | `{ items }`: the books tools returned; may repeat |
| `text` | `{ delta }`; a model answer's demo-wait note may arrive as a last delta |
| `proposal` | `{ proposal }` with `actionId`, `kind` and the slip; one per proposal |
| `replace` | `{ text }`: the template took over after text had started; or a model answer whose final step followed narration (text before a tool call), with `done.source` still the model's name |
| `error` | `{ message }`: the stream failed after it began; followed by `done` |
| `done` | `{ source: "claude" \| "groq" \| "gemini" \| "cloudflare" \| "template", cached? }` |

- **Proposals.** `propose_hold` and `propose_renewal` write a pending `ai_action` row and return its id and the slip. It expires 30 minutes after creation. Confirm runs the hold or renewal with the session's actor, only for that member's own action (another's answers `not_found`), and counts against the demo write cap. Cancel is "Not now".
- **PII allow-list.** A model sees only the system instructions, the member's own words (sanitised; the last 4 history turns, with titles in place of book tokens) and tool data built from an allow-list of fields: book id, title, author, year, call number and counts; for loans, a per-turn ref (`L1`…), title, due date and overdue flag. No name, email or member id reaches a model, and no tool takes one. Book metadata is stripped of HTML and control characters.
- **Tools.** `search_catalog` (at most 5 books to the model), `check_availability`, `my_loans` (the signed-in member's own loans only), `propose_hold` and `propose_renewal`; at most 4 calls and 3 steps per turn. `get_work` (subjects and a short description) and `similar_works` read the discovery data where there is any.

## Guards

- **Origin:** writes with an `Origin` header that isn't trusted get a 403. Cookies are also `SameSite=Lax`.
- **Rate limits:** fixed windows behind a `RateLimiter` interface. With `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` set they are counted in Upstash Redis and shared by every instance (keys are hashed, and an outage falls back to memory); otherwise in memory. The limits are 60 searches a minute per IP, 10 sign-ins a minute per IP, 30 writes a minute per user and 300 reads a minute per user.
- **Client IP:** limits keyed by IP use the first `x-forwarded-for` entry. That is only trustworthy behind a proxy that sets the header itself, as Vercel does. Anywhere else a client could spoof it, so put the app behind such a proxy, or key the limits differently, before relying on them.
- **Demo write cap:** each persona session may make `KOSHA_DEMO_WRITES_PER_DAY` changes a day (`demo_quota`). After that it gets a 429 `demo_write_limit`.

## The daily job

`apps/web/vercel.json` schedules two Vercel Cron calls, after midnight IST: the demo reset, then `GET /api/v1/internal/daily`. The second one, for every library in turn (one failing doesn't stop the others, and the run then answers 500):

1. expires ready holds past their date and passes each copy on;
2. queues one overdue notice per loan and due date;
3. unlinks loans returned over 30 days ago from their members;
4. sends the outbox by email, if Resend is configured;
5. recounts which books are borrowed together, if there is a discovery database.

Every step can run again safely. Demo personas, unverified addresses and notices that are no longer true are marked in `notification.skipped_reason` and never sent; a failed send stays for the next day. The notice id goes to Resend as an idempotency key.

## Monitoring

Both are off until their keys are set, use plain HTTP with no SDK, and wait at most 1.5 s. Neither puts anything in the browser. They were built from the providers' documentation and have not been tried with a real account yet.

- **Sentry** gets unexpected API and page-rendering errors: the error's type, code, stack and route. It never gets the message (a database error's message holds the query's values), and ids are taken out of paths. Errors in the browser are not reported.
- **Langfuse** gets one trace a librarian turn: intent, who answered, time, tokens, how each model did and which tools ran. It never gets the question, the answer, a book or who asked.

## Discovery pipelines and semantic search

`pipelines/` holds jobs run by hand on a laptop. Both can be stopped and run again.

- `pnpm pipeline:import` matches each work to Open Library, one request a second. The title and the first author's surname must agree; otherwise the work is left as it is. It adds the Open Library id, cover id, popularity, description and extra subjects. Our own title, authors and year always stand.
- `pnpm pipeline:embed` makes a vector per work with `bge-small-en-v1.5` on Cloudflare Workers AI. It needs `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (free). Queries use the same model.

**Search** goes by the words of titles and authors first. When fewer than 8 books match, books whose subjects or language hold every word follow ("python programming", "hindi"), then books close in meaning. Without Cloudflare's settings, or if it takes over 700 ms, search goes by words alone. The search log counts matches by words and subjects, not by meaning, so a miss is still a miss for "buy next". `MAX_DISTANCE` in `server/semantic.ts` is a starting value that has not been tuned on real vectors yet.

**Something like…** (`similarWorks` in core, the `similar_works` tool and the template answer) ranks held books by shared author and subjects, joined by reciprocal rank with the nearest vectors when they exist, and with books often borrowed together.

**Borrowed together** (`packages/core/src/together.ts`, `work_sim`) is counted each night from loans still linked to a member, never from reading history: the privacy page says only the member sees that. A pair needs at least 3 different readers, so it can't show what one person borrowed. Loans are unlinked 30 days after return, so scores follow recent borrowing. The demo's invented loans have no such pair, so the demo shows none.

## Catalogue over MCP

`POST /api/v1/mcp` lets other assistants look things up (MCP over streamable HTTP, stateless). It has three read-only tools: `search_catalog`, `get_book` and `similar_books`. They return what the website shows without signing in. The endpoint ignores any session, so it can't reach loans, holds, fines or members. Limit: 60 requests a minute per IP address.

## Librarian evals

`apps/web/test/librarian-evals.test.ts` asks 17 real questions through the whole API: known items, books that don't exist, attempts to make it break its rules, and proposals. Every answer must name only books the library holds, print no ISBN and change nothing. `pnpm test` runs them against the template. To put them to the models whose keys are in `apps/web/.env.local` (about eight minutes, paced for Groq's free tier):

```bash
KOSHA_EVAL_LIVE=1 pnpm --filter web exec vitest run librarian-evals
```

Each live answer, and which model gave it, is added to `apps/web/test-results/evals.txt`.

## ISBN lookup

A scanned ISBN is asked of Open Library, then of the Library of Congress (`apps/web/src/server/isbn-lookup.ts`), four seconds each at most. A Library of Congress record counts only if it lists the ISBN asked for: its service sometimes answers with another book. It is plain HTTP on port 210, which a strict network may block; the card is then filled in by hand. Google Books is left out because it allows no requests without a key.

## MARC import and export

Staff only, on the catalogue drafts page. MARC 21 in ISO 2709 files (`.mrc`), UTF-8.

- `POST /api/v1/catalog/drafts/marc` takes a file (up to 1 MB and 100 records) and makes drafts. A librarian still checks and files each one. The reply lists every record left out and why: damaged, no title, no valid ISBN, already in the catalogue, or in the file twice. Text is cleaned like any outside metadata. A class in the record (082) is used as given; otherwise Kosha estimates it and marks it "check".
- `GET /api/v1/catalog/export.mrc` downloads every edition with its copies. It holds no loans, holds or members. Names stay in direct order ("R. K. Narayan", first indicator 0), because guessing surnames would get some wrong.
- Not read: MARC-8 text (refused with a message) and MARCXML.

## End-to-end checks

`pnpm e2e` (after `pnpm db:up` and `pnpm build`) creates two throwaway databases, starts the built app on port 3010 with every AI and email key blanked, and runs `tools/e2e/run.mjs` in headless Chrome. It takes about 20 seconds and drops the databases at the end. CI runs the same command. It covers:

- the 60-second demo as Aisha, by pointer at 1440px and by keyboard with reduced motion at 390px;
- Ravi's desk: the command centre, an ISBN draft, and the camera scanner starting under the Content-Security-Policy;
- axe on 16 pages at both sizes (no serious or critical violations) and no sideways scrolling;
- no page errors or blocked requests anywhere above.

A failed step leaves a screenshot in `test-results/e2e`.

`node tools/e2e/speed.mjs <address>` measures loading on a throttled phone and a laptop: paint, layout shift, blocking time and script weight. On 25 December 2026 the largest paint was about 1.1 s on the phone and 0.35 s on the laptop, for the cover and Home. It is not a Lighthouse score.

## Several libraries

Every table names its library, and the address a request came to picks which one (`apps/web/src/server/library.ts`). That choice gives no rights: a session counts only in a library its user is a member of, so Ravi's cookie means nothing at another library's address. Recent answers and borrowed-together scores never cross over. Another library gets the same cover with its own name, a plate that signs members in, and a first page that lists its rooms and shows no figures.

`pnpm library:add --slug=north --name="North Library" --admin="Asha Rao"` makes one and prints its first admin's card number and setup code.

## Signing in

The demo library has its two personas and nothing else. Every other library uses a card number and a password (`packages/core/src/accounts.ts`, `/sign-in`):

1. Staff register a member on the Members page. The answer shows a card number and a one-time setup code, once. Only its hash is stored, and it lasts 7 days.
2. The member opens Sign in, "First time here", and chooses a password with the code. Staff never see it. Passwords are hashed with Better Auth's scrypt in its `account` table.
3. A forgotten password or a lost card: staff issue a new setup code. The old password, every open session and the card's email address end at that moment, so no password link can let an intruder back in; the member adds their address again.

- **Passwords** are 10 to 128 characters, with no rules about symbols; a few obvious ones and the card number are refused. Members change theirs on the Privacy page, which signs out their other devices.
- **Wrong tries.** A wrong card and a wrong password get the same answer. Five wrong tries in a row lock the card for 15 minutes, and sign-in allows 10 tries a minute per address. Anyone who knows a card number can therefore lock it for a while; they can't get in.
- **Who may do what.** Librarians register members. Only an admin registers staff or gives staff a new setup code: a librarian holding an admin's code would be an admin.
- **Email.** A member adds an address on the Privacy page, with their password: a confirmed address can receive a password link, so a borrowed session alone must not be able to change it. Asking to change it tells the old address. A link goes to it, and only pressing the button on the page it opens makes the address theirs; until then nothing else is sent there. Hold-ready and overdue notices then go to it. Staff see that a member has an address, never the address. Needs `RESEND_API_KEY` and `KOSHA_EMAIL_FROM`; without them the page says the library doesn't send email.
- **Forgotten password.** With email on, Sign in offers "Forgot your password?". It sends a link, good once for 30 minutes, to the card's confirmed address. The answer is the same for any card and leaves before the message is sent, and the old password keeps working until the link is used, so nobody can lock a member out by asking in their name. One card can ask for four messages an hour. Tokens ride after the `#` of a link, so they reach no server log.
- **Closing an account.** A member closes their own on the Privacy page, with their password; staff close a member's on the Members page, and only an admin a colleague's. It is refused while books are out or fines are open, and for a library's only admin. Open holds are cancelled, so a book waiting on the shelf goes to the next reader. The member, their settled fines, reading log, password and sessions are deleted; returned loans stay, linked to nobody; the audit log keeps the event without the name.

`pnpm e2e:signin` runs all of this in Chrome on throwaway databases, by keyboard, at 1440px and 390px. Its messages go to a file on the same machine (`tools/e2e/mail-sink.mjs`), never to a mail service.

## Security headers

`apps/web/next.config.ts` sends a Content-Security-Policy, `nosniff`, a frame ban, a referrer policy, a permissions policy (camera only) and HSTS on every response. Pages are prerendered, so they can't carry a per-request nonce and inline scripts stay allowed; scripts, connections, forms and frames are otherwise limited to this origin.

## Left for later phases

See [build-plan.md](build-plan.md). One gap has no plan: ISBNs from Open Library, since a work has many editions and nothing says which one a copy is.
