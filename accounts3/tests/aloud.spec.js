/* Tested aloud: the booklet asks about the ticked words, the reader just answers, and a pause
 * sends it to be judged.
 *
 * Since December 2026 the booklet runs the test and says every line; the AI only writes down an
 * answer and judges it (supabase/functions/speak/aloud.ts, tested in aloud.test.ts), and writes
 * a few lines of the test's own that go between the booklet's (lines.ts, company.test.ts). Neither the
 * voice, the microphone nor the gateway can run here, so the page lends itself both through
 * testAloud: `say` records each line and resolves when it would have finished, `answer` returns
 * the verdict a test queues. What is pinned is everything the booklet decides, which is all of
 * what the reader hears: the question, the hint, the answer, when the turn is theirs, and what
 * each verdict does.
 */
import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 812 };

async function stock(page) {
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
}

/* Lend the test its voice and its judge. Lines finish at once unless `hold` is set, when each
   waits for window.__finish(). Every call to the judge is counted: the asks that need no AI
   must not make one. */
async function lend(page, { seen = true, pause = 60000, hold = false } = {}) {
  await page.evaluate(({ seen, pause, hold }) => {
    window.__said = []; window.__asked = []; window.__next = null; window.__hold = hold; window.__finish = null; window.__lines = [];
    window.__own = [];
    testAloud = {
      /* a line of the test's own: none, unless a test lends __write */
      line(b) { window.__own.push(b); return window.__write ? window.__write(b) : ''; },
      say(text) {
        window.__said.push(text);
        if (!window.__hold) return Promise.resolve();
        return new Promise(r => { window.__finish = r; window.__lines.push(r); });
      },
      answer(x, kind, sound) {
        window.__asked.push({ w: x.w, kind }); (window.__files ||= []).push(sound);
        if (window.__judge) return window.__judge();
        const n = window.__next; window.__next = null;
        if (n instanceof Error || (n && n.fail)) return Promise.reject(n.fail ? Object.assign(new Error(n.fail), { status: n.status }) : n);
        return Promise.resolve(n || { heard: 'something', verdict: 'wrong', why: '' });
      },
    };
    aloudPause = pause;
    if (seen) localStorage.setItem('vocab-aloud-open-ok', '1'); else localStorage.removeItem('vocab-aloud-open-ok');
  }, { seen, pause, hold });
}

async function begin(page) {
  await page.locator('.dest[data-dest="study"]').click();
  await page.locator('#fc .seg button[data-front="aloud"]').click();
  await page.locator('#fc-all').click();
  await page.locator('#fc-go').click();
}

/* A test of exactly these cards, started and waiting for the first answer. */
async function startWith(page, words) {
  await page.locator('.dest[data-dest="study"]').click();
  await page.evaluate((ws) => { aloudStop(); aloudStart(ws.map(w => typeof w === 'string' ? W.find(x => x.w === w) : w)); }, words);
  await turn(page);
}
const turn = page => expect.poll(() => page.evaluate(() => A && A.state)).toBe('listening');
const said = page => page.evaluate(() => window.__said.slice());
/* the first words of a turn, of a kind, in the manner the test is in */
const opens = (page, k) => page.evaluate(k => AL_SAYS[aloudManner()][k], k);
/* what was said from the last time one of these opened a turn */
const turnSaid = async (page, k) => { const all = await said(page), o = await opens(page, k); return all.slice(all.findLastIndex(t => o.includes(t))); };
/* With `hold`, every line but the question is let go, and the question waits. */
const toLine = (page, text) => expect.poll(() => page.evaluate(t => {
  if (window.__said.at(-1) === t || window.__said.at(-1).startsWith(t)) return true;
  window.__finish(); return false;
}, text)).toBe(true);
const lastSaid = async page => (await said(page)).at(-1);

/* An answer sent, with the verdict the judge will give. How one is heard has its own tests, below. */
async function answer(page, verdict, { why = '', heard = 'my answer', fail = null, status = 0 } = {}) {
  await page.evaluate(({ verdict, why, heard, fail, status }) => {
    window.__next = fail ? { fail, status } : { verdict, why, heard };
    if (A.state === 'listening') aloudSend(A, null);
  }, { verdict, why, heard, fail, status });
  await expect.poll(() => page.evaluate(() => A && A.state)).not.toBe('thinking');
}

/* A word marked the way a reader would get there: right first time; Hint and then right; or
   Tell me. Waits for the card. */
async function mark(page, res) {
  const w = await page.evaluate(() => A.words[A.at].w);
  if (res === 'got') await answer(page, 'right', { why: 'because' });
  else if (res === 'hint') { await page.locator('[data-al="hint"]').click(); await turn(page); await answer(page, 'right', { why: 'because' }); }
  else await page.locator('[data-al="tell"]').click();
  await expect.poll(() => page.evaluate((w) => !!(A && A.marks[w]), w)).toBe(true);
  /* with a pause, wait for the card; with none it has already moved on */
  if (await page.evaluate(() => aloudPause > 0)) await expect.poll(() => page.evaluate(() => A && A.state)).toBe('marked');
}

