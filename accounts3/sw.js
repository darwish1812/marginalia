/* Marginalia — the offline shell.
 *
 * The booklet has always kept its words in localStorage, so the data survived losing
 * signal. The *app* did not: with no network, Chrome could not fetch index.html, so you
 * got the error page and the words sat in storage with nothing able to read them. This
 * file is the fix, and it is the whole of it — no build step, no bundler, one script.
 *
 * What it does NOT touch, and why that matters more than what it does:
 *
 *   - Anything that is not a GET. A POST to /run or /test is a thing happening in the
 *     world; replaying one from a cache would charge an allowance twice.
 *   - Anything on another origin except the one script the page cannot start without.
 *     Supabase auth, the REST rows and the Edge Functions all go straight to the network,
 *     every time. A cached session or a cached row is a lie about somebody's account, and
 *     a cached 401 is worse.
 *
 * Strategy is stale-while-revalidate for everything it does handle but the scripts: answer from the cache
 * at once, fetch in the background, and keep what comes back for next time. That was
 * chosen over a version-named cache on purpose. This project has no build step and nobody
 * to remember to bump a number, so a cache keyed on a version would have gone stale the
 * first time somebody published without touching it — and stale forever, silently. This
 * way a publish reaches a reader on their next open, without anyone remembering anything.
 *
 * Our own scripts are the other way round: the network first, and the copy when it fails. Only a
 * video call uses them, and they are asked for when it starts, so "fresh next time" meant fresh on
 * the call after next. A fix to the call was live, and the next call on every device still had the
 * fault. A call needs the network anyway, so there is little to wait for that it would not.
 */

const CACHE = 'marginalia-shell';

/* The shell: everything needed to open the booklet and read what is already in it.
   Not img/ beyond the three the starter pack draws — the rest arrive on demand and are
   kept by the handler below the first time they are seen. */
const SHELL = [
  './',
  'index.html',
  'manifest.json',
  'words.json',
  'packs/business.json',
  'packs/academic.json',
  'icon.svg',
  'icon-32.png',
  'icon-512.png',
  'icon-512-maskable.png',
  'apple-touch-icon.png',
  'img/radish.svg',
  'img/rodent.svg',
  'img/porridge.svg',
];

/* The one cross-origin file worth holding. Without supabase-js the page throws on load
   rather than falling back to local mode, so an offline open would fail for a reason that
   has nothing to do with being offline. Fetched no-cors, so what lands is opaque — it
   cannot be read here, only handed back, which is all that is wanted. */
const VENDOR = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';

/* The gateway console is not the booklet and must never be served from here. Its scope is
   the whole origin, so without this it cached admin.html like anything else and handed back
   yesterday's copy on every first load — a page whose whole job is to show the live state
   of the providers, the switches and the budget, a version behind. It is also useless
   offline: every control on it is a call to the gateway. Always network. */
const isConsole = url => /(^|\/)admin\.html$/.test(url.pathname);

const isPage = url => /(^|\/)(index\.html)?$/.test(url.pathname);
/* The page is fetched twice at an opening: behind the copy, and when the booklet asks. The one asked
   for first was sometimes kept last, over a newer one, and "New version" then brought back the old.
   So each takes a number, and one that comes in behind a later one is not kept. Read to the end
   first: a slow body would otherwise be overtaken while it was being written. */
let turns = 0;
const kept = new Map();
async function keepPage(req, res, turn) {
  const body = await res.text(), path = new URL(req.url).pathname;
  if (turn < (kept.get(path) || 0)) return;
  kept.set(path, turn);
  await (await caches.open(CACHE)).put(req, new Response(body, { headers: { 'content-type': res.headers.get('content-type') || 'text/html' } }));
}
const isScript = url => /\.js$/.test(url.pathname);
const SCRIPT_MS = 4000;      /* a network that has not answered by then is taken for none */

/* Handed over with its ten minutes still on it, a script was used again by the browser after a
   reload without this worker being asked at all. */
const askAgain = res => new Response(res.body, { status: res.status, statusText: res.statusText,
  headers: { 'content-type': res.headers.get('content-type') || '', 'cache-control': 'no-cache' } });

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    /* One at a time rather than addAll: addAll is all-or-nothing, so a single file renamed
       in the booklet would leave a reader with no offline shell at all and no clue why. */
    await Promise.all(SHELL.map(u => cache.add(u).catch(() => {})));
    /* fetch-then-put, not cache.add. add() runs the response through the same check as a
       normal request and rejects anything outside 2xx — and an opaque response has status
       0, so add() threw every time and the one file that cannot be missed was the one file
       never stored. It failed silently because this line catches, which is right for a
       CDN that may be down and was wrong for a bug. */
    await fetch(VENDOR, { mode: 'no-cors' })
      .then(res => cache.put(VENDOR, res))
      .catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(k => k !== CACHE).map(k => caches.delete(k)));
    /* Evict anything the earlier version of this worker cached that it should not have.
       The cache name has not changed, so nothing above would have removed it. */
    const cache = await caches.open(CACHE);
    for (const req of await cache.keys()) {
      if (isConsole(new URL(req.url))) await cache.delete(req);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const mine = url.origin === self.location.origin;
  if (!mine && req.url !== VENDOR) return;      // Supabase, and anything else, goes out.
  if (mine && isConsole(url)) return;           // the console is always live

  /* The booklet asking whether it is still the newest. Nothing else fetches the page by script.
     Asked of the network, and kept before it is answered, so that the reload it leads to gets
     the new one: answered from the copy like the rest, it could only ever say "still the newest". */
  if (mine && req.mode !== 'navigate' && req.cache === 'no-cache' && isPage(url)) {
    const turn = ++turns;
    e.respondWith((async () => {
      const res = await fetch(req);
      /* a network's own sign-in page also answers ok, and would be kept as the booklet */
      if (res.ok && (await res.clone().text()).includes('id="book"')) await keepPage(req, res.clone(), turn);
      return res;
    })());
    return;
  }

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });

    /* no-cache: GitHub Pages lets a file be kept for ten minutes, and the browser's own copy would
       be handed back here as if it had come from the network. */
    const script = mine && isScript(url);
    const page = mine && isPage(url), turn = page ? ++turns : 0;
    const live = fetch(req, script ? { cache: 'no-cache' } : {}).then(res => {
      /* An opaque response has status 0 and is still worth keeping — that is what a no-cors
         fetch of the vendor script looks like. A real error is not. */
      if (res && (res.ok || res.type === 'opaque')) (page ? keepPage(req, res.clone(), turn) : cache.put(req, res.clone())).catch(() => {});
      return res;
    }).catch(() => null);

    if (script) {
      const now = await (hit ? Promise.race([live, new Promise(r => setTimeout(r, SCRIPT_MS))]) : live);
      const use = now && now.ok ? now : hit || now;
      if (use) return askAgain(use);
    }
    if (hit) return hit;                        // instant, and revalidating behind us
    const res = await live;
    if (res) return res;

    /* Offline, and nothing cached under this exact request. A navigation still has
       somewhere to go: the shell. Anything else legitimately fails. */
    if (req.mode === 'navigate') {
      const shell = await cache.match('index.html') || await cache.match('./');
      if (shell) return shell;
    }
    return new Response('', { status: 504, statusText: 'offline' });
  })());
});
