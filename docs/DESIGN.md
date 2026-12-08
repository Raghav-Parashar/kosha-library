# Kosha — design spec: Bookcloth and gilt

> For Claude Code. Replaces the “Paper and ink” draft. Where it conflicts with existing design rules, this wins; update them and list what changed.
>
> Reference implementation (owner: Raghav, public): https://claude.ai/artifact/91WeeiLhZnUYfU51BK3E33 — every animation below exists there as working code. Exact values are extracted in [design/motion-catalogue.md](design/motion-catalogue.md).

## 0. How to work
1. Read everything. Reply with what already exists, what changes, and the build order. Don't code until I reply.
2. Order: tokens + fonts → BookSpine, DateSlip, ProposedAction (hold slip), LibrarianMessage → landing (cover opens) → Home → Search/Ask → Book page → My shelf → librarian Command centre → Circulation → Catalogue drafts → the rest → phone screens. Send 1440px and 390px screenshots after each.
3. All motion values in one config file. Demo data only; never invent availability or wait times in production.

## 1. Idea
Kosha (कोश) means treasury, as in शब्दकोश. The interface is made of what a library is made of: woven bookcloth, gilt foil, marbled endpapers, date-due slips in card pockets, catalogue cards, spine labels and stamps. Opening the app is opening a book. Every screen is a room of the library.

Kept from the first draft: the AI proposes and a person confirms; true availability, shelf and wait on every card; AI text always marked, AI-estimated fields tagged “check”; nothing waits for an LLM on first view; WCAG 2.2 AA; English + Hindi.

## 2. Tokens
| Token | Value | Use |
|---|---|---|
| `--vellum` | #F3EBDD | page ground (light) |
| `--sheet` | #FBF7EE | raised paper: slips, cards, pages |
| `--ink` | #1C1A17 | text |
| `--ink-2` | #5C554B | secondary text |
| `--cloth-teal` | #123F3D | primary: bookcloth, primary buttons |
| `--cloth-madder` | #8E2F2A | overdue, stamps, catalogue red line |
| `--gilt` | #B8913A | foil: decorative only, never text below 18px |
| `--marigold` | #F2A33A | ready and action, nothing else |
| `--on-shelf` | #2F6B4F | status: on shelf |
| `--waitlist` | #B7781B | status: waitlist |
| `--endpaper-blue` | #2C4A7A | rules on slips, marbling |
| `--oak` | #6B4A2E | librarian surfaces, shelves |
| `--night-ink` | #15130F | dark mode ground (reading lamp) |
| `--night-paper` | #EDE3D0 | dark mode text |

Type: Libre Caslon Display (headings, the mark), Libre Caslon Text italic (the librarian’s voice), Hanken Grotesk (interface), IBM Plex Mono (call numbers, ISBN, accession, stamps), Noto Serif Devanagari (Hindi).
Shape: 4-pt grid. Corners by object, not one radius: spines 1–3 px, slips 0–4 px, controls 8 px, rooms 12–18 px.
Textures: bookcloth = two 1px weave gradients + soft light; paper grain at 3–6% multiply; off in print and reduced data.
Gilt: only for the mark, covers and display headings ≥ 18 px; never for body text or status.
Status: on shelf = green dot + word, waitlist = amber dot + wait, overdue = madder; never colour alone.

## 3. The mark
A K made of a shelf and an open book: an upright spine with two gilt bands, and beside it a book falling open whose two covers form the arms of the K, pages fanned between, a marigold ribbon bookmark hanging from the fold. Wordmark “Kosha” in Libre Caslon Display, कोश beneath. Build animation (once per session): spine slides up, the upper cover swings open with overshoot, pages fan in, the ribbon unrolls. The page-scroll progress indicator is the same ribbon hanging from the top right.

## 4. Rooms (screens)

### Landing (मुखपृष्ठ) — Members
Room: **The closed book** · bg `#E9DFCC` · paper `#123F3D` · ink `#F3EBDD` · accent `#B8913A` · mood: Ceremonial, inviting

A bookcloth cover with a blind frame and gilt mark. Scroll opens it onto a live marbled endpaper and an ex libris plate with the two demo personas.

