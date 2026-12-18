// @ts-check
/* A home for the words that have none (December 2026): the line under the words that have come
 * back, which suggests a new field for the unfiled ones, and the ten fields that leave room for
 * it. The gateway's answer is lent through testHome. Each case names the fault it stands for. */
import { test, expect } from '@playwright/test';

const PHONE = { width: 390, height: 844 };
const NAME = 'Nature & Weather';
const WAITING = ['cyclone', 'basalt', 'estuary'];        // unfiled, already in the booklet

test.beforeEach(async ({ page }) => {
  page.__errors = [];
  page.on('pageerror', e => page.__errors.push(String(e)));
  await page.setViewportSize(PHONE);
});
test.afterEach(async ({ page }) => {
  expect((page.__errors || []).filter(e => !/supabase/i.test(e)), 'the page threw').toEqual([]);
});

const back = (w, more = {}) => ({ w, f: null, p: 'noun', d: 'The meaning of ' + w + '.', e: 'A sentence with *' + w + '* in it.', a: 'كلمة', n: null, ...more });
const BATCH = [back('squall'), back('varsity'), back('meddle', { f: 1 })];

async function stock(page) {
  await page.goto('/index.local.html');
  await expect(page.locator('#packs button').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await expect(page.locator('.card').first()).toBeVisible({ timeout: 15000 });
}
/* The gateway, lent, and answering only when told to. */
async function list(page, { waiting = WAITING, batch = BATCH } = {}) {
  await stock(page);
  await page.evaluate(async ({ words, batch }) => {
    await mergeArray(words);
    window.__asked = [];
    testHome = body => new Promise((ok, no) => { window.__asked.push(body); window.__ok = ok; window.__no = no; });
    openPanel(document.getElementById('panel'));
    showPreview(batch, 0);
  }, { words: waiting.map(w => back(w)), batch });
  await expect(page.locator('#s2b')).toBeVisible();
}
const line = page => page.locator('#home .sug');
const top = page => page.locator('#home .sug-top');
const asked = page => page.evaluate(() => window.__asked);
/* one in a spelling of the model's own, and one nobody sent */
const HOME = { home: { name: NAME, note: 'Storms, rivers and rock', words: ['cyclone', 'Basalt', 'estuary', 'squall', 'typhoon'] }, fits: [] };
async function suggest(page, answer = HOME) {
  await top(page).click();
  await expect.poll(() => asked(page).then(a => a.length)).toBeGreaterThan(0);
  await page.evaluate(a => window.__ok(a), answer);
}
const word = (page, w) => page.locator('#home .ws button', { hasText: new RegExp('^' + w + '$') });
const make = page => page.getByRole('button', { name: 'Make this field' });
const tag = (page, w) => page.locator('.pv-row').filter({ has: page.locator('.pv-w', { hasText: new RegExp('^' + w + '$') }) }).locator('.pv-f');
const fieldOf = (page, w) => page.evaluate(w => { const x = W.find(o => o.w === w); const f = x && FIELDS.find(f => f.id === x.f); return x ? (f ? f.name : null) : 'not there'; }, w);
const names = page => page.evaluate(() => FIELDS.map(f => f.name));
const keep = async page => { await page.locator('#keep').click(); await expect(page.locator('#s2b')).toBeHidden(); };
const said = page => page.locator('#mergemsg');

/* Faults: the model asked, and paid for, before anybody wanted it; the words already waiting in
   the booklet left out, which is most of the pile; the field made for words that were left out
   of it; and the words that were waiting still unfiled once it is made, or after a reload. */
test('five unfiled words get one quiet line, and what is accepted is made by Keep', async ({ page }) => {
  await list(page);
  await expect(top(page)).toHaveText('Find a home for 5 unfiled words');
  await expect(top(page)).toHaveAttribute('aria-expanded', 'false');
  expect(await asked(page)).toEqual([]);

  await top(page).click();
  await expect(line(page)).toContainText('Comparing them with your');
  const [body] = await asked(page);
  expect(body.words.map(x => x.w)).toEqual(['squall', 'varsity', 'estuary', 'basalt', 'cyclone']);
  expect(body.words[0].d).toBe('The meaning of squall.');
  expect(body.fields.length).toBe(await page.evaluate(() => FIELDS.length));
  expect(body.fields[0].words.length).toBeGreaterThan(0);
  await page.evaluate(a => window.__ok(a), HOME);

  await expect(top(page)).toHaveText('A new field for 4 words');
  await expect(line(page)).toContainText('Storms, rivers and rock');
  await expect(line(page)).toContainText('varsity stays unfiled.');
  await word(page, 'basalt').click();
  await expect(word(page, 'basalt')).toHaveAttribute('aria-pressed', 'false');
  await expect(line(page)).toContainText('varsity and basalt stay unfiled.');
  await page.getByLabel('Name').fill('Storm & Shore');
  const before = await names(page);
  await make(page).click();
  await expect(line(page)).toContainText('Storm & Shore is made when you keep these, with 3 words.');
  await expect(tag(page, 'squall')).toHaveText('Storm & Shore');
  expect(await names(page), 'not made yet').toEqual(before);

  await keep(page);
  await expect(said(page)).toContainText('Storm & Shore made, with 3 words.');
  const all = async () => [await names(page), await Promise.all(['squall', 'cyclone', 'estuary', 'basalt', 'varsity'].map(w => fieldOf(page, w)))];
  const want = [[...before, 'Storm & Shore'], ['Storm & Shore', 'Storm & Shore', 'Storm & Shore', null, null]];
  expect(await all()).toEqual(want);
  await expect(page.locator('#fldlist .fld-row').last()).toContainText('3 words');
  await page.reload();
  await expect(page.locator('.card').first()).toBeVisible({ timeout: 15000 });
  expect(await all()).toEqual(want);
});

/* Faults: a field nobody asked for, made because the suggestion was open when Keep was pressed;
   Keep saying nothing of it; Undo leaving words on a field that is not there, which then refuses
   the whole list; and a field left behind by a list that was thrown away. */
test('a suggestion not taken, undone or thrown away makes nothing', async ({ page }) => {
  await list(page);
  const before = await names(page);
  await suggest(page);
  await make(page).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(tag(page, 'squall')).toHaveText('Unfiled');
  await expect(top(page)).toHaveText('A new field for 4 words');
  await keep(page);
  await expect(said(page)).toContainText('The new field was not made.');
  expect(await names(page)).toEqual(before);
  expect(await fieldOf(page, 'squall')).toBe(null);
  expect(await fieldOf(page, 'cyclone')).toBe(null);

  await page.evaluate(b => showPreview(b, 0), [back('gale')]);
  await suggest(page, { ...HOME, home: { ...HOME.home, words: ['cyclone', 'basalt', 'gale'] } });
  await make(page).click();
  await page.locator('#discard').click();
  await expect(line(page)).toHaveCount(0);
  expect(await names(page)).toEqual(before);
  expect(await fieldOf(page, 'cyclone')).toBe(null);
});

/* Faults: words with nothing in common pushed into a field; the line nagging over two words; and
   a line that can only fail, where there is no gateway to ask. */
test('nothing in common says so, and few words or no gateway show no line', async ({ page }) => {
  await list(page);
  await suggest(page, { home: null, fits: [] });
  await expect(top(page)).toHaveText('No new field to suggest');
  await expect(line(page)).toContainText('These words do not share a subject, so they stay unfiled.');
  await tag(page, 'varsity').click();
  await page.locator('.card-menu [data-file="1"]').click();
  await page.locator('#discard').click();

  await page.evaluate(b => showPreview(b, 0), [back('gale')]);              // four with the three waiting
  await expect(line(page)).toHaveCount(0);
  await page.locator('#discard').click();
  await page.evaluate(b => { testHome = null; showPreview(b, 0); }, BATCH);
  await expect(line(page)).toHaveCount(0);
});

/* Faults: a pile larger than the gateway takes, refused whole at every press; the line promising
   more than is asked about; and the oldest of the pile asked about before what was just added. */
test('a large pile is asked about thirty at a time, the newest first', async ({ page }) => {
  const many = Array.from({ length: 31 }, (_, i) => 'pile' + 'abcdefghijklmnopqrstuvwxyzabcde'[i] + (i > 25 ? 'x' : ''));
  await list(page, { waiting: many });
  await expect(top(page)).toHaveText('Find a home for 30 of your 33 unfiled words');
  await top(page).click();
  const [body] = await asked(page);
  expect(body.words.map(x => x.w)).toEqual(['squall', 'varsity', ...many.slice(3).reverse()]);
});

/* Faults: a request that fails leaving the line turning for good; the reason for a spent
   allowance hidden behind "try again", which cannot help; and an answer that lands on the next
   list, about words that are not in it. */
test('no answer can be tried again, and a late one is dropped', async ({ page }) => {
  await list(page);
  await top(page).click();
  await page.evaluate(() => window.__no(new Error('HTTP 502')));
  await expect(line(page)).toContainText('No answer came back. Nothing has changed.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.evaluate(() => window.__no(Object.assign(new Error('HTTP 429'), { soft: 'You have used this month\'s allowance.' })));
  await expect(line(page)).toContainText('You have used this month\'s allowance.');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.locator('#discard').click();

  await page.evaluate(b => showPreview(b, 0), BATCH);
  await top(page).click();
  await page.evaluate(() => { window.__late = window.__ok; });
  await page.locator('#discard').click();
  await page.evaluate(b => showPreview(b, 0), BATCH);
  await page.evaluate(a => window.__late(a), HOME);
  await page.evaluate(() => new Promise(ok => setTimeout(ok, 50)));
  await page.evaluate(() => paintHome());                                   // as any change to the list does
  await expect(top(page)).toHaveText('Find a home for 5 unfiled words');
});

