// Every room for the signed-in persona, at 1440 and 390, with a no-overflow check.
const MEMBER = [
  "/home",
  "/shelf",
  "/ask",
  "/collections",
  "/privacy",
  "/book/kosha%3Aatomic-habits",
];
const STAFF = [
  "/desk",
  "/desk/circulation",
  "/desk/drafts",
  "/desk/scan",
  "/desk/holds",
  "/desk/fines",
  "/desk/members",
  "/desk/reports",
  "/desk/policies",
];

export default async ({
  evaluate,
  go,
  viewport,
  reduced,
  shot,
  log,
  sizes,
  persona,
}) => {
  const paths = persona === "ravi" ? STAFF : MEMBER;
  for (const [w, h] of sizes) {
    await viewport(w, h);
    await reduced(false);
    for (const p of paths) {
      await go(p, 4000);
      const r = await evaluate(
        `({h1: document.querySelector('h1')?.textContent?.trim(), overflowX: document.documentElement.scrollWidth > innerWidth})`,
      );
      log(w, p, r);
      await shot(
        `${p.replace(/^\//, "").replace(/[/%]/g, "-") || "root"}-${w}`,
      );
    }
  }
};
