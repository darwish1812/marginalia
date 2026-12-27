// @ts-check
/* The book by link: word families.
 *
 * A link could be seen only on one opened card at a time. The map draws every family of linked
 * words, and a word's card opens under its family. Links are kept on the device here; an
 * account's come through the same linkAll(), and that path is not run in a browser.
 */
import { test, expect } from '@playwright/test';

const SIZES = /** @type {[string, number, number][]} */ ([['small phone', 320, 568], ['short phone', 375, 667], ['phone', 390, 844], ['tablet', 834, 1112], ['laptop', 1280, 800]]);

/* Three families from the starter pack: five words, three words, and a pair by sound. */
async function book(page, { size = { width: 390, height: 844 }, links = null, byLink = true } = {}) {
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.__errors = errors;
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  const words = await page.evaluate(l => {
    const w = W.map(x => x.w);
    (l || [[0, 4], [0, 8], [0, 12], [12, 16], [1, 5], [5, 9], [2, 6, 'sounds']]).forEach(([a, b, k]) => linkSet(w[a], w[b], k || 'means', true));
    return w;
  }, links);
  if (byLink) await order(page, 'link');
  return words;
}
async function order(page, to) {
  await page.click('#lensbtn'); await page.click(`[data-order="${to}"]`); await page.keyboard.press('Escape');
  await page.evaluate(() => document.fonts.ready);
}
test.afterEach(({ page }) => { expect(page.__errors, 'the page threw').toEqual([]); });

const nd = (page, w) => page.locator(`.nd[data-n="${w}"]`);
const onMap = page => page.locator('.nd').evaluateAll(l => l.map(b => b.dataset.n).sort());
const openCard = page => page.locator('.fam-card .card');

test('each family is drawn whole and apart, largest first, and no unlinked word is there', async ({ page }) => {
  const w = await book(page);
  const fams = await page.locator('.fam').evaluateAll(l => l.map(f => [...f.querySelectorAll('.nd')].map(b => b.dataset.n).sort()));
  expect(fams).toEqual([[w[0], w[4], w[8], w[12], w[16]].sort(), [w[1], w[5], w[9]].sort(), [w[2], w[6]].sort()]);
  await expect(page.locator('.map-top b')).toHaveText('10 linked words');
  await expect(page.locator('.sec:visible')).toHaveCount(0);
});

/* The two kinds are told apart by the line alone, so the line has to end on the right words. */
test('a line joins the two words that are linked, dashed for sound', async ({ page }) => {
  const w = await book(page);
  const lines = await page.locator('.fam').evaluateAll(l => l.flatMap(f => [...f.querySelectorAll('line')].map(n => {
    const at = i => [...f.querySelectorAll('.nd')].find(b => Math.hypot(parseFloat(b.style.left) - n.getAttribute('x' + i), parseFloat(b.style.top) - n.getAttribute('y' + i)) < 1)?.dataset.n;
    return [[at(1), at(2)].sort().join(' + '), getComputedStyle(n).strokeDasharray !== 'none'];
  })));
  const pair = (a, b, dashed = false) => [[w[a], w[b]].sort().join(' + '), dashed];
  expect(lines.sort()).toEqual([pair(0, 4), pair(0, 8), pair(0, 12), pair(12, 16), pair(1, 5), pair(5, 9), pair(2, 6, true)].sort());
  /* and in words, for somebody who cannot see a line */
  await expect(nd(page, w[2])).toHaveAccessibleName(`${w[2]}. Sounds like ${w[6]}`);
});

/* As first mocked the card was a sheet over the map. At the foot of the page there was no
   scroll left, and it covered the word just pressed. The reader found it. */
