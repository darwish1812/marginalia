/* How long the spoken test is: the count said with the opener, and a square a word in the bar's
 * place (December 2026). A reader asked: the test began at once, and they did not know how many
 * words there were or how long it would last.
 *
 * The voice and the judge are lent through testAloud, as in aloud.spec.js; the helpers below are
 * that file's, kept to the few these tests need.
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const PHONE = { width: 375, height: 812 };
const SMALL = { width: 320, height: 568 };

async function stock(page) {
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
}
async function lend(page, manner = 'warm', words) {
  await page.evaluate(([manner, words]) => {
    window.__said = []; window.__own = []; window.__next = null;
    testAloud = {
      line(b) { window.__own.push(b); return ''; },
      say(text) { window.__said.push(text); return Promise.resolve(); },
      answer() { const n = window.__next; window.__next = null; return Promise.resolve(n || { heard: 'x', verdict: 'wrong', why: '' }); },
    };
    GATEWAY = { enabled: true, tts: { enabled: false, voice: 'marin', aloud: true, manner, words } };
    aloudPause = 60000;
    localStorage.setItem('vocab-aloud-open-ok', '1');
  }, [manner, words]);
}
const turn = page => expect.poll(() => page.evaluate(() => A && A.state)).toBe('listening');
async function startWith(page, n) {
  await page.locator('.dest[data-dest="study"]').click();
  await page.evaluate((n) => { window.__said = []; window.__own = []; aloudStop(); aloudStart(W.filter(x => x.d).slice(0, n)); }, n);
  await turn(page);
}
async function mark(page, res) {
  const w = await page.evaluate(() => A.words[A.at].w);
  if (res === 'got' || res === 'hint') {
    if (res === 'hint') { await page.locator('[data-al="hint"]').click(); await turn(page); }
    await page.evaluate(() => { window.__next = { verdict: 'right', why: 'because', heard: 'it' }; aloudSend(A, null); });
  } else await page.locator('[data-al="tell"]').click();
  await expect.poll(() => page.evaluate((w) => !!(A && A.marks[w]), w)).toBe(true);
}
const squares = page => page.locator('#fc-steps i');

test.describe('how long the spoken test is', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); await stock(page); });

  /* Fault: the length of the test was never said. The AI's half of the greeting was told the count
     and not asked to say it, and was not said at all when it came late. The booklet now says it
     with the opener, in each manner's own words, and the AI's line is sent it as already said. */
  test('the opener says how many words, in the manner\'s own words', async ({ page }) => {
    await lend(page, 'warm');
    await startWith(page, 8);
    const first = await page.evaluate(() => window.__said[0]);
    expect(first).toMatch(/^\S.* We have eight words today\.$/);
    expect(await page.evaluate(() => window.__own.find(b => b.kind === 'hello').opener)).toBe(first);

    await startWith(page, 3);
    expect(await page.evaluate(() => window.__said[0])).toMatch(/ We have three words today\.$/);
    await startWith(page, 1);
    expect(await page.evaluate(() => window.__said[0])).toMatch(/ Just one word today\.$/);

    await lend(page, 'strict');
    await startWith(page, 5);
    expect(await page.evaluate(() => window.__said[0])).toMatch(/ Five words\.$/);
    await lend(page, 'playful');
    await startWith(page, 5);
    expect(await page.evaluate(() => window.__said[0])).toMatch(/ Five words today\. Let’s see what you’ve got\.$/);
  });

  /* Fault: a thin bar said how far the test had gone, only to a reader who looked closely, and
     never how many were left or how it was going. A square a word now stands in its place, the
     word being asked outlined, each marked one filled the way the end screen marks it. */
  test('a square a word, filled as each word is marked', async ({ page }) => {
    await lend(page);
    await startWith(page, 4);
    await expect(page.locator('#fc-steps')).toBeVisible();
    await expect(page.locator('.fc-prog')).toBeHidden();
    await expect(squares(page)).toHaveCount(4);
    await expect(squares(page).nth(0)).toHaveClass('now');

    await mark(page, 'got');
    await expect(squares(page).nth(0)).toHaveClass('t-got');
    await page.evaluate(() => aloudNext()); await turn(page);
    await expect(squares(page).nth(1)).toHaveClass('now');
    await mark(page, 'hint');
    await expect(squares(page).nth(1)).toHaveClass('t-hint');
    await page.evaluate(() => aloudNext()); await turn(page);
    await mark(page, 'missed');
    await expect(squares(page).nth(2)).toHaveClass('t-missed');
    await page.evaluate(() => aloudNext()); await turn(page);
    expect(await squares(page).evaluateAll(l => l.map(i => i.className))).toEqual(['t-got', 't-hint', 't-missed', 'now']);
    /* the colours are the end screen's: the same word means the same colour in both places */
    const bg = await squares(page).evaluateAll(l => l.map(i => getComputedStyle(i).backgroundColor));
    expect(bg.slice(0, 3)).toEqual(['rgb(110, 158, 78)', 'rgb(201, 146, 47)', 'rgb(196, 72, 92)']);
  });

  /* Fault: in the mockup, eight squares at 12px ran 28px under Close on a 320px phone, where the
     bar they replace has 94px. They shrink there, square still; on a phone they are full size.
     Since the console sets the length, up to twelve: twelve on that phone have 4px each, and stay
     8px tall, a bar in segments, rather than becoming specks. */
  for (const [name, size, n, least, square] of [['eight', SMALL, 8, 8, true], ['eight', PHONE, 8, 12, true],
                                                 ['twelve', SMALL, 12, 4, false], ['twelve', PHONE, 12, 6, false]]) {
    test(`${name} squares fit beside Close on a ${size.width}px phone`, async ({ page }) => {
      await page.setViewportSize(size);
      await lend(page, 'warm', n);
      await startWith(page, n);
      const box = await squares(page).evaluateAll(l => l.map(i => i.getBoundingClientRect().toJSON()));
      const close = await page.locator('#fc-x').boundingBox();
      expect(box).toHaveLength(n);
      expect(box[n - 1].right, 'the squares run under Close').toBeLessThanOrEqual(close.x - 4);
      for (const b of box) {
        expect(Math.floor(b.width), 'too narrow to tell a colour').toBeGreaterThanOrEqual(least);
        expect(Math.round(b.height), 'too short to see').toBeGreaterThanOrEqual(8);
        if (square) expect(Math.abs(b.width - b.height), 'a square is not square').toBeLessThan(0.5);
      }
    });
  }

  /* Fault: the length of a test was fixed at eight in the booklet, whatever the console said. It
     comes from the gateway now (tts.words); one it does not know, or none, is eight, as it was. */
  test('a test asks as many words as the console says, and eight if it says nothing usable', async ({ page }) => {
    for (const [words, n] of [[5, 5], [12, 12], [undefined, 8], [13, 8], [0, 8], ['5', 8]]) {
      await lend(page, 'warm', words);
      await page.locator('.dest[data-dest=study]').click();
      await page.evaluate(() => { aloudStop(); fcFront = 'aloud'; fcPickScreen(); });
      await page.locator('#fc-all').click();
      await expect(page.locator('#fc-go'), String(words)).toHaveText(new RegExp(`^Start · ${n} of \\d+ words$`));
      await page.locator('#fc-go').click();
      await expect.poll(() => page.evaluate(() => A && A.words.length), String(words)).toBe(n);
    }
  });

  /* Fault this guards: squares left standing on the screens after the test. The deck keeps its
     bar, and a deck begun after a spoken test must not show the test's squares over it. */
  test('the squares go with the test, and the deck keeps its bar', async ({ page }) => {
    await lend(page);
    await startWith(page, 3);
    await mark(page, 'got');
    await page.locator('[data-al="finish"]').click();
    await expect(page.locator('.al-res')).toBeVisible();
    await page.locator('[data-al="back"]').click();
    await expect(page.locator('#fc-go')).toBeVisible();
    await expect(page.locator('#fc-steps')).toBeHidden();
    await page.evaluate(() => { fcFront = 'word'; });
    await page.locator('#fc-all').click();
    await page.locator('#fc-go').click();
    await expect(page.locator('#fc-card')).toBeVisible();
    await expect(page.locator('#fc-steps')).toBeHidden();
    await expect(page.locator('.fc-prog')).toBeVisible();
  });

  /* Fault this guards: a length the console saves that the gateway refuses (its config route
     answers 400 to a key it has no rule for), or one it keeps and never tells the booklet, which
     would go on asking eight. Neither route can run here without a database; this reads them. */
  test('the gateway keeps the length the console saves, and tells the booklet', () => {
    const enrich = readFileSync('supabase/functions/enrich/index.ts', 'utf8');
    expect(enrich, 'the config route has no rule for aloud_words').toMatch(/\['aloud_words', hasAloudWords\]/);
    expect(enrich, '/me does not send the length').toMatch(/^\s*words: aloudWordsOf\(cfg\),/m);
    expect(readFileSync('supabase/functions/speak/index.ts', 'utf8'), 'the day\'s answers are not worked out from the length')
      .toMatch(/perDay\(aloudWordsOf\(cfg\)\)/);
  });

  /* Fault this guards: the most words a test can have raised in one place and not the others, or
     past what the squares were measured for (twelve, above). The booklet, the gateway, the console
     and the database each say it; if this fails, look at .fc-steps before raising the number. */
  test('the most words a test can have is twelve everywhere, as the squares were measured for', async ({ page }) => {
    expect(await page.evaluate(() => ALOUD_MOST)).toBe(12);
    expect(readFileSync('supabase/functions/_shared/company.ts', 'utf8')).toMatch(/ALOUD_WORDS_MOST = 12;/);
    expect(readFileSync('admin.html', 'utf8')).toMatch(/id="aloudwords" type="number" min="1" max="12"/);
    expect(readFileSync('supabase/aloud-words.sql', 'utf8')).toMatch(/check \(aloud_words between 1 and 12\)/);
    for (const f of ['supabase/functions/_shared/anam.ts', 'supabase/functions/_shared/tavus.ts']) {
      const words = [...readFileSync(f, 'utf8').matchAll(/words:\s*(\d+)/g)].map(m => +m[1]);
      expect(words.length, `no call lengths found in ${f}`).toBeGreaterThan(0);
      expect(Math.max(...words), f).toBeLessThanOrEqual(12);
    }
  });
});
