// The subject check (PERSONA=ravi): file a draft at the desk and one on the phone, with id.loc.gov
// really asked. It files books, so run it against a throwaway library.
const FILE = `(() => {
  const set = (i, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); };
  const shelf = [...document.querySelectorAll('input')].find(i => i.placeholder.startsWith('e.g. B-6') || /shelf/i.test(i.closest('label')?.textContent ?? ''));
  set(shelf, 'B-6');
  [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('Approve')).click();
})()`;
export default async ({
  evaluate,
  go,
  viewport,
  reduced,
  shot,
  log,
  sleep,
}) => {
  for (const [w, h, isbn, path] of [
    [1440, 900, "9780141439518", "/desk/drafts"],
    [390, 844, "9780262046305", "/desk/scan"],
  ]) {
    await viewport(w, h);
    await reduced(w === 390);
    const made = await evaluate(
      `fetch('/api/v1/catalog/drafts',{method:'POST',headers:{'content-type':'application/json'},body:'{"isbn":"${isbn}"}'}).then(r=>r.json())`,
    );
    log(w, made.source, made.fields?.subjects);
    await go(path, 4000);
    await evaluate(FILE);
    for (let i = 0; i < 40; i++) {
      if (await evaluate(`!!document.querySelector('.subject-notes')`)) break;
      await sleep(250);
    }
    await sleep(600);
    await evaluate(
      `document.querySelector('.subject-notes')?.scrollIntoView({block:'center'})`,
    );
    log(
      w,
      await evaluate(
        `({notes: [...document.querySelectorAll('.subject-notes > span')].map(s => s.textContent), overflowX: document.documentElement.scrollWidth > innerWidth})`,
      ),
    );
    await shot(`filed-${w}`);
  }
};
