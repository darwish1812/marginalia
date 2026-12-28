// @ts-check
/* The card in the test, turned over, on a screen too short for it.
 *
 * It grew past the space it had and up over Close, which then could not be pressed. No test
 * looked, because the starter pack's cards are short: these are made as long as a real one gets.
 */
import { test, expect } from '@playwright/test';

const SIZES = /** @type {[string, number, number][]} */ ([
  ['very small phone', 320, 568], ['short phone', 375, 667], ['phone under a browser\'s bars', 390, 600],
  ['phone', 390, 844], ['phone held sideways', 844, 390], ['tablet', 834, 1112], ['laptop', 1280, 800]]);

async function deck(page, width, height, front = 'word') {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  await page.evaluate(front => {
    W.forEach((x, i) => { if (i % 2) return;               // every other one long, the rest as they are
      x.d = 'The sixteenth to eighteenth century theory that a nation grows rich by selling more than it buys, and by keeping its gold at home.';
      x.a = 'المذهب التجاري — نظرية ثروة الأمم بالتصدير وتكديس الذهب في الخزائن';
      x.e = 'Under *this*, the colonies existed for no other reason than to enrich the country that had taken them.'; });
    linkSet(W[0].w, W[1].w, 'sounds', true);
    fcOpen(); fcSel = new Set([...FIELDS.map(f => f.id), SOUND_ID]); fcSkip = false; fcFront = front; fcStart();
  }, front);
}

for (const [name, width, height] of SIZES)
  test(`a turned card leaves Close and the answers clear on a ${name}`, async ({ page }) => {
    await deck(page, width, height);
    const bad = await page.evaluate(() => {
      const out = [], n = fcDeck.length; let choices = 0;
      const free = id => { const b = document.getElementById(id), q = b.getBoundingClientRect();
        return [[4, 4], [q.width - 4, 4], [4, q.height - 4], [q.width - 4, q.height - 4]].every(([x, y]) => b.contains(document.elementFromPoint(q.x + x, q.y + y))); };
      for (fcAt = 0; fcAt < n; fcAt++) {
        fcDraw(); const w = fcDeck[fcAt].w;
        const pick = document.querySelector('.pick-b');
        if (pick) { choices++; pick.click(); } else fcTurn();
        const c = document.querySelector('.fc-deck .fc-card'), box = () => c.getBoundingClientRect();
        if (!free('fc-x')) out.push(w + ': Close is covered');
        document.querySelectorAll('.fc-acts button').forEach(b => { const q = b.getBoundingClientRect(); if (!b.contains(document.elementFromPoint(q.x + q.width / 2, q.bottom - 3))) out.push(w + ': ' + b.textContent + ' is covered'); });
        const first = c.querySelector('.fc-w, .pick-ask').getBoundingClientRect(), last = () => c.lastElementChild.getBoundingClientRect();
        if (first.top < box().top) out.push(w + ': its top is cut off');
        c.scrollTop = 1e5;
        if (last().bottom > box().bottom + 1) out.push(w + ': its end cannot be reached');
      }
      if (!choices) out.push('no choice card was dealt');
      return out;
    });
    expect(bad).toEqual([]);
  });

/* The listening card is narrow, and must not be stretched or cut by the fit. */
for (const [width, height] of [[375, 667], [844, 390]])      // the second is wide enough to stretch it
test(`the listening card keeps its shape at ${width}×${height}`, async ({ page }) => {
  await deck(page, width, height, 'ear');
  const q = await page.evaluate(() => { fcAt = fcDeck.findIndex(x => !linksOf(x.w, 'sounds').length); fcDraw();
    const c = document.getElementById('fc-card'); return [c.classList.contains('ear'), c.offsetWidth, c.scrollHeight - c.clientHeight]; });
  expect(q[0]).toBe(true); expect(q[1]).toBeLessThanOrEqual(340);
  if (height > 500) expect(q[2]).toBeLessThanOrEqual(0);
});

/* The end of a long card is cut between two lines, and a phone draws no scrollbar. */
test('a cut card can be scrolled by hand and Close still closes', async ({ page }) => {
  await deck(page, 320, 568);
  await page.evaluate(() => { fcAt = fcDeck.findIndex(x => x.a && x.d.startsWith('The sixteenth') && !linksOf(x.w, 'sounds').length); fcDraw(); fcTurn(); });
  const c = page.locator('#fc-card');
  await c.hover(); await page.mouse.wheel(0, 2000);
  await expect.poll(() => c.evaluate(e => e.scrollTop + e.clientHeight - e.scrollHeight)).toBeGreaterThanOrEqual(-1);
  await page.click('#fc-x');
  await expect(page.locator('#fc')).toBeHidden();
});

/* A test started from You and finished ended on You, whatever the button said: closing the deck
   only uncovered the page beneath it. Both buttons out of the end screen, at both shapes of the bar. */
for (const [name, width, height] of /** @type {[string, number, number][]} */ ([['phone', 390, 844], ['tablet', 834, 1112], ['laptop', 1280, 800]]))
  for (const way of ['the button', 'the ✕'])
    test(`a finished test goes to the book, not to You: ${way}, ${name}`, async ({ page }) => {
      await deck(page, width, height);
      await page.click('#fc-x');
      await page.click('.dest[data-dest="you"]');
      await page.click('.dest[data-dest="study"]');
      await page.evaluate(() => { fcSel = new Set(FIELDS.map(f => f.id)); fcSkip = false; fcFront = 'word'; fcStart(); fcAt = fcDeck.length - 1; fcDraw(); });
      await page.click('#fc-card');
      await page.click('#fc-k');
      await expect(page.locator('#fc-close2')).toBeVisible();
      await page.click(way === 'the button' ? '#fc-close2' : '#fc-x');
      await expect(page.locator('#fc')).toBeHidden();
      await expect(page.locator('.card').first()).toBeVisible();
      await expect(page.locator('.dest[aria-current="true"]')).toHaveAttribute('data-dest', 'book');
    });
