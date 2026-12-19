// @ts-check
/* The gateway console, which nothing covered until a class name went wrong.
 *
 * admin.html has no first-run question and no local mode: it asks the gateway who you are
 * and draws nothing until it answers. These cases skip that by unhiding the console and
 * calling paint() with a fixture — the same way the page is driven in a browser, minus the
 * network — so what is exercised is the real renderer and the real stylesheet.
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ADMIN = readFileSync(fileURLToPath(new URL('../admin.html', import.meta.url)), 'utf8');

/* Three providers: one doing the words, one local with no key, one holding the voice. */
const STATE = {
  providers: [
    {id:1, name:'anthropic', adapter:'anthropic', endpoint:'https://api.anthropic.com/v1/messages',
     model:'claude-sonnet-5', voice_model:'', key_last4:'KQAA'},
    {id:3, name:'LM Studio (local)', adapter:'openai', endpoint:'http://localhost:11434/v1/chat/completions',
     model:'nemotron', voice_model:''},
    {id:4, name:'OpenAI', adapter:'openai', endpoint:'https://api.openai.com/v1/chat/completions',
     model:'gpt-4o-mini', voice_model:'gpt-4o-mini-tts', key_last4:'aacA'},
  ],
  keys: [{provider_id:1},{provider_id:4}],
  capabilities: [{job:'translate', provider_id:1, enabled:true, tested_at:'2026-11-14T10:16:00Z'},
                 {job:'speech', provider_id:4, enabled:false, tested_at:'2026-11-14T08:52:00Z'}],
  config: {app_id:'marginalia', temperature:0.2, max_tokens:4000, batch_size:20,
           monthly_per_user:500, max_per_run:60, app_budget:8000, template:'x',
           tts_enabled:false, tts_voice:'nova', tts_instructions:'', tts_tested_at:null, aloud_tested_at:null},
  usage: {words:25, runs:14, failed:2, readers:3, budget:8000, resets:'2026-12-01'},
  errors: [],
};

async function console_(page) {
  await page.goto('/admin.html');
  await page.waitForFunction(() => typeof paint === 'function');
  await page.evaluate((s) => {
    document.getElementById('gate').hidden = true;
    document.getElementById('console').hidden = false;
    paint(s);
  }, STATE);
}

/* The fault: `.job` named two different things. table.prov had th.job/td.job for the Text
   and Voice radio columns long before the What is on block arrived and added a bare
   `.job{display:grid}` — which turned every one of those table cells into a three-column
   grid with a border on top. The headings stacked, the two radios stacked, and nothing
   errored. It shipped, because the block being worked on looked right and the table two
   sections above it was never looked at. */
test('the providers table is a table, not a grid', async ({ page }) => {
  await console_(page);

  const rows = page.locator('#provrows tr');
  await expect(rows).toHaveCount(STATE.providers.length);

  const shape = await page.evaluate(() => {
    const tr = document.querySelector('#provrows tr');
    const c  = [...tr.children];
    const th = [...document.querySelectorAll('table.prov thead th')].slice(0, 6);
    return {
      cells: c.length,
      headers: th.map(h => h.textContent.trim()),
      display: getComputedStyle(c[0]).display,
      borderTop: getComputedStyle(c[0]).borderTopWidth,
      /* The two radio cells sit on one line, as do their headings. If either stacks, some
         rule has made a table cell into a block. */
      cellsLevel: Math.abs(c[0].getBoundingClientRect().top - c[1].getBoundingClientRect().top) < 2,
      headersLevel: Math.abs(th[0].getBoundingClientRect().top - th[1].getBoundingClientRect().top) < 2,
    };
  });

  expect(shape.cells, 'a row does not have one cell per column').toBe(6);
  expect(shape.headers).toEqual(['Text', 'Voice', 'Provider', 'Model', 'Key', '']);
  expect(shape.display, 'a rule turned the Text cell into something other than a table cell').toBe('table-cell');
  expect(shape.borderTop, 'a rule gave the Text cell a border it should not have').toBe('0px');
  expect(shape.cellsLevel, 'the Text and Voice radios are stacked').toBe(true);
  expect(shape.headersLevel, 'the Text and Voice headings are stacked').toBe(true);
});

/* The cause, pinned at the source so the next person to reach for a short class name is
   stopped by a failing test rather than by a screenshot weeks later. */
test('no bare .job rule exists to collide with the table', () => {
  const css = ADMIN.slice(ADMIN.indexOf('<style>'), ADMIN.indexOf('</style>'));
  const bare = css.split('\n').filter(l => /^\s*\.job[\s{:.,]/.test(l));
  expect(bare, 'a bare .job rule is back; table.prov already owns th.job/td.job').toEqual([]);
});

/* The block the collision broke, still right afterwards. */
test('what is on shows one row per job, aligned', async ({ page }) => {
  await console_(page);

  await expect(page.locator('.jobrow')).toHaveCount(4);
  await expect(page.locator('#aloudstate')).toHaveText('Off');
  await expect(page.locator('#textstate')).toHaveText('On');
  await expect(page.locator('#ttsstate')).toHaveText('Off');
  await expect(page.locator('#textby')).toContainText('anthropic');
  await expect(page.locator('#ttsby')).toContainText('OpenAI');

  const aligned = await page.evaluate(() => {
    const L = id => document.getElementById(id).getBoundingClientRect();
    return {
      badges: Math.abs(L('textstate').left - L('ttsstate').left) < 1
           && Math.abs(L('textstate').left - L('aloudstate').left) < 1,
      providers: Math.abs(L('textby').left - L('ttsby').left) < 1,
      switches: Math.abs(L('texttoggle').right - L('ttstoggle').right) < 1
             && Math.abs(L('texttoggle').right - L('aloudtoggle').right) < 1,
    };
  });
  expect(aligned.badges, 'the On/Off badges do not line up').toBe(true);
  expect(aligned.providers, 'the provider lines do not line up').toBe(true);
  expect(aligned.switches, 'the switches do not line up').toBe(true);
});

/* Readers. The dashboard has said "3 readers" since the gateway existed and could never
   say which three, since when, or which of them was spending the budget. */
const READERS = {
  page: 1, perPage: 100, more: false,
  readers: [
    { id:'a', email:'owner@mail.test', via:'google', joined:'2026-08-02T10:00:00Z',
      last_seen:'2026-11-15T07:40:00Z', confirmed:true, admin:true, stocked:true,
      auto_merge:false, words:193, month:{words:25, runs:14, failed:2} },
    { id:'b', email:'tester@mail.test', via:'google', joined:'2026-11-14T19:12:00Z',
      last_seen:'2026-11-14T19:40:00Z', confirmed:true, admin:false, stocked:true,
      auto_merge:false, words:19, month:{words:0, runs:0, failed:0} },
    { id:'c', email:'stalled@mail.test', via:'email', joined:'2026-11-14T20:55:00Z',
      last_seen:'2026-11-14T20:55:00Z', confirmed:false, admin:false, stocked:false,
      auto_merge:false, words:0, month:{words:0, runs:0, failed:0} },
  ],
};

test('readers are listed with what each has cost', async ({ page }) => {
  await console_(page);
  await page.evaluate((d) => paintReaders(d), READERS);

  const rows = page.locator('#rdrrows tr');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('#rdrcount')).toHaveText('3 readers');

  /* The administrator is in the list and marked, not hidden: their own usage comes out of
     the same budget as everybody else's. */
  await expect(rows.nth(0)).toContainText('owner@mail.test');
  await expect(rows.nth(0)).toContainText('admin');
  await expect(rows.nth(0)).toContainText('193');
  await expect(rows.nth(0), 'a failed run is not shown').toContainText('2 failed');

  /* Signed in, never answered the first question. Worth seeing — it is the commonest way
     somebody bounces off, and a 0 would look like a reader who simply had not started. */
  await expect(rows.nth(2)).toContainText('not started');
});

/* The fault this guards against is the one that matters most about this table: that it
   should never grow a column holding what somebody wrote. The route counts; it does not
   read. If a definition ever appears here, something has gone badly wrong upstream. */
