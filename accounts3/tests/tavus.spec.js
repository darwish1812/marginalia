/* The spoken test as a call that Tavus runs. The place, the marks and the ending are Anam's code and
 * are tested there (anam.spec.js); what is tested here is tavus.js, which makes Tavus answer to
 * Anam's names, and that the booklet asks for the right company and says so.
 *
 * Tavus cannot run here and is paid for by the minute, so the room it meets us in is a stand-in. It
 * sends what a real call sent, in the order it was sent in: that order is where the faults were.
 */
import { test, expect } from '@playwright/test';

const ROOM = `
const room = window.__room = { sent: [], left: 0, destroyed: 0, audio: [], h: {}, gain: null };
export default { createCallObject(o) {
  room.opts = o; const h = room.h = {};
  return {
    on(e, f) { h[e] = f; }, sendAppMessage(m, to) { room.sent.push({ ...m, to }); }, setLocalAudio(v) { room.audio.push(v); },
    async leave() { room.left++; }, async destroy() { room.destroyed++; },
    async join(j) {
      room.joined = j; if (window.__join === 'no') throw new Error('Meeting has ended');
      const x = new AudioContext(), s = x.createOscillator(), g = x.createGain(), d = x.createMediaStreamDestination();
      g.gain.value = 0; s.connect(g).connect(d); s.start(); x.resume(); room.gain = g.gain;
      const k = document.createElement('canvas'); k.width = 64; k.height = 36; const p = k.getContext('2d');
      setInterval(() => { p.fillStyle = 'rgb(' + Math.random() * 255 + ',90,90)'; p.fillRect(0, 0, 64, 36); }, 40);
      for (const t of [d.stream.getAudioTracks()[0], k.captureStream(25).getVideoTracks()[0]]) h['track-started']({ participant: { local: false }, track: t });
    } };
} };`;
const CARDS = [
  { w: 'stipulation', d: 'A specific condition attached to an agreement, which both sides must accept.', e: 'She accepted the job with one *stipulation*: she would never work weekends.' },
  { w: 'gaunt', d: 'Thin and hollow-looking, often from illness.', e: 'He was *gaunt* after months in hospital.' },
];
const PASS = { id: 'c1', url: 'https://tavus.daily.co/c1', token: 'let-me-in' };

