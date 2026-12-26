/* Spoken words (OpenAI through the gateway), pinned without an account.
 *
 * The local harness blanks SUPABASE_URL, so there is no session and no gateway —
 * cloudOn() is false here by construction. What is pinned is everything around
 * the network: the toggle contract, the cache (repeats never re-fetch), the
 * silent OS fallback, and the validation that keeps absurd input off the wire.
 * The wire itself — key, endpoint, MP3 bytes — is the Test voice button's job
 * in admin.html, where a human hears it.
 */
import { test, expect } from '@playwright/test';

async function stock(page) {
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
}

/* Factory bytes: a stub MP3 is never decoded — play() is stubbed too — so four
   bytes stand in for any audio. What matters is the journey, not the sound. */
const BYTES = new Uint8Array([0x49, 0x44, 0x33, 0x00]);

async function withStubs(page, { fail = false } = {}) {
  /* Counted inside the page: counting from the route handler would mean calling
     back into the page from inside request handling, which deadlocks. */
  await page.addInitScript(() => {
    window.__fetchCount = 0;
    window.__played = [];
    const _fetch = window.fetch;
    window.fetch = function (url, opts) {
      if (String(url).includes('/functions/v1/speak')) window.__fetchCount++;
      return _fetch.call(this, url, opts);
    };
    const proto = window.HTMLAudioElement.prototype;
    proto.play = function () {
      window.__played.push({ src: this.currentSrc || this.src, rate: this.playbackRate });
      return Promise.resolve();
    };
  });
  await page.route('**/functions/v1/speak?*', async (route) => {
    if (fail) return route.abort();
    return route.fulfill({ status: 200, contentType: 'audio/mpeg', body: Buffer.from(BYTES) });
  });
}

test('without an account the cloud path never fires', async ({ page }) => {
  await page.addInitScript(() => {
    window.__fetchCount = 0;
    const _fetch = window.fetch;
    window.fetch = function (url, opts) {
      if (String(url).includes('/functions/v1/speak')) window.__fetchCount++;
      return _fetch.call(this, url, opts);
    };
  });
  await stock(page);
  const r = await page.evaluate(() => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    speak('fealty', btn);
    const out = { cloud: cloudOn(), fetches: window.__fetchCount || 0 };
    stopSpeech(); current = null;
    btn.remove();
    return out;
  });
  expect(r.cloud, 'the gateway answered with no account').toBe(false);
  expect(r.fetches, 'the OS path reached for the network').toBe(0);
});

test('a repeat never re-fetches, and the button shows speaking', async ({ page }) => {
  await withStubs(page);
  await stock(page);
  const r = await page.evaluate(async () => {
    /* A session the harness can never really have: without one the code
       correctly refuses to even ask, which the first test pins. Here the
       network itself is under test, so the session is lent. */
    testSession = async () => ({ access_token: 'test' });
    aiVoice = 'cedar';
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    await speakCloud('fealty', btn);
    const first = {
      speaking: btn.classList.contains('speaking'),
      played: window.__played.length,
      rate: window.__played.length ? window.__played[0].rate : null,
    };
    const btn2 = document.createElement('button');
    document.body.appendChild(btn2);
    await speakCloud('fealty', btn2);
    const out = { first, fetches: window.__fetchCount, secondSpeaking: btn2.classList.contains('speaking') };
    stopSpeech(); current = null;
    btn.remove(); btn2.remove();
    return out;
  });
  expect(r.first.speaking, 'no speaking state on the button').toBe(true);
  expect(r.first.played, 'audio never played').toBe(1);
  expect(r.first.rate, 'the rate did not reach the element').toBe(0.9);
  expect(r.fetches, 'the repeat went back to the network').toBe(1);
  expect(r.secondSpeaking, 'the cached repeat shows nothing').toBe(true);
});

