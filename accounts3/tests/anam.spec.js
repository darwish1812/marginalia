/* The spoken test as a call that Anam runs: their person asks, listens and judges.
 *
 * Anam cannot run here and is paid for by the minute, so its script is replaced by a stand-in that
 * a test drives: it can be made to speak, to call a tool, to hear something, and to go. What is
 * pinned is what is ours: the place, the marks, what is on the screen, who is told what, that it
 * is always hung up, and that a call that is lost never takes the test with it. Whether their
 * person follows our instructions is not tested here and cannot be.
 */
import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 812 };
const SDK = 'https://esm.sh/@anam-ai/js-sdk@4.31.0';
const FAKE = `
export const AnamEvent = new Proxy({}, { get: (_, k) => k });
export function createClient(pass, options) {
  const h = {}, c = { pass, options, tools: {}, told: [], cut: 0, stopped: 0, n: 0,
    addListener(k, f) { (h[k] ||= []).push(f); },
    emit(k, ...a) { (h[k] || []).forEach(f => f(...a)); },
    registerToolCallHandler(n, f) { c.tools[n] = f; },
    interruptPersona() { c.cut++; },
    sendUserMessage(t) { c.told.push(t); },
    async stopStreaming() { c.stopped++; },
    async streamToVideoElement(id, mic) {
      c.mic = mic; c.video = document.getElementById(id);
      if (window.__join === 'no') throw new Error('Concurrency limit reached');
      if (window.__join === 'wait') await new Promise(r => { window.__joined = r; });
      const x = new AudioContext(), o = x.createOscillator(), g = x.createGain(), d = x.createMediaStreamDestination();
      g.gain.value = 0; o.connect(g).connect(d); o.start(); x.resume(); c.gain = g.gain;
      c.emit('AUDIO_STREAM_STARTED', d.stream); c.emit('SESSION_READY', 's'); c.emit('VIDEO_PLAY_STARTED');
    },
    /* her words, as they come: in pieces, then an empty one that ends the turn */
    says(t, end = true) {
      const id = 'p' + c.n, piece = (content, endOfSpeech) => c.emit('MESSAGE_STREAM_EVENT_RECEIVED', { id, role: 'persona', content, endOfSpeech });
      for (const p of t.match(/\\S+\\s*/g)) piece(p, false);
      if (end) { piece('', true); c.n++; }
    },
    hears(t) { c.emit('USER_SPEECH_STARTED'); c.emit('USER_SPEECH_ENDED'); c.emit('MESSAGE_STREAM_EVENT_RECEIVED', { id: 'u' + c.n++, role: 'user', content: t, endOfSpeech: true }); },
    use(name, args) { return c.tools[name].onStart({ toolName: name, arguments: args }); }
  };
  (window.__calls ||= []).push(c);
  return c;
}`;
const CARDS = [
  { w: 'stipulation', d: 'A specific condition attached to an agreement, which both sides must accept.', e: 'She accepted the job with one *stipulation*: she would never work weekends.', a: 'شرط' },
  { w: 'gaunt', d: 'Thin and hollow-looking, often from illness.', e: 'He was *gaunt* after months in hospital.' },
  { w: 'loom', d: 'To appear large and threatening.', e: 'Dark clouds *loomed* over the hills.' },
  { w: 'smug', d: 'Too pleased with yourself.', e: 'He gave a *smug* smile.' },
];

