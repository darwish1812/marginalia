// @ts-check
/* Shift and an arrow, from card to card.
 *
 * The keys were tried by the reader in a mockup three times before they were built, and most of
 * these cases are what went wrong in it.
 */
import { test, expect } from '@playwright/test';

/* The starter pack is 19 words: too short to scroll far in, and with no short last row to
   cross. Some meanings run to three lines, since cards of one height would hide a card that
   moves by the difference. */
const LONG = {
  schema: 1, corrections: [],
  fields: [28, 16, 22, 20, 17].map((n, i) => ({ id: i + 1, name: `Field ${i + 1}`, ink: '#C9922F', note: 'A field.', sort: i + 1 })),
  words: [28, 16, 22, 20, 17].flatMap((n, f) => Array.from({ length: n }, (_, i) => ({
    w: `${'abcde'[f]}word ${String.fromCharCode(97 + i / 5)}${'aeiou'[i % 5]}`, f: f + 1, p: 'noun',
    d: 'A meaning that takes its time to say. '.repeat(1 + (i * 3 + f) % 5), e: 'A sentence with the *word* in it.', a: 'كلمة' })))
};

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 834, height: 1112 };
const SIDEWAYS = { width: 1194, height: 834 };
const LAPTOP = { width: 1440, height: 900 };
const WIDE = { width: 1695, height: 900 };

async function book(page, size) {
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.__errors = errors;
  await page.setViewportSize(size);
  await page.route('**/words.json', r => r.fulfill({ json: LONG }));
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, size.height - 2);          // off the cards, which lift under a mouse
}
test.afterEach(({ page }) => { expect(page.__errors, 'the page threw').toEqual([]); });

/* The book as the reader sees it: rows of words, from where the cards stand. */
const rows = page => page.evaluate(() => {
  const out = [];
  for (const c of document.querySelectorAll('.card')) {
    if (!c.getClientRects().length) continue;
    if (!out.length || out.at(-1).y !== c.offsetTop) out.push({ y: c.offsetTop, w: [] });
    out.at(-1).w.push(c.dataset.w);
  }
  return out.map(r => r.w);
});
const opened = page => page.locator('.card.open').evaluateAll(l => l.map(c => c.dataset.w));
const press = (page, way) => page.keyboard.press('Shift+Arrow' + way);
/* Opens a card with its top this far below the head. Where the reader leaves it is the point. */
const openAt = (page, w, y) => page.evaluate(([w, y]) => {
  const c = document.querySelector(`.card[data-w="${CSS.escape(w)}"]`);
  if (!c.classList.contains('open')) c.click();
  const head = document.querySelector('.headwrap').getBoundingClientRect().bottom;
  scrollBy({ top: c.getBoundingClientRect().top - head - y, behavior: 'instant' });
}, [w, y]);
const place = page => page.evaluate(() => {
  const c = document.querySelector('.card.open'), top = c.getBoundingClientRect().top;
  const head = document.querySelector('.headwrap').getBoundingClientRect().bottom;
  const nav = document.querySelector('.nav').getBoundingClientRect();
  const foot = nav.top > innerHeight / 2 ? nav.top : innerHeight;
  return { top: Math.round(top - head), whole: top >= head && top + c.offsetHeight <= foot };
});

for (const [name, size] of [['tablet upright', TABLET], ['tablet sideways', SIDEWAYS], ['laptop', LAPTOP], ['wide window', WIDE]]) {
  test(`each arrow opens the card that way: ${name}`, async ({ page }) => {
    await book(page, size);
    const r = await rows(page), all = r.flat();
    await openAt(page, r[2][0], 200);
    await press(page, 'Right');
    expect(await opened(page)).toEqual([all[all.indexOf(r[2][0]) + 1]]);       // one open, never two
    await press(page, 'Left');
    expect(await opened(page)).toEqual([r[2][0]]);
    await press(page, 'Up');
    expect(await opened(page)).toEqual([r[1][0]]);
    await press(page, 'Down');
    expect(await opened(page)).toEqual([r[2][0]]);
    /* off the end of a row is the start of the next */
    await openAt(page, r[2].at(-1), 200);
    await press(page, 'Right');
    expect(await opened(page)).toEqual([r[3][0]]);
  });

  /* Fault: the page moved only when the card would not fit, so going down every card opened on
     the bottom edge and nothing below it could be seen. */
  test(`the open card keeps its height, and the book moves: ${name}`, async ({ page }) => {
    await book(page, size);
    const r = await rows(page);
    for (const y of [20, 220]) {
      await openAt(page, r[4][0], y);
      for (const way of ['Down', 'Down', 'Down', 'Right', 'Right', 'Right', 'Left', 'Up', 'Up']) {
        await press(page, way);
        const p = await place(page);
        expect(Math.abs(p.top - y), `${way}: opened ${p.top} below the head, not ${y}`).toBeLessThanOrEqual(1);
      }
    }
  });
}

