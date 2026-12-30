// End-to-end checks in headless Chrome: the 60-second demo script (spec §1, §10) by pointer and by
// keyboard with reduced motion, and axe on every room at 1440px and 390px.
// It places a hold and makes a draft, so run it through `pnpm e2e`, which gives it its own databases.
// usage: node tools/e2e/run.mjs [base=http://localhost:3010]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { launch, sleep } from "../browser.mjs";

const base = process.argv[2] ?? "http://localhost:3010";
const out = process.env.E2E_OUT ?? "test-results/e2e";
const axe = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
const failures = [];
const q = JSON.stringify;

async function session(name, port, run) {
  const problems = [];
  const b = await launch({
    port,
    flags: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
    onEvent: ({ method, params }) => {
      if (method === "Runtime.exceptionThrown")
        problems.push(
          params.exceptionDetails.exception?.description ??
            params.exceptionDetails.text,
        );
      // Blocked by the Content-Security-Policy, or a failed request.
      if (method === "Log.entryAdded" && params.entry.level === "error")
        problems.push(`${params.entry.text} ${params.entry.url ?? ""}`);
    },
  });
  await b.send("Log.enable");
  const say = (ok, what, more = "") => {
    console.log(
      `${ok ? "ok  " : "FAIL"} ${name}: ${what}${more && ` ${more}`}`,
    );
    if (!ok) failures.push(`${name}: ${what} ${more}`);
  };
  const until = async (what, expression, ms = 15_000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const value = await b.evaluate(expression).catch(() => null);
      if (value) return value;
      await sleep(100);
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  const go = async (path) => {
    await b.send("Page.navigate", { url: base + path });
    await until(
      path,
      `location.pathname + location.search === ${q(path)} && document.readyState === 'complete' && !document.querySelector('main [aria-busy="true"]')`,
    );
  };
  /** Clicks a control by its words, or reaches it with Tab and presses Enter. */
  const press = async (words, keyboard) => {
    const find = `[...document.querySelectorAll('button, a[href]')].find(e => e.textContent.trim().startsWith(${q(words)}) && !e.closest('[inert]'))`;
    await until(`“${words}”`, `!!${find}`);
    if (!keyboard) return b.evaluate(`${find}.click()`);
    for (let i = 0; i < 80; i++) {
      if (await b.evaluate(`document.activeElement === ${find}`))
        return b.key("Enter");
      await b.key("Tab");
    }
    throw new Error(`Tab never reached “${words}”`);
  };
  try {
    await run({ ...b, say, until, go, press });
    say(problems.length === 0, "no page errors", problems.join(" | "));
  } catch (e) {
    mkdirSync(out, { recursive: true });
    writeFileSync(`${out}/${name}.png`, await b.png().catch(() => ""));
    say(false, e.message, problems.join(" | "));
  } finally {
    await b.close();
  }
}

/** Steps 1–4 of the demo as Aisha. */
const member =
  ({ size, keyboard, book }) =>
  async ({ viewport, reduced, key, type, say, until, go, press, evaluate }) => {
    const started = Date.now();
    await viewport(...size);
    await reduced(keyboard);
    await go("/");
    await press("Open as Aisha", keyboard);
    await press("Open your reading room", keyboard);
    await until("Home", `location.pathname === '/home'`);
    await until(
      "her name",
      `document.querySelector('h1')?.textContent.includes('Aisha')`,
    );
    say(true, "the book opens on Home");

    await key("k", 2);
    await until(
      "the drawer",
      `!!document.querySelector('dialog.palette[open]')`,
    );
    await type("enquiry");
    await key("Enter");
    await until("the enquiry desk", `location.pathname === '/ask'`);
    await until(
      "the holder",
      `!!document.querySelector('.brass-holder input')`,
    );
    say(true, "Ctrl+K goes to the enquiry desk");

    const pocket = `Number(document.querySelector('.pocket-count output')?.textContent.match(/\\d+/)?.[0])`;
    const before = await until("the pocket", `${pocket} >= 0 && ${pocket} + 1`);
    const focus = `(() => { const i = document.querySelector('.brass-holder input'); i.focus(); i.select(); })()`;
    await evaluate(focus);
    await type(book);
    await until(
      "a card",
      `document.querySelector('.catalogue')?.textContent.includes(${q(book)})`,
    );
    say(true, "searching finds the card");

    await evaluate(focus);
    await type(`Place a hold on ${book}`);
    await key("Enter");
    await press("Confirm hold", keyboard);
    await until("the stamped slip", `${pocket} === ${before}`);
    say(true, "a confirmed slip places the hold");
    await go("/shelf");
    await until(
      "the hold on My shelf",
      `document.querySelector('main').textContent.includes(${q(book)})`,
    );
    const seconds = (Date.now() - started) / 1000;
    say(
      seconds < 60,
      "the demo fits in 60 seconds",
      `(${seconds.toFixed(1)} s)`,
    );
  };

/** Step 5, as Ravi. */
const librarian = async ({
  viewport,
  reduced,
  say,
  until,
  go,
  press,
  evaluate,
}) => {
  await viewport(1440, 900);
  await reduced(false);
  await go("/");
  await press("Run the desk as Ravi", false);
  await press("Open the desk", false);
  await until("the desk", `location.pathname === '/desk'`);
  await until(
    "the figures",
    `document.querySelector('main').textContent.includes('Overdue')`,
  );
  say(true, "the desk opens on the command centre");
  await go("/desk/drafts");
  const count = `Number(document.querySelector('.drafts-count')?.textContent.match(/\\d+/)?.[0])`;
  const waiting = await until("the drafts", `${count} >= 0 && ${count} + 1`);
  // Open Library answers, or the card comes back blank to fill in by hand: a draft either way.
  await evaluate(
    `(() => { const i = document.getElementById('draft-isbn'); i.value = '9780262046305'; i.form.requestSubmit(); })()`,
  );
  await until("a new draft", `${count} === ${waiting}`, 20_000);
  say(true, "an ISBN makes a draft");
  // The barcode reader is WebAssembly: a stricter Content-Security-Policy would break it silently.
  await go("/desk/scan");
  // The draft just made is waiting on top; put it by.
  await press("Later", false);
  await press("Start camera", false);
  await until(
    "the barcode reader",
    `performance.getEntriesByType('resource').some(e => e.name.includes('/zxing/') && e.responseStatus === 200)`,
  );
  await sleep(1000);
  say(true, "the camera scanner starts");
};

/** What a shared link shows, what a browser tab says, and the librarian's answers from records. */
const links = async ({
  viewport,
  reduced,
  key,
  type,
  png,
  say,
  until,
  go,
  evaluate,
}) => {
  await viewport(1440, 900);
  await reduced(true);
  await go("/");
  const image = await evaluate(
    `document.querySelector('meta[property="og:image"]')?.content ?? ''`,
  );
  // The address is the one the site was built for, so only its path is fetched here.
  const loads = await evaluate(
    `fetch(new URL(${q(image)}, location.href).pathname).then(r => r.ok && r.headers.get('content-type').startsWith('image/'))`,
  );
  say(/^https?:/.test(image) && loads, "a shared link has its picture", image);
  const robots = await evaluate(
    `fetch('/robots.txt').then(r => r.ok ? r.text() : '')`,
  );
  say(
    robots.includes("Disallow: /desk"),
    "robots.txt keeps crawlers out of the rooms",
  );
  await go("/book/kosha%3Agodaan");
  await until("the book's title", `document.title.startsWith('Godaan')`);
  await go("/book/kosha%3Anot-a-book");
  await until(
    "the not-held page",
    `document.body.textContent.includes("doesn't hold") || document.body.textContent.includes('doesn’t hold')`,
  );
  say(
    !(await evaluate(`document.title.includes('not-a-book')`)),
    "a book's page is titled by its name, and only when it is held",
  );
  await evaluate(
    `fetch('/api/v1/session/persona',{method:'POST',headers:{'content-type':'application/json'},body:'{"persona":"aisha"}'}).then(r=>{if(!r.ok)throw new Error('sign-in '+r.status)})`,
  );
  mkdirSync(out, { recursive: true });
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
  ]) {
    await viewport(w, h);
    await go("/ask");
    // Two at the second size: a reader may ask ten questions a minute, and the demo asks some too.
    for (const [ask, heard] of [
      ["What fines do I owe?", "You owe"],
      ["How many books can I borrow?", "With your card you can borrow"],
      ["Is the library open tomorrow?", "The library is"],
      ["Show my holds", "is ready on shelf"],
    ].slice(w < 760 ? 2 : 0)) {
      await until(
        "the holder",
        `!!document.querySelector('.brass-holder input')`,
      );
      await evaluate(
        `(() => { const i = document.querySelector('.brass-holder input'); i.focus(); i.select(); })()`,
      );
      await type(ask);
      await key("Enter");
      await until(
        `“${heard}”`,
        `document.querySelector('main').textContent.includes(${q(heard)})`,
      );
    }
    await sleep(600);
    writeFileSync(`${out}/ask-records-${w}.png`, await png());
    say(true, `the librarian answers from records at ${w}px`);
  }
};

