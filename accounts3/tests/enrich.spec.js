// @ts-check
/* One press on Enrich: the list sent once, a wait that can be seen, and one word left out of what
 * comes back (December 2026). The gateway's reply is lent through testEnrich, and comes when the
 * test says. Each case names the fault it stands for. */
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 812 };
const WORDS = ['omnipotent', 'dossier', 'kickback', 'tender', 'tribunal', 'bear the countenance'];
test.beforeEach(async ({ page }) => { page.__errors = []; page.on('pageerror', e => page.__errors.push(String(e))); });
test.afterEach(async ({ page }) => { expect(page.__errors.filter(e => !/supabase/i.test(e)), 'the page threw').toEqual([]); });

const card = (w, f = 1) => ({ w, f, p: 'noun', d: 'The meaning of ' + w + ', said shortly.', e: 'A sentence with *' + w + '* in it.', a: 'مجموعة وثائق عن شخص', n: null });
async function add(page, { size = PHONE, words = WORDS, auto = false } = {}) {
  await page.setViewportSize(size);
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
  await page.evaluate(auto => {
    window.__sent = [];
    /* A long list goes in groups, each asked for by itself. __ok answers every group waiting,
       each with its own words out of the reply; __one answers or fails the k-th group sent. */
    let waiting = [];
    const all = f => { const w = waiting; waiting = []; w.forEach(f); };
    testEnrich = items => new Promise((ok, no) => { window.__sent.push(items); waiting.push({ items, ok, no }); (window.__all ||= []).push({ items, ok, no }); });
    window.__ok = body => all((g, k, w) => {
      let cards; try { cards = JSON.parse(body.text); } catch (e) {}
      if (w.length === 1 || !Array.isArray(cards)) return g.ok(body);
      g.ok({ text: JSON.stringify(cards.filter(c => g.items.includes(c.w))) });
    });
    window.__no = e => all(g => g.no(e));
    GATEWAY = { enabled: true, auto_merge: auto, quota_used: 0, quota_limit: 500, resets: '1 January' };
    gatewayShow(); go('add');
  }, auto);
  await page.locator('#raw').fill(words.join('\n'));
}
const press = page => page.locator('#enrich').click();
const answer = (page, cards = WORDS.map(w => card(w))) => page.evaluate(c => window.__ok({ text: JSON.stringify(c) }), cards);
const sent = page => page.evaluate(() => window.__sent);
const out = (page, w) => page.getByRole('button', { name: 'Leave out ' + w, exact: true });
const back = (page, w) => page.getByRole('button', { name: 'Put back ' + w, exact: true });
const head = page => page.locator('#preview .pv-head').first();
const inBook = (page, w) => page.evaluate(w => W.some(x => x.w === w), w);
const onList = page => page.locator('.pv-row:visible .pv-w').allTextContents();

/* Fault, met by the administrator: fifteen words sent four times and charged as sixty. The button
   came back to life in the middle of the wait, because the settings were read again on returning to
   the window, or a key was typed; and the second answer threw away the list being read. */
test('a list is sent once', async ({ page }) => {
  await add(page);
  await expect(page.locator('#enrich')).toHaveText('Enrich 6 words');
  await page.evaluate(() => { const b = document.getElementById('enrich'); b.click(); b.click(); });
  await expect(page.locator('#enrich')).toBeHidden();
  await page.evaluate(() => gatewayShow());
  await expect(page.locator('#enrich'), 'back after the settings were read').toBeHidden();
  await page.locator('#raw').press('End');
  await page.locator('#raw').pressSequentially(' x');
  await expect(page.locator('#enrich'), 'back after a key').toBeHidden();
  await page.evaluate(() => document.getElementById('enrich').click());
  const once = [WORDS.slice(0, 2), WORDS.slice(2, 4), [WORDS[4]], [WORDS[5]]];
  expect(await sent(page)).toEqual(once);
  await page.locator('#raw').fill('parapet');
  await answer(page);
  await expect(page.locator('#keep')).toHaveText('Keep these 6 words');
  await expect(page.locator('#enrich'), 'offered over a list still to be read').toBeHidden();
  await page.evaluate(() => { gatewayShow(); document.getElementById('enrich').click(); });
  await expect(page.locator('#enrich')).toBeHidden();
  expect(await sent(page)).toEqual(once);
  expect(await page.evaluate(() => GATEWAY.quota_used), 'charged for what was typed, not what was sent').toBe(6);
});

/* Faults: 45 seconds with nothing on the screen but a faded button; Keep offered over nothing; and
   the sentence about it, and the one after Keep, written in a part of the page that is hidden. */
