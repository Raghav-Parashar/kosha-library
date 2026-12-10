# Search and Ask Kosha — step design

Status: approved in conversation on 2026-12-10. This is the build step for the **Search and Ask Kosha (पूछिए)** room. It refines the system design ([2026-12-09-kosha-library-design.md](2026-12-09-kosha-library-design.md) §6–8) for this step only.

The UI is governed by [docs/DESIGN.md](../../DESIGN.md) §4 "Search and Ask Kosha", and the motion values come from [docs/design/motion-catalogue.md](../../design/motion-catalogue.md) "Enquiry desk".

## 1. Scope

**In this step:**
- the enquiry-desk room at `/ask`;
- the first version of `packages/ai`: the provider chain, the librarian agent, the template fallback and the guardrails;
- the AI endpoints;
- proposals confirmed by a person.

**Search** stays as it is today: keyword plus trigram over the library's editions (`searchCatalog` in core).

**Deferred until the Open Library / embedding pipeline exists:**
- semantic search and reciprocal-rank fusion;
- the `similar_works` tool;
- the answer cache;
- promptfoo evals (hardening phase).

`searchCatalog` keeps one seam, a `rank` stage, where vector results join later. Nothing else in this step depends on vectors.

**Providers:**
- Claude goes first, only when `ANTHROPIC_API_KEY` is set.
- Groq follows when `GROQ_API_KEY` is set.
- The fixed template always comes last.
- Gemini, Workers AI and Ollama are left out for now; each can be added later as one more entry in the registry.

## 2. The interaction

The room has one field: the brass label holder on the card drawer.
- **Typing searches.** Catalogue cards update per keystroke, debounced 150 ms, from `GET /api/v1/search`. No AI is involved.
- **Enter asks the librarian.** The answer streams onto the sheet beside the drawer. Asking needs a signed-in member. A signed-out visitor can search, and the sheet offers persona sign-in.
- **Guided demo questions.** Three or four chips under the holder. Choosing one types it into the holder at 24 ms per character, then asks. They are answered from the template, so they are instant and use no model quota.
- **Labelling.** Every librarian answer is marked as AI. A template answer is labelled as such ("Kosha's quick answer"), so a fixed reply never poses as a model's.

## 3. `packages/ai`

`packages/ai` is framework-free:
- It does not import `@kosha/db` or Next.
- It talks to the library only through a `LibrarianTools` interface, which the web server implements with `@kosha/core` and the session's actor.

Units:

| File | Does |
|---|---|
| `providers.ts` | Vercel AI SDK provider registry: Claude (if a key is set), then Groq (if a key is set). Exposes the ordered chain read from env. |
| `breaker.ts` | A circuit breaker per provider. Hard faults open it for 60 s at once; ambiguous faults open it after 3 within 60 s (see "Changes during the build"). Then it lets one trial call through (half-open). In memory, per server instance. |
| `router.ts` | Rules-only intent routing: `find`, `recommend`, `my_loans`, `availability`, `hold`, `renew`, `general`. It returns the intent and the extracted query. No model is used. |
| `tools.ts` | The tool definitions given to the model, with zod input schemas: `search_catalog`, `check_availability`, `my_loans`, `propose_hold` and `propose_renewal` (`get_work` is left out for now; see "Changes during the build"). No tool takes a user or member id. |
| `sanitise.ts` | Treats book metadata as untrusted. It strips HTML and zero-width or control characters and caps fields (description 1,200 characters, title 300). Tool results are wrapped in delimited blocks. |
| `prompt.ts` | The system prompt and the allow-list that builds model input. No names, emails or member ids reach a model. `my_loans` passes only titles, due dates and renewability, with a per-turn reference (`L1`, `L2`…) that the server maps back to the loan id; `propose_renewal` takes that reference. Client-sent history is the member's own text and is sanitised like any other input. |
| `tokens.ts` | Parses `[[work:<id>]]` tokens, where ids look like `OL…W` or `kosha:<slug>`. Drops any token whose id did not come from a tool result in the same turn. |
| `template.ts` | The deterministic answer: it runs the same tools for the routed intent and fills fixed wording. It is the same shape as a model answer: text with tokens, cards and proposals. |
| `librarian.ts` | Runs one turn. It routes, then tries each provider in the chain: tools with at most 4 calls, an 8 s timeout to the first token and 30 s in total. If no provider answers, it falls back to the template. Output is an async stream of events (§4). |