/**
 * axe on each path at both sizes. Fails on serious and critical violations.
 * One exemption: a spine prints its title, a surname and a call number, and axe wants exactly that run
 * of words in the name. Ours starts with the title ("2 States by Chetan Bhagat, on shelf"), which is
 * what a person would say, so the drawn marks are left out.
 */
const audit =
  (persona, paths) =>
  async ({ viewport, reduced, say, go, evaluate }) => {
    await reduced(true);
    await go("/");
    if (persona)
      await evaluate(
        `fetch('/api/v1/session/persona',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({persona:${q(persona)}})}).then(r=>{if(!r.ok)throw new Error('sign-in '+r.status)})`,
      );
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
    ]) {
      await viewport(w, h);
      for (const path of paths) {
        await go(path);
        await sleep(400);
        await evaluate(`${axe};0`);
        const found = await evaluate(
          `axe.run(document, { resultTypes: ['violations'] }).then(r => r.violations
          .filter(v => v.impact === 'serious' || v.impact === 'critical')
          .map(v => v.id === 'label-content-name-mismatch' ? { ...v, nodes: v.nodes.filter(n => !document.querySelector(n.target[0])?.matches('.spine, .display-cover')) } : v)
          .filter(v => v.nodes.length > 0)
          .map(v => v.id + ' ×' + v.nodes.length + ': ' + v.nodes.slice(0, 3).map(n => n.target.join(' ') + (n.any[0]?.data?.contrastRatio ? ' ' + n.any[0].data.contrastRatio : '')).join(', ')))`,
        );
        const wide = await evaluate(
          `document.documentElement.scrollWidth > innerWidth`,
        );
        say(found.length === 0, `axe ${path} at ${w}px`, found.join(" | "));
        if (wide) say(false, `${path} scrolls sideways at ${w}px`);
      }
    }
  };

