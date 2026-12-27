// Drives real sign-in in headless Chrome (see signin.sh). Set SHOTS=<dir> to keep screenshots.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { launch, sleep } from "../browser.mjs";

const port = process.argv[2] ?? "3011";
const north = `http://north.localhost:${port}`;
const demo = `http://localhost:${port}`;
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const axe = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
const q = JSON.stringify;
const failures = [];
const problems = [];
const b = await launch({
  port: 9455,
  onEvent: ({ method, params }) => {
    if (method === "Runtime.exceptionThrown")
      problems.push(
        params.exceptionDetails.exception?.description ??
          params.exceptionDetails.text,
      );
    // The two wrong passwords typed below are refused with 401, as they should be.
    if (
      method === "Log.entryAdded" &&
      params.entry.level === "error" &&
      !/401.*\/session\/card$|\/session\/card.*401/.test(
        `${params.entry.text} ${params.entry.url ?? ""}`,
      )
    )
      problems.push(`${params.entry.text} ${params.entry.url ?? ""}`);
  },
});
await b.send("Log.enable");
const say = (ok, what, more = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${more && ` ${more}`}`);
  if (!ok) failures.push(what);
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
const go = async (url) => {
  await b.send("Page.navigate", { url });
  await until(
    url,
    `document.readyState === 'complete' && !document.querySelector('main [aria-busy="true"], [aria-busy="true"].signin')`,
  );
};
const at = (path) => until(path, `location.pathname === ${q(path)}`);
const shot = async (name) => {
  if (shots) writeFileSync(`${shots}/${name}.png`, await b.png());
};
const click = (words) =>
  b.evaluate(
    `(() => { const el = [...document.querySelectorAll('button, a')].find(e => e.textContent.trim().startsWith(${q(words)})); if (!el) throw new Error('no control: ' + ${q(words)}); el.click(); })()`,
  );
/** Types into the focused field, then Tab: the way a person fills a form without a mouse. */
const fill = async (...values) => {
  for (const v of values) {
    await b.type(v);
    await b.key("Tab");
  }
};
const focus = (selector) =>
  b.evaluate(`document.querySelector(${q(selector)}).focus()`);
const audit = async (what) => {
  await b.evaluate(`${axe};0`);
  const found = await b.evaluate(
    `axe.run(document, { resultTypes: ['violations'] }).then(r => r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id + ': ' + v.nodes.slice(0, 3).map(n => n.target.join(' ') + (n.any[0]?.data?.contrastRatio ? ' ' + n.any[0].data.contrastRatio : '')).join(', ')))`,
  );
  say(found.length === 0, `axe: ${what}`, found.join(" | "));
  say(
    !(await b.evaluate(`document.documentElement.scrollWidth > innerWidth`)),
    `no sideways scroll: ${what}`,
  );
};

const ADMIN = "the first desk password";
const FIRST = "four quiet reading rooms";
const SECOND = "five quiet reading rooms";
try {
  // ---- The first admin, at 1440px, by keyboard ----
  await b.viewport(1440, 900);
  await go(`${north}/desk`);
  await at("/walk");
  say(true, "a visitor to the desk is sent to the shelves");
  await until(
    "the header",
    `!!document.querySelector('header a[href="/sign-in"]')`,
  );
  say(
    await b.evaluate(
      `[...document.querySelectorAll('header a')].some(a => a.textContent.trim() === 'Sign in')`,
    ),
    "the header offers Sign in",
  );
  await go(`${north}/sign-in?setup`);
  await audit("choose your password, 1440px");
  await shot("setup-1440");
  await focus('input[name="username"]');
  await fill(process.env.ADMIN_CARD, process.env.ADMIN_CODE);
  await b.type(ADMIN);
  await b.key("Enter");
  await at("/desk");
  say(true, "the first admin sets a password and lands at the desk");

  // ---- A draft's authors and subjects, typed with their separators ----
  const draft = await b.evaluate(
    `fetch('/api/v1/catalog/drafts',{method:'POST',headers:{'content-type':'application/json'},body:'{"isbn":"9780000000002"}'}).then(r=>r.status)`,
  );
  say(draft === 201, "the admin drafts a book by ISBN", String(draft));
  await go(`${north}/desk/drafts`);
  const field = (label) =>
    b.evaluate(
      `[...document.querySelectorAll('.drafts-form label')].find(l => l.textContent.trim().startsWith(${q(label)})).querySelector('input').focus()`,
    );
  // The page puts the cursor in the ISBN box once it has loaded.
  await sleep(600);
  await field("Authors");
  await b.evaluate(`document.activeElement.select()`);
  await fill("Asha Rao, Vikram Seth");
  await b.evaluate(`document.activeElement.select()`);
  await b.type("Rivers; Authors, Indic");
  await sleep(200);
  const card = await b.evaluate(
    `document.querySelector('.drafts-stage').innerText`,
  );
  say(
    card.includes("Asha Rao, Vikram Seth") &&
      card.includes("1. Rivers") &&
      card.includes("2. Authors, Indic"),
    "authors keep their commas and subjects their semicolons",
  );
  await audit("a draft being corrected, 1440px");
  await shot("draft-1440");
  await b.viewport(390, 844);
  await sleep(300);
  await audit("a draft being corrected, 390px");
  await b.evaluate(
    `document.querySelector('.drafts-form').scrollIntoView({ block: 'start' })`,
  );
  await shot("draft-390");
  await b.viewport(1440, 900);

  // ---- Registering a member ----
  await go(`${north}/desk/members`);
  await click("Register a member");
  await until("the form", `!!document.querySelector('.register-new input')`);
  await audit("register a member, 1440px");
  await b.type("Meera Nair");
  await b.key("Enter");
  const slip = await until(
    "the setup code",
    `document.querySelector('.register-code')?.textContent`,
  );
  const [, memberCard, code] = /Card (\S+) · setup code (\S+)/.exec(slip) ?? [];
  say(
    !!memberCard && !!code,
    "registering shows a card number and a setup code",
  );
  say(
    (await b.evaluate(
      `document.querySelector('.register-card-name')?.textContent`,
    )) === "Meera Nair",
    "the card file turns to the new member",
  );
  await sleep(400);
  await audit("the new member's ledger, 1440px");
  await shot("registered-1440");
  await click("Sign out");
  await at("/walk");

  // ---- The member, at 390px with reduced motion, by keyboard ----
  await b.viewport(390, 844);
  await b.reduced(true);
  await go(`${north}/home`);
  say(
    (await b.evaluate(`location.pathname`)) === "/sign-in",
    "Home without a session opens the sign-in card",
  );
  await audit("sign in, 390px");
  await shot("signin-390");
  await focus('input[name="username"]');
  await fill(memberCard);
  await b.type("not my password");
  await b.key("Enter");
  const refused = await until(
    "a refusal",
    `document.querySelector('.signin [role="alert"]')?.textContent`,
  );
  say(/wrong/.test(refused), "a wrong password is refused in plain words");
  await shot("refused-390");
  await click("First time here");
  await until(
    "the code field",
    `!!document.querySelector('input[name="setup-code"]')`,
  );
  await audit("choose your password, 390px");
  await focus('input[name="setup-code"]');
  await fill(code);
  await b.type(FIRST);
  await b.key("Enter");
  await at("/home");
  await until("Home", `!document.querySelector('main [aria-busy="true"]')`);
  await sleep(600);
  say(true, "the member chooses a password and lands on Home");
  await audit("a new member's Home, 390px");
  await shot("home-390");

  // ---- Changing it ----
  await go(`${north}/privacy`);
  await click("Change");
  await until("the form", `!!document.querySelector('.vault-password input')`);
  await fill(FIRST);
  await b.type(SECOND);
  await b.key("Enter");
  await until(
    "the stamp",
    `[...document.querySelectorAll('.envelope-stamp')].some(s => s.textContent.includes('CHANGED'))`,
  );
  say(true, "the member changes their password");
  await sleep(700);
  await audit("privacy with a password, 390px");
  await shot("password-390");
  await click("Sign out");
  await at("/walk");

  // ---- Back in with the new one, at 1440px ----
  await b.viewport(1440, 900);
  await b.reduced(false);
  await go(`${north}/sign-in`);
  await audit("sign in, 1440px");
  await shot("signin-1440");
  for (const [password, lands] of [
    [FIRST, null],
    [SECOND, "/home"],
  ]) {
    await focus('input[name="username"]');
    await b.evaluate(
      `document.querySelectorAll('.signin input:not([type=checkbox])').forEach(i => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); })`,
    );
    await fill(memberCard);
    await b.type(password);
    await b.key("Enter");
    if (lands) await at(lands);
    else
      await until(
        "a refusal",
        `!!document.querySelector('.signin [role="alert"]')`,
      );
  }
  say(true, "the old password is refused and the new one works");

  // ---- The demo library is as it was ----
  await go(`${demo}/sign-in`);
  say(
    await b.evaluate(`document.body.innerText.includes('demo library')`),
    "the demo library points to its cover",
  );
  await audit("the demo's sign-in card, 1440px");
  say(
    problems.length === 0,
    "no page errors",
    problems.slice(0, 3).join(" | "),
  );
} catch (err) {
  say(false, err.message);
  if (shots) await shot("failed");
} finally {
  await b.close();
}
console.log(failures.length ? `${failures.length} failed` : "all passed");
process.exit(failures.length ? 1 : 0);
