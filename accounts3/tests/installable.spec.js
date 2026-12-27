/* What makes this an app rather than a page it can be installed from.
 *
 * None of it is visible in the booklet, which is exactly why it needs pinning: a manifest
 * naming an icon that was never published, or a shell listing a file that has been renamed,
 * fails silently on somebody else's phone weeks later.
 */
import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const at = p => fileURLToPath(new URL('../' + p, import.meta.url));
const read = p => readFileSync(at(p), 'utf8');

const MANIFEST = JSON.parse(read('manifest.json'));

/* The fault: an icon entry is a promise that a file exists at that path. Nothing checks it
   at build time, because there is no build. */
test('every icon the manifest names is actually there', () => {
  expect(MANIFEST.icons.length).toBeGreaterThan(0);
  for (const i of MANIFEST.icons)
    expect(existsSync(at(i.src)), `${i.src} is named in the manifest and not in the repo`).toBe(true);
});

/* The fault: with no maskable icon Android shrinks the whole image into a white circle —
   the sad little stamp that marks a badly packaged app. One is enough; it only has to be
   there for the launcher to stop guessing. */
test('one icon is drawn to be cropped', () => {
  const maskable = MANIFEST.icons.filter(i => String(i.purpose).split(/\s+/).includes('maskable'));
  expect(maskable.length, 'no maskable icon, so a launcher will letterbox the lot').toBe(1);
  expect(maskable[0].sizes).toBe('512x512');
  expect(maskable[0].type).toBe('image/png');
});

/* The fault: black-translucent runs the page under an iPhone's clock, where iOS 26 blurs it. It
   reads like a harmless nicety, and was put here as one, so it is the kind of line that returns. */
test('the page does not claim the space behind the clock', () => {
  expect(read('index.html')).not.toMatch(/<meta[^>]*apple-mobile-web-app-status-bar-style/);
});

/* The fault: `id` resolves against the ORIGIN, not the manifest. This booklet lives in a
   subdirectory of a github.io account that hosts other things, so an id of "/" or "./"
   would claim the whole origin and collide with them. Absent is correct — start_url then
   serves as the identity, and that is unique. */
test('no id is claimed', () => {
  expect(MANIFEST.id).toBeUndefined();
});

const SW = read('sw.js');

/* The fault this exists to prevent is the expensive one: a cached POST would let a reply
   that was paid for once be served twice, and a cached Supabase response is a lie about
   somebody's account — a stale session, a stale row, or a 401 that has stopped being true. */
test('the worker refuses anything but same-origin GETs', () => {
  expect(SW).toContain("req.method !== 'GET'");
  expect(SW).toMatch(/url\.origin\s*===\s*self\.location\.origin/);
  expect(SW, 'Supabase must never be answered from a cache').not.toContain('supabase.co');
});

/* The fault: the shell lists paths by hand, and a renamed file leaves a reader with a
   worker that installs happily and cannot open the booklet offline. */
test('every file the shell precaches is actually there', () => {
  const list = SW.slice(SW.indexOf('const SHELL'), SW.indexOf('];', SW.indexOf('const SHELL')));
  const paths = [...list.matchAll(/'([^']+)'/g)].map(m => m[1]).filter(p => p !== './');
  expect(paths.length).toBeGreaterThan(5);
  for (const p of paths)
    expect(existsSync(at(p)), `${p} is precached by sw.js and not in the repo`).toBe(true);
});

/* The fault: index.local.html is a copy of index.html with the project URL blanked. A
   registration written without this guard installs a worker into the Playwright run and
   starts serving it yesterday's HTML — a flaky suite whose cause nobody would look for. */
test('the worker stays out of the test harnesses', async ({ page }) => {
  const guard = /\.\(local\|test\)\?\.html\$/;
  expect(read('index.html')).toMatch(/serviceWorker.*\n?.*local\|test/);

  await page.goto('/index.local.html');
  await page.waitForTimeout(500);
  const controlled = await page.evaluate(async () =>
    !!navigator.serviceWorker && (await navigator.serviceWorker.getRegistrations()).length > 0);
  expect(controlled, 'the harness registered a service worker').toBe(false);
});

/* The fault: the worker's scope is the whole origin, so it cached admin.html like anything
   else and served the gateway console from disk — a page whose entire job is to show the
   live state of the providers, the switches and the budget, handed back a version behind.
   It is also useless offline: every control on it is a call to the gateway. */