/* Fault: with the mouse resting on a card, down opened the one beside it. A card lifts 2px under
   the mouse, and its neighbours were taken for the next row. */
test('a mouse resting on the card does not change what is below it', async ({ page }) => {
  await book(page, LAPTOP);
  const r = await rows(page);
  await openAt(page, r[3][0], 200);
  const b = await page.locator('.card.open').boundingBox();
  await page.mouse.move(b.x + 60, b.y + 60);
  await expect.poll(() => page.locator('.card.open').evaluate(c => getComputedStyle(c).transform)).toContain('-2');
  await press(page, 'Down');
  expect(await opened(page)).toEqual([r[4][0]]);
});

/* Faults: a stop at the start of the book losing the height for good; and a scroll not setting
   a new one. */
test('the height outlives the start of the book, and a scroll sets another', async ({ page }) => {
  await book(page, LAPTOP);
  const r = await rows(page);
  await openAt(page, r[5][0], 400);
  for (let i = 0; i < 5; i++) await press(page, 'Up');
  expect(await opened(page)).toEqual([r[0][0]]);
  expect((await place(page)).top, 'the first card cannot stand that low').toBeLessThan(300);
  for (let i = 0; i < 5; i++) await press(page, 'Down');
  expect(Math.abs((await place(page)).top - 400)).toBeLessThanOrEqual(1);
  await page.evaluate(() => scrollBy({ top: 150, behavior: 'instant' }));
  await press(page, 'Down');
  expect(Math.abs((await place(page)).top - 250), 'the scroll was undone').toBeLessThanOrEqual(1);
});

test('a card is never cut off, however low it was opened', async ({ page }) => {
  await book(page, SIDEWAYS);
  const r = await rows(page);
  await openAt(page, r[3][0], 600);
  for (let i = 0; i < 25; i++) {
    await press(page, 'Down');
    expect((await place(page)).whole, `${await opened(page)} is cut off`).toBe(true);
  }
});

/* Up and down hold to their column: past a field's short last row they come back to it. */
test('a short row does not lose the column', async ({ page }) => {
  await book(page, WIDE);
  const r = await rows(page);
  const at = r.findIndex((x, i) => i && x.length < 3 && r[i - 1].length === 3 && r[i + 1]?.length === 3);
  expect(at, 'the pack has no short row to try').toBeGreaterThan(0);
  await openAt(page, r[at - 1][2], 200);
  await press(page, 'Down');
  expect(await opened(page)).toEqual([r[at].at(-1)]);
  await press(page, 'Down');
  expect(await opened(page)).toEqual([r[at + 1][2]]);
});

/* Fault feared, and the reason for Shift: the page no longer scrolling once a card is open. */
test('plain arrows scroll and leave the card alone', async ({ page }) => {
  await book(page, LAPTOP);
  const r = await rows(page);
  await openAt(page, r[4][0], 300);
  const y = await page.evaluate(() => scrollY);
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y);
  await page.keyboard.press('ArrowRight');
  expect(await opened(page)).toEqual([r[4][0]]);
});

test('with none open, or one left far behind, they begin with what is on the screen', async ({ page }) => {
  await book(page, LAPTOP);
  const first = () => page.evaluate(() => {
    const head = document.querySelector('.headwrap').getBoundingClientRect().bottom;
    return [...document.querySelectorAll('.card')].find(c => c.getBoundingClientRect().top >= head).dataset.w;
  });
  await page.evaluate(() => scrollTo({ top: 1500, behavior: 'instant' }));
  let w = await first();
  await press(page, 'Down');
  expect(await opened(page)).toEqual([w]);
  await page.evaluate(() => scrollTo({ top: 4500, behavior: 'instant' }));
  w = await first();
  await press(page, 'Down');
  expect(await opened(page)).toEqual([w]);
});

test('only the words the filter shows are visited', async ({ page }) => {
  await book(page, LAPTOP);
  const all = (await rows(page)).flat(), left = [all[2], all[9], all[40]];
  await page.evaluate(left => document.querySelectorAll('.card').forEach(c => {
    if (!left.includes(c.dataset.w)) c.querySelector('.mark').click();
  }), left);
  await page.click('#lensbtn'); await page.click('[data-filter="todo"]'); await page.keyboard.press('Escape');
  const seen = [];
  for (let i = 0; i < 4; i++) { await press(page, 'Right'); seen.push(...await opened(page)); }
  expect(seen).toEqual([...left, left[2]]);           // and it stops at the last
});

