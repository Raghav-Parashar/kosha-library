# Screenshots (headless Chrome over CDP)

Used for every UI step's 1440 px and 390 px screenshots (see CLAUDE.md).

1. Start the app: the Browser pane's `web-prod` launch config (builds, then serves on :3002 with a throwaway auth secret).
2. Run:

```bash
PERSONA=ravi ONLY=rooms node tools/shoot/shoot.mjs docs/screenshots/check
```

`PERSONA` is `aisha` (member, default) or `ravi` (librarian). `ONLY` lists step files from `steps/` (comma-separated). A step gets `{ go, evaluate, shot, viewport, reduced, submit, send, sleep, log, sizes, persona }`. Use `reduced(true)` for the reduced-motion pass and `send("Input.dispatchKeyEvent", …)` for keyboard checks.

Note: steps that click Order, Mark collected, Collect, Waive or Delete write to the shared local demo database. Prefer net-zero flows, or re-seed afterwards with `DEMO_ANCHOR=<today> pnpm db:reset`.

## Fake camera (Scan to catalogue)

Headless Chrome has no camera. Give it a video of a barcode (13 digits make an EAN-13, anything else a Code 128), then run the `scan` step:

```bash
python3 tools/shoot/ean-y4m.py 9781612680194 /tmp/isbn.y4m
CHROME_FLAGS="--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=/tmp/isbn.y4m" PERSONA=ravi ONLY=scan node tools/shoot/shoot.mjs docs/screenshots/check
```

The step drafts that ISBN (a real Open Library lookup), stubs the filing call, and discards the draft, so the database gains only discarded draft rows. It stops with an error if a draft for that ISBN is already waiting.

The `phone-desk` step does the same with Aisha's card (`ean-y4m.py CL-S-24-0142 /tmp/card.y4m`, `PERSONA=ravi`); its loan call is stubbed.

The `marc` step (`PERSONA=ravi`) shows a MARC import with a stubbed reply, and a Book page with an imported description.

## Several at once, and WebGL

Runs with different `PORT`s can go side by side. `walk` needs software WebGL, and takes one size with `WIDTH`:

```bash
CHROME_FLAGS="--use-angle=swiftshader --enable-unsafe-swiftshader" ONLY=walk WIDTH=390 PORT=9342 node tools/shoot/shoot.mjs docs/screenshots/check
```
