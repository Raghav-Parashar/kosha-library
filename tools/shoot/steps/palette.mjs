// The command drawer, the 404 card and the installed-app files. Reads only.
export default async ({
  go,
  viewport,
  reduced,
  shot,
  evaluate,
  key,
  type,
  sleep,
  sizes,
  log,
  persona,
}) => {
  const room = persona === "ravi" ? "/desk" : "/home";
  for (const [w, h] of sizes) {
    await viewport(w, h);
    await reduced(w < 760);
    await go(room);
    await shot(`palette-closed-${persona}-${w}`);
    await key("k", 2);
    await sleep(600);
    await type("the");
    await sleep(1200);
    await shot(`palette-${persona}-${w}`);
    log(
      w,
      await evaluate(
        `JSON.stringify({open:document.querySelector('dialog.palette').open,focus:document.activeElement?.getAttribute('role'),overflow:document.documentElement.scrollWidth>innerWidth,anim:getComputedStyle(document.querySelector('dialog.palette')).animationName})`,
      ),
    );
    await key("Escape");
    await sleep(200);
    log(
      "closed, focus on:",
      await evaluate(
        `document.querySelector('dialog.palette').open+' '+document.activeElement?.className`,
      ),
    );
    await key("k", 2);
    await sleep(300);
    await type(persona === "ravi" ? "reports" : "renew");
    await sleep(100);
    await key("Enter");
    await sleep(2500);
    log(
      "went to",
      await evaluate("location.pathname"),
      "open drawers:",
      await evaluate(
        "document.querySelectorAll('dialog.palette[open]').length",
      ),
    );
    await go("/no-such-page", 1500);
    await shot(`notfound-${w}`);
  }
  log(
    await evaluate(
      `Promise.all(['/manifest.webmanifest','/sw.js','/offline.html','/icon-512.png','/home'].map(async u=>{const r=await fetch(u);return [u,r.status,r.headers.get('content-security-policy')?.length>0]})).then(JSON.stringify)`,
    ),
  );
};
