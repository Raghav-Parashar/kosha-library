# Kosha Library security rules

- `packages/core` functions take an `Actor` from the server session. Never accept a member or user ID from a request body, query string or LLM tool input as the identity that acts.
- Every read or write of loans, holds, fines, reading logs or member records must check the actor owns the record or has the librarian/admin role (IDOR).
- Anything that shows books to a reader filters by `readerBand(actor)` inside the query (`suits()` in `packages/core/src/ages.ts`). Never take the band from the request, and never cache one band's results for another.
- Members sign in with a card number and password (`packages/core/src/accounts.ts`). Never store, log, audit or return a password or setup code: only hashes are kept, and a setup code is shown once, in the response that made it. A wrong card and a wrong password get the same answer. Only an admin may register staff or give staff a new setup code.
- A member's email address is theirs: it counts only after its link is confirmed, staff see only that one exists, and a password-link request answers the same for every card. Link tokens go after the `#`, and only their hashes are stored. Changing the address or closing one's own account asks for the password again; a new setup code from the desk, or a changed password, ends every link asked for before it.
- The address a request came to picks the library and gives no rights: a session counts only where its user is a member.
- AI tools never change state directly. `propose_*` tools write an `ai_action` row; only `POST /api/v1/ai/actions/:id/confirm` with the session actor executes it.
- Prompts are assembled only from allow-listed fields. Member names, emails, member IDs and reading history must never be sent to any LLM provider.
- Book metadata (descriptions, MARC, Open Library data) is untrusted: strip HTML and zero-width characters, cap length, and place it only inside delimited tool results, never in the system prompt.
- Model output that references books must use `[[work:OL…W]]` tokens validated against tool results from the same turn; never render model-provided ISBNs, availability or wait times.
- Search input must be parameterised; never build regex or SQL from user strings.
- Checkout, return and hold allocation run in one transaction with row locks; mutations accept an Idempotency-Key.
- Secrets live only in environment variables; nothing secret may use the `NEXT_PUBLIC_` prefix. `legacy/` is never committed.
