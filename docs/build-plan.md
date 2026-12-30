# Build plan

What the [system spec](superpowers/specs/2026-12-09-kosha-library-design.md) asks for, and where it stands on 30 December 2026.

## Built

- Every room in DESIGN.md §4, for members, staff and phones, and the ⌘K card drawer.
- Circulation, holds, fines, privacy and the REST API; the daily job; MARC import and export; the catalogue over MCP.
- The librarian: Claude, Groq, Gemini, Workers AI, then the template; proposals only; every tool call audited; evals.
- Repeated questions to the librarian answered without a model call, kept apart by library and age band.
- Error reports to Sentry and librarian traces to Langfuse, off until their keys are set.
- Borrowed-together suggestions, from pairs at least three readers share. The demo has none.
- Several libraries on one deployment, each at its own address, with real sign-in: a card number and a password the member chooses with a one-time code from the desk.
- A draft's subjects can be edited before filing.
- Members add an email address and confirm it by a link; notices go there, and so does a link for a forgotten password.
- Closing an account: by the member, or by staff. It removes the member and what is kept about them.
- A library of your own has its own cover: its name on the cloth, and a plate that signs members in.
- Online at https://kosha-library.vercel.app, on the free plans of Vercel and Neon.
- The librarian answers questions about fines, holds, open days and borrowing rules from records, with no model.
- Search matches subjects and languages when titles and authors match little.
- Book pages carry their own titles; shared links show the cover; `robots.txt` keeps crawlers out of the rooms. There is no sitemap on purpose: crawling every book would spend the free database hours.
- `pnpm deploy:check`, which tests a deployed site from outside.
- ISBN drafts from Open Library, then the Library of Congress. Filing a draft puts its subjects under their Library of Congress headings.
- Security headers, error and offline pages, install on a phone.
- Child-safe shelves: a child's or teen's account sees only books staff have marked for them, in search and in every other room.
- End-to-end, keyboard and accessibility checks in CI; a Docker image and a [deployment guide](deploy.md).

## Needs the owner

| Task | What it takes |
|---|---|
| Search by meaning | A Cloudflare account and token, then `pnpm pipeline:embed`. The cut-off distance in `server/semantic.ts` is a guess until then |
| Email notices, confirmation and password links; shared rate limits and answers | Resend and Upstash accounts. No real message has been sent yet |
| Error reports and traces | Sentry and Langfuse accounts. Neither has received a real report yet |
| Try Gemini and Workers AI | A key each. Neither has answered a real question yet |
| The 25,000-title catalogue | Permission to download the Open Library dumps (several GB) |
| Moods, themes and age estimates (`work_ai`) | Permission to install Ollama and download a model. Until then librarians mark ages one book at a time |

## Still to build

Nothing from the spec. What remains is in "Needs the owner" above.

## Limits of the age filter

- It follows the account. Signed out, the public catalogue shows everything, and so does the MCP server.
- An unmarked book is hidden from young readers, so their shelves are only as full as the marking. In the demo, 21 books are marked, by our own judgement.
- Staff can still lend or hold any book for a young reader at the desk.

## Differs from the spec

- Recent answers match on a question's words, not its meaning, so two books' answers can't be mixed up.
- The Content-Security-Policy allows inline scripts: pages are prerendered, so they can't carry a nonce.
- Google Books is not asked for ISBNs: it allows no requests without a key.
- End-to-end checks drive the installed Chrome directly instead of Playwright, and loading speed is measured the same way instead of with Lighthouse.
