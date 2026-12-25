// Headless Chrome over CDP, shared by the screenshot runner and the end-to-end checks.
// Needs google-chrome on PATH; nothing is downloaded.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Starts a browser with a clean profile. `onEvent` gets every CDP event. */
export async function launch({ port, flags = [], onEvent }) {
  const profile = mkdtempSync(join(tmpdir(), "kosha-chrome-"));
  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--hide-scrollbars",
      ...flags,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const gone = new Promise((r) => chrome.once("exit", r));
  let page;
  for (let i = 0; i < 75 && !page; i++) {
    await sleep(200);
    try {
      const targets = await (
        await fetch(`http://127.0.0.1:${port}/json`)
      ).json();
      page = targets.find((t) => t.type === "page");
    } catch {}
  }
  if (!page) {
    chrome.kill();
    throw new Error(`Chrome didn't start on port ${port}`);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    } else if (m.method) onEvent?.(m);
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
  const CODES = { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38 };
  /** Presses one key. modifiers: 2 is Ctrl, 8 is Shift. */
  const key = async (k, modifiers = 0) => {
    const base = {
      key: k,
      code: k.length === 1 ? `Key${k.toUpperCase()}` : k,
      windowsVirtualKeyCode: CODES[k] ?? k.toUpperCase().charCodeAt(0),
      modifiers,
    };
    await send("Input.dispatchKeyEvent", {
      ...base,
      type: k === "Enter" ? "keyDown" : "rawKeyDown",
      ...(k === "Enter" ? { text: "\r" } : {}),
    });
    await send("Input.dispatchKeyEvent", { ...base, type: "keyUp" });
  };
  const type = (text) => send("Input.insertText", { text });
  const png = async () =>
    Buffer.from(
      (await send("Page.captureScreenshot", { format: "png" })).data,
      "base64",
    );
  const close = async () => {
    ws.close();
    chrome.kill();
    await gone;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  await send("Page.enable");
  await send("Runtime.enable");
  return { send, evaluate, viewport, reduced, key, type, png, close };
}
