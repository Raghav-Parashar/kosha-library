// Age bands (PERSONA=ravi): the staff controls on the book page, the register and a draft, by keyboard,
// then Aisha's rooms as a child's account. It changes marks, so run it against a throwaway library.
export default async ({
  evaluate,
  go,
  viewport,
  reduced,
  shot,
  log,
  sizes,
  key,
  sleep,
}) => {
  const api = (method, path, body) =>
    evaluate(
      `fetch('/api/v1${path}',{method:'${method}',headers:{'content-type':'application/json'},body:${body ? JSON.stringify(JSON.stringify(body)) : "undefined"}}).then(async r=>({status:r.status,body:await r.json().catch(()=>null)}))`,
    );
  const page = () =>
    evaluate(
      `({h1: document.querySelector('h1')?.textContent?.trim(), overflowX: document.documentElement.scrollWidth > innerWidth, band: document.querySelector('.age-band select')?.value, said: document.querySelector('.age-band [role=status]')?.textContent})`,
    );
  const see = (selector) =>
    evaluate(
      `document.querySelector('${selector}')?.scrollIntoView({block:'center'})`,
    );
  await api("POST", "/catalog/drafts", { isbn: "9780141439518" });
  for (const [w, h] of sizes) {
    await viewport(w, h);
    await reduced(w === 390);
    await go("/book/kosha%3Amatilda");
    await see(".age-band");
    log(w, "book", await page());
    await shot(`book-staff-${w}`);
    await go("/desk/members");
    await see(".age-band");
    log(w, "register", await page());
    await shot(`register-${w}`);
    await go("/desk/drafts");
    await see(".drafts-form select");
    log(w, "draft", await page());
    await shot(`draft-${w}`);
  }

  // By keyboard: Tab to the choice, change it, and it is saved.
  await viewport(1440, 900);
  await go("/book/kosha%3Asacred-games");
  let reached = false;
  for (let i = 0; i < 60 && !reached; i++) {
    await key("Tab");
    reached = await evaluate(
      `!!document.activeElement?.matches('.age-band select')`,
    );
  }
  await key("ArrowDown");
  await sleep(1200);
  log("keyboard reached", reached, await page());
  await go("/book/kosha%3Asacred-games");
  log("after reload", await page());

  // Aisha's card becomes a child's; then her rooms.
  const card = await evaluate(
    `fetch('/api/v1/desk/member?card=CL-S-24-0142').then(r=>r.json())`,
  );
  log("aisha", card?.displayName);
  log(
    "set child",
    await api("PUT", `/desk/members/${card.id}/age-band`, { ageBand: "child" }),
  );
  log(
    "sign in",
    (await api("POST", "/session/persona", { persona: "aisha" })).status,
  );
  for (const [w, h] of sizes) {
    await viewport(w, h);
    for (const [name, path] of [
      ["home", "/home"],
      ["collections", "/collections"],
      ["hidden-book", "/book/kosha%3Agodaan"],
    ]) {
      await go(path, 4000);
      log(w, name, await page());
      await shot(`child-${name}-${w}`);
    }
  }
};
