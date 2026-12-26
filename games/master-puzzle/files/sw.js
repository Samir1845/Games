/* Puzzle Master: always open the saved version. A new one is used only after "Update Now". */
const PRE='puzzle-master-pm-v', PAGE=new URL('puzzle-master.html',self.registration.scope).href;
const num=k=>+k.slice(PRE.length)||0;
async function names(){return (await caches.keys()).filter(k=>k.startsWith(PRE)).sort((a,b)=>num(b)-num(a))}
async function saved(){for(const k of await names()){const r=await (await caches.open(k)).match(PAGE);if(r)return r}}
async function install(){
  const r=await fetch(PAGE,{cache:'no-store'});if(!r.ok)throw new Error('offline');
  const html=await r.text(), m=html.match(/var CURRENT='pm-v(\d+)'/);if(!m)throw new Error('not the game');
  const res=new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8'}});
  await (await caches.open(PRE+m[1])).put(PAGE,res.clone());return res;
}
self.addEventListener('install',e=>e.waitUntil((async()=>{await install();await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of (await names()).slice(1))await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('fetch',e=>{
  if(e.request.mode!=='navigate')return;
  if(!/\/puzzle-master(\.html)?$/.test(new URL(e.request.url).pathname))return;
  e.respondWith((async()=>await saved()||await install().catch(()=>fetch(e.request)))());
});
