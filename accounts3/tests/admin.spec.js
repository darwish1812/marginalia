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
           tts_enabled:false, tts_voice:'nova', tts_instructions:'', tts_tested_at:null},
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

  await expect(page.locator('.jobrow')).toHaveCount(3);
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

/* Hold to answer. Faults: a setting you must press to read; a press that writes nothing; and
   Save settings changing it as a side effect, which the switches under What is on are kept
   out of for the same reason. */
test('the answering switch shows its setting and writes only on its own press', async ({ page }) => {
  await console_(page);
  await expect(page.locator('#hold-off')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#hold-on')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#holdnote')).toContainText('A TV or another person');
  await page.evaluate((s) => {
    window.__posts = [];
    api = async (path, opts) => {
      if (opts && opts.body) window.__posts.push(JSON.parse(opts.body));
      if (opts && opts.body && 'aloud_hold' in (JSON.parse(opts.body).config || {}))
        s.config = { ...s.config, aloud_hold: JSON.parse(opts.body).config.aloud_hold };
      return s;
    };
    refresh = async () => paint(s);
  }, STATE);
  await page.locator('#hold-on').click();
  await expect(page.locator('#hold-on')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#holdnote')).toContainText('only while the reader holds the button');
  expect(await page.evaluate(() => __posts)).toEqual([{ config: { aloud_hold: true } }]);
  expect(await page.evaluate(() => 'aloud_hold' in configFromForm()), 'Save settings would write it too').toBe(false);
});

/* Spoken tests' own switch. Faults: tests rode on the voice's switch, so turning the natural
   voice off to let the device read the cards took them away too; a test switched on before the
   voice ever answered, or on a model that cannot hold a conversation, offers readers a button
   that cannot work; and Save settings writing it as a side effect. */
test('spoken tests switch on by themselves, with the voice off, and only when they can work', async ({ page }) => {
  const s = JSON.parse(JSON.stringify(STATE));
  s.providers[2].voice_model = 'gpt-realtime-2.1-mini';
  s.config.tts_tested_at = '2026-12-08T08:52:00Z';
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

test('spoken tests refuse to switch on before the voice can hold a conversation', async ({ page }) => {
  for (const [why, model, tested, needs] of [
    ['a reading-only model', 'gpt-4o-mini-tts', '2026-12-08T08:52:00Z', 'hold a conversation'],
    ['a voice never tested', 'gpt-realtime-2.1-mini', null, 'voice test passed'],
  ]) {
    const s = JSON.parse(JSON.stringify(STATE));
    s.providers[2].voice_model = model;
    s.config.tts_tested_at = tested;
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

/* The examiner's instructions. Faults: the box shown before aloud-instructions.sql has run, so
   Save settings names a column that does not exist and every setting fails to save; the text
   not written by Save settings, so editing it changes nothing a reader hears; and a prose box
   that scrolls inside itself, or runs its lines off the side at phone width. */
test('the examiner box appears with its column, saves with the settings, and is read whole', async ({ page }) => {
  await console_(page);
  await expect(page.locator('#exambox'), 'shown before the column exists').toBeHidden();
  expect(await page.evaluate(() => 'aloud_instructions' in configFromForm()),
    'a save would name a column that is not there').toBe(false);

  const s = JSON.parse(JSON.stringify(STATE));
  s.config.aloud_instructions = 'How to ask\n' + '- Ask one short question about the current word, and vary the kind. '.repeat(12);
  await page.evaluate((x) => paint(x), s);
  await expect(page.locator('#exambox')).toBeVisible();
  await expect(page.locator('#examcount')).toHaveText(s.config.aloud_instructions.length + ' / 4000');

  await page.locator('#aloudinstructions').fill('  Ask only for sentences.  ');
  expect(await page.evaluate(() => configFromForm().aloud_instructions)).toBe('Ask only for sentences.');

  await page.evaluate((x) => paint(x), s);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => syncExam());
  const box = await page.evaluate(() => {
    const t = document.getElementById('aloudinstructions');
    return { inner: t.scrollHeight - t.clientHeight, wide: t.scrollWidth - t.clientWidth };
  });
  expect(box.inner, 'the text scrolls inside the box').toBeLessThanOrEqual(2);
  expect(box.wide, 'a line runs off the side of the box').toBeLessThanOrEqual(0);

  /* the answering choice moved with it: it is about the tests, not the voice */
  const heads = await page.evaluate(() => ['holdlbl', 'aloudinstructions'].map(id =>
    document.getElementById(id).closest('section').querySelector('h2').textContent));
  expect(heads).toEqual(['Spoken tests', 'Spoken tests']);
});
