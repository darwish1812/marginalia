// @ts-check
/* One press on Enrich: the list sent once, a wait that can be seen, and one word left out of what
 * comes back (December 2026). The gateway's reply is lent through testEnrich, and comes when the
 * test says. Each case names the fault it stands for. */
import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 812 };
const WORDS = ['omnipotent', 'dossier', 'kickback', 'tender', 'tribunal', 'bear the countenance'];
test.beforeEach(async ({ page }) => { page.__errors = []; page.on('pageerror', e => page.__errors.push(String(e))); });
test.afterEach(async ({ page }) => { expect(page.__errors.filter(e => !/supabase/i.test(e)), 'the page threw').toEqual([]); });

const card = (w, f = 1) => ({ w, f, p: 'noun', d: 'The meaning of ' + w + ', said shortly.', e: 'A sentence with *' + w + '* in it.', a: 'مجموعة وثائق عن شخص', n: null });
async function add(page, { size = PHONE, words = WORDS, auto = false } = {}) {
  await page.setViewportSize(size);
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  await page.evaluate(auto => {
    window.__sent = [];
    testEnrich = items => new Promise((ok, no) => { window.__sent.push(items); window.__ok = ok; window.__no = no; });
    GATEWAY = { enabled: true, auto_merge: auto, quota_used: 0, quota_limit: 500, resets: '1 January' };
    gatewayShow(); go('add');
  }, auto);
  await page.locator('#raw').fill(words.join('\n'));
}
const press = page => page.locator('#enrich').click();
const answer = (page, cards = WORDS.map(w => card(w))) => page.evaluate(c => window.__ok({ text: JSON.stringify(c) }), cards);
const sent = page => page.evaluate(() => window.__sent);
const out = (page, w) => page.getByRole('button', { name: 'Leave out ' + w, exact: true });
const back = (page, w) => page.getByRole('button', { name: 'Put back ' + w, exact: true });
const head = page => page.locator('#preview .pv-head').first();
const inBook = (page, w) => page.evaluate(w => W.some(x => x.w === w), w);
const onList = page => page.locator('.pv-row:visible .pv-w').allTextContents();

/* Fault, met by the administrator: fifteen words sent four times and charged as sixty. The button
   came back to life in the middle of the wait, because the settings were read again on returning to
   the window, or a key was typed; and the second answer threw away the list being read. */
test('a list is sent once', async ({ page }) => {
  await add(page);
  await expect(page.locator('#enrich')).toHaveText('Enrich 6 words');
  await page.evaluate(() => { const b = document.getElementById('enrich'); b.click(); b.click(); });
  await expect(page.locator('#enrich')).toBeHidden();
  await page.evaluate(() => gatewayShow());
  await expect(page.locator('#enrich'), 'back after the settings were read').toBeHidden();
  await page.locator('#raw').press('End');
  await page.locator('#raw').pressSequentially(' x');
  await expect(page.locator('#enrich'), 'back after a key').toBeHidden();
  await page.evaluate(() => document.getElementById('enrich').click());
  expect(await sent(page)).toEqual([WORDS]);
  await page.locator('#raw').fill('parapet');
  await answer(page);
  await expect(page.locator('#keep')).toHaveText('Keep these 6 words');
  await expect(page.locator('#enrich'), 'offered over a list still to be read').toBeHidden();
  await page.evaluate(() => { gatewayShow(); document.getElementById('enrich').click(); });
  await expect(page.locator('#enrich')).toBeHidden();
  expect((await sent(page)).length).toBe(1);
  expect(await page.evaluate(() => GATEWAY.quota_used), 'charged for what was typed, not what was sent').toBe(6);
});

/* Faults: 45 seconds with nothing on the screen but a faded button; Keep offered over nothing; and
   the sentence about it, and the one after Keep, written in a part of the page that is hidden. */
