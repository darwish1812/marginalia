// @ts-check
/* Check again (January 2027): the ticked words that have gone longest without a test, and the
 * picker laid out round it. Ticked words were never asked again, so a word forgotten since was
 * found only by chance. */
import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 812 }, LAPTOP = { width: 1280, height: 800 };
const TODAY = '2027-01-20';

/* A booklet of `n` ticked words, w00 the longest untested, and two fields of its own: every word
   of the second is ticked. Days are put in as the app keeps them. */
async function booklet(page, { n = 30, left = 2, size = LAPTOP, days = true } = {}) {
  await page.clock.setFixedTime(new Date(TODAY + 'T10:00:00'));
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  await page.evaluate(([n, left, days]) => {
    const two = i => String(i).padStart(2, '0'), make = (w, f) => ({ w, f, p: 'noun', d: 'The meaning of ' + w + '.', e: 'A *' + w + '* here.', a: 'كلمة' });
    const [f, g] = FIELDS, old = Array.from({ length: n }, (_, i) => make('w' + two(i), i % 2 ? f.id : g.id));
    FIELDS = [f, g]; W = [...old, ...Array.from({ length: left }, (_, i) => make('new' + i, f.id))];
    done.clear(); old.forEach(x => done.add(x.w));
    /* written out of order, so that the order they are in cannot pass for a queue */
    localStorage.setItem('vocab-checked', JSON.stringify(days ? Object.fromEntries(old.map((x, i) => [x.w, '2026-12-' + two(i % 28 + 1)]).reverse()) : {}));
    W.reverse(); go('study');
  }, [n, left, days]);
}
const row = (page, k) => page.locator('#fc-row-' + k);
const deck = page => page.evaluate(() => fcDeck.map(x => x.w).sort());
const names = (a, b) => Array.from({ length: b - a }, (_, i) => 'w' + String(a + i).padStart(2, '0'));
const day = (page, w) => page.evaluate(w => checkAll()[w], w);
async function answer(page, knew) {
  const w = (await page.locator('#fc-card .fc-w').textContent()).trim();
  await page.locator('#fc-card').click();
  await page.locator(knew ? '#fc-k' : '#fc-a').click();
  return w;
}

/* Faults: any twenty dealt and not the oldest; a word not learned yet dealt; a word in Slipping
   dealt twice over; a word right not sent to the back; and one missed keeping its tick. */
test('the oldest twenty are dealt, and what is answered leaves the queue', async ({ page }) => {
  await booklet(page, { n: 27 });
  await page.evaluate(() => slipPut('w03', { since: '2027-01-02', right: 0, last: null }));
  await page.evaluate(() => fcPickScreen());
  await expect(row(page, 'check')).toHaveText(/Check again\s*20/);
  await row(page, 'check').locator('input').check();
  await expect(page.locator('#fc-go')).toHaveText('Start · 20 words');
  await page.locator('#fc-go').click();
  const due = names(0, 21).filter(w => w !== 'w03');
  expect(await deck(page)).toEqual(due);

  const right = await answer(page, true), wrong = await answer(page, false);
  expect([await day(page, right), await day(page, wrong)]).toEqual([TODAY, TODAY]);
  expect(await page.evaluate(([r, w]) => [done.has(r), !!slipOf(r), done.has(w), !!slipOf(w)], [right, wrong])).toEqual([true, false, false, true]);
  await page.evaluate(() => fcPickScreen());
  await page.locator('#fc-go').click();
  expect(await deck(page)).toEqual([...due.filter(w => w !== right && w !== wrong), 'w21', 'w22']);
});

/* Fault: with few words ticked, the same ones dealt again straight after they were right. */
test('a word tested today waits for another day', async ({ page }) => {
  await booklet(page, { n: 2 });
  await row(page, 'check').locator('input').check();
  await page.locator('#fc-go').click();
  await answer(page, true); await answer(page, true);
  await expect(page.locator('.fc-h')).toHaveText('That is the lot.');
  await page.locator('#fc-more').click();
  await expect(row(page, 'check')).toHaveClass(/off/);
  await expect(row(page, 'check').locator('b')).toHaveText('0');
  await page.clock.setFixedTime(new Date('2027-01-21T10:00:00'));
  await page.evaluate(() => fcPickScreen());
  await expect(row(page, 'check').locator('b')).toHaveText('2');
});

/* Fault: before any day is kept, the order left to chance. It is the day each word was added, and
   the words the booklet came with, which have none, are older than any. */
test('words never tested go by the day they were added', async ({ page }) => {
  await booklet(page, { n: 24, days: false });
  await page.evaluate(() => W.forEach(x => { const i = +x.w.slice(1); if (i > 3) x.t = `2026-${i < 14 ? 11 : 12}-${String(i).padStart(2, '0')}T09:00:00+00:00`; }));
  expect(await page.evaluate(() => checkWords().map(x => x.w))).toEqual(names(0, 20));
  await page.evaluate(() => { const s = checkDevice(); s.w10 = '2026-10-01'; localStorage.setItem('vocab-checked', JSON.stringify(s)); });
  expect((await page.evaluate(() => checkWords().map(x => x.w))).slice(0, 6)).toEqual(['w00', 'w01', 'w02', 'w03', 'w10', 'w04']);
});