- Enter: Cover lifts 2° as if picked up
- Scroll: The cover and flyleaf turn like real pages, scrubbed by scroll
- Cursor: Gilt catches the light where the cursor is; drag combs the endpaper ink
- Click: A persona button turns straight to that reader’s first page
- Build: CSS 3D leaves (preserve-3d per leaf, z-order by turn), canvas marbling (closed-form ink-drop and tine maths)

### Home (आज) — Members
Room: **The reading room** · bg `#EFE6D4` · paper `#FBF7EE` · ink `#1C1A17` · accent `#F2A33A` · mood: Daylight under a skylight

Soft skylight shafts drift across vellum. The ready hold is a teal card with a marigold ribbon; due-soon loans are date slips; recommendations are a short shelf of spines.

- Enter: Ribbon drops on the ready hold; slips slide up
- Scroll: Light shafts drift slowly; nothing else moves
- Cursor: Spines tilt toward the cursor
- Click: Renew both stamps new dates on both slips
- Build: CSS, Rive ribbon

### Search and Ask Kosha (पूछिए) — Members
Room: **The enquiry desk** · bg `#3A2A1C` · paper `#F7EEDB` · ink `#1C1A17` · accent `#B8913A` · mood: Warm oak, quiet help

An oak card drawer with the search field in its brass label holder. Results are catalogue cards; the librarian answers in Caslon on a sheet beside it.

- Enter: The query types into the holder, cards riffle up
- Scroll: None
- Cursor: Cards lift on hover
- Click: Confirm hold stamps the slip and files it in your pocket
- Build: Streaming text into a polite live region; FLIP for result reorder

### Book page (पुस्तक) — Members
Room: **The open book** · bg `#D9CDB6` · paper `#FBF7EE` · ink `#1C1A17` · accent `#123F3D` · mood: A spread on the table

The page is a two-page spread: the cover and details on the left, copies, editions and the holds queue with predicted wait on the right.

- Enter: The spine you clicked swings round into the cover (shared element)
- Scroll: Right page scrolls, cover stays
- Cursor: Cover tilts slightly
- Click: Place a hold adds you to the queue and redraws the wait bars
- Build: View Transitions API (spine → cover), framer-motion fallback

### My shelf (मेरी अलमारी) — Members
Room: **Card pockets** · bg `#E7DCC6` · paper `#C9A779` · ink `#3B2A14` · accent `#8E2F2A` · mood: Tactile, personal

Every loan is a date slip in a kraft pocket, holds are reserve slips, history (if opted in) is a ruled reading log.

- Enter: Slips rise out of their pockets
- Scroll: None
- Cursor: A slip lifts from its pocket on hover
- Click: Renew stamps a new date on the next ruled line
- Build: CSS, ruled-grid alignment

### Collections (संग्रह) — Members
Room: **The display table** · bg `#1F3B2F` · paper `#F3EBDD` · ink `#F3EBDD` · accent `#B8913A` · mood: Curated, gallery-like

Green baize table, books standing face-out with folded tent cards written by librarians.

- Enter: Books stand up one by one
- Scroll: The table pans sideways
- Cursor: A book tilts back to show its cover
- Click: A book opens its page
- Build: CSS 3D

### Privacy centre (गोपनीयता) — Members
Room: **The vault** · bg `#2B3438` · paper `#E9ECEA` · ink `#1D2427` · accent `#7FB7A4` · mood: Calm, secure, plain-spoken

Steel-grey room, each choice a sealed envelope: reading history opt-in, export, delete. Plain language, no dark patterns.

- Enter: Vault door dial turns once
- Scroll: None
- Cursor: None
- Click: Export seals an envelope; delete shreds the history into strips
- Build: CSS

### Command centre (नियंत्रण) — Librarians
Room: **The circulation office** · bg `#2B2017` · paper `#F1E6D0` · ink `#1C1A17` · accent `#F2A33A` · mood: Brass and oak, at a glance

KPIs are rotating date-stamp wheels, not tiles. Buy-next is a stack chart where each title’s stack is holds per copy; searched-not-found is a slip spike.

- Enter: Stamp wheels roll to their numbers
- Scroll: None
- Cursor: Rows lift
- Click: Order on a buy-next row stamps a purchase slip
- Build: CSS 3D wheels, SVG stacks

### Circulation desk (लेन-देन) — Librarians
Room: **The counter** · bg `#123F3D` · paper `#FBF7EE` · ink `#1C1A17` · accent `#F2A33A` · mood: Fast, decisive

Two scan targets: member card, then copy. The result is a date-due slip stamped on the spot.

