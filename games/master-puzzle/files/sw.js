/* Puzzle Master only. Cache names are namespaced so this worker cannot delete other games' caches. */
const VERSION='pm-v7';
const CACHE='puzzle-master-'+VERSION;
const SHELL=['./puzzle-master.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png'];
const GAME=new URL('./puzzle-master.html',self.location).href;
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>Promise.allSettled(SHELL.map(path=>cache.add(path)))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(name=>name.startsWith('puzzle-master-')&&name!==CACHE).map(name=>caches.delete(name)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return; // Never intercept ads or third-party requests.
  if(request.mode==='navigate'){
    if(!/\/puzzle-master(?:\.html)?$/.test(url.pathname))return;
    event.respondWith(fetch(request).then(response=>{
      if(response&&response.ok&&!response.redirected){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(GAME,copy)).catch(()=>{});}
      return response;
    }).catch(()=>caches.open(CACHE).then(cache=>cache.match(GAME)).then(cached=>cached||Response.error())));
    return;
  }
  event.respondWith(caches.open(CACHE).then(async cache=>{
    const cached=await cache.match(request);
    const network=fetch(request).then(response=>{
      if(response&&response.ok){const copy=response.clone();cache.put(request,copy).catch(()=>{});}
      return response;
    });
    return cached||network;
  }));
});