/* Faults: an answer given anywhere else not counted, so that Check again asks a word spoken this
   morning; a word the spoken test never reached counted; and the spoken test, which asks eight,
   taking any eight of the twenty. */
test('the spoken test counts too, and takes the front of the queue', async ({ page }) => {
  await booklet(page);
  await page.evaluate(() => aloudRecord({ words: ['w05', 'w06', 'w07'].map(w => W.find(x => x.w === w)), marks: { w05: 'got', w06: 'missed' } }));
  expect([await day(page, 'w05'), await day(page, 'w06'), await day(page, 'w07')]).toEqual([TODAY, TODAY, '2026-12-08']);
  expect(await page.evaluate(() => { fcSel = new Set([CHECK_ID]); aloudStart(); const w = A.words.map(x => x.w).sort(); A = null; return w; }))
    .toEqual(['w00', 'w01', 'w02', 'w03', 'w04', 'w07', 'w28', 'w29']);
});

/* Faults, on an account, which the tests cannot sign in to, so its reading of the rows is called
   by itself: the days kept on this device lost when the column appears, or an older one put over
   a later; days carried up from a device that is offline; and the column taken for there when
   it is not, so that nothing is kept anywhere. */
test('the days move to the account, the later one standing', async ({ page }) => {
  await booklet(page, { n: 4 });
  const take = (rows, offline) => page.evaluate(([rows, offline]) => {
    localStorage.setItem('vocab-checked', JSON.stringify({ a: '2027-01-05', b: '2027-01-05', c: '2027-01-05', gone: '2027-01-05' }));
    const up = [], was = cloudStore.saveCheck; cloudStore.saveCheck = (w, d) => { up.push([w, d]); };
    cloudStore.takeChecks(rows, offline); cloudStore.saveCheck = was;
    return { col: cloudStore.checkCol, checks: cloudStore.checks, up, left: localStorage.getItem('vocab-checked') !== null };
  }, [rows, offline]);
  const rows = [{ w: 'a', checked: null }, { w: 'b', checked: '2027-01-01' }, { w: 'c', checked: '2027-01-09' }];
  expect(await take(rows, false)).toEqual({ col: true, checks: { b: '2027-01-01', c: '2027-01-09' }, up: [['a', '2027-01-05'], ['b', '2027-01-05']], left: false });
  expect(await take(rows, true)).toMatchObject({ up: [], left: true });
  expect(await take([{ w: 'a' }], false)).toEqual({ col: false, checks: {}, up: [], left: true });
});

/* Fault: All ticking the piles as well as the fields, so that one press was a round of 50; and
   None taking away a pile it does not stand over. */
test('All and None are for the fields', async ({ page }) => {
  await booklet(page);
  await page.locator('#fc-all').click();
  await expect(page.locator('#fc-go')).toHaveText('Start · 2 words');
  await expect(row(page, 'check').locator('input')).not.toBeChecked();
  await row(page, 'check').locator('input').check();
  await expect(page.locator('#fc-go')).toHaveText('Start · 22 words');
  await page.locator('#fc-none').click();
  await expect(page.locator('#fc-go')).toHaveText('Start · 20 words');
});

/* Faults: finished fields taking the first rows of a phone; a field that is only empty, or has
   none of the kind asked for, called finished; and the ticks lost by opening the line. */
test('finished fields fold into a line', async ({ page }) => {
  await booklet(page, { size: PHONE });
  const [f, g] = await page.evaluate(() => FIELDS.map(f => f.id)), tile = id => page.locator(`.fc-fields input[data-id="${id}"]`), line = page.locator('#fc-fin');
  await expect(line).toHaveText('1 field finished');
  await expect(tile(g)).toHaveCount(0);
  await tile(f).check();
  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await expect(line).toBeFocused();
  await expect(tile(g)).toBeDisabled();
  await expect(tile(f)).toBeChecked();
  await line.click();
  await page.locator('#fc-skip').uncheck();
  await expect(line, 'its words are wanted now').toHaveCount(0);
  await expect(tile(g)).toBeEnabled();
  await page.locator('#fc-skip').check();
  await page.evaluate(id => { W = W.filter(x => x.f !== id); fcPickScreen(); }, g);
  await expect(line, 'an empty field called finished').toHaveCount(0);
  await expect(tile(g)).toBeDisabled();
});

/* Fault: on a phone, the field the keyboard has reached left behind Start, out of sight. Each in
   turn, because the last is clear of it anyway once the page is at its end. */
test('every field can be brought clear of Start', async ({ page }) => {
  await booklet(page, { size: { width: 375, height: 667 } });
  await page.evaluate(() => { const [f] = FIELDS; FIELDS = Array.from({ length: 10 }, (_, i) => ({ ...f, id: i + 1, name: 'Field ' + i })); W = FIELDS.map(f => ({ w: 'x' + f.id, f: f.id, p: 'noun', d: 'A meaning of it.' })); fcPickScreen(); });
  await page.locator('#fc-skip').focus();
  for (let id = 1; id <= 10; id++) {
    await page.keyboard.press('Tab');
    const box = page.locator(`.fc-fields input[data-id="${id}"]`);
    await expect(box).toBeFocused();
    const clear = await box.evaluate(i => document.querySelector('.fc-foot').getBoundingClientRect().top - i.getBoundingClientRect().bottom);
    expect(clear, `field ${id} is behind Start`).toBeGreaterThanOrEqual(0);
  }
});
