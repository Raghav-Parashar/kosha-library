# Kosha Library — system design

Status: design approved in conversation on 2026-12-09. The UI is governed by [docs/DESIGN.md](../../DESIGN.md) ("Bookcloth and gilt"), with exact motion values in [docs/design/motion-catalogue.md](../../design/motion-catalogue.md). This document covers everything else.

## 1. What we are building and why
**Kosha Library** (कोश, "treasury") is an AI-assisted library system. Version 1 is a single, demo-ready college library with realistic seeded data, built so it can grow into multi-library software for Indian schools, colleges and small community libraries.

It replaces "LibraryFlix" ([legacy/github-v1](../../../legacy/github-v1)). An audit of LibraryFlix found:
- privilege escalation (`role` is accepted at registration);
- IDOR on loan return (any user can return any loan);
- mass assignment on book create and update;
- regex injection in search;
- race conditions on copy counts;
- rating spam;
- a Google API key committed to the public repo (**the owner must revoke it**);
- a "recommendation engine" that only counts genres;
- mismatched frontend and API contracts;
- no tests, no CI, no deployment;
- a branding look derived from Netflix.

Success means a stranger opens a link and within 60 seconds:
1. enters as a demo persona (Aisha, member; Ravi, librarian) with no sign-up;
2. watches the book open;
3. searches a large catalogue instantly, by keyword or meaning;
4. asks the AI librarian, gets grounded answers, and stamps a hold slip;
5. as Ravi, scans an ISBN to catalogue a book and sees the command centre.

All of it running at ₹0 per month.

## 2. Hard constraints
- **₹0 running cost.** Only free tiers; no paid APIs are required. Claude is optional and used only when an API key is set.
- **No live LLM dependency.** No live model call stands between a visitor and a working page. Heavy AI runs offline ahead of time; live AI degrades gracefully down to a fixed template.
- **The AI proposes and a person confirms.** No state changes from model output alone.
- **Never invent availability or wait times in production.** Demo data is labelled as such.
- **Privacy by default**, following ALA guidance and India's DPDP Act. Reading history is opt-in.

## 3. Architecture
```
apps/web               Next.js 16 (App Router): rooms, ⌘K, PWA, camera scanner
  └─ /api/v1/*         Hono + @hono/zod-openapi, mounted in one route handler → OpenAPI docs
packages/core          Domain rules (loans, holds, fines, policies, calendar), framework-free TS
packages/db            Drizzle schemas and migrations for both databases
packages/ai            Provider chain, librarian agent, guardrails, prompt builders, evals
pipelines/             Local-only: Open Library import → select → enrich (Ollama) → embed → push
docs/                  DESIGN.md, motion catalogue, specs, plans
legacy/                github-v1 (imported repo) and local-v0 (old local backend), read-only reference
```
Every entry point calls `core`: pages, the API, the agent's tools and later the MCP server or mobile app. `core` takes an explicit `Actor` (from the session) and a database transaction; it has no framework imports.

**Tooling**
- Node 24 LTS and pnpm workspaces; Biome for linting and formatting.
- TypeScript strict mode; zod at every boundary.
- Vitest, PGlite, Playwright, promptfoo.

### 3.1 Free-tier deployment
| Concern | Service | Notes |
|---|---|---|
| Web and API | Vercel Hobby | Non-commercial demo. A Docker image is also built so the app can move hosts. |
| Circulation database | Neon project #1 (1 GB) | members, editions held, copies, loans, holds, fines, policies, calendar, audit |
| Discovery database | Neon project #2 (1 GB) | about 300k works, AI enrichment, embeddings (halfvec 384), co-borrow similarity |
| Long-tail catalogue | Open Library search API | Live and cached. A User-Agent with contact info gives up to 3 requests per second. |
| Query embeddings | Cloudflare Workers AI `bge-small-en-v1.5` (free daily allowance) | Fallback: transformers.js in the browser with the same model. Last resort: keyword-only search. |
| Live LLM | Groq → Gemini Flash-Lite → Workers AI (free tiers) → fixed template | Claude goes first in the chain when `ANTHROPIC_API_KEY` is set. |
| Rate limits and the cache of recent AI answers | Upstash Redis free tier | |
| Scheduled jobs | Vercel Cron (daily), plus lazy evaluation | Hold expiry and overdue checks also run when a record is read. |
| Covers | Open Library covers in S/M/L sizes, loaded directly | No paid image optimisation. Uploads go to Cloudflare R2 (free tier). |
| Email | Resend free tier | Hold-ready and overdue notices. Demo personas don't receive email. |
| Monitoring | Sentry free tier; Langfuse Cloud free tier with PII redaction | |
| CI | GitHub Actions | Typecheck, lint, unit tests, build, gitleaks, CodeQL, Dependabot. Actions pinned by SHA. |

