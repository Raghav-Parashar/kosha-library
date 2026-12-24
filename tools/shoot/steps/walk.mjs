// Needs WebGL: CHROME_FLAGS="--use-angle=swiftshader --enable-unsafe-swiftshader" (without it the
// room's no-WebGL fallback is what you see).
// Walk the shelves: lights, the walk, a search lighting its books, picking a spine, reduced motion.
export default async ({
  evaluate,
  go,
  viewport,
  reduced,
  shot,
  log,
  sleep,
  send,
  sizes,
}) => {
  const state = `({
    state: document.querySelector('.walk')?.dataset.state,
    said: document.querySelector('.walk-said')?.textContent,
    here: document.querySelector('.walk-here')?.textContent,
    pointed: document.querySelector('.walk-pointed')?.innerText ?? null,
    overflowX: document.documentElement.scrollWidth > innerWidth })`;
  // WIDTH=1440 or 390 takes one size, so both can run at once on their own PORT.
  const only = Number(process.env.WIDTH ?? 0);
  for (const [w, h] of sizes.filter(([w]) => !only || w === only)) {
    await viewport(w, h);
    await reduced(false);
    await go("/walk", 900);
    await shot(`walk-lights-${w}`);
    await sleep(3000);
    log(w, await evaluate(state));
    await shot(`walk-door-${w}`);
    await go("/walk?q=malgudi%20narayan", 4500);
    log(w, "search", await evaluate(state));
    await evaluate(`document.querySelector('.walk-found button')?.click()`);
    await sleep(4000);
    log(w, "walked", await evaluate(state));
    await shot(`walk-lit-${w}`);
    if (w === 1440) {
      let hit = null;
      for (let x = 520; x < 1420 && !hit; x += 60)
        for (let y = 200; y < 700 && !hit; y += 80) {
          await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
          await sleep(30);
          hit = (await evaluate(state)).pointed && [x, y];
        }
      await sleep(500);
      const { pointed } = await evaluate(state);
      log("pointed", hit, pointed);
      await shot("walk-pointed-1440");
      if (hit) {
        for (const type of ["mousePressed", "mouseReleased"])
          await send("Input.dispatchMouseEvent", {
            type,
            x: hit[0],
            y: hit[1],
            button: "left",
            clickCount: 1,
          });
        await sleep(2500);
        log(
          "opened",
          await evaluate(
            "[location.pathname, document.querySelector('dialog, [role=dialog]')?.innerText?.slice(0, 80)]",
          ),
        );
        await shot("walk-opened-1440");
      }
    }
    await evaluate(
      "document.querySelector('.walk-list')?.scrollIntoView({ behavior: 'instant' }); document.querySelectorAll('.walk-list details')[1]?.setAttribute('open', '')",
    );
    await sleep(500);
    await shot(`walk-list-${w}`);
  }
  // Keyboard: Tab reaches the search, the class buttons and the shelf list, each with a focus ring.
  await go("/walk?q=malgudi", 2500);
  await evaluate("document.querySelector('#walk-q').focus()");
  const stops = [];
  for (let i = 0; i < 18; i++) {
    for (const type of ["rawKeyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key: "Tab",
        code: "Tab",
        windowsVirtualKeyCode: 9,
      });
    await sleep(40);
    stops.push(
      await evaluate(
        "(() => { const a = document.activeElement; return [a.tagName, (a.getAttribute('aria-label') ?? a.textContent).slice(0, 28), getComputedStyle(a).outlineStyle].join(' '); })()",
      ),
    );
  }
  log("tab order", stops);
  if (only === 1440) return;
  await viewport(390, 844);
  await reduced(true);
  await go("/walk", 2500);
  await evaluate(
    `[...document.querySelectorAll('.walk-signs button')].at(-2).click()`,
  );
  await sleep(300);
  log(
    "reduced",
    await evaluate(state),
    await evaluate("document.querySelector('.walk').offsetHeight"),
  );
  await shot("walk-reduced-390");
  await reduced(false);
};