async function booklet(page, { seen = true } = {}) {
  await page.setViewportSize({ width: 375, height: 812 });
  const net = { calls: [], anam: 0 };
  await page.route('https://esm.sh/**', r => { if (/anam/.test(r.request().url())) net.anam++; return r.fulfill({ contentType: 'text/javascript', body: ROOM, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await page.route('**/functions/v1/speak?*', r => r.fulfill({ contentType: 'audio/pcm;rate=24000', body: Buffer.alloc(2400) }).catch(() => {}));
  await page.route('**/functions/v1/speak/aloud/call?*', r => {
    const b = JSON.parse(r.request().postData()); net.calls.push(b);
    return r.fulfill({ json: { pass: PASS, name: b.face, seconds: 178, notes: b.cards.map((c, i) => `NOTE ${i + 1} ${c.w}`) } });
  });
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  await page.evaluate(seen => {
    testAloud = { answer: async () => window.__next, line: () => '' };
    GATEWAY = { enabled: true, tts: { enabled: false, voice: 'marin', aloud: true, manner: 'warm', video: { name: 'Brooke', by: 'tavus', words: 3 } } };
    cloudSession = async () => ({ access_token: 'reader' });
    /* every other notice read already: this is not one of them */
    for (const k of ['aloud-open-ok', 'video-open-ok', 'anam-ok']) localStorage.setItem('vocab-' + k, '1');
    if (seen) localStorage.setItem('vocab-tavus-ok', '1');
    speechSynthesis.speak = u => { if (u.onend) setTimeout(u.onend, 0); };
    const say = window.__say = (type, properties) => window.__room.h['app-message']({ data: { message_type: 'conversation', event_type: 'conversation.' + type, properties } });
    const each = (type, p) => { for (const role of ['pal', 'replica']) say(type, { ...p, role }); };   /* all of it twice, once under the old name */
    /* they begin: the whole of it is known. Then it is spoken, a few words more at a time. */
    window.__begins = speech => { window.__room.gain.value = .5; each('started_speaking', {}); each('utterance', { speech }); };
    window.__spoken = (speech, cut) => { const w = speech.split(' '), half = w.slice(0, Math.ceil(w.length / 2)).join(' ');
      each('utterance.streaming', { speech: half, final: !!cut, is_interrupted: !!cut }); if (!cut) each('utterance.streaming', { speech, final: true, is_interrupted: false });
      window.__room.gain.value = 0; each('stopped_speaking', {}); };
    window.__says = t => { window.__begins(t); window.__spoken(t); };
    window.__hears = speech => { say('started_speaking', { role: 'user' }); say('stopped_speaking', { role: 'user' }); say('utterance', { role: 'user', speech }); };
    window.__tool = (id, name, args) => { for (let i = 0; i < 2; i++) say('tool_call', { tool_call_id: id, name, arguments: JSON.stringify(args) }); };
  }, seen);
  return net;
}
async function call(page, words = CARDS) {
  await page.locator('.dest[data-dest="study"]').click();
  await page.evaluate(ws => { fcFront = 'video'; aloudStart(ws); }, words);
}
const up = page => expect.poll(() => page.evaluate(() => !!(A && A.live))).toBe(true);
const says = (page, t) => page.evaluate(t => window.__says(t), t), hears = (page, t) => page.evaluate(t => window.__hears(t), t);
const sent = (page, type) => page.evaluate(t => window.__room.sent.filter(m => m.event_type === 'conversation.' + t).map(m => m.properties), type);
const answered = async (page, id) => {
  const mine = async () => (await sent(page, 'tool_result')).filter(p => p.tool_call_id === id);
  await expect.poll(async () => (await mine()).length).toBeGreaterThan(0);
  await page.waitForTimeout(250);
  expect((await mine()).length, 'answered twice').toBe(1);
  return (await mine())[0].output;
};

/* Faults: somebody who had agreed to Anam put on a call with another company; and told that nothing
   is kept, when every word of a real call was found written down in the Tavus account. */
test('the notice names Tavus and says what it keeps', async ({ page }) => {
  const net = await booklet(page, { seen: false });
  await call(page);
  const n = page.locator('.al-notice');
  await expect(n).toContainText('Brooke is made by AI. Another company, Tavus, runs the call.');
  await expect(n).toContainText('what you say and how you say it');
  await expect(n).toContainText('It keeps what is said in writing. We ask it to keep no recording');
  await expect(n).not.toContainText(/Anam|Simli/);
  expect(net.calls).toEqual([]);
  await page.locator('[data-al="begin"]').click();
  await up(page);
  expect(net.calls[0]).toMatchObject({ by: 'tavus', face: 'Brooke' });
  expect(net.anam, 'Anam asked for its script as well').toBe(0);
  await page.locator('[data-al="finish"]').click();
  await call(page);
  await expect(page.locator('.al-notice')).toHaveCount(0);
});

/* Faults: let in without the pass; a camera asked for; marked twice, because everything is sent
   twice; left in a room that is being paid for; and our own messages shown as the reader's. */
test('a whole call: asked, hinted, marked, and over', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  expect(await page.evaluate(() => [window.__room.joined, window.__room.opts.videoSource])).toEqual([{ url: PASS.url, token: PASS.token }, false]);
  await says(page, 'Hello, I am Brooke. What does stipulation mean?');
  await hears(page, 'a kind of jug');
  await page.evaluate(() => { window.__tool('t1', 'give_hint', { word: 'stipulation' }); window.__says('No, not a jug.'); });
  expect(await answered(page, 't1')).toContain('You have already answered them');
  await expect(page.locator('.al-clue .s')).toContainText('She accepted the job with one stipulation');
  await page.locator('[data-al="repeat"]').click();
  expect((await sent(page, 'respond')).at(-1).text).toContain('[APP] They did not catch it.');
  await hears(page, 'something you insist on');
  await hears(page, '[APP] They did not catch it.');
  await expect(page.locator('.al-you'), 'our message shown as theirs').toHaveText(/^You\s*something you insist on$/i);
  await page.evaluate(() => { window.__tool('t2', 'mark_word', { word: 'stipulation', result: 'got_it' }); window.__says('Yes, that is it now.'); });
  expect(await answered(page, 't2')).toContain('NOTE 2 gaunt');
  await expect(page.locator('.al-card')).toContainText('With a hint');
  await says(page, 'Which word means thin?');
  await expect(page.locator('.al-q')).toHaveText(/^Which word means: thin/);
  await hears(page, 'gaunt');
  await page.evaluate(() => { window.__tool('t3', 'mark_word', { word: 'gaunt', result: 'got_it' }); window.__says('Gaunt, just so.'); });
  await answered(page, 't3');
  await page.waitForTimeout(2200);
  expect(await page.evaluate(() => window.__room.left), 'hung up before the goodbye').toBe(0);
  await page.evaluate(() => window.__begins('One right away, one with a hint. Goodbye!'));
  await expect(page.locator('.al-state')).toHaveText('Speaking');
  await page.evaluate(() => window.__spoken('One right away, one with a hint. Goodbye!'));
  await expect(page.locator('.al-res')).toContainText('1 got it · 1 with a hint', { timeout: 8000 });
  await expect.poll(() => page.evaluate(() => [window.__room.left, window.__room.destroyed])).toEqual([1, 1]);
});

/* Fault, heard in the first real call: she said "That is exactly right" twice. The mark comes a
   moment before the words that go with it, so she was told to react when she had. And all of her
   words are known as she begins: taken for a turn that was over, what she said about the answer was
   one given away with no mark, and she was told off in the middle of it. */
test('a reaction sent just after the mark is counted, and the card waits for it', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  await says(page, 'What does stipulation mean?');
  await hears(page, 'a condition');
  const right = 'Exactly, a specific condition attached to an agreement that both sides must accept.';
  await page.evaluate(t => { window.__tool('t1', 'mark_word', { word: 'stipulation', result: 'got_it' }); setTimeout(() => window.__begins(t), 20); }, right);
  expect(await answered(page, 't1')).toContain('You have already reacted to their answer');
  await expect(page.locator('.al-card'), 'gone while she was still reacting').toBeVisible();
  await page.evaluate(t => window.__spoken(t), right);
  expect(await sent(page, 'respond'), 'told off for a word that was marked').toEqual([]);
});

/* Fault, seen in the same call: an answer with a breath in it stood twice on the screen. */
test('an answer that comes again, longer, is one answer', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  await says(page, 'What does stipulation mean?');
  await hears(page, 'a condition');
  await hears(page, 'a condition');
  await hears(page, 'a condition in an agreement');
  await expect(page.locator('.al-you')).toHaveText(/^You\s*a condition in an agreement$/i);
  /* talked over, so she has not had her say and it is still the same answer */
  await page.evaluate(() => { window.__begins('Yes, that is it.'); window.__spoken('Yes, that is it.', true); });
  await hears(page, 'a condition in an agreement, I think');
  await expect(page.locator('.al-you')).toHaveText(/^You\s*a condition in an agreement, I think$/i);
  await says(page, 'Yes.');
  await hears(page, 'thank you');
  await expect(page.locator('.al-you')).toHaveText(/^You\s*thank you$/i);
});

/* Faults: "I don't know" said to one question and then to the next taken for the same answer told of
   again, and not heard; and the copy of her words under the old name, coming late, taken for an
   answer to it. Either way she would be told that she had answered what she had not. */
test('the same answer to the next question is heard', async ({ page }) => {
  await booklet(page);
  await call(page);
  await up(page);
  await says(page, 'What does stipulation mean?');
  await hears(page, 'I do not know');
  await says(page, 'Have a try.');
  await hears(page, 'I do not know');
  await page.evaluate(() => { const say = window.__say; say('started_speaking', { role: 'pal' }); say('utterance.streaming', { role: 'replica', speech: 'Have a try.', final: true }); window.__tool('t1', 'give_hint', { word: 'stipulation' }); });
  expect(await answered(page, 't1')).toContain('If they gave a wrong answer, first say kindly');
});

/* Faults: muted on the screen and heard in the room; the booklet's own microphone closed with the
   call; and a page that is left with the call still open. */
test('muting reaches the room, and every way out leaves it', async ({ page }) => {
  await booklet(page);
  await page.locator('.dest[data-dest="study"]').click();
  const r = await page.evaluate(async () => {
    const { joinCall } = await import('./anam.js');
    const x = new AudioContext(), mic = x.createMediaStreamDestination().stream, nothing = () => {}, wait = () => new Promise(r => setTimeout(r, 300));
    const call = await joinCall({ by: 'tavus', pass: { id: 'c', url: 'https://x.daily.co/c', token: 't' }, seconds: 100, notes: ['n'], cards: [{ w: 'a', d: 'b', kind: 'meaning', question: 'a?', hint: 'b' }], mic,
      video: document.getElementById('fc-avv'), see: { word: nothing, hint: nothing, mark: nothing, turn: nothing, heard: nothing, over: nothing } });
    const theirs = window.__room.opts.audioSource;
    call.mute(true); await wait(); call.mute(false); await wait(); call.hangUp(); call.hangUp(); await wait();
    return [theirs !== mic.getAudioTracks()[0], window.__room.audio, theirs.readyState, mic.getAudioTracks()[0].readyState, window.__room.left];
  });
  expect(r).toEqual([true, [false, true], 'ended', 'live', 1]);
  for (const [how, out] of [['closed', () => page.locator('#fc-x').click()], ['left the page', () => page.evaluate(() => dispatchEvent(new Event('pagehide')))],
      /* the app minimised or the phone locked: no pagehide, and a call paid by the minute ran on */
      ['minimised', () => page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; })]]) {
    await page.evaluate(() => { window.__room.left = 0; });
    await call(page); await up(page); await out();
    await expect.poll(() => page.evaluate(() => window.__room.left), { message: how }).toBe(1);
  }
});

/* Fault: a call that is lost taking the test with it. */
test('a call that fails or drops leaves the test going, with a voice', async ({ page }) => {
  await booklet(page);
  await page.evaluate(() => { window.__join = 'no'; });
  await call(page);
  await expect(page.locator('.al-note')).toHaveText('The call did not start, so it is just a voice.');
  await page.locator('#fc-x').click();
  await page.evaluate(() => { window.__join = ''; });
  await call(page);
  await up(page);
  await page.evaluate(() => window.__room.h['participant-left']({ participant: { local: false } }));
  await expect(page.locator('.al-note')).toHaveText('The call dropped out, so it is just a voice now.');
  await expect(page.locator('.al-q')).toHaveText('What does “stipulation” mean?');
});