Free-tier limits change without notice. `packages/ai` treats every provider as optional, and the README lists the current limits with the date they were checked.

## 4. Data model
**Circulation database.** Every table has `library_id`, which makes multi-tenancy a flag, not a rewrite.
- `library`.
- `member`: links to the Better Auth user. Fields: `role` (member, librarian or admin), `member_type` (student, faculty or staff), `age_band`, `history_opt_in`, `endpaper_seed`.
- `edition`: books the library holds. Fields: ol_work_id, ol_edition_id, isbn13, title, authors, publisher, year, pages, call_number_class, call_number_cutter, cover_id, source.
- `copy`: fields `accession_no` (unique per library), `barcode`, `shelf`, and `status` (available, on_loan, on_hold_shelf, in_transit, lost, damaged or withdrawn).
- `loan`: copy, member, issued_at, due_at, returned_at, renewals. Partial unique index: **one active loan per copy**.
- `hold`: member, edition, created_at, `status` (waiting, ready, fulfilled, expired or cancelled), ready_until, assigned copy.
- `fine`: loan, `amount_paise`, `rule` (a JSON snapshot of the policy used), `status` (open, paid or waived), `reason`. No payment processing; librarians record cash payments.
- `policy`: one per member type. Loan days, max loans, max renewals, fine per day, grace days, fine cap, hold-shelf days.
- `closed_day`: the library calendar.
- `purchase_request`, `search_log` (anonymised query text, result count, day bucket; no member ID), `audit_log`, `ai_action` (pending proposals with expiry).
- `reading_log`: only written while `history_opt_in` is on. Loans are unlinked from members 30 days after return (configurable).

**Discovery database**
- `work`: ol_work_id, title, subtitle, authors, subjects, first_year, cover_id, description, language, popularity (from the reading-log counts).
- `work_ai`: moods, themes, age_band_est, content_notes, fallback summary, model, generated_at, `verified` flag. Kept separate from `work` and never overwrites it.
- `work_embedding`: halfvec(384) with an HNSW index.
- `work_sim`: borrowed-together and content similarity scores.
- `collection`: plus collection items with librarian tent-card notes.
- Indexes: GIN full-text over title, authors and subjects; pg_trgm on title and authors.

Search combines keyword (BM25-ish), trigram and vector results with reciprocal-rank fusion in a single SQL query. The age-band filter is applied inside the query.

## 5. Circulation rules (in `packages/core`)
- **Checkout**, one transaction:
  1. Lock the copy (`SELECT … FOR UPDATE`).
  2. Check the member's policy: loan limit, open fines over the threshold, and that no other member's ready hold is attached to this copy.
  3. Create the loan with `due_at = addLoanDays(policy, calendar)`, skipping closed days.
  4. Require an idempotency key from the client.
- **Return**, one transaction:
  1. Close the loan.
  2. Compute the fine (grace period, cap, calendar) and snapshot the rule.
  3. If anyone is waiting for the edition, assign the copy to the oldest hold, set it to `ready` with `ready_until`, and queue a notification.
  4. Otherwise mark the copy available.
- **Renewal:** allowed only under the renewal limit and only if no one is waiting.
- **Hold expiry:** checked lazily on read, plus a daily cron sweep. An expired hold passes the copy on to the next person in the queue.
- **Predicted wait:** computed from queue position, copies held and the median loan length. Shown only as an estimate; demo values are labelled as demo.

