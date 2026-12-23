/* Pipe Master: open the saved version; a new one is used only after "Update Now". */
const PRE='pipe-master-pm-v',num=k=>+k.slice(PRE.length)||0,key=u=>{u=new URL(u);return u.origin+u.pathname};
const names=async()=>(await caches.keys()).filter(k=>k.startsWith(PRE)).sort((a,b)=>num(b)-num(a));
async function saved(u){for(const k of await names()){const r=await (await caches.open(k)).match(key(u));if(r)return r}}
async function grab(u){const r=await fetch(key(u),{cache:'no-store'}),t=await r.clone().text(),m=r.ok&&t.match(/var CURRENT='pm-v(\d+)'/);if(!m)return r;
  const res=new Response(t,{headers:{'Content-Type':'text/html; charset=utf-8'}});await (await caches.open(PRE+m[1])).put(key(u),res.clone());return res}
self.addEventListener('install',e=>e.waitUntil((async()=>{for(const c of await self.clients.matchAll({includeUncontrolled:true}))await grab(c.url).catch(()=>{});await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith((async()=>await saved(e.request.url)||await grab(e.request.url).catch(()=>fetch(e.request)))())});