/* Faults: a word that fits a field offered nothing but a new one; the offer working for a word on
   the list and doing nothing for one already in the booklet; that one moved before Keep; and a
   word that came with the booklet going back, at the next visit, to where it was. */
test('a word that fits a field already there can be put in it', async ({ page }) => {
  await list(page);
  const [one, two] = await names(page);
  const came = await page.evaluate(async () => { const w = W.find(x => x.f === 1 && x.d).w; await fileWord(w, null); paintHome(); return w; });
  await suggest(page, { home: null, fits: [{ w: came, f: 2 }, { w: 'varsity', f: 1 }, { w: 'basalt', f: '2' }, { w: 'cyclone', f: 77 }, { w: 'nobody', f: 1 }] });
  const fit = w => page.locator('#home .fit', { hasText: w });
  await expect(page.locator('#home .fit')).toHaveCount(3);
  await fit(came).getByRole('button').click();
  await fit('varsity').getByRole('button').click();
  await expect(tag(page, 'varsity')).toHaveText(one);
  await expect(fit('varsity')).toHaveCount(0);
  await fit('basalt').getByRole('button').click();
  await expect(fit('basalt')).toContainText(`basalt goes into ${two} when you keep these.`);
  await fit('basalt').getByRole('button', { name: 'Undo' }).click();
  await fit('basalt').getByRole('button', { name: 'Put it there' }).click();
  expect(await fieldOf(page, 'basalt')).toBe(null);
  await keep(page);
  await expect(said(page)).toContainText('2 words filed.');
  await page.reload();
  await expect(page.locator('.card').first()).toBeVisible({ timeout: 15000 });
  expect(await fieldOf(page, 'basalt')).toBe(two);
  expect(await fieldOf(page, came)).toBe(two);
  expect(await fieldOf(page, 'varsity')).toBe(one);
});