test.describe('tested aloud', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  /* Fault: a button offered where it cannot work. The local build has no account, so without
     the seam there must be no Aloud to choose — the same rule as the voice list. */
  test('without a gateway that can check answers, it is not offered', async ({ page }) => {
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await expect(page.locator('#fc [data-front="aloud"]')).toHaveCount(0);
  });

  /* Fault: a whole field in one test. Answers are paid for one by one; the round is capped, and
     Start says so before it is pressed. */
  test('at most eight words go, and Start says how many', async ({ page }) => {
    await stock(page);
    await lend(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc .seg button[data-front="aloud"]').click();
    await page.locator('#fc-all').click();
    await expect(page.locator('#fc-go')).toHaveText(/^Start · 8 of \d+ words$/);
    await page.locator('#fc-go').click();
    await expect.poll(() => page.evaluate(() => A && A.words.length)).toBe(8);
  });

  /* Fault: the microphone asked for, or a word said, before the reader is told where their voice
     goes. The notice comes first, once, and names both places; Not now starts nothing. */
  test('the first time, the reader is told before anything happens', async ({ page }) => {
    await stock(page);
    await lend(page, { seen: false });
    await begin(page);
    await expect(page.locator('.al-notice')).toContainText('sent to OpenAI to be written down');
    await expect(page.locator('.al-notice')).toContainText('the AI that fills in your words');
    expect(await said(page), 'spoke before the notice was answered').toEqual([]);
    await page.locator('[data-al="back"]').click();
    await expect(page.locator('#fc-go')).toBeVisible();
    expect(await said(page)).toEqual([]);

    await page.locator('#fc-go').click();
    await page.locator('[data-al="begin"]').click();
    await turn(page);
    /* the opener, and since December 2026 the count after it (aloudCount, tested in aloudCount.spec) */
    const hello = await opens(page, 'hello'), first = (await said(page))[0];
    expect(hello.some(h => first.startsWith(h + ' ')), `not an opener: ${first}`).toBe(true);
    expect(await said(page)).toHaveLength(2);
    /* and only once */
    await page.locator('[data-al="finish"]').click();
    await page.locator('[data-al="back"]').click();
    await page.locator('#fc-go').click();
    await expect(page.locator('.al-notice')).toHaveCount(0);
  });

  /* Faults, from the live examiner: the word and its meaning said in one breath ("Final word:
     sycophantic. Which word means flattering the powerful…"); and a question the reader could
     not see written. Every question is the booklet's own text, shown as it is said, and
     "which word" never says the word — nor is asked of a card whose meaning holds it. */
  test('each word is asked by the booklet, what it means and which word it is in turn', async ({ page }) => {
    await stock(page);
    await lend(page);
    const a = { w: 'stipulation', d: 'A specific condition attached to an agreement.' };
    const b = { w: 'persevere', d: 'To keep going despite difficulty.' };
    const c = { w: 'gaunt', d: 'Thin and hollow-looking.' };
    const d = { w: 'loom', d: 'To loom is to appear large and threatening.' };
    await startWith(page, [a, b, c, d]);
    await expect(page.locator('.al-q')).toHaveText('What does “stipulation” mean?');
    for (let i = 0; i < 3; i++) { await page.locator('[data-al="tell"]').click(); await page.evaluate(() => aloudNext()); await turn(page); }
    const qs = (await said(page)).filter(t => /^(What does|Which word)/.test(t));
    expect(qs).toEqual([
      'What does “stipulation” mean?',
      'Which word means: to keep going despite difficulty?',
      'What does “gaunt” mean?',
      'What does “loom” mean?',      // its turn to be "which word", but its meaning holds the word
    ]);
  });

  /* The fault that began this design (December 2026): asked for a hint, the examiner said "Got
     it, let me think about a helpful hint for the meaning" and gave none. Asking — in words or
     with the button — now gets the card's sentence, said by the booklet, every time. The button
     makes no call to the AI at all. */
  test('asking for a hint gets the hint, said by the booklet', async ({ page }) => {
    await stock(page);
    await lend(page);
    const a = { w: 'stipulation', d: 'A specific condition attached to an agreement.', e: 'She accepted the job with one *stipulation*: she would never work weekends.' };
    const b = { w: 'persevere', d: 'To keep going despite difficulty.', e: 'He *persevered* through three rejections.' };
    await startWith(page, [a, b]);
    await answer(page, 'help', { heard: 'Can you give me a hint?' });
    expect(await lastSaid(page)).toBe('Here it is in a sentence: “She accepted the job with one stipulation: she would never work weekends.”');
    expect(await turnSaid(page, 'help')).toHaveLength(2);
    /* Fault, in the reader's words: "I need to focus on what's written in the hint", and it was
       written into the talk, inside "Of course, here you go." and quotation marks. The talk
       keeps what the voice said around it; the hint is a block of its own, the sentence alone. */
    await expect(page.locator('.al-said')).toHaveText((await turnSaid(page, 'help'))[0]);
    await expect(page.locator('.al-clue .k')).toHaveText('In a sentence');
    await expect(page.locator('.al-clue .s')).toHaveText('She accepted the job with one stipulation: she would never work weekends.');
    await expect(page.locator('.al-clue .s .t'), 'the word is not marked in its sentence').toHaveText('stipulation');
    await expect(page.locator('.al-you')).toContainText('Can you give me a hint?');
    await expect(page.locator('.al-card'), 'marked when it should have hinted').toHaveCount(0);
    await expect(page.locator('[data-al="hint"]'), 'a second hint offered').toBeDisabled();

    await page.locator('[data-al="tell"]').click();
    await page.evaluate(() => aloudNext());
    await turn(page);
    const asked = await page.evaluate(() => window.__asked.length);
    await page.locator('[data-al="hint"]').click();
    await turn(page);
    expect(await lastSaid(page)).toBe('Here is a sentence with the word left out: “He blank through three rejections.”');
    expect((await lastSaid(page)).toLowerCase()).not.toContain('persever');
    /* Fault: the screen wrote "blank" into the sentence, where it read as one of its words
       ("felt like an blank headquarters") rather than as the place the answer goes. The voice
       still says "blank"; the screen draws one gap, a word wide, where the word was. */
    await expect(page.locator('.al-clue .k')).toHaveText('With the word left out');
    await expect(page.locator('.al-clue .s'), 'the word "blank" is on screen').toHaveText('He  through three rejections.');
    await expect(page.locator('.al-clue .s .al-gap')).toHaveCount(1);
    await expect(page.locator('.al-clue .t'), 'the word is on screen').toHaveCount(0);
    expect(await page.locator('.al-clue .al-gap').evaluate(g => g.getBoundingClientRect().width), 'the gap is too narrow to see').toBeGreaterThan(40);
    expect(await page.evaluate(() => window.__asked.length), 'the Hint button asked the AI').toBe(asked);
  });

  /* Asked for (December 2026): the words a reader linked as close in meaning are said after
     the hint, in the spoken tests only. Faults: the links left out of the hint; a word with no
     links given an empty "close in meaning to" ; and a sound-alike offered as if it were near
     in meaning. */
  test('the hint names the words linked as close in meaning, and only those', async ({ page }) => {
    await stock(page);
    await lend(page);
    await page.evaluate(() => { linkSet('blunt', 'abrupt', 'means', true); linkSet('blunt', 'smug', 'sounds', true); });
    await startWith(page, ['blunt', 'gaunt']);
    await page.locator('[data-al="hint"]').click();
    await turn(page);
    const hint = await lastSaid(page);
    expect(hint).toMatch(/^Here it is in a sentence: “.+” It is close in meaning to “abrupt”\.$/);
    expect(hint).not.toContain('smug');
    await expect(page.locator('.al-clue .near')).toHaveText('Close in meaning: abrupt');

    await page.locator('[data-al="tell"]').click();
    await page.evaluate(() => aloudNext());
    await turn(page);
    await page.locator('[data-al="hint"]').click();
    await turn(page);
    expect(await lastSaid(page)).not.toContain('close in meaning');
    await expect(page.locator('.al-clue .s')).toBeVisible();
    await expect(page.locator('.al-clue .near'), 'an empty "close in meaning"').toHaveCount(0);
  });

  /* Fault: a reply said after the hint ("Not quite", an answer to a remark) was written where
     the hint had been, so the hint was gone just as a second try needed it. It stays in view,
     the reply in the talk above it, until the word is marked; then the card has the sentence. */
  test('the hint stays in view while the word is answered again, and goes when it is marked', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.', e: 'He looked *gaunt*.' }]);
    await page.locator('[data-al="hint"]').click();
    await turn(page);
    await expect(page.locator('.al-clue .s')).toHaveText('He looked gaunt.');
    /* the reply held while it is said: the turn ends with the hint said again, which would put
       back a hint the reply had taken away */
    await page.evaluate(() => { window.__hold = true; });
    await answer(page, 'other', { heard: 'is it raining there' });
    await expect.poll(() => page.evaluate(() => window.__said.at(-1))).toBe('Say what it means, or say you do not know.');
    await expect(page.locator('.al-you')).toContainText('is it raining there');
    await expect(page.locator('.al-said')).toHaveText('Say what it means, or say you do not know.');
    await expect(page.locator('.al-clue .s'), 'the reply took the hint\'s place').toHaveText('He looked gaunt.');
    await page.evaluate(() => { window.__hold = false; window.__finish(); });
    await turn(page);
    await expect(page.locator('.al-said'), 'the hint said again is written in the talk').not.toContainText('He looked');
    await page.locator('[data-al="tell"]').click();
    await expect(page.locator('.al-card')).toBeVisible();
    await expect(page.locator('.al-clue')).toHaveCount(0);
  });

  /* Fault: the next word kept the last word's hint, or opened with one before it was asked for. */
  test('the next word opens with no hint on the screen', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, ['blunt', 'gaunt']);
    await expect(page.locator('.al-clue'), 'a hint before it was asked for').toHaveCount(0);
    await page.locator('[data-al="hint"]').click();
    await turn(page);
    await expect(page.locator('.al-clue')).toHaveCount(1);
    await page.locator('[data-al="tell"]').click();
    await page.evaluate(() => aloudNext());
    await turn(page);
    await expect(page.locator('.al-q')).toBeVisible();
    await expect(page.locator('.al-clue'), 'the last word\'s hint').toHaveCount(0);
  });

  /* Faults: a wrong first answer marked missed with no hint ever given; a hint given twice; and
     after the hint, a wrong answer left unmarked. And, from the trial: a line written after a
     wrong answer, by a model not told the right one, made a clue up ("you're thinking in the
     right area"). None is asked for until the word is marked. */
  test('a wrong answer gets the hint first, and after it the answer', async ({ page }) => {
    await stock(page);
    await lend(page);
    const a = { w: 'stipulation', d: 'A specific condition attached to an agreement.', e: 'She accepted the job with one *stipulation*.', a: 'شرط' };
    await startWith(page, [a]);
    await answer(page, 'wrong', { heard: 'a kind of jug' });
    expect((await turnSaid(page, 'near')).slice(1)).toEqual(['Here it is in a sentence: “She accepted the job with one stipulation.”']);
    await expect(page.locator('.al-card')).toHaveCount(0);
    expect(await page.evaluate(() => window.__own.map(b => b.kind)), 'a line was written after a wrong answer').toEqual(['hello']);
    await answer(page, 'half', { heard: 'a rule', why: 'A rule, but not one attached to an agreement.' });
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Missed');
    expect(await lastSaid(page)).toBe('It means: A specific condition attached to an agreement.');
    await expect(page.locator('.al-card .ar')).toHaveText('شرط');
  });

  /* Faults: a hint counted as right first time; the judge's reason spoken, so the model's words
     reach the reader's ears after all. The reason is written on the card; what is said is the
     booklet's. */
  test('right first time is Got it, right after the hint is With a hint, and the reason is written, not said', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.' }, { w: 'wary', d: 'Cautious.' }]);
    await answer(page, 'right', { heard: 'very thin', why: 'Yes: thin, as if from illness.' });
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Got it');
    await expect(page.locator('.al-talk')).toContainText('Yes: thin, as if from illness.');
    expect(await opens(page, 'got')).toContain(await lastSaid(page));
    expect((await said(page)).join(' ')).not.toContain('illness');
    await page.evaluate(() => aloudNext());
    await turn(page);
    await page.locator('[data-al="hint"]').click();
    await turn(page);
    await answer(page, 'right', { why: 'Careful, yes.' });
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('With a hint');
    expect(await opens(page, 'hint')).toContain(await lastSaid(page));
  });

  /* Faults: "say that again" or a stray question taken as an answer and marked; and again saying
     the last thing said, not what the reader is answering. A remark gets a reply and then the
     question again; with no reply to be had, a fixed line sends them back to it. Neither marks
     anything. */
  test('again, and anything that is not an answer, mark nothing and come back to the question', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.' }]);
    await answer(page, 'repeat', { heard: 'say that again' });
    expect(await lastSaid(page)).toBe('What does “gaunt” mean?');
    await answer(page, 'other', { heard: 'is it like soup?' });
    expect((await said(page)).slice(-2)).toEqual(['Say what it means, or ask for a hint.', 'What does “gaunt” mean?']);
    await page.evaluate(() => { window.__write = b => b.kind === 'aside' ? 'Soup? I wish it were.' : ''; });
    await answer(page, 'other', { heard: 'is it like soup?' });
    await turn(page);
    expect((await said(page)).slice(-2)).toEqual(['Soup? I wish it were.', 'What does “gaunt” mean?']);
    expect(await page.evaluate(() => window.__own.at(-1)), 'the writer was not told what was said').toMatchObject({ kind: 'aside', heard: 'is it like soup?', ask: 'meaning' });
    await expect(page.locator('.al-said')).toHaveText('Soup? I wish it were.');
    await answer(page, 'repeat', { heard: 'what was the question?' });
    expect(await lastSaid(page), 'again said the line that sent them back, not the question').toBe('What does “gaunt” mean?');
    const asked = await page.evaluate(() => window.__asked.length);
    await page.locator('[data-al="repeat"]').click();
    await turn(page);
    expect(await lastSaid(page)).toBe('What does “gaunt” mean?');
    expect(await page.evaluate(() => window.__asked.length), 'Say it again asked the AI').toBe(asked);
    await expect(page.locator('.al-card')).toHaveCount(0);
  });

  /* Faults: silence sent to be judged, where a model makes something up; and an answer that
     could not be checked marked as a guess. Both leave the word as it was, say so, and give the
     turn back. The day's limit is named, since trying again will not help. */
  test('nothing heard, or an answer that could not be checked, marks nothing', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.' }]);
    await answer(page, 'nothing', { heard: '' });
    await expect(page.locator('.al-note')).toHaveText('I did not catch anything. Say it again.');
    await answer(page, null, { fail: 'the voice did not answer', status: 502 });
    await expect(page.locator('.al-note')).toContainText('Nothing has been marked');
    await answer(page, null, { fail: "that is today's 160 spoken answers — more tomorrow", status: 429 });
    await expect(page.locator('.al-note')).toHaveText("That is today's 160 spoken answers — more tomorrow.");
    await expect(page.locator('.al-card')).toHaveCount(0);
    expect(await page.evaluate(() => A.state)).toBe('listening');
    await expect(page.locator('.al-state')).toHaveText('Your turn. Just speak');
  });

  /* Fault, the live examiner's: the reader talking over the voice, or answering before the
     question was finished. The asks wait until the line has been said. The microphone can be muted
     before the turn comes. And, from a phone: while a line was said the microphone said "Mic on",
     so a reader who answered at once was not heard and was not told; it says to wait. */
  test('the asks wait until the line has been said', async ({ page }) => {
    await stock(page);
    await lend(page, { hold: true });
    await page.locator('.dest[data-dest="study"]').click();
    await page.evaluate(() => aloudStart([W.find(x => x.d)]));
    await expect.poll(() => page.evaluate(() => A && A.state)).toBe('speaking');
    await expect(page.locator('.al-hint2')).toHaveText('Wait for your turn · then just speak');
    await expect(page.locator('.al-mic')).toHaveClass(/\brest\b/);
    for (const k of ['repeat', 'hint', 'tell']) await expect(page.locator(`[data-al="${k}"]`)).toBeDisabled();
    await toLine(page, 'What does');
    expect(await page.evaluate(() => A.state)).toBe('speaking');
    await page.evaluate(() => window.__finish());
    await turn(page);
    await expect(page.locator('.al-mic')).not.toHaveClass(/\brest\b/);
    await expect(page.locator('.al-hint2')).toHaveText('Mic on · press to mute');
    for (const k of ['repeat', 'hint', 'tell']) await expect(page.locator(`[data-al="${k}"]`)).toBeEnabled();
  });

  /* The real voice, its sound a second sent back as one piece, tagged with which line it is. */
  async function slowVoice(page, firstAfter) {
    await stock(page);
    await lend(page);
    await page.evaluate((firstAfter) => {
      delete testAloud.say;
      GATEWAY = { enabled: true, tts: { enabled: false, voice: 'marin', aloud: true } };
      cloudSession = async () => ({ access_token: 'reader' });
      window.__asked = []; window.__src = [];
      const _fetch = window.fetch;
      window.fetch = function (url, opts) {
        if (!String(url).split('?')[0].endsWith('/functions/v1/speak')) return _fetch.call(this, url, opts);
        const id = window.__asked.push(JSON.parse(opts.body).text) - 1;
        if (firstAfter === Infinity && id === 0) return new Promise(() => {});    /* a voice that never answers */
        const pcm = new Int16Array(24000 * 0.4).fill(id + 1);
        return new Promise(ok => setTimeout(() => ok(new Response(pcm.buffer, { status: 200, headers: { 'Content-Type': 'audio/pcm;rate=24000' } })), id === 0 ? firstAfter : 30));
      };
      const P = AudioBufferSourceNode.prototype, start = P.start, stop = P.stop;
      P.start = function (...x) { this.__rec = { line: Math.round(this.buffer.getChannelData(0)[0] * 32768) - 1, stopped: false }; window.__src.push(this.__rec); return start.apply(this, x); };
      P.stop = function (...x) { if (this.__rec) this.__rec.stopped = true; return stop.apply(this, x); };
    }, firstAfter);
    await page.locator('.dest[data-dest="study"]').click();
  }

  /* Fault, seen when a slow first sound was made up in a browser: the time a line is given was
     counted from when it was asked for, so a voice slow to begin was cut by the next line as it
     began — the hello heard as "Hi, it's—", or not at all. It is counted from the first sound. */
  test('a line whose sound comes late is said whole, not cut by the next', async ({ page }) => {
    await slowVoice(page, 1200);
    await page.evaluate(() => { AL_LINE_MS = 700; AL_CHAR_MS = 0; aloudStop(); aloudStart([W.find(x => x.w === 'radish')]); });
    await turn(page);
    const hello = await page.evaluate(() => window.__src.filter(s => s.line === 0));
    expect(hello.length, 'the hello was never heard').toBeGreaterThan(0);
    expect(hello.filter(s => s.stopped), 'the hello was cut by the next line').toEqual([]);
  });

  /* Fault the line above could make: timed only from its first sound, a voice that never begins
     would hold the test for ever. It has a limit of its own. */
  test('a line whose sound never comes does not hold the test', async ({ page }) => {
    await slowVoice(page, Infinity);
    await page.evaluate(() => { AL_START_MS = 400; aloudStop(); aloudStart([W.find(x => x.w === 'radish')]); });
    await turn(page);
  });

  /* Fault: a voice that never says it has finished — a device voice that drops a line — leaves
     the reader in front of a disabled button for ever. The turn comes anyway. */
  test('a line that never ends does not hold the test', async ({ page }) => {
    await stock(page);
    await lend(page, { hold: true });
    await page.evaluate(() => { AL_LINE_MS = 200; AL_CHAR_MS = 0; });
    await page.locator('.dest[data-dest="study"]').click();
    await page.evaluate(() => aloudStart([W.find(x => x.d)]));
    await turn(page);
  });

  /* Fault: a line that ends late — a voice that missed its own end and was given the turn
     anyway — finishing while a later line is being said, and handing the reader the button in
     the middle of it. Only the line being said can hand over the turn. */
  test('a line that ends late does not hand over the turn during a later one', async ({ page }) => {
    await stock(page);
    await lend(page, { hold: true });
    await page.evaluate(() => { AL_LINE_MS = 200; AL_CHAR_MS = 0; });
    await page.locator('.dest[data-dest="study"]').click();
    await page.evaluate(() => aloudStart([W.find(x => x.d && x.e)]));
    await turn(page);                                     // hello and the question timed out
    await page.evaluate(() => { AL_LINE_MS = 60000; });
    await page.locator('[data-al="hint"]').click();
    await toLine(page, 'Here it is in a sentence');
    const n = await page.evaluate(() => { window.__lines[0](); window.__lines[1](); return window.__lines.length; });   // their own ends, late
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => A.state), 'the turn was handed over mid-hint').toBe('speaking');
    await page.evaluate(i => window.__lines[i](), n - 1);
    await turn(page);
  });

  /* Fault: the test spoke in the reading voice, so with the natural voice off — a switch meant
     only for a card's word and sentence — it fell back to the device's voice and sounded like a
     machine. A test line goes to the OpenAI voice on the tests' own switch, in the console's
     default voice when the reader has never chosen one, and the device never says it. */
  test('the test speaks in the OpenAI voice with the natural voice off', async ({ page }) => {
    await stock(page);
    await lend(page);
    const asked = [];
    await page.route('**/functions/v1/speak?*', async (route) => {
      asked.push(JSON.parse(route.request().postData() || '{}'));
      return route.fulfill({ status: 200, contentType: 'audio/mpeg', body: Buffer.from([0x49, 0x44, 0x33, 0]) });
    });
    await page.evaluate(() => {
      delete testAloud.say;                                  /* the real voice path, from here */
      GATEWAY = { enabled: true, tts: { enabled: false, voice: 'marin', aloud: true } };
      cloudSession = async () => ({ access_token: 'reader' });
      aiVoice = null;
      window.__device = 0;
      speechSynthesis.speak = () => { window.__device++; };
      HTMLAudioElement.prototype.play = function () { setTimeout(() => this.onended && this.onended(), 0); return Promise.resolve(); };
    });
    await page.locator('.dest[data-dest="study"]').click();
    await page.evaluate(() => { aloudStop(); aloudStart([W.find(x => x.w === 'radish')]); });
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    await turn(page);
    for (const b of asked) expect(b).toMatchObject({ voice: 'marin', for: 'aloud' });
    expect(asked.map(b => b.text)).toContain('What does “radish” mean?');
    expect(await page.evaluate(() => window.__device), 'the device read a test line').toBe(0);
  });

  /* Fault, heard on a phone: the test's voice and the phone's own reading the same sentence
     together. Every way the phone's voice could start in a test was the fallback for a line the
     voice could not say: refused, cut off before any sound, or a line the gateway would refuse
     to read. Now none of them is read by the device, the line is only written, and the turn
     still comes. */
  for (const [how, fail] of [['refused', 502], ['cut off', 'abort'], ['a line it would refuse', 0]]) {
    test(`a test line is never read by the phone's own voice: ${how}`, async ({ page }) => {
      await stock(page);
      await lend(page);
      await page.route('**/functions/v1/speak?*', route => fail === 'abort' ? route.abort()
        : route.fulfill(fail ? { status: fail, contentType: 'application/json', body: '{"error":"no"}' }
          : { status: 200, contentType: 'audio/mpeg', body: Buffer.from([0x49, 0x44, 0x33, 0]) }));
      await page.evaluate((odd) => {
        delete testAloud.say;
        if (odd) window.__write = b => b.kind === 'hello' ? 'Hello <again>' : '';
        GATEWAY = { enabled: true, tts: { enabled: false, voice: 'marin', aloud: true } };
        cloudSession = async () => ({ access_token: 'reader' });
        window.__device = [];
        speechSynthesis.speak = u => { window.__device.push(u.text); setTimeout(() => u.onend && u.onend(), 0); };
        HTMLAudioElement.prototype.play = function () { setTimeout(() => this.onended && this.onended(), 0); return Promise.resolve(); };
      }, !fail);
      await page.locator('.dest[data-dest="study"]').click();
      await page.evaluate(() => { aloudStop(); aloudStart([W.find(x => x.w === 'radish')]); });
      await turn(page);
      await expect(page.locator('.al-q')).toHaveText('What does “radish” mean?');
      expect(await page.evaluate(() => window.__device), 'the phone read a test line').toEqual([]);
    });
  }

  /* Faults: Tell me asking the AI; and the answer not said. Tell me is a miss, at once. */
  test('Tell me marks the word missed and says the answer, without the AI', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.' }, { w: 'persevere', d: 'To keep going despite difficulty.' }]);
    await page.locator('[data-al="tell"]').click();
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Missed');
    expect(await lastSaid(page)).toBe('It means: Thin and hollow-looking.');
    await page.evaluate(() => aloudNext());
    await turn(page);
    await page.locator('[data-al="tell"]').click();
    expect(await lastSaid(page)).toBe('The word is “persevere”. To keep going despite difficulty.');
    expect(await page.evaluate(() => window.__asked.length)).toBe(0);
  });

  /* Faults: the next question cutting off the answer still being said; and a held card moved on
     from anyway. The pause starts once the line is said, and Stay holds until Next word. */
  test('the next word waits for the line, then the pause, and Stay holds it', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 300, hold: true });
    await page.locator('.dest[data-dest="study"]').click();
    const ws = await page.evaluate(() => { const w = W.filter(x => x.d).slice(0, 3); aloudStart(w); return w.map(x => x.w); });
    await toLine(page, 'What does');
    await page.evaluate(() => window.__finish());
    await turn(page);
    await page.locator('[data-al="tell"]').click();
    await toLine(page, 'It means');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => A.at), 'moved on while the answer was being said').toBe(0);
    await page.evaluate(() => window.__finish());
    await expect.poll(() => page.evaluate(() => A.at)).toBe(1);

    await expect.poll(() => page.evaluate(() => { if (A.shown) return true; window.__finish(); return false; })).toBe(true);
    await page.evaluate(() => window.__finish());
    await turn(page);
    await page.locator('[data-al="tell"]').click();
    await page.locator('[data-al="hold"]').click();
    await page.evaluate(() => window.__finish());
    await page.evaluate(() => window.__finish());
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => A.at), 'held, and moved on anyway').toBe(1);
    await expect(page.locator('.al-movenote')).toHaveText('Staying on this card');
    await page.locator('[data-al="next"]').click();
    await expect.poll(() => page.evaluate(() => A.at)).toBe(2);
    expect(ws).toHaveLength(3);
  });

  /* Faults: a ✓ for a word the reader needed a hint for, or a ✓ nobody asked for; and the
     summary up before the last answer was said. Only "got" counts, nothing is ticked until the
     reader says so, and the last word's pause leads to the summary. */
  test('only the words got first time are ticked, and only when asked', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 0 });
    await begin(page);
    await turn(page);
    const words = await page.evaluate(() => A.words.map(x => x.w));
    const plan = words.map((_, i) => ['got', 'hint', 'missed'][i % 3]);
    for (let i = 0; i < plan.length; i++) {
      await mark(page, plan[i]);
      if (i < plan.length - 1) await turn(page);
    }
    await expect(page.locator('.al-res li')).toHaveCount(words.length);
    /* Fault: the mark was class "hint", which the booklet already uses for a line it hides,
       so every "With a hint" vanished from this list. Each mark must be seen. */
    for (const [i, w] of words.entries())
      await expect(page.locator('.al-res li').nth(i).locator('.al-m'), w).toBeVisible();
    const got = words.filter((_, i) => plan[i] === 'got');
    expect(await page.evaluate(ws => ws.filter(w => done.has(w)), words), 'ticked before asked').toEqual([]);
    await page.locator('[data-al="tick"]').click();
    expect(await page.evaluate(ws => ws.filter(w => done.has(w)), words)).toEqual(got);
  });

  /* Fault, in the reader's words: "if I have a follow-up question or a comment, the original
     question disappear." The hint, or the reply, was written where the question had been. It
     stays until the word is marked, whatever is said besides it, and goes when the card comes. */
  test('the question stays on the screen until the word is marked', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.', e: 'He looked *gaunt*.' }]);
    const q = page.locator('.al-q');
    const there = async (when) => { await turn(page); await expect(q, when).toHaveText('What does “gaunt” mean?'); };
    await there('asked');
    await expect(page.locator('.al-said'), 'the question is written twice').toHaveCount(0);
    await answer(page, 'other', { heard: 'what is the weather' });
    await there('after a remark');
    await answer(page, 'wrong', { heard: 'a jug' });
    await there('with the hint');
    await page.locator('[data-al="repeat"]').click();
    await there('said again');
    await expect(page.locator('.al-clue .s')).toHaveText('He looked gaunt.');
    await expect(page.locator('.al-said'), 'the hint said again is written twice').toHaveCount(0);
    await page.locator('[data-al="tell"]').click();
    await expect(page.locator('.al-card')).toBeVisible();
    await expect(q).toHaveCount(0);
  });

  /* Fault: "the voice is natural, but the behavior is very robotic" — the same "That's right."
     eight times over. No two turns running open the same way, in any manner. */
  test('no two turns running open the same way, and each manner has its own words', async ({ page }) => {
    await stock(page);
    const r = await page.evaluate(() => Object.keys(AL_SAYS).map(m => {
      GATEWAY = { tts: { manner: m } };
      const out = {};
      for (const k of Object.keys(AL_SAYS[m])) out[k] = Array.from({ length: 9 }, () => aloudPick(k));
      return { m, out };
    }));
    expect(r.map(x => x.m)).toEqual(['warm', 'playful', 'strict']);
    for (const { m, out } of r) for (const [k, ws] of Object.entries(out)) {
      if (k !== 'last') ws.forEach((w, i) => i && expect(w, `${m} ${k}`).not.toBe(ws[i - 1]));
      expect(ws.every(Boolean)).toBe(true);
    }
    /* a gateway from before the manner, or one gone wrong, still opens warmly */
    expect(await page.evaluate(() => [{}, { tts: {} }, { tts: { manner: 'toString' } }].map(g => { GATEWAY = g; return aloudManner(); }))).toEqual(['warm', 'warm', 'warm']);
  });

  /* Faults: no hello; a reaction or a way to remember said before the booklet's own answer, or in
     place of it; and the results up while goodbye was still to come. */
  test('says hello, reacts, helps a missed word stick, and says goodbye before the results', async ({ page }) => {
    await stock(page);
    await lend(page, { hold: false, pause: 0 });
    await page.evaluate(() => { window.__write = b => `[${b.kind}]`; });
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.' }, { w: 'loom', d: 'To loom is to appear large.' }]);
    expect((await said(page)).slice(1)).toEqual(['[hello]', 'What does “gaunt” mean?']);
    await answer(page, 'right', { heard: 'bony' });
    await expect.poll(() => page.evaluate(() => A.at)).toBe(1);
    await turn(page);
    expect((await turnSaid(page, 'got')).slice(1, 2)).toEqual(['[right]']);
    await page.locator('[data-al="tell"]').click();
    await expect(page.locator('.al-res')).toBeVisible();
    expect((await turnSaid(page, 'missed')).slice(1)).toEqual(['It means: To loom is to appear large.', '[missed]', '[bye]']);
    expect(await page.evaluate(() => window.__own.find(b => b.kind === 'bye'))).toMatchObject({ count: 2, got: 1, hint: 0, missed: 1 });
  });

  /* Fault: a goodbye in the way of somebody leaving. */
  test('Finish here is at once, without a goodbye', async ({ page }) => {
    await stock(page);
    await lend(page, { hold: true });
    await page.evaluate(() => { window.__write = b => `[${b.kind}]`; });
    await page.locator('.dest[data-dest="study"]').click();
    await page.evaluate(() => aloudStart([W.find(x => x.d)]));
    await expect.poll(() => page.evaluate(() => A && A.state)).toBe('speaking');
    await page.locator('[data-al="finish"]').click();
    await expect(page.locator('.al-res')).toBeVisible();
    expect(await said(page)).not.toContain('[bye]');
  });

  /* Fault: the test standing silent for a line that is slow, or never comes. It is waited for a
     moment and then done without; arriving later, it is not said over whatever came next. */
  test('a line of its own that is late is not said, and does not hold the test', async ({ page }) => {
    await stock(page);
    await lend(page);
    await page.evaluate(() => { AL_OWN_MS = 150; window.__write = () => new Promise(r => { window.__late = r; }); });
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.' }]);
    await page.evaluate(() => window.__late('[late]'));
    await answer(page, 'other', { heard: 'hm' });
    await turn(page);
    expect((await said(page)).slice(-2)).toEqual(['Say what it means, or ask for a hint.', 'What does “gaunt” mean?']);
    expect(await said(page)).not.toContain('[late]');
  });

  /* Closing the deck mid-line, below; here the real voice. Faults: a line bought twice, once
     ahead and once when it was needed; a line written for one moment kept for ever; the same words
     in another manner played from what was kept for the first; and a line whose sound arrived
     after the test was closed, played to an empty room. */
  test('lines are made ahead and once, kept by manner, and never said after the end', async ({ page }) => {
    await stock(page);
    await lend(page);
    const asked = [];
    let slow = null;
    await page.route('**/functions/v1/speak?*', async (route) => {
      const b = JSON.parse(route.request().postData());
      asked.push(b.text);
      if (slow && b.text === slow.text) await slow.until;
      return route.fulfill({ status: 200, contentType: 'audio/pcm;rate=24000', body: Buffer.alloc(2400) }).catch(() => {});
    });
    const kept = () => page.evaluate(async () => (await (await caches.open('tts-v3')).keys()).map(r => new URL(r.url).pathname));
    const go = (manner) => page.evaluate((manner) => {
      delete testAloud.say;
      window.__write = b => b.kind === 'hello' ? 'A hello for now.' : '';
      GATEWAY = { enabled: true, tts: { enabled: false, voice: 'marin', aloud: true, manner } };
      cloudSession = async () => ({ access_token: 'reader' });
      window.__device = 0; speechSynthesis.speak = () => { window.__device++; };
      aloudStop(); aloudStart([{ w: 'gaunt', d: 'Thin and hollow-looking.' }]);
    }, manner);
    await page.locator('.dest[data-dest="study"]').click();
    await go('strict');
    await turn(page);
    await expect.poll(() => page.evaluate(() => aloudMaking + aloudQueue.length)).toBe(0);
    expect(asked, 'a line was bought twice').toHaveLength(new Set(asked).size);
    expect(asked).toContain('It means: Thin and hollow-looking.');       // made before it was needed
    const n = asked.length, keys = await kept();
    expect(keys.filter(k => k.includes('/strict/')).length, 'not kept, or the hello was').toBe(n - 1);
    await page.locator('[data-al="tell"]').click();
    await expect.poll(() => page.evaluate(() => A.state)).toBe('marked');
    expect(asked, 'the answer was made ahead and asked for again').toHaveLength(n);

    let release; slow = { text: 'What does “gaunt” mean?', until: new Promise(r => { release = r; }) };
    await go('warm');
    await expect.poll(() => asked.filter(t => t === slow.text).length, 'another manner is another sound').toBe(2);
    await page.evaluate(() => { window.__played = 0; const c = aiCtx, f = c.createBufferSource.bind(c); c.createBufferSource = () => { window.__played++; return f(); }; });
    await expect.poll(() => page.evaluate(() => A.shown)).toBe(true);     // waiting on the question's sound
    const before = await page.evaluate(() => window.__played);
    await page.locator('#fc-x').click();
    release();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__played), 'said after the deck was closed').toBe(before);
    expect(await page.evaluate(() => window.__device)).toBe(0);
  });

  /* Fault: closing the deck mid-line, and the line's end then moving a test nobody is taking. */
  test('closing the deck ends the test, and nothing said after moves it', async ({ page }) => {
    await stock(page);
    await lend(page, { hold: true });
    await page.locator('.dest[data-dest="study"]').click();
    await page.evaluate(() => aloudStart([W.find(x => x.d)]));
    await expect.poll(() => page.evaluate(() => A && A.state)).toBe('speaking');
    await page.locator('#fc-x').click();
    expect(await page.evaluate(() => A)).toBeNull();
    await page.evaluate(() => window.__finish());
    await expect(page.locator('#fc')).toBeHidden();
  });
});

