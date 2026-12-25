# Build plan

What the [system spec](superpowers/specs/2026-12-09-kosha-library-design.md) asks for, and where it stands on 25 December 2026.

## Built

- Every room in DESIGN.md §4, for members, staff and phones, and the ⌘K card drawer.
- Circulation, holds, fines, privacy and the REST API; the daily job; MARC import and export; the catalogue over MCP.
- The librarian: Claude, Groq, Gemini, Workers AI, then the template; proposals only; every tool call audited; evals.
- ISBN drafts from Open Library, then the Library of Congress.
- Security headers, error and offline pages, install on a phone.
- End-to-end, keyboard and accessibility checks in CI; a Docker image and a [deployment guide](deploy.md).

## Needs the owner

| Task | What it takes |
|---|---|
| Put the site online | Vercel and Neon accounts ([deploy.md](deploy.md)) |
| Search by meaning | A Cloudflare account and token, then `pnpm pipeline:embed`. The cut-off distance in `server/semantic.ts` is a guess until then |
| Email notices, shared rate limits | Resend and Upstash accounts |
| Try Gemini and Workers AI | A key each. Neither has answered a real question yet |
| The 25,000-title catalogue | Permission to download the Open Library dumps (several GB) |
| Moods, themes and age estimates (`work_ai`) | Permission to install Ollama and download a model |

## Still to build

1. **Child-safe search.** The age filter inside the search SQL. It needs an age band for each book: estimated by the enrichment step above, or set by a librarian. Until then nothing hides an adult title from a child's account.
2. **Subject check** against id.loc.gov when a draft is filed.
3. **Answer cache.** Repeat questions cost a model call each. Guided questions already use the template.
4. **Error reports** to Sentry and traces to Langfuse. `.env.example` lists their keys, but nothing reads them yet.
5. **Borrowed-together scores** (`work_sim`). Only worth it with real loans; the demo's are invented.
6. **More than one library.** The spec puts this later.

## Differs from the spec

- The Content-Security-Policy allows inline scripts: pages are prerendered, so they can't carry a nonce.
- Google Books is not asked for ISBNs: it allows no requests without a key.
- End-to-end checks drive the installed Chrome directly instead of Playwright, and loading speed is measured the same way instead of with Lighthouse.
