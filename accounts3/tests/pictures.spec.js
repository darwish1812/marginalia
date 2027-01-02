// @ts-check
/* Photographs on cards (December 2026): a photograph from Wikimedia Commons, or a drawing,
 * shown inside the card once it is opened, and photographs found for new words through the
 * gateway. The gateway's answer is lent through testPicture, as the spoken test lends its
 * transport, and Commons itself is answered by a route, so nothing here reaches the network.
 * Each case names the fault it stands for. */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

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

/* The list that came back, before it is kept (December 2026). The search for photographs ran
 * only after Keep and reported nothing, so a reader kept words without knowing which had a
 * picture; and a word filed wrongly could only be put right afterwards, on its card. */
test.describe('before a word is kept', () => {
  const back = (w, more = {}) => ({ w, f: null, p: 'noun', d: 'The meaning of ' + w + '.',
    e: 'A sentence with *' + w + '* in it.', a: 'كلمة', n: null, ...more });
  const DRAWING = "<svg viewBox='0 0 10 10'><circle cx='5' cy='5' r='4'/></svg>";

  /* The gateway, lent, and answering only when told to: `answer()` finds a photograph for every
     word but those in `none`; `fail()` is a lookup that did not go through. */
  async function list(page, words, none = []) {
    await stock(page);
    await page.evaluate(({ PHOTO, none }) => {
      window.__asked = []; window.__wait = [];
      testPicture = (words) => new Promise(ok => {
        window.__asked.push(words.map(x => x.w));
        window.__wait.push({ answer: () => ok(words.map(x => ({ w: x.w, q: none.includes(x.w) ? null : 'plain ' + x.w, pic: none.includes(x.w) ? null : { ...PHOTO, by: 'by ' + x.w } }))),
                             fail: () => ok(null) });
      });
    }, { PHOTO, none });
    await page.evaluate(() => openPanel(document.getElementById('panel')));
    /* The panel glides to the list, and a menu closes on any scroll, as it should. Jumped
       instead, and the frame after waited for, so nothing here is pressed or measured mid-glide. */
    await page.evaluate(() => { const real = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (o) { real.call(this, { ...o, behavior: 'instant' }); }; });
    await page.evaluate(async (arr) => { showPreview(arr, 0);
      await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))); }, words);
    await expect(page.locator('#s2b')).toBeVisible();
  }
  const answer = (page, how = 'answer') => page.evaluate((how) => window.__wait.shift()[how](), how);
  const asked = (page) => page.evaluate(() => window.__asked);
  const row = (page, w) => page.locator('.pv-row').filter({ has: page.locator('.pv-w', { hasText: new RegExp('^' + w + '$') }) });
  const saved = (page, w) => page.evaluate((w) => { const x = W.find(o => o.w === w); return x && { f: x.f, pic: picOf(x.i) }; }, w);

  /* Faults: no sign of whether a picture was found; "none found" looking the same as "still
     looking"; the same words searched for, and paid for, again once they are kept; and a
     photograph shown here that never reaches the saved word. */
  test('each word says whether it has a picture, and Keep saves it without asking again', async ({ page }) => {
    await list(page, [back('tankard'), back('quiddity')], ['quiddity']);
    await expect(page.locator('.pv-pics')).toHaveText('Looking for pictures');
    await expect(row(page, 'tankard').locator('.pv-slot')).toHaveAttribute('aria-label', 'Looking for a picture');
    await expect(row(page, 'quiddity').locator('.pv-slot')).not.toHaveText('No picture');
    await answer(page);
    await expect(row(page, 'tankard').locator('.pv-slot img')).toHaveAttribute('src', SRC);
    await expect(row(page, 'quiddity').locator('.pv-slot')).toHaveText('No picture');
    await expect(page.locator('.pv-pics')).toHaveText('1 picture');

    await row(page, 'tankard').locator('.pv-slot').click();
    await expect(row(page, 'tankard').locator('figcaption')).toHaveText('Photo: by tankard · CC BY 4.0 · Wikimedia Commons');
    /* fault: a press on the picture also unfolding the row under it */
    await expect(row(page, 'tankard')).not.toHaveClass(/open/);

    await page.locator('#keep').click();
    await expect(page.locator('#mergemsg')).toContainText('1 photograph kept.');
    expect((await saved(page, 'tankard')).pic).toMatchObject({ photo: true, by: 'by tankard' });
    expect((await saved(page, 'quiddity')).pic).toBeNull();
    expect(await asked(page)).toEqual([['tankard', 'quiddity']]);
    await page.reload();
    await expect(page.locator('.card').first()).toBeVisible({ timeout: 15000 });
    expect((await saved(page, 'tankard')).pic).toMatchObject({ by: 'by tankard' });
  });

  /* Faults: Keep made to wait for the search; a search still out when Keep is pressed lost, or
     made a second time; and an answer arriving in the middle of the save falling between the
     two, on neither the list nor the card. */
  for (const during of [false, true]) {
    test(`words kept while the search is out get their pictures after${during ? ', even mid-save' : ''}`, async ({ page }) => {
      await list(page, [back('tankard')]);
      if (during) await page.evaluate(() => {
        const real = store.addWords;
        store.addWords = async (...a) => {
          window.__wait.shift().answer();
          await new Promise(ok => setTimeout(ok, 150));
          return real.apply(store, a);
        };
      });
      await page.locator('#keep').click();
      await expect(page.locator('#mergemsg')).toContainText('Pictures still being looked for will appear on the cards.');
      if (!during) {
        expect((await saved(page, 'tankard')).pic).toBeNull();
        await answer(page);
      }
      await expect.poll(async () => (await saved(page, 'tankard')).pic).toMatchObject({ by: 'by tankard' });
      await expect(card(page, 'tankard').locator('.pic')).toHaveCount(1);
      expect(await asked(page)).toEqual([['tankard']]);
    });
  }

  /* Faults: a picture left out and kept anyway; looked for again after Keep, which brings it
     back; a word enriched again getting back the picture just refused; and no way to change
     one's mind. */
  test('a picture left out stays out', async ({ page }) => {
    await list(page, [back('tankard'), back('loom', { s: DRAWING }), back('ewer')]);
    await answer(page);
    for (const w of ['tankard', 'loom', 'ewer']) {
      await row(page, w).locator('.pv-slot').click();
      await row(page, w).getByRole('button', { name: 'Leave it out' }).click();
      await expect(row(page, w).locator('.pv-slot')).toHaveText('Left out');
    }
    await expect(page.locator('.pv-pics')).toHaveText('No pictures');
    await row(page, 'ewer').locator('.pv-slot').click();
    await row(page, 'ewer').getByRole('button', { name: 'Use it' }).click();
    await expect(page.locator('.pv-pics')).toHaveText('1 picture');
    await page.locator('#keep').click();
    await expect(page.locator('#s2b')).toBeHidden();
    expect((await saved(page, 'tankard')).pic).toBeNull();
    expect((await saved(page, 'loom')).pic).toBeNull();
    expect((await saved(page, 'ewer')).pic).toMatchObject({ by: 'by ewer' });
    expect(await asked(page)).toEqual([['tankard', 'ewer']]);

    /* asked for again: the picture it has is shown, and can be refused */
    await page.evaluate((arr) => showPreview(arr, 0), [back('ewer')]);
    await expect(row(page, 'ewer').locator('.pv-slot img')).toHaveCount(1);
    await row(page, 'ewer').locator('.pv-slot').click();
    await row(page, 'ewer').getByRole('button', { name: 'Leave it out' }).click();
    await page.locator('#keep').click();
    await expect(page.locator('#s2b')).toBeHidden();
    expect((await saved(page, 'ewer')).pic).toBeNull();
    expect((await asked(page)).length).toBe(1);
  });

  /* Faults: a search that did not go through reading as "No picture", which is an answer; and
     a second try asking again about the words that were already answered. */
  test('a search that fails says so, and can be tried again', async ({ page }) => {
    const many = Array.from({ length: 21 }, (_, i) => back('word' + 'abcdefghijklmnopqrstu'[i]));
    await list(page, many, ['worda']);          // an answer of "none" is an answer too
    await answer(page);
    await expect.poll(async () => (await asked(page)).length).toBe(2);
    await answer(page, 'fail');
    await expect(page.locator('.pv-pics')).toContainText('19 pictures, the rest did not arrive');
    await expect(row(page, 'wordu').locator('.pv-slot')).toHaveText('No picture yet');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(async () => (await asked(page)).at(-1)).toEqual(['wordu']);
    await answer(page);
    await expect(page.locator('.pv-pics')).toHaveText('20 pictures');
  });

  /* Faults: a list thrown away still being searched for, twenty words at a time, and its
     answer landing on the list that replaced it. */
  test('a list thrown away is not searched for any further', async ({ page }) => {
    await list(page, Array.from({ length: 21 }, (_, i) => back('word' + 'abcdefghijklmnopqrstu'[i])));
    await page.locator('#discard').click();
    await page.evaluate((arr) => showPreview(arr, 0), [back('worda')]);
    await answer(page);
    await page.evaluate(() => new Promise(ok => setTimeout(ok, 50)));
    expect((await asked(page)).map(a => a.length)).toEqual([20, 1]);
    await expect(row(page, 'worda').locator('.pv-slot')).toHaveClass(/looking/);
  });

  /* Faults: a wrong field that can only be put right after Keep; the choice shown and not
     saved; the count of unfiled words left behind; a press on the tag unfolding the row; the
     menu off the edge of a phone; and the field it is already in offered as a change. */
  test('the tag changes where a word is filed, before it is kept', async ({ page }) => {
    await list(page, [back('tankard'), back('quiddity')]);
    const [one, two] = await page.evaluate(() => FIELDS.slice(0, 2).map(f => ({ id: f.id, name: f.name })));
    const tag = row(page, 'tankard').locator('.pv-f');
    await expect(page.locator('.pv-unfiled')).toHaveText('2 unfiled');
    const menu = page.locator('.card-menu');
    /* the longer word: its tag stands far enough right for the menu to run off the edge */
    await row(page, 'quiddity').locator('.pv-f').click();
    const box = await menu.boundingBox();
    await row(page, 'quiddity').locator('.pv-f').click();
    await tag.click();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    await expect(row(page, 'tankard')).not.toHaveClass(/open/);
    await menu.locator(`[data-file="${one.id}"]`).click();
    await expect(menu).toHaveCount(0);
    await expect(tag).toHaveText(one.name);
    await expect(tag).toBeFocused();
    await expect(page.locator('.pv-unfiled')).toHaveText('1 unfiled');

    await tag.click();
    await expect(menu.locator(`[data-file="${one.id}"]`)).toHaveCount(0);
    await tag.click();
    await expect(menu, 'a second press closes it').toHaveCount(0);
    await tag.click();
    await menu.getByText('Leave it unfiled').click();
    await expect(page.locator('.pv-unfiled')).toHaveText('2 unfiled');
    for (const w of ['tankard', 'quiddity']) {
      /* Filing the first wraps its tag and sends the second behind the Keep bar. The harness
         would scroll to it as it pressed, and a menu closes on any scroll: scrolled to first. */
      await row(page, w).evaluate(r => { r.scrollIntoView({ block: 'center' }); return new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))); });
      await row(page, w).locator('.pv-f').click();
      await menu.locator(`[data-file="${two.id}"]`).click();
    }
    await expect(page.locator('.pv-unfiled')).toBeHidden();
    await page.locator('#keep').click();
    await expect(page.locator('#s2b')).toBeHidden();
    expect((await saved(page, 'tankard')).f).toBe(two.id);
  });

  /* Fault: room for the menu measured to the bottom of the screen, so wherever the tag stood low
     the last choices lay under the bar of destinations, and a press on one of them went there. */
  test('no choice of field lies under the bar at the bottom', async ({ page }) => {
    await list(page, [back('tankard'), back('quiddity')]);
    const tag = row(page, 'tankard').locator('.pv-f'), menu = page.locator('.card-menu');
    for (let pad = 0; pad <= 320; pad += 40) {
      await page.evaluate(async pad => { document.getElementById('preview').style.paddingTop = pad + 'px'; await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))); }, pad);
      const seen = await tag.evaluate(t => { const b = t.getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === t; });
      if (!seen) continue;
      await tag.evaluate(t => t.click());
      const end = await menu.evaluate(m => { const b = m.getBoundingClientRect(); return b.bottom - document.querySelector('.dests').getBoundingClientRect().top; });
      expect(end, `with the tag ${pad}px lower`).toBeLessThanOrEqual(0);
      await tag.evaluate(t => t.click());
    }
  });

  /* Faults: merging strips a word of the spelling it was typed in, and leaving a picture out
     strips the picture; done to the list itself, a save that failed and was tried again
     recorded no misspelling, and "Use it" brought back a picture that was then not saved. */
  test('a save that fails leaves the list as it was', async ({ page }) => {
    await list(page, [back('loom', { s: DRAWING, x: 'loome' })]);
    await row(page, 'loom').locator('.pv-slot').click();
    await row(page, 'loom').getByRole('button', { name: 'Leave it out' }).click();
    await page.evaluate(() => { const real = store.addWords; store.addWords = async () => { store.addWords = real; throw new Error('no'); }; });
    await page.locator('#keep').click();
    await expect(page.locator('#previewmsg')).toContainText('Nothing kept');
    await row(page, 'loom').locator('.pv-slot').click();
    await row(page, 'loom').getByRole('button', { name: 'Use it' }).click();
    await page.locator('#keep').click();
    await expect(page.locator('#s2b')).toBeHidden();
    expect((await saved(page, 'loom')).pic?.src).toContain('data:image/svg+xml');
    expect(await page.evaluate(() => CORRECTIONS.some(c => c.wrong === 'loome' && c.right === 'loom'))).toBe(true);
  });

  /* Faults: on a phone, the meaning squeezed into what the picture left, which made the list
     30% taller; anything running off the side; a drawing's dark ink on the dark panel; and the
     column still standing with pictures switched off, or where nothing could ever fill it. */
  test('the picture takes no room from the meaning on a phone, and none when there are none', async ({ page }) => {
    await list(page, [back('tankard'), back('loom', { s: DRAWING })]);
    await answer(page);
    const at = (w, s) => row(page, w).locator(s).boundingBox();
    const [slot, def] = [await at('tankard', '.pv-slot'), await at('tankard', '.pv-d')];
    expect(slot.width).toBe(56);
    expect(Math.abs(def.x - slot.x)).toBeLessThan(1);
    expect(def.y).toBeGreaterThanOrEqual(slot.y + slot.height);
    expect(await page.locator('.pv').evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);
    expect(await row(page, 'loom').locator('.pv-slot').evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(241, 239, 233)');

    await page.setViewportSize({ width: 1280, height: 860 });
    const [slot2, def2] = [await at('tankard', '.pv-slot'), await at('tankard', '.pv-d')];
    expect(def2.x).toBeGreaterThanOrEqual(slot2.x + slot2.width);

    for (const size of [{ width: 1280, height: 860 }, PHONE]) {
      await page.setViewportSize(size);
      await page.evaluate(() => document.body.classList.add('nopics'));
      await expect(row(page, 'tankard').locator('.pv-slot')).toBeHidden();
      await expect(page.locator('.pv-pics')).toBeHidden();
      const [top, r] = [await at('tankard', '.pv-top'), await row(page, 'tankard').boundingBox()];
      expect(top.width, 'the words have the whole row but for the cross').toBeGreaterThan(r.width - 66);
      await page.evaluate(() => document.body.classList.remove('nopics'));
    }
    await page.evaluate((arr) => { testPicture = null; clearPreview(); showPreview(arr, 0); }, [back('tankard')]);
    await expect(page.locator('.pv-slot, .pv-pics')).toHaveCount(0);
  });

  /* Commons, lent: what a search finds, by title, each served from its own address. `hold` is a
     name whose image is not sent until `release()`. */
  const at = (name) => 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/bb/' + name + '/500px-' + name;
  async function commons(page, names, hold) {
    const said = { searches: [], release: () => {}, reply: null };
    const held = new Promise(ok => { said.release = ok; });
    await page.route(/commons\.wikimedia\.org\/w\/api\.php/, r => {
      said.searches.push(new URL(r.request().url()).searchParams.get('gsrsearch'));
      if (said.reply) return said.reply(r);
      const pages = Object.fromEntries(names.map((n, i) => [100 - i, { index: i + 1, title: 'File:' + n,
        imageinfo: [{ thumburl: (n.startsWith('http') ? n : at(n)) + '?utm_source=x', descriptionurl: 'https://commons.wikimedia.org/wiki/File:' + n,
          extmetadata: { Artist: { value: '<a href="//x">Ann <b>Lee</b></a>' }, LicenseShortName: { value: 'CC0' } } }] }]));
      return r.fulfill({ json: { query: { pages } }, headers: { 'access-control-allow-origin': '*' } });
    });
    if (hold) await page.route(u => u.href === at(hold), async r => { await held; await r.fulfill({ body: PIXEL, contentType: 'image/png' }); });
    return said;
  }
  /* The gateway's two answers, lent: what to search for, then the photograph it picks. The search
     between them is the booklet's own. */
  async function gateway(page, words) {
    await page.evaluate((arr) => {
      window.__asked = [];
      testPicture = null; photosOn = () => true;
      pictureCall = async (ws) => {
        __asked.push(ws);
        return ws.some(x => x.found) ? ws.map(x => ({ w: x.w, pic: x.found[1] || null }))
                                     : ws.map(x => ({ w: x.w, q: x.w === 'nuance' ? null : 'plain ' + x.w, pic: null }));
      };
      clearPreview(); showPreview(arr, 0);
    }, words);
  }
  const looked = (page) => expect(page.locator('.pv-pics')).not.toContainText('Looking', { timeout: 5000 });

  /* Faults: the search left to the gateway, which Commons turns away, so that no word was given a
     photograph for a week; the picture the model picked not being the one shown; every result sent
     on to be looked at, and paid for; and a word nothing should be searched for searched for. */
  test('the booklet searches, and the photograph the model picks is the one shown', async ({ page }) => {
    await list(page, []);
    const c = await commons(page, ['A.jpg', 'B.jpg', 'C.jpg', 'D.jpg']);
    await gateway(page, [back('tankard'), back('nuance')]);
    await looked(page);
    expect(await shown(page, 'tankard')).toBe(at('B.jpg'));
    expect(c.searches).toEqual(['plain tankard filetype:bitmap -filemime:gif']);
    const asked = await page.evaluate(() => __asked);
    expect(asked[1].map(x => [x.w, x.found.length])).toEqual([['tankard', 3]]);
    await expect(row(page, 'nuance').locator('.pv-slot img')).toHaveCount(0);
    await expect(page.locator('.pv-again')).toHaveCount(0);
  });

  /* Faults: Commons' "too busy", which it sends as a success, taken for "there is no photograph",
     with no way to ask again; and twenty words queued behind a search that is refusing them. */
  test('a search Commons turned away can be tried again, and is not "no picture"', async ({ page }) => {
    await list(page, []);
    const c = await commons(page, ['A.jpg', 'B.jpg']);
    c.reply = r => r.fulfill({ json: { error: { code: 'cirrussearch-too-busy-error' } }, headers: { 'access-control-allow-origin': '*' } });
    await gateway(page, [back('tankard'), back('ewer'), back('loom'), back('nuance')]);
    await looked(page);
    await expect(page.locator('.pv-pics')).toContainText('Pictures did not arrive');
    expect(c.searches.length, 'it stops after two refusals').toBe(2);
    c.reply = null;
    await page.locator('.pv-again').click();
    await looked(page);
    for (const w of ['tankard', 'ewer', 'loom']) expect(await shown(page, w)).toBe(at('B.jpg'));
    expect(await page.evaluate(() => __asked.filter(ws => ws.some(x => x.w === 'nuance')).length), 'a word already answered is not asked about again').toBe(1);
  });

  const next = (page, w) => row(page, w).locator('.pv-next');
  const press = async (page, w) => { await next(page, w).click(); await expect(next(page, w)).not.toHaveClass(/busy/); };
  const shown = (page, w) => row(page, w).locator('.pv-slot img').getAttribute('src');

  /* Faults: a picture the reader does not like with no way past it; a search for the bare word,
     where the gateway had found better ones to look by; every press searching again; a picture
     passed by that cannot be come back to; numbered copies of one picture, which look like a
     press that did nothing; an image from anywhere but Commons; an animation, at up to 13MB;
     and a choice that is shown and not saved, or is saved without its credit. */
  test('a press on the icon shows another picture, and the one showing is kept', async ({ page }) => {
    await list(page, [back('tankard')]);
    await expect(next(page, 'tankard'), 'nothing to press while it is being looked for').toHaveCount(0);
    await answer(page);
    const c = await commons(page, ['Mug one 1.jpg', 'Mug one 2.jpg', 'https://evil.example/x.jpg', 'Mug two.jpg'].map(n => n.replaceAll(' ', '_')));
    const seen = [];
    for (let i = 0; i < 4; i++) { await press(page, 'tankard'); seen.push(await shown(page, 'tankard')); }
    expect(seen).toEqual([at('Mug_one_1.jpg'), at('Mug_two.jpg'), SRC, at('Mug_one_1.jpg')]);
    expect(c.searches).toEqual(['plain tankard filetype:bitmap -filemime:gif']);
    await expect(row(page, 'tankard'), 'the icon is not the row').not.toHaveClass(/open/);
    await page.locator('#keep').click();
    await expect(page.locator('#mergemsg')).toContainText('1 photograph kept.');
    expect((await saved(page, 'tankard')).pic).toEqual({ src: at('Mug_one_1.jpg'), photo: true, by: 'Ann Lee', lic: 'CC0',
      page: 'https://commons.wikimedia.org/wiki/File:Mug_one_1.jpg' });
    expect((await asked(page)).length).toBe(1);
  });

  /* Faults: a drawing, which comes before a photograph, saved in place of the photograph the
     reader chose over it; a word with no picture that cannot be given one, or cannot be put
     back to none; and a word refused one here being searched for again after Keep. */
  test('a picture can be chosen over a drawing, or where there was none', async ({ page }) => {
    await list(page, [back('loom', { s: DRAWING }), back('quiddity'), back('ewer')], ['quiddity', 'ewer']);
    await answer(page);
    const c = await commons(page, ['Found.jpg']);
    for (const w of ['loom', 'quiddity', 'ewer']) { await press(page, w); expect(await shown(page, w)).toBe(at('Found.jpg')); }
    expect(c.searches.slice(1), 'no better words to search by').toEqual(['quiddity', 'ewer'].map(w => w + ' filetype:bitmap -filemime:gif'));
    await row(page, 'ewer').locator('.pv-slot').click();
    await press(page, 'ewer');
    await expect(row(page, 'ewer').locator('.pv-slot')).toHaveText('No picture');
    await expect(row(page, 'ewer').locator('.pv-big')).toHaveCount(0);
    await expect(page.locator('.pv-pics')).toHaveText('2 pictures');
    await page.locator('#keep').click();
    await expect(page.locator('#s2b')).toBeHidden();
    expect((await saved(page, 'loom')).pic.src).toBe(at('Found.jpg'));
    expect((await saved(page, 'quiddity')).pic.src).toBe(at('Found.jpg'));
    expect((await saved(page, 'ewer')).pic).toBeNull();
    expect((await asked(page)).length).toBe(1);
  });

  /* Faults: a word that came with a drawing searched for by the bare word — "pontiff" offered six
     playgrounds named after a Mr Pontiff; search words that are not plain words passed on to
     Commons, where a colon is an instruction; and those words left on the saved word. */
  test('beside a drawing, the icon searches by the words the reply gave', async ({ page }) => {
    await list(page, [back('pontiff', { s: DRAWING, q: 'pope portrait' }), back('lictor', { s: DRAWING, q: 'insource:x <b>' }),
                      back('quarrel', { s: DRAWING, q: null })]);
    const c = await commons(page, ['Found.jpg']);
    for (const w of ['pontiff', 'lictor', 'quarrel']) await press(page, w);
    expect(c.searches).toEqual(['pope portrait', 'lictor', 'quarrel'].map(q => q + ' filetype:bitmap -filemime:gif'));
    expect(await shown(page, 'pontiff')).toBe(at('Found.jpg'));
    await page.locator('#keep').click();
    await expect(page.locator('#s2b')).toBeHidden();
    expect(await page.evaluate(() => W.filter(x => 'q' in x).length)).toBe(0);
  });

  /* Fault: a tall picture cut to its middle, which for a portrait is the chest: the pope's head
     was gone from the small picture, in the list and on the card. The top quarter here is red. */
  test('a portrait made small keeps its head', async ({ page }) => {
    await page.route(u => u.href === SRC, r => r.fulfill({ contentType: 'image/svg+xml',
      body: "<svg xmlns='http://www.w3.org/2000/svg' width='100' height='200'><rect width='100' height='200' fill='#00f'/><rect width='100' height='50' fill='#f00'/></svg>" }));
    const red = async (img) => {
      await img.evaluate(i => i.decode());
      const png = (await img.screenshot({ timeout: 5000 })).toString('base64');
      return page.evaluate(async (png) => { const i = new Image(); i.src = 'data:image/png;base64,' + png; await i.decode();
        const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
        const g = c.getContext('2d'); g.drawImage(i, 0, 0);
        const d = g.getImageData(i.width >> 1, 0, 1, i.height).data; let n = 0;
        for (let k = 0; k < d.length; k += 4) if (d[k] > 200 && d[k + 2] < 60) n++;
        return n / i.height; }, png);
    };
    await list(page, [back('pontiff')]);
    await answer(page);
    expect(await red(row(page, 'pontiff').locator('.pv-slot img')), 'in the list').toBeGreaterThan(0.2);
    await page.locator('#keep').click();
    await expect(page.locator('#s2b')).toBeHidden();
    await page.reload();                                  // the panel is over the cards
    await card(page, 'pontiff').locator('.word').click();
    expect(await red(card(page, 'pontiff').locator('.pic img')), 'on the card').toBeGreaterThan(0.2);
  });

  /* Faults: the instructions the gateway loads and the ones Copy prompt gives drifting apart; and
     an example drawing the booklet itself would refuse, or one of bare outlines — which is what
     the model was shown, and what it drew. */
  test('the example drawings are ones the booklet would take, and both copies of the prompt agree', async ({ page }) => {
    await page.goto('/index.local.html');
    const { prompt, art } = await page.evaluate(() => {
      const all = DEFAULT_TEMPLATE.match(/<svg viewBox.*<\/svg>/g);
      return { prompt: DEFAULT_TEMPLATE, art: all.map(svg => ({ len: svg.length, filled: (svg.match(/fill='#/g) || []).length, ...artToSrc(svg) })) };
    });
    /* fault: one example alone, whose body the model gave to every word it drew */
    expect(art.length, 'more than one example').toBeGreaterThan(1);
    for (const a of art) {
      expect(a.why).toBeUndefined();
      expect(a.len).toBeLessThan(1800);
      expect(a.filled).toBeGreaterThan(1);
    }
    const sql = readFileSync('supabase/load-templates.sql', 'utf8').replaceAll('\r\n', '\n');
    expect(sql).toContain("template = '" + prompt.replaceAll("'", "''") + "',\n  propose_template");
  });

  /* Faults: a search that failed, was refused or found nothing looking like a press that did
     nothing; a refusal read as "none found", which is an answer; and a failure that cannot be
     tried again, or that takes away the picture there was. */
  test('a press that finds nothing says so, and can be tried again', async ({ page }) => {
    await list(page, [back('tankard'), back('quiddity')], ['quiddity']);
    await answer(page);
    const c = await commons(page, ['Found.jpg']), json = (body) => (r) => r.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } });
    const said = (w) => row(page, w).locator('.pv-cell');
    for (const reply of [(r) => r.abort(), json({ error: { code: 'ratelimited' } })]) {
      c.reply = reply;
      for (const w of ['tankard', 'quiddity']) { await press(page, w); await expect(said(w)).toHaveText('Try again'); }
      expect(await shown(page, 'tankard')).toBe(SRC);
    }
    c.reply = null;
    await press(page, 'tankard');
    await expect(said('tankard')).toHaveText('');
    expect(await shown(page, 'tankard')).toBe(at('Found.jpg'));
    c.reply = json({ batchcomplete: '' });
    await press(page, 'quiddity');
    await expect(said('quiddity')).toHaveText('None found');
  });

  /* Faults: the list jumping as the picture changes, because the place was empty until the new
     one arrived; the icon moving from under the finger, because pictures differ in shape; focus
     lost to a keyboard; and Keep pressed mid-search saving something other than what is showing. */
  test('nothing moves while a picture is changed, and Keep takes the one showing', async ({ page }) => {
    const words = ['tankard', 'ewer', 'loom', 'quill', 'anvil', 'flagon'];
    await list(page, words.map(w => back(w)));
    await answer(page);
    const c = await commons(page, ['One.jpg', 'Slow.jpg'], 'Slow.jpg');
    /* tall, where the one before it is wide */
    await page.route(u => u.href === at('One.jpg'), r => r.fulfill({ contentType: 'image/svg+xml',
      body: "<svg xmlns='http://www.w3.org/2000/svg' width='100' height='400'><rect width='100' height='400'/></svg>" }));
    await row(page, 'quill').locator('.pv-slot').click();
    /* to the middle: at the foot of the screen it is under the Keep row, and the press itself scrolls */
    await next(page, 'quill').evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const places = () => page.evaluate(() => { const l = document.querySelector('.pv'), b = document.querySelector('.pv-big .pv-next').getBoundingClientRect();
      return [l.scrollTop, l.scrollHeight, scrollY, b.x, b.y].map(Math.round).join(); });
    const before = await places();
    expect(await page.evaluate(() => document.querySelector('.pv').scrollTop), 'there is something to jump').toBeGreaterThan(0);
    await next(page, 'quill').focus();
    await page.keyboard.press('Enter');
    await expect(row(page, 'quill').locator('.pv-big img')).toHaveAttribute('src', at('One.jpg'));
    await expect(next(page, 'quill')).toBeFocused();
    await row(page, 'quill').locator('.pv-big img').evaluate(i => i.decode());
    expect(await places()).toBe(before);
    await next(page, 'quill').click();
    await expect(next(page, 'quill')).toHaveClass(/busy/);
    expect(await shown(page, 'quill'), 'the old one stays until the new one is here').toBe(at('One.jpg'));
    expect(await places()).toBe(before);
    await page.locator('#keep').click();
    await expect(page.locator('#s2b')).toBeHidden();
    c.release();
    await page.evaluate(() => new Promise(ok => setTimeout(ok, 100)));
    expect((await saved(page, 'quill')).pic.src).toBe(at('One.jpg'));
  });

  /* Faults: a large picture that only the small one closes; several rows open at once; the
     credit's link closing the picture instead of opening the page; and, when a row above closes,
     the one just pressed sliding out from under the finger. */
  test('a press on any row closes the picture that is open', async ({ page }) => {
    const words = ['tankard', 'ewer', 'loom', 'quill', 'anvil', 'flagon'];
    await list(page, words.map(w => back(w)));
    await answer(page);
    const open = () => page.evaluate(() => ['.pv-row.open', '.pv-row:has(.pv-big)'].map(s => [...document.querySelectorAll(s)].map(r => r.querySelector('.pv-w').textContent).join()).join('/'));
    const text = (w) => row(page, w).locator('.pv-d');
    await row(page, 'ewer').locator('.pv-slot').click();
    expect(await open()).toBe('/ewer');
    await text('tankard').click();
    expect(await open()).toBe('tankard/');
    await text('ewer').click();
    expect(await open(), 'one at a time').toBe('ewer/');
    await text('tankard').click();
    await row(page, 'tankard').locator('.pv-slot').click();
    expect(await open()).toBe('tankard/tankard');
    await text('tankard').click();
    expect(await open()).toBe('/');
    await row(page, 'ewer').locator('.pv-slot').click();
    await row(page, 'ewer').locator('figcaption a').evaluate(a => { a.addEventListener('click', e => e.preventDefault()); a.click(); });
    expect(await open()).toBe('/ewer');
    await row(page, 'ewer').locator('.pv-big img').click();
    expect(await open()).toBe('/');

    await row(page, 'tankard').locator('.pv-slot').click();
    await text('loom').scrollIntoViewIfNeeded();
    const was = (await text('loom').boundingBox()).y;
    await text('loom').click();
    expect(await open()).toBe('loom/');
    expect(Math.abs((await text('loom').boundingBox()).y - was)).toBeLessThan(2);
  });
});
