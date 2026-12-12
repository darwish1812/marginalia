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
/* a 4×3 PNG, for every image Commons would serve: not square, so a picture shown at full
   width cannot pass for a 64px square thumbnail, as a one-pixel image did */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAADklEQVR4nGNoQAIMODkAXzYSAY5zHKsAAAAASUVORK5CYII=', 'base64');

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
     the picture opening at full size, which is what made opened cards up to 260px taller;
     a tap on it reaching the card and closing it; a photograph whose credit, which its
     licence asks for, never shows or links anywhere but the file's own page; and a control
     that only a mouse can use. */
  test('opens as a thumbnail, and a tap grows it with its credit and shrinks it again', async ({ page }) => {
    await stock(page);
    const [photo, drawing] = await pictured(page);
    const c = card(page, photo), fig = c.locator('.pic'), img = fig.locator('img'), grow = fig.locator('.pic-grow');
    await expect(fig).toBeHidden();
    await c.locator('.word').click();
    await expect(img).toHaveAttribute('src', SRC);
    expect((await img.boundingBox()).width).toBe(64);
    await expect(fig.locator('figcaption')).toBeHidden();

    await grow.click();
    await expect(c).toHaveClass(/open/);
    expect((await img.boundingBox()).width).toBeGreaterThan(250);
    await expect(fig.locator('figcaption')).toBeVisible();
    await expect(fig.locator('figcaption')).toHaveText('Photo: Jane Doe · CC BY 4.0 · Wikimedia Commons');
    await expect(fig.locator('figcaption a')).toHaveAttribute('href', PAGE);
    await expect(grow).toHaveAttribute('aria-expanded', 'true');
    await expect(grow).toHaveAttribute('aria-label', 'Show the picture smaller');

    await grow.focus();
    await page.keyboard.press('Enter');
    await expect(c).toHaveClass(/open/);
    expect((await img.boundingBox()).width).toBe(64);
    await expect(grow).toHaveAttribute('aria-label', 'Show the picture larger');

    /* A drawing takes the same place, whole rather than cropped, and has no credit to give.
       Fault: a drawing on a white tile, which looked stuck onto the card and changed colour
       when it grew; it is on the Arabic box's own tint, small and grown. */
    const dc = card(page, drawing), dimg = dc.locator('.pic img');
    await dc.locator('.word').click();
    await expect(dimg).toBeVisible();
    expect(await dimg.evaluate(e => getComputedStyle(e).objectFit)).toBe('contain');
    await expect(dc.locator('.pic figcaption')).toHaveCount(0);
    /* fault: a drawing fitted whole into 64px, where the alchemy flask was a speck */
    expect((await dimg.boundingBox()).width).toBeGreaterThan(80);
    const tint = await dc.locator('.ar').evaluate(e => getComputedStyle(e).backgroundColor);
    expect(await dimg.evaluate(e => getComputedStyle(e).backgroundColor)).toBe(tint);
    await dc.locator('.pic-grow').click();
    expect(await dimg.evaluate(e => getComputedStyle(e).backgroundColor)).toBe(tint);
  });

  /* Faults: the thumbnail on a line of its own, adding its height to the card instead of
     sitting in the Arabic's; a picture laid over the card's words, as the faded corner
     drawing was; the thumbnail on the right, where the Arabic box's gold rule ran between
     the gloss and its picture; a word with no Arabic leaving the thumbnail alone on its row; and a tall
     picture making the thumbnail taller than the box, so the edges no longer line up. */
  test('sits left of the Arabic, or of the meaning when there is none', async ({ page }) => {
    /* a tall picture, as the loom print is: left to its own shape it is taller than the box */
    await page.route(/https:\/\/(upload|thumb)\.wikimedia\.org\/.*/, r => r.fulfill({ body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAAICAIAAABcT7kVAAAADklEQVR4nGNoAAMGUikAoFYYAdZfJ+sAAAAASUVORK5CYII=', 'base64'), contentType: 'image/png' }));
    await stock(page);
    const [photo] = await pictured(page);
    const c = card(page, photo);
    await c.locator('.word').click();
    const box = (s) => c.locator(s).boundingBox();
    /* the image, not its figure: the figure stretches to the row whatever the image does */
    let [ar, pic, ex, whole] = await Promise.all(['.ar', '.pic img', '.ex', '.body'].map(box));
    /* both edges level with the Arabic box, whether the gloss runs to one line or two */
    expect(Math.abs(pic.y - ar.y)).toBeLessThan(1);
    expect(Math.abs(pic.y + pic.height - (ar.y + ar.height))).toBeLessThan(1);
    /* on the left: level with the meaning's left edge, the Arabic box after it */
    expect(pic.x + pic.width).toBeLessThanOrEqual(ar.x);
    expect(Math.abs(pic.x - whole.x)).toBeLessThan(1);
    expect(ex.y).toBeGreaterThanOrEqual(Math.max(ar.y + ar.height, pic.y + pic.height));

    await page.evaluate((w) => { const x = W.find(o => o.w === w); x.a = ''; render(); }, photo);
    await c.locator('.word').click();
    const [def, pic2] = await Promise.all(['.def', '.pic img'].map(box));
    expect(Math.abs(pic2.y - def.y)).toBeLessThan(1);
    expect(pic2.x + pic2.width).toBeLessThanOrEqual(def.x);
  });

  /* Faults: a closed card giving no sign that it holds a picture, so a reader could not tell
     which cards were worth opening for one; the sign on a card with no picture; the sign
     left on once the card is open, or once pictures are switched off, promising a picture
     that never comes; its outer half in any colour but the page's, where it reads as a smudge
     rather than a fold; a dark triangle on a printed white page; a sign only the eye gets; and
     pixels showing round the fold, as the reader saw. */
  test('a closed card with a picture has its corner turned down', async ({ page }) => {
    await stock(page);
    const [photo, drawing] = await pictured(page);
    const plain = await page.evaluate(() => W.filter(x => x.d && !x.i)[0].w);
    const corner = (w) => card(page, w).evaluate(e => {
      const a = getComputedStyle(e, '::after');
      return a.content === 'none' || a.display === 'none' ? null : { w: a.width, h: a.height, top: a.top, right: a.right, bg: a.backgroundImage, shadow: a.boxShadow, radius: a.borderBottomLeftRadius, corner: getComputedStyle(e).borderTopRightRadius };
    });
    const night = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    for (const w of [photo, drawing]) {
      const c = await corner(w);
      expect(c, `${w} has a turned corner`).toMatchObject({ w: '18px', h: '18px', top: '0px', right: '0px' });
      expect(c.bg.startsWith(`linear-gradient(225deg, ${night} 50%`), 'its outer half is the page').toBe(true);
      /* fault: a shadow and a rounded corner on the square the triangle is drawn in, which
         drew faint lines around the half that is meant to be empty page */
      expect(c.shadow).toBe('none');
      expect(c.radius).toBe('0px');
      /* and the card's own corner square under it: two soft edges on one curve left a hairline */
      expect(c.corner).toBe('0px');
    }
    expect(await corner(plain)).toBeNull();
    await expect(card(page, photo).locator('.pic-says')).toHaveText('With a picture.');
    await expect(card(page, plain).locator('.pic-says')).toHaveCount(0);

    await card(page, photo).locator('.word').click();
    await expect(card(page, photo)).toHaveClass(/open/);
    expect(await corner(photo)).toBeNull();
    await card(page, photo).locator('.word').click();
    expect(await corner(photo)).not.toBeNull();

    await page.emulateMedia({ media: 'print' });
    expect(await corner(drawing)).toBeNull();
    await page.emulateMedia({ media: 'screen' });

    await page.evaluate(() => document.body.classList.add('nopics'));
    expect(await corner(drawing)).toBeNull();
    await expect(card(page, drawing).locator('.pic-says')).toBeHidden();
  });

  /* Fault: a picture grown on one reading still full size the next time the card opens. */
  test('closing the card makes the picture a thumbnail again', async ({ page }) => {
    await stock(page);
    const [photo] = await pictured(page);
    const c = card(page, photo);
    await c.locator('.word').click();
    await c.locator('.pic-grow').click();
    await c.locator('.word').click();
    await expect(c).not.toHaveClass(/open/);
    await c.locator('.word').click();
    expect((await c.locator('.pic img').boundingBox()).width).toBe(64);
    await expect(c.locator('.pic-grow')).toHaveAttribute('aria-expanded', 'false');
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

  /* Faults: the pictures switch no longer reaching a picture that moved; and, with pictures
     off, the Arabic still leaving room beside it for a thumbnail that is not there. */
  test('the pictures switch hides it, and leaves no gap where it was', async ({ page }) => {
    await stock(page);
    const [photo] = await pictured(page);
    await page.evaluate(() => document.body.classList.add('nopics'));
    const c = card(page, photo);
    await c.locator('.word').click();
    await expect(c.locator('.pic')).toBeHidden();
    const [ar, body] = await Promise.all(['.ar', '.body'].map(s => c.locator(s).boundingBox()));
    expect(ar.width).toBeGreaterThan(body.width - 2);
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
