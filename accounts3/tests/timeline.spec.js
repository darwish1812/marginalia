// @ts-check
/* The book by date.
 *
 * The words just added could not be found again as a group. Every row had the date it was made,
 * and the app dropped it on the way in. The clock is held at noon on Thursday 24 December 2026,
 * so "yesterday" is not a matter of when the suite is run.
 */
import { test, expect } from '@playwright/test';

const NOON = new Date(2026, 11, 24, 12, 0);
const at = (...a) => new Date(...a).toISOString();

/* Six words with dates, the rest of the pack without. By default two are from today, one from a
   minute before midnight, one from Monday, one from the 4th and one from last year. */
async function book(page, { size = { width: 390, height: 844 }, byDate = true } = {}) {
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.__errors = errors;
  await page.clock.setFixedTime(NOON);
  await page.setViewportSize(size);
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  const dates = [at(2026, 11, 24, 9), at(2026, 11, 24, 0, 1), at(2026, 11, 23, 23, 59), at(2026, 11, 21, 8), at(2026, 11, 4, 8), at(2025, 11, 30, 8)];
  const words = await page.evaluate(d => { d.forEach((t, i) => { W[i].t = t; }); render(); loadProgress(); return W.map(x => x.w); }, dates);
  if (byDate) { await page.click('#lensbtn'); await page.click('[data-order="date"]'); await page.keyboard.press('Escape'); }
  return words;
}
test.afterEach(({ page }) => { expect(page.__errors, 'the page threw').toEqual([]); });

const day = (page, name) => page.locator('.sec.day').filter({ has: page.getByRole('heading', { name, exact: true }) });
const wordsIn = sec => sec.locator('.card:visible').evaluateAll(l => l.map(c => c.dataset.w).sort());

/* Counted in 24 hours, a word from a minute to midnight is still "today" at noon. */
test('the book by date runs newest first, by the calendar', async ({ page }) => {
  const w = await book(page);
  await expect(page.locator('.sec.day h2')).toHaveText(['Today', 'Yesterday', 'Monday 21 Dec', '4 December', '30 December 2025', 'Earlier']);
  expect(await wordsIn(day(page, 'Today'))).toEqual([w[0], w[1]].sort());
  expect(await wordsIn(day(page, 'Yesterday'))).toEqual([w[2]]);
  await expect(page.locator('.card')).toHaveCount(w.length);      // moved, none lost and none twice
  /* each day had a Test these button, and the reader had it taken out */
  await expect(page.locator('.sec.day .sec-head button')).toHaveCount(0);
});

/* A card in a day has no field heading over it, so its ink is all that says its field. */
test('a card keeps its field\'s ink and its number by date', async ({ page }) => {
  await book(page, { byDate: false });
  const look = () => page.locator('.card').evaluateAll(l => Object.fromEntries(l.map(c => [c.dataset.w, [getComputedStyle(c).borderLeftColor, c.dataset.id]])));
  const before = await look();
  await page.click('#lensbtn'); await page.click('[data-order="date"]');
  await expect(page.locator('.sec.day').first()).toBeVisible();
  expect(await look()).toEqual(before);
});

/* By date a field's cards are spread over the days, so a field that hid whole sections, as it
   does by field, would hide every word or none. */
test('a search and a field narrow the days', async ({ page }) => {
  const w = await book(page);
  await page.fill('#q', w[0]);
  await expect(day(page, 'Today').locator('.count')).toHaveText('1 of 2 words');
  expect(await wordsIn(day(page, 'Today'))).toEqual([w[0]]);
  await page.fill('#q', '');
  const f = await page.evaluate(w => W.find(x => x.w === w).f, w[3]);
  await page.click('#lensbtn'); await page.locator(`#lens .chip[data-field="${f}"]`).click();
  const shown = await page.locator('.card:visible').evaluateAll(l => l.map(c => c.dataset.w).sort());
  expect(shown).toEqual(await page.evaluate(f => W.filter(x => x.f === f).map(x => x.w).sort(), f));
});

