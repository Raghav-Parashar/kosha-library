// Catalogue drafts with a MARC import, as Ravi, and a Book page with imported text. The import reply is
// stubbed, so no drafts are written.
export default async ({
  evaluate,
  go,
  viewport,
  reduced,
  shot,
  log,
  sleep,
  sizes,
  send,
}) => {
  await reduced(false);
  for (const [w, h] of sizes) {
    await viewport(w, h);
    await go("/desk/drafts", 2500);
    log(
      w,
      "controls",
      await evaluate(`(() => {
      const b = document.querySelector('.drafts-marc .drafts-btn');
      const a = document.querySelector('.drafts-marc a');
      return { button: b.getBoundingClientRect().height, link: a.getBoundingClientRect().height,
        overflowX: document.documentElement.scrollWidth > innerWidth }; })()`),
    );
    await evaluate(`(() => {
      const real = window.fetch;
      window.fetch = (u, o) => String(u).endsWith('/drafts/marc')
        ? Promise.resolve(Response.json({
            drafts: [{ id: 'd1', isbn13: '9781786330895', status: 'draft', source: 'marc', lookupMs: 0, editionId: null,
              createdAt: new Date().toISOString(), estimated: ['callNumberCutter'],
              fields: { title: 'Ikigai', subtitle: 'the Japanese secret', authors: ['Héctor García'], publisher: 'Hutchinson',
                year: 2017, pages: 194, subjects: ['Happiness'], language: 'en', callNumberClass: '158.1',
                callNumberCutter: 'GAR', coverId: null, olWorkId: null, olEditionId: null } }],
            skipped: [{ record: 2, title: 'Godaan', reason: 'Godaan is already in the catalogue.' },
              { record: 3, title: 'Old pamphlet', reason: 'It has no valid ISBN.' }] }, { status: 201 }))
        : real(u, o);
      const i = document.querySelector('.drafts-marc input');
      const d = new DataTransfer(); d.items.add(new File(['x'], 'books.mrc')); i.files = d.files;
      i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(2500);
    log(
      w,
      "after",
      await evaluate(`({ text: document.querySelector('.drafts-marc').innerText,
      said: document.querySelector('.drafts-side > .sr-only').textContent,
      foot: document.querySelector('.record-foot')?.innerText,
      overflowX: document.documentElement.scrollWidth > innerWidth })`),
    );
    await shot(`drafts-marc-${w}`);
    // Keyboard: the import button and the export link follow each other and show focus.
    await evaluate(
      `document.querySelector('.drafts-marc .drafts-btn').focus()`,
    );
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    log(
      w,
      "tab",
      await evaluate(
        `document.activeElement.innerText + ' / ' + getComputedStyle(document.activeElement).outlineStyle`,
      ),
    );
    await go("/book/kosha:wonder", 4000);
    log(
      w,
      "book",
      await evaluate(`({ text: document.querySelector('.book-description')?.nextElementSibling?.innerText,
      subjects: document.querySelector('.book-subjects')?.innerText,
      overflowX: document.documentElement.scrollWidth > innerWidth })`),
    );
    await shot(`book-${w}`);
  }
};