/* On a phone held sideways the wait opens below the screen, unless the page goes to it. */
for (const size of [{ width: 667, height: 375 }, PHONE, { width: 768, height: 1024 }, { width: 1280, height: 800 }])
  test(`the wait can be seen, and so can what came of it, at ${size.width}`, async ({ page }) => {
    await add(page, { size });
    /* pressed where a reader finds it, just above the bar; the harness would move the page first */
    await page.evaluate(() => {
      const b = document.getElementById('enrich');
      window.scrollTo(0, 0); window.scrollBy(0, Math.max(0, b.getBoundingClientRect().bottom - innerHeight + 75));
      b.click();
    });
    const wait = page.locator('.wt');
    await expect(wait).toContainText('Writing your 6 words');
    await expect(wait).toContainText('This usually takes about 40 seconds');
    const clear = async l => {
      await expect(l).toBeInViewport({ ratio: 1 });
      await expect.poll(() => l.evaluate(n => { const r = n.getBoundingClientRect(), t = document.elementFromPoint(r.left + 4, r.bottom - 4); return n === t || n.contains(t); }), { message: 'behind something' }).toBe(true);
    };
    await clear(wait);
    await expect(page.locator('.pv-row.coming .pv-w')).toHaveText(WORDS);
    await expect(page.locator('#keep')).toBeHidden();
    await answer(page);
    await expect(wait).toHaveCount(0);
    await expect(page.locator('.pv-row.coming')).toHaveCount(0);
    await expect(page.locator('#keep')).toBeVisible();
    await page.locator('#keep').click();
    await expect(page.locator('#mergemsg')).toContainText('Merged 6 words.');
    await clear(page.locator('#mergemsg'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

/* Fault: a promise of so many seconds left standing long after they have passed. */
test('a wait that runs over says so', async ({ page }) => {
  await page.clock.install();
  await add(page, { words: ['dossier'] });
  await press(page);
  await expect(page.locator('.wt')).toContainText('Writing your word');
  await expect(page.locator('.wt')).toContainText('about 15 seconds');
  await page.clock.fastForward(22000);
  await expect(page.locator('.wt')).toContainText('Taking longer than usual');
  expect(await page.evaluate(() => [1, 3, 5, 15, 40].map(usualWait))).toEqual([15, 25, 40, 70, 165]);
});

/* Faults: a wait that goes on after the answer has failed; the reason said off the screen; and a
   reply that could not be read lost. */
test('what goes wrong ends the wait and is said in sight', async ({ page }) => {
  await add(page);
  await press(page);
  await page.evaluate(() => window.__no(Object.assign(new Error('x'), { soft: 'The gateway is off.' })));
  const msg = page.locator('#mergemsg');
  await expect(msg).toContainText('The gateway is off. The prompt above still works');
  await expect(msg).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#s2b')).toBeHidden();
  await expect(page.locator('#prompt'), 'no prompt to carry by hand').toContainText('omnipotent');
  expect(await page.evaluate(() => SENT)).toBe(null);

  await page.evaluate(() => gatewayShow());
  await press(page);
  await page.evaluate(() => window.__ok({ text: 'I am sorry, I cannot.' }));
  await expect(msg).toContainText('The reply is in the box in Step 3.');
  await expect(msg).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#incoming')).toHaveValue(Array(4).fill('I am sorry, I cannot.').join('\n'));       // every group's reply, none lost
  await expect(page.locator('#s2b')).toBeHidden();
});

/* Fault: a request of eleven words cut off by the gateway after 119 seconds, and all eleven lost.
   Also: a crowd of requests at once, which a provider's rate limit refuses; and words out of the
   order they were typed in, because a later group answered first. */
const MANY = Array.from({ length: 23 }, (_, k) => 'zword' + String.fromCharCode(97 + k));
const one = (page, k, soft) => page.evaluate(([k, soft, make]) => {
  const g = window.__all[k];
  if (soft) return g.no(Object.assign(new Error('x'), { soft }));
  g.ok({ text: JSON.stringify(g.items.map(w => ({ ...make, w, d: 'The meaning of ' + w + ', said shortly.' }))) });
}, [k, soft, card('x')]);
test('a long list goes in groups of at most five, four at a time, and comes back in order', async ({ page }) => {
  await add(page, { words: MANY });
  await press(page);
  await expect.poll(async () => (await sent(page)).length).toBe(4);
  expect((await sent(page)).map(g => g.length)).toEqual([5, 5, 5, 4]);
  await one(page, 3);
  await expect.poll(async () => (await sent(page)).length, 'the last group never went').toBe(5);
  expect((await sent(page)).flat()).toEqual(MANY);
  await expect(page.locator('#keep'), 'offered before all of it came').toBeHidden();
  for (const k of [4, 2, 0, 1]) await one(page, k);
  await expect(page.locator('#keep')).toHaveText('Keep these 23 words');
  expect(await page.evaluate(() => PENDING.arr.map(x => x.w))).toEqual(MANY);
});

/* Faults: words already paid for thrown away because another group failed; the ones that did not
   come back not named, gone from the box, or charged for. */
for (const auto of [false, true])
  test(`what came back is kept when one group fails${auto ? ', when words go in by themselves' : ''}`, async ({ page }) => {
    const words = MANY.slice(0, 7), lost = words.slice(4, 6);
    await add(page, { words, auto });
    await press(page);
    for (const k of [0, 1, 3]) await one(page, k);
    await one(page, 2, 'The model is busy.');
    const said = `2 words did not come back: ${lost.join(', ')}. Still in your list, to ask for again.`;
    if (!auto) {
      await expect(page.locator('#keep')).toHaveText('Keep these 5 words');
      await expect(page.locator('#previewmsg')).toHaveText(said);
      await page.locator('#keep').click();
    } else await expect(page.locator('#mergemsg')).toContainText(said);
    await expect(page.locator('#mergemsg')).toContainText('Merged 5 words.');
    await expect(page.locator('#raw')).toHaveValue(lost.join('\n'));
    await expect(page.locator('#enrich')).toHaveText('Enrich 2 words');
    expect(await page.evaluate(() => GATEWAY.quota_used)).toBe(5);
  });

/* Fault, met by the administrator: three words written one after another in one request, 41 and 53
   seconds, while three more could have been under way. */
test('a short list is spread over four requests', async ({ page }) => {
  await add(page, { words: MANY.slice(0, 3) });
  await press(page);
  await expect.poll(() => sent(page)).toEqual(MANY.slice(0, 3).map(w => [w]));
  const sizes = await page.evaluate(m => [1, 4, 5, 7, 20, 21].map(n => wordGroups(m.slice(0, n)).map(g => g.length)), Array.from({ length: 21 }, (_, k) => 'w' + k));
  expect(sizes).toEqual([[1], [1, 1, 1, 1], [2, 1, 1, 1], [2, 2, 2, 1], [5, 5, 5, 5], [5, 4, 4, 4, 4]]);
});

/* Fault: drawings turned off in the console, and Copy prompt still asking for them, so that the
   reader waits for a drawing nobody wanted. An answer from a gateway that does not say is On. */
test('Copy prompt asks for no drawing once drawings are off', async ({ page }) => {
  await page.goto('/index.local.html');
  const [now, on, off] = await page.evaluate(() => [undefined, true, false].map(d => { FIELDS = FIELDS.length ? FIELDS : [{ id: 1, name: 'A', note: 'b' }]; GATEWAY = { drawings: d }; return promptText(); }));
  expect(now).toContain('"s" = a drawing');
  expect(on).toBe(now);
  expect(off).not.toMatch(/"s"|"q"|svg|draw/i);
  expect(off).toContain('"a" = Modern Standard Arabic');
  /* and a prompt already on the page is written again when the answer comes */
  const shown = await page.evaluate(() => { fresh = ['tribunal']; GATEWAY = { enabled: false }; buildPrompt(); const was = document.getElementById('prompt').textContent;
    GATEWAY = { enabled: false, drawings: false }; gatewayShow(); return [was, document.getElementById('prompt').textContent]; });
  expect(shown[0]).toContain('"s" = a drawing');
  expect(shown[1]).not.toMatch(/"s"|svg/);
  expect(shown[1]).toContain('- tribunal');
});

/* Faults: a gateway run in Mumbai for a database in Stockholm, which put 4 to 10 seconds on every
   request; no words at all while Frankfurt is down; and words sent, and charged for, twice
   because an answer was lost on its way back. */
test('the gateway is asked for in Frankfurt, and left only when Frankfurt is down', async ({ page }) => {
  await page.goto('/index.local.html');
  const go = (first, probe) => page.evaluate(async ([first, probe]) => {
    const real = window.fetch, went = [];
    window.fetch = async (url, o) => {
      const far = !String(url).includes('forceFunctionRegion=eu-central-1'), me = String(url).includes('/me');
      /* unsigned, Supabase's door answers 401 for a gateway that is not running */
      if (me && !(o.headers || {}).Authorization) return new Response('{}', { status: 401 });
      went.push((far ? 'nearest' : 'frankfurt') + (me ? ' /me' : ' /run ' + o.body));
      const s = far ? 200 : me ? probe : first;
      if (!s) throw new TypeError('Failed to fetch');
      return new Response('{}', { status: s });
    };
    try { return { went, got: await toGateway('/run', { method: 'POST', body: 'x', headers: { Authorization: 'Bearer t' } }).then(r => r.status, e => e.message) }; }
    finally { window.fetch = real; }
  }, [first, probe]);
  const F = 'frankfurt /run x', ME = 'frankfurt /me', N = 'nearest /run x';
  expect(await go(200, 200)).toEqual({ went: [F], got: 200 });
  expect(await go(502, 200), 'an answer, if a bad one').toEqual({ went: [F], got: 502 });
  expect(await go(0, 0), 'down').toEqual({ went: [F, ME, N], got: 200 });
  expect(await go(503, 503), 'down, and saying so').toEqual({ went: [F, ME, N], got: 200 });
  expect(await go(0, 200), 'an answer lost, and the words sent twice').toEqual({ went: [F, ME], got: 'Failed to fetch' });
  expect(await go(503, 200), 'the gateway\'s own refusal').toEqual({ went: [F, ME], got: 503 });
  /* and nothing goes round it */
  const of = f => readFileSync(f, 'utf8').replaceAll('\r\n', '\n'), body = s => s.match(/async function toGateway[\s\S]*?\n}\n/)[0];
  const [book, console_] = [of('index.html'), of('admin.html')];
  expect(body(console_), 'the console has its own way').toBe(body(book));
  for (const s of [book, console_]) expect(s.replace(body(s), '').match(/fetch\((FN|FN_BASE|FN_SPK|SPEAK|WIPE)\b.*/g)).toBe(null);
  /* the voice goes to its own gateway, and a question already in the address is kept */
  expect(await page.evaluate(async () => {
    const real = window.fetch, went = []; window.fetch = async url => { went.push(String(url)); return new Response('{}'); };
    try { await toGateway('/aloud/line', { headers: {} }, 'S'); await toGateway('/e?a=1', { headers: {} }, 'S'); return went; } finally { window.fetch = real; }
  })).toEqual(['S/aloud/line?forceFunctionRegion=eu-central-1', 'S/e?a=1&forceFunctionRegion=eu-central-1']);
});

/* ---------- linked by itself to the word it is closest to ----------
   "squabble" came back unfiled and alone, to a reader who had "quarrel". The gateway's answer is
   lent through testNear. The words held go in the booklet first. */
async function near(page, held, says, opts) {
  await add(page, { words: ['squabble', 'heron'], ...opts });
  return page.evaluate(async ([held, says, sounds]) => {
    const f = FIELDS.slice(0, 2).map(x => x.id);
    await mergeArray(held.map(x => ({ ...x, f: x.f == null ? null : f[x.f] })));
    window.__near = [];
    testNear = async body => { window.__near.push(body); if (says === 'fail') throw new Error('down'); if (says === 'never') return new Promise(() => {}); return { near: says, sounds }; };
    return f;
  }, [held, says, (opts || {}).sounds]);
}
const linkedTo = page => page.locator('.pv-near').allTextContents();
const links = page => page.evaluate(() => linkAll().map(l => [l.a, l.b, l.kind]));
const fieldOf = (page, w) => page.evaluate(w => W.find(x => x.w === w).f, w);

/* Faults: the link never made; made before Keep, or on a word left out; the field left empty when
   the close word has one; a word linked to more than one; and the booklet's words not sent, so
   that there is nothing to find. */
for (const auto of [false, true])
  test(`a new word is linked to its closest and filed with it${auto ? ', when words go in by themselves' : ''}`, async ({ page }) => {
    const f = await near(page, [card('quarrel', 1), card('dispute', 0)], [{ w: 'squabble', to: 'quarrel' }, { w: 'squabble', to: 'dispute' }], { auto });
    await press(page);
    await answer(page, [card('squabble', null), card('heron', null)]);
    if (!auto) {
      await expect(page.locator('.pv-near')).toHaveCount(1);
      expect(await linkedTo(page)).toEqual(['Linked to quarrel']);
      expect(await page.locator('.pv-near button').count(), 'nothing to press').toBe(0);
      expect(await links(page), 'before Keep').toEqual([]);
      await page.locator('#keep').click();
    }
    await expect.poll(() => links(page)).toEqual([['quarrel', 'squabble', 'means']]);
    expect([await fieldOf(page, 'squabble'), await fieldOf(page, 'heron')]).toEqual([f[1], null]);
    await expect(page.locator('.card[data-w="squabble"] .lk-n')).toHaveText('1');
    await expect(page.locator('.card[data-w="quarrel"] .lk-n')).toHaveText('1');
    const [body] = await page.evaluate(() => window.__near);
    expect(body.words).toEqual(['squabble', 'heron']);
    expect(body.held.flatMap(h => h.words)).toEqual(expect.arrayContaining(['quarrel', 'dispute']));
    expect(await page.evaluate(() => GATEWAY.quota_used), 'charged for what was not asked for').toBe(2);
  });

/* Fault: a field that was chosen, by the model or by hand, written over with the close word's. */
test('a field already chosen stands', async ({ page }) => {
  const f = await near(page, [card('quarrel', 1)], [{ w: 'squabble', to: 'quarrel' }, { w: 'heron', to: 'quarrel' }], { size: { width: 1280, height: 900 } });
  await press(page);
  await answer(page, [card('squabble', f[0]), card('heron', null)]);
  await page.getByRole('button', { name: /^heron: .*Change the field/ }).click();
  await page.locator('[data-file=""]').click();
  await page.locator('#keep').click();
  await expect.poll(async () => (await links(page)).length).toBe(2);
  expect([await fieldOf(page, 'squabble'), await fieldOf(page, 'heron')]).toEqual([f[0], null]);
});

/* ---------- and to the one it could be mistaken for by ear ----------
   Linked by itself only where that is sure, because comparing sounds puts "insolent" beside
   "inherent". Faults: one that is not sure linked without a press, or not linked with one; Undo
   that does not; an offer that looks like a link already made; the same icon on both kinds, which
   the reader had to read to tell apart; a sound-alike filing the word; and the two kinds
   mixed up, which would put "tenacity" in the Sounds alike practice. */
test('a sound-alike is linked when it is sure, and offered when it is not', async ({ page }) => {
  await near(page, ['nuance', 'opulence', 'severe', 'tenacity'].map(w => card(w, 1)), [{ w: 'persevere', to: 'tenacity' }], { words: ['nuisance', 'populace', 'persevere'],
    sounds: [{ w: 'nuisance', to: 'nuance', sure: true }, { w: 'populace', to: 'opulence', sure: false }, { w: 'persevere', to: 'severe', sure: true }] });
  await press(page);
  await answer(page, ['nuisance', 'populace', 'persevere'].map(w => card(w, null)));
  await expect(page.locator('.pv-near')).toHaveCount(4);
  const says = () => page.locator('.pv-near').evaluateAll(ns => ns.map(n => n.textContent));
  expect(await says()).toEqual(['Sounds like nuance', 'Sounds like opulenceLink', 'Linked to tenacity', 'Sounds like severe']);
  const icons = () => page.locator('.pv-near svg').evaluateAll(ns => ns.map(n => n.innerHTML + getComputedStyle(n).stroke));
  const [sure, offer, means, severe] = await icons();
  expect(severe).toBe(sure);
  expect(means.split('>')[0], 'one icon for both kinds').not.toBe(sure.split('>')[0]);
  expect(offer, 'an offer looks made').not.toBe(sure);
  const link = page.getByRole('button', { name: 'Link to opulence' }), undo = page.getByRole('button', { name: 'Undo the link to opulence' });
  await link.click();
  await expect(undo).toBeFocused();
  expect((await says())[1]).toBe('Sounds like opulenceUndo');
  expect((await icons())[1], 'a link made looks like an offer').toBe(sure);
  await undo.click();
  expect((await says())[1]).toBe('Sounds like opulenceLink');
  await link.click();
  await page.locator('#keep').click();
  await expect.poll(() => links(page)).toEqual([['nuance', 'nuisance', 'sounds'], ['opulence', 'populace', 'sounds'], ['persevere', 'tenacity', 'means'], ['persevere', 'severe', 'sounds']]);
  expect(await fieldOf(page, 'nuisance'), 'filed by its sound').toBe(null);
});
for (const auto of [false, true])
  test(`an offer not taken is not a link${auto ? ', when words go in by themselves' : ''}`, async ({ page }) => {
    await near(page, [card('nuance', 1), card('opulence', 1)], [], { auto, words: ['nuisance', 'populace'],
      sounds: [{ w: 'nuisance', to: 'nuance', sure: true }, { w: 'populace', to: 'opulence', sure: false }] });
    await press(page);
    await answer(page, [card('nuisance'), card('populace')]);
    if (!auto) await page.locator('#keep').click();
    await expect.poll(() => links(page)).toEqual([['nuance', 'nuisance', 'sounds']]);
  });

/* Faults: a word left out linked all the same; a word typed wrong losing its link when it comes
   back put right; and one put right into a word already here, linked to another by itself. */
test('a link goes with its word, however it was typed', async ({ page }) => {
  await near(page, [card('quarrel', 1), card('dispute', 1)],
    [{ w: 'squable', to: 'quarrel' }, { w: 'heron', to: 'quarrel' }, { w: 'disputte', to: 'quarrel' }], { words: ['squable', 'heron', 'disputte'] });
  await press(page);
  await page.evaluate(cs => { window.__all.forEach((g, k) => g.ok({ text: JSON.stringify([cs[k]]) })); },
    [{ ...card('squabble', null), x: 'squable' }, card('heron', null), { ...card('dispute', null), x: 'disputte' }]);
  await expect(page.locator('.pv-near')).toHaveCount(2);
  await out(page, 'heron').click();
  await page.locator('#keep').click();
  await expect.poll(() => links(page)).toEqual([['quarrel', 'squabble', 'means']]);
});

/* Faults: a link the reader took off put back when the word is written again; and a word that is
   not in the booklet, or is the word itself, linked to. */
test('a word written again keeps the links it has, and only words that are here are linked to', async ({ page }) => {
  await near(page, [card('quarrel', 1), card('heron', 0)],
    [{ w: 'heron', to: 'quarrel' }, { w: 'squabble', to: 'altercation' }]);
  /* as if asked for again from the card; the box would call it already here */
  await page.evaluate(() => { fresh = ['squabble', 'heron']; });
  await press(page);
  await answer(page, [card('squabble', null), card('heron', null)]);
  await expect(page.locator('#keep')).toBeVisible();
  expect(await linkedTo(page)).toEqual([]);
  expect((await page.evaluate(() => window.__near))[0].words).toEqual(['squabble']);
});

/* Fault: the words, paid for, lost or held up because the link could not be found. */
for (const how of ['fail', 'never'])
  test(`words come without a link when it ${how === 'fail' ? 'fails' : 'does not answer'}`, async ({ page }) => {
    await near(page, [card('quarrel', 1)], how);
    await press(page);
    await answer(page, [card('squabble'), card('heron')]);
    await expect(page.locator('#keep')).toHaveText('Keep these 2 words', { timeout: 8000 });
    expect(await linkedTo(page)).toEqual([]);
  });

/* Fault: a long list refused whole by the gateway, which takes ten; or asked for all at once. */
test('a long list is asked about ten at a time, one after another', async ({ page }) => {
  const words = Array.from({ length: 23 }, (_, k) => 'word' + 'abcdefghijklmnopqrstuvwxyz'[k]);
  await near(page, [card('quarrel', 1)], [], { words });
  await page.evaluate(() => { let on = 0; window.__most = 0; testNear = async b => { window.__near.push(b); window.__most = Math.max(window.__most, ++on); await new Promise(r => setTimeout(r, 30)); on--; return { near: [] }; }; });
  await press(page);
  await expect.poll(() => page.evaluate(() => window.__near.map(b => b.words.length))).toEqual([10, 10, 3]);
  expect(await page.evaluate(() => window.__most)).toBe(1);
});

/* Fault, which the picture's column makes easy: the line squeezed beside the picture on a phone,
   or wider than the screen. */
for (const width of [320, 375, 834, 1280])
  test(`the linked word is read under the meaning, at ${width}`, async ({ page }) => {
    await near(page, [card('quarrel', 1)], [{ w: 'squabble', to: 'quarrel' }], { size: { width, height: 812 }, sounds: [{ w: 'heron', to: 'quarrel', sure: false }] });
    await page.evaluate(() => { testPicture = () => new Promise(() => {}); });
    await press(page);
    await answer(page, [card('squabble', null), card('heron', null)]);
    const n = await page.locator('.pv-near').first().boundingBox(), d = await page.locator('.pv-row:has(.pv-near) .pv-d').first().boundingBox();
    const b = await page.locator('.pv-near button').boundingBox(), row = await page.locator('.pv-row', { has: page.locator('.pv-near button') }).boundingBox();
    expect(b.x + b.width, 'the button off the row').toBeLessThanOrEqual(row.x + row.width);
    expect(n.x).toBeCloseTo(d.x, 0);
    expect(n.y).toBeGreaterThanOrEqual(d.y + d.height);
    expect(n.height).toBeLessThan(30);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

/* Faults: half a list spent before the gateway refuses the rest; and a blank booklet given a
   different set of fields by each group. */
test('a list that must go whole goes whole', async ({ page }) => {
  await add(page, { words: MANY });
  const sizes = set => page.evaluate(([set, words]) => {
    const G = GATEWAY, F = FIELDS;
    GATEWAY = { ...G, ...set }; if (set.blank) FIELDS = [];
    const r = wordGroups(words).map(g => g.length); GATEWAY = G; FIELDS = F; return r;
  }, [set, MANY]);
  expect(await sizes({}), 'in groups to begin with').toEqual([5, 5, 5, 4, 4]);
  expect(await sizes({ quota_used: 478 }), 'past the allowance').toEqual([23]);
  expect(await sizes({ quota_used: 477 }), 'just inside it').toEqual([5, 5, 5, 4, 4]);
  expect(await sizes({ max_per_run: 20 }), 'more than one press may ask').toEqual([23]);
  expect(await sizes({ blank: true }), 'a blank booklet').toEqual([23]);
});

/* Faults: the next list, typed while waiting, with no button under it once the first was kept; or
   thrown out with it when words go in by themselves. A box nobody touched offers nothing. */
for (const auto of [false, true])
  test(`the next list can be typed while waiting${auto ? ', when words go in by themselves' : ''}`, async ({ page }) => {
    await add(page, { auto });
    await press(page);
    await page.locator('#raw').fill('parapet\nsextant');
    await answer(page);
    if (!auto) await page.locator('#keep').click();
    await expect(page.locator('#mergemsg')).toContainText('Merged 6 words.');
    await expect(page.locator('#s2b')).toBeHidden();
    await expect(page.locator('#raw')).toHaveValue('parapet\nsextant');
    await expect(page.locator('#enrich')).toHaveText('Enrich 2 words');
    await press(page);
    expect((await sent(page)).slice(-2)).toEqual([['parapet'], ['sextant']]);
  });
test('a box nobody touched offers nothing again', async ({ page }) => {
  await add(page);
  await press(page); await answer(page);
  await out(page, 'tender').click();
  await page.locator('#keep').click();
  await expect(page.locator('#s2b')).toBeHidden();
  await expect(page.locator('#enrich')).toBeHidden();
});
test('a list thrown away can be asked for again', async ({ page }) => {
  await add(page);
  await press(page); await answer(page);
  await page.locator('#discard').click();
  await expect(page.locator('#mergemsg')).toBeVisible();
  await expect(page.locator('#enrich')).toHaveText('Enrich 6 words');
});

/* Faults: all or nothing, when one word of a list is not wanted; a word left out and kept all the
   same; a count that still has it; put back at the end, or opening its row as it goes. */
test('one word can be left out, and put back', async ({ page }) => {
  await add(page);
  await press(page); await answer(page);
  await expect(page.locator('#keep')).toHaveText('Keep these 6 words');
  await expect(page.locator('.pv-gone')).toBeHidden();
  await out(page, 'dossier').click();
  await expect(page.locator('.pv-gone-row')).toContainText('dossier is left out');
  await expect(page.locator('#keep')).toHaveText('Keep these 5 words');
  await expect(head(page)).toContainText('5 words ready to keep');
  await expect(head(page)).toContainText('1 left out');
  expect(await onList(page)).toEqual(WORDS.filter(w => w !== 'dossier'));
  await expect(back(page, 'dossier'), 'the keyboard lost its place').toBeFocused();
  await expect(page.locator('.pv-row.open')).toHaveCount(0);
  await out(page, 'kickback').click();
  await back(page, 'dossier').click();
  expect(await onList(page)).toEqual(WORDS.filter(w => w !== 'kickback'));
  await expect(out(page, 'dossier')).toBeFocused();
  expect(await page.evaluate(() => PENDING.arr.map(x => x.w)), 'out of its place').toEqual(WORDS.filter(w => w !== 'kickback'));
  await page.locator('#keep').click();
  await expect(page.locator('#mergemsg')).toContainText('Merged 5 words.');
  expect([await inBook(page, 'dossier'), await inBook(page, 'kickback')]).toEqual([true, false]);
});
test('with every word left out there is nothing to keep', async ({ page }) => {
  await add(page, { words: ['dossier'] });
  await press(page); await answer(page, [card('dossier')]);
  await out(page, 'dossier').click();
  await expect(page.locator('#keep')).toHaveText('Nothing to keep');
  await expect(page.locator('#keep')).toBeDisabled();
  await back(page, 'dossier').click();
  await expect(page.locator('#keep')).toHaveText('Keep this word');
});

/* Faults: a word left out still counted among the unfiled, or filed in a new field; an empty field
   made for words that were all left out; and one put back into a field since undone. */
test('a word left out is out of the suggestion too', async ({ page }) => {
  const words = ['cyclone', 'basalt', 'estuary', 'squall', 'lichen'];
  await add(page, { words });
  await page.evaluate(() => { testHome = async b => ({ home: { name: 'Nature', note: '', words: b.words.map(x => x.w) }, fits: [] }); });
  await press(page); await answer(page, words.map(w => card(w, null)));
  await expect(page.locator('.sug-top')).toHaveText('Find a home for 5 unfiled words');
  await out(page, 'lichen').click();
  await expect(head(page)).toContainText('4 unfiled');
  await expect(page.locator('#home .sug')).toHaveCount(0);
  await back(page, 'lichen').click();
  await page.locator('.sug-top').click();
  await page.getByRole('button', { name: 'Make this field' }).click();
  await out(page, 'lichen').click();
  await expect(page.locator('#home')).toContainText('Nature is made when you keep these, with 4 words.');
  await page.locator('#home').getByRole('button', { name: 'Undo' }).click();
  await back(page, 'lichen').click();
  expect(await page.evaluate(() => PENDING.arr.map(x => x.f))).toEqual([null, null, null, null, null]);
  await page.getByRole('button', { name: 'Make this field' }).click();
  for (const w of words.slice(1)) await out(page, w).click();
  await page.evaluate(() => { const x = PENDING.arr[0]; x.f = 1; paintTag(x); paintUnfiled(); });
  await page.locator('#keep').click();
  await expect(page.locator('#mergemsg')).toContainText('Merged 1 word.');
  expect(await page.evaluate(() => FIELDS.some(f => f.name === 'Nature')), 'an empty field').toBe(false);
});

/* Fault: a picture found late put on the word in the booklet that the reader had just left out. */
test('a late picture does not land on a word left out', async ({ page }) => {
  await add(page, { words: ['tender'] });
  await page.evaluate(async cards => {
    await mergeArray([{ ...cards[0] }]);
    const pic = { src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Loom.jpg/500px-Loom.jpg', by: 'A', lic: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:Loom.jpg' };
    testPicture = ws => new Promise(ok => { window.__pics = () => ok(ws.map(x => ({ w: x.w, pic }))); });
    showPreview(cards, 0);
  }, [card('dossier'), card('tender')]);
  await out(page, 'dossier').click();
  await page.locator('#keep').click();
  await expect(page.locator('#s2b')).toBeHidden();
  await page.evaluate(() => window.__pics());
  await expect.poll(() => page.evaluate(() => !!W.find(x => x.w === 'tender').i)).toBe(true);
  expect(await page.evaluate(() => !!W.find(x => x.w === 'dossier').i)).toBe(false);
});

/* Faults: the cross on top of the Arabic, the tag or the word; too small for a finger; and a
   page that can be pushed sideways. */
for (const [width, pics] of [[320, true], [375, true], [375, false], [768, true], [1280, true]])
  test(`the cross has room, at ${width}${pics ? '' : ' with pictures off'}`, async ({ page }) => {
    await add(page, { size: { width, height: 800 } });
    await page.evaluate(pics => { testPicture = async ws => ws.map(x => ({ w: x.w, pic: null })); document.body.classList.toggle('nopics', !pics); }, pics);
    await press(page); await answer(page);
    await out(page, 'dossier').waitFor();
    const r = await page.evaluate(() => [...document.querySelectorAll('.pv-row')].map(row => {
      const x = row.querySelector('.pv-x').getBoundingClientRect(), i = row.querySelector('.pv-x svg').getBoundingClientRect(), hit = [];
      row.querySelectorAll('.pv-w,.pv-f,.pv-a,.pv-d').forEach(k => {
        const g = document.createRange(); g.selectNodeContents(k);
        for (const c of g.getClientRects()) if (Math.min(c.right, i.right) > Math.max(c.left, i.left) && Math.min(c.bottom, i.bottom) > Math.max(c.top, i.top)) hit.push(k.textContent);
      });
      return { hit, big: x.width >= 44 && x.height >= 44 };
    }));
    expect(r).toEqual(WORDS.map(() => ({ hit: [], big: true })));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await out(page, 'dossier').click();
    expect(await onList(page)).not.toContain('dossier');
  });

/* One word's Arabic written again, and only its Arabic (December 2026). The reader's own case:
   meekly came back as "بِخُنُوعٍ — submissively, without resistance", English after the dash.
   The gateway's answer is lent through testArabic, and comes when the test says. */
const OLD = 'بِخُنُوعٍ — submissively, without resistance', NEW = 'بِخُنوع — في استسلام ودون مقاومة';
async function arabicList(page, size = PHONE) {
  await add(page, { size, words: ['meekly', 'docile'] });
  await page.evaluate(() => {
    window.__ar = [];
    testArabic = word => new Promise(ok => { window.__ar.push(word); window.__arOk = ok; });
  });
  await press(page);
  await answer(page, [{ ...card('meekly'), p: 'adverb', a: OLD }, card('docile')]);
  await expect(page.locator('#keep')).toHaveText('Keep these 2 words');
}
const pvRow = (page, w) => page.locator('.pv-row').filter({ has: page.locator('.pv-w', { hasText: new RegExp('^' + w + '$') }) });
const again = (page, w) => page.getByRole('button', { name: `Write the Arabic for ${w} again`, exact: true });
const giveArabic = (page, a) => page.evaluate(a => window.__arOk(a), a);

/* Faults: no way to change one word's Arabic but to send the word again, which rewrote the
   meaning, the sentence and the picture too; the meaning not sent, so the new Arabic could be
   for another sense; English passed on as the new Arabic; no way back to the old one; the mark
   opening the row; a refresh that answered nothing still charged for; and the new Arabic shown
   but not the one kept. */
test('one word\'s Arabic is written again, for its meaning, with the old one a press away', async ({ page }) => {
  await arabicList(page);
  const r = pvRow(page, 'meekly'), ar = r.locator('.pv-a'), note = r.locator('.pv-arn');
  await expect(note).toBeHidden();
  await again(page, 'meekly').click();
  await expect(note).toHaveText('Writing the Arabic again…');
  expect(await page.evaluate(() => window.__ar)).toEqual([{ w: 'meekly', p: 'adverb',
    d: 'The meaning of meekly, said shortly.', e: 'A sentence with *meekly* in it.', a: OLD }]);
  await giveArabic(page, NEW);
  await expect(ar).toHaveText(NEW);
  await expect(note).toHaveText('New Arabic.Bring back the old one');
  await expect(r, 'the mark opened the row').not.toHaveClass(/open/);
  expect(await page.evaluate(() => GATEWAY.quota_used)).toBe(2 + 1);

  await r.getByRole('button', { name: 'Bring back the old one' }).click();
  await expect(ar).toHaveText(OLD);
  await expect(note).toHaveText('The old Arabic is back.Write it again');
  await r.getByRole('button', { name: 'Write it again' }).click();
  await giveArabic(page, 'بِخُنوع — meekly');                    // English after the dash, again
  await expect(note).toHaveText('No new Arabic this time.');
  await expect(ar).toHaveText(OLD);
  expect(await page.evaluate(() => GATEWAY.quota_used), 'charged for no answer').toBe(3);

  await again(page, 'meekly').click();
  await giveArabic(page, 'بِذُلٍّ ووَداعة');
  await expect(ar).toHaveText('بِذُلٍّ ووَداعة');
  await expect(pvRow(page, 'docile').locator('.pv-a')).toHaveText('مجموعة وثائق عن شخص');
  await page.locator('#keep').click();
  await expect(page.locator('#mergemsg')).toContainText('Merged 2 words.');
  expect(await page.evaluate(() => W.find(x => x.w === 'meekly').a)).toBe('بِذُلٍّ ووَداعة');
});

/* Faults, from the mockup: on a phone the mark beside the Arabic took 33px from the ~167px the
   Arabic has beside a picture, and docile's went to two lines; so there it stands in the row's
   right margin, under the ×, and the Arabic is on a line of its own there even when it is
   short (dire), or the mark would stand on the ×. On a wider screen it sits just before the
   Arabic, on its line. */
for (const size of [PHONE, { width: 1280, height: 800 }]) {
  test(`the mark keeps clear of the Arabic, at ${size.width}`, async ({ page }) => {
    await add(page, { size, words: ['meekly', 'dire'] });
    await page.evaluate(() => { testArabic = () => new Promise(() => {}); });
    await press(page);
    await answer(page, [{ ...card('meekly'), a: OLD }, { ...card('dire'), a: 'مُريع' }]);
    for (const w of ['meekly', 'dire']) {
    const r = pvRow(page, w);
    const m = await again(page, w).boundingBox(), a = await r.locator('.pv-a').boundingBox(), x = await out(page, w).boundingBox();
    if (size.width < 720) {
      expect(m.x, 'the mark is over the Arabic').toBeGreaterThanOrEqual(a.x + a.width);
      expect(Math.abs((m.x + m.width / 2) - (x.x + x.width / 2)), 'not under the ×').toBeLessThan(4);
      expect(m.y, 'the mark is on the ×').toBeGreaterThanOrEqual(x.y + x.height - 1);
      expect(Math.abs(m.y - a.y), 'not level with the Arabic').toBeLessThan(10);
    } else {
      expect(m.x + m.width, 'the mark is over the Arabic').toBeLessThanOrEqual(a.x);
      expect(Math.abs((m.y + m.height / 2) - (a.y + a.height / 2)), 'not on the Arabic\'s line').toBeLessThan(6);
    }
    }
  });
}

/* Fault to keep out: a mark that can only fail, where nothing could write the Arabic again. */
test('with nothing to write it, there is no mark for that, and the pencil stays', async ({ page }) => {
  await add(page, { words: ['meekly'] });
  await press(page);
  await answer(page, [card('meekly')]);
  await expect(page.locator('#keep')).toHaveText('Keep this word');
  await expect(again(page, 'meekly')).toHaveCount(0);
  await expect(page.locator('.pv-are')).toHaveCount(1);
  await expect(pen(page, 'meekly')).toBeVisible();
});

/* A word written again for its other meaning (January 2027). The reader's own case: whittle came
   back as reducing bit by bit when carving was meant, and its Arabic, asked for again and again,
   stayed right for the wrong meaning. The gateway's answer is lent through testSense. */
const REDUCE = { ...card('whittle'), p: 'verb', d: 'To reduce something bit by bit over time.', e: 'Rents *whittled* away their savings.',
  a: 'يَقْضِمُ', n: 'Often followed by away or down.', o: 'to carve wood with a knife' };
const CARVE = { p: 'verb', d: 'To shape wood by cutting small pieces off it.', e: 'He sat and *whittled* a small bird.',
  a: 'نَحَتَ', n: null, o: 'to reduce bit by bit', q: 'whittling wood' };
async function senseList(page, size = PHONE, pictures = false) {
  await add(page, { size, words: ['whittle', 'docile'] });
  await page.evaluate(() => {
    window.__se = [];
    testSense = word => new Promise((ok, no) => { window.__se.push(word); window.__seOk = ok; window.__seNo = no; });
    testArabic = async word => { window.__ar = word; return 'بَرَى'; };
  });
  if (pictures) await page.evaluate(() => { testPicture = async () => []; });
  await press(page);
  await answer(page, [REDUCE, card('docile')]);
  await expect(page.locator('#keep')).toHaveText('Keep these 2 words');
}
const alt = (page, w) => pvRow(page, w).locator('.pv-alt');
const used = page => page.evaluate(() => GATEWAY.quota_used);

/* Faults: no way from one meaning to the other; only part of the card changed, so that it
   contradicts itself; the way back asked for, and charged, again; an Arabic put right under one
   meaning lost by looking at the other; the line on a word that has one meaning; the press
   opening the row; and the meaning shown but not the one kept, or its working parts kept too. */
test('a word with two meanings is switched to the other in one press, and back', async ({ page }) => {
  await senseList(page);
  const r = pvRow(page, 'whittle'), line = alt(page, 'whittle'), go = line.getByRole('button');
  await expect(alt(page, 'docile')).toHaveCount(0);
  await expect(line).toHaveText('Also: to carve wood with a knifeUse this one');
  await page.getByRole('button', { name: 'Write the Arabic for whittle again' }).click();
  await expect(r.locator('.pv-a')).toHaveText('بَرَى');
  expect(await used(page)).toBe(3);

  await go.click();
  await expect(line).toHaveText('Writing it again…');
  expect(await page.evaluate(() => window.__se)).toEqual([{ w: 'whittle', p: 'verb', d: REDUCE.d, e: REDUCE.e, a: 'بَرَى', o: REDUCE.o }]);
  await page.evaluate(c => window.__seOk(c), CARVE);
  await expect(r.locator('.pv-d')).toHaveText(CARVE.d);
  await expect(r.locator('.pv-a')).toHaveText('نَحَتَ');
  await expect(r.locator('.pv-e')).toHaveText('He sat and whittled a small bird.');
  await expect(r.locator('.pv-n'), 'a warning about the other meaning').toHaveCount(0);
  await expect(r.locator('.pv-arn'), 'the old Arabic offered is for the other meaning').toBeHidden();
  await expect(line).toHaveText('Also: to reduce bit by bitUse this one');
  await expect(r, 'the press opened the row').not.toHaveClass(/open/);
  expect(await used(page)).toBe(4);

  await go.click();
  await expect(r.locator('.pv-d')).toHaveText(REDUCE.d);
  await expect(r.locator('.pv-a')).toHaveText('بَرَى');
  await expect(r.locator('.pv-arn')).toHaveText('New Arabic.Bring back the old one');
  await go.click();
  await expect(r.locator('.pv-a')).toHaveText('نَحَتَ');
  expect(await page.evaluate(() => window.__se.length), 'asked for again').toBe(1);
  expect(await used(page), 'charged again').toBe(4);

  await page.locator('#keep').click();
  await expect(page.locator('#mergemsg')).toContainText('Merged 2 words.');
  const kept = await page.evaluate(() => W.find(x => x.w === 'whittle'));
  expect(kept).toMatchObject({ p: 'verb', d: CARVE.d, e: CARVE.e, a: 'نَحَتَ' });
  for (const k of ['n', 'o', 'q']) expect(kept).not.toHaveProperty(k);
});

/* Faults: a press that failed looking like one that did nothing, or charged for; half a card
   taken; and a reply that the whole list could then not be kept with. */
test('a switch that fails says so, changes nothing, and can be tried again', async ({ page }) => {
  await senseList(page);
  const r = pvRow(page, 'whittle'), go = alt(page, 'whittle').getByRole('button');
  for (const c of [null, { ...CARVE, a: 'carve' }, { ...CARVE, d: 'To cut <b>wood</b> into shape.' }]) {
    await go.click();
    await page.evaluate(c => window.__seOk(c), c);
    await expect(alt(page, 'whittle')).toHaveText('It could not be written again.Try again');
    await expect(r.locator('.pv-d')).toHaveText(REDUCE.d);
  }
  await go.click();
  await page.evaluate(() => window.__seNo(Object.assign(new Error(), { soft: 'You have used this month\'s allowance.' })));
  await expect(alt(page, 'whittle')).toHaveText('You have used this month\'s allowance.Try again');
  expect(await used(page)).toBe(2);
  await go.click();
  await page.evaluate(c => window.__seOk(c), CARVE);
  await expect(r.locator('.pv-a')).toHaveText('نَحَتَ');
});

/* Faults: a word left out while its other meaning was written coming back on its own, or not
   coming back when asked; and a word linked to one that is close only to the meaning it lost. */
test('a switch leaves alone what was left out, and drops a link to the old meaning', async ({ page }) => {
  await senseList(page);
  await page.evaluate(() => {
    const x = PENDING.arr.find(o => o.w === 'whittle');
    PENDING.near.set(x, [{ to: 'erode', kind: 'means', sure: true, on: true }, { to: 'whistle', kind: 'sounds', sure: true, on: true }]);
    paintMeaning(x);
  });
  const r = pvRow(page, 'whittle');
  await expect(r.locator('.pv-near')).toHaveText(['Linked to erode', 'Sounds like whistle']);
  await alt(page, 'whittle').getByRole('button').click();
  await out(page, 'whittle').click();
  await page.evaluate(c => window.__seOk(c), CARVE);
  await expect(r.locator('.pv-d')).toHaveText(CARVE.d);
  await expect(r).toBeHidden();
  await back(page, 'whittle').click();
  await expect(r).toBeVisible();
  await expect(r.locator('.pv-near')).toHaveText(['Sounds like whistle']);
  await alt(page, 'whittle').getByRole('button').click();
  await expect(r.locator('.pv-near')).toHaveCount(2);
});

/* Fault: a line that can only fail, where nothing could write the other meaning. */
test('with nothing to write it, the other meaning is not offered', async ({ page }) => {
  await add(page, { words: ['whittle'] });
  await press(page);
  await answer(page, [REDUCE]);
  await expect(page.locator('#keep')).toHaveText('Keep this word');
  await expect(page.locator('.pv-alt')).toHaveCount(0);
});

/* Faults: the line running off a phone, or under the × or the mark in the row's margin. */
for (const size of [PHONE, { width: 768, height: 1024 }, { width: 1280, height: 800 }])
  test(`the other meaning fits its row, at ${size.width}`, async ({ page }) => {
    await senseList(page, size, true);                  // the column for pictures is what a phone lays out around
    const l = await alt(page, 'whittle').boundingBox(), b = await alt(page, 'whittle').getByRole('button').boundingBox();
    const d = await pvRow(page, 'whittle').locator('.pv-d').boundingBox(), x = await out(page, 'whittle').boundingBox();
    const m = await again(page, 'whittle').boundingBox();
    expect(Math.abs(l.x - d.x), 'not in line with the meaning').toBeLessThan(2);
    expect(l.width, 'squeezed into the picture\'s column').toBeGreaterThan(d.width - 2);
    expect(l.y).toBeGreaterThanOrEqual(d.y + d.height);
    expect(b.x + b.width).toBeLessThanOrEqual(x.x + 6);
    expect(b.y, 'level with the mark').toBeGreaterThanOrEqual(m.y + m.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

/* Fault: the gloss before last coming back as new, since only the last one was sent. */
test('every Arabic turned down is sent, and none is taken for a new one', async ({ page }) => {
  await arabicList(page);
  const r = pvRow(page, 'meekly');
  await again(page, 'meekly').click(); await giveArabic(page, NEW);
  await expect(r.locator('.pv-a')).toHaveText(NEW);
  await again(page, 'meekly').click();
  expect(await page.evaluate(() => window.__ar[1].no)).toEqual([OLD]);
  await giveArabic(page, 'بِذُلٍّ');
  await expect(r.locator('.pv-a')).toHaveText('بِذُلٍّ');
  await again(page, 'meekly').click(); await giveArabic(page, NEW);
  await expect(r.locator('.pv-arn')).toHaveText('No new Arabic this time.');
  await expect(r.locator('.pv-a')).toHaveText('بِذُلٍّ');
});

/* The picture goes with the meaning (January 2027). Switched to "to reduce something", whittle still
   showed the stick being cut. The drawing is lent through testDraw and comes when the test says. */
const art = fill => `<svg viewBox='0 0 600 400'><path d='M100 50 H500 V350 H100 Z' fill='${fill}'/></svg>`;
const photo = { src: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Grave.jpg', by: 'A. Nother', lic: 'CC0', page: 'https://commons.wikimedia.org/wiki/File:Grave.jpg' };
async function drawnList(page, { size = PHONE, s = art('#C4485C') } = {}) {
  await add(page, { size, words: ['whittle', 'docile'] });
  await page.route('**/upload.wikimedia.org/**', r => r.fulfill({ contentType: 'image/svg+xml', body: art('#3F9A85').replace('<svg', "<svg xmlns='http://www.w3.org/2000/svg'") }));
  await page.evaluate(c => {
    window.__draw = []; window.__pics = []; window.__got = [];
    testSense = async () => c;
    testDraw = word => new Promise((ok, no) => { window.__draw.push(word); window.__drawOk = ok; window.__drawNo = no; });
    testPicture = async words => { window.__pics.push(words); return window.__got; };
  }, CARVE);
  await press(page);
  await answer(page, [{ ...REDUCE, s }, { ...card('docile'), s: art('#A5713F') }]);
  await expect(page.locator('#keep')).toHaveText('Keep these 2 words');
}
const pic = page => pvRow(page, 'whittle').locator('.pv-slot img');
const turn = page => alt(page, 'whittle').getByRole('button').click();
const drawn = (page, s) => page.evaluate(s => window.__drawOk({ s }), s);
const keepAll = async page => { await page.locator('#keep').click(); await expect(page.locator('#mergemsg')).toContainText('Merged 2 words.'); };
const keptPic = page => page.evaluate(() => decodeURIComponent(W.find(x => x.w === 'whittle').i || ''));

/* Faults: the picture of the meaning left behind shown, or kept, with the new one; the words held
   back until the drawing is done; the new one drawn for the old meaning; the first picture lost,
   or either drawn again, on the way back; and a press charged for its picture too. */
test('each meaning has its own picture', async ({ page }) => {
  await drawnList(page);
  await expect(pic(page)).toHaveAttribute('src', /C4485C/i);
  await turn(page);
  await expect(pvRow(page, 'whittle').locator('.pv-d')).toHaveText(CARVE.d);
  await expect(pic(page), 'the old picture with the new meaning').toHaveCount(0);
  await expect(pvRow(page, 'whittle').locator('.pv-slot')).toHaveClass(/looking/);
  await expect(page.locator('.pv-pics')).toHaveText('Looking for pictures');
  expect(await page.evaluate(() => window.__draw)).toEqual([{ w: 'whittle', p: 'verb', d: CARVE.d }]);
  await drawn(page, art('#3F9A85'));
  await expect(pic(page)).toHaveAttribute('src', /3F9A85/i);
  await expect(page.locator('.pv-pics')).toHaveText('2 pictures');
  await turn(page);
  await expect(pic(page)).toHaveAttribute('src', /C4485C/i);
  await turn(page);
  await expect(pic(page)).toHaveAttribute('src', /3F9A85/i);
  expect(await page.evaluate(() => window.__draw.length), 'drawn again').toBe(1);
  expect(await used(page)).toBe(3);
  await keepAll(page);
  expect(await keptPic(page)).toMatch(/3F9A85/i);
});

/* Faults: a drawing that comes after the reader has gone back landing on the meaning it is not of,
   or lost; and a picture left out for one meaning taken for left out of the other. */
test('a drawing that comes late goes to the meaning it is for', async ({ page }) => {
  await drawnList(page);
  await pvRow(page, 'whittle').locator('.pv-slot').click();
  await page.getByRole('button', { name: 'Leave it out', exact: true }).click();
  await turn(page); await turn(page);
  await expect(pvRow(page, 'whittle').locator('.pv-slot')).toHaveText('Left out');
  await drawn(page, art('#3F9A85'));
  await expect(page.locator('.pv-pics')).toHaveText('1 picture');
  await expect(pvRow(page, 'whittle').locator('.pv-slot')).toHaveText('Left out');
  await turn(page);
  await expect(pic(page)).toHaveAttribute('src', /3F9A85/i);
});

/* Fault: nothing for a meaning that is a thing, for which there is no drawing but a photograph. */
test('a meaning that is a thing is given a photograph', async ({ page }) => {
  await drawnList(page);
  await page.evaluate(p => { window.__got = [{ w: 'whittle', pic: p }]; }, photo);
  await turn(page);
  await drawn(page, null);
  await expect(pic(page)).toHaveAttribute('src', photo.src);
  expect(await page.evaluate(() => window.__pics.at(-1))).toEqual([{ w: 'whittle', p: 'verb', d: CARVE.d }]);
});

/* Faults: a drawing that fails leaving the place turning for ever, or no way to try again; and the
   old picture, from the list or from a card already in the book, kept with the new meaning. */
test('a drawing that fails says so, and the old one is not kept instead', async ({ page }) => {
  await drawnList(page);
  await page.evaluate(() => { W.push({ w: 'whittle', f: 1, d: '', i: 'data:image/svg+xml,old' }); });
  await turn(page);
  await page.evaluate(() => window.__drawNo(new Error('no')));
  await expect(pvRow(page, 'whittle').locator('.pv-slot')).toHaveText('No picture yet');
  await expect(page.locator('.pv-pics')).toHaveText('1 picture, the rest did not arriveTry again');
  await keepAll(page);
  expect(await keptPic(page)).toBe('');
});

/* Fault: a word kept before its drawing came, and the drawing thrown away. */
test('a drawing that comes after Keep goes to the card', async ({ page }) => {
  await drawnList(page);
  await turn(page);
  await expect.poll(() => page.evaluate(() => window.__draw.length)).toBe(1);
  await keepAll(page);
  await expect(page.locator('#mergemsg')).toContainText('Pictures still being looked for will appear on the cards.');
  expect(await keptPic(page)).toBe('');
  await drawn(page, art('#3F9A85'));
  await expect.poll(() => keptPic(page)).toMatch(/3F9A85/i);
});

/* Fault: a photograph still being looked for when the word was switched, put on the other meaning. */
test('a photograph for the first meaning does not land on the second', async ({ page }) => {
  await add(page, { words: ['whittle', 'docile'] });
  await page.evaluate(c => {
    testSense = async () => c; testDraw = () => new Promise(() => {});
    testPicture = () => new Promise(ok => { window.__picOk = ok; });
  }, CARVE);
  await press(page);
  await answer(page, [REDUCE, card('docile')]);
  await turn(page);
  await expect(pvRow(page, 'whittle').locator('.pv-d')).toHaveText(CARVE.d);
  await page.evaluate(p => window.__picOk([{ w: 'whittle', pic: p }]), photo);
  await expect(pvRow(page, 'docile').locator('.pv-slot')).toHaveText('No picture');
  await expect(pic(page)).toHaveCount(0);
  await turn(page);
  await expect(pic(page)).toHaveAttribute('src', photo.src);
});

/* Looking for another picture of a deed (January 2027). The reader had whittle, and a round of
   presses showed no wood being carved: one search was made, by the model's phrase, and Commons
   matches words. "whittling" alone finds it. Commons is answered here, by what was searched for. */
async function commonsSays(page, found) {
  const asked = [];
  await page.route(/commons\.wikimedia\.org\/w\/api\.php/, r => {
    const q = new URL(r.request().url()).searchParams.get('gsrsearch').split(' filetype:')[0];
    asked.push(q);
    const names = found[q] || [], headers = { 'access-control-allow-origin': '*' };
    if (names === 'busy') return r.fulfill({ json: { error: { code: 'ratelimited' } }, headers });
    return r.fulfill({ headers, json: { query: { pages: Object.fromEntries(names.map((n, i) => [i, { index: i + 1, title: `File:${n}.jpg`,
      imageinfo: [{ thumburl: `https://upload.wikimedia.org/${n}.jpg`.replace('.org/', '.org/wikipedia/commons/'), descriptionurl: `https://commons.wikimedia.org/wiki/File:${n}.jpg` }] }])) } } });
  });
  return asked;
}
const other = page => pvRow(page, 'whittle').getByRole('button', { name: 'Show another picture' });
const shows = (page, n) => expect(pic(page)).toHaveAttribute('src', new RegExp(`/${n}\\.jpg$`));

/* Faults: the deed itself never searched for; the model's words, which are the better for some,
   given up; one search's pictures all coming before the other's; and the same one shown twice. */
test('another picture of a deed is looked for by the deed and by the phrase, in turn', async ({ page }) => {
  await drawnList(page);
  const asked = await commonsSays(page, { whittling: ['stove', 'hands'], 'man whittling wood': ['road', 'stove', 'mummy'] });
  await page.evaluate(() => { PENDING.arr.find(x => x.w === 'whittle').q = 'man whittling wood'; });
  for (const n of ['stove', 'road', 'hands', 'mummy']) { await other(page).click(); await shows(page, n); }
  await other(page).click();
  await expect(pic(page), 'not round to the first again').toHaveAttribute('src', /^data:/);
  expect(asked).toEqual(['whittling', 'man whittling wood']);
});

/* Fault: one search refused, and what the other found thrown away with it; or both refused, and
   said to be none found. */
test('one search refused leaves the other, and both refused can be tried again', async ({ page }) => {
  await drawnList(page);
  const says = { whittling: 'busy', 'man whittling wood': 'busy' };
  await commonsSays(page, says);
  await page.evaluate(() => { PENDING.arr.find(x => x.w === 'whittle').q = 'man whittling wood'; });
  await pvRow(page, 'whittle').locator('.pv-next').click();
  await expect(pvRow(page, 'whittle').locator('.pv-say')).toHaveText('Try again');
  says['man whittling wood'] = ['road'];
  await pvRow(page, 'whittle').locator('.pv-next').click();
  await shows(page, 'road');
});

/* Faults: a word misspelt, which Commons finds nothing for; an adverb taken for a verb; the thing a
   noun names looked for as a deed first; and a phrase made into one word. */
test('the words searched by', async ({ page }) => {
  await add(page, { words: ['whittle'] });
  const by = o => page.evaluate(([o, q]) => searchesFor(o, q), [o, o.q]);
  for (const [w, ing] of Object.entries({ whittle: 'whittling', flog: 'flogging', plead: 'pleading', sew: 'sewing', die: 'dying', flee: 'fleeing', temper: 'tempering', fix: 'fixing', quit: 'quitting' }))
    expect(await by({ w, p: 'verb' })).toEqual([ing]);
  expect(await by({ w: 'abet', p: 'verb', e: 'He *abetted* the thief.' })).toEqual(['abetting']);
  expect(await by({ w: 'meekly', p: 'adverb', q: 'bowed head' })).toEqual(['bowed head']);
  expect(await by({ w: 'harrow', p: 'noun / verb', q: 'farm harrow' })).toEqual(['farm harrow', 'harrowing']);
  expect(await by({ w: 'bear down', p: 'verb', q: 'storm ship' })).toEqual(['storm ship']);
  expect(await by({ w: 'lictor', p: 'noun' })).toEqual(['lictor']);
  expect(await by({ w: 'whittle', p: 'verb', q: 'Whittling' })).toEqual(['whittling']);
});

/* A card put right by hand (January 2027): the pencil beside the Arabic. */
const pen = (page, w) => page.getByRole('button', { name: 'Correct ' + w, exact: true });
const box = (page, name) => page.getByRole('textbox', { name, exact: true });
const useThese = page => page.getByRole('button', { name: 'Use these', exact: true });
const inList = (page, w) => page.evaluate(w => (({ a, d, e }) => ({ a, d, e }))(PENDING.arr.find(x => x.w === w)), w);
const MINE = { a: 'نَحَتَ', d: 'To carve.', e: 'She *whittled* a spoon.' };
async function type(page, { a, d, e }) {
  if (a !== undefined) await box(page, 'Arabic').fill(a);
  if (d !== undefined) await box(page, 'Meaning').fill(d);
  if (e !== undefined) await box(page, 'Sentence').fill(e.replace(/\*/g, ''));
}

/* Faults: no way to put a card right but to ask the model again; asterisks shown to the reader, or
   the word left unmarked, which the tests make their gap from; a short meaning the reader meant
   taken for one that came back wrong, and left out of Keep; the press charged for; no way back;
   and what was typed shown but not kept. */
test('a card is put right by hand, and that is what is kept', async ({ page }) => {
  await senseList(page);
  const r = pvRow(page, 'whittle');
  await pen(page, 'whittle').click();
  await expect(box(page, 'Arabic')).toBeFocused();
  await expect(box(page, 'Arabic')).toHaveValue(REDUCE.a);
  await expect(box(page, 'Sentence')).toHaveValue('Rents whittled away their savings.');
  await expect(r.locator('.pv-d'), 'said twice').toBeHidden();
  await type(page, MINE);
  await box(page, 'Meaning').click();
  await expect(r, 'pressing a box opened the row').not.toHaveClass(/open/);
  await useThese(page).click();
  await expect(r.locator('.pv-d')).toHaveText(MINE.d);
  await expect(r.locator('.pv-a')).toHaveText(MINE.a);
  await expect(r.locator('.pv-arn')).toHaveText('Changed.Bring back the old one');
  await expect(pen(page, 'whittle')).toBeFocused();
  expect(await inList(page, 'whittle')).toEqual(MINE);
  await expect(page.locator('#keep')).toHaveText('Keep these 2 words');
  expect(await used(page)).toBe(2);

  await r.getByRole('button', { name: 'Bring back the old one' }).click();
  expect(await inList(page, 'whittle')).toEqual({ a: REDUCE.a, d: REDUCE.d, e: REDUCE.e });
  await expect(r.locator('.pv-d')).toHaveText(REDUCE.d);
  await expect(r.locator('.pv-arn')).toBeHidden();

  await pen(page, 'whittle').click(); await type(page, MINE); await box(page, 'Sentence').press('Enter');
  await keepAll(page);
  expect(await page.evaluate(() => (({ a, d, e }) => ({ a, d, e }))(W.find(x => x.w === 'whittle')))).toEqual(MINE);
});

/* Faults: Keep pressed with the boxes still open, and what was typed in them lost without a word;
   or a card kept that cannot be right. */
test('Keep takes what is in the boxes, and stops for what cannot be kept', async ({ page }) => {
  await senseList(page);
  await pen(page, 'whittle').click();
  const says = page.locator('.pv-fx [role=alert]');
  for (const [k, name, text] of [[{ a: 'carve' }, 'Arabic', 'The Arabic needs Arabic letters only.'], [{ a: MINE.a, d: '  ' }, 'Meaning', 'The card needs a meaning.'],
    [{ d: 'To carve <b> & cut.', e: 'She made a spoon.' }, 'Sentence', 'The sentence needs the word whittle in it.']]) {
    await type(page, k); await page.locator('#keep').click();
    await expect(says).toHaveText(text);
    await expect(box(page, name)).toBeFocused();
    expect(await inBook(page, 'whittle')).toBe(false);
  }
  await type(page, { e: MINE.e });
  await keepAll(page);
  expect(await page.evaluate(() => W.find(x => x.w === 'whittle').d)).toBe('To carve b and cut.');
});

/* Faults: Escape, or the second button, keeping half a change; and boxes opened and used with
   nothing changed said to be a change. */
test('left as it was, nothing is changed', async ({ page }) => {
  await senseList(page);
  const r = pvRow(page, 'whittle'), was = await inList(page, 'whittle');
  for (const go of [() => box(page, 'Meaning').press('Escape'), () => page.getByRole('button', { name: 'Leave it as it was' }).click(), () => pen(page, 'whittle').click()]) {
    await pen(page, 'whittle').click(); await type(page, MINE); await go();
    await expect(page.locator('.pv-fx')).toHaveCount(0);
    expect(await inList(page, 'whittle')).toEqual(was);
  }
  await pen(page, 'whittle').click(); await useThese(page).click();
  await expect(r.locator('.pv-arn')).toBeHidden();
  expect(await inList(page, 'whittle')).toEqual(was);
});

/* Faults: what was typed under one meaning lost by looking at the other, or its way back offered
   there; the Arabic typed over coming back as new, and charged for; the boxes opened over words
   that are about to change. */
test('what is typed stands beside the other marks', async ({ page }) => {
  await senseList(page);
  const r = pvRow(page, 'whittle'), note = r.locator('.pv-arn');
  await pen(page, 'whittle').click(); await type(page, { a: 'قَلَّلَ', d: 'To make less.' }); await useThese(page).click();
  await alt(page, 'whittle').getByRole('button').click();
  await pen(page, 'whittle').click();
  await expect(page.locator('.pv-fx'), 'opened while it was being written').toHaveCount(0);
  await page.evaluate(c => window.__seOk(c), CARVE);
  await expect(r.locator('.pv-d')).toHaveText(CARVE.d);
  await expect(note).toBeHidden();
  await alt(page, 'whittle').getByRole('button').click();
  await expect(r.locator('.pv-d')).toHaveText('To make less.');
  await expect(note).toHaveText('Changed.Bring back the old one');
  await page.evaluate(a => { testArabic = async word => { window.__ar = word; return a; }; }, REDUCE.a);
  await again(page, 'whittle').click();
  await expect(note).toHaveText('No new Arabic this time.');
  expect(await page.evaluate(() => window.__ar.no)).toEqual([REDUCE.a]);
  await expect(r.locator('.pv-a')).toHaveText('قَلَّلَ');
});

/* Faults: a form of the word the spelling does not give away not known, though the old sentence
   used it; "go" found in "good"; the small letters lost; and a word that is not there found. */
test('the word is found in a sentence typed by hand', async ({ page }) => {
  await add(page, { words: ['whittle'] });
  const mark = (s, w, e = '') => page.evaluate(([s, w, e]) => markWord(s, { w, e }), [s, w, e]);
  expect(await mark('Whittling is slow.', 'whittle')).toBe('*Whittling* is slow.');
  expect(await mark('They bore it, as all bears do.', 'bear', 'She *bore* it.')).toBe('They *bore* it, as all bears do.');
  expect(await mark('A good man goes.', 'go')).toBe('A good man *goes*.');
  expect(await mark('He flogged it.', 'flog')).toBe('He *flogged* it.');
  expect(await mark('She dried it.', 'dry')).toBe('She *dried* it.');
  expect(await mark('He died there.', 'die')).toBe('He *died* there.');
  expect(await mark('He denied it.', 'deny')).toBe('He *denied* it.');
  expect(await mark('He lay dying.', 'die')).toBe('He lay *dying*.');
  expect(await mark('It will bear down on us.', 'bear down')).toBe('It will *bear down* on us.');
  expect(await mark('What (c++) is.', 'c++')).toBe('What (*c++*) is.');
  expect(await mark('She *fled* at once.', 'flee')).toBe('She *fled* at once.');
  expect(await mark('Nothing here.', 'whittle')).toBe('');
});

/* Faults: the pencil taking width from the Arabic on a phone, or hanging out of a short row on to
   the next one's ×; and the boxes running off the screen, or cutting off what is in them. */
for (const size of [PHONE, { width: 768, height: 1024 }, { width: 1280, height: 800 }])
  test(`the pencil and its boxes fit, at ${size.width}`, async ({ page }) => {
    await add(page, { size, words: ['sly', 'whittle'] });
    await page.evaluate(() => { testPicture = async () => []; testArabic = async () => null; });
    await press(page);
    await answer(page, [{ ...card('sly'), d: 'Cleverly secretive.', a: 'مَاكِر' }, { ...REDUCE, o: null, d: 'To reduce something bit by bit over time, taking small amounts away until little of it remains.' }]);
    await expect(page.locator('#keep')).toHaveText('Keep these 2 words');
    const at = l => l.boundingBox(), r = await at(pvRow(page, 'sly')), p = await at(pen(page, 'sly')), m = await at(again(page, 'sly')), a = await at(pvRow(page, 'sly').locator('.pv-a'));
    expect(p.y + p.height, 'hangs over the next row').toBeLessThanOrEqual(r.y + r.height - 8);
    if (size.width < 720) { expect(p.x).toBe(m.x); expect(p.y - m.y, 'one target on the other').toBeGreaterThanOrEqual(44); }
    else expect(p.x + p.width).toBeLessThan(m.x);
    expect(p.x + p.width <= a.x || p.x >= a.x + a.width, 'over the Arabic').toBe(true);
    await pen(page, 'whittle').click();
    const whole = async () => { for (const t of await page.locator('.pv-fx textarea').all()) {
      expect(await t.evaluate(e => e.scrollHeight - e.clientHeight), 'text cut off').toBeLessThanOrEqual(0);
      const b = await at(t); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize().width);
      expect(await t.evaluate(e => parseFloat(getComputedStyle(e).fontSize)), 'an iPhone zooms in').toBeGreaterThanOrEqual(16);
    } };
    await whole();
    await page.setViewportSize({ width: 340, height: 700 });
    await expect.poll(() => page.locator('.pv-fx textarea').nth(1).evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
    await whole();
  });
