# Kosha motion catalogue

Exact values lifted from the reference implementation
(https://claude.ai/artifact/91WeeiLhZnUYfU51BK3E33). This file is the source for
`apps/web/src/design/motion.ts`, the single motion config required by DESIGN.md §0.3.
Where the artifact and DESIGN.md disagree, DESIGN.md wins; each such case is marked **⚠ spec wins**.

## Easings and durations
| Name | Value | Used for |
|---|---|---|
| `arrive` (EZ) | `cubic-bezier(.16,1,.3,1)` | arrivals, riffle, slip-up, spine hover, spine→cover |
| `stamp` (BK) | `cubic-bezier(.34,1.56,.64,1)` | stamps, ribbons, drops, pinned notices, stand-up |
| `turn` | `cubic-bezier(.65,0,.35,1)` | page turns, slip into pocket, card filed, sheet dismiss, scan sweep |
| `wheel` | `cubic-bezier(.2,.7,.2,1)` | stamp-wheel digits |
| `easeInOutCubic(t)` | `t<.5 ? 4t³ : 1-(-2t+2)³/2` | scroll-scrubbed cover turn and stacks walk |
| durations | micro 150 · UI 300–500 · page turn 800–1200 ms | |

Reduced motion: every motion resolves to its final state; typing and streaming show full text at once; marbling stays interactive but static until touched; gilt is static.

## Textures (CSS)
- **Bookcloth** `.cloth` with `--c` colour:
  `repeating-linear-gradient(0deg, rgba(255,255,255,.045) 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, rgba(0,0,0,.09) 0 1px, transparent 1px 3px), radial-gradient(120% 90% at 30% 20%, rgba(255,255,255,.08), rgba(0,0,0,.25))`.
- **Paper grain**: fixed full-viewport overlay, SVG `feTurbulence type=fractalNoise baseFrequency=.8 numOctaves=3`, colour matrix to warm brown at alpha .22, overlay `opacity .35; mix-blend-mode: multiply`, `pointer-events:none`. Off for print, `prefers-reduced-data`, and on low-end devices.
- **Gilt text** `.gilt`: `linear-gradient(100deg, #7d5d1f 0%, #b8913a 30%, #f3e0a2 calc(var(--gx) - 6%), #fff3c8 var(--gx), #d9b45c calc(var(--gx) + 6%), #8a6a24 100%)` clipped to text. `--gx` = pointer X as % of viewport, written on `pointermove` (passive). Static 50% under reduced motion.
- **Skylight shafts** `.shaft`: `repeating-linear-gradient(115deg, rgba(255,250,235,0) 0 120px, rgba(255,248,225,.45) 120px 200px, rgba(255,250,235,0) 200px 360px)`, `mix-blend-mode: soft-light`, `animation: translateX(360px) 18s linear infinite`.
- **Ruled paper** `.ruled` with `--L` line pitch and `--rc` rule colour: `repeating-linear-gradient(to bottom, transparent 0, transparent calc(var(--L) - 1px), var(--rc) calc(var(--L) - 1px), var(--rc) var(--L))`, `background-position: 0 var(--ry)`. Margin rule `rgba(142,47,42,.45)`; catalogue head line `rgba(142,47,42,.65)`.
- **Ruled alignment** (`alignRules`): measure the baseline of the element marked `data-first` (insert a zero-size inline probe, read its top relative to the slip, divide by the current scale), then `--ry = ((baseline + 3 − (L − 1)) mod L + L) mod L`. `.hdr` lines are placed at `baseline − 1 + L × data-off`. Re-run on resize (debounced 200 ms) and after fonts load.
  **⚠ Fixed against the artifact** (verified in step 1: every baseline is now exactly 3px above its rule):
  1. If `[data-first]` is a flex or grid row, the probe would become a flex item and measure the wrong spot, so it is inserted into the first descendant that lays out inline text.
  2. A stamp on ruled paper gets `margin-block: -4.5px`, cancelling its padding and border in the line box. Otherwise each stamped row grows to 27px on a 24px grid and every later line drifts.
- **Stamp** `.stampk`: IBM Plex Mono 700 14px, colour and 2.5px border `#8E2F2A`, radius 6px, padding 2px 8px, `rotate(-6deg)`, `mix-blend-mode: multiply`, opacity .9.
- **AI mark** `.ai`: mono 600 12px, teal-2 text, 1px dashed border `rgba(29,92,88,.6)`, pill, background `rgba(29,92,88,.06)`.
- **Check tag** `.chk`: 1.5px dotted `#B7781B` underline, then a `check` chip (mono 600 10px, `#7a4d0f` on `#f6dfb4`, radius 4px).

## The mark (viewBox 0 0 120 120)
- Spine `rect x18 y14 w26 h94 rx2.5`; gilt bands `rect x18 y24 w26 h3.2` and `y95`.
- Lower cover `M47 57 L99 104 L92 111 L43 66 Z`.
- Pages: strokes from (51, 61.5) to (95, 42), (98, 61.5) and (95, 81), width 2.4, round caps.
- Upper cover (group `.lb`, transform-origin 47px 61px in view-box space) `M47 66 L99 19 L92 12 L43 57 Z`.
- Ribbon `M51 63 L59 63 L61 117 L56 112 L51 117 Z`, marigold.
- Colour variants: default (spine teal, covers madder, bands gilt, pages vellum); gilt (gradient `#7d5d1f → #f3e0a2 @.42 → #c9a24a @.58 → #7a5b1e`, bands `#5a4416`, pages teal); mono (all one colour, pages `#F4EDE0`); dark header (spine `#E9DFC9`, covers `#E7CF8A`, pages ink).
- **Build, once per session**: spine `translateY(40px)`, opacity 0 → rest over 0.6s with `arrive`; upper cover `rotate(84deg)` → 0 over 0.9s with `stamp`, delay 0.45s; pages fade in over 0.4s, delay 1s; ribbon `scaleY(0)` → 1 over 0.7s with `stamp`, delay 1.1s (origin at the top).
- **Scroll ribbon**: fixed at the top right (`right: clamp(10px, 2.4vw, 34px)`), 16px wide, height = scroll progress × (innerHeight − 40). Gradient `90deg #c97f12, #f2a33a 40%, #f7c46e 55%, #d98c19`, plus a 10px swallowtail `clip-path: polygon(0 0,100% 0,100% 100%,50% 30%,0 100%)`.

## Landing: cover opens
- Section height `420vh`; sticky stage `top: header height`, `height: 100vh − header`.
- Book 1000×640 with `perspective: 2600px`, scaled by `min(innerWidth × .94 / 1000, (stageH − 80) / 640)`.
- Leaves: `left: 500px; width: 500px; transform-origin: 0 50%; preserve-3d`, with two faces each using `backface-visibility: hidden`.
- `raw = clamp(−rect.top / (sectionH − innerH)) × 3`.
  - `e1 = easeInOutCubic(seg(raw, .3, 1.1))` (cover); `e2 = easeInOutCubic(seg(raw, 1.6, 2.4))` (flyleaf).
  - Cover `rotateY(−180·e1)`; flyleaf `rotateY(−180·e2)`; z-index swaps at e = .5 (cover 30 → 11, flyleaf 20 → 12).
  - Shading opacity is `sin(π·e) × .9`. The shade gradient is `90deg rgba(0,0,0,.45) → 0 at 70%` for the cover, and .30 for the flyleaf.
  - Spread `translateX(−250·(1 − e1))`, so the closed book sits centred.
  - Caption steps: raw < .95 shows the cover caption, < 2.1 the endpaper caption, and anything higher the first-page caption.
  - At raw > 2.2 the ready-hold ribbon drops once.
  - Reduced motion: `e1 = raw > .7 ? 1 : 0`, `e2 = raw > 2 ? 1 : 0`.
- Persona button: smooth-scroll to `sectionTop + (sectionH − innerH) × .92` (instant under reduced motion).
- **Enter** (the spec's "cover lifts 2°"): `translateY(0 → −10px → 0)` and `rotate(0 → −1.5deg → 0)` over 1400 ms ease-in-out, delay 300 ms. **⚠ spec wins**: use −2°.

**⚠ Changed from the artifact in step 3:**
- **Phone mode.** Below a spread scale of 0.62, the book shows one page at a time: scale = `min(innerWidth·.94/500, (stageH−80)/640)`. A camera pans to the left page:
  - 1.1–1.3: eased pan to the endpaper
  - 1.3–1.45: hold on the endpaper
  - 1.45–1.6: eased pan back
  - spread shift is `−250 + 500·cam`
  - captions run cover → plate → endpaper → plate → first page.
- **Stage overflow is `clip`, not `hidden`.** A hidden box can still be scrolled, and focusing a persona button slid the whole book off-centre.
- **Redraw on every `scroll` and `scrollend`, directly, with no deferred rAF.** A deferred rAF can be paused in a background tab, and the old pending flag then swallowed every later scroll.
- **Programmatic jumps redraw afterwards.** Persona buttons and keyboard focus call the redraw themselves after scrolling.
- **Keyboard focus on a persona button scrolls to the plate.** Desktop goes to raw 1.35, phone to 1.62. This happens only on `:focus-visible`; window refocus re-fires `focus` and must not move the book.
- **Choosing a persona moves focus to the first page.** It's a labelled `<section tabindex=-1>`.
- **Personas.** Ravi gets his own first page, and the first contents entry follows the persona.
- **The ribbon swings once** (spec), and the first page carries a "demo shelf" / "demo desk" mark.

## Marbling (Canvas 2D, closed form)
Port the `Marble` class verbatim and add a seeded RNG (`seed = seed × 16807 mod 2147483647`).
- `drop(x, y, r)`: every existing point `p` moves to `c + (p − c)·√(1 + r²/|p − c|²)`. The new drop is a circle of n points (160 when interactive, 48 in `classic`).
- `tine(bx, by, m, z, c, along)`: displacement `z · 0.5^(d/c)` along unit vector m, where d is the perpendicular distance to the line. With `along`, multiply by `exp(−t²/2·along²)` and skip drops whose bounding box is outside `along × 3.2`.
- `refine()`: add a midpoint wherever an edge is longer than √12 px, while the drop has 1100 points or fewer.
- `classic(seed)`: a hex grid of drops spaced `s = min(W, H)/4.2`, 12 rings at r = .16s, palette cycling.
  - Horizontal tines every .18s, alternating z ±.38s, c = .07s.
  - Then vertical tines every .11s, alternating z ±.12s, c = .035s, with refines in between.
- Pointer handling:
  - Drag: when the pointer has moved at least 2px, apply `tine(p, dir, min(L·1.6, 26), 7, along 60)`, refining 20% of the time.
  - Click without moving: drop with r = 18–40.
  - Pointer capture on press; `touch-action: none`.
- Rendering is dirty-flag based, from a single rAF loop, with DPR capped at 2.
- Endpaper palette: `#123F3D #F3EBDD #8E2F2A #B8913A #2C4A7A #EADFCB #1D5C58 #C9A779` on `#EADFCB`.
- Each member's endpaper is seeded from a stable hash of their member ID, computed on the client and never sent anywhere.
- **⚠ Changed from the artifact in step 3:**
  - The artifact's `classic()` set a seed but never used it, so every endpaper was identical. `classic(seed, vary)` now rotates the palette from the seed only when `vary` is set, which is the case for members' cards. The landing page keeps the artifact's look.
  - The pattern took about 130 ms in one block, roughly 4× that on a phone. It is now a generator, `classicSteps`, run in `requestIdleCallback` slices; the longest step is about 11 ms. The build starts when the canvas first comes into view.

## BookSpine
- Width `30 + min(26, title.length × .9)` px. Height comes from the page count when known (the demo used 205–265px, seeded).
- Spine face uses `.cloth`, radius `3px 3px 1px 1px`, `box-shadow: inset 4px 0 6px −2px rgba(0,0,0,.35), inset −3px 0 4px −2px rgba(255,255,255,.15)`.
- Two gilt bands (3px, `linear-gradient(90deg, #7d5d1f, #e7cf8a, #8a6a24)`, opacity .85).
- Title runs vertically (`writing-mode: vertical-rl`) in Caslon Display 15px; the author's surname is 10px Hanken at 0.8 opacity.
- Call-number label: a `#fbf6e6` plate, Plex Mono 600 8.5px/1.25, two lines (class, then cutter), with a 6px status dot. Below the shelf, the status is also given as a word.
- Text colour: `#f3e6c4`, or `#2a2214` on light cloth.
- **Tilt** (hover or focus): `translateY(−18px) rotateX(−8deg) translateZ(30px)` over 0.35s with `arrive`; origin at the bottom centre; the shelf has `perspective: 1400px; perspective-origin: 50% 30%`.
- **Trolley lean** (one rAF loop per shelf):
  - `v += ((Δscroll / Δt · 1000) − v) × .12`, with Δt at least 16 ms.
  - `target = clamp(−v/260, −9, 9)°`.
  - Book i: `ang_i += (target·(1 + .04i) − ang_i) × (.1 − .004i)`, applied as `rotate(ang_i)` around the bottom centre.
  - Target is 0 under reduced motion.
- Semantics: `role=button`, `tabindex=0`, `aria-label` set to "title by author, status"; Enter or Space opens the book.
- **⚠ Changed from the artifact in step 2:**
  - **Status in words.** The spine label shows only a dot, so the shelf shows a shared tag above the row naming the pulled (hover/focus) book and its status. The tag is clamped inside the shelf, because a tag inside the horizontally scrolling row gets clipped.
  - **Long titles.** They step down in size (13.5px over 16 characters, 12px over 22) and end in an ellipsis. Without `min-height: 0`, the title used to push into the author's surname.
  - **Not held.** The dot is grey, not madder, because madder means overdue (DESIGN.md §2).
  - **The librarian's voice** is Caslon Text *italic*, as in DESIGN.md §2; the artifact used upright.
  - **Live region.** The librarian's message stays `aria-busy` while streaming, so screen readers announce the finished answer once instead of every word.
- **Scroll ribbon on phones (≤640px):** 8px wide at `right: 3px`, so it hangs in the page margin; at 16px it covered the right edge of the text.

## Spine → cover (book page)
- Overlay: background `rgba(28,26,23,0 → .55)` over 0.4s. The panel goes from opacity 0 and `translateY(30px)` to rest, with opacity over 0.35s and the transform over 0.45s, both `arrive`.
- Shared element: a ghost `.cloth` element in the book's colour, moved from the spine's rect to the cover's rect using `perspective(700px) rotateY(70deg)` → `perspective(700px) rotateY(−14deg)` over 620 ms with `arrive`. The real cover stays hidden until the ghost finishes.
  - Implementation: View Transitions API where supported, otherwise a Motion `layoutId` / ghost.
- The cover rests at `rotateY(−14deg)` and follows the cursor, up to ±4°.
- Closing returns focus to the spine that opened the page. Esc closes.

**⚠ Changed from the artifact (Book page):**
- **The ghost always flies; View Transitions are not used.** Next 16's `<ViewTransition>` morph only pairs when the destination renders in the same commit as the navigation. The book is per-reader data that streams in behind Suspense, so no pair would form and Chrome would get no spine-to-cover motion at all. The dialog flies the artifact's `.cloth` ghost in every browser instead.
- **The ghost measures the cover after the panel settles** (450 ms) and after the book has streamed in (it waits up to 2.5 s; otherwise the cover just appears). The artifact measured on the next frame while the panel was still rising, so its ghost landed 30 px low. It also measures the cover's own box, not its rotated outline.
- **The cover tilt is built** (±4° with the cursor), as the spec asks; the artifact only showed the rest pose.
- **The queue is anonymous**: places and waits only. The artifact's mock showed initials ("1st · R. M.").
- **The queue data is real**, and the "you" bar carries your real predicted wait from the API, not a fixed "~14 days".
- **Waits follow the queue order.** Core predicts each place by counting copies coming back (the first copy back goes to the next in line), so a later place never waits less than an earlier one.
- **The ordinal suffix is right for every number** (1ST, 2ND, 3RD, 4TH, 11TH, 12TH, 13TH, 21ST, 101ST, 111TH).
- **The copies table uses real accessions**, and a copy on loan shows only its due date.
- **On phones the queue bar sits under the place and the wait**, and the dialog is a full-height sheet.

## Date stamp
- Keyframes: `{scale 1.6, opacity 0} → {scale .94, opacity .9 @60%} → {scale 1}`, 480 ms ease-out. Rotation is kept: −6° by default, −3° on pockets, ±2° on repeat stamps.
- Under reduced motion it appears in its final state.

## Hold slip (ProposedAction)
- Slip: `#fffdf6`, 1px border `rgba(28,26,23,.2)`, radius 4px.
- Perforated stub: 8px wide, `radial-gradient(circle at 0 8px, transparent 4px, #fffdf6 4.5px) 0 0 / 8px 16px`, with a 1px dashed right border.
- Arrival: opacity 0 and `translateY(16px)` → rest, opacity over 0.4s, transform over 0.5s with `arrive`. It arrives 250 ms after the answer finishes streaming.
- Confirm: stamp (480 ms), then at +700 ms the slip goes `translateY(70px) scale(.55)`, opacity 0, over 600 ms with `turn` (into the pocket); the pocket count increases by one.
- Not now: `scaleY(0)`, opacity 0, over 350 ms ease-in.
- The slip appears only from the server's proposal object. The confirm button calls the API, never the model.

## Enquiry desk (Search / Ask)
- Typing the query into the holder: 24 ms per character (demo or replay only; live typing is the user's own).
- Riffle: results go from opacity 0, `translateY(26px) rotate(−1deg)` to rest over 500 ms with `arrive`, delay k × 90 ms, at most 8 cards.
- Voice: the main answer starts 400 ms after the cards and streams word by word into an `aria-live=polite` region. Demo pacing is 55 ms per word for the main answer, then 40 ms per word for the secondary sentence after +200 ms. Live answers stream at the model's pace.
- Card hover: lift −6 px over 300 ms with `arrive`.
- Reorder: FLIP over 400 ms with `arrive`.

**⚠ Changed from the artifact (Search and Ask Kosha):**
- **Hover lift** (−6 px, 300 ms, `arrive`) and **FLIP reorder** (400 ms, `arrive`) are new: the artifact promised them but didn't build them.
- **The riffle is capped at 8,** as the spec says. The artifact never showed more than 3.
- **Typing pacing is 24 ms per character** (the live section), not the mock's 22.
- **The riffle uses 26 px / −1° / 500 ms** (the live section), not the mock's 30 px / −2° / 520 ms.
- **The stamp date comes from the confirmed hold or loan,** not the artifact's fixed "09 DEC".
- **Every count, shelf mark and wait comes from the database.** The artifact's demo figures (for example "~9 days · 4th in line") are not used, and waits always say "about" and "(demo estimate)".
- **Slip fields never show the member's name.** The artifact showed "member Aisha S.".
- **Choosing a card asks about that book** ("Is … available?") until the Book page exists.

## Pockets (My shelf)
- Slip card on hover: `translateY(−14px)` over 0.5s with `arrive`.
- Renew: stamps land on the next ruled line, 350 ms apart (`scale 1.7 → .94 → 1`, rotate −3°); the due label turns on-shelf green.
- Kraft pocket: `linear-gradient(#d4b588, #c09a66)`, radius `4px 4px 10px 10px`, `inset 0 14px 0 rgba(0,0,0,.06)`.

**⚠ Changed from the artifact (My shelf):**
- **Each pocket has its own Renew**, as well as Renew all (350 ms apart). The artifact only had Renew all.
- **Waiting holds are reserve slips** that show your place and the wait on ruled lines, with a two-step **Cancel hold** ("Cancel this hold?" · Yes, cancel / Keep it, with focus on Keep it). A cancelled pocket folds away with the catalogue's "Not now" motion (`scaleY(0)`, opacity 0, 350 ms ease-in).
- **The ready hold is a teal pocket** with its cover and the marigold ribbon (from the artifact's `initPockets`), and it rides on top of the holds.
- **The reading log is a ruled page at a 30 px pitch**, newest first, and is shown only while the member keeps history. The artifact's mock had only a "history shown because Aisha opted in" note.
- **A long title on a slip heading is truncated** (with its full text in `title`), so the stamp stays on its line.

## Ribbon drop (ready hold)
- Height 0 → 70px over 1.1s with `stamp`, origin at the top, with a swallowtail end.
- **⚠ spec wins**: it swings once (rotate 0 → 3° → 0, 3s ease-in-out, a single iteration) and settles. The artifact loops this forever; the spec says it settles.

## Stamp wheels (KPIs)
- Each digit is a 52px-tall drum (`linear-gradient(#e4d6bb, #f7efde 40%, #f7efde 60%, #e4d6bb)`, radius 4).
- The drum's sequence is 8 values starting at (digit + 3) mod 10, ending on the target digit.
- It animates `translateY(0 → −52·(n−1))` over `900 + i·160` ms with `wheel`, staggered by 150 ms per KPI.
- Commas are static 12px gaps.

**⚠ Changed from the artifact (Command centre):**
- **The figures are real** (labelled "demo figures" in the demo library). The wheels draw each number at rest first, so it reads before scripts run and under reduced motion; the roll replays it from the top. Each wheel also carries its number as text for screen readers.
- **Order files a real purchase slip** (`POST /purchase-orders`, staff only) for the copies core suggests, then stamps `PURCHASE SLIP FILED`; the row then reads "on order". Rows where core suggests no extra copies say "queue is short" and offer a quieter "Order 1".
- **A stack is capped at 14 books** with "+N" beyond, so a very long queue can't run off the panel. On phones the stacks give way to the numbers.
- **Searched-not-found bars grow** with the queue-bar motion (800 ms `arrive`, 100 ms stagger), as in the artifact's `grow`.

**⚠ Built (Reports, Policies):**
- **Reports:** stacks build up book by book (`rise`, 30 ms apart); the exact value follows the cursor; every panel names its source. The order slip shows the predicted wait at the back of the queue today and with the suggested copies (an estimate, labelled demo in the demo library). Confirm purchase stamps `ORDER FILED · <date>`. Loans are a 14-day strip of date stamps with issued and returned bars (800 ms `arrive`).
- **Policies:** notices drop in with `pinned` (−30 px, scale 1.06, 650 ms `stamp`, +140 ms) and lift 6 px on hover. Clicking a calendar day stamps `CLOSED` (−8°) or opens it again. Past days are disabled, and the note says how many loans already fall due that day.

**⚠ Built (Collections):** books stand up one by one (`standup`: rotateX 80° → 0, 800 ms `stamp`, +130 ms); on hover or focus a book tilts back (rotateX 10°, lifted 4 px) to show its cover; the row pans sideways (scroll-snap) when the table is longer than the screen; a book opens its page dialog with the spine-to-cover ghost. Tent cards tilt ±1.5°. Each book's status sits on a paper chip so the dot and word keep their contrast on the baize. Collections live in the discovery database, as the spec places them.

## Room enter vocabulary (`playRoom`)
Runs when a room's view first crosses 45% visibility. The delay `d` starts at 120 ms and accumulates as listed; the defaults are 600 ms, `arrive`, `fill: backwards`.
| key | keyframes | timing | +d |
|---|---|---|---|
| rise | opacity 0, y 18px → rest | 600 ms | +55 |
| drop | opacity 0, y −46px → rest | 700 ms `stamp` | +90 |
| riffle | opacity 0, y 30px, rotate −2° → rest | delay d+500, 520 ms | +90 |
| lift | y 0 → −10px → 0, rotate 0 → −1.5° (spec −2°) → 0 | delay 300, 1400 ms ease-in-out | — |
| ribbon | scaleY 0 → 1.08 @70% → 1 | delay d+500, 800 ms `stamp` | +100 |
| slipup | y 120px, opacity 0 → rest | 800 ms | +140 |
| standup | rotateX 80°, opacity 0 → rest | 800 ms `stamp` | +130 |
| spin | rotate −200° → 0 | 1400 ms | — |
| type | 22 ms per character, sequential | — | — |
| stream | 60 ms per word, delay d+600 | — | — |
| grow | scaleX 0 → 1 | delay d+400, 800 ms | +100 |
| wheel | see stamp wheels | — | +150 |
| sweep | scan line top 54px → bottom, opacity 1 | 1200 ms `turn` | — |
| scanv | camera line top 0 → 100% | 1100 ms × 3, alternate, ease-in-out | — |
| sheet | y 100% → 0 | delay 1400, 700 ms | — |
| swing | rotateY −70° → 0 | 900 ms | +200 |
| peel | clip-path inset(0 0 100% 0) → inset(0) | 900 ms | +200 |
| pinned | opacity 0, y −30px, scale 1.06 → rest | 650 ms `stamp` | +140 |

## Room click interactions
- **Approve and file** (catalogue card): stamp, then at +600 ms `translate(−300px, 320px) scale(.5)`, opacity 0, over 800 ms with `turn`, into the drawer.
  - **⚠ Built (Catalogue drafts):** the draft is real (Open Library Books API; a card to fill by hand when nothing is found). The main entry and title type onto the card at 22 ms a character; the count lives in React state, so an edit mid-typing just shows in full. The call number is estimated by rule from the subjects (rough Dewey hundreds, Cutter from the first author's surname), dotted with a `check` tag that pulses once (900 ms `stamp`). The red head line sits under the call-number row as an inset shadow, so it adds no height and the text stays on its rules. The drawer label is the card's Dewey hundreds (e.g. 100–199). A shelf is required before filing.
- **Approve and add** (phone sheet): stamp, then at +700 ms the sheet goes `translateY(0 → 100%)` over 700 ms with `turn`.
  - **⚠ Built (Scan to catalogue, `/desk/scan`):** the camera is real: the browser's own `BarcodeDetector` when it reads EAN-13, otherwise the `barcode-detector` ponyfill (ZXing-C++ wasm), loaded on demand from `/zxing/` on our own origin (copied there by `apps/web/scripts/copy-zxing.mjs` at dev and build; never a CDN). Only Bookland EAN-13s (978/979, right check digit) count, and a value locks when two reads in a row agree; the frame flashes marigold (`scanBeam.flash`) and the phone vibrates 30 ms. The draft is the same API as the catalogue room. On entry the line sweeps three times (`scanv`, 1100 ms, alternate, ease-in-out) and a draft already waiting slides up at +1400 ms (`sheet`); a fresh scan's sheet slides up at once. **Changed:** while the camera is looking, the line keeps sweeping (the entrance's motion, held) so a reader can see it is working; under reduced motion it rests mid-frame. The sheet's handle drags (48 px snaps it open to the whole record and the fields to correct, or down to put it away) and is also a button. Shelf is asked on the sheet and kept for the next book. After a sheet closes, the book just handled is ignored until no barcode has been seen for 900 ms, so the same book still in view isn't drafted twice. A typed ISBN or USB scanner works without the camera. Wide screens keep the phone shape (a 420 px device with a 12 px bezel) beside a caption.
  - **⚠ Built (Desk checkout, phone):** the circulation desk at 640 px and below, with the `p-desk` palette. The two dashed rows, the Scan button and the slip slide up on entry (`slipup`; the artifact's mockup had no entrance, the spec asks for one). One tap on Scan opens the camera, reads one Code 128 or Code 39 label and closes it, so every loan is a deliberate tap; ISBNs are ignored because they don't name a copy. A read card folds its row to the name and a tick. After a camera read the focus stays on Scan, so no on-screen keyboard opens. The camera reader is shared with Scan to catalogue (`useBarcodeCamera`).
  - **⚠ Built (My shelf, phone):** ready holds come first as teal cloth cards whose ribbon drops (56 px, `ribbonDrop`); the pockets are sticky and stack on scroll, 32 px apart, so each slip's heading stays in view. A focused pocket comes to the front. No stacking on screens under 600 px tall.
  - **⚠ Built (Ask Kosha, phone):** the `p-ask` vellum palette. The question sits in a bubble, then the answer, its book cards inline, then the slip; the brass holder stays under the header. **Changed:** the voice stays Caslon italic (the spec) where the mockup was upright, and the stamp reads HOLD PLACED as on the desk, not HELD. Enter puts the phone's keyboard away.
- **Place a hold** (book page): a "you" row joins the queue with a marigold bar (opacity 0, y 10px → rest, 400 ms), and the stamp reads `YOU ARE 3RD`.
- **Delete history** (vault): the envelope shreds into 14 strips. Each strip moves `translateY(160 + (i mod 3)·30 px) rotate(±8°)` to opacity 0 over 900 ms ease-in, with delay 500 + 30i ms.
- **Export** (vault): a `SEALED` stamp.
- **Turn off history** (vault): an `OFF` stamp.
  - **⚠ Built (Privacy centre):** the dial turns once on entry (`spin`, −200° → 0, 1400 ms `arrive`). Turning history back on is one click too and stamps `ON` (no dark pattern: off and on are equally easy). **Export** downloads `kosha-my-data.json` (everything kept about you, no ids) and stamps `SEALED`. **Delete** asks once ("This can't be undone. Delete it?", focus on Keep it), then the 14-strip shred plays and `DELETED` is stamped. Delete removes the reading log and unlinks your returned loans now rather than after 30 days.
- **Scan** (desk): a beam travels top 0 → 100% over 600 ms. At 550 ms the target flashes `rgba(242,163,58,.35)` and fades back over 500 ms, the result line appears, and after the copy scan the slip is stamped with the due date.
  - **⚠ Built (Circulation desk):** the beam and flash play on every real scan (USB scanner or typing, then Enter), and the lookup runs alongside, so the result never waits for the motion. On entry one scan line sweeps the counter (`sweep`, 1200 ms `turn`). **Return** mode, which the artifact didn't have, scans one copy and stamps `IN <date>` under its due date, with a note: back to its shelf, onto the hold shelf when someone is waiting, or a late fine. In the demo library the desk lists the persona cards and three barcodes on the shelf to try.
- **Next member** (register): the top card goes `rotateX(0 → −100deg)` to opacity 0 over 450 ms ease-in, then moves to the back of the file.
  - **⚠ Built (Members):** the file is real (every member, by name) with a find box, Previous and Next; cards fan in on entry (`rise`); the flip plays on Next. The ledger shows loans, holds and open fines on a 30 px ruled page. **Reading history is never shown to staff**: the ledger says only "kept, and shown only to the member" or "not kept". The artifact's mock line was "shown only to Aisha (opt-in)", and this keeps that promise.
- **Mark collected** (pickup shelf): the book and its slip go `translateY(−60px)` to opacity 0 over 600 ms ease-in, leaving a gap.
- **Collect fine**: the receipt tears off with `translateY(−20px) rotate(−3deg)` to opacity 0 over 700 ms ease-in.
- **Waive fine**: a `WAIVED` stamp. A reason is required first.
  - **⚠ Built (Holds and pickup shelf):** slips drop into their pigeonholes on entry (`drop`); each slip lifts 8 px on hover or focus; a hold that lapses today glows (madder ring, marigold halo) and says so in words. **Mark collected** is a real checkout of that copy to the holder (which fulfils the hold, idempotent per hold), then the `collect` motion slides the book out, leaving a "collected" gap.
  - **⚠ Built (Fines):** the receipts show the stored rule in words (days late, grace, per-day rate, cap, closed days not counted). **Waive…** opens a reason field (3–500 characters, focus moves into it) before anything is sent. **Collect** records cash only and tears the receipt off (`tearReceipt`). The carbon sheet peels back on entry (`peel`, 900 ms `arrive`).
- **Calendar day** (notice board): the cell fills `#f6d9d4` and gets a `CLOSED` stamp (mono 700 8px, rotate −8°).
- **Order / Confirm purchase**: a `PURCHASE SLIP FILED` or `ORDER FILED · date` stamp.

## Stacks walk (the artifact's CSS preview; built in three.js, see the end)
- Section height `460vh`, sticky, `perspective: 620px; perspective-origin: 50% 45%`.
- `p += (progress − p) × .1`; `walk = ease(clamp(p/.8))`; `turn = ease(clamp((p − .72)/.28))`.
- World transform: `translateZ(620px) rotateY(−24·turn°) translateZ(1720·walk − 620 px)`.
- Target spine glow opacity: `.15 + .85·clamp((p − .35)/.3)`.
- Caption cards switch at p = .35 and .72.
- Fog: `radial-gradient(circle at 50% 45%, rgba(14,11,7,.96) 0, rgba(14,11,7,.6) 9%, transparent 34%)`, plus a vignette.
- **⚠ Built (Walk the shelves, `/walk`):** a three.js aisle, loaded only when the room opens. Every classed book the library holds stands in call-number order at eye level with its title in gilt; each Dewey hundred starts a bay with a sign. The untitled dark volumes on the other shelves are decoration, and the page says so. Kept from the preview: the 460vh section, the follow of a tenth per frame (made independent of frame rate), `walkUntil`, `turnFrom`, the 24° turn, and the glow from .15 to 1.
  - Lights come on bay by bay (`stacks.lights`: 160 ms apart, 700 ms each). The cursor looks around up to 9° across and 5° up and down (`stacks.look`).
  - **Changed:** the preview had one target at the end. Here any search lights its books, from Ask ("See these on the shelves") or the room's own box; the view turns up to 24° toward a lit book as you come alongside, and the glow grows with nearness rather than scroll. With nothing lit it turns at the end of the aisle, as before. A pointed-at book slides 5 cm out.
  - Nothing is drawn while nothing moves. Under reduced motion the lights are on, the page doesn't scroll-walk, and the class buttons cut straight to a bay.
  - The canvas is never the only way in: results are links and buttons, and the shelf list below holds every book. Without WebGL the room is the search and that list.

**⚠ Built (command drawer, ⌘K or Ctrl+K):** DESIGN.md §6 asks for the palette as a card drawer; the artifact has none. An oak drawer with a brass holder drops 16 px into place over `DURATION.ui` with `EASE.arrive`; none under reduced motion.

**⚠ Built (404, error and offline pages):** one catalogue card on the oak desk, with no motion.

**⚠ Changed (Acquisitions):** the five hold stacks share the paper's width with a gap of 24 px at most. At 110 px each with 40 px gaps, the fifth ran off the paper.

**⚠ Built (age bands):** staff say who a book suits on the book page's left page and on a draft, and whose shelves a member sees on the ledger. The controls are plain selects that save at once, with no motion. In the ledger the select is one 30 px line tall, so the ruling stays under the words. A young reader who opens a hidden book reads "That book isn’t on your shelves", the same words as for a book the library lacks.

**⚠ Built (subject check):** after FILED, a line under the filed notice says which subjects went in under their Library of Congress headings, which the list doesn't know (kept as written) and which couldn't be checked. No motion of its own; the card waits in its working state while the list is asked, 4 seconds at most.

**⚠ Built (sign-in, `/sign-in`):** DESIGN.md has no sign-in room, because the demo is entered from the cover. A library with real members gets one catalogue card on the oak desk, the same card as the 404 page, with no motion: card number and password, or "First time here" for the setup code. On the Members ledger, "sign-in" is a ruled section like the others; its button and the setup code are one 30 px line each, so the ruling stays under the words. Registering a member turns the card file to them. On Privacy, a fourth envelope changes the password and is stamped CHANGED like the others. The draft forms gained a Subjects field, separated by semicolons.

**⚠ Built (a library's own cover):** the landing book is the demo's, with its two readers. A library with real members gets the same book and motion, unchanged: its name on the cloth and the plate, two links on the plate in place of the persona buttons (Sign in with your library card, Walk the shelves), and a first page that lists the rooms. That page carries no figures, because only the demo's are labelled as invented.

**⚠ Built and changed (Privacy):** Email and Close my account are envelopes like the others, stamped SENT, REMOVED and CLOSED. **Changed:** at 640 px and below every envelope's stamp lands at the bottom right, beside the buttons; at the artifact's position it covered the envelope's line once that line ran the full width.
