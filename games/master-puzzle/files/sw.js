/* Puzzle Master only. Cache names are namespaced so this worker cannot delete other games' caches.
   The game is served from the saved copy. A new version is applied only by the in-app Update button. */
const PREFIX='puzzle-master-pm-v';
const ASSETS='puzzle-master-assets';
const SHELL=['./manifest.webmanifest','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png'];
const GAME=new URL('./puzzle-master.html',self.location).href;
const num=name=>Number(name.slice(PREFIX.length));

async function gameCaches(){
  const names=await caches.keys();
  return names.filter(n=>n.startsWith(PREFIX)&&/^\d+$/.test(n.slice(PREFIX.length))).sort((a,b)=>num(b)-num(a));
}
/* Newest saved game. Older game caches are removed once a newer copy exists. */
async function savedGame(){
  let found;
  for(const name of await gameCaches()){
    if(found){await caches.delete(name);continue;}
    found=await (await caches.open(name)).match(GAME);
  }
  return found;
}
async function store(response){
  if(response&&response.ok&&!response.redirected)await (await caches.open(PREFIX+'0')).put(GAME,response.clone());
}
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const assets=await caches.open(ASSETS);
    await Promise.allSettled(SHELL.map(p=>assets.add(p)));
    let have=false;
    for(const name of await gameCaches()){if(await (await caches.open(name)).match(GAME)){have=true;break;}}
    if(!have)await fetch(GAME,{cache:'reload'}).then(store).catch(()=>{});
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{event.waitUntil(self.clients.claim());});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return; // Never intercept ads or third-party requests.
  const isGame=/\/puzzle-master(?:\.html)?$/.test(url.pathname);
  if(request.mode==='navigate'){
    if(!isGame)return;
    event.respondWith(savedGame().then(async cached=>{
      if(cached)return cached;
      const response=await fetch(request);
      await store(response).catch(()=>{});
      return response;
    }));
    return;
  }
  // Update check and update download must always come straight from the server.
  if(isGame||url.pathname.endsWith('/puzzle-update.json'))return;
  if(!SHELL.some(p=>new URL(p,self.location).pathname===url.pathname))return;
  event.respondWith(caches.open(ASSETS).then(async cache=>(await cache.match(request))||fetch(request)));
});