## 6. API
- REST under `/api/v1`, with OpenAPI generated from zod.
- Errors use RFC 9457 `problem+json`; lists use cursor pagination; mutations accept an `Idempotency-Key`.
- Resources: `search`, `works/:id`, `editions`, `copies`, `loans` (checkout, return, renew), `holds`, `members`, `fines`, `reports` (buy-next, not-found searches, KPIs), `purchase-requests`, `catalog/isbn/:isbn` (returns a draft), `catalog/drafts`.
- AI endpoints: `ai/chat` streams over SSE; `ai/actions/:id/confirm` confirms a proposal.
- Authorisation happens in `core` using the session's actor. No request may carry a user ID that `core` trusts.

## 7. AI harness (`packages/ai`)
- **Provider chain** (Vercel AI SDK provider registry):
  - Order: Claude if a key is set, then Groq, then Gemini Flash-Lite, then Workers AI, then a fixed template.
  - A circuit breaker per provider opens on 429 or 5xx errors. Timeouts are 8s for time to first token and 30s in total.
- **Librarian agent:**
  1. **Route.** Rules first, with a small model only when the rules aren't confident. Intents: find, recommend, my loans, availability, hold, renew, general.
  2. **Use tools.** `search_catalog`, `get_work`, `check_availability`, `my_loans`, `similar_works`, `propose_hold` and `propose_renewal`, up to 4 tool calls per turn.
  3. **Compose.** The model refers to books only as `[[work:OLxxxW]]` tokens. The UI renders those tokens as BookSpines from database data. A validator drops any token whose ID didn't come from a tool in the same turn.
  4. **Template fallback.** The same tools and cards, with fixed copy instead of model text.
- **Proposals:** `propose_*` tools write an `ai_action` row and return its ID. The UI renders a hold slip; only `POST /ai/actions/:id/confirm` with the session's actor runs it.
- **Cache of recent answers:** query embedding plus intent, with a similarity threshold. Pre-warmed answers for the guided demo questions.
- **Cataloguing pipeline** (a workflow, not an agent):
  1. Check the ISBN checksum.
  2. Check the cache.
  3. Look the book up in Open Library, then LoC SRU and loc.gov JSON (20 requests a minute), then Google Books (attributed).
  4. Merge the results deterministically.
  5. Use the model to fill only the missing fields: subjects are checked against id.loc.gov, everything else is tagged "check".
  6. Save it as a draft for a librarian to approve.
