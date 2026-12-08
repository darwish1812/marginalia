/* Tested aloud: a voice asks about the ticked words and marks each one.
 *
 * The voice itself — OpenAI's Realtime model over WebRTC — cannot run here: there is no
 * account, no key and no microphone. What is pinned is everything this page decides, which
 * is most of it: who is offered the test, which words go, what the reader is told first, that
 * a mark lands on the word on screen, that the next word waits for the pause and can be held,
 * and that only the words the reader got are ticked, and only when asked.
 *
 * The page lends itself a transport through testAloud, as testSession lends a session to the
 * voice tests. The examiner is played by aloudEvent() calls with the events Realtime sends.
 */
import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 812 };

async function stock(page) {
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
}

/* A transport that records what the page sends and whether it hung up. */
async function lend(page, { seen = true, pause = 60000 } = {}) {
  await page.evaluate(({ seen, pause }) => {
    window.__sent = []; window.__closed = 0; window.__words = null;
    testAloud = async (words) => {
      window.__words = words.map(x => x.w);
      return { send: ev => window.__sent.push(ev), close: () => { window.__closed++; } };
    };
    aloudPause = pause;
    if (seen) localStorage.setItem('vocab-aloud-ok', '1'); else localStorage.removeItem('vocab-aloud-ok');
  }, { seen, pause });
}

async function begin(page) {
  await page.locator('.dest[data-dest="study"]').click();
  await page.locator('#fc .seg button[data-front="aloud"]').click();
  await page.locator('#fc-all').click();
  await page.locator('#fc-go').click();
}

/* The examiner's verdict, as Realtime delivers it: a function call inside response.done. */
const mark = (page, word, result, reason = 'because') => page.evaluate(({ word, result, reason }) =>
  aloudEvent({ type: 'response.done', response: { output: [{ type: 'function_call', name: 'mark_word',
    call_id: 'c' + Math.random(), arguments: JSON.stringify({ word, result, reason }) }] } }),
  { word, result, reason });

const outputs = page => page.evaluate(() => window.__sent
  .filter(e => e.type === 'conversation.item.create').map(e => JSON.parse(e.item.output)));

