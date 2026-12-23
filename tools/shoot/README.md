# Screenshots (headless Chrome over CDP)

Used for every UI step's 1440 px and 390 px screenshots (see CLAUDE.md).

1. Start the app: the Browser pane's `web-prod` launch config (builds, then serves on :3002 with a throwaway auth secret).
2. Run:

```bash
PERSONA=ravi ONLY=rooms node tools/shoot/shoot.mjs docs/screenshots/check
```

`PERSONA` is `aisha` (member, default) or `ravi` (librarian). `ONLY` lists step files from `steps/` (comma-separated). A step gets `{ go, evaluate, shot, viewport, reduced, submit, send, sleep, log, sizes, persona }`. Use `reduced(true)` for the reduced-motion pass and `send("Input.dispatchKeyEvent", …)` for keyboard checks.

Note: steps that click Order, Mark collected, Collect, Waive or Delete write to the shared local demo database. Prefer net-zero flows, or re-seed afterwards with `DEMO_ANCHOR=<today> pnpm db:reset`.