/* Fault: the booklet offered a spoken test only when the natural voice was on (it started from
   cloudOn(), the voice's switch), so turning the voice off to let the device read the cards took
   the tests away even with the console's tests switch on. The gateway's tts.aloud is that
   switch; the voice's own flag must not matter. */
test('a spoken test is offered on the tests switch alone, whatever the voice is set to', async ({ page }) => {
  await stock(page);
  const r = await page.evaluate(() => ({
    voiceOff: aloudAllowed({ tts: { enabled: false, aloud: true } }),
    testsOff: aloudAllowed({ tts: { enabled: true, aloud: false } }),
    noGateway: aloudAllowed({ enabled: false }),
  }));
  expect(r).toEqual({ voiceOff: true, testsOff: false, noGateway: false });
});

/* Fault: Aloud is offered only by the gateway's answer, and the picker was drawn once, when
   Study opened. Opened before the answer came, it had no Aloud until the reader left Study and
   came back. The answer now redraws the picker, keeping what was ticked — but never what is on
   screen instead of it: a deck being turned must not be thrown back to the picker. */
test('Aloud appears on an open picker when the gateway answers, and a deck is left alone', async ({ page }) => {
  await stock(page);
  await page.locator('.dest[data-dest="study"]').click();
  await expect(page.locator('#fc .seg button[data-front="aloud"]'), 'offered before any answer').toHaveCount(0);
  await page.locator('#fc-all').click();
  const ticked = await page.locator('#fc-go').textContent();
  await page.evaluate(() => { testAloud = { answer: async () => ({ verdict: 'right' }) }; gatewayShow(); });
  await expect(page.locator('#fc .seg button[data-front="aloud"]'), 'the answer came and Aloud did not').toHaveCount(1);
  expect(await page.locator('#fc-go').textContent(), 'the redraw lost what was ticked').toBe(ticked);

  await page.locator('#fc-go').click();                    /* a deck of The word */
  await expect(page.locator('#fc-go')).toHaveCount(0);
  const card = await page.locator('#fc').innerHTML();
  await page.evaluate(() => gatewayShow());
  expect(await page.locator('#fc').innerHTML(), 'a deck in progress was redrawn').toBe(card);
});