/* On a phone held sideways the wait opens below the screen, unless the page goes to it. */
for (const size of [{ width: 667, height: 375 }, PHONE, { width: 768, height: 1024 }, { width: 1280, height: 800 }])
  test(`the wait can be seen, and so can what came of it, at ${size.width}`, async ({ page }) => {
    await add(page, { size });
    /* pressed where a reader finds it, just above the bar; the harness would move the page first */
    await page.evaluate(() => {
      const b = document.getElementById('enrich');
      window.scrollTo(0, 0); window.scrollBy(0, Math.max(0, b.getBoundingClientRect().bottom - innerHeight + 75));
      b.click();
    });
    const wait = page.locator('.wt');
    await expect(wait).toContainText('Writing your 6 words');
    await expect(wait).toContainText('This usually takes about 20 seconds');
    const clear = async l => {
      await expect(l).toBeInViewport({ ratio: 1 });
      await expect.poll(() => l.evaluate(n => { const r = n.getBoundingClientRect(), t = document.elementFromPoint(r.left + 4, r.bottom - 4); return n === t || n.contains(t); }), { message: 'behind something' }).toBe(true);
    };
    await clear(wait);
    await expect(page.locator('.pv-row.coming .pv-w')).toHaveText(WORDS);
    await expect(page.locator('#keep')).toBeHidden();
    await answer(page);
    await expect(wait).toHaveCount(0);
    await expect(page.locator('.pv-row.coming')).toHaveCount(0);
    await expect(page.locator('#keep')).toBeVisible();
    await page.locator('#keep').click();
    await expect(page.locator('#mergemsg')).toContainText('Merged 6 words.');
    await clear(page.locator('#mergemsg'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

/* Fault: a promise of so many seconds left standing long after they have passed. */
test('a wait that runs over says so', async ({ page }) => {
  await page.clock.install();
  await add(page, { words: ['dossier'] });
  await press(page);
  await expect(page.locator('.wt')).toContainText('Writing your word');
  await expect(page.locator('.wt')).toContainText('about 10 seconds');
  await page.clock.fastForward(15000);
  await expect(page.locator('.wt')).toContainText('Taking longer than usual');
  expect(await page.evaluate(() => [1, 3, 5, 15, 40].map(usualWait))).toEqual([10, 15, 20, 45, 115]);
});

/* Faults: a wait that goes on after the answer has failed; the reason said off the screen; and a
   reply that could not be read lost. */
test('what goes wrong ends the wait and is said in sight', async ({ page }) => {
  await add(page);
  await press(page);
  await page.evaluate(() => window.__no(Object.assign(new Error('x'), { soft: 'The gateway is off.' })));
  const msg = page.locator('#mergemsg');
  await expect(msg).toContainText('The gateway is off. The prompt above still works');
  await expect(msg).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#s2b')).toBeHidden();
  await expect(page.locator('#prompt'), 'no prompt to carry by hand').toContainText('omnipotent');
  expect(await page.evaluate(() => SENT)).toBe(null);

  await page.evaluate(() => gatewayShow());
  await press(page);
  await page.evaluate(() => window.__ok({ text: 'I am sorry, I cannot.' }));
  await expect(msg).toContainText('The reply is in the box in Step 3.');
  await expect(msg).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#incoming')).toHaveValue('I am sorry, I cannot.');
  await expect(page.locator('#s2b')).toBeHidden();
});

/* Faults: the next list, typed while waiting, with no button under it once the first was kept; or
   thrown out with it when words go in by themselves. A box nobody touched offers nothing. */
for (const auto of [false, true])
  test(`the next list can be typed while waiting${auto ? ', when words go in by themselves' : ''}`, async ({ page }) => {
    await add(page, { auto });
    await press(page);
    await page.locator('#raw').fill('parapet\nsextant');
    await answer(page);
    if (!auto) await page.locator('#keep').click();
    await expect(page.locator('#mergemsg')).toContainText('Merged 6 words.');
    await expect(page.locator('#s2b')).toBeHidden();
    await expect(page.locator('#raw')).toHaveValue('parapet\nsextant');
    await expect(page.locator('#enrich')).toHaveText('Enrich 2 words');
    await press(page);
    expect((await sent(page))[1]).toEqual(['parapet', 'sextant']);
  });
test('a box nobody touched offers nothing again', async ({ page }) => {
  await add(page);
  await press(page); await answer(page);
  await out(page, 'tender').click();
  await page.locator('#keep').click();
  await expect(page.locator('#s2b')).toBeHidden();
  await expect(page.locator('#enrich')).toBeHidden();
});
test('a list thrown away can be asked for again', async ({ page }) => {
  await add(page);
  await press(page); await answer(page);
  await page.locator('#discard').click();
  await expect(page.locator('#mergemsg')).toBeVisible();
  await expect(page.locator('#enrich')).toHaveText('Enrich 6 words');
});

/* Faults: all or nothing, when one word of a list is not wanted; a word left out and kept all the
   same; a count that still has it; put back at the end, or opening its row as it goes. */
test('one word can be left out, and put back', async ({ page }) => {
  await add(page);
  await press(page); await answer(page);
  await expect(page.locator('#keep')).toHaveText('Keep these 6 words');
  await expect(page.locator('.pv-gone')).toBeHidden();
  await out(page, 'dossier').click();
  await expect(page.locator('.pv-gone-row')).toContainText('dossier is left out');
  await expect(page.locator('#keep')).toHaveText('Keep these 5 words');
  await expect(head(page)).toContainText('5 words ready to keep');
  await expect(head(page)).toContainText('1 left out');
  expect(await onList(page)).toEqual(WORDS.filter(w => w !== 'dossier'));
  await expect(back(page, 'dossier'), 'the keyboard lost its place').toBeFocused();
  await expect(page.locator('.pv-row.open')).toHaveCount(0);
  await out(page, 'kickback').click();
  await back(page, 'dossier').click();
  expect(await onList(page)).toEqual(WORDS.filter(w => w !== 'kickback'));
  await expect(out(page, 'dossier')).toBeFocused();
  expect(await page.evaluate(() => PENDING.arr.map(x => x.w)), 'out of its place').toEqual(WORDS.filter(w => w !== 'kickback'));
  await page.locator('#keep').click();
  await expect(page.locator('#mergemsg')).toContainText('Merged 5 words.');
  expect([await inBook(page, 'dossier'), await inBook(page, 'kickback')]).toEqual([true, false]);
});
test('with every word left out there is nothing to keep', async ({ page }) => {
  await add(page, { words: ['dossier'] });
  await press(page); await answer(page, [card('dossier')]);
  await out(page, 'dossier').click();
  await expect(page.locator('#keep')).toHaveText('Nothing to keep');
  await expect(page.locator('#keep')).toBeDisabled();
  await back(page, 'dossier').click();
  await expect(page.locator('#keep')).toHaveText('Keep this word');
});

/* Faults: a word left out still counted among the unfiled, or filed in a new field; an empty field
   made for words that were all left out; and one put back into a field since undone. */
test('a word left out is out of the suggestion too', async ({ page }) => {
  const words = ['cyclone', 'basalt', 'estuary', 'squall', 'lichen'];
  await add(page, { words });
  await page.evaluate(() => { testHome = async b => ({ home: { name: 'Nature', note: '', words: b.words.map(x => x.w) }, fits: [] }); });
  await press(page); await answer(page, words.map(w => card(w, null)));
  await expect(page.locator('.sug-top')).toHaveText('Find a home for 5 unfiled words');
  await out(page, 'lichen').click();
  await expect(head(page)).toContainText('4 unfiled');
  await expect(page.locator('#home .sug')).toHaveCount(0);
  await back(page, 'lichen').click();
  await page.locator('.sug-top').click();
  await page.getByRole('button', { name: 'Make this field' }).click();
  await out(page, 'lichen').click();
  await expect(page.locator('#home')).toContainText('Nature is made when you keep these, with 4 words.');
  await page.locator('#home').getByRole('button', { name: 'Undo' }).click();
  await back(page, 'lichen').click();
  expect(await page.evaluate(() => PENDING.arr.map(x => x.f))).toEqual([null, null, null, null, null]);
  await page.getByRole('button', { name: 'Make this field' }).click();
  for (const w of words.slice(1)) await out(page, w).click();
  await page.evaluate(() => { const x = PENDING.arr[0]; x.f = 1; paintTag(x); paintUnfiled(); });
  await page.locator('#keep').click();
  await expect(page.locator('#mergemsg')).toContainText('Merged 1 word.');
  expect(await page.evaluate(() => FIELDS.some(f => f.name === 'Nature')), 'an empty field').toBe(false);
});

/* Fault: a picture found late put on the word in the booklet that the reader had just left out. */
test('a late picture does not land on a word left out', async ({ page }) => {
  await add(page, { words: ['tender'] });
  await page.evaluate(async cards => {
    await mergeArray([{ ...cards[0] }]);
    const pic = { src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Loom.jpg/500px-Loom.jpg', by: 'A', lic: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:Loom.jpg' };
    testPicture = ws => new Promise(ok => { window.__pics = () => ok(ws.map(x => ({ w: x.w, pic }))); });
    showPreview(cards, 0);
  }, [card('dossier'), card('tender')]);
  await out(page, 'dossier').click();
  await page.locator('#keep').click();
  await expect(page.locator('#s2b')).toBeHidden();
  await page.evaluate(() => window.__pics());
  await expect.poll(() => page.evaluate(() => !!W.find(x => x.w === 'tender').i)).toBe(true);
  expect(await page.evaluate(() => !!W.find(x => x.w === 'dossier').i)).toBe(false);
});

/* Faults: the cross on top of the Arabic, the tag or the word; too small for a finger; and a
   page that can be pushed sideways. */
for (const [width, pics] of [[320, true], [375, true], [375, false], [768, true], [1280, true]])
  test(`the cross has room, at ${width}${pics ? '' : ' with pictures off'}`, async ({ page }) => {
    await add(page, { size: { width, height: 800 } });
    await page.evaluate(pics => { testPicture = async ws => ws.map(x => ({ w: x.w, pic: null })); document.body.classList.toggle('nopics', !pics); }, pics);
    await press(page); await answer(page);
    await out(page, 'dossier').waitFor();
    const r = await page.evaluate(() => [...document.querySelectorAll('.pv-row')].map(row => {
      const x = row.querySelector('.pv-x').getBoundingClientRect(), i = row.querySelector('.pv-x svg').getBoundingClientRect(), hit = [];
      row.querySelectorAll('.pv-w,.pv-f,.pv-a,.pv-d').forEach(k => {
        const g = document.createRange(); g.selectNodeContents(k);
        for (const c of g.getClientRects()) if (Math.min(c.right, i.right) > Math.max(c.left, i.left) && Math.min(c.bottom, i.bottom) > Math.max(c.top, i.top)) hit.push(k.textContent);
      });
      return { hit, big: x.width >= 44 && x.height >= 44 };
    }));
    expect(r).toEqual(WORDS.map(() => ({ hit: [], big: true })));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await out(page, 'dossier').click();
    expect(await onList(page)).not.toContain('dossier');
  });
