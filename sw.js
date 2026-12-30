/* Angel Collection — offline shell cache. products.json is always network-first
   so customers see Mama's newest products. The SHOP SHELL (the page and
   the code) is network-first too: a returning phone must get the newest
   build on its next visit, not a cached old one. A cache-first shell is
   how an old build kept being served for hours after a fix was pushed.
   Only photos, icons and fonts stay cache-first.
   IMPORTANT: the shell and products fetches use cache:'no-store', so
   they bypass the browser's HTTP cache entirely (GitHub Pages sends
   max-age=600, which kept serving a stale copy for 10 minutes after a
   deploy even though the worker is network-first). The worker still
   keeps its own copy for the offline fallback. */
const CACHE = 'angel-collection-v18';
const SHELL = ['index.html', 'app.js', 'products.json', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable.png'];
self.addEventListener('install', e => {
  /* Cache each shell file on its own, so one file being briefly
     unavailable does not fail the whole install and leave the old
     worker in charge. */
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.pathname.endsWith('products.json')) {
    e.respondWith(fetch(e.request, {cache: 'no-store'}).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request)));
    return;
  }
  /* Network-first for the shell: the page itself and the code. If the
     phone is offline, the cached copy is the fallback. */
  const isShell = e.request.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/app.js');
  if (isShell) {
    e.respondWith(fetch(e.request, {cache: 'no-store'}).then(res => {
      if (res.ok && url.origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    if (res.ok && url.origin === location.origin) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
    }
    return res;
  })));
});