for (const [name, width, height] of SIZES)
  test(`the card never covers the word pressed, nor moves it, on a ${name}`, async ({ page }) => {
    await book(page, { size: { width, height } });
    const bad = await page.evaluate(async () => {
      const out = [], frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const find = n => [...document.querySelectorAll('.nd')].find(b => b.dataset.n === n);
      const seen = (b, y) => { const q = b.getBoundingClientRect(); return document.elementFromPoint(q.x + q.width / 2, q.y + y(q)) === b; };
      const all = [...document.querySelectorAll('.nd')].map(b => b.dataset.n); let pressed = 0;
      for (const where of ['middle', 'foot']) for (const n of all) {
        const b = find(n);
        if (where === 'foot') scrollTo(0, 1e6); else b.scrollIntoView({ block: 'center' });
        await frame();
        if (!seen(b, q => q.height / 2)) continue;             // off the screen: cannot be pressed
        const top = b.getBoundingClientRect().top + scrollY; pressed++;
        b.click(); await frame();
        if (!seen(b, () => 4) || !seen(b, q => q.height - 4)) out.push(`${n} covered, ${where}`);
        if (Math.abs(b.getBoundingClientRect().top + scrollY - top) > 1) out.push(`${n} moved, ${where}`);
        const card = document.querySelector('.fam-card .card').getBoundingClientRect();
        if (card.top < b.closest('.fam').getBoundingClientRect().bottom) out.push(`${n} card over its family`);
        b.click(); await frame();
        if (document.querySelector('.fam-card')) out.push(`${n} did not close`);
      }
      if (pressed < all.length) out.push(`only ${pressed} pressed`);
      return out;
    });
    expect(bad).toEqual([]);
  });

/* Opened at the foot of the screen, the card would be under the bar and nothing would seem to happen. */
test('the page moves to show the card', async ({ page }) => {
  const w = await book(page);
  await page.evaluate(() => { document.getElementById('book').style.padding = '900px 0'; });
  await nd(page, w[2]).evaluate(b => scrollBy(0, b.getBoundingClientRect().bottom - (innerHeight - 90)));
  await nd(page, w[2]).click();
  const foot = await openCard(page).evaluate(c => c.getBoundingClientRect().bottom - document.querySelector('.nav').getBoundingClientRect().top);
  expect(foot).toBeLessThanOrEqual(0);
});

/* The first card closes above, the page grows shorter, and the word went from under the finger.
   Chrome corrects for that by itself and not every browser does, so its help is turned off. */
test('a second word stays put when the card open above it closes', async ({ page }) => {
  const w = await book(page, { size: { width: 390, height: 1400 } });
  await nd(page, w[0]).click();
  await page.evaluate(() => { document.documentElement.style.overflowAnchor = 'none'; document.body.style.overflowAnchor = 'none'; document.getElementById('book').style.paddingBottom = '3000px'; scrollTo(0, 420); });
  const top = () => nd(page, w[2]).evaluate(b => b.getBoundingClientRect().top);
  const before = await top();
  await nd(page, w[2]).click();
  await expect(openCard(page)).toHaveAttribute('data-w', w[2]);
  expect(Math.abs(await top() - before)).toBeLessThanOrEqual(1);
});

/* In the mock the card came without its field's ink, and its tick could hardly be seen. */
test('it is the word\'s own card: its ink, its tick, and back in its place after', async ({ page }) => {
  const w = await book(page, { byLink: false });
  const ink = await page.locator(`.card[data-w="${w[4]}"]`).evaluate(c => getComputedStyle(c).borderLeftColor);
  const places = () => page.locator('.sec').evaluateAll(l => l.map(s => [s.id, ...[...s.querySelectorAll('.card')].map(c => c.dataset.w)]));
  const before = await places();
  await order(page, 'link');
  await nd(page, w[4]).click();
  await expect(openCard(page).locator('.def')).toBeVisible();
  expect(await openCard(page).evaluate(c => getComputedStyle(c).borderLeftColor)).toBe(ink);
  await openCard(page).locator('.mark').click();
  await expect(openCard(page).locator('.mark')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(w => store.doneList().includes(w), w[4])).toBe(true);
  await openCard(page).locator('.def').click();                 // the card closes itself, as in the book
  await expect(page.locator('.fam-card')).toHaveCount(0);
  await expect(page.locator('.card.open')).toHaveCount(0);
  expect(await places()).toEqual(before);
});

test('Escape closes the card and leaves the keys on its word', async ({ page }) => {
  const w = await book(page);
  await nd(page, w[1]).click();
  await expect(nd(page, w[1])).toHaveAttribute('aria-expanded', 'true');
  await openCard(page).locator('.mark').focus();               // reading the card, not on its word
  await page.keyboard.press('Escape');
  await expect(page.locator('.fam-card')).toHaveCount(0);
  await expect(nd(page, w[1])).toBeFocused();
});

