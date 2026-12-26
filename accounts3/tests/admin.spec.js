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
                 {job:'speech', provider_id:4, enabled:false, tested_at:'2026-11-14T08:52:00Z'},
                 /* the rest as job-steps.sql leaves them: null is the same as the step it follows */
                 {job:'ask', provider_id:null, model:'', voice:'', tested_at:null},
                 {job:'hear', provider_id:4, model:'gpt-transcribe', voice:'', tested_at:'2026-11-14T08:52:00Z'},
                 {job:'judge', provider_id:null, model:'', voice:'', tested_at:null},
                 {job:'call_ask', provider_id:4, model:'gpt-realtime-2.1-mini', voice:'', tested_at:null},
                 {job:'call_hear', provider_id:null, model:'', voice:'', tested_at:null},
                 {job:'call_judge', provider_id:null, model:'', voice:'', tested_at:null}],
  config: {app_id:'marginalia', temperature:0.2, max_tokens:4000, batch_size:20,
           monthly_per_user:500, max_per_run:60, app_budget:8000, template:'x',
           tts_enabled:false, tts_voice:'nova', tts_instructions:'', tts_tested_at:null},
  usage: {words:25, runs:14, failed:2, readers:3, budget:8000, resets:'2026-12-01'},
  errors: [],
};

/* Rows open one at a time, as a reader of the page opens them: a control in a closed row is not
   there to press, and a case that pressed it through the DOM would pass against a page whose
   row never opens. */
const show = (page, id) => page.evaluate(id => openRow(id), id);
/* A voice is chosen as a reader of the page chooses it: the list opened, then the name. */
const pickVoice = async (page, id, v) => { await page.locator(`#${id} .vp-btn`).click(); await page.locator(`#${id} [data-pick="${v}"]`).click(); };

const row = (s, job) => s.capabilities.find(c => c.job === job);
/* what a step's control shows, which is not all its options together */
const chosenIn = (page, job) => page.locator('#pick-' + job).evaluate(s => s.selectedOptions[0]?.textContent);
const offered = (page, job) => page.locator(`#pick-${job} option`).allTextContents();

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
  await show(page, 'provs');

  const rows = page.locator('#provrows tr[data-id]');
  await expect(rows).toHaveCount(STATE.providers.length);

  const shape = await page.evaluate(() => {
    const tr = document.querySelector('#provrows tr');
    const c  = [...tr.children];
    const th = [...document.querySelectorAll('table.pv thead th')];
    return {
      cells: c.length,
      headers: th.map(h => h.textContent.trim()),
      display: getComputedStyle(c[0]).display,
      borderTop: getComputedStyle(c[0]).borderTopWidth,
      /* The first two cells sit on one line, as do their headings. If either stacks, some
         rule has made a table cell into a block. */
      cellsLevel: Math.abs(c[0].getBoundingClientRect().top - c[1].getBoundingClientRect().top) < 2,
      headersLevel: Math.abs(th[0].getBoundingClientRect().top - th[1].getBoundingClientRect().top) < 2,
    };
  });

  expect(shape.cells, 'a row does not have one cell per column').toBe(4);
  /* Text and Voice dots are gone: who does a job is chosen in the job's own row, and a
     provider says what it is used by instead. The Key column went too: see the next case. */
  expect(shape.headers).toEqual(['Provider', 'What it can do', 'Used by', '']);
  expect(shape.display, 'a rule turned the first cell into something other than a table cell').toBe('table-cell');
  expect(shape.borderTop, 'a rule gave the first cell a border it should not have').toBe('0px');
  expect(shape.cellsLevel, 'the first two cells are stacked').toBe(true);
  expect(shape.headersLevel, 'the first two headings are stacked').toBe(true);
});

/* Option A of three mocked in December 2026: the table with only what differs in it. Faults:
   the company's own address under every name, saying again what the name said; "•••• AAAA" in
   a Key column on every row while the line above said each had its key, and a key missing
   said no louder than one present; "the face" in the model's code type, read as a model; and
   "Not used now" written into each unused row, in among the ones doing the work. */