**Decisions:**
- **When the model fails.** If a provider fails before its first text token, the next provider is tried. If it fails after text has started, the turn ends with the template's text replacing what was shown, and the event says so.
- **Cards come from tools, not the model.** The cards for a turn are the works returned by the tool calls that the final text references. Unreferenced tool results don't become cards. The template references all of its own results.
- **Proposals stay pending.** `propose_hold` and `propose_renewal` call back into `LibrarianTools`, which writes a pending `ai_action` and returns its id plus the slip data. The model only ever sees the id and a summary. Nothing changes state until a person confirms.
- **Dependencies:** `ai` (AI SDK core), `@ai-sdk/groq`, `@ai-sdk/anthropic` and `zod`. Exact versions are checked against current docs when the plan is written.

## 4. API

**`POST /api/v1/ai/chat`**
- Signed in only. Body `{ message: string (1–500), history?: {role, text}[] (at most 6 turns, each ≤ 1,000), mode?: "live" | "template" }`. `mode: "template"` is what the guided chips send.
- Responds with `text/event-stream`.
- Events, in order:
  1. `intent`: `{ intent }`;
  2. `cards`: `{ items: BookCard[] }` (a book as the UI shows it: ids, title, author, call number, availability), which may repeat as tools return;
  3. `text`: `{ delta }`, repeated;
  4. `proposal`: `{ actionId, kind, slip }`, one per proposal;
  5. `replace`: `{ text }`, sent only when a model failed mid-stream and the template took over;
  6. `done`: `{ source: "claude" | "groq" | "template" }`.
  
  An `error` event (`{ message }`) can also appear, followed by `done`, when the stream fails after it has started.
- Errors before the stream starts are `problem+json`. Errors after it starts come as an `error` event followed by `done`.

**`POST /api/v1/ai/actions/{id}/confirm`** and **`/cancel`**
- Signed in.
- Confirm runs `placeHold` or `renewLoan` from core with the **session's** actor.
- The `ai_action` must belong to that actor's member, or the answer is `not_found` so that ids don't leak.
- It must be `pending` and not past `expires_at` (30 minutes after creation).
- `Idempotency-Key` is accepted: a retry returns the first result.
- Confirming an action that is already confirmed returns `409 action_not_pending`.
- Confirm counts against the demo write cap like any other write.

**Limits**
- A new rate-limit bucket `ai`: 10 asks a minute per user.
- A daily AI budget per persona session (`KOSHA_AI_TURNS_PER_DAY`, default 30). It is stored as a new `ai_turns` column on `demo_quota`. Past the budget, the turn is answered by the template rather than refused.
- Only a live model turn spends the budget. A template-mode ask (`mode: "template"`) and an ask with no provider configured cost nothing.

**Core**
- A new `proposals.ts` holds `createProposal`, `confirmProposal`, `cancelProposal` and lazy expiry. Every one of them takes the `Actor`.
- Every confirmation and cancellation is written to `audit_log`.

## 5. The room (`/ask`)

