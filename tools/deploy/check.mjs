// Checks a deployed site from outside, in a few seconds: pnpm deploy:check https://your-site.vercel.app
// It signs in as the demo reader and asks one guided question. It borrows and reserves nothing.
const base = (process.argv.filter((a) => a !== "--")[2] ?? "").replace(
  /\/$/,
  "",
);
if (!/^https?:\/\/[^/]+$/.test(base)) {
  console.error("Usage: pnpm deploy:check https://your-site.vercel.app");
  process.exit(1);
}
const local = /^http:\/\/localhost(:|$)/.test(base);
let failed = 0;
async function check(what, run) {
  try {
    const note = await run();
    console.log(`ok    ${what}${note ? ` (${note})` : ""}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${what}: ${err.message}`);
  }
}
const must = (ok, why) => {
  if (!ok) throw new Error(why);
};
let cookie = "";
const call = (path, init = {}) =>
  fetch(base + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
    ...init,
    headers: { origin: base, ...(cookie && { cookie }), ...init.headers },
  });
const post = (path, body) =>
  call(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

await check("The API and its database answer", async () => {
  const r = await call("/api/v1/health");
  const h = await r.json().catch(() => ({}));
  must(r.ok, `status ${r.status}`);
  must(
    h.database === "ok",
    `database is ${h.database}: check DATABASE_URL_CIRCULATION`,
  );
});
await check("The cover opens, with its security headers", async () => {
  const r = await call("/");
  must(r.status === 200, `status ${r.status}`);
  for (const h of ["content-security-policy", "x-content-type-options"])
    must(r.headers.get(h), `no ${h}`);
  must((await r.text()).includes("Kosha"), "the page isn't Kosha's");
});
await check("The catalogue is seeded", async () => {
  const r = await call("/api/v1/search?q=godaan");
  const s = await r.json();
  must(r.ok, s.detail ?? `status ${r.status}`);
  must(
    s.items?.length > 0,
    "a search for Godaan finds nothing: run pnpm db:seed",
  );
});
await check("Aisha can sign in", async () => {
  const r = await post("/api/v1/session/persona", { persona: "aisha" });
  const s = await r.json();
  must(
    r.ok,
    `${s.detail ?? s.title ?? r.status}${r.status === 403 ? ": BETTER_AUTH_URL must be this address" : ""}`,
  );
  const set = r.headers.getSetCookie();
  must(set.length > 0, "no cookie");
  must(
    set.every((c) => /httponly/i.test(c)),
    "a cookie scripts can read",
  );
  must(
    local || set.every((c) => /secure/i.test(c)),
    "a cookie sent over plain HTTP",
  );
  cookie = set.map((c) => c.split(";")[0]).join("; ");
});
await check("Her shelf is current", async () => {
  const r = await call("/api/v1/loans?status=active");
  const l = await r.json();
  must(r.ok, `status ${r.status}`);
  must(l.items.length > 0, "no loans");
  must(
    !l.items.every((x) => x.isOverdue),
    "everything is overdue: seed with today's DEMO_ANCHOR, and set DEMO_ANCHOR=today",
  );
});
await check("The librarian answers", async () => {
  const r = await post("/api/v1/ai/chat", {
    message: "Do you have Godaan?",
    mode: "template",
  });
  const text = await r.text();
  must(r.ok, `status ${r.status}`);
  must(text.includes("event: done"), "the answer never finished");
});
await check("The display tables are laid", async () => {
  const text = await (await call("/collections")).text();
  must(
    text.includes("Monsoon reading"),
    "no collections: check DATABASE_URL_DISCOVERY and its seed",
  );
});
await check("The nightly jobs are locked", async () => {
  const wrong = { headers: { authorization: "Bearer wrong" } };
  const r = await call("/api/v1/internal/daily", wrong);
  must(r.status !== 200, "they run for anyone");
  must(local || r.status === 401, "CRON_SECRET is not set, so they never run");
});
console.log(failed ? `${failed} to fix` : "All good.");
process.exit(failed ? 1 : 0);
