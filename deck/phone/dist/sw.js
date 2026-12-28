// Keeps the app's shell on the phone, and shows what the Mac has to say.
const CACHE='deck-4c9b1cd8e5',FILES=["/","/a/main-qz9ev0re.js","/a/style-9aee23ef.css","/a/inter-latin.woff2","/a/inter-latin-ext.woff2","/a/inter-vietnamese.woff2","/icon-192.png"];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(all=>Promise.all(all.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api/'))return;
  // The Mac's own copy when it answers in time, so a new version shows at once; the saved one otherwise.
  if(e.request.mode==='navigate')e.respondWith(fetch('/',{signal:AbortSignal.timeout(1500),cache:'no-store'}).then(r=>{if(!r.ok)throw new Error();return r;}).catch(()=>caches.match('/').then(hit=>hit||fetch(e.request))));
  else e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request)));
});
self.addEventListener('push',e=>{
  const n=e.data?.json()||{};
  e.waitUntil((async()=>{
    const pages=await self.clients.matchAll({type:'window'});
    if(n.chat&&pages.some(p=>p.visibilityState==='visible'))return;
    await self.registration.showNotification(n.title||'Agent Deck',{body:n.body||'',tag:n.tag,renotify:Boolean(n.tag),icon:'/icon-192.png',badge:'/badge.png',data:n,requireInteraction:Boolean(n.needs),actions:n.mark?[{action:'yes',title:'Yes'},{action:'no',title:'No'}]:[]});
  })());
});
self.addEventListener('notificationclick',e=>{
  const n=e.notification.data||{};e.notification.close();
  const path=n.chat?'/c/'+n.chat:'/';
  const show=async()=>{const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});const page=pages[0];if(page){page.postMessage({open:path});return page.focus();}return self.clients.openWindow(path);};
  if(!e.action)return e.waitUntil(show());
  // Answered from the notification: only if the same question is still up.
  e.waitUntil(fetch('/api/chats/'+n.chat+'/choose',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-deck':'1'},body:JSON.stringify({mark:n.mark,option:e.action==='yes'?n.yes:n.no})})
    .then(async r=>{if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||'');})
    .catch(error=>self.registration.showNotification(n.title,{body:error.message||'Your answer did not reach the Mac. Tap to open the chat.',tag:n.tag,icon:'/icon-192.png',badge:'/badge.png',data:{chat:n.chat,title:n.title,tag:n.tag}})));
});
