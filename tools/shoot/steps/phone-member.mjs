// My shelf and Ask Kosha on a phone, as Aisha. Read only: nothing is renewed or confirmed.
export default async ({
  evaluate,
  go,
  viewport,
  reduced,
  shot,
  log,
  sleep,
}) => {
  const over = "document.documentElement.scrollWidth > innerWidth";
  await viewport(390, 844);
  await reduced(false);
  await go("/shelf", 3500);
  log("shelf overflowX", await evaluate(over));
  await shot("shelf-390");
  await evaluate(
    `window.scrollTo({ top: document.querySelector('.pockets').getBoundingClientRect().top + scrollY + 300, behavior: 'instant' })`,
  );
  await sleep(500);
  await shot("shelf-stacked-390");
  log(
    "pocket tops",
    await evaluate(
      `[...document.querySelectorAll('.pocket')].map(p => [p.dataset.kind ?? 'loan', getComputedStyle(p).display, Math.round(p.getBoundingClientRect().top)])`,
    ),
  );
  await go("/ask", 2500);
  log("ask overflowX", await evaluate(over));
  await shot("ask-idle-390");
  await evaluate(
    `document.querySelectorAll('.desk-questions button')[0].click()`,
  );
  await sleep(9000);
  log(
    "ask",
    await evaluate(
      `({ over: ${over}, bubble: document.querySelector('.ask-bubble')?.innerText, inline: !!document.querySelector('.librarian .catalogue'), focus: document.activeElement.tagName })`,
    ),
  );
  await shot("ask-answer-390");
  await evaluate("scrollTo({ top: 1e5, behavior: 'instant' })");
  await sleep(400);
  await shot("ask-slip-390");
  await reduced(true);
  await go("/shelf", 1500);
  await shot("shelf-reduced-390");
  await reduced(false);
  await viewport(1440, 900);
  await go("/shelf", 3500);
  await shot("shelf-1440");
  await go("/ask", 2500);
  await evaluate(
    `document.querySelectorAll('.desk-questions button')[1].click()`,
  );
  await sleep(9000);
  log(
    "1440 ask",
    await evaluate(
      `({ over: ${over}, inline: !!document.querySelector('.librarian .catalogue') })`,
    ),
  );
  await shot("ask-1440");
};
