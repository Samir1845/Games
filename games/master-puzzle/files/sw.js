/* Puzzle Master: newest version from the server first, saved copy if the network is slow or off. */
const CACHE='pm-page-1';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.mode!=='navigate'||!/\/puzzle-master(\.html)?$/.test(u.pathname))return;
  const key=u.origin+u.pathname;
  const net=(async()=>{
    const r=await fetch(key,{cache:'no-cache'}); // unchanged file = tiny 304 reply
    if(!r.ok)throw new Error('server');
    const res=new Response(await r.blob(),{headers:r.headers});
    await (await caches.open(CACHE)).put(key,res.clone());return res;
  })();
  e.waitUntil(net.catch(()=>{}));
  e.respondWith((async()=>{
    const old=await (await caches.open(CACHE)).match(key);
    if(!old)return net.catch(()=>fetch(e.request));
    return Promise.race([net.catch(()=>old),new Promise(ok=>setTimeout(()=>ok(old),2000))]);
  })());
});