- Enter: Scan line sweeps
- Scroll: None
- Cursor: None
- Click: Scan → beep flash → stamp lands on the slip
- Build: Barcode via camera or USB scanner, Rive stamp

### Catalogue drafts (सूचीकरण) — Librarians
Room: **The catalogue room** · bg `#4A3423` · paper `#FBF6E6` · ink `#1C1A17` · accent `#8E2F2A` · mood: Careful, archival

AI-drafted records arrive as catalogue cards with the red head line; AI-estimated fields are dotted and tagged check. Approve files the card into its drawer.

- Enter: Cards type themselves
- Scroll: None
- Cursor: Check tags pulse once
- Click: Approve drops the card into the drawer
- Build: CSS, ruled grid

### Members (सदस्य) — Librarians
Room: **The register** · bg `#5A1F1D` · paper `#F3EAD7` · ink `#1C1A17` · accent `#B8913A` · mood: Leather-bound, respectful

A rotary card file of members beside a ledger page of their loans and holds; history appears only if the member opted in.

- Enter: Cards fan in
- Scroll: Rotary flips
- Cursor: None
- Click: Next flips the card file
- Build: CSS 3D

### Holds and pickup shelf (आरक्षण) — Librarians
Room: **The pickup shelf** · bg `#E8DCC4` · paper `#FBF7EE` · ink `#1C1A17` · accent `#F2A33A` · mood: Orderly, bright

Pigeonholes with banded books and marigold slips; expiring holds glow; collected ones leave a gap.

- Enter: Slips drop in
- Scroll: None
- Cursor: Slip lifts
- Click: Mark collected slides the book out
- Build: CSS

### Fines (जुर्माना) — Librarians
Room: **The receipt book** · bg `#2E2A2E` · paper `#F7E9EC` · ink `#1C1A17` · accent `#8E2F2A` · mood: Fair, transparent

Pink carbon receipt book; each fine shows the rule that produced it; waive needs a reason.

- Enter: Carbon sheet peels back
- Scroll: None
- Cursor: None
- Click: Waive stamps WAIVED; collect tears off the receipt
- Build: CSS

### Reports and buy-next (खरीद) — Librarians
Room: **Acquisitions** · bg `#1E2A3A` · paper `#F2EEE3` · ink `#1C1A17` · accent `#F2A33A` · mood: Analytical, honest

Charts drawn as book stacks and date strips; every number says where it came from; searched-not-found is anonymised.

- Enter: Stacks build up book by book
- Scroll: None
- Cursor: Exact value beside the cursor
- Click: Confirm purchase files an order slip
- Build: SVG, D3 scales

### Policies and calendar (नियम) — Librarians
Room: **The notice board** · bg `#B98A5A` · paper `#FBF7EE` · ink `#1C1A17` · accent `#8E2F2A` · mood: Plain rules, pinned up

Cork board: loan periods and fine rules as pinned notices, holidays on a wall calendar.

- Enter: Pins drop, notices settle
- Scroll: None
- Cursor: Notice lifts
- Click: Click a date to stamp it CLOSED
- Build: CSS

### Scan to catalogue (स्कैन) — Phone
Room: **In the stacks** · bg `#141210` · paper `#FBF6E6` · ink `#1C1A17` · accent `#F2A33A` · mood: Quick, handheld

Camera with a marigold frame; the ISBN locks, then a draft catalogue card slides up with AI fields tagged check.

- Enter: Scan line sweeps, card slides up
- Scroll: Card sheet drags
- Cursor: None
- Click: Approve and add files the card
- Build: BarcodeDetector API with ZXing fallback

### Desk checkout (जारी करें) — Phone
Room: **The counter, pocket size** · bg `#123F3D` · paper `#FBF7EE` · ink `#1C1A17` · accent `#F2A33A` · mood: Two taps

Scan member, scan copy, stamp. Same slip as the desk.

- Enter: Slide up
- Scroll: None
- Cursor: None
- Click: Stamp lands
- Build: Same as desk

### My shelf (मेरी अलमारी) — Phone
Room: **Card pockets** · bg `#E7DCC6` · paper `#C9A779` · ink `#3B2A14` · accent `#8E2F2A` · mood: Personal

Pockets stacked; ready hold on top with its ribbon.