async function booklet(page, { seen = true, size = PHONE, words = 3, seconds = 178, refuse } = {}) {
  await page.setViewportSize(size);
  const net = { voice: [], calls: [] };
  await page.route(SDK, r => r.fulfill({ contentType: 'text/javascript', body: FAKE, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.route('**/functions/v1/speak?*', r => { net.voice.push(JSON.parse(r.request().postData())); return r.fulfill({ contentType: 'audio/pcm;rate=24000', body: Buffer.alloc(2400) }).catch(() => {}); });
  await page.route('**/functions/v1/speak/aloud/call?*', r => {
    const b = JSON.parse(r.request().postData()); net.calls.push(b);
    return refuse ? r.fulfill({ status: 502, json: { error: refuse } }) : r.fulfill({ json: { pass: 'one-call', name: b.face, seconds, notes: b.cards.map((c, i) => `NOTE ${i + 1} ${c.w}`) } });
  });
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  await page.evaluate(({ seen, words }) => {
    window.__own = [];
    testAloud = { answer: async () => window.__next, line: b => { window.__own.push(b); return ''; } };
    GATEWAY = { enabled: true, tts: { enabled: false, voice: 'marin', aloud: true, manner: 'warm', video: { name: 'Mira', by: 'anam', words } } };
    cloudSession = async () => ({ access_token: 'reader' });
    aloudPause = 60000;
    /* both of the other notices read already: neither is this one */
    localStorage.setItem('vocab-aloud-open-ok', '1'); localStorage.setItem('vocab-video-open-ok', '1');
    if (seen) localStorage.setItem('vocab-anam-ok', '1');
    speechSynthesis.speak = u => { if (u.onend) setTimeout(u.onend, 0); };
    window.__c = () => window.__calls.at(-1);
    window.__speak = on => { window.__c().gain.value = on ? 0.5 : 0; };
  }, { seen, words });
  return net;
}
async function call(page, words = CARDS) {
  await page.locator('.dest[data-dest="study"]').click();
  await page.evaluate(ws => { fcFront = 'video'; aloudStart(ws); }, words);
}
const up = page => expect.poll(() => page.evaluate(() => !!(A && A.live))).toBe(true);
const c = (page, f, ...a) => page.evaluate(([f, a]) => window.__c()[f](...a), [f, a]);
const mark = (page, word, result) => c(page, 'use', 'mark_word', { word, result });
const told = page => page.evaluate(() => window.__c().told);
const stopped = page => page.evaluate(() => window.__calls.map(c => c.stopped));
const q = page => page.locator('.al-q');

/* Faults: somebody who had agreed to a call where only a face was bought put on one that sends
   their own voice to another company; and a call paid for before they agreed. */
test('the first call says who hears the reader, before anything happens', async ({ page }) => {
  const net = await booklet(page, { seen: false });
  await call(page);
  const n = page.locator('.al-notice');
  await expect(n).toContainText('Mira is made by AI');
  await expect(n).toContainText('Another company, Anam, runs the call. It hears what you say');
  await expect(n).toContainText('asked about 3 words');
  await expect(n).toContainText('Your answers then go to OpenAI');
  await expect(n, 'the other kind of call\'s notice').not.toContainText(/Simli|during your turns/);
  expect(net.calls).toEqual([]);
  await page.locator('[data-al="begin"]').click();
  await up(page);
  await page.locator('[data-al="finish"]').click();
  await call(page);
  await expect(page.locator('.al-notice')).toHaveCount(0);
});

/* Faults: eight words on a call whose minutes hold three; the booklet's own voice talking over
   hers; a card kept off the screen or the next question put up while she is still explaining the
   last; a right answer after a hint recorded as right first time; a call left open at the end. */
test('a whole call: asked, hinted, marked, and over', async ({ page }) => {
  const net = await booklet(page);
  await call(page);
  await up(page);
  expect(net.calls).toEqual([{ by: 'anam', face: 'Mira', cards: CARDS.slice(0, 3).map(({ w, d }, i) => ({ w, d, kind: i % 2 ? 'name' : 'meaning' })) }]);
  await expect(q(page)).toHaveText('What does “stipulation” mean?');
  await expect(page.locator('.al-hint2')).toHaveText('Mic on · press to mute');
  await expect(page.locator('#fc-count')).toHaveText('1 / 3');

  /* the question stays, whatever is said about it */
  await c(page, 'hears', 'a kind of jug');
  await expect(page.locator('.al-you')).toContainText('a kind of jug');
  await c(page, 'says', '[supportive] No, not a jug.');
  expect(await c(page, 'use', 'give_hint', { word: 'stipulation' })).toContain('You have already answered them');
  await expect(page.locator('.al-clue .s')).toContainText('She accepted the job with one stipulation');
  await expect(q(page)).toHaveText('What does “stipulation” mean?');
  await expect(page.locator('[data-al="hint"]')).toBeDisabled();
  await c(page, 'hears', 'something you insist on');
  const next = await mark(page, '“Stipulation”', 'got_it');
  expect(next).toContain('NOTE 2 gaunt');
  expect(next).not.toContain('NOTE 3');
  const card = page.locator('.al-card');
  await expect(card).toContainText('With a hint');
  await expect(card).toContainText('شرط');
  await expect(page.locator('.al-move'), 'no waiting on a card that she moves on from').toHaveCount(0);

  /* the card is up until she comes to the question */
  await c(page, 'says', 'Yes, that is it now. ', false);
  await expect(card).toBeVisible();
  await c(page, 'says', 'Which word means thin?');
  await expect(card).toHaveCount(0);
  await expect(q(page)).toHaveText('Which word means: thin and hollow-looking, often from illness?');

  /* the place is the booklet's: not another word's mark, nor one twice, nor one that is none */
  for (const [w, r] of [['stipulation', 'got_it'], ['loom', 'missed'], ['gaunt', 'nearly'], ['gaunt', 'toString']]) expect(await mark(page, w, r)).toContain('Nothing was changed');
  expect(await page.evaluate(() => A.marks)).toEqual({ stipulation: 'hint' });
  await c(page, 'hears', 'I give up');
  expect(await mark(page, 'gaunt', 'missed')).toContain('tell them the answer: the word is “gaunt”');
  await expect(card).toContainText('Missed');
  await c(page, 'says', 'It is gaunt. What does loom mean?');
  await expect(q(page)).toHaveText('What does “loom” mean?');
  const bye = await mark(page, 'loom', 'got_it');
  expect(bye).toContain('Right first time: 1. With a hint: 1. Missed: 1.');
  expect(await mark(page, 'loom', 'missed')).toContain('already over');

  /* over when she has said goodbye, and not before: the last reaction is not the goodbye */
  await page.waitForTimeout(2200);
  expect(await stopped(page), 'hung up before the goodbye').toEqual([0]);
  await c(page, 'says', 'One right away, one with a hint. Goodbye!');
  await page.evaluate(() => window.__speak(true));
  await expect(page.locator('.al-state')).toHaveText('Speaking');
  expect(await stopped(page), 'hung up during it').toEqual([0]);
  await page.evaluate(() => window.__speak(false));
  await expect(page.locator('.al-res')).toContainText('1 got it · 1 with a hint · 1 missed', { timeout: 8000 });
  expect(await stopped(page)).toEqual([1]);
  await expect(page.locator('#fc-av')).toBeHidden();
  expect([net.voice.length, await page.evaluate(() => window.__own.length)], 'the booklet spoke as well').toEqual([0, 0]);
});

/* Fault, met by the administrator: the results came up as she was about to comment on the last
   answer. In a real call the mark arrives before her reaction is heard, so the reaction was taken
   for the goodbye, and the pause while she worked out what to say next ended the call. */
test('a pause after the last reaction is not the end of the call', async ({ page }) => {
  await booklet(page);
  await call(page, CARDS.slice(0, 1));
  await up(page);
  await c(page, 'hears', 'a condition in an agreement');
  const aloud = async (text, end) => { await c(page, 'says', text, end); await page.evaluate(() => window.__speak(true)); await expect(page.locator('.al-state')).toHaveText('Speaking'); await page.evaluate(() => window.__speak(false)); };
  await c(page, 'says', 'Yes, ', false);
  await mark(page, 'stipulation', 'got_it');
  await aloud('exactly. ', false);
  await page.waitForTimeout(3500);
  expect(await stopped(page), 'hung up in the pause').toEqual([0]);
  await expect(page.locator('.al-card'), 'the card went before she had spoken about it').toContainText('Got it');
  /* the same when her reaction is a turn of its own */
  await aloud('A condition, just so.', true);
  await page.waitForTimeout(3500);
  expect(await stopped(page), 'hung up between her turns').toEqual([0]);
  /* and a goodbye with more to come after it is not over either */
  await aloud('You knew it at once. Goodbye, ', false);
  await page.waitForTimeout(3000);
  expect(await stopped(page), 'hung up before her turn was over').toEqual([0]);
  await aloud('and keep collecting words!', true);
  await expect(page.locator('.al-res')).toContainText('1 got it', { timeout: 4000 });
  expect(await stopped(page)).toEqual([1]);
});

/* Faults: a call paid for and left open because she ended it in some other words than goodbye; and
   one cut off in a breath, because a fixed time had passed since the mark. */
test('a call with no goodbye in it still ends, after a silence', async ({ page }) => {
  test.setTimeout(60000);
  await booklet(page);
  await call(page, CARDS.slice(0, 1));
  await up(page);
  await mark(page, 'stipulation', 'missed');
  await page.evaluate(() => { const was = performance.now.bind(performance); window.__skip = 0; performance.now = () => was() + window.__skip; });
  await c(page, 'says', 'It is a condition. ', false);
  await page.evaluate(() => window.__speak(true));
  await expect(page.locator('.al-state')).toHaveText('Speaking');
  await page.evaluate(() => { window.__skip = 30000; });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__speak(false));
  await page.waitForTimeout(1500);
  expect(await stopped(page), 'cut off in a breath').toEqual([0]);
  await c(page, 'says', 'That was the one word for today.');
  await page.evaluate(() => { window.__skip += 8000; });
  await page.waitForTimeout(300);
  expect(await stopped(page), 'not waited for').toEqual([0]);
  await page.evaluate(() => { window.__skip += 5000; });
  await expect(page.locator('.al-res')).toContainText('1 missed', { timeout: 3000 });
  expect(await stopped(page)).toEqual([1]);
});

/* Fault: in the first call a person made, she told them what "blunt" means, never marked it and
   asked them to explain it again. The word was lost. She is asked once, then it is missed. */
test('an answer told without a mark is not a word lost', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  await c(page, 'says', 'Hello, I am Mira. What does stipulation mean?');
  await c(page, 'hears', 'a jug');
  await c(page, 'says', 'A good try. Not a jug.');
  expect(await told(page), 'she had given nothing away').toEqual([]);
  await c(page, 'says', 'It is a specific condition attached to an agreement that both sides accept.');
  expect(await told(page)).toEqual([expect.stringContaining('You have just said the answer to "stipulation"')]);
  expect(await page.evaluate(() => A.marks), 'guessed before she was asked').toEqual({});
  await c(page, 'says', 'So, a specific condition attached to an agreement. Both sides must accept.');
  expect((await told(page))[1]).toMatch(/recorded "stipulation" as missed[\s\S]*NOTE 2 gaunt/);
  expect(await page.evaluate(() => A.marks)).toEqual({ stipulation: 'missed' });
});

/* Faults: the answer taken as given away by a word that only looks like it, which loses a word
   the reader knew; and the next question not known when it comes. */
test('what counts as giving it away, and as asking', async ({ page }) => {
  await booklet(page);
  const r = await page.evaluate(async () => {
    const { gaveAway, asks } = await import('./anam.js');
    const name = (w, hint = '') => ({ w, d: 'x', kind: 'name', question: 'Which word means: x?', hint });
    const loom = { w: 'loom', d: 'To appear large and threatening.', kind: 'meaning', question: 'What does “loom” mean?', hint: 'Dark clouds loomed.' };
    const short = { w: 'dusk', d: 'Evening.', kind: 'meaning', question: 'What does “dusk” mean?', hint: '' };
    return {
      go: gaveAway(name('go'), 'Good. A fine goal, long ago.'), went: gaveAway(name('go'), 'It is go.'), ends: gaveAway(name('loom'), 'It loomed.'),
      hinted: gaveAway(name('word', 'a sentence with the word left out'), 'the word left out'), signs: gaveAway(name('c++ (old)'), 'It is C++ (old).'),
      all: gaveAway(loom, 'It means to appear, large and threatening.'), part: gaveAway(loom, 'Something large, yes.'), one: gaveAway(short, 'Good evening.'),
      asksName: asks(name('go'), 'Right. Which word means x?'), notYet: asks(loom, 'Yes, well done.'), asksLoom: asks(loom, 'Now, what does loom'),
    };
  });
  expect(r).toEqual({ go: false, went: true, ends: true, hinted: false, signs: true, all: true, part: false, one: false, asksName: true, notYet: false, asksLoom: true });
});

/* Faults: buttons that go to the other kind of test, which speaks with the booklet's voice over
   hers; a word given up on and asked again; a reader who is muted and is not told. */
test('the buttons go to the call', async ({ page }) => {
  const net = await booklet(page);
  await call(page);
  await up(page);
  await page.evaluate(() => { window.__muted = []; const f = A.call.mute; A.call.mute = m => { window.__muted.push(m); f(m); }; });
  await page.locator('[data-al="repeat"]').click();
  expect((await told(page)).at(-1)).toContain('Ask the question again: What does “stipulation” mean?');
  await page.locator('[data-al="hint"]').click();
  expect((await told(page)).at(-1)).toContain('They pressed Hint. The hint is on their screen.');
  await expect(page.locator('.al-clue .s')).toContainText('She accepted the job');
  await page.evaluate(() => window.__speak(true));
  await expect(page.locator('.al-state')).toHaveText('Speaking');
  await page.locator('[data-al="tell"]').click();
  expect((await told(page)).at(-1)).toMatch(/Tell them the answer kindly: “stipulation” means a specific condition[\s\S]*NOTE 2 gaunt/);
  expect(await page.evaluate(() => window.__c().cut), 'talked over herself').toBe(1);
  await expect(page.locator('.al-card')).toContainText('Missed');
  await page.evaluate(() => window.__speak(false));
  await c(page, 'says', 'It is a condition. Which word means thin?');
  await expect(page.locator('.al-state')).toHaveText('Your turn. Just speak');
  const m = page.locator('.al-mic');
  await m.click();
  await expect(page.locator('.al-state')).toHaveText('You are muted');
  await expect(page.locator('.al-hint2')).toHaveText('Muted · press to unmute');
  expect(await page.evaluate(() => window.__muted), 'muted on the screen and not in the call').toEqual([true]);
  await m.click();
  expect(await page.evaluate(() => window.__muted)).toEqual([true, false]);
  await expect(page.locator('.al-state')).toHaveText('Your turn. Just speak');
  expect(net.voice).toEqual([]);
});

/* Faults, both seen in a real call: an answer with a breath in it came in two pieces and only the
   last, "it.", was left on the screen; and "your turn" said while she was thinking it over. */
test('an answer is shown whole, and then it is her turn', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  await expect(page.locator('.al-state'), 'before she has said anything').toHaveCount(0);
  await c(page, 'hears', 'when you say what you think, without being nice about');
  await c(page, 'hears', 'it.');
  await expect(page.locator('.al-you')).toContainText('when you say what you think, without being nice about it.');
  await expect(page.locator('.al-state')).toHaveText('Checking');
  await c(page, 'says', 'Not quite.');
  await page.evaluate(() => window.__speak(true));
  await expect(page.locator('.al-state')).toHaveText('Speaking');
  await page.evaluate(() => window.__speak(false));
  await expect(page.locator('.al-state')).toHaveText('Your turn. Just speak');
  await c(page, 'hears', 'a jug');
  await expect(page.locator('.al-you'), 'the last answer was added to').toHaveText(/^You\s*a jug$/i);
  /* a cough she says nothing to is not waited on for ever */
  await expect(page.locator('.al-state')).toHaveText('Your turn. Just speak', { timeout: 7000 });
});