/* Fault: the gateway was asked only after the reader's words had loaded, so its answer — and
   Aloud with it — waited behind the whole booklet. It is asked as the words start loading. */
test('the gateway is asked while the words load, not after', async ({ page }) => {
  await stock(page);
  const order = await page.evaluate(async () => {
    const seen = [], load = store.load;
    store.load = async (d) => { seen.push('words asked'); await new Promise(r => setTimeout(r, 300)); seen.push('words in'); return load.call(store, d); };
    loadGateway = async () => { seen.push('gateway asked'); };
    await apply(SEED);
    store.load = load;
    return seen;
  });
  expect(order.indexOf('gateway asked'), 'the gateway waited for the words').toBeLessThan(order.indexOf('words in'));
  expect(order.filter(x => x === 'gateway asked'), 'asked twice').toHaveLength(1);
});

/* Fault: with the gateway asked before the words are in, the layout remembered from the last
   answer is now applied after it — and a booklet with no accounts, told "manual", was turned
   to the remembered automatic layout, offering enrichment with nobody behind it. */
test('a remembered automatic layout does not overturn a booklet with no gateway', async ({ page }) => {
  await stock(page);
  await page.evaluate(() => localStorage.setItem('vocab-enrich-mode', 'auto'));
  await page.reload();
  await page.locator('.card').first().waitFor();
  expect(await page.evaluate(() => document.body.classList.contains('auto-enrich')), 'automatic with no gateway').toBe(false);
});