- **Offline jobs** (`pipelines/`, run on the owner's laptop):
  - Download the Open Library dumps and select the top N works by popularity.
  - Enrich them with Ollama, using zod-validated JSON with retries.
  - Embed them with bge-small (ONNX or fastembed).
  - Compute co-borrow similarity from the seeded loans.
  - Copy everything to Neon (`COPY`).
  - All steps can be re-run and resumed.
- **Evals:**
  - promptfoo suites: known-item retrieval returns the right ID, refusal to invent books or ISBNs, prompt-injection cases, child-safety cases, and proposal-only state changes.
  - They run locally against Ollama, plus nightly against free tiers if quota allows.
  - Deterministic tool tests run in CI.

## 8. Guardrails
| Risk | Control |
|---|---|
| Too much agency | Tools have no user-ID parameter; the actor always comes from the session. State changes go through proposals, and only a person's confirmation runs them. Every tool call is audit-logged. |
| Prompt injection from book metadata | Metadata is treated as untrusted. HTML and zero-width characters are stripped, fields are capped (description 1,200 characters), and the text is wrapped in delimited tool results, never in the system prompt. Red-team suites cover this. |
| Hallucinated books or ISBNs | Book cards come from the database; the work-ID token validator drops unknown IDs; the model never prints an ISBN; checksums are validated. |
| Patron privacy | **PII firewall:** prompts are assembled from an allow-list of fields. No names, emails or member IDs go to any LLM, because free tiers may train on inputs. Other controls: history opt-in, unlinking 30 days after return, a privacy centre with export and delete, and redacted traces. |
| Children | `age_band` on every account; the filter is applied inside SQL; input and output moderation; a safe template reply. |
| Abuse and cost | Per-IP and per-session limits on chat and search, a tool-call cap, and a daily AI budget per demo persona. |
| Web security | Better Auth sessions in HttpOnly, Secure, SameSite=Lax cookies; Origin checks; CSP with nonces; zod validation; rate-limited login; secrets only in environment variables, nothing secret with a `NEXT_PUBLIC_` prefix; gitleaks pre-commit and in CI. |

## 9. Demo mode
- **Personas:** Aisha S. (member, student, history opted in) and Ravi K. (librarian). A one-click sign-in creates a sandboxed session.
- **Shared demo library:** all visitors share one demo library, and a daily Vercel Cron job resets it from the seed snapshot. Concurrent visitors may see each other's holds; that is acceptable and makes the library feel lived-in. Each persona session caps its writes (for example 10 holds or loans a day) so the demo can't be drained. Per-visitor sandboxes are deliberately left out (YAGNI).
- **Seed data:**
  - Central Library with about 25k held titles and 60k copies drawn from the discovery set.
  - Realistic Indian college patterns: GATE and engineering texts, R. K. Narayan, Premchand, Hindi titles.
  - Policies, holidays, and loans, holds and fines spread over a semester.
- **Labelling:** demo figures are marked as demo in the UI wherever DESIGN.md asks.

## 10. Testing and quality gates
- `core`: Vitest on PGlite with pgvector. Policy, fine and calendar maths are tested from tables of cases. A concurrency test runs two checkouts of the same copy at once and expects exactly one to succeed.
- API: contract tests from the OpenAPI spec, and authorisation tests (IDOR on loans, holds and fines).
- UI:
  - Playwright end to end runs the 60-second demo script.
  - Separate passes for reduced motion and keyboard-only use.
  - axe has no serious violations.
  - Screenshots at 1440px and 390px for each room.
- Lighthouse on landing and Home:
  - Performance 90 or higher on mobile and 95 or higher on desktop.
  - Accessibility 100.
  - Largest Contentful Paint under 2.5s.
  - The Three.js and marbling code stays out of the initial JavaScript.
- AI: promptfoo suites (see §7).

## 11. Build phases
1. **Groundwork:** git, repo layout, monorepo scaffold, CI, design tokens, fonts, motion config, textures, the mark.
2. **Signature components:** BookSpine, AvailabilityLabel, DateSlip (ruled alignment), Stamp, ProposedAction, LibrarianMessage, plus a `/lab` route that mirrors the artifact's motion lab.
3. **Landing:** the cover opens, marbling, the ex libris plate with personas.
4. **Data foundations:** schemas, `core` rules, seed and demo sandbox, Better Auth persona sign-in, API.
5. **Rooms in DESIGN.md order:** Home, then Search/Ask (with the AI harness and the search index), Book page, My shelf, Command centre, Circulation, Catalogue drafts, the rest, then the phone screens.
6. **Pipelines:** Open Library, then enrichment, then embeddings. Can run alongside phase 5 after the search room exists.
7. **Hardening:** evals, accessibility and performance passes, deployment, README.

Later: "Walk the shelves" in three.js, a read-only catalogue MCP server, MARC import and export, multiple libraries.

## 12. Risks and open items
- **Free-tier volatility** (Groq and Gemini limits are shrinking): mitigated by the provider chain, the answer cache and the template fallback.
- **Rive:** `.riv` files need the Rive editor, which is a GUI tool. Stamp, ribbon, vault dial and envelope are implemented in code (Motion / WAAPI, as in the reference artifact) behind a component seam, so `.riv` assets can replace them later.
- **Size and performance of the landing page** (420vh scroll, a canvas, five font families): fonts self-hosted and subset; Devanagari loaded through `unicode-range`; marbling starts only when the endpaper comes into view; grain disabled on low-end devices.
- **Vercel Hobby is non-commercial:** fine for a portfolio demo. Any commercial pilot moves to a paid plan or a Docker host.
- **Licensing of Open Library cover images is unclear:** covers are shown from Open Library's servers with attribution, not copied in bulk.
