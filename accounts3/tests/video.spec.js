/* The spoken test as a video call: the same test with a face on it.
 *
 * Simli cannot run here and is paid for by the minute, so its script is replaced by a stand-in
 * that does what the real one was seen to do: begins, says "speaking" when sound reaches it and
 * "silent" when it runs out. What is pinned is ours: who is offered a call, what they are told
 * first, whose voice it is, that it is always hung up, and that a face that fails never takes the
 * test with it. How a face looks and sounds is not tested here and cannot be.
 */
import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 812 };
const SDK = 'https://cdn.jsdelivr.net/npm/simli-client@3.2.0/+esm';
const FAKE = `
export const LogLevel = { ERROR: 3 };
export class SimliClient {
  constructor(pass) { this.pass = pass; this.h = {}; this.sent = 0; this.stopped = 0; (window.__calls ||= []).push(this); }
  on(k, f) { (this.h[k] ||= []).push(f); }
  emit(k, ...a) { (this.h[k] || []).forEach(f => f(...a)); }
  async start() { const m = window.__join; if (m === 'no') throw new Error('refused'); if (m === 'wait') await new Promise(r => { window.__joined = r; }); }
  sendAudioData(b) {
    this.sent += b.length;
    if (window.__mute) return;
    if (!this.talking) { this.talking = true; setTimeout(() => this.emit('speaking'), 5); }
    clearTimeout(this.q); this.q = setTimeout(() => { this.talking = false; this.emit('silent'); }, window.__quiet || 40);
  }
  async stop() { this.stopped++; }
}`;

/* Signed in to a gateway that offers a call with Hank, with a lent judge and the real voice path. */
async function booklet(page, { seen = true, size = PHONE, video = { name: 'Hank', voice: 'ash' }, pass = { status: 200, body: { pass: 'one-call', name: 'Hank' } }, sound = 2400 } = {}) {
  await page.setViewportSize(size);
  const net = { voice: [], passes: 0, face: null };
  await page.route(SDK, r => r.fulfill({ contentType: 'text/javascript', body: FAKE }));
  await page.route('**/functions/v1/speak?*', r => {
    net.voice.push(JSON.parse(r.request().postData()));
    return r.fulfill({ status: 200, contentType: 'audio/pcm;rate=24000', body: Buffer.alloc(sound) }).catch(() => {});
  });
  await page.route('**/functions/v1/speak/aloud/face?*', r => { net.passes++; net.face = JSON.parse(r.request().postData()).face; return r.fulfill({ status: pass.status, json: pass.body }); });
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  await page.evaluate(({ seen, video }) => {
    window.__own = [];
    testAloud = { answer: async () => window.__next || { heard: 'hm', verdict: 'other', why: '' }, line: b => { window.__own.push(b); return window.__write ? window.__write(b) : ''; } };
    GATEWAY = { enabled: true, tts: { enabled: false, voice: 'marin', aloud: true, manner: 'warm', video } };
    cloudSession = async () => ({ access_token: 'reader' });
    aloudPause = 60000;
    localStorage.setItem('vocab-aloud-open-ok', '1');
    if (seen) localStorage.setItem('vocab-video-open-ok', '1');
    /* what the device or the booklet says for itself, and not through the face */
    window.__aloneSaid = 0;
    speechSynthesis.speak = u => { if (u.text) window.__aloneSaid++; if (u.onend) setTimeout(u.onend, 0); };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.__aloneSaid++; return play.call(this); };      /* a line kept from before */
    const real = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () { window.__aloneSaid++; return real.call(this); };
  }, { seen, video });
  return net;
}
const CARDS = [
  { w: 'stipulation', d: 'A specific condition attached to an agreement, which both sides must accept.', e: 'She accepted the job with one *stipulation*: she would never work weekends, whatever happened.', a: 'شرط' },
  { w: 'gaunt', d: 'Thin and hollow-looking.' },
];
async function call(page, words = CARDS) {
  await page.locator('.dest[data-dest="study"]').click();
  await page.evaluate(ws => { fcFront = 'video'; aloudStart(ws); }, words);
}
const state = page => page.evaluate(() => A && A.state);
const turn = page => expect.poll(() => state(page), { timeout: 15000 }).toBe('listening');
const answer = async (page, next) => page.evaluate(n => { window.__next = n; aloudSend(A, null); }, next);
const calls = page => page.evaluate(() => (window.__calls || []).map(c => ({ pass: c.pass, sent: c.sent, stopped: c.stopped })));

/* Faults: a call offered where the console has none; one that cannot be found, or that does not
   say who it is with. */