test('the service worker never serves the gateway console', () => {
  expect(SW, 'nothing excludes the console').toContain('isConsole');
  expect(SW, 'the console is precached').not.toContain("'admin.html'");

  /* And that the fetch handler actually consults it. An earlier version of this test only
     proved isConsole existed and behaved, so deleting the one line that calls it left every
     assertion green while the console went back to being served from cache. */
  expect(SW, 'isConsole is defined but never used in the fetch handler')
    .toMatch(/if\s*\([^)]*isConsole\(url\)[^)]*\)\s*return;/);

  /* The rule itself, exercised rather than read. */
  const m = SW.match(/const isConsole = url => (.+);/);
  expect(m, 'isConsole is gone or renamed').not.toBeNull();
  const isConsole = eval('url => ' + m[1].replace(/^url => /, ''));
  for (const p of ['/admin.html', '/marginalia/accounts3/admin.html'])
    expect(isConsole({ pathname: p }), `${p} would be cached`).toBe(true);
  for (const p of ['/index.html', '/', '/packs/business.json', '/words.json'])
    expect(isConsole({ pathname: p }), `${p} would stop being cached`).toBe(false);
});

/* ---------- the worker, running ----------
   Everything above reads sw.js; this runs it. The site is a small one of its own, because what is
   tested is a publish, and the suite's server cannot change a file between two visits. It tells the
   browser to keep things for ten minutes, as GitHub Pages does. */
async function site() {
  const now = { page: 'one', script: 'one', how: 'ok', asked: 0 }, held = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const send = (type, body, status = 200) => res.writeHead(status, { 'content-type': type, 'cache-control': 'max-age=600' }).end(body);
    if (path === '/sw.js') return send('text/javascript', SW.replace(/https:\/\/cdn\.jsdelivr\.net[^']*/, '/vendor.js'));
    if (path === '/') return send('text/html', `<!doctype html><title>${now.page}</title>`);
    if (path === '/anam.js') {
      now.asked++;
      if (now.how === 'broken') return send('text/html', 'no', 503);
      if (now.how === 'stuck') return held.push(res);
      return send('text/javascript', `export const made = '${now.script}';`);
    }
    send('text/plain', 'not found', 404);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { now, url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise(r => { server.close(r); server.closeAllConnections(); }) };
}
const script = page => page.evaluate(async () => (await import('/anam.js')).made);
async function installed(page, s) {
  await page.goto(s.url);
  await page.evaluate(async () => {
    const mine = new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    await navigator.serviceWorker.register('sw.js'); await mine;
  });
  await page.reload();
  expect(await script(page)).toBe('one');
  await expect.poll(() => page.evaluate(async () => !!await caches.match('/anam.js')), { message: 'not kept' }).toBe(true);
}

/* Fault: a fix to the video call was live, and the next call on every device still ran the old
   code. The call's script is asked for only when a call starts, so "fresh on the next open" meant
   fresh on the call after next. The page itself is still answered from the copy, at once. */
test('a published script is used by the very next call', async ({ page }) => {
  const s = await site();
  try {
    await installed(page, s);
    Object.assign(s.now, { script: 'two', page: 'two' });
    await page.reload();
    expect(await page.title(), 'the page waited for the network').toBe('one');
    expect(await script(page), 'the old script').toBe('two');
  } finally { await s.close(); }
});

/* Faults: a script asked for from the network and nowhere else, so that a server that is down, or
   slow, or gone takes the call with it; and an error page kept as if it were the script. */
test('a script that cannot be fetched is the one kept', async ({ page }) => {
  const s = await site();
  try {
    await installed(page, s);
    Object.assign(s.now, { script: 'two' });
    await page.reload();
    expect(await script(page)).toBe('two');
    const asked = s.now.asked;
    s.now.how = 'broken'; await page.reload();
    expect(await script(page), 'a server in trouble').toBe('two');
    s.now.how = 'stuck'; await page.reload();
    const t = Date.now();
    expect(await script(page), 'a network that never answers').toBe('two');
    expect(Date.now() - t).toBeLessThan(8000);
    expect(s.now.asked, 'nobody asked the server').toBe(asked + 2);
  } finally { await s.close(); }
  await page.reload();
  expect(await script(page), 'offline').toBe('two');
});