/* Faults: "Nothing kept" over a new empty field; a second press of Keep making it twice; and a
   list that was kept offered again because the words already in the booklet would not move. */
test('a save that fails leaves no field behind, and can be tried again', async ({ page }) => {
  await list(page);
  const before = await names(page);
  await suggest(page);
  await make(page).click();
  await page.evaluate(() => { const real = store.addWords; store.addWords = async () => { store.addWords = real; throw new Error('no'); }; });
  await page.locator('#keep').click();
  await expect(page.locator('#previewmsg')).toContainText('Nothing kept');
  expect(await names(page)).toEqual(before);
  expect(await page.evaluate(() => localFields().map(f => f.name))).toEqual(before);
  await page.evaluate(() => { const real = store.setField; store.setField = async () => { store.setField = real; throw new Error('no'); }; });
  await keep(page);
  await expect(said(page)).toContainText('The words already in your booklet did not move');
  await expect(said(page)).toContainText(`${NAME} made, with 1 word.`);
  expect(await names(page)).toEqual([...before, NAME]);
  expect(await fieldOf(page, 'squall')).toBe(NAME);
});

/* Faults: a name already in use, which makes two fields nobody can tell apart; a field made by
   hand while the suggestion waits taking its id and its ink, so that one is written over the
   other; and the new field missing from the tag's own menu. */