test.describe('tested aloud', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  /* Fault: a button offered where it cannot work. The local build has no account, so without
     the seam there must be no Aloud to choose — the same rule as the voice list. */
  test('without the voice and a gateway that can talk, it is not offered', async ({ page }) => {
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await expect(page.locator('#fc [data-front="aloud"]')).toHaveCount(0);
  });

  /* Fault: a whole field sent to the examiner. A session is paid by the minute and the pass
     names its words; the round is capped, and Start says so before it is pressed. */
  test('at most eight words go, and Start says how many', async ({ page }) => {
    await stock(page);
    await lend(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc .seg button[data-front="aloud"]').click();
    await page.locator('#fc-all').click();
    await expect(page.locator('#fc-go')).toHaveText(/^Start · 8 of \d+ words$/);
    await page.locator('#fc-go').click();
    await expect.poll(() => page.evaluate(() => window.__words && window.__words.length)).toBe(8);
  });

  /* Fault: the microphone asked for, and the voice sent away, before the reader is told.
     The notice comes first, once; Not now sends nothing anywhere. */
  test('the first time, the reader is told before anything is sent', async ({ page }) => {
    await stock(page);
    await lend(page, { seen: false });
    await begin(page);
    await expect(page.locator('.al-notice')).toContainText('sent to OpenAI');
    expect(await page.evaluate(() => window.__words), 'connected before the notice was answered').toBeNull();
    await page.locator('[data-al="back"]').click();
    await expect(page.locator('#fc-go')).toBeVisible();
    expect(await page.evaluate(() => window.__words)).toBeNull();

    await page.locator('#fc-go').click();
    await page.locator('[data-al="begin"]').click();
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    /* and only once */
    await page.locator('[data-al="finish"]').click();
    await page.locator('[data-al="back"]').click();
    await page.locator('#fc-go').click();
    await expect(page.locator('.al-notice')).toHaveCount(0);
  });

  /* Fault: the model names a word other than the one asked — or one not in the round at
     all — and the mark goes there. The page owns the order: a mark is the screen's word's. */
  test('a mark lands on the word on screen, whatever word the voice named', async ({ page }) => {
    await stock(page);
    await lend(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const first = await page.evaluate(() => window.__words[0]);
    await mark(page, 'not-a-word-in-this-round', 'got');
    await expect(page.locator('.al-card .fc-w')).toHaveText(first);
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Got it');
  });

  /* Fault: the next word sent the instant the verdict arrives, so the card flashes past; or
     never sent, so the examiner waits for ever. It goes after the pause, names the next
     word, and asks the voice to carry on. */
  test('the next word follows the pause on its own', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 1200 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    await mark(page, '', 'hint');
    /* checked a while into the pause, not straight away: asked at once, a move with no
       pause at all had not happened yet either, and this passed against it */
    await page.waitForTimeout(400);
    expect(await outputs(page), 'moved on before the reader saw the card').toEqual([]);
    await expect.poll(() => outputs(page)).toHaveLength(1);
    const [words, out, last] = await page.evaluate(() =>
      [window.__words, window.__sent.at(-2), window.__sent.at(-1)]);
    expect(JSON.parse(out.item.output)).toEqual({ next_word: words[1], number: 2, of: words.length });
    expect(last.type).toBe('response.create');
    await expect(page.locator('#fc-count')).toHaveText(`2 / ${words.length}`);
  });

  /* Fault: Stay on this card that only hides the countdown while the timer still fires. */
  test('Stay on this card holds until Next word', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 300 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    await mark(page, '', 'missed');
    await page.locator('[data-al="hold"]').click();
    await page.waitForTimeout(900);
    expect(await outputs(page), 'held, and moved on anyway').toEqual([]);
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Missed');
    await page.locator('[data-al="next"]').click();
    await expect.poll(() => outputs(page)).toHaveLength(1);
  });

  /* Fault: a ✓ for a word the reader needed a hint for, or a ✓ nobody asked for. Only "got"
     counts, and nothing is ticked until the reader says so. */
  test('only the words got first time are ticked, and only when asked', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 0 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const words = await page.evaluate(() => window.__words);
    const plan = words.map((_, i) => ['got', 'hint', 'missed'][i % 3]);
    for (let i = 0; i < plan.length; i++) {
      await mark(page, '', plan[i]);
      await expect.poll(() => outputs(page)).toHaveLength(i + 1);
    }
    expect((await outputs(page)).at(-1)).toEqual({ done: true });
    await expect(page.locator('.al-res li')).toHaveCount(words.length);
    /* Fault: the mark was class "hint", which the booklet already uses for a line it hides,
       so every "With a hint" vanished from this list. Each mark must be seen. */
    for (const [i, w] of words.entries())
      await expect(page.locator('.al-res li').nth(i).locator('.al-m'), w)
        .toBeVisible();
    const got = words.filter((_, i) => plan[i] === 'got');
    expect(await page.evaluate(ws => ws.filter(w => done.has(w)), words), 'ticked before asked').toEqual([]);
    await page.locator('[data-al="tick"]').click();
    expect(await page.evaluate(ws => ws.filter(w => done.has(w)), words)).toEqual(got);
  });

  /* Fault: closing the deck mid-test leaves the line open and the microphone live. */
  test('closing the deck hangs up', async ({ page }) => {
    await stock(page);
    await lend(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    await page.locator('#fc-x').click();
    expect(await page.evaluate(() => window.__closed)).toBe(1);
  });

  /* Fault: the reader's own words and the examiner's shown as the same thing, or not at all. */
  test('what the voice says and what was heard are shown apart', async ({ page }) => {
    await stock(page);
    await lend(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    await page.evaluate(() => {
      aloudEvent({ type: 'response.created' });
      aloudEvent({ type: 'response.output_audio_transcript.delta', delta: 'What does it ' });
      aloudEvent({ type: 'response.output_audio_transcript.delta', delta: 'mean?' });
      aloudEvent({ type: 'conversation.item.input_audio_transcription.completed', transcript: ' loyalty ' });
    });
    await expect(page.locator('.al-said')).toHaveText('What does it mean?');
    await expect(page.locator('.al-you')).toHaveText(/loyalty$/);
  });
});