test('a failed fetch falls back silently', async ({ page }) => {
  /* No engine here at all. Deleted, not nulled: the app detects speech with
     `'speechSynthesis' in window`, and a present-but-undefined property reads
     as an engine that then explodes on first touch. */
  await page.addInitScript(() => {
    try { delete window.speechSynthesis; } catch {}
  });
  await withStubs(page, { fail: true });
  await stock(page);
  const r = await page.evaluate(async () => {
    testSession = async () => ({ access_token: 'test' });
    aiVoice = 'cedar';
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    await speakCloud('a sentence that will not arrive', btn);
    const out = {
      fetches: window.__fetchCount,
      speaking: btn.classList.contains('speaking'),
      currentNull: current === null,
    };
    btn.remove();
    return out;
  });
  expect(r.fetches, 'nothing was even attempted').toBe(1);
  expect(r.speaking, 'the failed button stayed lit').toBe(false);
  expect(r.currentNull, 'a dead request still owns the voice').toBe(true);
});

test('absurd input never reaches the network', async ({ page }) => {
  await page.addInitScript(() => {
    try { delete window.speechSynthesis; } catch {}
  });
  await withStubs(page);
  await stock(page);
  const r = await page.evaluate(async () => {
    aiVoice = 'cedar';
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    await speakCloud('', btn);
    await speakCloud('x'.repeat(2001), btn);
    await speakCloud('pay <b>now</b>', btn);
    const out = { fetches: window.__fetchCount, speaking: btn.classList.contains('speaking') };
    stopSpeech(); current = null;
    btn.remove();
    return out;
  });
  expect(r.fetches, 'validation let something through').toBe(0);
  expect(r.speaking).toBe(false);
});

/* The fault: the booklet labelled every answer from the gateway as MP3, in Cache Storage
   and on the blob it plays. That was true until OpenAI retired its speech models and the
   voice moved to a Realtime model, which only gives WAV. A WAV labelled MP3 plays only
   where the browser sniffs past the label, so the type has to come from the server. */
test('a WAV from the gateway is kept and played as WAV', async ({ page }) => {
  await withStubs(page);
  await page.route('**/functions/v1/speak?*', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/wav', body: Buffer.from(BYTES) }));
  await stock(page);
  const r = await page.evaluate(async () => {
    testSession = async () => ({ access_token: 'test' });
    aiVoice = 'cedar';
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    await speakCloud('fealty', btn);
    const src = window.__played[0] && window.__played[0].src;
    const played = src ? (await fetch(src)).headers.get('Content-Type') : null;
    const c = await caches.open('tts-v3');
    const [hit] = await c.matchAll();
    const kept = hit ? hit.headers.get('Content-Type') : null;
    stopSpeech(); current = null; btn.remove();
    return { played, kept };
  });
  expect(r.played, 'the blob played was not labelled WAV').toBe('audio/wav');
  expect(r.kept, 'the cached copy was not labelled WAV').toBe('audio/wav');
});

/* The fault: fable, onyx and nova went with OpenAI's speech models, and the Realtime model
   refuses them by name. A reader who had chosen one would send it on every press, be
   refused, and hear the device voice with no word as to why. The saved choice has to be
   dropped so the default can take its place. */
test('a voice that no longer exists is forgotten, not sent', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('vocab-voice-ai', 'nova'); } catch (e) {} });
  await stock(page);
  const r = await page.evaluate(() => ({ voice: aiVoice, listed: AI_VOICES.includes('nova') }));
  expect(r.listed, 'nova is still offered').toBe(false);
  expect(r.voice, 'the retired voice survived the page load').toBe(null);
});

/* Faults: ElevenLabs reading the cards while the list still offered OpenAI's ten, none of which it
   has; a reader's choice of one company's voice lost, or sent to the other, when the voice moves and
   moves back; and the spoken test asked for in a voice OpenAI does not have. */
