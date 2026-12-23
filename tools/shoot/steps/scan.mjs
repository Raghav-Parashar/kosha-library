// Scan to catalogue (phone). Run with a fake camera showing an ISBN barcode, see tools/shoot/README.md:
// CHROME_FLAGS="--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=<isbn.y4m>"
// It drafts that ISBN and then sets the draft aside, so the demo database ends as it began (one
// set-aside draft row aside). Drafts already waiting are put away with "Later", never discarded.
const later = `(() => { const b = [...document.querySelectorAll('.pscan-quiet button')].find(b => b.textContent === 'Later'); b?.click(); return !!b; })()`;
const state = `({
  sheet: document.querySelector('.pscan-sheet')?.getAttribute('aria-label') ?? null,
  status: document.querySelector('.pscan-status')?.textContent,
  problem: [...document.querySelectorAll('.pscan-problem')].map(p => p.textContent),
  overflowX: document.documentElement.scrollWidth > innerWidth,
})`;

export default async ({
  evaluate,
  go,
  viewport,
  reduced,
  shot,
  log,
  sleep,
  send,
}) => {
  for (const [w, h] of [
    [390, 844],
    [1440, 900],
  ]) {
    await viewport(w, h);
    await reduced(false);
    await go("/desk/scan", 1200);
    await shot(`scan-enter-${w}`); // mid sweep
    await sleep(2600);
    log(w, "loaded", await evaluate(state));
    if ((await evaluate(state)).sheet) {
      await shot(`scan-waiting-${w}`);
      log("later", await evaluate(later));
      await sleep(900);
    }
    await shot(`scan-idle-${w}`);

    // Camera: the fake device shows the barcode; it should lock and draft.
    await evaluate(
      `[...document.querySelectorAll('.pscan-btn')].find(b => b.textContent === 'Start camera').click()`,
    );
    await sleep(600);
    await shot(`scan-camera-${w}`);
    let s;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      s = await evaluate(state);
      if (s.sheet) break;
    }
    log(w, "after camera", s);
    if (!s.sheet)
      throw new Error(
        "the camera didn't draft a sheet; is a draft for this ISBN already waiting?",
      );
    await sleep(1000);
    await shot(`scan-sheet-${w}`);
    if (w === 390) {
      await evaluate(`document.querySelector('.pscan-handle').click()`);
      await sleep(600);
      await shot(`scan-open-${w}`);
      await evaluate(`document.querySelector('.pscan-handle').click()`);
      await sleep(600);
      // Approve and add, with the filing call stubbed so nothing is written; then discard for real.
      await evaluate(`(() => {
        const real = window.fetch;
        window.__realFetch = real;
        window.fetch = (url, init) => {
          const u = String(url); const m = u.includes('/catalog/drafts/') && u.endsWith('/file') ? [u, u.split('/').at(-2)] : null;
          if (!m) return real(url, init);
          window.__draftId = m[1];
          return Promise.resolve(new Response(JSON.stringify({ workId: 'kosha:demo', copies: [{ accessionNo: 'ACC-DEMO', shelf: 'F-3' }] }), { status: 200, headers: { 'content-type': 'application/json' } }));
        };
        const i = document.querySelector('.pscan-form input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'F-3');
        i.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await sleep(200);
      await evaluate(
        `document.querySelector('.pscan-form button[type=submit]').click()`,
      );
      await sleep(350);
      await shot(`scan-filed-stamp-${w}`);
      await sleep(1600);
      await shot(`scan-filed-${w}`);
      log(w, "after approve", await evaluate(state));
      log(
        w,
        "discard",
        await evaluate(
          `window.__realFetch('/api/v1/catalog/drafts/' + window.__draftId + '/discard', { method: 'POST', headers: { 'idempotency-key': 'shoot-discard-' + window.__draftId } }).then(r => r.status)`,
        ),
      );
      await evaluate(`window.fetch = window.__realFetch`);
      continue;
    }
    // Net zero: set the drafted card aside.
    await evaluate(
      `[...document.querySelectorAll('.pscan-quiet button')].find(b => b.textContent === 'Set aside')?.click()`,
    );
    await sleep(1200);
    log(w, "after set aside", await evaluate(state));
  }

  // Reduced motion: final states only.
  await viewport(390, 844);
  await reduced(true);
  await go("/desk/scan", 1500);
  await shot("scan-reduced-390");
  await reduced(false);

  // Keyboard: the tab order through the room.
  const order = [];
  for (let i = 0; i < 16; i++) {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    order.push(
      await evaluate(
        `(() => { const a = document.activeElement; return (a.getAttribute('aria-label') || a.textContent || a.id || a.tagName).trim().slice(0, 40); })()`,
      ),
    );
  }
  log("tab order", order);
};