/* Still slipping: each test's results kept per word, and the words that keep going wrong
   offered at the end of a test, to test just those. */
test.describe('still slipping', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  const history = page => page.evaluate(() => JSON.parse(localStorage.getItem('vocab-aloud-history') || '{}'));

  /* Faults: results not kept, so the list can never fill; a word never asked kept as a miss,
     so finishing early fills the list with words nobody was tested on; and a word's history
     growing without end, when the rule only ever looks at three. */
  test('each test adds what it gave each word asked, and only the last three are kept', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [w0, w1, w2] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    await startWith(page, [w0, w1, w2]);
    await mark(page, 'missed');
    await page.evaluate(() => aloudNext());
    await turn(page);
    await mark(page, 'hint');
    await page.locator('[data-al="finish"]').click();
    expect(await history(page)).toEqual({ [w0]: ['missed'], [w1]: ['hint'] });
    expect((await history(page))[w2], 'a word never asked was kept as a result').toBeUndefined();

    /* three more tests of w0 alone: the oldest falls off */
    for (const r of ['got', 'hint', 'missed']) {
      await startWith(page, [w0]);
      await mark(page, r);
      await page.evaluate(() => aloudNext());
      await expect(page.locator('.al-res')).toBeVisible();
    }
    expect((await history(page))[w0]).toEqual(['got', 'hint', 'missed']);
  });

  /* Since December 2026 the spoken test shares the card test's Slipping pile. Faults: it kept
     its own rule (two bad results in three tests), so "slipping" meant one thing here and
     another in the picker; a ticked word it found slipping kept its ✓, because this test only
     ever added ticks; and a word never ticked was called slipping, when it is only not
     learned yet. A hint counts as a miss: it was not right first time. */
  test('a ticked word hinted goes into Slipping and loses its tick; one never ticked does not', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b] = await page.evaluate(() => W.filter(x => x.d).slice(0, 2).map(x => x.w));
    await page.locator(`.card[data-w="${a}"] .mark`).click();
    await startWith(page, [a, b]);
    await mark(page, 'hint');
    await page.evaluate(() => aloudNext());
    await turn(page);
    await mark(page, 'missed');
    await page.evaluate(() => aloudNext());
    await expect(page.locator('.al-res')).toBeVisible();
    expect(await page.evaluate(() => slipWords().map(x => x.w))).toEqual([a]);
    await expect(page.locator(`.card[data-w="${a}"] .mark`)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-al="again"]')).toHaveText('Test the one still slipping again');
    await page.locator('[data-al="again"]').click();
    await turn(page);
    expect(await page.evaluate(() => A.words.map(x => x.w))).toEqual([a]);
  });

  /* Fault: right first time in the spoken test did not count towards leaving the pile, so a
     word could only ever leave it through the cards. */
  test('right first time counts towards leaving Slipping', async ({ page }) => {
    await stock(page);
    await lend(page);
    const a = await page.evaluate(() => W.filter(x => x.d)[0].w);
    await page.evaluate(a => localStorage.setItem('vocab-slipping',
      JSON.stringify({ [a]: { since: '2026-01-01', right: 0, last: null } })), a);
    await startWith(page, [a]);
    await mark(page, 'got');
    await page.evaluate(() => aloudNext());
    await expect(page.locator('.al-res')).toBeVisible();
    expect(await page.evaluate(a => slipOf(a).right, a)).toBe(1);
  });

  /* Fault: a reader's first test told about a "last time" there never was, or every word
     labelled "first time" when there is nothing for the label to be different from. */
  test('a first test shows no comparison, no labels and nothing slipping', async ({ page }) => {
    await stock(page);
    await lend(page);
    await page.evaluate(() => localStorage.removeItem('vocab-aloud-history'));
    await begin(page);
    await turn(page);
    await mark(page, 'missed');
    await page.locator('[data-al="finish"]').click();
    await expect(page.locator('.al-res')).toBeVisible();
    await expect(page.locator('.al-cmp')).toHaveCount(0);
    await expect(page.locator('.al-ch')).toHaveCount(0);
    await expect(page.locator('[data-al="again"]')).toHaveCount(0);
    await expect(page.locator('.al-res li').first().locator('.al-trail i')).toHaveCount(1);
  });

  /* One word slipping that is not in the test, so the end has a slipping test to offer. */
  const slipping = page => page.evaluate(() => {
    const w = W.filter(x => x.d).at(-1).w;
    localStorage.setItem('vocab-slipping', JSON.stringify({ [w]: { since: '2026-01-01', right: 0, last: null } }));
    return w;
  });

  /* Faults, from a reader's screen (December 2026): with no word asked the end was "How it went"
     over every word with Not asked against it, the count saying the same once more, and a
     greyed-out "Nothing to tick" in green, the heaviest thing on the screen and one that could
     not be pressed. It says no word was asked, and the next thing to do is the filled button. */
  test('with no word asked, the end says so and offers the slipping test, filled', async ({ page }) => {
    await stock(page);
    await lend(page);
    await slipping(page);
    expect(await page.evaluate(() => slipWords().length)).toBe(1);
    const ws = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    await startWith(page, ws);
    await page.locator('[data-al="finish"]').click();
    await expect(page.locator('.al-res .fc-h')).toHaveText('No word was asked');
    await expect(page.locator('.al-res .fc-sub')).toHaveText('The test ended before the first one.');
    await expect(page.locator('.al-res li'), 'a list of words not asked').toHaveCount(0);
    await expect(page.locator('.al-res button[disabled]'), 'a button that cannot be pressed').toHaveCount(0);
    await expect(page.locator('[data-al="tick"]')).toHaveCount(0);
    const acts = page.locator('.al-acts button');
    await expect(acts).toHaveCount(2);
    await expect(acts.first()).toHaveAttribute('data-al', 'again');
    await expect(acts.first(), 'the next thing to do is not the filled one').toHaveClass(/fc-know/);
    await expect(acts.nth(1)).toHaveAttribute('data-al', 'back');
  });

  /* Faults: the count under the heading stood left of it, its 44ch box pinned to the column's
     left edge; and the actions were a half-width slipping button alone, over Back and Tick side
     by side, so the three read as a row with one missing. They are one column as wide as the
     list, the next thing to do first and the only one filled. */
  test('after a result, the count is under the heading and the actions are one column, the next first', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await stock(page);
    await lend(page);
    await slipping(page);
    const ws = await page.evaluate(() => W.filter(x => x.d).slice(0, 2).map(x => x.w));
    await startWith(page, ws);
    await mark(page, 'got');
    await page.evaluate(() => aloudNext());
    await turn(page);
    await mark(page, 'missed');
    await page.evaluate(() => aloudNext());
    await expect(page.locator('.al-res .fc-h')).toHaveText('How it went');
    await expect(page.locator('.al-res li')).toHaveCount(2);
    const mid = b => b.x + b.width / 2;
    const [h, sub] = await Promise.all([page.locator('.al-res .fc-h').boundingBox(), page.locator('.al-res .fc-sub').boundingBox()]);
    expect(Math.abs(mid(sub) - mid(h)), 'the count is off the heading\'s centre').toBeLessThan(2);

    const acts = page.locator('.al-acts button');
    expect(await acts.evaluateAll(bs => bs.map(b => b.dataset.al))).toEqual(['tick', 'again', 'back']);
    await expect(page.locator('.al-acts .fc-know'), 'more than one filled').toHaveCount(1);
    await expect(acts.first()).toHaveClass(/fc-know/);
    const list = await page.locator('.al-res ol').boundingBox();
    for (const b of await acts.evaluateAll(bs => bs.map(b => { const r = b.getBoundingClientRect(); return { x: r.x, w: r.width, y: r.y }; }))) {
      expect(Math.abs(b.w - list.width), 'a button not as wide as the list').toBeLessThan(2);
      expect(Math.abs(b.x - list.x)).toBeLessThan(2);
    }
    const ys = await acts.evaluateAll(bs => bs.map(b => b.getBoundingClientRect().y));
    expect(ys[0] < ys[1] && ys[1] < ys[2], 'not one under another').toBe(true);
  });
});