/* Stronger than looking at the rendering: the route is read, and what it asks the database
   for. Counting is the most this is allowed to know about anybody's vocabulary — a head
   count, never the rows. If someone later swaps the count for a select of the words to save
   a round trip, every definition in the system crosses the wire and this fails. */
test('the readers route counts words, never reads them', () => {
  const src = readFileSync(fileURLToPath(new URL('../supabase/functions/enrich/index.ts', import.meta.url)), 'utf8');
  const i = src.indexOf("route === '/admin/readers'");
  expect(i, 'the readers route is gone or renamed').toBeGreaterThan(-1);
  const route = src.slice(i, src.indexOf("route === '/admin/errors'", i));

  expect(route, 'the route no longer uses a head count for words')
    .toContain("count: 'exact', head: true");
  /* The columns a word's text lives in. Asking for any of them here would pull every
     definition in the system across the wire to count rows. */
  for (const col of ['"w"', '"d"', '"e"', '"a"', '"norm"']) {
    const bare = col.slice(1, -1);
    expect(route, 'the route is selecting ' + bare + ' from words')
      .not.toContain("'" + bare + "'");
  }
});

test('the readers table says nothing about what anybody wrote', async ({ page }) => {
  await console_(page);
  await page.evaluate((d) => paintReaders(d), READERS);

  const body = await page.locator('#rdrrows').textContent();
  /* The fixture's addresses deliberately avoid these words; an earlier version used
     @example.com and failed itself on "example", which is the sort of test that gets
     deleted rather than understood. */
  for (const leak of ['definition', 'gloss', 'example', 'sentence']) {
    expect(body.toLowerCase(), `the table is showing ${leak}s`).not.toContain(leak);
  }
  const headers = await page.locator('#rdrrows').evaluate(
    b => [...b.closest('table').querySelectorAll('th')].map(h => h.textContent.trim()));
  expect(headers).toEqual(['Reader', 'Joined', 'Last seen', 'Words', 'This month']);
});

/* The count and the search. The count is beside the box rather than under the table
   because what it answers changes as you type — how many there are, and how many you are
   looking at — and a total printed once is wrong the moment the box has anything in it. */
test('the count says how many, and how many of them you are seeing', async ({ page }) => {
  await console_(page);

  /* Before anything is loaded the table says what to do. An empty table with no
     explanation reads like a list of nobody. */
  await expect(page.locator('#rdrrows')).toContainText('Press Refresh');
  await expect(page.locator('#rdrcount')).toHaveText('');

  await page.evaluate((d) => paintReaders(d), READERS);
  await expect(page.locator('#rdrcount')).toHaveText('3 readers');

  await page.locator('#rdrq').fill('tester');
  await expect(page.locator('#rdrrows tr')).toHaveCount(1);
  await expect(page.locator('#rdrcount')).toHaveText('1 of 3 readers');

  /* A search that matches nothing says so, and still says how many there were. */
  await page.locator('#rdrq').fill('zzz');
  await expect(page.locator('#rdrcount')).toHaveText('0 of 3 readers');
  await expect(page.locator('#rdrrows')).toContainText('No reader matches');

  await page.locator('#rdrq').fill('');
  await expect(page.locator('#rdrcount')).toHaveText('3 readers');
});

test('the search reaches what the table shows, and nothing else', async ({ page }) => {
  await console_(page);
  await page.evaluate((d) => paintReaders(d), READERS);

  /* How they signed in is a column, so it is searchable. */
  await page.locator('#rdrq').fill('email');
  await expect(page.locator('#rdrrows tr')).toHaveCount(1);
  await expect(page.locator('#rdrrows')).toContainText('stalled@mail.test');

  /* So is the admin mark. */
  await page.locator('#rdrq').fill('admin');
  await expect(page.locator('#rdrrows tr')).toHaveCount(1);
  await expect(page.locator('#rdrrows')).toContainText('owner@mail.test');

  /* Escape clears it, because a search you have to select-and-delete is a search you
     leave switched on by accident. */
  await page.locator('#rdrq').press('Escape');
  await expect(page.locator('#rdrq')).toHaveValue('');
  await expect(page.locator('#rdrrows tr')).toHaveCount(3);
});

/* The fault this guards against: re-fetching on every keystroke. The list costs a
   listUsers call and one head count per reader; filtering is the browser's job. */
test('typing in the search does not ask the gateway again', async ({ page }) => {
  await console_(page);
  await page.evaluate((d) => paintReaders(d), READERS);

  /* Counting calls to loadReaders, not to fetch. An earlier version stubbed window.fetch
     and still passed against a search that re-fetched on every keystroke — twice over: it
     read the counter before the async call got there, and on a console with no session
     api() throws before it reaches the network at all, so no fetch would have been seen
     even then. What is actually wrong with re-fetching is calling the loader; count that.
     Both functions are top-level declarations, so the listener's `loadReaders()` resolves
     through the global and sees the replacement. */
  const calls = await page.evaluate(async () => {
    let n = 0;
    const real = window.loadReaders;
    window.loadReaders = function () { n++; return Promise.resolve(); };
    const q = document.getElementById('rdrq');
    for (const v of ['t', 'te', 'tes', 'test']) { q.value = v; q.dispatchEvent(new Event('input')); }
    await new Promise(r => setTimeout(r, 200));
    window.loadReaders = real;
    return n;
  });
  expect(calls, 'the search is re-fetching the reader list on every keystroke').toBe(0);
});

/* The fault: the voice-model list decided what can speak by looking for "tts" or "speech"
   in the name. Once OpenAI shut off its speech models on 6 January 2027, the only model it
   has that can read a card is gpt-realtime-2.1-mini, and that rule filed it under "cannot
   read a card aloud" while still offering the three dead ones. */
test('a Realtime model is offered as a voice, a transcriber is not', async ({ page }) => {
  await console_(page);
  const r = await page.evaluate(() => ({
    realtime: speaks('gpt-realtime-2.1-mini'),
    tts: speaks('gpt-4o-mini-tts'),
    whisper: speaks('whisper-1'),
    transcribe: speaks('gpt-4o-transcribe'),
    chat: speaks('gpt-5.4-mini'),
  }));
  expect(r.realtime, 'the replacement voice model is not offered').toBe(true);
  expect(r.tts).toBe(true);
  expect(r.whisper, 'a listener is offered as a voice').toBe(false);
  expect(r.transcribe, 'a listener is offered as a voice').toBe(false);
  expect(r.chat, 'a chat model is offered as a voice').toBe(false);
});

/* The fault: a default voice saved before the list shrank (the fixture's is nova) must not
   be offered back, or saved again, as if it still existed. */
test('a default voice that no longer exists shows as Cedar', async ({ page }) => {
  await console_(page);
  const r = await page.evaluate(() => ({
    value: document.getElementById('ttsvoice').value,
    options: [...document.getElementById('ttsvoice').options].map(o => o.value),
  }));
  expect(r.options).not.toContain('nova');
  expect(r.options).toHaveLength(10);
  expect(r.value).toBe('cedar');
});

/* Spoken tests' own switch. Faults: tests rode on the voice's switch, so turning the natural
   voice off to let the device read the cards took them away too; a test switched on before the
   voice ever answered, or with nobody to write an answer down or judge it, offers readers a
   button that cannot work; and Save settings writing it as a side effect. */
test('spoken tests switch on by themselves, with the voice off, and only when they can work', async ({ page }) => {
  const s = JSON.parse(JSON.stringify(STATE));
  s.config.tts_tested_at = s.config.aloud_tested_at = '2026-12-08T08:52:00Z';
  await page.goto('/admin.html');
  await page.waitForFunction(() => typeof paint === 'function');
  await page.evaluate((st) => {
    document.getElementById('gate').hidden = true;
    document.getElementById('console').hidden = false;
    window.__posts = [];
    api = async (path, opts) => {
      if (opts && opts.body) { const b = JSON.parse(opts.body); window.__posts.push(b); Object.assign(st.config, b.config || {}); }
      return st;
    };
    refresh = async () => paint(st);
    paint(st);
  }, s);
  await expect(page.locator('#ttsstate')).toHaveText('Off');
  await expect(page.locator('#aloudstate')).toHaveText('Off');
  await page.locator('#aloudtoggle').click();
  await expect(page.locator('#aloudstate')).toHaveText('On');
  await expect(page.locator('#ttsstate'), 'the voice must not come on with it').toHaveText('Off');
  expect(await page.evaluate(() => __posts)).toEqual([{ config: { aloud_enabled: true } }]);
  expect(await page.evaluate(() => 'aloud_enabled' in configFromForm()), 'Save settings would write it too').toBe(false);
});