- Enter: Ribbon drops
- Scroll: Pockets stack
- Cursor: None
- Click: Renew stamps
- Build: CSS

### Ask Kosha (पूछिए) — Phone
Room: **The enquiry desk, pocket size** · bg `#EFE6D4` · paper `#FBF7EE` · ink `#1C1A17` · accent `#123F3D` · mood: Conversational

The librarian’s Caslon voice, inline book cards, a hold slip to stamp.

- Enter: Answer streams in
- Scroll: None
- Cursor: None
- Click: Confirm stamps the slip
- Build: Streaming, live region

### Walk the shelves (गलियारा) — Later
Room: **The stacks** · bg `#1B1712` · paper `#E9DFC9` · ink `#F3EBDD` · accent `#F2A33A` · mood: Exploratory

A three.js aisle with Dewey signs; search results light up on the shelf before you reach them. Loads only when opened.

- Enter: Lights come on bay by bay
- Scroll: Walks the aisle
- Cursor: Look around
- Click: A lit spine opens its page
- Build: three.js, instanced spines, lazy loaded

## 5. Motion
- **Cover opens.** Landing only: the cover and flyleaf turn on scroll, shaded as they pass the vertical.
- **Spine tilt.** Hover or focus pulls a book forward and tips its top toward you (translateZ 30px, rotateX −8°).
- **Trolley lean.** Scroll speed leans the shelf: each book springs a little later than the one before.
- **Spine to cover.** Opening a book: its spine swings round into the cover on the book page (shared element).
- **Date stamp.** Confirm, renew, check out: the stamp lands with a short overshoot and ink stays on the ruled line.
- **Slip into pocket.** A confirmed hold slip slides down into the card pocket and the count ticks.
- **Ribbon drop.** A ready hold drops a marigold bookmark ribbon that swings once and settles.
- **Gilt catches light.** Foil highlights follow the cursor across gilt text; static under reduced motion.
- **Ink drop and comb.** The endpaper: click drops ink, drag combs it, using the closed-form marbling maths.
- **Catalogue riffle.** Results rise as cards in a short stagger, capped at eight.
- **Voice streams.** The librarian’s answer streams word by word into a polite live region.
- **Stamp wheels.** Librarian KPIs roll like a rotating date stamp to their numbers.

Easing: cubic-bezier(.16,1,.3,1) for arrivals, cubic-bezier(.34,1.56,.64,1) for stamps and ribbons, cubic-bezier(.65,0,.35,1) for page turns. Durations: 150 ms micro, 300–500 ms UI, 800–1200 ms page turns. Reduced motion: final states only.

## 6. Build
- **Components.** shadcn/ui themed with these tokens, plus BookSpine (3D CSS), AvailabilityLabel (spine label with status dot), ProposedAction (hold slip), LibrarianMessage (streamed, AI-marked), DateSlip (ruled grid), ScanSheet, StampWheel KPI, CommandPalette as a card drawer.
- **Motion.** Motion (framer-motion) for layout and shared elements; View Transitions API where supported; GSAP ScrollTrigger only for the landing cover and the stacks walk.
- **Marbling.** Canvas 2D endpaper using closed-form ink-drop and tine transforms; seeded so every member gets their own endpaper on their library card.
- **Rive.** Stamp, ribbon, vault dial and envelope states; lazy loaded; static end-frames for reduced motion.
- **three.js.** Only for Walk the shelves: instanced spines, Dewey signs, loads on open.
- **Fonts.** Libre Caslon Display (headings), Libre Caslon Text (the librarian’s voice), Hanken Grotesk (interface), IBM Plex Mono (call numbers, ISBN, accession), Noto Serif Devanagari (Hindi). Self-host, subset.
- **Speed.** Pre-rendered pages, skeletons shaped like spines and slips, no LLM on first view, search updates per keystroke from the index.
- **Accessibility.** WCAG 2.2 AA; every borrow action by keyboard; spines are buttons with full titles; status never by colour alone (dot + word); reduced motion turns off turning pages, lean, sheen and ribbon.

## 7. Done when
- Landing opens like a book on scroll; endpaper is interactive.
- Every result is a BookSpine with call number and status word.
- Every AI suggestion is a hold slip a person stamps; every AI text is marked.
- Every screen uses its room tokens and its enter/click motion.
- Date slips and catalogue cards keep text on the ruled lines at every size.
- Reduced motion and keyboard-only paths pass.
