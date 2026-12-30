/* A newer booklet is offered, and taking it loses nothing.
 *
 * The real page and the real worker, on a small site of their own: what is tested is a publish,
 * and the suite's server cannot change a file between two visits. Like GitHub Pages, it tells the
 * browser to keep things for ten minutes. */
import { test as base, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const read = p => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8');
const SW = read('sw.js').replace(/https:\/\/cdn\.jsdelivr\.net[^']*/, '/vendor.js');
const HTML = read('index.html').replace(/const SUPABASE_URL\s*=\s*'[^']*';/, "const SUPABASE_URL = '';")
  .replace(/<script src="https:\/\/cdn\.jsdelivr[^>]*><\/script>/, '').replace(/<link[^>]*fonts\.g[^>]*>/g, '');
const WORDS = {
  fields: [1, 2].map(i => ({ id: i, name: `Field ${i}`, ink: '#C9922F', note: 'A field.', sort: i })),
  words: Array.from({ length: 60 }, (_, i) => ({ w: `word${String.fromCharCode(97 + i / 26, 97 + i % 26)}`, f: 1 + i % 2,
    p: 'noun', d: 'A meaning.', e: 'A sentence.', a: 'كلمة' }))
};
/* The new one draws a taller heading, so that a place kept as a number would be the wrong place. */
const publish = n => HTML.replace('const VERSION =', `document.documentElement.dataset.v = '${n}'; const VERSION =`)
  .replace('</style>', `.sec-head{padding-top:${n * 90}px}</style>`);

const test = base.extend({
  site: async ({ page }, use) => {
    const now = { html: publish(1), status: 200, asked: 0, keep: 'max-age=600', hold: null };
    const server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      const send = (type, body, status = 200) => res.writeHead(status, { 'content-type': type + ';charset=utf-8', 'cache-control': now.keep }).end(body);
      if (path === '/') {
        now.asked++;
        if (!now.hold || req.headers['sec-fetch-mode'] !== 'navigate') return send('text/html', now.html, now.status);
        const old = now.html;                          // half of it now, the rest when it is let go
        res.writeHead(200, { 'content-type': 'text/html;charset=utf-8', 'cache-control': now.keep }).write(old.slice(0, 5000));
        return now.hold.push(() => res.end(old.slice(5000)));
      }
      if (path === '/sw.js') return send('text/javascript', SW);
      if (path === '/words.json') return send('application/json', read('words.json'));
      send('text/plain', 'not found', 404);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    now.url = `http://127.0.0.1:${server.address().port}/`;
    await page.addInitScript(({ words, fields }) => {
      if (localStorage.getItem('vocab-seeded-local')) return;
      localStorage.setItem('vocab-seeded-local', '1');
      localStorage.setItem('vocab-pack-local', JSON.stringify({ words, corrections: [] }));
      localStorage.setItem('vocab-fields-local', JSON.stringify(fields));
    }, WORDS);
    await page.setViewportSize({ width: 1194, height: 834 });
    /* installed, and opened once more so that the worker is the one answering */
    await page.goto(now.url); await card(page).first().waitFor();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.reload(); await card(page).first().waitFor();
    await use(now);
    await new Promise(r => { server.close(r); server.closeAllConnections(); });
  }
});
const card = page => page.locator('#book .card');
const button = page => page.getByRole('button', { name: 'New version' });
const version = page => page.evaluate(() => document.documentElement.dataset.v);
/* away, and back a while later */
async function comeBack(page, site) {
  const n = site.asked;
  await page.evaluate(() => { newerAsked = 0; document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => site.asked, { message: 'nobody asked for a newer one' }).toBeGreaterThan(n);
  await page.waitForTimeout(250);
}

/* Fault: an update was seen on the opening after next, and not at all by an iPad that only ever
   wakes the page it had. */
test('coming back offers a published version, and one press brings it', async ({ page, site }) => {
  await comeBack(page, site);
  await expect(button(page), 'offered with nothing published').toBeHidden();
  site.html = publish(2);
  await page.evaluate(() => { window.__same = true; });
  await comeBack(page, site);
  await expect(button(page)).toBeVisible();
  expect(await page.evaluate(() => window.__same), 'the page reloaded by itself').toBe(true);
  await button(page).click();
  await expect.poll(() => version(page), { message: 'the press brought back the old one' }).toBe('2');
  await comeBack(page, site);
  await expect(button(page), 'still offered after it was taken').toBeHidden();
});

/* Fault: seen once in some two hundred runs, on a busy machine. The opening's own copy, asked for
   before the publish, was kept after the new one, and the press brought back the old version. Here
   it is held until the new one is in. no-store and
   half sent, or the browser itself makes the second wait for the first. */
test('an older copy that comes in late does not replace the new one', async ({ page, site }) => {
  Object.assign(site, { keep: 'no-store', hold: [] });
  await page.reload();
  await expect.poll(() => site.hold.length).toBe(1);
  site.html = publish(2);
  await comeBack(page, site);
  await expect(button(page)).toBeVisible();
  site.hold[0](); site.hold = null;
  await page.waitForTimeout(400);
  await button(page).click();
  await expect.poll(() => version(page), { message: 'the press brought back the old one' }).toBe('2');
});

/* Fault feared: the same crossing in the page, where a late answer from before the publish took the
   button away again. */
test('a late answer from before the publish does not take the button away', async ({ page, site }) => {
  await page.evaluate(() => { const real = fetch; window.fetch = (u, o) => { const r = real(u, o);
    return u === location.pathname && !window.__late ? (window.__late = r.then(async x => { const t = await x.text(); await new Promise(ok => { window.__let = ok; }); return new Response(t); })) : r; }; });
  await comeBack(page, site);
  site.html = publish(2);
  await comeBack(page, site);
  await expect(button(page)).toBeVisible();
  await page.evaluate(() => __let());
  await page.waitForTimeout(300);
  await expect(button(page)).toBeVisible();
});

test('opening the booklet offers it too, on the first opening', async ({ page, site }) => {
  site.html = publish(2);
  await page.reload();
  await expect(button(page)).toBeVisible();
  expect(await version(page), 'the page waited for the network').toBe('1');
});

/* Fault feared: an update that costs the reader their place. */
test('the card, its height, the search, the marks and the field are all as they were', async ({ page, site }) => {
  site.html = publish(2);
  await comeBack(page, site);
  await page.click('[data-field="2"]');
  await page.click('#lensbtn'); await page.click('[data-filter="todo"]'); await page.keyboard.press('Escape');
  await page.fill('#q', 'word');
  const one = page.locator('#f2 .card').nth(20);
  await one.scrollIntoViewIfNeeded(); await one.locator('.word').click();
  await page.mouse.wheel(0, 60); await page.waitForTimeout(300);
  const state = () => page.evaluate(() => { const c = document.querySelector('.card.open'); return { open: c?.dataset.w,
    top: c && Math.round(c.getBoundingClientRect().top), q: qBox.value, mark: markFilter, field: fieldFilter,
    seen: [...document.querySelectorAll('#book .card')].filter(c => c.getClientRects().length).length }; });
  const was = await state();
  expect(was.open).toBeTruthy();
  await button(page).click();
  await expect.poll(() => version(page)).toBe('2');
  await expect.poll(state).toEqual(was);
});

test('with no card open the page is still at the same card', async ({ page, site }) => {
  site.html = publish(2);
  await comeBack(page, site);
  await page.evaluate(() => scrollTo({ top: 1500, behavior: 'instant' }));
  const top = () => page.evaluate(() => { const c = topCard(); return [c.dataset.w, Math.round(c.getBoundingClientRect().top)]; });
  const was = await top();
  await button(page).click();
  await expect.poll(() => version(page)).toBe('2');
  await expect.poll(top).toEqual(was);
});

/* Fault feared: words pasted into Add, not saved yet, gone with the reload. And kept for one reload
   only: the next is the reader's own. */
test('what was pasted into Add and not saved is still there', async ({ page, site }) => {
  site.html = publish(2);
  await comeBack(page, site);
  await page.evaluate(() => { document.getElementById('raw').value = 'sonder, petrichor'; });
  await button(page).click();
  await expect.poll(() => version(page)).toBe('2');
  await expect(page.locator('#raw')).toHaveValue('sonder, petrichor');
  expect(await page.evaluate(() => sessionStorage.getItem('vocab-back'))).toBe(null);
});

/* Fault feared: a button that never goes away, or that offers something that is not the booklet. */
test('an error, a sign-in page, no network, or an extension is not a new version', async ({ page, site }) => {
  await page.evaluate(() => { const s = document.createElement('style'); s.textContent = 'x{}'; document.head.prepend(s); });
  await comeBack(page, site);
  await expect(button(page), "an extension's own style").toBeHidden();
  Object.assign(site, { html: publish(2), status: 503 });
  await comeBack(page, site);
  await expect(button(page), 'a server in trouble').toBeHidden();
  Object.assign(site, { html: '<!doctype html><script>pay()</script>', status: 200 });
  await comeBack(page, site);
  await expect(button(page), 'a page that is not the booklet').toBeHidden();
  await page.reload();
  await card(page).first().waitFor({ timeout: 4000 });
});

test('it is offered over the book and nowhere else', async ({ page, site }) => {
  site.html = publish(2);
  await comeBack(page, site);
  for (const room of ['add', 'you']) {
    await page.click(`.dest[data-dest="${room}"]`);
    await expect(button(page), room).toBeHidden();
  }
  await page.click('.dest[data-dest="book"]');
  await expect(button(page)).toBeVisible();
  await page.click('.dest[data-dest="study"]');
  const reached = await page.evaluate(() => { const r = document.querySelector('#newer button').getBoundingClientRect();
    return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).closest('#newer'); });
  expect(reached, 'over Study').toBe(false);
});

for (const [name, width, height] of [['phone', 390, 844], ['tablet upright', 834, 1112], ['tablet sideways', 1194, 834], ['laptop', 1440, 900]])
  test(`it floats over the bottom of the book and moves nothing: ${name}`, async ({ page, site }) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo({ top: 600, behavior: 'instant' }));
    const cards = () => page.evaluate(() => [scrollY, document.documentElement.scrollHeight, topCard().getBoundingClientRect().top]);
    const was = await cards();
    site.html = publish(2);
    await comeBack(page, site);
    await expect(button(page)).toBeVisible();
    expect(await cards(), 'the book moved').toEqual(was);
    const at = () => page.evaluate(() => {
      const r = document.querySelector('#newer button').getBoundingClientRect(), s = document.querySelector('.stage').getBoundingClientRect(),
        n = document.querySelector('.nav').getBoundingClientRect(), floor = innerWidth < 720 ? n.top : innerHeight;
      return { off: Math.abs(r.x + r.width / 2 - (s.x + s.width / 2)), gap: floor - r.bottom,
        hit: !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).closest('#newer') };
    });
    const mid = await at();
    expect(mid.off, 'not in the middle of the book').toBeLessThan(2);
    expect(mid.gap).toBeGreaterThan(8); expect(mid.gap).toBeLessThan(40);
    expect(mid.hit, 'something lies over it').toBe(true);
    /* one card left by the search: the button stays at the bottom and does not come up to it */
    await page.fill('#q', 'wordab');
    expect((await at()).gap, 'came up the page after a short book').toBeLessThan(150);
  });