test('the voices offered are those of whoever reads the cards', async ({ page }) => {
  /* The build under test has no account and so never offers a cloud voice. That one guard is
     lifted, and the list, the choice and what is sent are the app's own. */
  await page.route('**/index.local.html', async r => {
    const body = await (await r.fetch()).text(), guard = 'const cloudOn = ()=> !!(ACCOUNTS &&';
    expect(body.split(guard).length, 'the guard this test lifts has moved').toBe(2);
    await r.fulfill({ contentType: 'text/html', body: body.replace(guard, 'const cloudOn = ()=> !!(window.__account &&') });
  });
  await page.addInitScript(() => { try { localStorage.setItem('vocab-voice-ai', 'coral'); } catch (e) {} });
  await withStubs(page);
  const sent = [];
  page.on('request', r => { if (r.url().split('?')[0].endsWith('/functions/v1/speak')) sent.push(JSON.parse(r.postData())); });
  await stock(page);
  await page.evaluate(() => { window.__account = true; testSession = async () => ({ access_token: 'test' }); });
  const now = more => page.evaluate(m => {
    GATEWAY = { ...GATEWAY, tts: { enabled: true, voice: 'ash', aloud: true, ...m } }; applyCloudVoice();
    return { at: vSel.value, offered: [...vSel.options].map(o => o.textContent), test: aloudVoice({}).voice };
  }, more);
  const other = { voice: 'George', test_voice: 'sage', voices: [['Bella', 'bright, American'], ['George', 'warm, British']] };
  expect(await now({})).toMatchObject({ at: 'coral', test: 'coral' });
  expect(await now(other)).toEqual({ at: 'George', offered: ['Bella — bright, American', 'George — warm, British'], test: 'sage' });
  await page.evaluate(() => { vSel.value = 'Bella'; vSel.dispatchEvent(new Event('change')); });
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ voice: 'Bella' });
  expect((await now(other)).test, 'the test was asked for in a voice OpenAI does not have').toBe('sage');
  /* and with nobody else chosen for the questions, they are said by whoever reads the cards, in the
     voice the reader chose of theirs (December 2026). It was OpenAI's own default, which they lack. */
  expect((await now({ ...other, test_voice: null })).test).toBe('Bella');
  const back = await now({});
  expect(back.at, 'the choice made before the voice moved was lost').toBe('coral');
  expect(back.offered).toHaveLength(10);
  expect((await now(other)).at, 'and the choice made since').toBe('Bella');
  /* a voice with no choice of its own yet: the administrator's */
  await page.evaluate(() => { localStorage.clear(); aiVoice = 'coral'; });
  expect((await now(other)).at).toBe('George');
});

/* Fault: an answer given in a call written down and judged by whoever does it for a plain test, when
   a call has its own. The recording is a form, so the address is what says which it is. */
test('an answer says whether it was given in a call', async ({ page }) => {
  await stock(page);
  const asked = [];
  await page.route('**/functions/v1/speak/aloud/answer*', r => { asked.push(new URL(r.request().url()).searchParams.get('call')); return r.fulfill({ json: { heard: 'x', verdict: 'right', why: '' } }); });
  await page.evaluate(async () => {
    cloudSession = async () => ({ access_token: 'test' });
    for (const call of [true, false]) await aloudPost(new Blob(['x'], { type: 'audio/webm' }), { w: 'fealty', d: 'loyalty' }, 'meaning', call);
  });
  expect(asked).toEqual(['1', null]);
});

/* The fault: audio kept under the old model would keep playing the old voice for every
   word a reader had already heard, beside the new voice on the rest. The old store goes. */
test('audio kept for the retired voice is cleared', async ({ page }) => {
  await stock(page);
  await page.evaluate(async () => {
    const c = await caches.open('tts-v2');
    await c.put('/__tts__/v2/nova/0.9/abc', new Response('x'));
  });
  await page.reload();
  await page.locator('.card').first().waitFor();
  await expect.poll(() => page.evaluate(() => caches.has('tts-v2')),
    { message: 'the old voice store is still there' }).toBe(false);
});

/* ---- streamed words ------------------------------------------------------------------
   The gateway answers a Realtime voice with bare PCM, piece by piece, as OpenAI makes it.
   Here the network is a stream the test feeds by hand, and Web Audio is a recorder, so
   what is checked is when each piece is scheduled, not what it sounds like. */
