/* Puzzle Master service worker: makes the game installable and open offline. Bump VER to force an update.
   Note: the folder URL "./" is never cached (on the host it can answer with the store page). */
const VER='pm-v5',SHELL=['./puzzle-master.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png'];
const GAME=new URL('./puzzle-master.html',self.location).href;
self.addEventListener('install',e=>{e.waitUntil(caches.open(VER).then(c=>Promise.allSettled(SHELL.map(u=>c.add(u)))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==VER).map(n=>caches.delete(n)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return; // ads and other sites are never touched
  if(r.mode==='navigate'){ // page: network first (updates arrive), cache when offline. Folder or wrong URLs always open the game itself.
    const u=new URL(r.url),isGame=/puzzle-master\.html$/.test(u.pathname);
    if(!isGame){e.respondWith(Response.redirect(GAME,302));return}
    e.respondWith(fetch(r).then(res=>{const cp=res.clone();caches.open(VER).then(c=>c.put(GAME,cp));return res}).catch(()=>caches.match(GAME)));
    return}
  e.respondWith(caches.match(r).then(m=>{const net=fetch(r).then(res=>{if(res&&res.ok){const cp=res.clone();caches.open(VER).then(c=>c.put(r,cp))}return res}).catch(()=>m);return m||net}));
});
