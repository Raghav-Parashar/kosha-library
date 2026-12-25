// Headless Chrome over CDP: sign in as a demo persona, run steps, save screenshots.
// usage: PERSONA=ravi ONLY=rooms node tools/shoot/shoot.mjs <outDir> [base=http://localhost:3002]
// Steps live in ./steps/<name>.mjs and export default async (ctx) => { ... }.
// Needs google-chrome on PATH and the app running (the Browser pane's `web-prod` config).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "../browser.mjs";

const out = process.argv[2] ?? "docs/screenshots/scratch";
const base = process.argv[3] ?? "http://localhost:3002";
const only = process.env.ONLY?.split(",").filter(Boolean) ?? ["rooms"];
const persona = process.env.PERSONA ?? "aisha";
mkdirSync(out, { recursive: true });
// Give each run its own PORT to take several sets of screenshots at once.
const port = Number(process.env.PORT ?? 9333);
const browser = await launch({
  port,
  // e.g. a fake camera: CHROME_FLAGS="--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=/path/to.y4m"
  flags: process.env.CHROME_FLAGS?.split(" ").filter(Boolean) ?? [],
});
const { send, evaluate, viewport, reduced, key, type } = browser;
const go = async (path, wait = 3500) => {
  await send("Page.navigate", { url: base + path });
  await sleep(wait);
};
const shot = async (name) => {
  writeFileSync(join(out, `${name}.png`), await browser.png());
  console.log("saved", name);
};
const log = (...a) => console.log(...a);
const sizes = [
  [1440, 900],
  [390, 844],
];
/** Fill an input by id and submit its form (as a USB scanner would). */
const submit = (inputId, value) =>
  evaluate(
    `(() => { const i = document.getElementById('${inputId}'); i.value = ${JSON.stringify(value)}; i.form.requestSubmit(); })()`,
  );
const ctx = {
  send,
  evaluate,
  go,
  viewport,
  reduced,
  key,
  type,
  shot,
  log,
  sleep,
  sizes,
  submit,
  persona,
};

await go("/", 1500);
log(
  "sign in",
  persona,
  await evaluate(
    `fetch('/api/v1/session/persona',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({persona:'${persona}'})}).then(r=>r.status)`,
  ),
);
try {
  for (const step of only) {
    const mod = await import(`./steps/${step}.mjs`);
    await mod.default(ctx);
  }
} finally {
  await browser.close();
}
process.exit(0);
