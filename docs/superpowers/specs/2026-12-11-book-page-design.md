# Book page — step design

Status: approved in conversation on 2026-12-11. This document covers the build step for the **Book page (पुस्तक)** room. The UI is governed by [docs/DESIGN.md](../../DESIGN.md) §4 "Book page" and §5 "Spine to cover". Exact motion values are in [docs/design/motion-catalogue.md](../../design/motion-catalogue.md) under "Spine → cover (book page)", "Date stamp" and "Place a hold". The reference artifact (https://claude.ai/artifact/91WeeiLhZnUYfU51BK3E33) builds this room only partly. Where it is silent or contradicts the spec, this document decides.

## 1. Scope

**In:**
- the `/book/<work id>` page and the same page shown as a modal over the room it was opened from;
- the spine-to-cover motion;
- the two-page spread;
- the anonymous holds queue with wait bars;
- placing a hold, and renewing your own loan;
- links into the page from every spine and book reference that exists today (the Home shelf, `/ask` catalogue cards, and book names in librarian answers).

**Out:**
- cancelling a hold (that belongs to My shelf);
- "Suggest a purchase" for titles the library doesn't hold (that belongs to purchase requests);
- the description and subjects content. The page shows these sections only when discovery data exists. Today it doesn't, until the Open Library pipeline runs.

## 2. Routing

- **Full page.** `apps/web/src/app/book/[id]/page.tsx` serves direct links, refresh and sharing. `id` is the work id, URL-encoded (`kosha:the-wild-robot` becomes `kosha%3Athe-wild-robot`).
- **Modal.** An intercepting route, `apps/web/src/app/@modal/(.)book/[id]/page.tsx`, renders the same content in a dialog over the current room when you navigate from inside the app. The root layout gains a `modal` parallel-route slot, plus a `default.tsx` that renders `null`.
  - Before writing either route, read the Next 16 docs in `node_modules/next/dist/docs/` on intercepting and parallel routes.
- **Dialog behaviour.**
  - It is a real dialog: `role="dialog"`, `aria-modal="true"`, labelled by the title.
  - Focus moves into it and is held there.
  - Esc, the Close button and a click on the backdrop all go back (`router.back()`). Focus then returns to the spine that opened the dialog.
- **Unknown work id.** The full page shows a `notFound()` page in the room's style. The modal shows the same message inside the dialog.

## 3. Data

### 3.1 `loadBook(db, actor | null, workId, now)` in `apps/web/src/server/book.ts`

Server-only. It reads everything through core.

| Part | Source | What it holds |
|---|---|---|
| work | `getWork` | Editions, combined availability, and the wait for a new hold. |
| discovery | the discovery database | Subjects and description. Returns `null` when the database or the row is missing. Failures are logged by type only. |
| copies | new core read `copiesForWork` | Each circulating copy: accession, shelf, status, and the due date of an active loan if there is one. |
| queue | new core read `holdQueue` | Positions only, plus `you` when the asker holds that place. |
| you | the asker's member only | Their open hold on this work (position, status, ready-until, pickup shelf) and their active loan of it (due date, renewals left, overdue flag). `null` when signed out. |

- `copiesForWork` never returns member ids, names, or anything else that identifies who has the copy.
- `you` is scoped with `memberId: actor.memberId` for staff and members alike.

### 3.2 New core reads in `packages/core`

- **`copiesForWork(db, libraryId, workId, now)`** returns `{ accessionNo, shelf, status, dueDate | null, editionId }[]`.
  - Copies are ordered by accession.
  - Lost, damaged and withdrawn copies are left out.
- **`holdQueue(db, actor | null, workId, now, max = 5)`** returns `{ total, positions: { position, lowDays, highDays, isDemo, you: boolean }[] }`.
  - Waits come from the existing `waitForEdition` maths, for the edition each hold is on.
  - Only the first `max` positions are returned. The asker's own position is always included, even when it falls after `max`.
  - No member id ever leaves core.

## 4. The spread

Room tokens: bg `#D9CDB6`, paper `#FBF7EE`, ink `#1C1A17`, accent `#123F3D`. The layout follows the artifact's `MK.book` mock.

The spread is two paper pages side by side, with inner gutter shading (`inset ±20px 0 30px -20px rgba(0,0,0,.2)`).
- In the modal, it is centred: `width min(980px, 94vw)`, `max-height 90vh`, backdrop `rgba(28,26,23,.55)`.
- On the full page, it sits on the room background.

### Left page (stays put; does not scroll)

- **Cover.** A bookcloth cover, 200×300, in the book's cloth colour (`clothFor(workId)`). It shows the title in Caslon Display and the author, at rest `rotateY(-14deg)`, and tilts with the cursor by up to ±4°. The tilt is static under reduced motion and on touch.
- **Title** (Caslon Display, 38px), author, then publisher · year.
- **Call number and ISBN** in Plex Mono.
- **Availability**, as an `AvailabilityLabel` with a dot and a word, from real availability.
- **Subjects and description**, only when discovery has them. AI-estimated subjects carry the dotted "check" tag.

### Right page (scrolls)

- **Copies table.** Columns: Copy, Where, Status. A copy on loan shows only "on loan · due 15 Dec", never who has it.
- **Editions.** Shown only when the work has more than one: year, publisher and ISBN for each.
- **Holds queue.**
  - One row per position: "1st in line" / "2nd in line" …, an amber bar sized by `highDays`, and "about 9–16 days".
  - After 5 positions, the queue ends with "+N more".
  - The heading carries "predicted wait (demo estimate)" when `isDemo`.
  - "No one is waiting." when the queue is empty.
  - Your row is marigold and labelled "you".
- **Actions** (section 5).

### Phone (< 760 px)

A single column: the cover (smaller, 140×210), the details, then the right-page sections. The dialog becomes a full-height sheet.

## 5. Your actions

The person's own click is the confirmation, so there is no AI on this page.

| State | Shows | On click |
|---|---|---|
| Signed out | "Sign in as a demo reader to place a hold" (links to `/`) | — |
| No hold, no loan, copies circulate | A "Place a hold" button (it says "Hold for pickup" when a copy is on the shelf) | `POST /api/v1/holds { editionId }` with an `Idempotency-Key`, using the edition with a copy on the shelf or else the most copies. Then the stamp lands: `YOU ARE <POSITION>` with an ordinal suffix that works for every number (1ST, 2ND, 3RD, 4TH, 11TH, 12TH, 13TH, 21ST…), or `HOLD PLACED · SHELF H-2` when a copy went straight to the hold shelf. Your marigold bar joins the queue with your real wait. |
| You hold it | "You're 4th in line · about 14–32 days (demo estimate)", or "Ready on shelf H-2 until Sat 12 Dec" | — |
| You have it on loan | Your date slip (`DateSlip`) with due date and a Renew button | `POST /api/v1/loans/{id}/renew`. A new date stamp lands on the next ruled line. A refusal from core (someone waiting, renewal limit, overdue) shows as a `role="alert"` line. |
| Not held (no circulating copies) | "Kosha doesn't hold a copy of this book." | — |

Errors from the API show their problem `detail` in madder with `role="alert"`. The stamp is not shown in that case.

## 6. Motion (exact values in `motion.ts`, from the catalogue)

- **Spine to cover.**
  - Where the browser supports View Transitions, the spine and the cover share a `view-transition-name`. Check Next 16's support before building; React's `<ViewTransition>` or `document.startViewTransition` around the navigation.
  - Elsewhere, the artifact's ghost:
    - a `.cloth` element in the book's colour moves from the spine's rect to the cover's rect, `perspective(700px) rotateY(70deg)` → `rotateY(-14deg)`, over 620 ms with `arrive`;
    - the real cover stays hidden until the ghost lands;
    - the ghost must measure the cover's rect **after** the panel has settled, so it doesn't land low as it does in the artifact.
- **Panel arrive.** The backdrop goes `rgba(28,26,23,0 → .55)` over 400 ms. The panel goes from opacity 0 at `translateY(30px)` to rest: opacity over 350 ms, transform over 450 ms with `arrive`.
- **Queue bars.** Bars grow `scaleX 0 → 1` from the left over 800 ms with `arrive`, staggered 100 ms. Your new bar rises from y 10px and opacity 0 over 400 ms.
- **Stamps.** The existing `MOTION.stamp` (480 ms). Renewal stamps use −3° on the slip.
- **Reduced motion.** Final states only. No ghost, no tilt, no bar growth, no stamp scale. Text and data appear at once.

## 7. Entry points

- **Home shelf spines** (the `Shelf` / `BookSpine` components) become links to `/book/<id>`, so the modal opens over Home.
- **`/ask` catalogue cards** open the book; the card is a link. "Ask about this book" moves to a small secondary button on the card.
- **Book names in librarian answers** (`<cite>`) become links to the book.
- **Accessibility.** A spine stays a single focusable control with its full title. Enter opens the book. After the dialog closes, focus returns to it.

## 8. Error handling

| Case | Behaviour |
|---|---|
| Unknown work id | `notFound()`: "This library doesn't hold that book." Shows a link back to Ask Kosha. |
| Discovery database down | The subjects and description sections are hidden; the type of failure is logged. |
| Hold refused by core (limit, already held, on loan) | The problem detail shows in an alert line. No stamp; the button stays. |
| Network failure | "That didn't go through. Try again." in the alert line. |
| Database unavailable | The room shows the same "closed" state Home uses. |

## 9. Testing

- **Core** (PGlite, seeded):
  - `copiesForWork` returns accession, shelf, status and due date, and its output never contains a member id. Assert on the JSON string.
  - `holdQueue` returns its positions in order. Its waits match `waitForEdition`. `you` is set only for the asker. The asker's position is included past `max`. No member id appears in its output.
- **Web:**
  - `loadBook` for each case: signed out; a member with no hold; a member holding the book; a member with the book on loan (Aisha and Godaan); staff (Ravi, who sees only his own standing); an unknown id.
  - The hold flow through the API harness stamps the returned position.
  - The ordinal helper, as a unit test.
- **UI** (browser pane and headless screenshots):
  - Screenshots at 1440 px and 390 px of the full page, the modal over Home, and after a hold.
  - A keyboard path: Tab to a spine, Enter, Tab inside the dialog, Esc returns focus.
  - A reduced-motion pass.
  - `docs/screenshots/step-6-book/`.

## 10. Done when

- Clicking any spine or book reference opens the book in a dialog over the room, with the spine swinging into the cover. Reloading the same URL gives the full page.
- Copies, editions and the queue come from the database. Waits are labelled as estimates or demo estimates. No other member is identifiable anywhere on the page.
- Place a hold stamps your real position and adds your bar. Renew stamps your new due date.
- The keyboard path, reduced motion, and 1440 px and 390 px all pass.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass.