/* By date the cards are the same ones, moved: in the page's order and not in the book's. */
test('by date they go through the days', async ({ page }) => {
  await book(page, LAPTOP);
  await page.evaluate(() => {
    [30, 90, 60, 5, 100].forEach((i, day) => { W[i].t = new Date(Date.now() - day * 864e5).toISOString(); });
    render(); loadProgress();
  });
  const byField = (await rows(page)).flat();
  await page.click('#lensbtn'); await page.click('[data-order="date"]'); await page.keyboard.press('Escape');
  await expect(page.locator('.sec.day')).toHaveCount(6);
  const r = await rows(page), all = r.flat();
  expect(all).not.toEqual(byField);
  const seen = [];
  for (let i = 0; i < 8; i++) { await press(page, 'Right'); seen.push(...await opened(page)); }
  expect(seen).toEqual(all.slice(0, 8));
  await openAt(page, r[3][0], 150);
  await press(page, 'Down');
  expect(await opened(page)).toEqual([r[4][0]]);
  await press(page, 'Up');
  expect(await opened(page)).toEqual([r[3][0]]);
});

/* Shift and an arrow already mean something in a box, and over a selection. */
test('they keep out of the search box, a selection, a menu, the panels and By link', async ({ page }) => {
  await book(page, LAPTOP);
  const r = await rows(page), w = r[2][0];
  const unmoved = async where => { await press(page, 'Left'); expect(await opened(page), where).toEqual([w]); };
  await openAt(page, w, 200);
  await page.fill('#q', ''); await page.locator('#q').pressSequentially(w.slice(0, 3));
  await unmoved('the search box');
  expect(await page.locator('#q').evaluate(q => q.selectionEnd - q.selectionStart), 'the box lost its own keys').toBe(1);
  await page.fill('#q', ''); await page.locator('#q').blur();
  await page.locator('.card.open .def').selectText();
  await unmoved('a selection');
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.locator('.card.open .more').click();
  await unmoved('the menu of a card');
  await page.keyboard.press('Escape');
  await openAt(page, w, 200);                          // Escape shuts the card with the menu, as it did
  await page.click('.dest[data-dest="you"]');
  const under = await opened(page);                    // going to You may shut the card itself
  await press(page, 'Left');
  expect(await opened(page), 'You').toEqual(under);
  await page.click('.dest[data-dest="book"]');
  await openAt(page, w, 200);
  await press(page, 'Left');
  expect(await opened(page), 'and they work again').not.toEqual([w]);
  await page.click('#lensbtn'); await page.click('[data-order="link"]'); await page.keyboard.press('Escape');
  const linked = await opened(page);
  await press(page, 'Right');
  expect(await opened(page), 'By link').toEqual(linked);
});

/* The reader's own condition: these keys are the book's, and a test keeps the arrows it had.
   Right says "I know it" and left "Not yet", with Shift or without, as before these keys. */
test('a test in Study keeps its own arrows, and the book behind it stays put', async ({ page }) => {
  await book(page, LAPTOP);
  const r = await rows(page);
  await openAt(page, r[4][0], 200);
  await page.click('.dest[data-dest="study"]');
  await page.locator('#fc-all').click();
  await page.locator('#fc-go').click();
  await expect(page.locator('#fc-card')).toBeVisible();
  const state = () => page.evaluate(() => ({ at: fcAt, turned: fcTurned, open: [...document.querySelectorAll('.card.open')].map(c => c.dataset.w), y: scrollY }));
  const behind = await state();
  for (const key of ['ArrowRight', 'Shift+ArrowRight', 'ArrowLeft', 'Shift+ArrowLeft']) {
    await page.locator('#fc-card').click();
    await expect.poll(async () => (await state()).turned).toBe(true);
    const was = await state();
    await page.keyboard.press(key);
    await expect.poll(async () => (await state()).at, `${key} did not answer the card`).toBe(was.at + 1);
    const now = await state();
    /* after every key: right and then left would bring a book that moved back to where it was */
    expect([now.open, now.y], `${key} moved the book behind the test`).toEqual([behind.open, behind.y]);
  }
  const was = await state();
  for (const key of ['Shift+ArrowUp', 'Shift+ArrowDown', 'Shift+ArrowDown']) {
    await page.keyboard.press(key);
    expect(await state(), `${key} moved something`).toEqual(was);
  }
});

