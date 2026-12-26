/* Puzzle Master: game hamesha server se (network-first), offline ho to aakhri saved copy.
   localStorage / IndexedDB (player progress) ko nahi chhota. */
const CACHE = 'puzzle-master-sw-fix2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith('puzzle-master') && k !== CACHE).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || req.mode !== 'navigate') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const key = req.url.split('?')[0];
    try {
      let res = await fetch(req.url, { cache: 'no-store', credentials: 'same-origin' });
      /* Cloudflare Pages .html ko redirect karta hai; redirected response navigation me ERR_FAILED deta hai. */
      if (res.redirected) res = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy)).catch(() => {}));
      }
      return res;
    } catch (err) {
      return (await caches.match(key)) || Response.error();
    }
  })());
});
