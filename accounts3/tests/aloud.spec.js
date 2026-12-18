/* Tested aloud: the booklet asks about the ticked words, the reader holds a button and answers,
 * and each answer is judged.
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
      answer(x, kind) {
        window.__asked.push({ w: x.w, kind });
        const n = window.__next; window.__next = null;
        if (n instanceof Error || (n && n.fail)) return Promise.reject(n.fail ? Object.assign(new Error(n.fail), { status: n.status }) : n);
        return Promise.resolve(n || { heard: 'something', verdict: 'wrong', why: '' });
      },
    };
    aloudPause = pause;
    if (seen) localStorage.setItem('vocab-aloud-ok', '1'); else localStorage.removeItem('vocab-aloud-ok');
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

/* An answer, held long enough to count and let go, with the verdict the judge will give. */
async function answer(page, verdict, { why = '', heard = 'my answer', fail = null, status = 0 } = {}) {
  await page.evaluate(({ verdict, why, heard, fail, status }) => {
    window.__next = fail ? { fail, status } : { verdict, why, heard };
    aloudPress();
    if (A.pressed) A.pressed.at -= 1000;
    aloudRelease();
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
    const hello = await opens(page, 'hello');
    expect(hello).toContain((await said(page))[0]);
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
    await expect(page.locator('.al-said')).toHaveText((await turnSaid(page, 'help')).join(' '));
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
    await expect(page.locator('.al-said'), 'the word "blank" is on screen').toHaveText(/Here is a sentence with the word left out: “He  through three rejections\.”$/);
    await expect(page.locator('.al-said .al-gap')).toHaveCount(1);
    expect(await page.locator('.al-said .al-gap').evaluate(g => g.getBoundingClientRect().width), 'the gap is too narrow to see').toBeGreaterThan(40);
    expect(await page.evaluate(() => window.__asked.length), 'the Hint button asked the AI').toBe(asked);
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
    await expect(page.locator('.al-note')).toHaveText('I did not catch anything. Hold the button while you speak.');
    await answer(page, null, { fail: 'the voice did not answer', status: 502 });
    await expect(page.locator('.al-note')).toContainText('Nothing has been marked');
    await answer(page, null, { fail: "that is today's 160 spoken answers — more tomorrow", status: 429 });
    await expect(page.locator('.al-note')).toHaveText("That is today's 160 spoken answers — more tomorrow.");
    await expect(page.locator('.al-card')).toHaveCount(0);
    expect(await page.evaluate(() => A.state)).toBe('listening');
    await expect(page.locator('[data-al="mic"]')).toBeEnabled();
  });

  /* Fault, the live examiner's: the reader talking over the voice, or answering before the
     question was finished. The button and the asks wait until the line has been said. */
  test('the button and the asks wait until the line has been said', async ({ page }) => {
    await stock(page);
    await lend(page, { hold: true });
    await page.locator('.dest[data-dest="study"]').click();
    await page.evaluate(() => aloudStart([W.find(x => x.d)]));
    await expect.poll(() => page.evaluate(() => A && A.state)).toBe('speaking');
    await expect(page.locator('[data-al="mic"]')).toBeDisabled();
    for (const k of ['repeat', 'hint', 'tell']) await expect(page.locator(`[data-al="${k}"]`)).toBeDisabled();
    await page.evaluate(() => aloudPress());
    expect(await page.evaluate(() => !!A.pressed), 'pressed while the line was being said').toBe(false);
    await toLine(page, 'What does');
    expect(await page.evaluate(() => A.state)).toBe('speaking');
    await page.evaluate(() => window.__finish());
    await turn(page);
    await expect(page.locator('[data-al="mic"]')).toBeEnabled();
    await expect(page.locator('.al-hint2')).toHaveText(/^Hold to answer/);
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
    await page.route('**/functions/v1/speak', async (route) => {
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

  /* Faults: a slip of the thumb sent as an answer; a hold that never sends. */
  test('held, the answer is sent on letting go; a press too short is not', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.' }]);
    await page.evaluate(() => { aloudPress(); });
    await expect(page.locator('.al-mic')).toHaveClass(/\bon\b/);
    await expect(page.locator('.al-hint2')).toHaveText('Let go to send');
    await page.evaluate(() => aloudRelease());
    await expect(page.locator('.al-hint2')).toHaveText('Hold while you speak');
    expect(await page.evaluate(() => window.__asked.length)).toBe(0);
    await answer(page, 'right');
    expect(await page.evaluate(() => window.__asked)).toEqual([{ w: 'gaunt', kind: 'meaning' }]);
  });

  /* Faults: no way to answer from a keyboard; and a hold left on when the reader leaves, so the
     microphone records with nobody holding it. */
  test('the space bar holds the button, and leaving lets go', async ({ page }) => {
    await stock(page);
    await lend(page);
    await startWith(page, [{ w: 'gaunt', d: 'Thin and hollow-looking.' }]);
    await page.locator('.al-q').click();
    await page.keyboard.down('Space');
    await expect(page.locator('.al-mic')).toHaveClass(/\bon\b/);
    await page.keyboard.up('Space');
    await expect.poll(() => page.evaluate(() => !!A.pressed)).toBe(false);
    await turn(page);
    await page.evaluate(() => { aloudPress(); window.dispatchEvent(new Event('blur')); });
    expect(await page.evaluate(() => !!A.pressed), 'still held after the window lost focus').toBe(false);
  });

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
    await expect(page.locator('.al-said')).toHaveText('Here it is in a sentence: “He looked gaunt.”');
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
    await page.route('**/functions/v1/speak', async (route) => {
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

  /* Faults: one bad test called slipping, which would offer half the booklet after a bad day;
     a word deleted from the booklet still offered, with nothing to test it on; and the worst
     words not first, so a long list loses them past the cap of eight. */
  test('two bad results in three make a word slipping, worst first, and test them again', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b, c] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    await page.evaluate(({ a, b, c }) => localStorage.setItem('vocab-aloud-history', JSON.stringify({
      [c]: ['hint', 'got', 'hint'],            // two bad: slipping, after a
      [a]: ['missed', 'hint', 'missed'],       // three bad: slipping, first
      [b]: ['got', 'got', 'missed'],           // one bad: a bad day, not slipping
      'no-longer-in-the-booklet': ['missed', 'missed'],
    })), { a, b, c });
    expect(await page.evaluate(() => aloudSlipping().map(x => x.w))).toEqual([a, c]);
    const d = await page.evaluate(() => W.filter(x => x.d)[3].w);
    await startWith(page, [d]);
    await mark(page, 'got');
    await page.evaluate(() => aloudNext());
    await expect(page.locator('.al-res')).toBeVisible();
    await expect(page.locator('[data-al="again"]')).toHaveText('Test the 2 still slipping again');
    await page.locator('[data-al="again"]').click();
    await turn(page);
    expect(await page.evaluate(() => A.words.map(x => x.w).sort().join())).toBe([a, c].sort().join());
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
    await expect(page.locator('.al-slip')).toHaveCount(0);
    await expect(page.locator('.al-res li').first().locator('.al-trail i')).toHaveCount(1);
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