test('the new field keeps its own name, id and ink until it is made', async ({ page }) => {
  await list(page);
  const [one] = await names(page);
  await suggest(page);
  await page.getByLabel('Name').fill(one.toUpperCase());
  await expect(line(page)).toContainText('You already have a field called that.');
  await expect(make(page)).toBeDisabled();
  await page.getByLabel('Name').fill('  ');
  await expect(make(page)).toBeDisabled();
  await page.getByLabel('Name').fill(NAME);
  await make(page).click();
  await tag(page, 'varsity').click();
  await page.locator('.card-menu .cm-item', { hasText: NAME }).click();
  await expect(line(page)).toContainText('with 5 words');

  await page.evaluate(() => openPanel(document.getElementById('fields')));
  await page.locator('#fldadd').click();
  await page.locator('.fld-row.editing input').first().fill('By hand');
  await page.locator('[data-save]').click();
  await page.evaluate(() => openPanel(document.getElementById('panel')));
  await keep(page);
  const fields = await page.evaluate(() => FIELDS.map(f => ({ ...f })));
  expect(fields.map(f => f.name)).toEqual(expect.arrayContaining(['By hand', NAME]));
  expect(new Set(fields.map(f => f.id)).size).toBe(fields.length);
  expect(new Set(fields.map(f => f.ink)).size).toBe(fields.length);
});

/* Faults: the cap left at eight; a ninth field with no ink of its own; the line offering an
   eleventh; and Settings letting one be added. */
test('ten fields, each with its own ink, and no line once they are used', async ({ page }) => {
  await list(page);
  await page.evaluate(async () => { while(FIELDS.length < 9) await addField({ id: nextFieldId(), name: 'Field ' + FIELDS.length, ink: freeInk(), note: '', sort: nextFieldId() }); paintHome(); });
  await suggest(page);
  await make(page).click();
  await keep(page);
  expect(await page.evaluate(() => [FIELDS.length, new Set(FIELDS.map(f => f.ink)).size])).toEqual([10, 10]);
  await page.evaluate(b => showPreview(b, 0), [back('aa'), back('bb'), back('cc'), back('dd'), back('ee')]);
  await expect(line(page)).toHaveCount(0);
  await page.evaluate(() => openPanel(document.getElementById('fields')));
  await expect(page.locator('#fldadd')).toBeDisabled();
  await expect(page.locator('#fldcount')).toHaveText(/All 10 used/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

/* Faults: on a phone, Keep and Discard behind the bar of destinations until the page was scrolled
   to its end; the Step 2 heading touching the button above it; and the opened suggestion running
   off the side, or opening underneath the Keep row. */
for (const [name, width, height] of [['phone', 375, 812], ['tablet', 768, 1024], ['laptop', 1280, 860]]) {
  test(`everything in reach on a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await list(page, { batch: [...BATCH, ...Array.from({ length: 9 }, (_, i) => back('word' + 'abcdefghi'[i], { f: 1 }))] });
    const gap = await page.evaluate(() => { document.getElementById('enrich').hidden = false; document.body.classList.remove('enrich-unknown'); document.body.classList.add('auto-enrich');
      return document.querySelector('#s2b .stepno').getBoundingClientRect().top - document.getElementById('enrich').getBoundingClientRect().bottom; });
    expect(gap).toBeGreaterThanOrEqual(20);
    /* the list's top under the thumb: the page is far from its end, where Keep used to hide */
    await page.evaluate(() => { const r = document.getElementById('preview').getBoundingClientRect(); window.scrollBy(0, r.top - innerHeight / 2); });
    const reach = () => page.evaluate(() => { const b = document.getElementById('keep'), r = b.getBoundingClientRect();
      return [r.top + 2, r.bottom - 2].every(y => document.elementFromPoint(r.left + r.width / 2, y) === b); });
    expect(await reach()).toBe(true);
    await suggest(page);
    await expect(make(page)).toBeVisible();
    expect(await reach()).toBe(true);
    const at = await page.evaluate(() => { const s = document.querySelector('.sug').getBoundingClientRect(), k = document.querySelector('#s2b > .row').getBoundingClientRect();
      return { under: s.bottom - k.top, above: s.top, side: document.documentElement.scrollWidth - innerWidth, out: [...document.querySelectorAll('.sug *')].some(e => e.getBoundingClientRect().right > s.right + 1) }; });
    expect(at.under).toBeLessThanOrEqual(0);
    expect(at.above).toBeGreaterThanOrEqual(0);
    expect(at.side).toBeLessThanOrEqual(0);
    expect(at.out).toBe(false);
  });
}