/* Against last time: the end of a test compares with the last time these words were asked,
   and each word shows its last three results, this test's outlined. */
test.describe('against last time', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  /* Runs a test of exactly these words, marks each with its result, and lets it end. */
  async function run(page, words, results) {
    await startWith(page, words);
    for (let i = 0; i < words.length; i++) {
      if (i) await turn(page);
      await mark(page, results[i]);
      await page.evaluate(() => aloudNext());
    }
    await expect(page.locator('.al-res')).toBeVisible();
  }
  const rows = page => page.locator('.al-res ol li');

  /* Faults: compared with this test rather than the one before it (it is recorded first, so
     "last time" read afterwards is this time, and every test reads "the same as"); the count
     taken from the wrong end of the history; the squares in the wrong order or without this
     test's outlined; learned and slipped swapped; and on a phone, the squares pushed off the
     word's line. */
  test('says how this test compares, and shows each word moving', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b, c] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    await page.evaluate(({ a, b, c }) => localStorage.setItem('vocab-aloud-history', JSON.stringify({
      [a]: ['missed', 'hint'],      // last time wrong, now right: learned
      [b]: ['hint', 'got'],         // last time right, now wrong: slipped
      [c]: ['missed', 'missed'],    // last time wrong, now right: learned; and its oldest is
                                    // wrong too, so counting from the wrong end gives 0, not 1
    })), { a, b, c });
    await run(page, [a, b, c], ['got', 'hint', 'got']);

    await expect(page.locator('.al-cmp')).toHaveText('2 of 3 right first time, up from 1 when you last tested these.');
    await expect(page.locator('.al-cmp b')).toHaveText('up from 1');
    const r = rows(page);
    await expect(r.nth(0).locator('.al-ch')).toHaveText('learned');
    await expect(r.nth(1).locator('.al-ch')).toHaveText('slipped');
    await expect(r.nth(0).locator('.al-trail i')).toHaveCount(3);
    expect(await r.nth(0).locator('.al-trail i').evaluateAll(is => is.map(i => i.className)))
      .toEqual(['t-missed', 't-hint', 't-got now']);
    expect(await r.nth(1).locator('.al-trail i').evaluateAll(is => is.map(i => i.className)))
      .toEqual(['t-hint', 't-got', 't-hint now']);
    for (let i = 0; i < 3; i++) {
      const box = await r.nth(i).evaluate(li => {
        const top = s => Math.round(li.querySelector(s).getBoundingClientRect().top + li.querySelector(s).getBoundingClientRect().height / 2);
        return [Math.abs(top('.al-trail') - top('.al-m')), li.scrollWidth - li.clientWidth];
      });
      expect(box[0], 'the squares are not on the word\'s line').toBeLessThan(4);
      expect(box[1], 'the row runs off the side').toBe(0);
    }
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('vocab-aloud-history')))[a]).toEqual(['missed', 'hint', 'got']);
  });

  /* Faults: words with no last time counted as last time wrong, so a test of new words reads
     as a great improvement; and the headline claiming every word was compared. */
  test('compares only the words that had a last time, and says so', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b, c] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    await page.evaluate(({ a }) => localStorage.setItem('vocab-aloud-history', JSON.stringify({ [a]: ['got'] })), { a });
    await run(page, [a, b, c], ['got', 'got', 'missed']);
    await expect(page.locator('.al-cmp')).toHaveText('2 of 3 right first time. Of the 1 you had tested before, 1 right, the same as last time.');
    await expect(rows(page).nth(1).locator('.al-ch')).toHaveText('first time');
    await expect(rows(page).nth(0).locator('.al-ch')).toHaveCount(0);
  });

  /* Faults: signed in, still kept on the device, so a phone and a laptop compare with
     different last times; what this device kept before the move thrown away, or adopted for a
     word no longer in the booklet; the device copy dropped before the account has the results,
     so a failed save loses them; and the column used before aloud-results.sql has made it. */
  test('signed in, the results go to the account, carrying what the device had', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b, c] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    const key = 'vocab-aloud-history';
    await page.evaluate(({ a, b, c, key }) => {
      cloudStore.takeTested([{ w: a, tested: ['missed', 'missed'] }, { w: b, tested: [] }]);
      store = cloudStore;
      localStorage.setItem(key, JSON.stringify({ [a]: ['got'], [c]: ['hint'], gone: ['missed'] }));
      window.__saved = []; window.__realSave = cloudStore.saveTested;
      cloudStore.saveTested = async (t) => { window.__saved.push(JSON.parse(JSON.stringify(t))); Object.assign(cloudStore.tested, t); return true; };
    }, { a, b, c, key });
    await run(page, [a, b], ['got', 'hint']);
    await expect(page.locator('.al-cmp')).toHaveText('1 of 2 right first time. Of the 1 you had tested before, 1 right, up from 0.');
    expect(await page.evaluate(() => window.__saved)).toEqual([{ [a]: ['missed', 'missed', 'got'], [b]: ['hint'], [c]: ['hint'] }]);
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();

    await page.evaluate(({ c, key }) => {
      localStorage.setItem(key, JSON.stringify({ [c]: ['hint'] }));
      cloudStore.saveTested = window.__realSave;   // the real one: no database here, so it fails
    }, { c, key });
    await run(page, [a], ['got']);
    await expect.poll(() => page.evaluate(() => document.getElementById('sync').textContent)).toContain('did not reach your account');
    expect(await page.evaluate((k) => localStorage.getItem(k), key)).not.toBeNull();

    await page.evaluate(({ key }) => { cloudStore.takeTested([{ w: 'x' }]); localStorage.removeItem(key); }, { key });
    expect(await page.evaluate(() => cloudStore.testedCol)).toBe(false);
    await run(page, [b], ['got']);
    expect(JSON.parse(await page.evaluate((k) => localStorage.getItem(k), key))).toEqual({ [b]: ['got'] });
  });
});

test.describe('the hint\'s picture', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  const PHOTO = { src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Loom.jpg/500px-Loom.jpg', by: 'A', lic: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:Loom.jpg' };
  const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAADklEQVR4nGNoQAIMODkAXzYSAY5zHKsAAAAASUVORK5CYII=', 'base64');

  /* Two cards of the reader's own: the first is asked what it means, the second which word. */
  async function two(page, first = {}, second = {}) {
    await page.route(/https:\/\/(upload|thumb)\.wikimedia\.org\/.*/, r => r.fulfill({ body: PIXEL, contentType: 'image/png' }));
    await stock(page);
    await lend(page);
    const base = { p: 'noun', a: 'عربي', i: JSON.stringify(PHOTO) };
    await startWith(page, [
      { ...base, w: 'stipulation', d: 'A specific condition attached to an agreement.', e: 'She accepted the job with one *stipulation*: she would never work weekends.', ...first },
      { ...base, w: 'persevere', p: 'verb', d: 'To keep going despite difficulty.', e: 'He *persevered* through three rejections before the paper was accepted.', ...second },
    ]);
  }
  const hint = async page => { await page.locator('[data-al="hint"]').click(); await turn(page); };

  /* Faults: no picture with the hint; the picture narrower than the words at some width; and the
     picture left up once the word is marked. */
  test('the hint comes with the card\'s picture, under the words and as wide', async ({ page }) => {
    await two(page);
    await hint(page);
    const img = page.locator('.al-pic img');
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', PHOTO.src);
    const [s, pic] = await Promise.all([page.locator('.al-said').boundingBox(), img.boundingBox()]);
    expect(pic.y).toBeGreaterThanOrEqual(s.y + s.height);
    expect(Math.abs(pic.width - s.width)).toBeLessThan(2);
    await page.setViewportSize({ width: 1280, height: 800 });
    const [s2, pic2] = await Promise.all([page.locator('.al-said').boundingBox(), img.boundingBox()]);
    expect(Math.abs(pic2.width - s2.width)).toBeLessThan(2);
    expect(Math.abs(pic2.x - s2.x)).toBeLessThan(2);
    await page.setViewportSize(PHONE);
    await answer(page, 'right');
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('With a hint');
    await expect(page.locator('.al-pic')).toHaveCount(0);
  });

  /* Fault: asked which word, the picture's name, read out by a screen reader, is the word. */
  test('asked which word it is, the picture does not name it', async ({ page }) => {
    await two(page);
    await mark(page, 'got');
    await page.evaluate(() => aloudNext());
    await turn(page);
    await hint(page);
    await expect(page.locator('.al-pic img')).toHaveAttribute('alt', 'The picture for this word');
  });

  /* Faults: a two-meaning card's picture shown beside a sentence that uses the other meaning
     (loom: a weaving loom, and "Dark clouds loomed"); and a picture with pictures switched off. */
  test('no picture on a card with two meanings, nor with pictures off; the sentence still comes', async ({ page }) => {
    await two(page, { d: 'A machine for weaving cloth. As a verb: to appear large and threatening.' });
    await hint(page);
    expect(await lastSaid(page)).toContain('Here it is in a sentence');
    await expect(page.locator('.al-pic')).toHaveCount(0);
    await page.locator('[data-al="tell"]').click();
    await page.evaluate(() => { aloudNext(); document.body.classList.add('nopics'); });
    await turn(page);
    await hint(page);
    expect(await lastSaid(page)).toContain('left out');
    await expect(page.locator('.al-pic')).toHaveCount(0);

    const seen = await page.evaluate(() => [
      'A machine for weaving cloth. As a verb: to appear large and threatening.',
      'Fragrant smoke burned in worship. As a verb (stress the second syllable): to enrage.',
      'A place of refuge and safety; also the holiest part of a temple or church.',
      'A permanent fund given to support an institution. Also, a natural gift a person is born with.',
      'A specific condition attached to an agreement.',
      'Hard to believe; not convincing.',
      'Also-ran: a loser in a race.',
    ].map(d => twoMeanings({ d })));
    expect(seen).toEqual([true, true, true, true, false, false, false]);
  });

  /* Fault: with the hint in a block of its own, a picture 240 high under it pushed the microphone
     and its buttons below the foot of a 375×812 phone, to be scrolled to while the reader was meant
     to be answering; at 200 it still did, by a pixel. The picture is held to 180 on a phone. A
     long sentence and two linked words is the most a hint holds. */
  test('on a phone a long hint and its picture leave the microphone and its buttons in view', async ({ page }) => {
    await page.route(/https:\/\/(upload|thumb)\.wikimedia\.org\/.*/, r => r.fulfill({ body: PIXEL, contentType: 'image/png' }));
    await stock(page);
    await lend(page);
    /* any two words of the pack: a linked word is listed only if it is in the reader's words */
    await page.evaluate(() => { linkSet('stipulation', 'abrupt', 'means', true); linkSet('stipulation', 'blunt', 'means', true); });
    await startWith(page, [{ p: 'noun', a: 'عربي', i: JSON.stringify(PHOTO), w: 'stipulation', d: 'A specific condition attached to an agreement.',
      e: 'She accepted the job with one *stipulation*: she would never work weekends, holidays or evenings.' }, 'gaunt']);
    await hint(page);
    await expect(page.locator('.al-clue .near')).toHaveText('Close in meaning: abrupt, blunt');
    await expect(page.locator('.al-pic img')).toBeVisible();
    const [dock, body] = await Promise.all([page.locator('.al-dock').boundingBox(), page.locator('#fc-body').boundingBox()]);
    expect(dock.y + dock.height, 'the microphone is under the foot of the screen').toBeLessThanOrEqual(Math.min(body.y + body.height, PHONE.height));
  });

  /* Fault: the screen, taller than a phone with the words, the picture and the buttons, centred
     past its height so its top ran under the count and Close. */
  test('a tall screen scrolls from the top instead of running under the count and Close', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await two(page);
    await hint(page);
    const [top, talk] = await Promise.all([page.locator('.fc-top').boundingBox(), page.locator('.al-talk').boundingBox()]);
    expect(talk.y, 'the words ran up under the count').toBeGreaterThanOrEqual(top.y + top.height);
    await page.locator('[data-al="tell"]').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-al="tell"]')).toBeInViewport();
  });
});