/* Fault: the key named where there is no keyboard, or where it does nothing. */
test('the View menu names the keys, but not on a phone or by link', async ({ page }) => {
  await book(page, LAPTOP);
  await page.click('#lensbtn');
  const line = t => page.locator('.lens-keys p', { hasText: t });
  await expect(line('Shift + arrowsMove between cards')).toBeVisible();
  await expect(line('Ctrl + Shift + ↑Hear the word')).toBeVisible();
  await expect(line('Ctrl + Shift + ↓Hear the sentence')).toBeVisible();
  for (const p of await page.locator('.lens-keys p').all()) expect((await p.boundingBox()).height, 'a line of keys wrapped').toBeLessThan(30);
  await page.click('[data-order="link"]');
  await expect(line('Move between cards')).toBeHidden();
  await page.click('[data-order="field"]');
  await page.setViewportSize(PHONE);
  await expect(page.locator('.lens-keys')).toBeHidden();
});

/* speak() is real and only the engine is caught, so what is checked is what would be heard. */
async function listen(page) {
  await page.evaluate(() => {
    window.__said = [];
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    speechSynthesis.speak = u => { window.__said.push(u.text); };
  });
  return () => page.evaluate(() => window.__said);
}

test('with Ctrl, up says the open card\'s word and down its sentence', async ({ page }) => {
  await book(page, LAPTOP);
  const said = await listen(page), r = await rows(page), w = r[2][0], ex = 'A sentence with the word in it.';
  await page.keyboard.press('Control+Shift+ArrowUp');
  expect(await said(), 'something was said with no card open').toEqual([]);
  await openAt(page, w, 200);
  await page.keyboard.press('Control+Shift+ArrowUp');
  expect(await said()).toEqual([w]);
  await expect(page.locator('.card.open .say')).toHaveClass(/speaking/);
  await page.keyboard.press('Control+Shift+ArrowDown');
  expect(await said()).toEqual([w, ex]);
  await expect(page.locator('.card.open .say-ex')).toHaveClass(/speaking/);
  await page.keyboard.press('Control+Shift+ArrowDown');
  expect(await said(), 'again is a stop, as a second tap is').toEqual([w, ex]);
  await expect(page.locator('.card.open .speaking')).toHaveCount(0);
  expect(await opened(page), 'and the book did not move').toEqual([w]);
  /* and the card the arrows move to is the one that is heard */
  await press(page, 'Down');
  await page.keyboard.press('Control+Shift+ArrowUp');
  expect((await said()).at(-1)).toBe(r[3][0]);
});

/* Fault feared: a held key starting and stopping the voice at every repeat. */
test('holding the keys down says it once', async ({ page }) => {
  await book(page, LAPTOP);
  const said = await listen(page), w = (await rows(page))[2][0];
  await openAt(page, w, 200);
  await page.keyboard.down('Control'); await page.keyboard.down('Shift');
  for (let i = 0; i < 4; i++) await page.keyboard.down('ArrowUp');
  await page.keyboard.up('ArrowUp'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  expect(await said()).toEqual([w]);
  await expect(page.locator('.card.open .say')).toHaveClass(/speaking/);
});

test('the reading keys keep out of the search box and of Study', async ({ page }) => {
  await book(page, LAPTOP);
  const said = await listen(page), w = (await rows(page))[2][0];
  await openAt(page, w, 200);
  await page.locator('#q').focus();
  await page.keyboard.press('Control+Shift+ArrowUp');
  await page.locator('#q').blur();
  await page.click('.dest[data-dest="study"]');
  await page.keyboard.press('Control+Shift+ArrowUp');
  await page.keyboard.press('Control+Shift+ArrowDown');
  expect(await said(), 'the card behind was read').toEqual([]);
});

/* By link there are no rows to move along, and a card is taken out of its place to be read. */
test('by link the open card can be heard, and the arrows alone do nothing', async ({ page }) => {
  await book(page, LAPTOP);
  const said = await listen(page), [a, b] = (await rows(page)).flat();
  await page.evaluate(([a, b]) => { linkSet(a, b, 'means', true); }, [a, b]);
  await page.click('#lensbtn'); await page.click('[data-order="link"]'); await page.keyboard.press('Escape');
  await page.evaluate(w => mapOpen(w), a);
  await expect(page.locator('.card.open:visible')).toHaveCount(1);
  await press(page, 'Right');
  expect(await opened(page)).toEqual([a]);
  await page.keyboard.press('Control+Shift+ArrowUp');
  await page.keyboard.press('Control+Shift+ArrowDown');
  expect(await said()).toEqual([a, 'A sentence with the word in it.']);
});