async function withStream(page) {
  await page.addInitScript(() => {
    window.__starts = []; window.__stopped = 0; window.__sent = []; window.__os = 0;
    class FakeCtx {
      constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; }
      resume() {}
      createBuffer(ch, n, hz) { const d = new Float32Array(n); return { duration: n / hz, length: n, getChannelData: () => d }; }
      createBufferSource() {
        const s = { buffer: null, connect() {}, start(at) { window.__starts.push({ at, n: s.buffer.length, first: s.buffer.getChannelData(0)[0] }); }, stop() { window.__stopped++; } };
        return s;
      }
    }
    window.AudioContext = FakeCtx;
    const _fetch = window.fetch;
    window.fetch = function (url, opts) {
      if (!String(url).includes('/functions/v1/speak')) return _fetch.call(this, url, opts);
      window.__sent.push(JSON.parse(opts.body));
      const body = new ReadableStream({ start(c) { window.__ctl = c; } });
      return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'audio/pcm;rate=24000' } }));
    };
    const proto = window.HTMLAudioElement.prototype;
    window.__played = [];
    proto.play = function () { window.__played.push({ rate: this.playbackRate }); return Promise.resolve(); };
  });
  await stock(page);
  await page.evaluate(() => {
    testSession = async () => ({ access_token: 'test' });
    aiVoice = 'cedar';
    speakOS = () => { window.__os++; };
  });
}
const tick = (page, ms = 30) => page.waitForTimeout(ms);

/* Fault: the pause before every new word. The booklet waited for the whole file, after the
   gateway had waited for the whole sentence. The first piece must sound while the rest is
   still on its way, and pieces split mid-sample by the network must join, not click. */
test('a streamed word starts at its first piece and joins the pieces without a gap', async ({ page }) => {
  await withStream(page);
  await page.evaluate(() => {
    window.__btn = document.createElement('button'); document.body.appendChild(window.__btn);
    window.__done = speakCloud('fealty', window.__btn);
  });
  await tick(page);
  /* Three bytes: one whole sample (0x4000 = 0.5) and half of the next. */
  await page.evaluate(() => window.__ctl.enqueue(new Uint8Array([0x00, 0x40, 0x00])));
  await tick(page);
  const early = await page.evaluate(() => ({ starts: window.__starts.length, speaking: window.__btn.classList.contains('speaking') }));
  expect(early.starts, 'nothing sounded until the whole word arrived').toBe(1);
  expect(early.speaking, 'the button did not show speaking at the first sound').toBe(true);
  await page.evaluate(() => { window.__ctl.enqueue(new Uint8Array([0x40, 0x00, 0xC0])); window.__ctl.close(); });
  const r = await page.evaluate(async () => {
    await window.__done;
    const c = await caches.open('tts-v3');
    const [hit] = await c.matchAll();
    return { starts: window.__starts, sent: window.__sent[0],
      mark: hit && hit.headers.get('X-Play-Rate'), size: hit && (await hit.arrayBuffer()).byteLength,
      speaking: window.__btn.classList.contains('speaking') };
  });
  expect(r.starts.map((s) => s.n), 'a sample split across two pieces was lost or doubled').toEqual([1, 2]);
  expect(r.starts[1].first, 'the split sample was put back together wrong').toBeCloseTo(0.5, 5);
  expect(r.starts[1].at, 'the second piece does not start where the first ends').toBeCloseTo(r.starts[0].at + 1 / 24000, 6);
  expect(r.sent.rate, "the reader's speed was not asked for").toBe(0.9);
  expect(r.sent.stream, 'never asked for a stream, so the gateway sends a whole file').toBe(true);
  expect(r.mark, 'kept without saying it is already at speed').toBe('1');
  expect(r.size, 'kept copy is not the whole word as a WAV').toBe(44 + 6);
  expect(r.speaking, 'still showing speaking after the word ended').toBe(false);
});

/* Fault: a word made at the reader's speed, slowed again on replay, plays at 0.81; and a word
   kept before streaming, made at ordinary speed, must still be slowed. */
test('a kept word plays at the speed it needs: streamed as it is, older ones slowed', async ({ page }) => {
  await withStream(page);
  const r = await page.evaluate(async () => {
    const c = await caches.open('tts-v3');
    const key = (t) => '/__tts__/v3/cedar/0.9/' + ttsHash(t);
    await c.put(key('new'), new Response(new Uint8Array(4), { headers: { 'Content-Type': 'audio/wav', 'X-Play-Rate': '1' } }));
    await c.put(key('old'), new Response(new Uint8Array(4), { headers: { 'Content-Type': 'audio/wav' } }));
    const b = document.createElement('button'); document.body.appendChild(b);
    await speakCloud('new', b); stopSpeech(); current = null;
    await speakCloud('old', b); stopSpeech(); current = null;
    return { rates: window.__played.map((p) => p.rate), fetched: window.__sent.length };
  });
  expect(r.fetched, 'a kept word went back to the network').toBe(0);
  expect(r.rates).toEqual([1, 0.9]);
});