/* Faults (December 2026): the switch still asking for a voice that can hold a conversation,
   which the booklet no longer needs, so a reading-only voice refused tests that would work; and
   tests switched on with nobody to judge an answer — the words provider off or never tested —
   or a voice provider that cannot write speech down. */
test('spoken tests refuse to switch on until an answer can be written down and judged', async ({ page }) => {
  for (const [why, change, needs] of [
    ['a voice never tested', s => { s.config.aloud_tested_at = null; }, 'voice test passed'],
    ['the words off', s => { s.capabilities[0].enabled = false; }, 'the words on and tested'],
    ['the words never tested', s => { s.capabilities[0].tested_at = null; }, 'the words on and tested'],
    ['a voice that cannot write speech down', s => { s.providers[2].adapter = 'anthropic'; }, 'write down speech'],
  ]) {
    const s = JSON.parse(JSON.stringify(STATE));
    s.config.tts_tested_at = s.config.aloud_tested_at = '2026-12-08T08:52:00Z';
    change(s);
    await page.goto('/admin.html');
    await page.waitForFunction(() => typeof paint === 'function');
    await page.evaluate((st) => {
      document.getElementById('gate').hidden = true;
      document.getElementById('console').hidden = false;
      window.__posts = [];
      api = async (path, opts) => { if (opts && opts.body) window.__posts.push(JSON.parse(opts.body)); return st; };
      refresh = async () => paint(st);
      paint(st);
    }, s);
    await expect(page.locator('#aloudnote'), why).toContainText(needs);
    await page.locator('#aloudtoggle').click();
    await expect(page.locator('#aloudstate'), why).toHaveText('Off');
    expect(await page.evaluate(() => __posts), why).toEqual([]);
  }
});


/* The console's Test voice, against a streamed voice. Faults: the stream is bare sound, which
   an <audio> element cannot play, so the test heard nothing; and the wait it exists to show
   was invisible, so whether streaming helped could only be guessed. */
test('test voice plays a streamed word whole and says how soon a reader would hear it', async ({ page }) => {
  const s = JSON.parse(JSON.stringify(STATE));
  s.providers[2].voice_model = 'gpt-realtime-2.1-mini';
  await page.goto('/admin.html');
  await page.waitForFunction(() => typeof paint === 'function');
  const r = await page.evaluate(async (st) => {
    document.getElementById('gate').hidden = true;
    document.getElementById('console').hidden = false;
    sb.auth.getSession = async () => ({ data: { session: { access_token: 't' } } });
    refresh = async () => { st.config.tts_tested_at = '2026-12-09T10:00:00Z'; paint(st); };
    let played = null;
    window.Audio = function (url) { return { play: async () => { played = new Uint8Array(await (await fetch(url)).arrayBuffer()); } }; };
    const _fetch = window.fetch;
    window.fetch = (url, opts) => String(url).endsWith('/speak/test')
      ? (window.__testBody = JSON.parse(opts.body), Promise.resolve(new Response(new Uint8Array([1, 0, 2, 0]), { headers: {
          'Content-Type': 'audio/pcm;rate=24000', 'Server-Timing': 'gateway;dur=300, voice;dur=400' } })))
      : _fetch(url, opts);
    paint(st);
    document.getElementById('ttstest').click();
    document.getElementById('ttssay').click();
    for (let i = 0; i < 50 && !played; i++) await new Promise((res) => setTimeout(res, 20));
    await new Promise((res) => setTimeout(res, 50));
    return { head: played && String.fromCharCode(...played.slice(0, 4)), size: played && played.length,
      note: document.getElementById('ttsnote').textContent, asked: window.__testBody && window.__testBody.stream };
  }, s);
  expect(r.asked, 'the console did not ask for a stream, so it would time a whole file').toBe(true);
  expect(r.head, 'the bare sound was played without a WAV header').toBe('RIFF');
  expect(r.size).toBe(44 + 4);
  expect(r.note).toContain('Readers would hear it after');
  expect(r.note).toContain('ours 0.3 s, the voice 0.4 s');
});

/* ---- the video call and the test's manner ----
   Driven against a pretend gateway that keeps what it is sent, so a setting that looks saved and
   was not shows up as one. Simli's script is a stand-in, as in video.spec.js: a call here costs
   nothing and proves nothing about how a face looks. */