const started = Date.now();
await Promise.all([
  session(
    "demo",
    9351,
    member({ size: [1440, 900], keyboard: false, book: "Klara and the Sun" }),
  ),
  session("keyboard", 9352, async (c) => {
    await member({ size: [390, 844], keyboard: true, book: "Atomic Habits" })(
      c,
    );
  }),
  session("librarian", 9353, librarian),
  session("links", 9358, links),
]);
await Promise.all([
  session(
    "member rooms",
    9354,
    audit("aisha", [
      "/home",
      "/shelf",
      "/ask",
      "/collections",
      "/walk",
      "/privacy",
    ]),
  ),
  session(
    "staff rooms",
    9355,
    audit("ravi", [
      "/desk",
      "/desk/circulation",
      "/desk/drafts",
      "/desk/scan",
      "/desk/holds",
    ]),
  ),
  session(
    "more staff rooms",
    9356,
    audit("ravi", [
      "/desk/fines",
      "/desk/members",
      "/desk/reports",
      "/desk/policies",
    ]),
  ),
  session("cover", 9357, audit(null, ["/"])),
]);
console.log(
  `\n${failures.length ? `${failures.length} failed` : "all passed"} in ${((Date.now() - started) / 1000).toFixed(0)} s`,
);
process.exit(failures.length ? 1 : 0);