test('a video call is a fourth way of being asked, and only where there is one', async ({ page }) => {
  await booklet(page, { video: null });
  await page.locator('.dest[data-dest="study"]').click();
  await expect(page.locator('#fc [data-front="aloud"]')).toHaveCount(1);
  await expect(page.locator('#fc [data-front="video"]')).toHaveCount(0);
  await page.evaluate(() => { GATEWAY.tts.video = { name: 'Hank', voice: 'ash' }; gatewayShow(); });
  const b = page.locator('#fc [data-front="video"]');
  await expect(b).toHaveText('Video call');
  await b.click();
  await expect(page.locator('#fc-subline')).toHaveText(/^Hank asks about each word, face to face/);
  /* Fault: four buttons on one line ran off a small phone. */
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 740 });
    const boxes = await page.locator('#fc .seg[aria-label="How to ask"] .btn').evaluateAll(bs => bs.map(b => b.getBoundingClientRect()).map(r => [Math.round(r.top), r.right]));
    expect(new Set(boxes.map(x => x[0])).size, `two lines at ${width}`).toBe(1);
    expect(Math.max(...boxes.map(x => x[1])), `off the side at ${width}`).toBeLessThanOrEqual(width);
  }
  /* the console turns it off with the picker open */
  await page.evaluate(() => { GATEWAY.tts.video = null; gatewayShow(); });
  await expect(page.locator('#fc [data-front="aloud"]')).toHaveAttribute('aria-pressed', 'true');
});

/* Fault: somebody who had read about the voice was put on a call without being told that the
   face is another company's, or that it is not a person. Nothing is bought before they agree. */
test('the first call says who makes the face, before anything happens', async ({ page }) => {
  const net = await booklet(page, { seen: false });
  await call(page);
  const n = page.locator('.al-notice');
  await expect(n).toContainText('Hank is made by AI');
  await expect(n).toContainText('another company, Simli');
  await expect(n).toContainText('your camera is never used');
  await page.waitForTimeout(200);
  expect([net.passes, net.voice.length, await calls(page)]).toEqual([0, 0, []]);
  await page.locator('[data-al="back"]').click();
  expect(net.passes).toBe(0);
  await call(page);
  await page.locator('[data-al="begin"]').click();
  await turn(page);
  await page.locator('[data-al="finish"]').click();
  await call(page);
  await expect(page.locator('.al-notice')).toHaveCount(0);
});

/* Faults: the reader's chosen voice on somebody else's face; the booklet saying the line as well,
   so it is heard twice; sound sent at the wrong speed (24 kHz sent as 16 is a slow, deep voice). */
test('the face says the lines, in its own voice, and nothing else does', async ({ page }) => {
  const net = await booklet(page);
  await page.evaluate(() => { aiVoice = 'sage'; window.__write = b => b.kind === 'hello' ? 'I am Hank.' : ''; });
  await call(page);
  await expect(page.locator('#fc-av')).toBeVisible();
  await turn(page);
  expect([net.passes, net.face], 'called somebody other than it said').toEqual([1, 'Hank']);
  expect(net.voice.every(b => b.voice === 'ash' && b.for === 'aloud')).toBe(true);
  /* the lines of a call may be another company's to say than a plain test's (December 2026) */
  expect(net.voice.every(b => b.call === true), 'a call’s lines asked of whoever says a plain test’s').toBe(true);
  expect(await page.evaluate(() => window.__own[0])).toMatchObject({ kind: 'hello', face: 'Hank' });
  const [c] = await calls(page);
  expect(c.pass).toBe('one-call');
  expect(c.sent, 'hello, the name and the question, at two bytes in three').toBe(3 * 1600);
  expect(await page.evaluate(() => window.__aloneSaid)).toBe(0);
  await expect(page.locator('.al-q')).toHaveText('What does “stipulation” mean?');
  /* kept, so the second asking comes from the device and reaches the face the same */
  const n = net.voice.length;
  await page.locator('[data-al="repeat"]').click();
  await turn(page);
  expect(net.voice.length - n).toBeLessThanOrEqual(1);
  expect((await calls(page))[0].sent).toBe(5 * 1600);
});

/* Fault: a pause at a comma taken for the end of the line, which opened the microphone on the
   last words. The turn comes when the face is silent after all of it. */
test('a pause in the middle of a line does not hand over the turn', async ({ page }) => {
  await booklet(page, { sound: 24000 * 2 * 2 });              /* two seconds a line */
  await page.evaluate(() => { window.__calls = []; });
  await call(page, [CARDS[1]]);
  await expect.poll(() => page.evaluate(() => A.shown), { timeout: 10000 }).toBe(true);
  await page.evaluate(() => { const c = window.__calls[0]; c.emit('speaking'); c.emit('silent'); });
  await page.waitForTimeout(300);
  expect(await state(page)).toBe('speaking');
});

