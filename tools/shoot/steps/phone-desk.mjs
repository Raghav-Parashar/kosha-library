// Desk checkout (phone), as Ravi, with a fake camera showing Aisha's card (tools/shoot/README.md).
// The loan call is stubbed, so nothing is lent.
export default async ({
  evaluate,
  go,
  viewport,
  reduced,
  shot,
  log,
  sleep,
  submit,
}) => {
  const state = `({
    title: document.querySelector('h1').innerText,
    member: document.querySelector('.scan-result b')?.textContent ?? null,
    button: document.querySelector('.circ-scan-btn').textContent,
    camera: getComputedStyle(document.querySelector('.circ-cam')).display,
    focus: document.activeElement.className || document.activeElement.id,
    errors: [...document.querySelectorAll('.scan-error')].map(e => e.textContent),
    overflowX: document.documentElement.scrollWidth > innerWidth })`;
  await viewport(390, 844);
  await reduced(false);
  await go("/desk/circulation", 3000);
  log("idle", await evaluate(state));
  await shot("desk-idle-390");
  await evaluate(
    `(() => { const b = document.querySelector('.circ-scan-btn'); b.focus(); b.click(); })()`,
  );
  let s;
  let seen = false;
  for (let i = 0; i < 80; i++) {
    await sleep(100);
    s = await evaluate(state);
    if (!seen && s.button === "Stop the camera") {
      const live = await evaluate(
        `document.querySelector('.circ-cam video').readyState`,
      );
      if (live >= 2) {
        seen = true;
        await shot("desk-camera-390");
      }
    }
    if (s.member || s.errors.length) break;
  }
  await sleep(900);
  log("after card", await evaluate(state));
  await shot("desk-member-390");
  const barcode = await evaluate(
    `[...document.querySelectorAll('.circ-demo code')].at(-1).textContent`,
  );
  await evaluate(`(() => { const real = fetch; window.fetch = (u, i) => String(u).endsWith('/api/v1/loans')
    ? Promise.resolve(new Response(JSON.stringify({ dueDate: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10) }), { status: 201 }))
    : real(u, i); })()`);
  await submit("circ-copy", barcode);
  await sleep(2000);
  log("after copy", await evaluate(state));
  await shot("desk-stamped-390");
  await reduced(true);
  await go("/desk/circulation", 1500);
  await shot("desk-reduced-390");
  await reduced(false);
  await viewport(1440, 900);
  await go("/desk/circulation", 3000);
  log("1440", await evaluate(state));
  await shot("desk-1440");
};
