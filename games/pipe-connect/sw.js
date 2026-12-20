/* Pipe Master service worker: keeps the game and its icons available offline. Bump V to force an update. */
const V='pipe-master-v2',DIR='/games/pipe-connect/',HOME=DIR+'pipe_connect.html',
SHELL=[HOME,DIR+'files/manifest.webmanifest',DIR+'files/icon-192.png',DIR+'files/icon-512.png',DIR+'files/icon-maskable-512.png',DIR+'files/apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.allSettled(SHELL.map(u=>c.add(u)))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;            /* ads and other sites are never touched */
  if(r.mode==='navigate'){                                             /* page: newest from network, cached copy when offline */
    e.respondWith(fetch(r).then(res=>{if(res.ok){const c=res.clone();caches.open(V).then(x=>x.put(HOME,c))}return res}).catch(()=>caches.match(HOME)));return}
  e.respondWith(caches.match(r).then(hit=>{                            /* files: cached copy first, refreshed in the background */
    const net=fetch(r).then(res=>{if(res.ok){const c=res.clone();caches.open(V).then(x=>x.put(r,c))}return res}).catch(()=>hit);
    return hit||net}))});