/* Fault: a call left open is paid for until it ends by itself. Every way out hangs up, once. */
test('every way out of the test hangs up', async ({ page }) => {
  await booklet(page);
  const up = async () => { await call(page, [CARDS[1]]); await turn(page); expect((await calls(page)).at(-1).stopped).toBe(0); };
  const down = async (how) => { await expect.poll(async () => (await calls(page)).at(-1).stopped, { message: how }).toBe(1); await expect(page.locator('#fc-av')).toBeHidden(); };
  await up(); await page.locator('[data-al="finish"]').click(); await down('finished early');
  await up(); await page.locator('#fc-x').click(); await down('closed');
  await up(); await page.locator('[data-al="tell"]').click(); await expect.poll(() => state(page)).toBe('marked');
  await page.evaluate(() => aloudNext()); await expect(page.locator('.al-res')).toBeVisible(); await down('came to the end');
  await up(); await page.evaluate(() => dispatchEvent(new Event('pagehide'))); await down('left the page');
  /* the app minimised or the phone locked: no pagehide, and the face, paid by the minute, stayed */
  await up(); await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; }); await down('minimised');

  /* closed while it was still joining: the call that arrives afterwards belongs to nobody */
  await page.evaluate(() => { window.__join = 'wait'; aloudStop(); });
  await call(page, [CARDS[1]]);
  await expect.poll(() => page.evaluate(() => !!window.__joined)).toBe(true);
  await expect(page.locator('.av-wait')).toHaveText('Hank is joining');
  await page.locator('#fc-x').click();
  await page.evaluate(() => window.__joined());
  await down('closed while joining');
});

/* Fault: a face that does not come taking the test with it. The pass refused, the call refused, a
   script that will not load: each is a test with the voice alone, and a line saying so. */
for (const [why, pass, join, sdk] of [
  ['no pass', { status: 409, body: { error: 'video calls are off' } }, '', true],
  ['the call refused', undefined, 'no', true],
  ['no script', undefined, '', false],
]) test(`no face (${why}), and the test goes on with the voice`, async ({ page }) => {
  await booklet(page, pass ? { pass } : {});
  if (!sdk) { await page.unroute(SDK); await page.route(SDK, r => r.abort()); }
  await page.evaluate(j => { window.__join = j; }, join);
  await call(page);
  await turn(page);
  await expect(page.locator('#fc-av')).toBeHidden();
  await expect(page.locator('.al-note')).toHaveText('The picture did not arrive, so it is just the voice.');
  await expect(page.locator('.al-q')).toHaveText('What does “stipulation” mean?');
  expect(await page.evaluate(() => window.__aloneSaid)).toBeGreaterThan(0);
});

/* Faults: the picture going in the middle of a line, and the line going with it; and a face that
   is there and says nothing, in front of a reader who waits. The voice says the line again. */
for (const how of ['drops', 'says nothing']) test(`a face that ${how} hands the line to the voice`, async ({ page }) => {
  const net = await booklet(page);
  await call(page);
  await turn(page);
  expect(await page.evaluate(() => window.__aloneSaid)).toBe(0);
  await page.evaluate(() => { window.__mute = true; });
  await page.locator('[data-al="hint"]').click();
  if (how === 'drops') { await expect.poll(() => state(page)).toBe('speaking'); await page.evaluate(() => window.__calls[0].emit('stop')); }
  await turn(page);
  await expect(page.locator('#fc-av')).toBeHidden();
  await expect(page.locator('.al-note')).toHaveText('The picture dropped out, so it is just the voice now.');
  await expect(page.locator('.al-clue .k')).toHaveText('In a sentence');
  expect(await page.evaluate(() => window.__aloneSaid), 'opening words and hint').toBe(2);
  expect((await calls(page))[0].stopped, 'left open').toBe(1);
  expect(net.voice.every(b => b.voice === 'ash'), 'the voice changed with the picture').toBe(true);
});

/* Faults, all seen in the mockup: the question written across the picture; the buttons pushed off
   a phone by it; the circle over the words, the hint's picture or the card. */