/* New detail for an old word made it look new, until the next load put it back. */
test('a new word is today\'s; new detail for an old one keeps its date', async ({ page }) => {
  await book(page);
  const card = (w, d) => ({ w, f: null, p: 'noun', d, e: '', a: '' });
  await page.clock.setFixedTime(new Date(2026, 11, 5, 12, 0));
  await page.evaluate(x => mergeArray([x]), card('mistral', 'A cold wind.'));
  await page.clock.setFixedTime(NOON);
  await page.evaluate(l => mergeArray(l), [card('zephyr', 'A light wind.'), card('mistral', 'A cold north wind.')]);
  for (const when of ['now', 'after a reload']) {
    if (when !== 'now') { await page.reload(); await page.locator('.card').first().waitFor(); }
    expect(await wordsIn(day(page, 'Today')), when).toContain('zephyr');
    expect(await wordsIn(day(page, '5 December')), when).toEqual(['mistral']);
  }
});

/* An account's rows always had the date, and rowToWord dropped it. It must not go back up:
   merge_words() is given the words as wordToRow makes them. */
test('the date comes down with the row and does not go back up', async ({ page }) => {
  await book(page, { byDate: false });
  const [t, up] = await page.evaluate(() => {
    const x = rowToWord({ w: 'fealty', f: 1, d: 'x', created_at: '2026-12-04T08:00:00+00:00' });
    return [x.t, Object.keys(wordToRow(x, 'me'))];
  });
  expect(t).toBe('2026-12-04T08:00:00+00:00');
  expect(up).not.toContain('t'); expect(up).not.toContain('created_at');
  /* nor into the copy offered on leaving, whose keys the original booklet reads */
  expect(await page.evaluate(() => { W[0].t = 'x'; return JSON.parse(serialise()).words.some(x => 't' in x); })).toBe(false);
});

/* The filter's handler unpressed every segmented button on the page, this pair with it. */
test('the order is remembered, shown on View, and apart from the filter', async ({ page }) => {
  await book(page);
  await page.click('#lensbtn');
  await page.click('[data-filter="todo"]');
  await expect(page.locator('[data-order="date"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#lenslabel')).toHaveText('View · Not yet · by date');
  await page.reload();
  await page.locator('.sec.day').first().waitFor();
  await expect(page.locator('#lenslabel')).toHaveText('View · All · by date');
  await page.click('#lensbtn'); await page.click('[data-order="field"]');
  await expect(page.locator('.sec.day')).toHaveCount(0);
  await expect(page.locator('#lenslabel')).toHaveText('View · All');
});

/* An installed app is not reloaded overnight. */
test('Today moves on when the app is come back to the next day', async ({ page }) => {
  const w = await book(page);
  await page.clock.setFixedTime(new Date(2026, 11, 25, 8, 0));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(await wordsIn(day(page, 'Yesterday'))).toEqual([w[0], w[1]].sort());
});

for (const [name, width, height] of /** @type {[string, number, number][]} */ ([['small phone', 320, 568], ['phone', 375, 812], ['tablet', 834, 1112], ['laptop', 1280, 800]]))
  test(`nothing runs off the side or into the count on a ${name}`, async ({ page }) => {
    await book(page, { size: { width, height } });
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await over()).toBeLessThanOrEqual(0);
    const sec = day(page, '30 December 2025');           // the longest heading there is
    const h = await sec.locator('h2').evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right; });
    const c = await sec.locator('.count').boundingBox();
    expect(c?.width).toBeGreaterThan(0);
    /* beside the heading, or on a line of its own under it */
    const under = await sec.locator('h2').evaluate(e => e.getBoundingClientRect().bottom);
    expect(h <= (c?.x ?? 0) || (c?.y ?? 0) >= under - 1).toBe(true);
  });