Room tokens: bg `#3A2A1C`, paper `#F7EEDB`, ink `#1C1A17`, accent `#B8913A`. The mood is warm oak, quiet help. Before building, port the enquiry desk from the reference artifact (https://claude.ai/artifact/91WeeiLhZnUYfU51BK3E33).

- **Layout at 1440 px:** two columns. On the left, the card drawer with the brass holder and the catalogue cards. On the right, the librarian's sheet with the pocket count.
- **Layout at 390 px:** one column: the holder, then the cards, then the sheet. The phone Ask room comes later and is a separate design.
- **Catalogue card:**
  - a ruled card with a red top line;
  - the call number and ISBN in IBM Plex Mono;
  - title and author;
  - an `AvailabilityLabel` (status dot plus word, with the true count and the wait);
  - the whole card is a button with the full title, which links to the Book page once that exists.
- **Librarian sheet:**
  - `LibrarianMessage`: Caslon italic, AI-marked, `aria-live="polite"` and `aria-busy` while streaming;
  - `[[work:…]]` tokens render as inline book references, using data from the `cards` events;
  - each proposal renders as a `ProposedAction` hold slip with Confirm and Not now.
- **Motion,** with exact values in `motion.ts`, added from the catalogue:
  - **Riffle:** opacity 0, `translateY(26px) rotate(−1deg)` to rest, 500 ms with `arrive`, k × 90 ms stagger, at most 8 cards.
  - **Hover:** cards lift on hover and focus.
  - **Voice:** the answer starts 400 ms after the cards. A live answer streams at the model's pace; a template answer is paced at 55 ms per word.
  - **Reorder:** FLIP.
  - **Confirm:** the stamp (480 ms); then, at +700 ms, the slip slides into the pocket (600 ms with `turn`); then the count ticks up.
  - **Reduced motion:** final states only, with text shown at once.
- **Keyboard:** the holder takes focus first. Enter asks, arrow keys move through the cards, and Confirm and Not now are buttons. Every borrow action works by keyboard.
- **No AI on first view.** The page prerenders its shell. Opening `/ask?q=…` shows search results only and does not ask the librarian.
- **Navigation:** add the room to `MemberHeader`.

## 6. Error handling

| Case | Behaviour |
|---|---|
| No provider key set | The template answers every ask, and `done.source` is `template`. |
| Groq returns 429 or 5xx, or times out | The breaker opens and the next provider in the chain (or the template) answers. The user sees an answer either way. |
| The model names a work no tool returned | The validator removes the token from the text; no card is shown for it. |
| The model attempts a state change | Not possible: the only write tools are `propose_*`, and those write pending rows. |
| Confirm fails a core rule (hold limit, already borrowed and so on) | The slip shows core's problem message, it is not stamped, and the action stays pending until it expires. |
| Discovery database unavailable | No effect: this step reads only the circulation database. |

## 7. Testing

**`packages/ai`** (Vitest with the AI SDK's mock language model):
- the router's intent table;
- the token validator, including injected and unknown ids;
- the prompt allow-list: no member name or email in any prompt;
- sanitising, including HTML and zero-width injection in a description;
- the 4-tool cap;
- the fallback order when a provider fails or times out before and after its first token;
- the template's output for each intent.

**Core** (PGlite):
- create, confirm and cancel;
- another member's action answers `not_found`;
- expired actions;
- confirming twice;
- confirm respects hold limits;
- audit rows are written.

**API:**
- SSE event order for a template turn;
- the auth requirements;
- the `ai` rate limit;
- falling back to the template once the budget is used up.

**UI:**
- screenshots at 1440 px and 390 px saved to `docs/screenshots/step-5-ask/`;
- a reduced-motion pass (with `matchMedia` stubbed);
- a keyboard-only pass: search, ask, confirm a hold.

## 8. Done when

- Typing in the holder riffles catalogue cards from the index, with call numbers and status words.
- Enter streams the librarian's answer. With no keys it comes from the template, and with `GROQ_API_KEY` it comes from Groq. Both are marked as AI.
- Every hold or renewal the AI suggests is a slip that a person confirms. Confirming stamps the slip and files it into the pocket, and the hold shows on Home.
- No member name, email or id appears in any model prompt (tested).
- `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.

## Changes during the build (2026-12-10)

The build changed several decisions made above. Where this section and an earlier one disagree, this section wins. The plan file (`docs/superpowers/plans/`) is left as the historical record.

### Providers and the circuit breaker
- **Default Groq model is `qwen/qwen3.8-27b`.** `llama-3.3-70b-versatile` no longer exists on Groq (it returns 404 `model_not_found`). In a live comparison qwen answered fastest (about 0.7 s to the first word); `openai/gpt-oss-120b` and `gpt-oss-20b` were slower or answered less well. `KOSHA_GROQ_MODEL` overrides it, and `KOSHA_CLAUDE_MODEL` does the same for Claude (default `claude-haiku-5-5`).
- **Groq free-tier limit** is about 7,000 input tokens a minute. One ask uses roughly 1,000–2,200 input tokens after trimming, so expect a handful of live answers a minute. Past that Groq returns 429, the breaker pauses it and the template answers.
- **Hard faults** (429, 5xx, 401, 403, timeouts and network errors) pause the provider at once for 60 s.
- **Ambiguous faults** (an empty answer, another 4xx, a stream error, a dropped token, a false claim, an ungrounded answer, an invented date or an invented wait) pause the provider only after 3 within 60 s. The count resets after 60 s. A fault while the breaker is open, or a failed trial, re-opens it at once.
- **Not counted as faults:**
  - A caller abort or an abandoned stream releases the provider's trial request without changing the count.
  - An empty search counts as a success for the provider, and the template answers.
- **Steps:** a turn runs at most 3 model steps (`MAX_STEPS`), with at most 4 tool calls, to stay inside Groq's token budget.

### Grounding guard
- For every intent except `general`, the first model step must call a tool (`toolChoice: required`).
- An answer is accepted only if it:
  - cites at least one book that a tool returned in this turn;
  - drops no tokens;
  - makes no unbacked slip claim (a hold or renewal said to be done with no matching proposal);
  - mentions no date that this turn's `my_loans` did not return. Tool dates are compared as full `YYYY-MM-DD`: a year written in the answer must match; with no year, the day and month must. A date the member wrote in this turn's message may be echoed, but only exactly as written (kept apart in `TurnState.echoDates`): "15 Dec" only as "15 Dec", never "15 Dec 2027"; "15 Dec 2026" only with 2026;
  - gives no wait that this turn's `check_availability` did not return (see "Waits" below).
- Otherwise the template replaces it (one `replace` event, then the template's cards, proposals and `done`).
- **Waits (final review C1).** Every wait a tool returns is recorded in the turn (`TurnState.waits`). `waits.ts` reads the waits an answer gives: any range of days ("9–16 days", "9-16 days", "9 to 16 days", "between 9 and 16 days") and one number of days after wait wording ("about 3 days", "around", "roughly", "in 3 days", "wait 3 days", "the wait is 3 days", "waiting 3 days"). A number of days with no such wording ("a 14 days loan") is not a wait. A wait that matches no recorded one, or any wait when none was recorded, is a fault. A demo wait the answer didn't label is not a fault: " (Wait times here are demo estimates.)" is added to the shown text (as a last `text` delta, or in the `replace` after narration), and that text is what the cards and the member's history use. The prompt asks for "(demo estimate)" after a demo wait.
- **False claims (final review C2).** The claim check now also catches "I renewed [[work:…]]", "I've reserved a copy for you", "Your copy is reserved", "[[work:…]] has been reserved" and "You're (now) on the waitlist/queue" (a hold claim). A passive claim needs the member's own book ("your copy/book/loan") or a book token as its subject, and "reserved for someone else/another" never counts, so "It is reserved for someone else." is kept. A done-sounding sentence that names no hold, renewal, slip or "it" ("I've put together a few books for you") claims nothing.
- **Residual risk:**
  - an invented plain-text title placed next to a real token can still pass, because plain text can't be checked against the tools;
  - `general`-intent answers are not grounded (no tool is required and no book need be cited), so a long question that matches no rule can get books named from the model's memory, as plain text;
  - only capitalised, written-out dates ("13 Dec", "December 13th, 2026") and ISO dates are parsed: lowercase ("13 dec") and numeric forms ("13/12") are not checked. Number words in waits ("nine days") are not read either.

### Model tools
- `get_work` is left out of the model's tool set until the Open Library pipeline fills the discovery data. `LibrarianTools.getWork` stays, because `check_availability` uses it.
- `search_catalog` sends the model at most 5 books; the turn's cards can hold more.
- History is capped at 4 turns (`MAX_HISTORY`). It carries book titles, not tokens, so the model never sees an id it might reuse without a lookup. Turns that are empty once cleaned are dropped, and so are librarian turns at the start, so the first message is always the member's (Anthropic requires it). The room adds an ask to history only when its answer is non-empty.
- **Holds already had (final review I3).** `LibrarianTools.proposeHold` returns `Proposal | HoldRefusal` (`{ refused: "already_held" | "already_on_loan", title }`). The server checks the actor's own open holds and active loans (`memberId: actor.memberId`) for any edition of the work before it writes a proposal, so a slip the member could never stamp is not offered. The template says "You already have a hold on [[work:…]]." or "You already have [[work:…]] on loan."; the model tool returns `{ slipReady: false, reason }`. A refusal is a value, not a throw, so a template turn never becomes an SSE error.

### Router
- The query is taken from the first sentence that leaves one. Initials and abbreviations such as Mr, Dr and Mrs do not end a sentence.
- A purpose clause ("for my 12 year old cousin") is trimmed from the query.
- **Pronouns are not titles (final review I6).** For find, recommend, availability and hold, a query that names no book ("it", "that one", "this one", "my books") gets "Which book do you mean? Give me a title, author or subject." from the template, with no lookup (so nothing is logged as a not-found search).

### API
- Template-mode asks and asks with no provider cost no AI budget.
- `my_loans` returns only the signed-in member's own loans, including for a librarian.
- The pocket count on `/ask` counts only the actor's own open holds, including for a librarian.
- `KOSHA_AI_TURNS_PER_DAY=0` turns live AI off: every live ask is answered by the template. An empty or invalid value means 30.
- Each Confirm click sends a fresh idempotency key, so a refused confirm can be retried. Core still runs a proposal at most once (`FOR UPDATE` and a status re-check).

### Room UI
- A `replace` event swaps the shown text whatever the source, and cancels any template pacing.
- A slip whose confirm is in flight survives a new question.
- Leaving `/ask` aborts any work in progress.
- History is sent with titles in place of tokens.

### Motion catalogue
Hover lift (−6 px, 300 ms) and FLIP (400 ms) are new values. The other differences from the artifact are listed under "Enquiry desk" in `docs/design/motion-catalogue.md`.
