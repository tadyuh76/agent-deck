// Talking to the Mac: requests, the live feed, and where in the app we are.
import {useEffect,useState} from 'preact/hooks';
export class Refused extends Error{status=0;changed=false;}
export async function call<T=any>(path:string,body?:unknown,type?:string):Promise<T>{
  let r:Response;
  const signal=AbortSignal.timeout(path==='chats'||path.endsWith('/move')||/^about|\/files$/.test(path)?90000:25000);
  try{r=await fetch('/api/'+path,body===undefined?{signal}:{signal,method:'POST',headers:{'x-deck':'1','content-type':type||'application/json'},body:type?body as Blob:JSON.stringify(body)});}
  catch(error){throw new Refused((error as Error).name==='TimeoutError'?'Your Mac is busy. Check the chat before trying again.':'Can’t reach your Mac.');}
  const value=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Refused(value.error||'Something went wrong. Try again.');e.status=r.status;e.changed=Boolean(value.changed);if(r.status===401)dispatchEvent(new Event('unpaired'));throw e;}
  return value;
}
// Sends a file to the Mac, telling how much of it is there. It gives up only when nothing moves for a minute.
export function upload(file:Blob,name:string,moved:(part:number)=>void,stop:AbortSignal):Promise<{path:string}>{
  return new Promise((resolve,reject)=>{
    const x=new XMLHttpRequest();let timer=0;
    const wait=()=>{clearTimeout(timer);timer=window.setTimeout(()=>x.abort(),60000);},fail=(text:string)=>{clearTimeout(timer);reject(new Refused(text));};
    x.upload.onprogress=e=>{wait();if(e.total)moved(e.loaded/e.total);};
    x.onload=()=>{clearTimeout(timer);let value:any={};try{value=JSON.parse(x.responseText);}catch{}if(x.status===200&&value.path)return resolve(value);if(x.status===401)dispatchEvent(new Event('unpaired'));fail(value.error||'Something went wrong. Try again.');};
    // A file kept in the cloud, or moved since it was picked, cannot always be read.
    x.onerror=()=>{file.slice(0,1).arrayBuffer().then(()=>fail('Can’t reach your Mac.'),()=>fail('This file can’t be read on your phone.'));};
    x.onabort=()=>fail('Can’t reach your Mac.');
    stop.addEventListener('abort',()=>x.abort());
    x.open('POST','/api/upload?name='+encodeURIComponent(name));x.setRequestHeader('x-deck','1');x.setRequestHeader('content-type','application/octet-stream');wait();x.send(file);
  });
}
// ---- Places
const moved=new Set<()=>void>();
const tell=()=>moved.forEach(f=>f());
addEventListener('popstate',tell);
export function go(path:string,replace=false){
  if(path===location.pathname+location.hash)return;
  history[replace?'replaceState':'pushState']({in:replace?Boolean(history.state?.in):true},'',path);tell();
}
export function back(){if(history.state?.in)history.back();else go('/',true);}
export function usePlace(){const [,set]=useState(0);useEffect(()=>{const f=()=>set(n=>n+1);moved.add(f);return()=>{moved.delete(f);};},[]);return {path:location.pathname,hash:decodeURIComponent(location.hash.slice(1))};}
// ---- Live feed: open only while the app is in front, so the Mac knows when to notify.
type Feed={home:(v:any)=>void,chat:(v:any)=>void,online:(v:boolean)=>void};
export function useFeed(chat:string,on:Feed){
  useEffect(()=>{
    let source:EventSource|null=null,timer=0,lost=0,heard=0;
    const stop=()=>{source?.close();source=null;clearTimeout(timer);clearTimeout(lost);};
    const start=()=>{
      stop();if(document.visibilityState!=='visible')return;
      lost=window.setTimeout(()=>on.online(false),5000);
      source=new EventSource('/api/stream'+(chat?'?chat='+encodeURIComponent(chat):''));
      // Back in touch with the Mac: it may have a newer app by now.
      source.onopen=()=>{clearTimeout(lost);heard=Date.now();on.online(true);void navigator.serviceWorker?.getRegistration().then(r=>r?.update()).catch(()=>{});};
      source.addEventListener('home',e=>{heard=Date.now();on.home(JSON.parse((e as MessageEvent).data));});
      source.addEventListener('chat',e=>{heard=Date.now();on.chat(JSON.parse((e as MessageEvent).data));});
      source.onerror=()=>{
        const closed=source?.readyState===2;
        if(!lost||Date.now()-heard>4000){clearTimeout(lost);lost=window.setTimeout(()=>on.online(false),2500);}
        if(closed){source?.close();source=null;timer=window.setTimeout(start,1500);fetch('/api/me').then(r=>r.json()).then(m=>{if(m.paired===false)dispatchEvent(new Event('unpaired'));}).catch(()=>{});}
      };
    };
    const seen=()=>document.visibilityState==='visible'?start():stop();
    start();document.addEventListener('visibilitychange',seen);addEventListener('online',start);
    return()=>{stop();document.removeEventListener('visibilitychange',seen);removeEventListener('online',start);};
  },[chat]);
}
export const keep={get:(k:string)=>{try{return localStorage.getItem(k)||'';}catch{return '';}},set:(k:string,v:string)=>{try{v?localStorage.setItem(k,v):localStorage.removeItem(k);}catch{}}};