const FAKE_SIMLI = `
export const LogLevel = { ERROR: 3 };
export class SimliClient {
  constructor(pass) { this.pass = pass; this.h = {}; this.stopped = 0; this.sent = 0; (window.__calls ||= []).push(this); }
  on(k, f) { (this.h[k] ||= []).push(f); }
  emit(k) { (this.h[k] || []).forEach(f => f()); }
  async start() { if ('__join' in window) { if (window.__join.said) this.h.error?.forEach(f => f(window.__join.said)); throw window.__join.thrown; } }
  sendAudioData(b) { this.sent += b.length; if (!this.on1) { this.on1 = 1; setTimeout(() => this.emit('speaking'), 5); } clearTimeout(this.q); this.q = setTimeout(() => this.emit('silent'), window.__quiet || 40); }
  async stop() { this.stopped++; }
}`;
/* Anam's script, as far as a test call goes: it comes, speaks when told to, and stops. */
const FAKE_ANAM = `
export const AnamEvent = new Proxy({}, { get: (_, k) => k });
export function createClient(pass, options) {
  const h = {}, emit = (k, ...a) => (h[k] || []).forEach(f => f(...a)), c = { pass, options, stopped: 0, emit,
    addListener(k, f) { (h[k] ||= []).push(f); }, registerToolCallHandler() {}, interruptPersona() {}, sendUserMessage() {}, async stopStreaming() { c.stopped++; },
    async streamToVideoElement(id, mic) {
      c.mic = mic; if (window.__refused) throw new Error(window.__refused);
      const x = new AudioContext(), o = x.createOscillator(), g = x.createGain(), d = x.createMediaStreamDestination();
      g.gain.value = 0; o.connect(g).connect(d); o.start(); x.resume(); window.__speak = on => { g.gain.value = on ? .5 : 0; };
      emit('AUDIO_STREAM_STARTED', d.stream); emit('SESSION_READY', 's'); emit('VIDEO_PLAY_STARTED');
    } };
  (window.__anam ||= []).push(c); return c;
}`;
const TAVUS = { id: 13, name: 'Tavus', adapter: 'tavus', endpoint: 'https://tavusapi.com', model: '', voice_model: '', key_last4: 'tavu' };
const ANAM = { id: 12, name: 'Anam', adapter: 'anam', endpoint: 'https://api.anam.ai', model: '', voice_model: '', key_last4: 'anam' };
/* A console with all three keys, calls working with the booklet, and the other two never called. */
const both = (change = () => {}) => s => {
  s.providers.push({ ...ANAM }, { ...TAVUS }); s.keys.push({ provider_id: 12 }, { provider_id: 13 });
  Object.assign(s.config, { video_tested_at: '2026-12-16T09:20:00Z', video_for: 'me', video_by: 'booklet', anam_face: 'Mira', anam_voice: 'Dana', anam_length: 3, anam_tested_at: null, tavus_face: 'Brooke', tavus_length: 3, tavus_tested_at: null });
  change(s);
};
const SIMLI = { id: 9, name: 'Simli', adapter: 'simli', endpoint: 'https://api.simli.ai', model: '', voice_model: '', key_last4: 'face' };
async function videoConsole(page, change = () => {}, speak = {}) {
  const s = JSON.parse(JSON.stringify(STATE));
  s.providers[2].voice_model = 'gpt-realtime-2.1-mini';
  s.providers.push({ ...SIMLI }); s.keys.push({ provider_id: 9 });
  Object.assign(s.config, { tts_tested_at: '2026-12-08T08:52:00Z', aloud_tested_at: '2026-12-08T08:52:00Z', aloud_enabled: true, aloud_manner: 'warm',
    video_for: 'off', video_face: 'Anna', video_voice: 'marin', video_tested_at: null });
  change(s);
  const asked = [];
  await page.route('https://cdn.jsdelivr.net/npm/simli-client**', r => r.fulfill({ contentType: 'text/javascript', body: FAKE_SIMLI }));
  await page.route('https://esm.sh/@anam-ai/**', r => r.fulfill({ contentType: 'text/javascript', body: FAKE_ANAM, headers: { 'Access-Control-Allow-Origin': '*' } }));
  /* tavus.js itself is tested in tavus.spec.js: here it is a company like the other */
  await page.route('**/tavus.js', r => r.fulfill({ contentType: 'text/javascript', body: FAKE_ANAM }));
  await page.route('https://mintcdn.com/**', r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="50"/>' }));
  await page.route('**/functions/v1/speak**', r => {
    const path = new URL(r.request().url()).pathname.replace(/^.*\/speak/, '') || '/', b = JSON.parse(r.request().postData());
    asked.push({ path, ...b });
    if (path === '/aloud/call') return r.fulfill(speak.call || { json: { pass: 'one-call', name: b.face, seconds: 60, notes: ['NOTE'] } });
    if (path === '/aloud/face') return r.fulfill(speak.face || { json: { pass: 'one-call', name: b.face } });
    return r.fulfill(speak.voice || { contentType: 'audio/pcm;rate=24000', body: Buffer.alloc(2400) });
  });
  await page.goto('/admin.html');
  await page.waitForFunction(() => typeof refresh === 'function');
  await page.evaluate(st => {
    document.getElementById('gate').hidden = true;
    document.getElementById('console').hidden = false;
    window.__posts = [];
    sb.auth.getSession = async () => ({ data: { session: { access_token: 't' } } });
    api = async (path, o) => {
      const b = o && o.body ? JSON.parse(o.body) : null;
      if (b) { window.__posts.push(b); if (window.__refuse) throw new Error(window.__refuse);
        if (b.config) Object.assign(st.config, b.config); for (const k of ['video', 'anam', 'tavus']) if (b[k + '_tested']) st.config[k + '_tested_at'] = '2026-12-18T10:00:00Z'; }
      return JSON.parse(JSON.stringify(st));
    };
    refresh = async () => paint(await api('/admin/config'));
    paint(st);
  }, s);
  return asked;
}
const posts = page => page.evaluate(() => window.__posts);

/* Fault: a manner that had to be found inside the video call's set-up, when the plain spoken
   test is said in it too. It is on the tests' own row, shows what it is, and saves as chosen. */
test('the spoken tests\' manner is on their row, and a save that failed is put back', async ({ page }) => {
  await videoConsole(page, s => { s.config.aloud_manner = 'playful'; });
  const m = page.locator('#aloudmanner');
  await expect(m).toHaveValue('playful');
  await m.selectOption('strict');
  await expect(page.locator('#aloudnote')).toHaveText('Strict from the next test.');
  expect(await posts(page)).toEqual([{ config: { aloud_manner: 'strict' } }]);
  await page.evaluate(() => { window.__refuse = 'column "aloud_manner" does not exist'; });
  await m.selectOption('warm');
  await expect(page.locator('#aloudnote')).toContainText('Could not change that');
  await expect(m, 'shows a manner that was never saved').toHaveValue('strict');
});

/* Faults: a call offered to readers with no key, with spoken tests off, or on a voice that
   cannot move a face. Each is named, and nothing but Off can be pressed. */
test('a video call says what it still needs, and cannot be turned on without it', async ({ page }) => {
  for (const [why, change, needs] of [
    ['no Simli at all', s => { s.providers.pop(); s.keys.pop(); }, 'a Simli key'],
    ['Simli without a key', s => { s.keys.pop(); }, 'a Simli key'],
    ['spoken tests off', s => { s.config.aloud_enabled = false; }, 'spoken tests on'],
    ['spoken tests on, and nobody to judge', s => { s.capabilities[0].enabled = false; }, 'spoken tests on and working'],
    ['a voice that comes as a finished file', s => { s.providers[2].voice_model = 'gpt-4o-mini-tts'; }, 'a Realtime voice model'],
  ]) {
    await videoConsole(page, s => { s.config.video_tested_at = '2026-12-18T10:00:00Z'; s.config.video_for = 'all'; change(s); });
    await expect(page.locator('#videonote'), why).toContainText('Nobody can call now. Still needed: ' + needs);
    await expect(page.locator('#videostate'), why).toHaveText('Off');
    await expect(page.locator('[data-for="me"]'), why).toBeDisabled();
    await expect(page.locator('[data-for="off"]'), why).toBeEnabled();
    await page.locator('#videoset').click();
    await expect(page.locator('#videocall'), why).toBeDisabled();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
  /* before video-call.sql there are none of its settings at all: off, and nothing broken */
  await videoConsole(page, s => { for (const k of Object.keys(s.config)) if (/^video_|_manner$/.test(k)) delete s.config[k]; });
  await expect(page.locator('#videostate')).toHaveText('Off');
  await expect(page.locator('#videoby')).toHaveText('Asked by Anna · Marin · on Simli');
  await expect(page.locator('#aloudmanner')).toHaveValue('warm');
});

/* Faults: turned on before one call had worked; a call counted as worked because it connected,
   before the face had said anything; and the test call left open, paid for by the minute. */
test('one call has to work before anyone can be let in', async ({ page }) => {
  const asked = await videoConsole(page);
  await page.locator('[data-for="all"]').click();
  await expect(page.locator('#videonote')).toHaveText('Make one test call first.');
  expect(await posts(page)).toEqual([]);
  await expect(page.locator('#videopanel')).toBeVisible();
  await page.evaluate(() => { window.__quiet = 800; });
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('Anna is speaking.');
  expect(await posts(page), 'counted before it had been said').toEqual([]);
  await expect(page.locator('#videosetnote')).toHaveText('Anna answered. You can now choose who can make a call.');
  expect(asked[0]).toEqual({ path: '/aloud/face', test: true, face: 'Anna' });
  expect(asked[1]).toMatchObject({ path: '/', voice: 'marin', for: 'aloud', stream: true });
  expect(await posts(page)).toEqual([{ video_tested: true }]);
  expect(await page.evaluate(() => window.__calls.map(c => [c.pass, c.stopped, c.sent]))).toEqual([['one-call', 1, 1600]]);
  await page.locator('[data-for="me"]').click();
  await expect(page.locator('#videostate')).toHaveText('On');
  await expect(page.locator('#videonote')).toHaveText('Only you see it in Study. Readers do not.');
  await expect(page.locator('[data-for="me"]')).toHaveAttribute('aria-checked', 'true');
});

/* Faults: a call that failed marked as worked; its reason swallowed; or left open. */
test('a call that does not work says why and earns nothing', async ({ page }) => {
  await videoConsole(page, undefined, { face: { status: 502, json: { error: 'Simli answered 401 — Invalid API key' } } });
  await page.locator('#videoset').click();
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('That call did not work — Simli answered 401 — Invalid API key');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await videoConsole(page, undefined, { voice: { status: 502, json: { error: 'the voice did not answer' } } });
  await page.locator('#videoset').click();
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('That call did not work — the voice did not answer');
  expect(await posts(page)).toEqual([]);
  expect(await page.evaluate(() => window.__calls.map(c => c.stopped)), 'left open').toEqual([1]);
  await expect(page.locator('#videocall')).toBeEnabled();
  /* Simli's own refusals are not Errors, and "undefined" was all that reached the page */
  for (const [join, says] of [[{ thrown: 'INVALID SESSION TOKEN' }, 'INVALID SESSION TOKEN'], [{ said: 'OUT OF MINUTES' }, 'OUT OF MINUTES'], [{}, 'Simli refused the call']]) {
    await page.evaluate(j => { window.__join = j; }, join);
    await page.locator('#videocall').click();
    await expect(page.locator('#videosetnote')).toHaveText('That call did not work — ' + says);
  }
});

/* Faults: a man speaking as Anna, because the voice did not follow the face; a face looked at
   and not kept taken as chosen; Keep offered with nothing to keep. */
test('a face brings its voice, and nothing is kept until it is kept', async ({ page }) => {
  const asked = await videoConsole(page);
  await page.locator('#videoset').click();
  await expect(page.locator('#videofaces [data-face]')).toHaveCount(8);
  await expect(page.locator('#videokeep')).toBeHidden();
  await page.locator('[data-face="Hank"]').click();
  await expect(page.locator('#videovoice')).toHaveValue('ash');
  await expect(page.locator('#videocall')).toHaveText('Call Hank');
  await expect(page.locator('#videokeep')).toBeVisible();
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('Hank answered. Keep these if you like them.');
  expect(asked.map(a => a.face || a.voice)).toEqual(['Hank', 'ash']);
  await expect(page.locator('#videoby'), 'a face only looked at was taken as chosen').toHaveText('Asked by Anna · Marin · on Simli');
  await page.locator('#videoclose').click();
  await page.locator('#videoset').click();
  await expect(page.locator('#videocall'), 'closing did not put it back').toHaveText('Call Anna');
  await page.locator('[data-face="Ethan"]').click();
  await page.locator('#videovoice').selectOption('cedar');
  await page.locator('#videokeep').click();
  await expect(page.locator('#videoby')).toHaveText('Asked by Ethan · Cedar · on Simli');
  expect((await posts(page)).at(-1)).toEqual({ config: { video_face: 'Ethan', video_voice: 'cedar' } });
});

/* Faults: a way of calling used before one call had worked; a test call counted as worked when it
   connected, or at the first breath; the administrator's microphone sent for a call that needs
   none; and one set of faces and voices saved over the other. */
test('Anam can run the call once a test call has worked, and the booklet\'s choices are kept', async ({ page }) => {
  const asked = await videoConsole(page, both());
  await expect(page.locator('#videoby')).toHaveText('Asked by Anna · Marin · on Simli');
  await page.locator('#videoset').click();
  await expect(page.locator('#videolen')).toBeHidden();
  /* Fault: the choice was between The booklet and Anam, and only one of those is a company */
  await expect(page.getByRole('radiogroup', { name: 'Provider' }).getByRole('radio')).toHaveText(['Simli', 'Anam', 'Tavus']);
  await page.locator('[data-by="anam"]').click();
  await expect(page.locator('#videofaces [data-face]')).toHaveText(['Mira', 'Layla', 'Evelyn', 'Anne', 'Hana', 'Gabriel', 'Simon', 'Finn']);
  await expect(page.locator('#videorunnote')).toContainText('Anam gets the reader’s voice, and readers are told.');
  await expect(page.locator('#videokeep')).toBeHidden();
  await expect(page.locator('#videosetnote')).toContainText('Make one test call, and then you can use Anam.');
  await page.locator('[data-face="Finn"]').click();
  await expect(page.locator('#videovoice')).toHaveValue('Corey');
  await expect(page.locator('#videokeep'), 'a change is not a call that worked').toBeHidden();

  await page.locator('#videocall').click();
  await expect.poll(() => page.evaluate(() => !!window.__speak)).toBe(true);
  expect(asked).toEqual([{ path: '/aloud/call', test: true, by: 'anam', face: 'Finn', voice: 'Corey', cards: [{ w: 'fealty', d: expect.any(String), kind: 'meaning' }] }]);
  expect(await page.evaluate(() => [window.__anam[0].mic === undefined, window.__anam[0].options.disableInputAudio])).toEqual([true, true]);
  await page.evaluate(() => window.__speak(true));
  await expect(page.locator('#videosetnote')).toHaveText('Finn is speaking.');
  expect(await posts(page), 'counted before it had finished').toEqual([]);
  await page.evaluate(() => window.__speak(false));
  await expect(page.locator('#videosetnote')).toHaveText('Finn answered. You can use Anam now.');
  expect(await posts(page)).toEqual([{ anam_tested: true }]);
  expect(await page.evaluate(() => window.__anam[0].stopped), 'left open').toBe(1);
  await expect(page.locator('#videoby'), 'a face only looked at was taken as chosen').toHaveText('Asked by Anna · Marin · on Simli');

  await page.locator('#videolen').selectOption('5');
  await page.locator('#videokeep').click();
  await expect(page.locator('#videosetnote')).toHaveText('Video calls use Anam now. The next call is with Finn.');
  expect((await posts(page)).at(-1)).toEqual({ config: { video_by: 'anam', anam_face: 'Finn', anam_voice: 'Corey', anam_length: 5 } });
  await expect(page.locator('#videoby')).toHaveText('Asked by Finn · Corey · on Anam');
  await page.locator('[data-by="booklet"]').click();
  await expect(page.locator('#videocall')).toHaveText('Call Anna');
  await expect(page.locator('#videokeep')).toHaveText('Use Simli');
});

/* Faults: Tavus's test call counted for Anam, or made to Anam; a voice asked for where every face
   has its own; and what the other two were set to lost by trying a third. */
test('Tavus can run the call once a test call has worked, and is told apart from Anam', async ({ page }) => {
  const asked = await videoConsole(page, both(s => { Object.assign(s.config, { video_by: 'anam', anam_tested_at: '2026-12-18T10:00:00Z' }); }));
  await page.locator('#videoset').click();
  await page.locator('[data-by="tavus"]').click();
  await expect(page.locator('#videofaces [data-face]')).toHaveText(['Brooke', 'Lucy', 'Audrey', 'Maya', 'Deborah', 'Shane', 'Thomas', 'Jamie']);
  await expect(page.locator('#videorunnote')).toContainText('keeps what is said in writing, and readers are told.');
  await expect(page.locator('#videovoice')).toBeHidden();
  await expect(page.locator('#videolen')).toHaveValue('3');
  await expect(page.locator('#videosetnote')).toContainText('Make one test call, and then you can use Tavus.');
  await page.locator('[data-face="Lucy"]').click();
  await expect(page.locator('#videokeep')).toBeHidden();
  await page.locator('#videocall').click();
  await expect.poll(() => page.evaluate(() => !!window.__speak)).toBe(true);
  expect(asked).toEqual([{ path: '/aloud/call', test: true, by: 'tavus', face: 'Lucy', cards: [{ w: 'fealty', d: expect.any(String), kind: 'meaning' }] }]);
  await page.evaluate(() => window.__speak(true));
  await expect(page.locator('#videosetnote')).toHaveText('Lucy is speaking.');
  await page.evaluate(() => window.__speak(false));
  await expect(page.locator('#videosetnote')).toHaveText('Lucy answered. You can use Tavus now.');
  expect(await posts(page)).toEqual([{ tavus_tested: true }]);
  await page.locator('#videolen').selectOption('10');
  await page.locator('#videokeep').click();
  await expect(page.locator('#videosetnote')).toHaveText('Video calls use Tavus now. The next call is with Lucy.');
  expect((await posts(page)).at(-1)).toEqual({ config: { video_by: 'tavus', tavus_face: 'Lucy', tavus_length: 10 } });
  await expect(page.locator('#videoby')).toHaveText('Asked by Lucy · on Tavus');
  await expect(page.locator('#videonote')).toHaveText('Only you see it in Study. Everyone waits for a limit on minutes.');
  await expect(page.locator('[data-for="all"]')).toBeDisabled();
  await expect(page.locator('#videokeep'), 'asked to keep what is kept').toBeHidden();
  await page.locator('[data-by="anam"]').click();
  await expect(page.locator('#videovoice')).toBeVisible();
  await expect(page.locator('#videovoice')).toHaveValue('Dana');
  await expect(page.locator('#videocall')).toHaveText('Call Mira');
});

/* Faults: minutes that nobody has limited opened to every reader; and Anam working said to need
   Simli's key, or the Realtime voice that only moves Simli's face. */
test('Everyone waits while Anam runs the call, and it needs only its own key', async ({ page }) => {
  await videoConsole(page, both(s => { Object.assign(s.config, { video_by: 'anam', anam_tested_at: '2026-12-18T10:00:00Z' }); s.providers = s.providers.filter(p => p.id !== 9); s.keys = s.keys.filter(k => k.provider_id !== 9); s.providers[2].voice_model = 'gpt-4o-mini-tts'; }));
  await expect(page.locator('#videostate')).toHaveText('On');
  await expect(page.locator('#videonote')).toHaveText('Only you see it in Study. Everyone waits for a limit on minutes.');
  await expect(page.locator('[data-for="all"]')).toBeDisabled();
  await expect(page.locator('[data-for="off"]')).toBeEnabled();
  await page.locator('#videoset').click();
  await page.locator('[data-by="booklet"]').click();
  await expect(page.locator('#videosetnote')).toContainText('To call, still needed: a Simli key');
  await expect(page.locator('#videocall')).toBeDisabled();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  /* switching from Everyone says what it will do before it does it */
  await videoConsole(page, both(s => { Object.assign(s.config, { video_for: 'all', anam_tested_at: '2026-12-18T10:00:00Z' }); }));
  await page.locator('#videoset').click();
  await page.locator('[data-by="anam"]').click();
  await expect(page.locator('#videosetnote')).toContainText('Using it makes video calls for only you');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  /* before tavus-call.sql Tavus is its first face, and says what it waits for */
  await videoConsole(page, both(s => { for (const k of Object.keys(s.config)) if (/^tavus_/.test(k)) delete s.config[k]; s.keys = s.keys.filter(k => k.provider_id !== 13); }));
  await page.locator('#videoset').click();
  await page.locator('[data-by="tavus"]').click();
  await expect(page.locator('#videocall')).toHaveText('Call Brooke');
  await expect(page.locator('#videosetnote')).toContainText('To call, still needed: a Tavus key');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  /* before anam-call.sql there are none of its settings: the booklet runs it, as it did */
  await videoConsole(page, both(s => { for (const k of Object.keys(s.config)) if (/^anam_|^video_by$/.test(k)) delete s.config[k]; }));
  await expect(page.locator('#videoby')).toHaveText('Asked by Anna · Marin · on Simli');
  await page.locator('#videoset').click();
  await page.locator('[data-by="anam"]').click();
  await expect(page.locator('#videocall')).toHaveText('Call Mira');
  await expect(page.locator('#videolen')).toHaveValue('3');
});

/* Faults: Anam's reason for refusing swallowed; a call that failed counted; a call left open when
   the panel is closed or another face is chosen. */
test('a call with Anam that does not work says why, and changing your mind ends one', async ({ page }) => {
  await videoConsole(page, both(), { call: { status: 502, json: { error: 'Anam answered 401 — Invalid API key' } } });
  await page.locator('#videoset').click();
  await page.locator('[data-by="anam"]').click();
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('That call did not work — Anam answered 401 — Invalid API key');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await videoConsole(page, both());
  await page.locator('#videoset').click();
  await page.locator('[data-by="anam"]').click();
  await page.evaluate(() => { window.__refused = 'Concurrency limit reached'; });
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toContainText('another call is still open');
  await page.evaluate(() => { window.__refused = ''; });
  for (const end of ['[data-face="Hana"]', '[data-by="booklet"]', '#videoclose']) {
    if (!(await page.locator('#videopanel').isVisible())) await page.locator('#videoset').click();
    await page.locator('[data-by="anam"]').click();
    await page.evaluate(() => { window.__speak = null; });
    await page.locator('#videocall').click();
    await expect.poll(() => page.evaluate(() => !!window.__speak && document.getElementById('videopic').classList.contains('live'))).toBe(true);
    await page.locator(end).click();
    expect(await page.evaluate(() => window.__anam.at(-1).stopped), end).toBe(1);
    await expect(page.locator('#videosetnote'), end).not.toContainText('did not work');
  }
  expect(await posts(page)).toEqual([]);
});

/* Faults: Simli offered the words or the voice, which it cannot do; and asked for a model it
   does not have. */
test('Simli is a provider with a key and no jobs', async ({ page }) => {
  await videoConsole(page);
  const row = page.locator('#provrows tr', { hasText: 'api.simli.ai' });
  await expect(row.locator('input')).toHaveCount(0);
  await expect(row).toContainText('for video calls');
  await expect(row).toContainText('•••• face');
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('simli');
  await expect(page.locator('#pname')).toHaveValue('Simli');
  await expect(page.locator('#model')).toBeHidden();
  await expect(page.locator('#voicemodel')).toBeHidden();
  await page.locator('#apikey').fill('a-key-for-the-test');
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(1);
  expect((await posts(page))[0].provider).toEqual({ name: 'Simli', adapter: 'simli', endpoint: 'https://api.simli.ai', model: '', voice_model: '', api_key: 'a-key-for-the-test' });
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('openai');
  await expect(page.locator('#model'), 'the boxes stayed away for everyone').toBeVisible();
  /* and Anam the same */
  await page.locator('#preset').selectOption('anam');
  await expect(page.locator('#pname')).toHaveValue('Anam');
  await expect(page.locator('#model')).toBeHidden();
  await page.locator('#apikey').fill('another-for-the-test');
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(2);
  expect((await posts(page))[1].provider).toMatchObject({ name: 'Anam', adapter: 'anam', endpoint: 'https://api.anam.ai', model: '', voice_model: '' });
  /* and Tavus */
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('tavus');
  await expect(page.locator('#pname')).toHaveValue('Tavus');
  await expect(page.locator('#model')).toBeHidden();
  await page.locator('#apikey').fill('a-third-for-the-test');
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(3);
  expect((await posts(page))[2].provider).toMatchObject({ name: 'Tavus', adapter: 'tavus', endpoint: 'https://tavusapi.com', model: '', voice_model: '' });
});

/* Faults: Save pressed and nothing seen to happen, because the line that said so was a section away;
   pressed again, and a second provider saved; the form gone before it was known whether it worked;
   and a refusal said where nobody was looking, with the key just typed taken away. */
for (const [size, width] of [['phone', 375], ['tablet', 768], ['laptop', 1280]])
  test(`saving a provider shows that it is, and then that it has, on a ${size}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await videoConsole(page, both());
    await page.evaluate(() => { const was = api; api = async (p, o) => { if (o && o.body) await new Promise(r => { window.__answer = r; }); return was(p, o); }; });
    const save = page.locator('#saveprov'), cancel = page.locator('#cancelprov'), said = page.locator('#provmsg');
    await page.locator('#provrows tr', { hasText: 'tavusapi.com' }).getByRole('button', { name: 'Edit' }).click();
    await page.locator('#apikey').fill('a-key-for-the-test');
    /* at the foot of the screen a refusal would be said below it, and at the top, with the form closed, above */
    const put = block => save.evaluate((b, block) => b.scrollIntoView({ block }), block);
    await put('end');
    const [was, beside] = [await save.boundingBox(), await cancel.boundingBox()];
    await save.click();
    await expect(save).toHaveText('Saving…');
    await expect(save).toBeDisabled();
    expect(await save.evaluate(b => getComputedStyle(b).animationName), 'it does not move').toBe('pulse');
    const [now, next] = [await save.boundingBox(), await cancel.boundingBox()];
    expect([now?.width, (next?.x ?? 0) - (now?.x ?? 0)], 'the buttons moved').toEqual([was?.width, (beside?.x ?? 0) - (was?.x ?? 0)]);
    await save.click({ force: true });

    /* refused: said on the screen, and the form is as it was */
    await page.evaluate(() => { window.__refuse = 'the line is down'; window.__answer(); });
    await expect(said).toHaveText('Could not save — the line is down');
    await expect(said).toBeInViewport();
    await expect(save).toHaveText('Save provider');
    await expect(save).toBeEnabled();
    await expect(page.locator('#apikey')).toHaveValue('a-key-for-the-test');
    expect(await posts(page), 'saved twice').toHaveLength(1);

    await page.evaluate(() => { window.__refuse = ''; });
    await put('start');
    await save.click();
    await expect(said, 'the old refusal still there').toBeEmpty();
    await expect(page.locator('#editor')).toBeVisible();
    await page.evaluate(() => window.__answer());
    await expect(said).toHaveText('Tavus is saved.');
    await expect(said).toBeInViewport();
    await expect(page.locator('#editor')).toBeHidden();
  });

/* Faults: Forget key, beside it, the same; and the button left there for a key already gone. */
test('forgetting a key shows that it is being done, and that it was', async ({ page }) => {
  await videoConsole(page, both());
  page.on('dialog', d => d.accept());
  await page.evaluate(() => { const was = api; api = async (p, o) => { if (p.endsWith('/forget-key')) await new Promise(r => { window.__answer = r; }); const s = await was(p, o); s.keys = s.keys.filter(k => !window.__answer || k.provider_id !== 13); return s; }; });
  await page.locator('#provrows tr', { hasText: 'tavusapi.com' }).getByRole('button', { name: 'Edit' }).click();
  const forget = page.locator('#forgetkey');
  await forget.click();
  await expect(forget).toHaveText('Forgetting…');
  await expect(forget).toBeDisabled();
  await page.evaluate(() => window.__answer());
  await expect(page.locator('#provmsg')).toHaveText('That key is gone.');
  await expect(page.locator('#provmsg')).toBeInViewport();
  await expect(forget).toHaveText('Forget key');
  await expect(forget).toBeDisabled();
  await expect(page.locator('#keyhas')).toHaveText('— none set');
});

/* Fault: told that deleting a key ends the video calls when it is the other one that makes them,
   or not told when it does. */
test('deleting a provider says whether the video calls go with it', async ({ page }) => {
  await videoConsole(page, both(s => { Object.assign(s.config, { video_by: 'anam', anam_tested_at: '2026-12-18T10:00:00Z' }); }));
  for (const [id, goes] of [[9, false], [12, true], [13, false]]) {
    const said = new Promise(ok => page.once('dialog', d => { ok(d.message()); d.dismiss(); }));
    await page.locator(`[data-del="${id}"]`).click();
    expect((await said).includes('Video calls will be switched off.'), String(id)).toBe(goes);
  }
});

/* ---- ElevenLabs, as a voice for the cards ----
   `reads` is the console once the cards have been given to it: their mark went with the move, the
   tests' did not, and the gateway says OpenAI runs them. */
const ELEVEN = { id: 15, name: 'ElevenLabs', adapter: 'elevenlabs', endpoint: 'https://api.elevenlabs.io', model: '', voice_model: 'eleven_v4', key_last4: 'labs' };
const eleven = (change = () => {}) => s => {
  s.providers.push({ ...ELEVEN }); s.keys.push({ provider_id: 15 }); s.tests_provider_id = 4;
  Object.assign(s.config, { tts_enabled: true, eleven_voice: 'George' }); change(s);
};
const reads = (change = () => {}) => eleven(s => {
  s.capabilities[1].provider_id = 15; s.capabilities[1].tested_at = null;
  Object.assign(s.config, { tts_enabled: false, tts_tested_at: null, video_tested_at: '2026-12-16T09:20:00Z', video_for: 'me' }); change(s);
});

/* Faults: ElevenLabs offered the words, which it cannot write; a model that costs twice the other
   with no price beside it; and its model left in the box for the next provider, or the next
   provider's own model wiped because ElevenLabs had been open before it. */
test('ElevenLabs is a provider of the voice and not of the words, and is not the default', async ({ page }) => {
  await videoConsole(page, eleven());
  const row = page.locator('#provrows tr', { hasText: 'api.elevenlabs.io' });
  await expect(row.locator('[data-use]')).toHaveCount(0);
  await expect(row.locator('[data-voice]')).not.toBeChecked();
  await expect(page.locator('[data-voice="4"]'), 'OpenAI lost the voice').toBeChecked();
  await expect(page.locator('#ttsstate')).toHaveText('On');
  await expect(page.locator('#alsotests')).toBeEmpty();
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('elevenlabs');
  await expect(page.locator('#pname')).toHaveValue('ElevenLabs');
  await expect(page.locator('#model')).toBeHidden();
  await expect(page.locator('#voicemodel')).toBeHidden();
  await expect(page.locator('#keyneeds')).toContainText('Text to Speech');
  await expect(page.locator('#voicenote')).toHaveText('$0.08 per 1,000 characters.');
  await page.locator('#elevenmodel').selectOption('eleven_flash_v2_5');
  await expect(page.locator('#voicenote')).toHaveText('$0.04 per 1,000 characters.');
  await page.locator('#apikey').fill('a-key-for-the-test');
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(1);
  expect((await posts(page))[0].provider).toEqual({ name: 'ElevenLabs', adapter: 'elevenlabs', endpoint: 'https://api.elevenlabs.io', model: '', voice_model: 'eleven_flash_v2_5', api_key: 'a-key-for-the-test' });
  await row.locator('[data-edit]').click();
  await expect(page.locator('#elevenmodel')).toHaveValue('eleven_v4');
  await page.locator('#preset').selectOption('openai');
  await expect(page.locator('#voicemodel'), 'its model was left for OpenAI').toHaveValue('');
  await expect(page.locator('#keyneeds')).toBeHidden();
  await expect(page.locator('#voicenote')).toBeEmpty();
  await row.locator('[data-edit]').click();
  await page.locator('[data-edit="4"]').click();
  await expect(page.locator('#voicemodel'), 'OpenAI lost the model it was saved with').toHaveValue('gpt-realtime-2.1-mini');
  await expect(page.locator('#voicemodel')).toBeVisible();
  await expect(page.locator('#model')).toBeVisible();
});

/* Faults: the tests and the video call taken from every reader because the cards moved; tests said
   to need what only the cards are waiting for; and a box of directions that nobody follows. */
test('while ElevenLabs reads the cards, OpenAI goes on running the tests', async ({ page }) => {
  await videoConsole(page, reads());
  await expect(page.locator('#ttsby')).toContainText('ElevenLabs');
  await expect(page.locator('#ttsnote')).toContainText('never tested');
  await page.locator('#ttstoggle').click();
  await expect(page.locator('#ttsstate'), 'on without ever having spoken').toHaveText('Off');
  await expect(page.locator('#aloudstate')).toHaveText('On');
  await expect(page.locator('#aloudby')).toContainText('OpenAI');
  await expect(page.locator('#aloudnote')).toContainText('OpenAI still runs it');
  await expect(page.locator('#videostate')).toHaveText('On');
  await expect(page.locator('#alsotests')).toContainText('OpenAI also runs the spoken tests.');
  await expect(page.locator('#ttsvoicel')).toHaveText('Voice for spoken tests');
  await expect(page.locator('#elevenvoice')).toHaveValue('George');
  await expect(page.locator('#ttsinstructions')).toBeHidden();
  /* the cards waiting for a key is no business of the tests' */
  await page.evaluate(() => { const s = structuredClone(STATE); s.keys = s.keys.filter(k => k.provider_id !== 15); paint(s); });
  await expect(page.locator('#ttsnote')).toContainText('Still needed: a key');
  await expect(page.locator('#aloudnote')).toContainText('OpenAI still runs it');
  /* and with nobody to run them, they say so instead */
  for (const [change, needs] of [[s => { s.tests_provider_id = null; }, 'write down speech'], [s => { s.config.aloud_tested_at = null; }, 'OpenAI tested']]) {
    const s = JSON.parse(JSON.stringify(STATE));
    Object.assign(s.config, { aloud_enabled: true, aloud_tested_at: 'x' }); reads(change)(s);
    await page.evaluate(st => paint(st), s);
    await expect(page.locator('#aloudnote')).toContainText(needs);
    await expect(page.locator('#videonote')).toContainText('Nobody can call now');
  }
});

/* Faults: Test voice sending Cedar to a company that has no such voice, so the one chosen was never
   the one heard; and Save settings writing a voice that is not on the page. */
test('the voice tested and the voice saved are the ones on the page', async ({ page }) => {
  const asked = await videoConsole(page, reads());
  await page.evaluate(() => { window.Audio = function () { return { play: async () => {} }; }; });
  await page.locator('#elevenvoice').selectOption('Lily');
  await page.locator('#ttstest').click();
  await page.locator('#ttssay').click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatchObject({ path: '/test', voice: 'Lily' });
  await page.locator('#elevenvoice').selectOption('Alice');
  expect(await page.evaluate(() => configFromForm())).toMatchObject({ eleven_voice: 'Alice', tts_voice: 'cedar' });
  await page.evaluate(() => { STATE.capabilities[1].provider_id = 4; });
  expect(await page.evaluate(() => 'eleven_voice' in configFromForm())).toBe(false);
});

/* Faults: deleting the voice's provider announced as the end of enrichment, which went on; and
   OpenAI deleted, its dot empty, with no word that the spoken tests go too. */
test('deleting a provider says which of its jobs stop', async ({ page }) => {
  await videoConsole(page, reads());
  for (const [id, has, hasNot] of [[1, 'enrichment', 'read'], [15, 'device voices', 'enrichment'], [4, 'spoken tests', 'enrichment'], [3, 'cannot be recovered', 'tests']]) {
    const said = new Promise(ok => page.once('dialog', d => { ok(d.message()); d.dismiss(); }));
    await page.locator(`[data-del="${id}"]`).click();
    const m = await said;
    expect(m, String(id)).toContain(has); expect(m, String(id)).not.toContain(hasNot);
  }
});

/* Faults: the voice moved and left to be found silent; a dot already filled saying the same. */
test('moving the voice says it has to be tested', async ({ page }) => {
  await videoConsole(page, eleven());
  await page.evaluate(() => { const s = structuredClone(STATE); s.capabilities[1].provider_id = 15; s.config.tts_tested_at = null; refresh = async () => paint(s); });
  await page.locator('[data-voice="15"]').click();
  await expect(page.locator('#msg')).toHaveText('The voice now uses ElevenLabs. Test it, then enable it.');
  await page.evaluate(() => { const s = structuredClone(STATE); s.config.tts_tested_at = 'x'; refresh = async () => paint(s); });
  await page.locator('[data-voice="15"]').click();
  await expect(page.locator('#msg')).toHaveText('The voice now uses ElevenLabs.');
});

/* Fault: a longer name in the model box, or a second voice beside the first, off the side of a phone. */
test('ElevenLabs fits a phone, a tablet and a laptop', async ({ page }) => {
  await videoConsole(page, reads());
  await page.locator('[data-edit="15"]').click();
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const r = await page.evaluate(() => {
      const cut = ['elevenmodel', 'elevenvoice', 'ttsvoice'].filter(id => { const s = document.getElementById(id), c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(s).font;
        return Math.max(...[...s.options].map(o => c.measureText(o.text).width)) > s.clientWidth - 34; });
      return { cut, side: document.documentElement.scrollWidth - innerWidth };
    });
    expect(r.cut, `${width}px`).toEqual([]);
    expect(r.side, `${width}px`).toBeLessThanOrEqual(0);
  }
});

/* Faults: eight faces left with one alone on a line; the row or its panel off the side. */
test('the video call fits a phone, a tablet and a laptop', async ({ page }) => {
  await videoConsole(page, both());
  await page.locator('#videoset').click();
  for (const by of ['booklet', 'anam', 'tavus']) for (const [width, across] of [[375, 4], [768, 4], [1280, 8]]) {
    await page.locator(`[data-by="${by}"]`).click();
    await page.setViewportSize({ width, height: 800 });
    const r = await page.evaluate(() => {
      const tops = [...document.querySelectorAll('#videofaces [data-face]')].map(b => Math.round(b.getBoundingClientRect().top));
      const row = document.getElementById('videorow').getBoundingClientRect();
      const out = [...document.querySelectorAll('#videorow button, #videorow select')].filter(n => n.offsetParent && (n.getBoundingClientRect().right > row.right + 1 || n.getBoundingClientRect().left < row.left - 1)).map(n => n.id || n.textContent);
      return { across: tops.filter(t => t === tops[0]).length, out, side: document.documentElement.scrollWidth - innerWidth };
    });
    expect(r, `${width}px`).toEqual({ across, out: [], side: expect.any(Number) });
    expect(r.side, `${width}px`).toBeLessThanOrEqual(0);
  }
});

/* Fault: a face in the console that the gateway has never heard of. It is refused when kept, and
   a test call would be made to somebody else. The two lists are in two languages of file, so
   nothing but this keeps them the same. */
test('the console and the gateway know the same faces, manners and voices', async ({ page }) => {
  await videoConsole(page);
  const read = f => readFileSync(fileURLToPath(new URL('../supabase/functions/_shared/' + f, import.meta.url)), 'utf8');
  const company = read('company.ts'), here = await page.evaluate(() => ({
    faces: FACES.map(f => [f.name, /([0-9a-f-]{36})\.jpg/.exec(f.pic)[1]]), voices: FACES.map(f => f.voice), all: TTS_VOICES,
    manners: [...document.querySelectorAll('#aloudmanner option')].map(o => o.value) }));
  expect(here.faces).toEqual([...company.matchAll(/^  (\w+): '([0-9a-f-]{36})',$/gm)].map(m => [m[1], m[2]]));
  expect(here.manners).toEqual([.../MANNERS = \[(.*?)\]/.exec(company)[1].matchAll(/'(\w+)'/g)].map(m => m[1]));
  expect([...here.all].sort()).toEqual([.../new Set\(\[([\s\S]*?)\]\)/.exec(read('voices.ts'))[1].matchAll(/'(\w+)'/g)].map(m => m[1]).sort());
  expect(here.voices.filter(v => !here.all.includes(v))).toEqual([]);
  /* ElevenLabs': the name is what is sent, and what it is like is said in both places */
  expect(await page.evaluate(() => ELEVEN_VOICES)).toEqual([...read('eleven.ts').matchAll(/^  (\w+): \{ id: '\w+', about: '(.*?)' \}/gm)].map(m => [m[1], m[2]]));
  /* Anam's, and that each of its faces has a picture here */
  const theirs = read('anam.ts'), list = n => [...new RegExp(n + '[^{]*\\{([\\s\\S]*?)\\n\\};').exec(theirs)[1].matchAll(/^  (\w+):/gm)].map(m => m[1]);
  const anam = await page.evaluate(async () => ({ faces: ANAM_FACES.map(f => f.name), voices: ANAM_VOICES.map(v => v[0]), suits: ANAM_FACES.map(f => f.voice),
    lengths: ANAM_LENGTHS.map(([n, t]) => [String(n), Number(/(\d+) words/.exec(t)[1])]), pics: await Promise.all(ANAM_FACES.map(f => fetch(f.pic).then(r => r.blob()).then(createImageBitmap).then(b => `${b.width}×${b.height}`))) }));
  expect(anam.faces).toEqual(list('ANAM_FACES'));
  expect(anam.voices).toEqual(list('ANAM_VOICES'));
  expect(anam.suits.filter(v => !anam.voices.includes(v))).toEqual([]);
  expect(anam.lengths).toEqual([...theirs.matchAll(/^  (\d+): \{ seconds: \d+, words: (\d+) \}/gm)].map(m => [m[1], Number(m[2])]));
  expect(anam.pics).toEqual(Array(8).fill('320×400'));
  /* Tavus's, the same */
  const its = read('tavus.ts');
  const tavus = await page.evaluate(async () => ({ faces: TAVUS_FACES.map(f => f.name), lengths: TAVUS_LENGTHS.map(([n, t]) => [String(n), Number(/(\d+) words/.exec(t)[1])]),
    pics: await Promise.all(TAVUS_FACES.map(f => fetch(f.pic).then(r => r.blob()).then(createImageBitmap).then(b => `${b.width}×${b.height}`))) }));
  expect(tavus.faces).toEqual([...its.matchAll(/^  (\w+): 'r/gm)].map(m => m[1]));
  expect(tavus.lengths).toEqual([...its.matchAll(/^  (\d+): \{ seconds: \d+, words: (\d+) \}/gm)].map(m => [m[1], Number(m[2])]));
  expect(tavus.pics).toEqual(Array(8).fill('320×400'));
});