/* ---- the open microphone ----
   What is heard is made here, a piece at a time, so that a second and a half of quiet takes no
   time and is the same every time. One test at the end goes through the browser's own sound. */
const GAUNT = { w: 'gaunt', d: 'Thin and hollow-looking.' };
async function ears(page, words = [GAUNT]) {
  await page.setViewportSize(PHONE);
  await stock(page);
  await lend(page);
  await startWith(page, words);
  await page.evaluate(() => {
    window.__files = []; earTap = async () => {};
    const hz = aiAudioCtx().sampleRate, dt = 1024 / hz * 1000;
    /* loudness over time, as noise: quiet is a room, speech dips between syllables, a fan does not */
    window.__hear = (ms, level) => { for (let t = 0; t < ms; t += dt) if (A) earHear(A, Float32Array.from({ length: 1024 }, () => (Math.random() - .5) * 3.46 * level(t)), dt); };
    window.__room = .002;
    window.__quiet = ms => __hear(ms, () => __room);
    window.__talk = ms => __hear(ms, t => __room + (t % 220 < 150 ? .1 : .004));
    window.__secs = i => (__files[i].size - 44) / 2 / Math.round(hz / 2);
    A.mic = { getTracks: () => [] }; aloudPaint(); __quiet(1000);
  });
}
const asked = page => page.evaluate(() => window.__asked.length);
const state = page => page.evaluate(() => A.state);

/* Faults: an answer that is never sent, now that nobody lets go of a button; one sent before it
   is over; a cup put down on the table marked as a wrong answer; and a first syllable lost. */
test('a pause sends what was said, and a knock is not an answer', async ({ page }) => {
  await ears(page);
  await page.evaluate(() => { __hear(120, () => .2); });
  expect(await state(page)).toBe('hearing');
  await page.evaluate(() => __quiet(2000));
  expect([await state(page), await asked(page)], 'a knock').toEqual(['listening', 0]);
  await expect(page.locator('.al-state')).toHaveText('Your turn. Just speak');
  await page.evaluate(() => { window.__judge = () => new Promise(() => {}); __quiet(5000); __talk(1000); });
  await expect(page.locator('.al-state')).toHaveText('Hearing you');
  await expect(page.locator('.al-mic')).toHaveClass(/\bon\b/);
  await page.evaluate(() => __quiet(1200));
  expect(await asked(page), 'sent in the middle of a thought').toBe(0);
  await page.evaluate(() => __quiet(500));
  expect(await asked(page)).toBe(1);
  await expect(page.locator('.al-state')).toHaveText('Checking');
  const r = await page.evaluate(() => ({ s: __secs(0), type: __files[0].type }));
  expect(r.type).toBe('audio/wav');
  expect(r.s, 'not the half second before it, or all the quiet after').toBeGreaterThan(1.5);
  expect(r.s).toBeLessThan(2);
});

/* Fault, seen in the mockup: somebody who stopped to think was marked on the first half of their
   answer. Carrying on gives that check up, and the whole is sent. */
test('carrying on while it is checked sends the whole answer', async ({ page }) => {
  await ears(page);
  await page.evaluate(() => { window.__back = []; window.__judge = () => new Promise(r => __back.push(r)); __talk(1000); __quiet(1700); __talk(1000); });
  expect(await state(page)).toBe('hearing');
  await page.evaluate(() => __back[0]({ heard: 'half of it', verdict: 'wrong', why: '' }));
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => [A.state, A.hint, A.you]), 'marked on half an answer').toEqual(['hearing', false, '']);
  await page.evaluate(() => __quiet(1700));
  expect(await asked(page)).toBe(2);
  expect(await page.evaluate(() => __secs(1) - __secs(0)), 'the first half was left out').toBeGreaterThan(2);
  await page.evaluate(() => __back[1]({ heard: 'all of it', verdict: 'right', why: '' }));
  await expect.poll(() => page.evaluate(() => A.marks)).toEqual({ gaunt: 'got' });
});

/* Faults, seen in the mockup: a fan listened to for half a minute and sent; a reader who could
   not be heard over it; and an answer thrown away because a fan came on in the middle of it. */
test('a steady sound is the room, and the reader is heard over it', async ({ page }) => {
  await ears(page);
  await page.evaluate(() => { window.__judge = () => new Promise(() => {}); window.__room = .035; __quiet(6000); });
  expect([await state(page), await asked(page)], 'a fan').toEqual(['listening', 0]);
  await page.evaluate(() => { __hear(1200, t => .035 + (t % 220 < 150 ? .16 : 0)); __quiet(1700); });
  expect(await asked(page), 'not heard over the fan').toBe(1);

  await page.evaluate(() => { A.ear = null; A.levels = []; A.state = 'listening'; aloudPaint(); window.__room = .002; __quiet(1000); __talk(1500); window.__room = .035; __quiet(4000); });
  expect(await asked(page), 'the answer was lost to the fan').toBe(2);
});

/* Faults: the booklet's own voice heard as an answer; and somebody listened to who had muted
   themselves. (Gone to another page, the test ends: see "leaving the app ends the test".) */
test('nothing is heard but on the turn, and unmuted', async ({ page }) => {
  await ears(page);
  const deaf = async how => { await page.evaluate(() => { __talk(1500); __quiet(2000); }); expect(await asked(page), how).toBe(0); };
  await page.evaluate(() => { A.state = 'speaking'; aloudPaint(); });
  await deaf('while a line is said');
  await page.evaluate(() => { A.state = 'listening'; aloudPaint(); aloudMute(); });
  await deaf('muted');
  await page.evaluate(() => { aloudMute(); __talk(1500); __quiet(2000); });
  expect(await asked(page), 'and not heard again once unmuted').toBe(1);
});

/* The page hidden, as a phone hides it when the app is minimised or the screen locks. */
const hide = (page, on) => page.evaluate(on => {
  if (on) Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); else delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'));
}, on);

/* Fault, asked about on a phone: a test left by minimising the app went on. Only the listening
   stopped: the microphone stayed open, the next word came up after the pause and was said to
   nobody, with its lines made on the way. Hidden, the test ends as Finish here ends it, lets the
   microphone go, says nothing more, and the reader comes back to how it went. */
test('leaving the app ends the test, lets the microphone go, and shows how it went', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stock(page);
  await lend(page, { pause: 300 });
  await startWith(page, [GAUNT, { w: 'wan', d: 'Pale and looking ill.' }]);
  await page.evaluate(() => { window.__stops = 0; earTap = async () => {}; A.mic = { getTracks: () => [{ stop: () => window.__stops++ }] }; });
  await answer(page, 'right');
  await expect.poll(() => state(page)).toBe('marked');
  const before = (await said(page)).length;
  await hide(page, true);
  await page.waitForTimeout(800);                       // past the pause before the next word
  expect(await page.evaluate(() => [A.ended, A.end, window.__stops]), 'the test went on, or kept the microphone').toEqual([true, 'away', 1]);
  expect((await said(page)).length, 'the next word was said to nobody').toBe(before);
  await hide(page, false);
  await expect(page.locator('.al-res .fc-h')).toHaveText('The test stopped when you left it');
  await expect(page.locator('.al-res .fc-sub')).toHaveText('1 got it · 1 not asked');
});

/* Fault the line above could make: on Android the first ask for the microphone may be the
   phone's own screen, which would hide the page (a precaution; not seen). Ended then, a test could never start. */
test('the page hidden while the microphone is asked for does not end the test', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stock(page);
  await lend(page);
  await page.locator('.dest[data-dest="study"]').click();
  await page.evaluate(() => {
    window.__keep = testAloud; testAloud = null; earTap = async () => {};   /* the real ask, from here to the answer */
    navigator.mediaDevices.getUserMedia = () => new Promise(r => { window.__grant = r; });
    aloudStop(); aloudStart([W.find(x => x.d)]);
    testAloud = window.__keep;
  });
  await expect.poll(() => page.evaluate(() => !!window.__grant)).toBe(true);
  await hide(page, true);
  await hide(page, false);
  await page.evaluate(() => window.__grant({ getTracks: () => [] }));
  await turn(page);
  expect(await page.evaluate(() => A.ended)).toBe(false);
});

/* Fault: after a check that failed, the next answer sent with the last one in front of it. */
test('after an answer that could not be checked, the next one is sent alone', async ({ page }) => {
  await ears(page);
  await page.evaluate(() => { window.__next = { fail: 'no', status: 502 }; __talk(3000); __quiet(1700); });
  await expect(page.locator('.al-note')).toContainText('Nothing has been marked');
  await page.evaluate(() => { window.__judge = () => new Promise(() => {}); __quiet(500); __talk(800); __quiet(1700); });
  expect(await asked(page)).toBe(2);
  expect(await page.evaluate(() => __secs(1))).toBeLessThan(2);
});