for (const size of [{ width: 375, height: 812 }, { width: 375, height: 667 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }, { width: 812, height: 375 }])
  test(`the face covers nothing, at ${size.width}×${size.height}`, async ({ page }) => {
    const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAADklEQVR4nGNoQAIMODkAXzYSAY5zHKsAAAAASUVORK5CYII=', 'base64');
    await page.route(/https:\/\/(upload|thumb)\.wikimedia\.org\/.*/, r => r.fulfill({ body: PIXEL, contentType: 'image/png' }));
    await booklet(page, { size });
    await page.evaluate(() => { window.__write = b => b.kind === 'aside' ? 'I cannot give that away, but you can always have a hint if you want one.' : ''; });
    const i = JSON.stringify({ src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Loom.jpg/500px-Loom.jpg', by: 'A', lic: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:Loom.jpg' });
    const look = async (when, least) => {
      const r = await page.evaluate(() => {
        const av = document.getElementById('fc-av').getBoundingClientRect(), over = [];
        document.querySelectorAll('.al-state,.al-q,.al-said,.al-you,.al-note,.al-pic,.al-card,.al-mic,.al-asks button,.al-finish,.al-move,.fc-top > *').forEach(n => {
          const q = document.createRange(); q.selectNodeContents(n);
          for (const t of n.matches('p') ? q.getClientRects() : [n.getBoundingClientRect()])
            if (t.width && t.height && Math.min(t.right, av.right) - Math.max(t.left, av.left) > 1 && Math.min(t.bottom, av.bottom) - Math.max(t.top, av.top) > 1) { over.push(n.className); break; }
        });
        return { over, w: av.width, h: av.height, side: document.documentElement.scrollWidth - innerWidth, inside: av.left >= 0 && av.right <= innerWidth && av.top >= 0 && av.bottom <= innerHeight };
      });
      expect(r.over, `${when}: the face is over these`).toEqual([]);
      expect(r.inside, when).toBe(true);
      expect(r.side, when).toBeLessThanOrEqual(0);
      expect(Math.min(r.w, r.h), `${when}: too small to be a face`).toBeGreaterThanOrEqual(least);
    };
    await call(page, [{ ...CARDS[0], i }, CARDS[1]]);
    await turn(page);
    await look('asked', 150);
    await answer(page, { heard: 'What is the answer? I have never seen this word in my life.', verdict: 'other', why: '' });
    await turn(page);
    await look('after a remark', 150);
    await answer(page, { heard: 'a kind of jug', verdict: 'wrong', why: '' });
    await turn(page);
    await expect(page.locator('.al-pic')).toBeVisible();
    await look('with the hint', 84);
    for (const k of ['mic', 'tell']) { await page.locator(`[data-al="${k}"]`).scrollIntoViewIfNeeded(); await expect(page.locator(`[data-al="${k}"]`)).toBeInViewport(); }
    await page.locator('[data-al="tell"]').click();
    await expect.poll(() => state(page)).toBe('marked');
    await page.locator('#fc-body').evaluate(b => b.scrollTo(0, 0));
    await look('with the card', 84);
  });

/* The sound the face is given, whatever the network does to it on the way. */
test('sound made for the voice reaches the face whole, however it is split', async ({ page }) => {
  await booklet(page);
  const r = await page.evaluate(async () => {
    const { thinner } = await import('./face.js');
    const src = new Int16Array(300).map((_, i) => i * 100 - 15000), bytes = new Uint8Array(src.buffer);
    const through = sizes => { const t = thinner(), out = []; let at = 0, i = 0; while (at < bytes.length) { const n = sizes[i++ % sizes.length]; out.push(...t(bytes.slice(at, at + n))); at += n; } return out; };
    const whole = through([600]);
    return { n: whole.length, same: [[1], [7, 5], [4], [599, 1]].every(z => String(through(z)) === String(whole)), first: [...new Int16Array(new Uint8Array(whole).buffer)].slice(0, 4) };
  });
  expect(r).toEqual({ n: 400, same: true, first: [-15000, -14850, -14700, -14550] });
});

/* Fault: in the small circle the word AI stood on the face itself: over the mouth first, then, in
   answer to that, on the forehead. It belongs on the rim, and the circle must still be one. */
test('the label stands on the rim of the small circle, clear of the face and of the words', async ({ page }) => {
  await booklet(page);
  await call(page);
  await turn(page);
  await page.evaluate(() => { window.__write = () => ''; });
  await answer(page, { heard: 'a condition', verdict: 'right', why: 'That is it.' });
  await expect.poll(() => state(page)).toBe('marked');
  const r = await page.evaluate(() => {
    const box = n => document.querySelector(n).getBoundingClientRect(), av = box('#fc-av'), ai = box('#fc-av .av-ai');
    const words = [...document.querySelectorAll('.al-talk > *, .al-card, .fc-body .card')].filter(n => n.offsetParent).map(n => { const g = document.createRange(); g.selectNodeContents(n); return [...g.getClientRects()]; }).flat();
    return { small: av.width, middle: (ai.top + ai.bottom) / 2 - av.bottom, centred: Math.abs((ai.left + ai.right) / 2 - (av.left + av.right) / 2),
      over: words.filter(w => w.width && w.left < ai.right && w.right > ai.left && w.top < ai.bottom && w.bottom > ai.top).length,
      clip: getComputedStyle(document.querySelector('#fc-av video')).clipPath };
  });
  expect(r.small).toBe(84);
  expect(Math.abs(r.middle), 'not on the rim').toBeLessThanOrEqual(4);
  expect(r.centred).toBeLessThanOrEqual(1);
  expect(r.over, 'it lies over the words').toBe(0);
  expect(r.clip, 'a square picture').toContain('circle');
});
