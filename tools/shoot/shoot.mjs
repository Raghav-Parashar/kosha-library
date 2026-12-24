// Headless Chrome over CDP: sign in as a demo persona, run steps, save screenshots.
// usage: PERSONA=ravi ONLY=rooms node tools/shoot/shoot.mjs <outDir> [base=http://localhost:3002]
// Steps live in ./steps/<name>.mjs and export default async (ctx) => { ... }.
// Needs google-chrome on PATH and the app running (the Browser pane's `web-prod` config).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = process.argv[2] ?? "docs/screenshots/scratch";
const base = process.argv[3] ?? "http://localhost:3002";
const only = process.env.ONLY?.split(",").filter(Boolean) ?? ["rooms"];
const persona = process.env.PERSONA ?? "aisha";
mkdirSync(out, { recursive: true });
// Give each run its own PORT to take several sets of screenshots at once.
const port = Number(process.env.PORT ?? 9333);
const chrome = spawn(
  "google-chrome",
  [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${join(tmpdir(), `kosha-shoot-profile-${port}`)}`,
    "--no-first-run",
    "--hide-scrollbars",
    // e.g. a fake camera: CHROME_FLAGS="--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=/path/to.y4m"
    ...(process.env.CHROME_FLAGS?.split(" ").filter(Boolean) ?? []),
    "about:blank",
  ],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets = [];
for (let i = 0; i < 50; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    if (targets.some((t) => t.type === "page")) break;
  } catch {}
  await sleep(200);
}
const ws = new WebSocket(
  targets.find((t) => t.type === "page").webSocketDebuggerUrl,
);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, (m) =>
      m.error
        ? reject(new Error(`${method}: ${m.error.message}`))
        : resolve(m.result),
    );
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails)
    throw new Error(
      `eval: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`,
    );
  return r.result.value;
};
const go = async (path, wait = 3500) => {
  await send("Page.navigate", { url: base + path });
  await sleep(wait);
};
const viewport = (w, h) =>
  send("Emulation.setDeviceMetricsOverride", {
    width: w,
    height: h,
    deviceScaleFactor: 1,
    mobile: w < 760,
  });
const reduced = (on) =>
  send("Emulation.setEmulatedMedia", {
    features: [
      {
        name: "prefers-reduced-motion",
        value: on ? "reduce" : "no-preference",
      },
    ],
  });
const shot = async (name) => {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64"));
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
  shot,
  log,
  sleep,
  sizes,
  submit,
  persona,
};

await send("Page.enable");
await send("Runtime.enable");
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
  ws.close();
  chrome.kill();
}
process.exit(0);