/* Twenty words round one, and a phrase longer than a phone is wide. */
for (const [name, width, height] of SIZES)
  test(`no word stands on another or off the side on a ${name}`, async ({ page }) => {
    await book(page, { size: { width, height }, byLink: false });
    await page.evaluate(() => {
      const long = 'interpreting anthropomorphic descriptions of the divine';
      W.push({ ...W[0], w: long });
      W.slice(1, 14).forEach(x => linkSet(W[0].w, x.w, 'means', true)); linkSet(W[14].w, long, 'means', true); linkSet(W[15].w, W[17].w, 'sounds', true);
      render(); loadProgress();
    });
    await order(page, 'link');
    expect(await page.evaluate(() => {
      const B = [...document.querySelectorAll('.nd')].map(b => [b.dataset.n, b.getBoundingClientRect(), b.scrollWidth - b.clientWidth, b.scrollHeight - b.clientHeight]), bad = [];
      B.forEach(([n, a, sw, sh], i) => {
        if (a.left < 0 || a.right > document.documentElement.clientWidth) bad.push(n + ' off the side');
        if (sw > 0 || sh > 0) bad.push(n + ' does not fit its slip');
        B.slice(i + 1).forEach(([m, b]) => { if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(n + ' on ' + m); });
      });
      return bad;
    })).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

/* Half a family would say that a word has no links. */
test('a search, a field and the filter leave whole families', async ({ page }) => {
  const w = await book(page);
  await page.fill('#q', w[16]);
  expect(await onMap(page)).toEqual([w[0], w[4], w[8], w[12], w[16]].sort());
  await page.fill('#q', 'zzzz');
  await expect(page.locator('#empty')).toHaveText('No entry matches that. Try a shorter word.');
  await expect(page.locator('.map-top')).toHaveCount(0);
  await page.fill('#q', '');
  const f = await page.evaluate(w => W.find(x => x.w === w).f, w[2]);
  await page.click('#lensbtn'); await page.locator(`#lens .chip[data-field="${f}"]`).click();
  const want = await page.evaluate(f => { const by = w => W.find(x => x.w === w); return mapFamilies().filter(g => g.xs.some(x => by(x.w).f === f)).flatMap(g => g.xs.map(x => x.w)).sort(); }, f);
  expect(await onMap(page)).toEqual(want);
  expect(want).toContain(w[6]);
  await page.click('#lensbtn'); await page.locator('#lens .chip[data-field=""]').click();
  await page.evaluate(l => l.forEach(x => setLearned(x, true)), [w[2], w[6]]);
  await page.click('#lensbtn'); await page.click('[data-filter="todo"]');
  expect(await onMap(page)).not.toContain(w[2]);
});

/* A bare page would read as a fault. */
test('with nothing linked it says how to link', async ({ page }) => {
  await book(page, { links: [] });
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('#empty')).toContainText('Link to a word');
});

/* The map went on showing the links it was drawn with. */
test('a link made from a card on the map is on the map at once', async ({ page }) => {
  const w = await book(page);
  await nd(page, w[2]).click();
  await openCard(page).locator('.more').click();
  await page.getByText('Link to a word').click();
  await page.fill('#lkfind', w[10]);
  await page.locator(`[data-lktie="${w[10]}"]`).click();
  await expect(nd(page, w[10])).toHaveCount(1);
  await expect(openCard(page)).toHaveAttribute('data-w', w[2]);        // and the card is still being read
});

/* A link outlives its word, and comes back with it: there is nothing to draw it to meanwhile. */
test('a link to a word that has gone is not drawn', async ({ page }) => {
  const w = await book(page);
  await page.evaluate(w => { W.splice(W.findIndex(x => x.w === w), 1); render(); loadProgress(); }, w[6]);
  expect(await onMap(page)).not.toContain(w[2]);
});

/* Drawn while the book was hidden behind Add, the map had no width to be drawn in. */
test('the order is remembered, and the map is there after Add', async ({ page }) => {
  await book(page);
  await expect(page.locator('#lenslabel')).toHaveText('View · All · by link');
  await page.reload();
  await expect(page.locator('.nd')).toHaveCount(10);
  await expect(page.locator('#lenslabel')).toHaveText('View · All · by link');
  await page.locator('.dest[data-dest="add"]:visible').click();
  await page.evaluate(() => { render(); loadProgress(); });
  await page.setViewportSize({ width: 700, height: 844 });
  await page.locator('.dest[data-dest="book"]:visible').click();
  await expect(page.locator('.nd')).toHaveCount(10);
  await page.setViewportSize({ width: 320, height: 844 });
  await expect.poll(() => page.locator('.fam').evaluateAll(l => Math.max(...l.map(f => f.getBoundingClientRect().right)))).toBeLessThanOrEqual(320);
  await order(page, 'field');
  await expect(page.locator('#map')).toHaveCount(0);
  await expect(page.locator('.sec:visible').first()).toBeVisible();
});