/* Faults: a break before any sound must let the device read the word; a break after sound
   must not read it a second time from the top, and must keep nothing of the half. */
test('a stream that breaks: before sound the device reads it, after sound nothing is kept', async ({ page }) => {
  await withStream(page);
  const before = await page.evaluate(async () => {
    const b = document.createElement('button'); document.body.appendChild(b);
    const p = speakCloud('one', b);
    await new Promise((r) => setTimeout(r, 30));
    window.__ctl.error(new Error('cut'));
    await p;
    return window.__os;
  });
  expect(before, 'the device voice did not take over').toBe(1);
  const after = await page.evaluate(async () => {
    const b = document.createElement('button'); document.body.appendChild(b);
    const p = speakCloud('two', b);
    await new Promise((r) => setTimeout(r, 30));
    window.__ctl.enqueue(new Uint8Array([0, 0, 0, 0]));
    await new Promise((r) => setTimeout(r, 30));
    window.__ctl.error(new Error('cut'));
    await p;
    const c = await caches.open('tts-v3');
    return { os: window.__os, kept: (await c.keys()).length, speaking: b.classList.contains('speaking') };
  });
  expect(after.os, 'the device read it again after the voice had begun').toBe(1);
  expect(after.kept, 'half a word was kept for every replay').toBe(0);
  expect(after.speaking).toBe(false);
});

/* Fault: tapping another word while one streams left the first one talking underneath. */
test('a second tap stops a streamed word, and keeps nothing of it', async ({ page }) => {
  await withStream(page);
  const r = await page.evaluate(async () => {
    const b = document.createElement('button'); document.body.appendChild(b);
    const p = speakCloud('three', b);
    await new Promise((res) => setTimeout(res, 30));
    window.__ctl.enqueue(new Uint8Array([0, 0, 0, 0]));
    await new Promise((res) => setTimeout(res, 30));
    stopSpeech(); current = null;
    await p;
    const c = await caches.open('tts-v3');
    return { stopped: window.__stopped, kept: (await c.keys()).length, playing: aiPlaying };
  });
  expect(r.stopped, 'the scheduled sound was not stopped').toBe(1);
  expect(r.kept).toBe(0);
  expect(r.playing).toBe(null);
});

/* Fault: for about an hour the gateway streamed to every page, and the booklet from before
   streaming — which a reader's first open after a publish still runs, from the service
   worker — stored the bare sound. No browser plays bare sound, so the word went to the device
   voice on every tap after. The new booklet must give it a header and play it, slowed like any
   other word kept from before, without going back to the network. */
test('a word kept as bare sound plays as WAV at the reader speed, from the store', async ({ page }) => {
  await withStream(page);
  const r = await page.evaluate(async () => {
    const c = await caches.open('tts-v3');
    await c.put('/__tts__/v3/cedar/0.9/' + ttsHash('alchemy'),
      new Response(new Uint8Array([1, 0, 2, 0]), { headers: { 'Content-Type': 'audio/pcm;rate=24000' } }));
    let src = null;
    const proto = window.HTMLAudioElement.prototype;
    const was = proto.play;
    proto.play = function () { src = this.src; window.__played.push({ rate: this.playbackRate }); return Promise.resolve(); };
    const b = document.createElement('button'); document.body.appendChild(b);
    await speakCloud('alchemy', b);
    proto.play = was;
    const bytes = src ? new Uint8Array(await (await fetch(src)).arrayBuffer()) : null;
    stopSpeech(); current = null;
    return { head: bytes && String.fromCharCode(...bytes.slice(0, 4)), size: bytes && bytes.length,
      rate: window.__played[0] && window.__played[0].rate, fetched: window.__sent.length, device: window.__os };
  });
  expect(r.head, 'the bare sound was handed to the player as it was').toBe('RIFF');
  expect(r.size).toBe(44 + 4);
  expect(r.rate, 'made at ordinary speed, so it must be slowed here').toBe(0.9);
  expect(r.fetched).toBe(0);
  expect(r.device, 'the device voice read it instead').toBe(0);
});