test('the providers table says only what differs', async ({ page }) => {
  const s = JSON.parse(JSON.stringify(STATE));
  s.providers.push({ id: 9, name: 'Simli', adapter: 'simli', endpoint: 'https://api.simli.ai', model: '', voice_model: '', key_last4: 'face' });
  s.providers.push({ id: 8, name: 'Mine', adapter: 'openai', endpoint: 'https://models.mine.test/v1/chat/completions', model: 'm-1', voice_model: '' });
  s.keys.push({ provider_id: 9 });
  await page.goto('/admin.html');
  await page.waitForFunction(() => typeof paint === 'function');
  await page.evaluate(st => { document.getElementById('gate').hidden = true; document.getElementById('console').hidden = false; paint(st); openRow('provs'); }, s);
  const row = id => page.locator(`#provrows tr[data-id="${id}"]`);
  /* the company's own address is not said, a local one and a typed one are */
  await expect(row(1)).not.toContainText('api.anthropic.com');
  await expect(row(3)).toContainText('localhost:11434');
  await expect(row(8)).toContainText('models.mine.test');
  /* a key is said only when there is something to say */
  await expect(row(1)).not.toContainText('••••');
  await expect(row(3)).toContainText('No key needed: it runs on this computer');
  await expect(row(8)).toContainText('No key: add it');
  await expect(row(8).getByRole('button'), 'the arrow does not say a key is what it opens for').toHaveAccessibleName('Add a key for Mine');
  /* a role is not a model */
  await expect(row(9).locator('.role')).toHaveText('The face, in video calls');
  await expect(row(9).locator('.live')).toHaveCount(0);
  /* what is used first, the rest under one heading, said once */
  expect(await page.locator('#provrows tr').evaluateAll(rs => rs.map(r => r.dataset.id || r.textContent.trim())))
    .toEqual(['1', '4', '9', 'Not used now', '3', '8']);
  /* "used" is who a feature is given to, on or off: Simli runs the calls, which are off here */
  await expect(row(9).locator('.use')).toHaveText('Used by Video call');
  expect(await page.locator('#provrows').evaluate(b => b.textContent.split('Not used now').length - 1), 'said in every unused row').toBe(1);
  /* the whole row opens its form, under it, and pressing again shuts it */
  await row(3).locator('td').nth(1).click();
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#pname')).toHaveValue('LM Studio (local)');
  await row(4).locator('td').first().click();
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#pname')).toHaveValue('OpenAI');
  expect(await row(4).evaluate(r => r.nextElementSibling.contains(document.getElementById('editor')))).toBe(true);
  await row(4).locator('td').first().click();
  await expect(page.locator('#editor')).toBeHidden();

  /* Edit is an arrow now, as on the rows above, and still a button: a table row cannot be
     reached by Tab, so taking the button away would have left the form with no way in from
     the keyboard. It says whose form it opens, and turns when that form is open. */
  const arrow = row(1).getByRole('button', { name: 'Edit anthropic' });
  await expect(arrow).toHaveText('');
  expect(await page.locator('#provrows button').evaluateAll(bs => bs.filter(b => b.textContent.trim()).length), 'a button still says Edit').toBe(0);
  await arrow.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#pname')).toHaveValue('anthropic');
  await expect(row(1).getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  await expect(row(4).getByRole('button')).toHaveAttribute('aria-expanded', 'false');
  await row(1).getByRole('button').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#editor')).toBeHidden();
  await expect(row(1).getByRole('button')).toHaveAttribute('aria-expanded', 'false');
});

/* The cause, pinned at the source so the next person to reach for a short class name is
   stopped by a failing test rather than by a screenshot weeks later. */
test('no bare .job rule exists to collide with the table', () => {
  const css = ADMIN.slice(ADMIN.indexOf('<style>'), ADMIN.indexOf('</style>'));
  const bare = css.split('\n').filter(l => /^\s*\.job[\s{:.,]/.test(l));
  expect(bare, 'a bare .job rule is back, and this page has had one collide before').toEqual([]);
});

/* What readers get: one row a feature, each naming who runs it and whether it is on, so
   the page can be read closed. Each header is its own grid, so they line up only because
   their columns are the same; a change to one header's columns shows here. */
test('what readers get shows one row per feature, aligned', async ({ page }) => {
  await console_(page);

  await expect(page.locator('.feats').first().locator('.rw')).toHaveCount(5);
  await expect(page.locator('#aloudstate')).toHaveText('Off');
  await expect(page.locator('#textstate')).toHaveText('On');
  await expect(page.locator('#ttsstate')).toHaveText('Off');
  await expect(page.locator('#textby')).toContainText('anthropic');
  await expect(page.locator('#ttsby')).toContainText('OpenAI');

  const aligned = await page.evaluate(() => {
    const L = id => document.getElementById(id).getBoundingClientRect();
    return {
      badges: ['drawstate', 'ttsstate', 'aloudstate', 'videostate'].every(id => Math.abs(L('textstate').right - L(id).right) < 1),
      providers: ['drawby', 'ttsby', 'aloudby', 'videoby'].every(id => Math.abs(L('textby').left - L(id).left) < 1),
    };
  });
  expect(aligned.badges, 'the On/Off badges do not line up').toBe(true);
  expect(aligned.providers, 'the who-runs-it lines do not line up').toBe(true);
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

  /* Before anything is loaded the table says so. An empty table with no explanation reads
     like a list of nobody. Opening the row is what asks. */
  await expect(page.locator('#rdrrows')).toContainText('Asking who has signed in');
  await expect(page.locator('#rdrcount')).toHaveText('');

  await page.evaluate((d) => paintReaders(d), READERS);
  await show(page, 'readers');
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
  await show(page, 'readers');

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
    options: [...document.querySelectorAll('#ttsvoice [data-pick]')].map(o => o.dataset.pick),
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
  await show(page, 'aloud');
  await page.locator('#aloudtoggle [data-on="1"]').click();
  await expect(page.locator('#aloudstate')).toHaveText('On');
  await expect(page.locator('#aloudtoggle [data-on="1"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#ttsstate'), 'the voice must not come on with it').toHaveText('Off');
  expect(await page.evaluate(() => __posts)).toEqual([{ config: { aloud_enabled: true } }]);
});

/* Faults (December 2026): the switch still asking for a voice that can hold a conversation,
   which the booklet no longer needs, so a reading-only voice refused tests that would work; and
   tests switched on with nobody to judge an answer — the words provider off or never tested —
   or a voice provider that cannot write speech down. */
test('spoken tests refuse to switch on until an answer can be written down and judged', async ({ page }) => {
  for (const [why, change, needs] of [
    ['a voice never tested', s => { s.config.tts_tested_at = null; }, 'voice test passed'],
    ['another voice for the questions, never tried', s => { row(s, 'ask').provider_id = 4; }, '“Says the question” tried once'],
    ['a new listener never tried', s => { row(s, 'hear').tested_at = null; }, '“Writes the answer down” tried once'],
    ['the words off', s => { s.capabilities[0].enabled = false; }, 'the words on and tested'],
    ['the words never tested', s => { s.capabilities[0].tested_at = null; }, 'the words on and tested'],
    ['nobody to write an answer down', s => { row(s, 'hear').provider_id = null; }, 'a company to write the answers down'],
  ]) {
    const s = JSON.parse(JSON.stringify(STATE));
    s.config.tts_tested_at = '2026-12-08T08:52:00Z';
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
    await show(page, 'aloud');
    await page.locator('#aloudtoggle [data-on="1"]').click();
    await expect(page.locator('#aloudstate'), why).toHaveText('Off');
    expect(await page.evaluate(() => __posts), why).toEqual([]);
  }
});


/* Whether the model draws (December 2026). Faults: a console that says Off before the setting
   exists, when the gateway draws; a press that saves nothing, or saves something else; and a row
   that does not say at rest what readers get. */
test('AI drawings are on until turned off, and the row says which', async ({ page }) => {
  await console_(page);
  await expect(page.locator('#drawstate')).toHaveText('On');
  await page.evaluate(s => {
    window.__posts = [];
    api = async (path, o) => { __posts.push([path, JSON.parse(o.body)]); Object.assign(s.config, JSON.parse(o.body).config); return s; };
    refresh = async () => paint(s);
  }, STATE);
  await show(page, 'draw');
  await page.locator('#drawtoggle [data-on="0"]').click();
  await expect(page.locator('#drawstate')).toHaveText('Off');
  await expect(page.locator('#drawby')).toHaveText('New words get a Wikimedia picture, or none');
  await expect(page.locator('#drawnote')).toContainText('Drawings already in a booklet stay');
  await expect(page.locator('#textstate'), 'the words must not go with them').toHaveText('On');
  await page.locator('#drawtoggle [data-on="1"]').click();
  await expect(page.locator('#drawstate')).toHaveText('On');
  expect(await page.evaluate(() => __posts)).toEqual([false, true].map(drawings => ['/admin/config', { config: { drawings } }]));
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
    window.fetch = (url, opts) => String(url).split('?')[0].endsWith('/speak/test')
      ? (window.__testBody = JSON.parse(opts.body), Promise.resolve(new Response(new Uint8Array([1, 0, 2, 0]), { headers: {
          'Content-Type': 'audio/pcm;rate=24000', 'Server-Timing': 'gateway;dur=300, voice;dur=400' } })))
      : _fetch(url, opts);
    paint(st);
    openRow('voice');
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
  Object.assign(s.config, { tts_tested_at: '2026-12-08T08:52:00Z', aloud_enabled: true, aloud_manner: 'warm',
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
  const m = n => page.locator(`#aloudmanner [data-manner="${n}"]`);
  await expect(page.locator('#aloudby'), 'the manner is not said with the row closed').toContainText('Playful manner');
  await show(page, 'aloud');
  await expect(m('playful')).toHaveAttribute('aria-checked', 'true');
  await m('strict').click();
  await expect(page.locator('#mannernote')).toHaveText('Strict, from the next test. The video call has the same manner.');
  expect(await posts(page)).toEqual([{ config: { aloud_manner: 'strict' } }]);
  await page.evaluate(() => { window.__refuse = 'column "aloud_manner" does not exist'; });
  await m('warm').click();
  await expect(page.locator('#mannernote')).toContainText('Could not change that');
  await expect(m('strict'), 'shows a manner that was never saved').toHaveAttribute('aria-checked', 'true');
  await expect(m('warm')).toHaveAttribute('aria-checked', 'false');
});

/* Faults: a call offered to readers with no key, with spoken tests off, or on a voice that
   cannot move a face. Each is named, and nothing but Off can be pressed. */
test('a video call says what it still needs, and cannot be turned on without it', async ({ page }) => {
  for (const [why, change, needs] of [
    ['no Simli at all', s => { s.providers.pop(); s.keys.pop(); }, 'a Simli key'],
    ['Simli without a key', s => { s.keys.pop(); }, 'a Simli key'],
    ['spoken tests off', s => { s.config.aloud_enabled = false; }, 'spoken tests on'],
    ['spoken tests on, and nobody to judge', s => { s.capabilities[0].enabled = false; }, 'spoken tests on and working'],
    ['a voice that comes as a finished file', s => { row(s, 'call_ask').model = 'gpt-4o-mini-tts'; }, 'a Realtime voice model'],
    ['nobody to say its lines', s => { row(s, 'call_ask').provider_id = null; }, 'a company to say the lines'],
    ['its own listener never tried', s => { Object.assign(row(s, 'call_hear'), { provider_id: 4, model: 'gpt-transcribe' }); }, '“Writes the answer down” tried once'],
  ]) {
    await videoConsole(page, s => { s.config.video_tested_at = '2026-12-18T10:00:00Z'; s.config.video_for = 'all'; change(s); });
    await expect(page.locator('#videonote'), why).toContainText('Nobody can call now. Still needed: ' + needs);
    /* Stopped, not Off: it was given to readers and they are not getting it */
    await expect(page.locator('#videostate'), why).toHaveText('Stopped');
    await expect(page.locator('#need'), why).toContainText(/Video call ha(s|ve) stopped/);
    await show(page, 'video');
    await expect(page.locator('[data-for="me"]'), why).toBeDisabled();
    await expect(page.locator('[data-for="off"]'), why).toBeEnabled();
    await expect(page.locator('#videocall'), why).toBeDisabled();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
  /* before video-call.sql there are none of its settings at all: off, and nothing broken */
  await videoConsole(page, s => { for (const k of Object.keys(s.config)) if (/^video_|_manner$/.test(k)) delete s.config[k]; });
  await expect(page.locator('#videostate')).toHaveText('Off');
  await expect(page.locator('#videoby')).toHaveText('Simli, OpenAI and anthropic · Anna');
  await expect(page.locator('#aloudmanner [data-manner="warm"]')).toHaveAttribute('aria-checked', 'true');
});

/* Faults: turned on before one call had worked; a call counted as worked because it connected,
   before the face had said anything; and the test call left open, paid for by the minute. */
test('one call has to work before anyone can be let in', async ({ page }) => {
  const asked = await videoConsole(page);
  await show(page, 'video');
  await page.locator('[data-for="all"]').click();
  await expect(page.locator('#videonote')).toHaveText('Make one test call first, under Try it.');
  expect(await posts(page)).toEqual([]);
  await expect(page.locator('#videopanel')).toBeVisible();
  await page.evaluate(() => { window.__quiet = 800; });
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('Anna is speaking.');
  expect(await posts(page), 'counted before it had been said').toEqual([]);
  await expect(page.locator('#videosetnote')).toHaveText('Anna answered. You can now choose who can make a call.');
  expect(asked[0]).toEqual({ path: '/aloud/face', test: true, face: 'Anna' });
  expect(asked[1]).toMatchObject({ path: '/', voice: 'marin', for: 'aloud', call: true, stream: true });
  expect(await posts(page)).toEqual([{ video_tested: true }]);
  expect(await page.evaluate(() => window.__calls.map(c => [c.pass, c.stopped, c.sent]))).toEqual([['one-call', 1, 1600]]);
  await page.locator('[data-for="me"]').click();
  await expect(page.locator('#videostate')).toHaveText('Only me');
  await expect(page.locator('#videonote')).toHaveText('Only you see it in Study. Readers do not.');
  await expect(page.locator('[data-for="me"]')).toHaveAttribute('aria-checked', 'true');
});

/* Faults: a call that failed marked as worked; its reason swallowed; or left open. */
test('a call that does not work says why and earns nothing', async ({ page }) => {
  await videoConsole(page, undefined, { face: { status: 502, json: { error: 'Simli answered 401 — Invalid API key' } } });
  await show(page, 'video');
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('That call did not work — Simli answered 401 — Invalid API key');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await videoConsole(page, undefined, { voice: { status: 502, json: { error: 'the voice did not answer' } } });
  await show(page, 'video');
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
  await show(page, 'video');
  await expect(page.locator('#videofaces [data-face]')).toHaveCount(8);
  await expect(page.locator('#videokeep')).toBeHidden();
  await page.locator('[data-face="Hank"]').click();
  await expect(page.locator('#videovoice')).toHaveValue('ash');
  await expect(page.locator('#videocall')).toHaveText('Call Hank');
  await expect(page.locator('#videokeep')).toBeVisible();
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('Hank answered. Keep these if you like them.');
  expect(asked.map(a => a.face || a.voice)).toEqual(['Hank', 'ash']);
  await expect(page.locator('#videoby'), 'a face only looked at was taken as chosen').toHaveText('Simli, OpenAI and anthropic · Anna');
  await page.locator('#videorow .rh').click();
  await expect(page.locator('#videopanel')).toBeHidden();
  await show(page, 'video');
  await expect(page.locator('#videocall'), 'closing did not put it back').toHaveText('Call Anna');
  await page.locator('[data-face="Ethan"]').click();
  await page.locator('#videovoice').selectOption('cedar');
  await page.locator('#videokeep').click();
  await expect(page.locator('#videoby')).toHaveText('Simli, OpenAI and anthropic · Ethan');
  expect((await posts(page)).at(-1)).toEqual({ config: { video_face: 'Ethan', video_voice: 'cedar' } });
});

/* Faults: a way of calling used before one call had worked; a test call counted as worked when it
   connected, or at the first breath; the administrator's microphone sent for a call that needs
   none; and one set of faces and voices saved over the other. */
test('Anam can run the call once a test call has worked, and the booklet\'s choices are kept', async ({ page }) => {
  const asked = await videoConsole(page, both());
  await expect(page.locator('#videoby')).toHaveText('Simli, OpenAI and anthropic · Anna');
  await show(page, 'video');
  await expect(page.locator('#videolen')).toBeHidden();
  /* Fault: the choice was between The booklet and Anam, and only one of those is a company */
  await expect(page.getByRole('radiogroup', { name: 'Who runs the call' }).getByRole('radio')).toHaveText(['Simli', 'Anam', 'Tavus']);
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
  await expect(page.locator('#videoby'), 'a face only looked at was taken as chosen').toHaveText('Simli, OpenAI and anthropic · Anna');

  await page.locator('#videolen').selectOption('5');
  await page.locator('#videokeep').click();
  await expect(page.locator('#videosetnote')).toHaveText('Video calls use Anam now. The next call is with Finn.');
  expect((await posts(page)).at(-1)).toEqual({ config: { video_by: 'anam', anam_face: 'Finn', anam_voice: 'Corey', anam_length: 5 } });
  await expect(page.locator('#videoby')).toHaveText('Anam · Finn');
  await page.locator('[data-by="booklet"]').click();
  await expect(page.locator('#videocall')).toHaveText('Call Anna');
  await expect(page.locator('#videokeep')).toHaveText('Use Simli');
});

/* Faults: Tavus's test call counted for Anam, or made to Anam; a voice asked for where every face
   has its own; and what the other two were set to lost by trying a third. */
test('Tavus can run the call once a test call has worked, and is told apart from Anam', async ({ page }) => {
  const asked = await videoConsole(page, both(s => { Object.assign(s.config, { video_by: 'anam', anam_tested_at: '2026-12-18T10:00:00Z' }); }));
  await show(page, 'video');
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
  await expect(page.locator('#videoby')).toHaveText('Tavus · Lucy');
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
  await expect(page.locator('#videostate')).toHaveText('Only me');
  await expect(page.locator('#videonote')).toHaveText('Only you see it in Study. Everyone waits for a limit on minutes.');
  await show(page, 'video');
  await expect(page.locator('[data-for="all"]')).toBeDisabled();
  await expect(page.locator('[data-for="off"]')).toBeEnabled();
  await page.locator('[data-by="booklet"]').click();
  await expect(page.locator('#videosetnote')).toContainText('To call, still needed: a Simli key');
  await expect(page.locator('#videocall')).toBeDisabled();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  /* switching from Everyone says what it will do before it does it */
  await videoConsole(page, both(s => { Object.assign(s.config, { video_for: 'all', anam_tested_at: '2026-12-18T10:00:00Z' }); }));
  await show(page, 'video');
  await page.locator('[data-by="anam"]').click();
  await expect(page.locator('#videosetnote')).toContainText('Using it makes video calls for only you');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  /* before tavus-call.sql Tavus is its first face, and says what it waits for */
  await videoConsole(page, both(s => { for (const k of Object.keys(s.config)) if (/^tavus_/.test(k)) delete s.config[k]; s.keys = s.keys.filter(k => k.provider_id !== 13); }));
  await show(page, 'video');
  await page.locator('[data-by="tavus"]').click();
  await expect(page.locator('#videocall')).toHaveText('Call Brooke');
  await expect(page.locator('#videosetnote')).toContainText('To call, still needed: a Tavus key');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  /* before anam-call.sql there are none of its settings: the booklet runs it, as it did */
  await videoConsole(page, both(s => { for (const k of Object.keys(s.config)) if (/^anam_|^video_by$/.test(k)) delete s.config[k]; }));
  await expect(page.locator('#videoby')).toHaveText('Simli, OpenAI and anthropic · Anna');
  await show(page, 'video');
  await page.locator('[data-by="anam"]').click();
  await expect(page.locator('#videocall')).toHaveText('Call Mira');
  await expect(page.locator('#videolen')).toHaveValue('3');
});

/* Faults: Anam's reason for refusing swallowed; a call that failed counted; a call left open when
   the panel is closed or another face is chosen. */
test('a call with Anam that does not work says why, and changing your mind ends one', async ({ page }) => {
  await videoConsole(page, both(), { call: { status: 502, json: { error: 'Anam answered 401 — Invalid API key' } } });
  await show(page, 'video');
  await page.locator('[data-by="anam"]').click();
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toHaveText('That call did not work — Anam answered 401 — Invalid API key');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await videoConsole(page, both());
  await show(page, 'video');
  await page.locator('[data-by="anam"]').click();
  await page.evaluate(() => { window.__refused = 'Concurrency limit reached'; });
  await page.locator('#videocall').click();
  await expect(page.locator('#videosetnote')).toContainText('another call is still open');
  await page.evaluate(() => { window.__refused = ''; });
  for (const end of ['[data-face="Hana"]', '[data-by="booklet"]', '#videorow .rh']) {
    if (!(await page.locator('#videopanel').isVisible())) await show(page, 'video');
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
  await show(page, 'provs');
  const row = page.locator('#provrows tr[data-id="9"]');
  await expect(row.locator('input')).toHaveCount(0);
  await expect(row).toContainText('The face, in video calls');
  await expect(row, 'a key that is there is said in every row again').not.toContainText('••••');
  await row.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#keyhas'), 'the last four went nowhere').toContainText('face');
  await page.locator('#cancelprov').click();
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('simli');
  await expect(page.locator('#pname')).toHaveValue('Simli');
  await expect(page.locator('#endbox'), 'asked for an address this page knows').toBeHidden();
  await expect(page.locator('#canbox')).toBeHidden();
  await page.locator('#apikey').fill('a-key-for-the-test');
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(1);
  expect((await posts(page))[0].provider).toEqual({ name: 'Simli', adapter: 'simli', endpoint: 'https://api.simli.ai', model: '', voice_model: '', api_key: 'a-key-for-the-test' });
  await page.locator('#addprov').click();
  /* and Anam the same */
  await page.locator('#preset').selectOption('anam');
  await expect(page.locator('#pname')).toHaveValue('Anam');
  await page.locator('#apikey').fill('another-for-the-test');
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(2);
  expect((await posts(page))[1].provider).toMatchObject({ name: 'Anam', adapter: 'anam', endpoint: 'https://api.anam.ai', model: '', voice_model: '' });
  /* and Tavus */
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('tavus');
  await expect(page.locator('#pname')).toHaveValue('Tavus');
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
    await show(page, 'provs');
    await page.locator('#provrows tr[data-id="13"]').getByRole('button', { name: 'Edit' }).click();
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

/* Faults: Forget key, beside it, the same; and the button, or the word that a blank box keeps the
   key, there with no key: left after it had gone, or brought back on a new form by choosing a company. */
test('forgetting a key shows that it is being done, and that it was', async ({ page }) => {
  await videoConsole(page, both());
  page.on('dialog', d => d.accept());
  await page.evaluate(() => { const was = api; api = async (p, o) => { if (p.endsWith('/forget-key')) await new Promise(r => { window.__answer = r; }); const s = await was(p, o); s.keys = s.keys.filter(k => !window.__answer || k.provider_id !== 13); return s; }; });
  await show(page, 'provs');
  await page.locator('#provrows tr[data-id="13"]').getByRole('button', { name: 'Edit' }).click();
  const forget = page.locator('#forgetkey');
  await forget.click();
  await expect(forget).toHaveText('Forgetting…');
  await expect(forget).toBeDisabled();
  await page.evaluate(() => window.__answer());
  await expect(page.locator('#provmsg')).toHaveText('That key is gone.');
  await expect(page.locator('#provmsg')).toBeInViewport();
  await expect(forget, 'nothing is left to forget').toBeHidden();
  await expect(page.locator('#apikey')).toHaveAttribute('placeholder', '');
  await expect(page.locator('#keyhas')).toHaveText('— none set');
  await page.locator('#cancelprov').click();
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('elevenlabs');
  await expect(forget).toBeHidden();
  await expect(page.locator('#apikey')).toHaveAttribute('placeholder', '');
  await page.locator('#cancelprov').click();
  await page.locator('#provrows tr[data-id="12"]').getByRole('button', { name: 'Edit' }).click();
  await expect(forget).toHaveText('Forget key');
  await expect(forget).toBeEnabled();
  await expect(page.locator('#apikey')).toHaveAttribute('placeholder', 'blank keeps the current key');
});

/* What Delete would stop, said in the form beside it rather than in a browser dialog, and
   taken back by Cancel. Fault: told that deleting a key ends the video calls when it is the
   other one that makes them, or not told when it does. */
async function deleting(page, id) {
  await page.locator(`[data-edit="${id}"]`).click();
  await page.locator('#delprov').click();
  const said = await page.locator('#delsure p').textContent();
  await page.locator('#delno').click();
  await expect(page.locator('#delsure')).toBeHidden();
  await page.locator('#cancelprov').click();
  /* Cancel used to leave the form's row behind, an empty block in the table */
  await expect(page.locator('#provrows tr.edrow')).toHaveCount(0);
  return said;
}
test('deleting a provider says whether the video calls go with it', async ({ page }) => {
  await videoConsole(page, both(s => { Object.assign(s.config, { video_by: 'anam', anam_tested_at: '2026-12-18T10:00:00Z' }); }));
  await show(page, 'provs');
  for (const [id, goes] of [[9, false], [12, true], [13, false]])
    expect((await deleting(page, id)).includes('Video call'), String(id)).toBe(goes);
  expect(await posts(page), 'deleted before it was confirmed').toEqual([]);
});

/* ---- ElevenLabs, as a voice for the cards ----
   `reads` is the console once the cards have been given to it, and OpenAI kept for the questions:
   the cards' mark went with the move, the questions' did not. */
const ELEVEN = { id: 15, name: 'ElevenLabs', adapter: 'elevenlabs', endpoint: 'https://api.elevenlabs.io', model: '', voice_model: 'eleven_v4', key_last4: 'labs' };
const eleven = (change = () => {}) => s => {
  s.providers.push({ ...ELEVEN }); s.keys.push({ provider_id: 15 });
  Object.assign(s.config, { tts_enabled: true, eleven_voice: 'George' }); change(s);
};
const reads = (change = () => {}) => eleven(s => {
  s.capabilities[1].provider_id = 15; s.capabilities[1].tested_at = null;
  Object.assign(row(s, 'ask'), { provider_id: 4, model: 'gpt-realtime-2.1-mini', voice: 'cedar', tested_at: '2026-12-08T08:52:00Z' });
  Object.assign(s.config, { tts_enabled: false, tts_tested_at: null, video_tested_at: '2026-12-16T09:20:00Z', video_for: 'me' }); change(s);
});

/* Faults: ElevenLabs offered the words, or an answer to write down, which it cannot do; given the
   voice by being added; a company this page knows asked for more than its key; and one company's
   first models saved with the next, because it had been open before it. */
test('ElevenLabs is offered what it can do and nothing else, and is given none of it', async ({ page }) => {
  await videoConsole(page, eleven());
  for (const [job, can] of [['translate', false], ['speech', true], ['ask', true], ['hear', false], ['judge', false], ['call_ask', false]])
    expect((await offered(page, job)).some(o => o.startsWith('ElevenLabs')), job).toBe(can);
  await expect(page.locator('#pick-speech'), 'OpenAI lost the voice').toHaveValue('4|gpt-realtime-2.1-mini');
  await expect(page.locator('#ttsstate')).toHaveText('On');
  await expect(page.locator('#elevenbox')).toBeHidden();
  await show(page, 'provs');
  const line = page.locator('#provrows tr[data-id="15"]');
  await expect(line, 'a provider nothing uses is among the ones in use').toHaveClass(/idle/);
  await expect(line.locator('.role')).toHaveText('Speaks');
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('google');
  await page.locator('#preset').selectOption('elevenlabs');
  await expect(page.locator('#pname')).toHaveValue('ElevenLabs');
  await expect(page.locator('#endbox')).toBeHidden();
  /* notes under the buttons, which the administrator crossed out (December 2026) */
  await expect(page.locator('#editor .note:visible')).toHaveCount(0);
  await page.locator('#apikey').fill('a-key-for-the-test');
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(1);
  expect((await posts(page))[0].provider).toEqual({ name: 'ElevenLabs', adapter: 'elevenlabs', endpoint: 'https://api.elevenlabs.io', model: '', voice_model: 'eleven_v4', api_key: 'a-key-for-the-test' });
  /* a new key for a company already there says nothing of models, which are its steps' own */
  await line.locator('[data-edit]').click();
  await page.locator('#apikey').fill('a-new-key-for-the-test');
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(2);
  expect((await posts(page))[1].provider).toEqual({ id: 15, name: 'ElevenLabs', adapter: 'elevenlabs', endpoint: 'https://api.elevenlabs.io', api_key: 'a-new-key-for-the-test' });
});

/* ---- Google, for any step but one ----
   Faults: Google left out of a step it can do, or given one by being added; offered the lines of a
   call with Simli's face, where its live voice read out its own instructions; a price or a comment
   back in the names, which the administrator asked to have out. */
const GOOGLE = { id: 16, name: 'Google', adapter: 'google', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-3.5-flash-lite', voice_model: 'gemini-3.8-flash-lite-tts', key_last4: 'goog' };
const google = (change = () => {}) => s => {
  s.providers.push({ ...GOOGLE }); s.keys.push({ provider_id: 16 });
  Object.assign(s.config, { tts_enabled: true, google_voice: 'Aoede' }); change(s);
};
test('Google is offered every step but the lines of a call, and is given none by being added', async ({ page }) => {
  await videoConsole(page, google());
  for (const job of ['translate', 'speech', 'ask', 'hear', 'judge', 'call_hear', 'call_judge'])
    expect((await offered(page, job)).some(o => o.startsWith('Google · ')), job).toBe(true);
  expect((await offered(page, 'call_ask')).filter(o => o.startsWith('Google'))).toEqual([]);
  expect((await offered(page, 'speech')).filter(o => o.startsWith('Google'))).toEqual(
    ['Google · Gemini 3.8 Flash', 'Google · Gemini 3.8 Flash-Lite', 'Google · Gemini 3.1 Flash (preview)', 'Google · another model…']);
  await expect(page.locator('#pick-speech'), 'OpenAI lost the voice').toHaveValue('4|gpt-realtime-2.1-mini');
  await show(page, 'provs');
  const line = page.locator('#provrows tr[data-id="16"]');
  await expect(line, 'a provider nothing uses is among the ones in use').toHaveClass(/idle/);
  await expect(line.locator('.role')).toHaveText('Writes, speaks, listens');
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('google');
  await expect(page.locator('#editor .note:visible')).toHaveCount(0);
  expect(await page.locator('select option').allTextContents().then(o => o.filter(t => /[$¢]|cheap|minute/i.test(t)))).toEqual([]);
});

/* Faults: Google's cards offered, tried or saved in ElevenLabs' voices or OpenAI's; the spoken tests
   going with the cards; and a voice in the console that the gateway has never heard of. */
test('while Google reads the cards, the voices are its own, and OpenAI can keep the tests', async ({ page }) => {
  const asked = await videoConsole(page, google(s => {
    s.capabilities[1].provider_id = 16; s.capabilities[1].tested_at = null;
    Object.assign(row(s, 'ask'), { provider_id: 4, model: 'gpt-realtime-2.1-mini', voice: 'cedar', tested_at: 'x' });
    Object.assign(s.config, { tts_enabled: false, tts_tested_at: null });
  }));
  await page.evaluate(() => { window.Audio = function () { return { play: async () => {}, pause() {} }; }; });
  await expect(page.locator('#ttsby')).toHaveText('Google · Aoede');
  await expect(page.locator('#aloudstate')).toHaveText('On');
  await expect(page.locator('#aloudby')).toContainText('OpenAI');
  await show(page, 'voice');
  await expect(page.locator('#googlebox')).toBeVisible();
  await expect(page.locator('#elevenbox')).toBeHidden();
  await expect(page.locator('#ttsinstructions'), 'directions nobody follows').toBeHidden();
  const known = [...readFileSync('supabase/functions/_shared/google.ts', 'utf8').matchAll(/(\w+): '(\w+)'/g)].map(m => [m[1], m[2]]);
  expect(known).toHaveLength(7);
  expect(await page.evaluate(() => GOOGLE_VOICES)).toEqual(known);
  await pickVoice(page, 'googlevoice', 'Puck');
  await expect.poll(() => posts(page)).toEqual([{ config: { google_voice: 'Puck' } }]);
  await page.locator('#ttssay').click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatchObject({ path: '/test', voice: 'Puck' });
});

/* Faults: the tests and the video call taken from every reader because the cards moved; tests said
   to need what only the cards are waiting for; and a box of directions that nobody follows. */
test('while ElevenLabs reads the cards, OpenAI can go on asking the questions', async ({ page }) => {
  await videoConsole(page, reads());
  await expect(page.locator('#ttsby')).toContainText('ElevenLabs');
  await expect(page.locator('#ttsnote')).toContainText('never tried');
  await show(page, 'voice');
  await page.locator('#ttstoggle [data-on="1"]').click();
  await expect(page.locator('#ttsstate'), 'on without ever having spoken').toHaveText('Off');
  await expect(page.locator('#aloudstate')).toHaveText('On');
  await expect(page.locator('#aloudby')).toContainText('OpenAI');
  await expect(page.locator('#videostate')).toHaveText('Only me');
  await expect(page.locator('#elevenvoice .vp-btn')).toContainText('George');
  await expect(page.locator('#ttsinstructions'), 'directions nobody follows').toBeHidden();
  await expect(page.locator('#ttsvoice'), 'OpenAI’s voices offered for ElevenLabs’ cards').toBeHidden();
  /* the questions have a voice of their own, in their step */
  await show(page, 'aloud');
  expect(await chosenIn(page, 'ask')).toBe('OpenAI · Realtime 2.1 mini');
  await expect(page.locator('#alouddoers #ask-openai .vp-btn')).toHaveText('Cedar');
  await expect(page.locator('#alouddoers #ask-google')).toBeHidden();
  await expect(page.locator('#aloudnote')).toHaveText('Readers can take one from Study.');
  /* the cards waiting for a key is no business of the tests' */
  await page.evaluate(() => { const s = structuredClone(STATE); s.keys = s.keys.filter(k => k.provider_id !== 15); paint(s); });
  await expect(page.locator('#ttsnote')).toContainText('Still needed: a key');
  await expect(page.locator('#aloudnote')).toHaveText('Readers can take one from Study.');
  /* and with nobody to run them, they say so instead */
  for (const [change, needs] of [[s => { row(s, 'hear').provider_id = null; }, 'write the answers down'], [s => { row(s, 'ask').tested_at = null; }, '“Says the question” tried once']]) {
    const s = JSON.parse(JSON.stringify(STATE));
    s.config.aloud_enabled = true; reads(change)(s);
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
  await show(page, 'voice');
  await pickVoice(page, 'elevenvoice', 'Lily');
  await expect.poll(() => posts(page)).toEqual([{ config: { eleven_voice: 'Lily' } }]);
  await page.locator('#ttssay').click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatchObject({ path: '/test', voice: 'Lily' });
  await expect(page.locator('#ttsnote')).toContainText('Readers would hear it after');
  /* each voice is kept as it is chosen, and only itself */
  await show(page, 'aloud');
  await pickVoice(page, 'ask-openai', 'marin');
  await expect.poll(async () => (await posts(page)).at(-1)).toEqual({ job: 'ask', voice: 'marin' });
  await expect(page.locator('#aloudsaid')).toHaveText('Marin is the voice the questions are said in.');
});

/* ---- the voice lists (December 2026) ----
   Faults: the only way to hear a voice was to choose it, and choosing saved it as every new
   reader's first voice; the mockup's list over the page shut under a press of its own ▶ (the
   mark was swapped out from under the click); and a voice heard on some other word than the one
   being tried. Folded, the list shows the voice chosen; opened, ▶ plays and chooses nothing. */
const hearOnly = page => page.evaluate(() => {
  window.__played = [];
  window.Audio = function (u) { return { play: async () => { window.__played.push(u); }, pause() {} }; };
});
test('a voice is heard without being chosen, on the word in Try it, and a name chooses it', async ({ page }) => {
  const asked = await videoConsole(page);
  await hearOnly(page);
  await show(page, 'voice');
  const box = page.locator('#ttsvoice .vp-btn'), all = page.locator('#ttsvoice .vp-all');
  await expect(box, 'the box does not show the voice chosen').toHaveText('Cedar');
  await expect(all, 'the voices are not folded at rest').toBeHidden();
  await box.click();
  await expect(all.locator('.vp-v')).toHaveCount(10);
  await expect(all.locator('[aria-checked="true"].vp-v')).toHaveAttribute('data-v', 'cedar');
  /* pressed on the triangle itself, where the mockup's list shut */
  await all.locator('[data-play="ash"] svg.pl').dispatchEvent('click');
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatchObject({ path: '/test', voice: 'ash', text: 'Welcome to Marginalia' });
  expect(asked[0].for, 'the cards\' voice asked for as the tests\'').toBeUndefined();
  await expect.poll(() => page.evaluate(() => window.__played.length)).toBe(1);
  await expect(all, 'the list shut under ▶').toBeVisible();
  await expect(box, 'hearing a voice chose it').toHaveText('Cedar');
  expect(await posts(page), 'hearing a voice saved it').toEqual([]);
  /* the word typed to try is the word heard */
  await page.locator('#ttsword').fill('quixotic');
  await all.locator('[data-play="coral"]').click();
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1]).toMatchObject({ voice: 'coral', text: 'quixotic' });
  /* a name chooses, saves only itself, and folds the list */
  await all.locator('[data-pick="sage"]').click();
  await expect.poll(() => posts(page)).toEqual([{ config: { tts_voice: 'sage' } }]);
  await expect(all).toBeHidden();
  await expect(box).toHaveText('Sage');
  await expect(page.locator('#ttsnote')).toHaveText('Sage is the voice a new reader hears first.');
});

/* Fault: while ElevenLabs reads the cards, the tests' voice tried from the console went to
   ElevenLabs, which answered in its own default under the OpenAI name. The tests' list asks for
   the tests' provider; the cards' list does not, and says what each of its voices is like. */
test('each list is heard from its own provider, and ElevenLabs says what each voice is like', async ({ page }) => {
  const asked = await videoConsole(page, reads());
  await hearOnly(page);
  await show(page, 'voice');
  await expect(page.locator('#elevenvoice .vp-btn')).toHaveText('GeorgeWarm, British');
  await page.locator('#elevenvoice .vp-btn').click();
  await expect(page.locator('#elevenvoice [data-pick="Lily"]')).toHaveText('LilyVelvety, British');
  await page.locator('#elevenvoice [data-play="Lily"]').click();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatchObject({ path: '/test', voice: 'Lily' });
  expect(asked[0].for).toBeUndefined();
  await show(page, 'aloud');
  await page.locator('#ask-openai .vp-btn').click();
  await page.locator('#ask-openai [data-play="marin"]').click();
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1], 'the tests\' voice asked of the cards\' provider').toMatchObject({ path: '/test', voice: 'marin', for: 'aloud' });
  expect(await posts(page)).toEqual([]);
});

/* Fault, asked about by the administrator: every ▶ on the same voice paid OpenAI or ElevenLabs
   for the same word again. The sentence left blank is kept per voice once heard; it is asked
   again only when something that changes its sound changes, and never for typed words or for
   Say it, which is the test that marks a voice working. */
test('each voice says Welcome to Marginalia once, and plays it again without asking', async ({ page }) => {
  const asked = await videoConsole(page, reads());
  /* each sound ends as soon as it starts, so a second press is a second hearing, not a stop */
  await page.evaluate(() => {
    window.__played = [];
    window.Audio = function (u) { const a = { play: async () => { window.__played.push(u); setTimeout(() => a.onended?.(), 0); }, pause() {} }; return a; };
  });
  await show(page, 'voice');
  const played = () => page.evaluate(() => window.__played.length);
  await expect(page.locator('#ttsword')).toHaveAttribute('placeholder', 'Welcome to Marginalia');
  await page.locator('#elevenvoice .vp-btn').click();
  const lily = page.locator('#elevenvoice [data-play="Lily"]');
  await lily.click();
  await expect.poll(played).toBe(1);
  await lily.click();
  await expect.poll(played, 'a kept sample was not played').toBe(2);
  expect(asked.map(a => [a.voice, a.text]), 'the same sentence was paid for twice').toEqual([['Lily', 'Welcome to Marginalia']]);
  /* the sentence typed out, in any case, is the same sentence */
  await page.locator('#ttsword').fill('welcome to marginalia');
  await lily.click();
  await expect.poll(played).toBe(3);
  expect(asked).toHaveLength(1);
  /* another voice is its own sample */
  await page.locator('#elevenvoice [data-play="Daniel"]').click();
  await expect.poll(() => asked.length).toBe(2);
  /* the same name from the tests' list is another provider, so another sound */
  await page.locator('#ttsword').fill('');
  await show(page, 'aloud');
  await page.locator('#ask-openai .vp-btn').click();
  const marin = page.locator('#ask-openai [data-play="marin"]');
  await marin.click(); await marin.click();
  await expect.poll(played).toBe(6);
  expect(asked.slice(2).map(a => [a.voice, a.for])).toEqual([['marin', 'aloud']]);
  /* a question is said in the tests' manner, so the one kept in another is not that voice any more */
  await page.evaluate(() => { STATE.config.aloud_manner = 'strict'; });
  await marin.click();
  await expect.poll(() => asked.length, 'a sample kept under the old manner of speaking was played').toBe(4);
  /* nor when the provider is another, or its voice model; these stand in for a provider swapped
     or upgraded under Providers, which this page learns of when it reloads its state */
  await page.evaluate(() => { STATE.providers.push({ ...STATE.providers.find(x => x.id === 4), id: 99 }); STATE.capabilities.find(c => c.job === 'ask').provider_id = 99; });
  await marin.click();
  await expect.poll(() => asked.length, 'another provider\'s sample was played').toBe(5);
  await page.evaluate(() => { STATE.capabilities.find(c => c.job === 'ask').model = 'gpt-realtime-3'; });
  await marin.click();
  await expect.poll(() => asked.length, 'an older voice model\'s sample was played').toBe(6);
  /* typed words, and Say it, ask every time */
  await show(page, 'voice');
  await page.locator('#ttsword').fill('quixotic');
  await show(page, 'aloud');
  await marin.click(); await expect.poll(played).toBe(10);
  await marin.click(); await expect.poll(played).toBe(11);
  await show(page, 'voice');
  await page.locator('#ttsword').fill('');
  await page.locator('#ttssay').click(); await expect.poll(played).toBe(12);
  await page.locator('#ttssay').click(); await expect.poll(played).toBe(13);
  expect(asked.slice(6).map(a => a.text)).toEqual(['quixotic', 'quixotic', 'Welcome to Marginalia', 'Welcome to Marginalia']);
});

/* Fault, from the administrator's screen with an ElevenLabs key not yet allowed to speak: the
   gateway's refusal begins "the voice did not answer —" and the page put the same words in front
   of it again. Said once, from ▶ and from Say it alike. */
test('a voice that does not answer says so once, with the reason it gave', async ({ page }) => {
  const why = 'it answered 401 — The API key you used is missing the permission text_to_speech to execute this operation.';
  await videoConsole(page, reads(), { voice: { status: 502, json: { error: 'the voice did not answer — ' + why } } });
  await show(page, 'voice');
  await page.locator('#elevenvoice .vp-btn').click();
  await page.locator('#elevenvoice [data-play="Bella"]').click();
  await expect(page.locator('#ttsnote')).toHaveText('The voice did not answer — ' + why);
  await expect(page.locator('#elevenvoice [data-play="Bella"]'), 'the mark stays pressed after a failure').toHaveAttribute('aria-pressed', 'false');
  await page.locator('#ttssay').click();
  await expect(page.locator('#ttsnote')).toHaveText('The voice did not answer — ' + why);
});

/* Fault this guards: the gateway's side of the above. /test read its own body after the key was
   chosen, so nothing in it could choose the key; and a voice tried for one step must not mark
   another's provider tested, which was never asked. Neither runs here without a key; this reads it. */
test('the voice test can be asked of any step that speaks, and marks only that one', () => {
  const speak = readFileSync(fileURLToPath(new URL('../supabase/functions/speak/index.ts', import.meta.url)), 'utf8');
  expect(speak).toMatch(/const line = \(route === '\/' \|\| route === '\/test'\) && req\.method === 'POST'/);
  expect(speak).toMatch(/if \(by\.step\.from === 'speech'\) \{\s*await db\.from\('app_config'\)\.update\(\{ tts_tested_at: /);
  expect(speak).toMatch(/\} else if \(by\.step\.from === 'ask'\) await markStep\('ask'\);/);
});

/* ---- who does each step ----
   Every step gives its own answer to who and with which model (December 2026). There were two
   choices, words and voice, and a key that could listen or judge as well had nowhere to say so. */

/* Faults: a step moved and its old tick kept, so readers became the test of it; the tests going on
   meanwhile; a step tried and the wrong one marked, or readers let in on a try that failed; and
   "the same as" a step with no way back to it. */
test('a step given to another company is tried before readers have it, and can be given back', async ({ page }) => {
  await videoConsole(page, google());
  await page.evaluate(() => {
    /* the gateway's part: the row moved, and its mark gone */
    const was = api;
    api = async (p, o) => { const b = o && o.body && JSON.parse(o.body); if (p === '/admin/capability') { const c = STATE.capabilities.find(x => x.job === b.job); Object.assign(c, { provider_id: b.provider_id, model: b.model || '', tested_at: null }); window.__posts.push(b); window.__now = structuredClone(STATE); return window.__now; } return was(p, o); };
    refresh = async () => paint(window.__now);
  });
  const tried = [];
  await page.route('**/functions/v1/speak/test/step*', r => { const b = JSON.parse(r.request().postData()); tried.push(b); return r.fulfill(tried.length === 1 ? { status: 502, json: { error: 'it wrote nothing down' } } : { json: { ok: true, got: 'It means not willing.' } }); });
  await expect(page.locator('#aloudstate')).toHaveText('On');
  await show(page, 'aloud');
  const hear = page.locator('#alouddoers .step').nth(1);
  await page.locator('#pick-hear').selectOption('16|gemini-transcribe-1');
  await expect(page.locator('#aloudsaid')).toHaveText('Answers are written down by Google now. Try it before readers can use it.');
  expect(await posts(page)).toEqual([{ job: 'hear', provider_id: 16, model: 'gemini-transcribe-1' }]);
  await expect(page.locator('#aloudstate'), 'readers are the test of it').toHaveText('Stopped');
  await expect(page.locator('#aloudnote')).toContainText('“Writes the answer down” tried once');
  await expect(hear.locator('.new')).toContainText('Not tried yet');
  await hear.getByRole('button', { name: 'Try it' }).click();
  await expect(page.locator('#aloudsaid')).toHaveText('That did not work — it wrote nothing down');
  await expect(page.locator('#aloudstate')).toHaveText('Stopped');
  await page.evaluate(() => { const r = refresh; refresh = async () => { window.__now.capabilities.find(c => c.job === 'hear').tested_at = 'x'; await r(); }; });
  await hear.getByRole('button', { name: 'Try it' }).click();
  await expect(page.locator('#aloudsaid')).toHaveText('It wrote down “It means not willing.”.');
  expect(tried).toEqual([{ job: 'hear' }, { job: 'hear' }]);
  await expect(hear.locator('.new')).toBeEmpty();
  await expect(page.locator('#aloudstate')).toHaveText('On');

  /* judging follows Words until it is given to somebody, and can follow it again */
  expect(await chosenIn(page, 'judge')).toBe('Same as Words');
  await expect(page.locator('#alouddoers .step').nth(2).locator('.t')).toHaveText('anthropic · claude-sonnet-5');
  await page.locator('#pick-judge').selectOption('16|gemini-3.5-flash-lite');
  await expect(page.locator('#aloudstate')).toHaveText('Stopped');
  await page.locator('#pick-judge').selectOption('same');
  await expect(page.locator('#aloudstate'), 'it is the words’ again, which were tried').toHaveText('On');
  expect((await posts(page)).slice(1)).toEqual([{ job: 'judge', provider_id: 16, model: 'gemini-3.5-flash-lite' }, { job: 'judge', provider_id: null }]);
});

/* Faults: a model this page has not heard of impossible to choose; one that draws pictures put
   first among those that listen; and the step moved by opening the box, before a name was given. */
test('another model can be named, from the company’s own list or by typing it', async ({ page }) => {
  await videoConsole(page, google());
  await page.evaluate(() => { const was = api; window.__lists = []; api = async (p, o) => { if (p !== '/admin/provider/models') return was(p, o); window.__lists.push(JSON.parse(o.body)); return { models: ['gemini-4-banana', 'gemini-transcribe-2', 'gemini-3.5-flash-lite', 'gemini-3.8-flash-tts'] }; }; });
  await show(page, 'aloud');
  await page.locator('#pick-hear').selectOption('16|?');
  await expect(page.locator('#othernote')).toHaveText('1 model fits this step.');
  expect(await page.evaluate(() => __lists)).toEqual([{ endpoint: GOOGLE.endpoint, adapter: 'google', id: 16 }]);
  await expect(page.locator('#otherlist .r').first()).toHaveAttribute('data-pick', 'gemini-transcribe-2');
  expect(await posts(page), 'moved before a model was named').toEqual([]);
  await page.locator('#otheruse').click();
  await expect(page.locator('#othernote')).toHaveText('Type a name, or choose one.');
  await page.locator('#otherno').click();
  await expect(page.locator('#othername')).toBeHidden();
  await expect(page.locator('#pick-hear'), 'the step was left on a choice nobody made').toHaveValue('4|gpt-transcribe');
  await page.locator('#pick-hear').selectOption('16|?');
  await page.locator('#otherlist [data-pick="gemini-transcribe-2"]').click();
  await page.locator('#otheruse').click();
  await expect.poll(() => posts(page)).toEqual([{ job: 'hear', provider_id: 16, model: 'gemini-transcribe-2' }]);
  await expect(page.locator('#othername')).toBeHidden();
  /* one in use that this page has no name for is offered by its own */
  await page.evaluate(() => { const s = structuredClone(STATE); Object.assign(s.capabilities.find(c => c.job === 'hear'), { provider_id: 16, model: 'gemini-transcribe-2' }); paint(s); });
  expect(await chosenIn(page, 'hear')).toBe('Google · gemini-transcribe-2');
});

/* Fault: a company this page does not know taken to only write, or offered for everything. */
test('another company says what it can do, and is offered for that', async ({ page }) => {
  await videoConsole(page);
  await show(page, 'provs');
  await page.locator('#addprov').click();
  await page.locator('#preset').selectOption('custom');
  await page.locator('#endpoint').fill('https://voices.mine.test/v1/chat/completions');
  await page.locator('[data-can="writes"]').uncheck();
  await page.locator('#saveprov').click();
  await expect(page.locator('#provmsg')).toHaveText('Say at least one thing it can do.');
  await page.locator('[data-can="speaks"]').check();
  await page.locator('[data-can="listens"]').check();
  await page.locator('#saveprov').click();
  await expect.poll(async () => (await posts(page)).length).toBe(1);
  expect((await posts(page))[0].provider).toMatchObject({ adapter: 'openai', endpoint: 'https://voices.mine.test/v1/chat/completions', can: ['speaks', 'listens'] });
  await page.evaluate(() => { const s = structuredClone(STATE); s.providers.push({ id: 20, name: 'Mine', adapter: 'openai', endpoint: 'https://voices.mine.test/v1/chat/completions', model: '', voice_model: '', can: ['speaks', 'listens'], key_last4: 'mine' }); paint(s); });
  for (const [job, can] of [['translate', false], ['speech', true], ['hear', true], ['call_ask', false]])
    expect((await offered(page, job)).some(o => o.startsWith('Mine')), job).toBe(can);
});

/* Fault: the mockup's list opened over the page and could run off a phone. This one opens in
   place: opened at each size, nothing is off the side and no name is cut. */
test('the voice lists open in place and fit a phone, a tablet and a laptop', async ({ page }) => {
  await videoConsole(page, reads());
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const r = await page.evaluate(() => {
      const out = [];
      for (const [row, id] of [['voice', 'elevenvoice'], ['aloud', 'ask-openai']]) {
        openRow(row);
        const el = document.getElementById(id); el.querySelector('.vp-btn').click();
        const tiles = [...el.querySelectorAll('.vp-v')].map(t => t.getBoundingClientRect());
        out.push({ id, open: !el.querySelector('.vp-all').hidden,
          side: document.documentElement.scrollWidth - innerWidth,
          off: tiles.filter(t => t.right > innerWidth || t.left < 0).length,
          cut: [...el.querySelectorAll('.vp-name')].filter(b => b.scrollWidth > b.clientWidth + 1).length });
        el.querySelector('.vp-btn').click();
      }
      return out;
    });
    for (const x of r) {
      expect(x.open, `${x.id} at ${width}px`).toBe(true);
      expect(x.side, `${x.id} at ${width}px runs off the side`).toBeLessThanOrEqual(0);
      expect(x.off, `${x.id} at ${width}px`).toBe(0);
      expect(x.cut, `${x.id} at ${width}px cuts a name`).toBe(0);
    }
  }
});

/* Faults: deleting the voice's provider announced as the end of enrichment, which went on; and
   OpenAI deleted, its dot empty, with no word that the spoken tests go too. */
test('deleting a provider says which of its jobs stop', async ({ page }) => {
  await videoConsole(page, reads());
  await show(page, 'provs');
  /* the cards are given to ElevenLabs and off, so deleting it stops nothing that is on */
  for (const [id, has, hasNot] of [[1, 'Words, Spoken tests and Video call stop', 'Natural voice'], [15, 'Nothing that is on uses ElevenLabs', 'Words'],
                                   [4, 'Spoken tests and Video call stop', 'Words'], [3, 'cannot be recovered', 'Spoken tests']]) {
    const m = await deleting(page, id);
    expect(m, String(id)).toContain(has); expect(m, String(id)).not.toContain(hasNot);
  }
});

/* Faults: the voice moved and left to be found silent; a dot already filled saying the same. */
test('moving the voice says it has to be tested', async ({ page }) => {
  await videoConsole(page, eleven());
  await show(page, 'voice');
  await page.evaluate(() => { const s = structuredClone(STATE); Object.assign(s.capabilities[1], { provider_id: 15, model: 'eleven_v4' }); s.config.tts_tested_at = null; refresh = async () => paint(s); });
  await page.locator('#pick-speech').selectOption('15|eleven_v4');
  await expect(page.locator('#ttsnote')).toHaveText('The cards are read by ElevenLabs now. Try it, then turn it on.');
  expect((await posts(page)).at(-1)).toEqual({ job: 'speech', provider_id: 15, model: 'eleven_v4' });
  await page.evaluate(() => { const s = structuredClone(STATE); Object.assign(s.capabilities[1], { provider_id: 4, model: '' }); s.config.tts_tested_at = 'x'; refresh = async () => paint(s); });
  await page.locator('#pick-speech').selectOption('4|gpt-realtime-2.1-mini');
  await expect(page.locator('#ttsnote')).toHaveText('The cards are read by OpenAI now.');
});

/* Fault: a company and its model in one control, or a voice under it, off the side of a phone or cut. */
test('every step’s choice fits a phone, a tablet and a laptop', async ({ page }) => {
  await videoConsole(page, reads(google()));
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    /* each measured in the row it is in, open, since a closed row has no width to measure */
    const r = await page.evaluate(() => {
      /* a select's longest option against its width; a voice list opened, each name against its box */
      const cuts = id => { const s = document.getElementById(id);
        if (s.vp) { s.querySelector('.vp-btn').click(); const cut = [...s.querySelectorAll('.vp-name, .vp-btn')].some(b => b.scrollWidth > b.clientWidth + 1); s.querySelector('.vp-btn').click(); return cut; }
        const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(s).font;
        return Math.max(...[...s.options].map(o => c.measureText(o.text).width)) > s.clientWidth - 34; };
      const cut = [], side = [];
      for (const [row, id] of [['words', 'pick-translate'], ['voice', 'elevenvoice'], ['voice', 'pick-speech'], ['aloud', 'ask-openai'], ['aloud', 'pick-ask'], ['aloud', 'pick-hear'], ['aloud', 'pick-judge'],
                               ['video', 'pick-call_ask'], ['video', 'pick-call_hear'], ['video', 'pick-call_judge']]) {
        openRow(row);
        if (cuts(id)) cut.push(id);
        side.push(document.documentElement.scrollWidth - innerWidth);
      }
      return { cut, side: Math.max(...side) };
    });
    expect(r.cut, `${width}px`).toEqual([]);
    expect(r.side, `${width}px`).toBeLessThanOrEqual(0);
  }
});

/* Faults: eight faces left with one alone on a line; the row or its panel off the side. */
test('the video call fits a phone, a tablet and a laptop', async ({ page }) => {
  await videoConsole(page, both());
  await show(page, 'video');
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
    manners: [...document.querySelectorAll('#aloudmanner [data-manner]')].map(o => o.dataset.manner) }));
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
  /* The models the gateway fixes, named on this page under Who does it. A page naming a model
     the call no longer uses is worse than one naming none. */
  const fixed = await page.evaluate(() => FIXED), speak = f => readFileSync(fileURLToPath(new URL('../supabase/functions/speak/' + f, import.meta.url)), 'utf8');
  expect(fixed.anamFace).toBe(/AVATAR_MODEL = '([^']+)'/.exec(speak('anam.ts'))[1]);
  expect(speak('anam.ts'), 'Anam runs another brain now').toMatch(new RegExp('// ' + fixed.anamMind + ', run'));
  expect(fixed.tavusMind).toBe(/llm: \{ model: '([^']+)'/.exec(speak('tavus.ts'))[1]);
  expect(fixed.tavusTurn).toBe(/turn_detection_model: '([^']+)'/.exec(speak('tavus.ts'))[1]);
});

/* ---- kept as typed ----
   Faults, both found on the page as it was in December 2026: every repaint wrote the saved
   values back over every box, so a limit, the instructions or the voice's directions typed and
   not yet saved were lost to any other press — choosing a manner was enough; and Save settings
   said it had saved and had not saved the instructions, which had their own button. */
test('what is typed survives another choice, and each group saves only itself', async ({ page }) => {
  await videoConsole(page);
  await show(page, 'words');
  await page.locator('#peruser').fill('777');
  await page.locator('#tplshow').click();
  await page.locator('#template').fill('changed instructions');
  await expect(page.locator('#textby'), 'the closed row does not say there is something to save').toHaveText('Not saved yet');
  await expect(page.locator('#keep-limits')).toContainText('Not saved yet');
  await show(page, 'aloud');
  await page.locator('#aloudmanner [data-manner="strict"]').click();
  await expect(page.locator('#aloudby')).toContainText('Strict manner');
  await show(page, 'words');
  await expect(page.locator('#peruser'), 'a limit typed and not saved was lost to the manner').toHaveValue('777');
  await expect(page.locator('#template'), 'the instructions typed were lost to the manner').toHaveValue('changed instructions');

  /* Save sends its own boxes and nothing else, and a box the gateway refuses is said beside it */
  await page.locator('#perrun').fill('0');
  await page.locator('#keep-limits button', { hasText: 'Save' }).click();
  await expect(page.locator('#keep-limits')).toContainText('one press of Enrich at least 1');
  await page.locator('#perrun').fill('70');
  await page.locator('#keep-limits button', { hasText: 'Save' }).click();
  await expect(page.locator('#keep-limits')).toHaveText(/Saved/);
  expect((await posts(page)).at(-1)).toEqual({ config: { monthly_per_user: 777, max_per_run: 70, app_budget: 8000 } });
  await expect(page.locator('#template'), 'saving the limits took the instructions with it').toHaveValue('changed instructions');
  await expect(page.locator('#textby')).toHaveText('Not saved yet');

  /* Undo puts back what is kept */
  await page.locator('#tplundo').click();
  await expect(page.locator('#template')).toHaveValue('x');
  await expect(page.locator('#textby')).toHaveText('anthropic · claude-sonnet-5');
  await page.locator('#tokens').fill('9000');
  await page.locator('#keep-fine button', { hasText: 'Undo' }).click();
  await expect(page.locator('#tokens')).toHaveValue('4000');
  await expect(page.locator('#keep-fine')).toBeHidden();
  /* a blank temperature is sent as none, not as 0, which some models refuse */
  await page.locator('#temp').fill('');
  await page.locator('#keep-fine button', { hasText: 'Save' }).click();
  await expect.poll(async () => (await posts(page)).at(-1)).toEqual({ config: { max_tokens: 4000, batch_size: 20, temperature: null } });
});

/* Fault: how many words a spoken test asks was fixed at eight in the booklet and the gateway, and
   could not be set here (December 2026). It is on the tests' own row now, shows its value with the
   row closed, says what it means for the answers a day as it is typed, refuses what the squares at
   the top of a test cannot hold, and saves only itself. */
test('the spoken test\'s length is on its row, says what it means, and saves only itself', async ({ page }) => {
  await videoConsole(page);                       // no aloud_words: before aloud-words.sql
  await expect(page.locator('#aloudby'), 'the length is not said with the row closed').toContainText('· 8 words');
  await show(page, 'aloud');
  await expect(page.locator('#aloudwords')).toHaveValue('8');
  await expect(page.locator('#lengthnote')).toContainText('Each reader can answer 160 times a day');
  await page.locator('#aloudwords').fill('5');
  await expect(page.locator('#lengthnote')).toContainText('Each reader can answer 100 times a day');
  await expect(page.locator('#aloudby')).toHaveText('Not saved yet');
  await page.locator('#aloudwords').fill('13');
  await expect(page.locator('#lengthnote')).toContainText('A whole number from 1 to 12');
  await page.locator('#keep-length button', { hasText: 'Save' }).click();
  await expect(page.locator('#keep-length')).toContainText('Not saved.');
  await expect(page.locator('#keep-length'), 'the reason is said twice').not.toContainText('1 to 12');
  expect(await posts(page), 'a length the test cannot show was sent').toEqual([]);
  await page.locator('#aloudwords').fill('5');
  await page.locator('#keep-length button', { hasText: 'Save' }).click();
  await expect(page.locator('#keep-length')).toHaveText(/Saved/);
  expect(await posts(page)).toEqual([{ config: { aloud_words: 5 } }]);
  await expect(page.locator('#aloudby')).toContainText('· 5 words');
  /* Undo puts back what is kept, and the note with it */
  await page.locator('#aloudwords').fill('11');
  await page.locator('#keep-length button', { hasText: 'Undo' }).click();
  await expect(page.locator('#aloudwords')).toHaveValue('5');
  await expect(page.locator('#lengthnote')).toContainText('Each reader can answer 100 times a day');
});

/* Who does it: every step named with its company and model, including the ones the gateway fixes,
   and the key a step is missing said in the step. Fault: the rows said a feature was on and not
   who ran it, so which model a spoken test or a video call used could not be found on the page. */
test('who does it names the company and model of every step', async ({ page }) => {
  await videoConsole(page, both());
  await show(page, 'aloud');
  const said = () => page.evaluate(() => ['ask', 'hear', 'judge', 'call_ask', 'call_hear', 'call_judge'].map(j => { const l = PICK[j].closest('.step');
    return [l.querySelector('.what').textContent, PICK[j].selectedOptions[0].textContent, l.querySelector('.t').textContent]; }));
  await show(page, 'video');
  expect(await said()).toEqual([
    ['Says the question', 'Same as Natural voice', 'OpenAI · Realtime 2.1 mini'],
    ['Writes the answer down', 'OpenAI · GPT Transcribe', ''],
    ['Judges the answer', 'Same as Words', 'anthropic · claude-sonnet-5'],
    ['Says the lines', 'OpenAI · Realtime 2.1 mini', ''],
    ['Writes the answer down', 'Same as Spoken tests', 'OpenAI · GPT Transcribe'],
    ['Judges the answer', 'Same as Words', 'anthropic · claude-sonnet-5']]);
  await page.locator('[data-by="anam"]').click();
  await expect(page.locator('#videodoers .step')).toHaveText([/Draws the face.*Anam · cara-4\.1-express/, /Listens, thinks, marks and speaks.*GPT-6 Luna/]);
  await page.locator('[data-by="tavus"]').click();
  await expect(page.locator('#videodoers .step')).toHaveText([/in the face’s own voice/, /tavus-gemma/, /sparrow-2/]);
  /* a key gone is said where it stops things, with the way to put it back */
  await page.evaluate(() => { const s = structuredClone(STATE); s.keys = s.keys.filter(k => k.provider_id !== 13); paint(s); });
  await expect(page.locator('#videodoers .step').first()).toContainText('Tavus has no key.');
  await page.locator('#videodoers .step').first().getByRole('button', { name: 'Add the key' }).click();
  await expect(page.locator('#editor')).toBeVisible();
  await expect(page.locator('#apikey')).toBeFocused();
  await expect(page.locator('#rb-provs')).toBeVisible();
});

/* ---- problems ----
   Faults: one bad evening filled the list with the same line fifty times, in a box that
   scrolled inside the page; and each line was the provider's own words, which say what went
   wrong to whoever wrote the provider. */
test('problems are grouped by kind, said plainly, and more are shown on request', async ({ page }) => {
  await console_(page);
  const now = Date.now(), at = h => new Date(now - h * 36e5).toISOString();
  const errs = [
    ...Array.from({ length: 23 }, (_, i) => ({ at: at(2 + i), source: 'enrichment', detail: 'claude-sonnet-5 · 20 words', message: i % 2 ? 'Anthropic 529: overloaded' : '{"type":"overloaded_error"}' })),
    ...[5, 6, 7].map(h => ({ at: at(h + 0.5), source: 'voice', detail: 'cedar · 41 chars', message: 'OpenAI 429: Rate limit reached' })),
    ...['socket hang up', 'The operation was aborted due to timeout', 'OpenAI 401: Incorrect API key provided', 'Your credit balance is too low', 'Unexpected token < in JSON',
        'The model `x` does not exist'].map((message, i) => ({ at: at(100 + i), source: 'enrichment', detail: 'claude-sonnet-5 · 8 words', message })),
    { at: at(31 * 24), source: 'enrichment', detail: 'claude-sonnet-5 · 8 words', message: 'older than the month' },
  ];
  await page.evaluate(e => { ERRS = e; paintErrors(); openRow('errs'); }, errs);
  await expect(page.locator('#errsum'), 'the closed row').toHaveText('32 in the last 30 days');
  const kinds = page.locator('#errlist .p');
  await expect(kinds, 'shows more than five, or a box that scrolls').toHaveCount(5);
  await expect(page.locator('#errnote')).toHaveText('8 kinds, newest first.');
  await expect(kinds.first()).toContainText('claude-sonnet-5 was too busy to answer. A list was not written.');
  await expect(kinds.first(), 'the same failure is a line each time').toContainText('23 times');
  await expect(kinds.nth(1)).toContainText('The voice turned it away: too many at once. A card was read in the device’s own voice.');
  await expect(page.locator('#errlist'), 'older than 30 days is shown').not.toContainText('older than the month');
  expect(await page.locator('#rb-errs').evaluate(b => [...b.querySelectorAll('*')].filter(n => /auto|scroll/.test(getComputedStyle(n).overflowY)).map(n => n.id || n.className)), 'a box scrolls inside the page').toEqual([]);

  await page.locator('#errmore').click();
  await expect(kinds).toHaveCount(8);
  await expect(page.locator('#errmore')).toBeHidden();
  /* a failure no pattern fits keeps its own words */
  await expect(page.locator('#errlist')).toContainText('socket hang up');
  /* the provider's own words are kept behind When, for whoever has to fix it */
  await kinds.first().getByRole('button', { name: 'When' }).click();
  await expect(kinds.first().locator('.times')).toContainText('overloaded');

  await page.locator('#err-voice').click();
  await expect(kinds).toHaveCount(1);
  await expect(page.locator('#err-voice')).toHaveAttribute('aria-checked', 'true');
  await page.evaluate(() => { ERRS = []; paintErrors(); });
  await expect(page.locator('#errlist')).toHaveText('Nothing of this kind has failed in the last 30 days.');
});