/* Fault: the microphone closed with the call, so that the voice that took over could not hear; or
   left open after it; or a mute that only looked like one. */
test('the call has a copy of the microphone, and mutes it', async ({ page }) => {
  await booklet(page);
  await page.locator('.dest[data-dest="study"]').click();
  const r = await page.evaluate(async () => {
    const { joinCall } = await import('./anam.js');
    const x = new AudioContext(), mic = x.createMediaStreamDestination().stream, nothing = () => {};
    const card = { w: 'a', d: 'b', kind: 'meaning', question: 'a?', hint: 'b' };
    const call = await joinCall({ pass: 'p', seconds: 100, notes: ['n'], cards: [card], mic, video: document.getElementById('fc-avv'), see: { word: nothing, hint: nothing, mark: nothing, turn: nothing, heard: nothing, over: nothing } });
    const theirs = window.__c().mic.getAudioTracks()[0], out = [theirs !== mic.getAudioTracks()[0], window.__c().options.disableInputAudio, theirs.enabled];
    call.mute(true); out.push(theirs.enabled); call.mute(false); out.push(theirs.enabled); call.hangUp(); call.hangUp();
    return [...out, theirs.readyState, mic.getAudioTracks()[0].readyState, window.__c().stopped];
  });
  expect(r).toEqual([true, false, true, false, true, 'ended', 'live', 1]);
});

