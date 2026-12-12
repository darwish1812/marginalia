// @ts-check
/* Photographs on cards (December 2026): a photograph from Wikimedia Commons, or a drawing,
 * shown inside the card once it is opened, and photographs found for new words through the
 * gateway. The gateway's answer is lent through testPicture, as the spoken test lends its
 * transport, and Commons itself is answered by a route, so nothing here reaches the network.
 * Each case names the fault it stands for. */
import { test, expect } from '@playwright/test';

const PHONE = { width: 390, height: 844 };
const SRC = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Loom.jpg/500px-Loom.jpg';
const PAGE = 'https://commons.wikimedia.org/wiki/File:Loom.jpg';
const PHOTO = { src: SRC, by: 'Jane Doe', lic: 'CC BY 4.0', page: PAGE };
/* a one-pixel PNG, for every image Commons would serve */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(async ({ page }) => {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(String(e)));
  await page.route(/https:\/\/(upload|thumb)\.wikimedia\.org\/.*/, r => r.fulfill({ body: PIXEL, contentType: 'image/png' }));
  await page.setViewportSize(PHONE);
});
test.afterEach(async ({ page }) => {
  expect((page.__errors || []).filter(e => !/supabase/i.test(e)), 'the page threw').toEqual([]);
});

async function stock(page) {
  await page.goto('/index.local.html');
  await expect(page.locator('#packs button').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await expect(page.locator('.card').first()).toBeVisible({ timeout: 15000 });
}

/* Two cards given pictures the way the column holds them: a photograph, a drawing. */
async function pictured(page, photo = PHOTO) {
  return page.evaluate(async ({ photo }) => {
    const [a, b] = W.filter(x => x.d).slice(0, 2);
    a.i = JSON.stringify(photo);
    b.i = 'data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'><circle cx='5' cy='5' r='4'/></svg>");
    render();
    return [a.w, b.w];
  }, { photo });
}
const card = (page, w) => page.locator(`.card[data-w="${w}"]`);

test.describe('a card\'s picture', () => {
  /* Faults: the picture showing at rest, before the reader has tried to recall the meaning;
     a photograph with no credit, which its licence asks for; and the credit linking
     anywhere but the file's own page. */
  test('shows only when the card is opened, a photograph with its credit', async ({ page }) => {
    await stock(page);
    const [photo, drawing] = await pictured(page);
    await expect(card(page, photo).locator('.pic')).toBeHidden();
    await card(page, photo).locator('.word').click();
    const fig = card(page, photo).locator('.pic');
    await expect(fig).toBeVisible();
    await expect(fig.locator('img')).toHaveAttribute('src', SRC);
    await expect(fig.locator('figcaption')).toHaveText('Photo: Jane Doe · CC BY 4.0 · Wikimedia Commons');
    await expect(fig.locator('figcaption a')).toHaveAttribute('href', PAGE);

    /* a drawing takes the same place, and has no credit to give */
    await card(page, drawing).locator('.word').click();
    await expect(card(page, drawing).locator('.pic img')).toBeVisible();
    await expect(card(page, drawing).locator('.pic figcaption')).toHaveCount(0);
  });

  /* Fault: a picture laid over the card's words, as the faded corner drawing was, instead of
     taking its own room in the card. */
  test('sits between the meaning and the sentence, inside the card', async ({ page }) => {
    await stock(page);
    const [photo] = await pictured(page);
    await card(page, photo).locator('.word').click();
    const [def, pic, ex, c] = await Promise.all(['.def', '.pic', '.ex', ''].map(s =>
      (s ? card(page, photo).locator(s) : card(page, photo)).boundingBox()));
    expect(pic.y).toBeGreaterThanOrEqual(def.y + def.height);
    expect(ex.y).toBeGreaterThanOrEqual(pic.y + pic.height);
    expect(pic.x).toBeGreaterThanOrEqual(c.x);
    expect(pic.x + pic.width).toBeLessThanOrEqual(c.x + c.width);
  });

  /* Faults: a photograph from another host shown, so a stored row or a pasted reply could send
     the card's image request anywhere; and a credit link to anything but a Commons file page. */
  test('a photograph from anywhere but Commons is not shown, and a stray link is not made', async ({ page }) => {
    /* served, so the card cannot pass by the image failing to load and taking its figure away */
    await page.route('https://evil.example/**', r => r.fulfill({ body: PIXEL, contentType: 'image/png' }));
    await stock(page);
    const [photo] = await pictured(page, { ...PHOTO, src: 'https://evil.example/x.jpg' });
    await card(page, photo).locator('.word').click();
    await expect(card(page, photo).locator('.pic')).toHaveCount(0);

    const [again] = await pictured(page, { ...PHOTO, page: 'https://evil.example/' });
    await card(page, again).locator('.word').click();
    await expect(card(page, again).locator('.pic figcaption')).toHaveText('Photo: Jane Doe · CC BY 4.0 · Wikimedia Commons');
    await expect(card(page, again).locator('.pic figcaption a')).toHaveCount(0);
  });

  /* Fault: the pictures switch no longer reaching a picture that moved. */
  test('the pictures switch still hides it', async ({ page }) => {
    await stock(page);
    const [photo] = await pictured(page);
    await page.evaluate(() => document.body.classList.add('nopics'));
    await card(page, photo).locator('.word').click();
    await expect(card(page, photo).locator('.pic')).toBeHidden();
  });
});

test.describe('photographs for new words', () => {
  /* Lends the gateway: every word asked for is answered with a photograph, unless named in
     `none`. Records what was asked. */
  async function lend(page, none = []) {
    await page.evaluate(({ PHOTO, none }) => {
      window.__asked = [];
      testPicture = async (words) => {
        window.__asked.push(words.map(x => x.w));
        return words.map(x => ({ w: x.w, pic: none.includes(x.w) ? null : { ...PHOTO, by: 'by ' + x.w } }));
      };
    }, { PHOTO, none });
  }
  const reply = (words) => words.map(w => ({ w, f: null, p: 'noun', d: 'The meaning of ' + w + '.',
    e: 'A sentence with *' + w + '* in it.', a: 'كلمة', n: null }));

  /* Faults: no photograph sought after a merge; one sought for a word that already has a
     drawing (a scene, which stays); one put on a word that is not a thing; and a photograph
     that is on the card but not saved, so a reload loses it. */
  test('a merged word gets its photograph, saved, and a word with a drawing is not asked', async ({ page }) => {
    await stock(page);
    await lend(page, ['quiddity']);
    const arr = reply(['tankard', 'quiddity', 'quarrel']);
    arr[2].s = "<svg viewBox='0 0 10 10'><circle cx='5' cy='5' r='4'/></svg>";
    const res = await page.evaluate(async (arr) => mergeArray(arr), arr);
    expect(res.ok).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__asked)).toEqual([['tankard', 'quiddity']]);
    await card(page, 'tankard').locator('.word').click();
    await expect(card(page, 'tankard').locator('.pic figcaption')).toHaveText('Photo: by tankard · CC BY 4.0 · Wikimedia Commons');
    await expect(card(page, 'quiddity').locator('.pic')).toHaveCount(0);

    await page.reload();
    await expect(page.locator('.card').first()).toBeVisible({ timeout: 15000 });
    expect(await page.evaluate(() => picOf(W.find(x => x.w === 'tankard').i))).toMatchObject({ photo: true, by: 'by tankard' });
    expect(await page.evaluate(() => picOf(W.find(x => x.w === 'quarrel').i).photo)).toBeFalsy();
  });

  /* Fault: the photograph painted by rebuilding the book, which closes the card being read. */
  test('arrives on a card without closing the one that is open', async ({ page }) => {
    await stock(page);
    const open = await page.evaluate(() => W.find(x => x.d).w);
    await card(page, open).locator('.word').click();
    await page.evaluate(() => {
      testPicture = (words) => new Promise(ok => setTimeout(() => ok(words.map(x => ({ w: x.w, pic: {
        src: 'https://upload.wikimedia.org/wikipedia/commons/a/aa/T.jpg', by: 'J', lic: 'CC0',
        page: 'https://commons.wikimedia.org/wiki/File:T.jpg' } }))), 300));
    });
    await page.evaluate(async (arr) => mergeArray(arr), reply(['tankard']));
    await card(page, open).locator('.word').click();          // opened again after the merge
    await expect(card(page, 'tankard').locator('.pic')).toHaveCount(1);
    await expect(card(page, open)).toHaveClass(/open/);
  });

  /* Faults: the pass over existing words skipping words that have a drawing, which is what it
     is for; and asking again for words that already have a photograph. */
  test('the pass over existing words replaces drawings of things and asks no word twice', async ({ page }) => {
    await stock(page);
    const [photo, drawing] = await pictured(page);
    await lend(page);
    const n = await page.evaluate(async () => findPhotos(W.filter(x => x.d), true));
    const asked = (await page.evaluate(() => window.__asked)).flat();
    expect(asked).toContain(drawing);
    expect(asked).not.toContain(photo);
    expect(n).toBe(asked.length);
    expect(await page.evaluate((w) => picOf(W.find(x => x.w === w).i).by, drawing)).toBe('by ' + drawing);
  });

  /* Fault: a lookup with no gateway behind it — the local booklet has none, and nothing may
     be asked of anything. */
  test('without a gateway nothing is asked', async ({ page }) => {
    await stock(page);
    const r = await page.evaluate(async () => {
      let asked = false;
      const real = window.fetch;
      window.fetch = (...a) => { if (String(a[0]).includes('/picture')) asked = true; return real(...a); };
      await mergeArray([{ w: 'tankard', f: null, p: 'noun', d: 'A tall mug.', e: 'He raised his *tankard*.', a: 'كوب', n: null }]);
      await new Promise(ok => setTimeout(ok, 200));
      return { asked, on: photosOn() };
    });
    expect(r).toEqual({ asked: false, on: false });
  });
});