/* Fault: a television sending the same half minute over and over, each one paid for. */
test('talk that never stops is sent once', async ({ page }) => {
  await ears(page);
  await page.evaluate(() => { window.__judge = () => new Promise(() => {}); __talk(45000); });
  expect(await asked(page)).toBe(1);
  expect(await page.evaluate(() => __secs(0))).toBeLessThan(32);
});

/* Faults: the screen drawn again each time somebody is heard, so that a press across it is lost;
   and the asks shut while the room is noisy. */
test('the buttons work while somebody is being heard', async ({ page }) => {
  await ears(page);
  const r = await page.evaluate(() => { const b = document.querySelector('[data-al="hint"]'); __talk(600); const on = A.state; __quiet(1000); return [on, b.isConnected, b.disabled]; });
  expect(r).toEqual(['hearing', true, false]);
  await page.locator('[data-al="hint"]').click();
  await turn(page);
  expect(await page.evaluate(() => [A.hint, window.__asked.length])).toEqual([true, 0]);
});

/* Faults: a quick press that did nothing, one in three of them in the mockup; somebody with the
   old habit of holding it muted in order to answer; no way to do it from a keyboard; and a
   microphone that does not say what it is. */
test('a press mutes, a long one does not, and the keyboard can', async ({ page }) => {
  await ears(page);
  const mic = page.locator('.al-mic'), says = page.locator('.al-hint2'), muted = () => page.evaluate(() => A.muted);
  await expect(says).toHaveText('Mic on · press to mute');
  for (let i = 1; i <= 20; i++) { await mic.click(); expect(await muted(), `press ${i}`).toBe(i % 2 === 1); }
  await mic.click();
  await expect(says).toHaveText('Muted · press to unmute');
  await expect(mic).toHaveAttribute('aria-label', 'Unmute me');
  await expect(page.locator('.al-state')).toHaveText('You are muted');
  await mic.click();

  const b = await mic.boundingBox();
  await page.mouse.move(b.x + 40, b.y + 40);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  expect(await muted(), 'held, as it used to be').toBe(false);
  await expect(says).toHaveText('No need to hold. Just speak');
  await expect(says).toHaveText('Mic on · press to mute', { timeout: 4000 });
  await page.mouse.click(b.x + 40, b.y + 40, { button: 'right' });
  expect(await muted(), 'the other button').toBe(false);

  await page.locator('.al-q').click();
  await page.keyboard.press('Space');
  expect(await muted()).toBe(true);
  await mic.focus();
  await page.keyboard.press('Space');
  expect(await muted(), 'once, and not twice, on the button itself').toBe(false);
  await mic.focus();
  await page.keyboard.press('Enter');
  expect(await muted()).toBe(true);
  await page.locator('[data-al="hint"]').focus();
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => [A.hint, A.muted]), 'the space bar on Hint is Hint').toEqual([true, true]);
});

/* Faults: an answer thrown away by muting as soon as it was said, which is how it is used in a
   noisy room; and "Hearing you" left on the screen of somebody who is muted. */
test('muted as soon as it is said, the answer goes at once', async ({ page }) => {
  await ears(page);
  await page.evaluate(() => { window.__judge = () => new Promise(r => { window.__back = r; }); __talk(120); });
  await page.locator('.al-mic').click();
  expect(await asked(page), 'a cough').toBe(0);
  await expect(page.locator('.al-state')).toHaveText('You are muted');
  await page.locator('.al-mic').click();
  await page.evaluate(() => __talk(900));
  await page.locator('.al-mic').click();
  expect(await asked(page)).toBe(1);
  await page.evaluate(() => { __talk(2000); __back({ heard: 'thin', verdict: 'right', why: '' }); });
  await expect.poll(() => page.evaluate(() => [A.marks, A.muted, window.__asked.length])).toEqual([{ gaunt: 'got' }, true, 1]);
});

/* Fault: who had agreed to a button they hold put in front of a microphone that is on. */
test('who agreed to the button is told once about the microphone', async ({ page }) => {
  await stock(page);
  await lend(page, { seen: false });
  await page.evaluate(() => { localStorage.setItem('vocab-aloud-ok', '1'); });
  await begin(page);
  await expect(page.locator('.al-notice')).toContainText('The microphone is on during your turns, with no button to hold.');
});

/* Faults: sound that never gets from the microphone to the booklet, or arrives at the wrong
   speed; a ring that does not move; and the microphone left open after the test. Through the
   browser's own sound, with a tone for a voice. */
test('a real microphone is heard, and let go of', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stock(page);
  await lend(page);
  await startWith(page, [GAUNT]);
  await page.evaluate(() => {
    window.__files = []; window.__judge = () => new Promise(() => {});
    const x = aiAudioCtx(), o = x.createOscillator(), g = x.createGain(), d = x.createMediaStreamDestination(), t = x.currentTime + .6;
    o.frequency.value = 440; g.gain.value = 0; o.connect(g).connect(d); o.start();
    for (let i = 0; i < 5; i++) { g.gain.setValueAtTime(.4, t + i * .2); g.gain.setValueAtTime(0, t + i * .2 + .13); }
    window.__track = d.stream.getTracks()[0]; window.__ring = 0;
    setInterval(() => { const m = document.querySelector('.al-mic'); if (m) window.__ring = Math.max(window.__ring, +m.style.getPropertyValue('--lv')); }, 10);
    A.mic = d.stream; aloudPaint();
  });
  await expect.poll(() => asked(page), { timeout: 8000 }).toBe(1);
  const r = await page.evaluate(async () => {
    const b = await aiAudioCtx().decodeAudioData(await __files[0].arrayBuffer()), c = b.getChannelData(0); let first = -1, last = 0, ups = 0;
    for (let i = 1; i < c.length; i++) { if (Math.abs(c[i]) > .1) { if (first < 0) first = i; last = i; } if (first >= 0 && i < first + b.sampleRate * .1 && c[i - 1] < 0 && c[i] >= 0) ups++; }
    return { hz: ups * 10, said: (last - first) / b.sampleRate };
  });
  expect(r.hz).toBeGreaterThan(400); expect(r.hz).toBeLessThan(480);
  expect(r.said).toBeGreaterThan(.85); expect(r.said).toBeLessThan(1);
  expect(await page.evaluate(() => window.__ring)).toBeGreaterThan(.5);
  await page.locator('#fc-x').click();
  expect(await page.evaluate(() => window.__track.readyState)).toBe('ended');
});

/* A microphone made of a tone, as in the test above: a stream of the page's own sound, and
   d.say() to speak into it, five short beats a little under a second long. */
async function toneMic(page) {
  await page.setViewportSize(PHONE);
  await stock(page);
  await lend(page);
  await startWith(page, [GAUNT]);
  await page.evaluate(() => {
    window.__files = []; window.__judge = () => new Promise(() => {});
    window.__mic = () => {
      const x = aiAudioCtx(), o = x.createOscillator(), g = x.createGain(), d = x.createMediaStreamDestination();
      o.frequency.value = 440; g.gain.value = 0; o.connect(g).connect(d); o.start();
      d.say = () => { const t = x.currentTime + .1; for (let i = 0; i < 5; i++) { g.gain.setValueAtTime(.4, t + i * .2); g.gain.setValueAtTime(0, t + i * .2 + .13); } };
      return d;
    };
    window.__d = __mic(); A.mic = __d.stream; aloudPaint();
  });
}
const STOPPED = 'The microphone has stopped working. Tap the screen to start it again.';

/* Fault, reported from a phone: spoken to, the test did not answer. One way that happens with
   nothing on the screen to say so: the sound stopped by the phone (iPhone Safari after a call or
   Siri), which a page may start again only inside a tap. The reader saw "Your turn. Just speak"
   and a ring that did not move. Now they are told, and a tap starts it again. The phone's rule
   is played here by a resume that does nothing until the tap; that it is the phone's rule, and
   that a phone stops it this way, is not shown here. */
test('a microphone the phone has stopped is said to have, and a tap starts it again', async ({ page }) => {
  await toneMic(page);
  await page.waitForTimeout(2600);
  await expect(page.locator('.al-note'), 'a quiet room taken for a stopped microphone').toHaveCount(0);
  await page.evaluate(async () => { const x = aiAudioCtx(); window.__wake = x.resume.bind(x); x.resume = async () => {}; await x.suspend(); });
  await expect(page.locator('.al-note')).toHaveText(STOPPED, { timeout: 4000 });
  await page.evaluate(() => { aiAudioCtx().resume = window.__wake; });
  await page.locator('.al-q').click();
  await expect(page.locator('.al-note')).toHaveCount(0);
  await page.evaluate(() => __d.say());
  await expect.poll(() => asked(page), { timeout: 8000 }).toBe(1);
});

/* Fault: the microphone taken from the page for good — its track ended, as when another app
   takes it — heard as silence for ever. Said so, and asked for again inside the tap. */
test('a microphone that has gone is said to have, and a tap asks for it again', async ({ page }) => {
  await toneMic(page);
  await page.evaluate(() => {
    window.__d2 = __mic(); navigator.mediaDevices.getUserMedia = async () => __d2.stream;
    __d.stream.getTracks()[0].stop();
  });
  await expect(page.locator('.al-note')).toHaveText(STOPPED, { timeout: 4000 });
  await page.locator('.al-q').click();
  await expect(page.locator('.al-note')).toHaveCount(0);
  expect(await page.evaluate(() => A.mic === __d2.stream), 'not asked for again').toBe(true);
  await page.evaluate(() => __d2.say());
  await expect.poll(() => asked(page), { timeout: 8000 }).toBe(1);
});

/* Fault: the note asks for a tap, and the microphone is where a reader taps. That tap woke it and
   muted them, so they were heard by nobody all the same. With the note up it wakes and no more. */
test('a tap on the microphone wakes it, and does not mute', async ({ page }) => {
  await toneMic(page);
  await page.evaluate(async () => { const x = aiAudioCtx(); window.__wake = x.resume.bind(x); x.resume = async () => {}; await x.suspend(); });
  await expect(page.locator('.al-note')).toHaveText(STOPPED, { timeout: 4000 });
  await page.evaluate(() => { aiAudioCtx().resume = window.__wake; });
  await page.locator('.al-mic').click();
  await expect(page.locator('.al-note')).toHaveCount(0);
  expect(await page.evaluate(() => A.muted), 'woken and muted').toBe(false);
  await page.evaluate(() => __d.say());
  await expect.poll(() => asked(page), { timeout: 8000 }).toBe(1);
});