/* Fault: a call that is lost taking the test with it. The pass refused, the call refused, a script
   that will not load: each is the spoken test, in the reader's own voice and not in one of Anam's,
   which OpenAI has never heard of. */
for (const why of ['no pass', 'the call refused', 'no script']) test(`no call (${why}), and the test goes on with a voice`, async ({ page }) => {
  const net = await booklet(page, why === 'no pass' ? { refuse: 'there is no Anam key' } : {});
  if (why === 'no script') { await page.unroute(SDK); await page.route(SDK, r => r.abort()); }
  await page.evaluate(j => { window.__join = j; }, why === 'the call refused' ? 'no' : '');
  await call(page);
  await expect(page.locator('.al-note')).toHaveText('The call did not start, so it is just a voice.');
  await expect(q(page)).toHaveText('What does “stipulation” mean?');
  await expect(page.locator('.al-mic')).toBeEnabled();
  await expect(page.locator('#fc-av')).toBeHidden();
  expect(net.voice.length).toBeGreaterThan(0);
  expect(net.voice.every(b => b.voice === 'marin'), JSON.stringify(net.voice.map(b => b.voice))).toBe(true);
  expect(await page.evaluate(() => window.__own[0])).toMatchObject({ kind: 'hello', face: '' });
});

/* Fault: somebody who had muted themselves heard after all, because the call they were muted in
   was lost and another kind of test began. */
test('who was muted on the call stays muted when it drops', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  await page.locator('.al-mic').click();
  await c(page, 'emit', 'CONNECTION_CLOSED', 'NETWORK', '');
  await expect(page.locator('.al-note')).toHaveText('The call dropped out, so it is just a voice now.');
  await expect(page.locator('.al-hint2')).toHaveText('Muted · press to unmute');
});

/* Faults: the words already marked asked again after the call drops; a hint already had
   forgotten, so that the next answer counts as right first time; greeted twice. */
test('a call that drops hands over the word it was on', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  await mark(page, 'stipulation', 'got_it');
  await c(page, 'says', 'Yes! Which word means thin?');
  await c(page, 'use', 'give_hint', { word: 'gaunt' });
  await c(page, 'emit', 'CONNECTION_CLOSED', 'NETWORK', 'the line broke');
  await expect(page.locator('.al-note')).toHaveText('The call dropped out, so it is just a voice now.');
  await expect(q(page)).toHaveText(/^Which word means: thin/);
  await expect(page.locator('.al-mic')).toBeEnabled();
  expect(await stopped(page)).toEqual([1]);
  expect(await page.evaluate(() => window.__own.filter(b => b.kind === 'hello').length)).toBe(0);
  await page.evaluate(() => { window.__next = { heard: 'gaunt', verdict: 'right', why: '' }; aloudSend(A, null); });
  await expect.poll(() => page.evaluate(() => A.marks)).toEqual({ stipulation: 'got', gaunt: 'hint' });
});
test('a call that drops on a card goes on to the next word', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  await mark(page, 'stipulation', 'missed');
  await c(page, 'emit', 'CONNECTION_CLOSED', 'NETWORK', '');
  await expect(q(page)).toHaveText(/^Which word means: thin/);
  expect(await page.evaluate(() => [A.marks, A.at, A.hint])).toEqual([{ stipulation: 'missed' }, 1, false]);
});

/* Fault: cut off by the plan in the middle of a word. She is told in time, and what was not
   reached is not asked rather than missed. */
test('the time runs out with a goodbye', async ({ page }) => {
  await booklet(page, { seconds: 23 });
  await call(page);
  await up(page);
  await mark(page, 'stipulation', 'got_it');
  await expect.poll(async () => (await told(page)).at(-1), { timeout: 4000 }).toContain('time for this call is nearly up');
  expect((await told(page)).length, 'told twice').toBe(1);
  await c(page, 'says', 'We are out of time. Goodbye!');
  await page.evaluate(() => window.__speak(true));
  await expect(page.locator('.al-state')).toHaveText('Speaking');
  await page.evaluate(() => window.__speak(false));
  await expect(page.locator('.al-res')).toContainText('That is the time', { timeout: 8000 });
  await expect(page.locator('.al-res')).toContainText('1 got it · 2 not asked');
});

/* Fault: a call left open is paid for until it ends by itself. Every way out hangs up, once. */
test('every way out of the call hangs up', async ({ page }) => {
  await booklet(page);
  const down = async how => { await expect.poll(async () => (await stopped(page)).at(-1), { message: how }).toBe(1); await expect(page.locator('#fc-av')).toBeHidden(); };
  await call(page); await up(page); await page.locator('[data-al="finish"]').click(); await down('finished early');
  await call(page); await up(page); await page.locator('#fc-x').click(); await down('closed');
  await call(page); await up(page); await page.evaluate(() => dispatchEvent(new Event('pagehide'))); await down('left the page');
  await expect(page.locator('.al-res'), 'came back to a call that is gone').toBeVisible();
  /* the app minimised or the phone locked: no pagehide, and a call paid by the minute ran on */
  await call(page); await up(page); await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; }); await down('minimised');
  await expect(page.locator('.al-res .fc-h')).toHaveText('The test stopped when you left it');
  await page.evaluate(() => { window.__join = 'wait'; aloudStop(); });
  await call(page);
  await expect(page.locator('.av-wait')).toHaveText('Mira is joining');
  await expect(page.locator('.al-dock')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.__joined)).toBe(true);
  await page.locator('#fc-x').click();
  await page.evaluate(() => window.__joined());
  await down('closed while joining');
  expect(await page.evaluate(() => A)).toBe(null);
});

/* Faults: the face over the words, the picture or the card; the microphone, or a button, pushed off a phone. */
for (const size of [{ width: 320, height: 640 }, PHONE, { width: 768, height: 1024 }, { width: 1280, height: 800 }, { width: 812, height: 375 }])
  test(`the call fits, at ${size.width}×${size.height}`, async ({ page }) => {
    const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAADklEQVR4nGNoQAIMODkAXzYSAY5zHKsAAAAASUVORK5CYII=', 'base64');
    await page.route(/https:\/\/(upload|thumb)\.wikimedia\.org\/.*/, r => r.fulfill({ body: PIXEL, contentType: 'image/png' }));
    await booklet(page, { size });
    const i = JSON.stringify({ src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Loom.jpg/500px-Loom.jpg', by: 'A', lic: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:Loom.jpg' });
    const look = async when => {
      const r = await page.evaluate(() => {
        const av = document.getElementById('fc-av').getBoundingClientRect(), over = [];
        document.querySelectorAll('.al-state,.al-q,.al-said,.al-you,.al-pic,.al-card,.al-mic,.al-asks button,.al-finish,.fc-top > *').forEach(n => {
          const g = document.createRange(); g.selectNodeContents(n);
          for (const t of n.matches('p') ? g.getClientRects() : [n.getBoundingClientRect()])
            if (t.width && t.height && Math.min(t.right, av.right) - Math.max(t.left, av.left) > 1 && Math.min(t.bottom, av.bottom) - Math.max(t.top, av.top) > 1) { over.push(n.className); break; }
        });
        return { over, side: document.documentElement.scrollWidth - innerWidth > 0, inside: av.left >= 0 && av.right <= innerWidth && av.top >= 0 && av.bottom <= innerHeight, face: Math.min(av.width, av.height) >= 84 };
      });
      expect(r, when).toEqual({ over: [], side: false, inside: true, face: true });
    };
    await call(page, [{ ...CARDS[0], i }, CARDS[1]]);
    await up(page);
    await look('asked');
    for (const k of ['mic', 'repeat', 'hint', 'tell']) await expect(page.locator(`[data-al="${k}"]`)).toBeInViewport({ ratio: 1 });
    const rows = await page.locator('.al-asks button').evaluateAll(bs => Object.values(bs.map(b => Math.round(b.getBoundingClientRect().top)).reduce((n, t) => ({ ...n, [t]: (n[t] || 0) + 1 }), {})));
    expect(rows, 'one left alone on a line').not.toContain(1);
    await c(page, 'hears', 'Well, I am not sure, but I think that it might be some kind of a jug for water');
    await look('after an answer');
    await page.locator('[data-al="hint"]').click();
    await expect(page.locator('.al-pic')).toBeVisible();
    await look('with the hint');
    await mark(page, 'stipulation', 'missed');
    await expect(page.locator('.al-card')).toBeVisible();
    await page.locator('#fc-body').evaluate(b => b.scrollTo(0, 0));
    await look('with the card');
  });

/* Fault: on a phone held sideways a hint pushed Tell me off the bottom, under the microphone. */
test('sideways, a hint leaves the microphone and Tell me on the screen', async ({ page }) => {
  await booklet(page, { size: { width: 812, height: 375 } });
  await call(page);
  await up(page);
  await c(page, 'hears', 'Well, I am not sure, but I think it might be a jug');
  await page.locator('[data-al="hint"]').click();
  await expect(page.locator('.al-clue .s')).toContainText('She accepted the job');
  for (const k of ['mic', 'tell']) await expect(page.locator(`[data-al="${k}"]`)).toBeInViewport({ ratio: 1 });
});
