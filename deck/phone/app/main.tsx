import {render} from 'preact';
import {memo} from 'preact/compat';
import {useEffect,useMemo,useRef,useState} from 'preact/hooks';
import {Icon,Logo,Sheet,Spin,Switch,Toast,ago,failed,folderColor,hold,onImage,until} from './parts';
import {back,call,go,keep,useFeed,usePlace} from './net';
import {AccountList,Bar,useAccounts} from './accounts';
import {Browse,FileView} from './file';
import {Tuner,effortName,useModels,type Choice} from './tune';
import {Chat,firsts,Grow,Menu,FileButton,FileRow,ScreenView,merge,useFiles,withFiles,type ChatData} from './chat';

type Row={id:string,title:string,account:{slot:string,name:string,provider:string,color:string},tool:string,folder:string,state:string,text:string,by:string,activity:string,at:number,since:number,tab:string};
type Tab={id:string,name:string,chats:string[],folders:{path:string,name:string}[]};
const GROUPS:[string,string][]=[['needs','Needs you'],['working','Working'],['ready','Ready']];
const clock=(a:string)=>a.match(/(\d+h )?(\d+m )?\d+s\b|\d+m\b/)?.[0]||'';

const when=(c:Row)=>c.state==='working'?clock(c.activity)||ago(c.at):ago(c.at);
const ChatRow=memo(function ChatRow({c,time}:{c:Row,time:string}){
  return <button class={'chat-row '+c.state} onClick={()=>go('/c/'+c.id)}>
    <span class="face"><Logo of={c.account.provider} size={22}/>{c.state==='working'&&<i class="ring"/>}{c.state==='needs'&&<i class="flag"/>}</span>
    <span class="grow">
      <span class="line"><b>{c.title}</b><time>{time}</time></span>
      <span class="line"><em style={{color:folderColor(c.folder)}}>{c.folder}</em><span class="said-last">{c.by==='user'&&<i>You </i>}{c.text.replace(/[*`#_]{1,3}/g,'')}</span><span class="who tint" style={{'--a':c.account.color} as any}>{c.account.name}</span></span>
    </span>
  </button>;
},(a,b)=>a.time===b.time&&JSON.stringify(a.c)===JSON.stringify(b.c));

// Left as it is while something else is on top of it.
const Home=memo(function Home({home,hidden,me,setMe}:{me:any,setMe:(m:any)=>void,home:{chats:Row[],tabs:Tab[]}|null,hidden:boolean}){
  const [q,setQ]=useState(''),[tab,setTab]=useState(()=>keep.get('tab')),[saved,setSaved]=useState<Row[]|null>(null),[open,setOpen]=useState(()=>keep.get('earlier')==='1'),[tick,setTick]=useState(0);
  useEffect(()=>{const t=setInterval(()=>setTick(n=>n+1),30000);return()=>clearInterval(t);},[]);
  const tabs=home?.tabs||[],picked=tabs.find(t=>t.id===tab),words=q.toLowerCase().split(/\s+/).filter(Boolean);
  const match=(c:Row)=>words.every(w=>(c.title+' '+c.folder+' '+c.account.name+' '+c.text).toLowerCase().includes(w));
  const list=(home?.chats||[]).filter(c=>(!picked||words.length||c.tab===picked.id)&&match(c));
  const showSaved=open||words.length>0;
  useEffect(()=>{if(!showSaved||hidden)return;const t=setTimeout(()=>call('saved?q='+encodeURIComponent(q)).then(r=>setSaved(r.chats),failed),words.length?200:0);return()=>clearTimeout(t);},[q,showSaved,hidden]);
  const choose=(id:string)=>{setTab(id);keep.set('tab',id);},fold=()=>{setOpen(!open);keep.set('earlier',open?'':'1');};
  // A chat started in another tab is where the list goes back to.
  useEffect(()=>{const f=()=>setTab(keep.get('tab'));addEventListener('tab',f);return()=>removeEventListener('tab',f);},[]);
  return <div class="page home" inert={hidden}>
    <header class="bar"><div class="search"><Icon name="search" size={18}/><input type="search" value={q} onInput={e=>setQ((e.target as HTMLInputElement).value)} placeholder="Search chats" aria-label="Search chats" enterkeyhint="search"/>{q&&<button aria-label="Clear" onClick={()=>setQ('')}><Icon name="close" size={16}/></button>}</div><button class="tap" aria-label="Files" onClick={()=>go('/files')}><Icon name="files" size={22}/></button><button class="tap" aria-label="Limits and settings" onClick={()=>go('/limits')}><Icon name="limits" size={22}/></button></header>
    {tabs.length>1&&!words.length&&<nav class="tabs" aria-label="Tabs"><button aria-pressed={!picked} onClick={()=>choose('')}>All</button>{tabs.map(t=>{const mine=(home?.chats||[]).filter(c=>c.tab===t.id),needs=mine.some(c=>c.state==='needs'),working=mine.some(c=>c.state==='working');return <button aria-pressed={picked?.id===t.id} onClick={()=>choose(t.id)}>{(needs||working)&&<i class={needs?'needs':'working'}/>}{t.name}</button>;})}</nav>}
    <div class="scroll">
      {!home&&<div class="wait"><Spin/></div>}
      {home&&!words.length&&<Hint me={me} setMe={setMe}/>}
      {GROUPS.map(([state,name])=>{const mine=list.filter(c=>state===c.state||(state==='working'&&c.state==='starting'));return mine.length?<section><h2 class={state}>{name}<span>{mine.length}</span></h2>{mine.map(c=><ChatRow key={c.id} c={c} time={when(c)}/>)}</section>:null;})}
      {home&&!list.length&&!words.length&&<div class="empty">No chats running here.</div>}
      {home&&<section>{words.length?<h2>Earlier</h2>:<h2 class="fold"><button aria-expanded={open} onClick={fold}><Icon name="history" size={18}/>Earlier chats<Icon name="right" size={16}/></button></h2>}{showSaved&&(!saved?<div class="wait"><Spin/></div>:saved.length?saved.map(c=><ChatRow key={c.id} c={c} time={when(c)}/>):<div class="empty">Nothing found.</div>)}</section>}
    </div>
    <button class="new" onClick={()=>go('/new')}><Icon name="add" size={22}/>New chat</button>
  </div>;
},(a,b)=>a.hidden&&b.hidden&&a.me===b.me);

const at=(box:HTMLInputElement|null)=>box?.focus();
function New({tabs,hash}:{tabs:Tab[],hash:string}){
  const [tab,setTab]=useState(()=>keep.get('tab')),inTab=tabs.find(t=>t.id===tab);
  const [value]=useAccounts(),[text,setText]=useState(()=>keep.get('draft-new')),[folder,setFolder]=useState(()=>keep.get('folder-'+keep.get('tab'))),[slot,setSlot]=useState(''),[busy,setBusy]=useState(false),[q,setQ]=useState<string|null>(null),[found,setFound]=useState<any[]>([]);
  const {files,add,remove,again,ready}=useFiles(),write=(v:string)=>{setText(v);keep.set('draft-new',v);};
  // The tab's own folders come first; the one used there last is picked.
  const near=inTab?.folders||[],folders=[...near,...(value?.folders||[]).filter((f:any)=>!near.some(n=>n.path===f.path))],dir=folder||folders[0]?.path||'',kinds=[...new Set((value?.accounts||[]).map((a:any)=>a.provider))] as string[],[kind,setKind]=useState(()=>keep.get('provider')||'claude'),provider=kinds.includes(kind)?kind:kinds[0],mine=(value?.accounts||[]).filter((a:any)=>a.provider===provider),account=mine.find((a:any)=>a.slot===slot)||mine.find((a:any)=>a.best)||mine[0];
  const models=useModels(account?.slot),[choice,setChoice]=useState<Choice>({}),chosen=[models?.find(m=>m.value===choice.model)?.label,choice.effort&&effortName(choice.effort)].filter(Boolean).join(' ');
  useEffect(()=>setChoice({}),[provider]);
  useEffect(()=>{if(q===null)return;const t=setTimeout(()=>call('folders?q='+encodeURIComponent(q)).then(r=>setFound(r.folders),failed),120);return()=>clearTimeout(t);},[q]);
  const start=async()=>{
    if(!account||busy||!ready)return;setBusy(true);
    try{const said=withFiles(text,files),r=await call('chats',{folder:dir,slot:account.slot,text:said,tab:inTab?.id,...choice});if(said)firsts.set(r.id,said);keep.set('draft-new','');keep.set('folder-'+(inTab?.id||''),dir);if(keep.get('tab')&&inTab){keep.set('tab',inTab.id);dispatchEvent(new Event('tab'));}keep.set('provider',account.provider);go('/c/'+r.id,true);}catch(e){failed(e);setBusy(false);}
  };
  const pick=(path:string)=>{setFolder(path);setQ(null);},shown=folders.some((f:any)=>f.path===dir)||!dir?folders:[{path:dir,name:dir.split('/').pop()},...folders];
  return <div class="page new-chat">
    <header class="bar"><button class="tap" aria-label="Back" onClick={back}><Icon name="back" size={24}/></button><div class="heading"><b>New chat</b></div>{models?.length?<button class="chip model" onClick={()=>go('/new#model')}>{chosen||'Default model'}<Icon name="right" size={14}/></button>:null}</header>
    {tabs.length>1&&<nav class="tabs" aria-label="Tab">{tabs.map(t=><button aria-pressed={t.id===tab} onPointerDown={e=>e.preventDefault()} onClick={()=>{const to=t.id===tab?'':t.id;setTab(to);setFolder(keep.get('folder-'+to));setQ(null);}}>{t.name}</button>)}</nav>}
    {/* The account comes first; the folder is the tab's, and a message is optional. */}
    <div class="scroll">
      {q!==null?<div class="finder"><input ref={at} value={q} onInput={e=>setQ((e.target as HTMLInputElement).value)} placeholder="Folder name" autocapitalize="off" spellcheck={false}/>{found.slice(0,8).map((f:any)=><button class="row" onClick={()=>pick(f.path)}><Icon name="folder" size={16} tone={folderColor(f.name)}/><span class="grow">{f.name}<small>{f.where}</small></span></button>)}</div>:<>
        {kinds.length>1&&<div class="switcher" role="tablist">{kinds.map(k=><button role="tab" aria-selected={k===provider} onClick={()=>{setKind(k);setSlot('');}}><Logo of={k} size={17}/>{value.accounts.find((a:any)=>a.provider===k).kind}</button>)}</div>}
        <AccountList provider={provider} chosen={account?.slot} choose={setSlot}/>
      </>}
    </div>
    {hash==='model'&&<Sheet title="Model and effort"><Tuner start list={models} model={choice.model} effort={choice.effort} change={setChoice}/></Sheet>}
    <div class="dock" onMouseDown={hold}>
      <div class="chips" aria-label="Folder">{shown.slice(0,7).map((f:any)=><button class="chip" aria-pressed={f.path===dir} onClick={()=>pick(f.path)}><Icon name="folder" size={15} tone={folderColor(f.name)}/>{f.name}</button>)}<button class="chip" aria-pressed={q!==null} onClick={()=>setQ(q===null?'':null)}><Icon name="search" size={15}/>Other</button></div>
      <FileRow files={files} remove={remove} again={again}/>
      <div class="composer"><FileButton add={add}/><Grow value={text} set={write} placeholder="Message (optional)" send={()=>void start()} paste={add}/><button class="primary" disabled={!account||busy||!ready} onClick={start}>{busy?<Spin/>:'Start'}</button></div>
    </div>
  </div>;
}

const bytes=(t:string)=>Uint8Array.from(atob(t.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const canNotify='PushManager' in window&&'Notification' in window;
async function notify(on:boolean,key:string){
  const worker=await navigator.serviceWorker.ready;
  if(!on){await (await worker.pushManager.getSubscription())?.unsubscribe();await call('push',{subscription:null});return;}
  if(await Promise.race([Notification.requestPermission(),new Promise(r=>setTimeout(r,20000))])!=='granted')throw new Error('Allow notifications for this app in your phone’s settings.');
  await (await worker.pushManager.getSubscription())?.unsubscribe();
  await call('push',{subscription:(await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(key)})).toJSON()});
}
// Offered once each on the chat list: a place on the home screen, then notifications.
let install:any=null;addEventListener('beforeinstallprompt',e=>{e.preventDefault();install=e;dispatchEvent(new Event('installable'));});
function Hint({me,setMe}:{me:any,setMe:(m:any)=>void}){
  const [,again]=useState(0),[busy,setBusy]=useState(false);
  useEffect(()=>{const f=()=>again(n=>n+1);addEventListener('installable',f);return()=>removeEventListener('installable',f);},[]);
  const kind=install&&!keep.get('no-install')?'install':canNotify&&!me.push&&Notification.permission!=='denied'&&!keep.get('no-notify')?'notify':'';
  if(!kind)return null;
  const done=()=>{keep.set('no-'+kind,'1');again(n=>n+1);};
  const yes=async()=>{setBusy(true);try{if(kind==='install'){await install.prompt();install=null;}else{await notify(true,me.pushKey);setMe({...me,push:true});}done();}catch(e){failed(e);}setBusy(false);};
  return <div class="hint"><Icon name={kind==='install'?'phone':'bell'} size={18}/><span class="grow">{kind==='install'?'Add to your home screen':'Get notified'}</span><button class="yes" disabled={busy} onClick={yes}>{busy?<Spin size={14}/>:kind==='install'?'Add':'Turn on'}</button><button class="tap small" aria-label="Not now" onClick={done}><Icon name="close" size={16}/></button></div>;
}
// What each account has left: the ones to use now first, then when the others come back.
const NOT:Record<string,string>={'signed-out':'Signed out',mismatch:'Another account is signed in'};
function Room({w}:{w?:any}){
  if(!w)return <span class="room-of"/>;
  return <span class="room-of"><span><b>{w.left}%</b><small>{w.reset&&w.left<100?until(w.reset):''}</small></span><Bar left={w.left}/></span>;
}
function Limits({me,setMe,hash}:{me:any,setMe:(m:any)=>void,hash:string}){
  const [value,setValue]=useAccounts(true),[kind,setKind]=useState(()=>keep.get('limits'));
  const all:any[]=value?.accounts||[],kinds=[...new Set(all.map(a=>a.provider))] as string[],shown=kinds.includes(kind)?kind:kinds[0];
  const off=(a:any)=>a.status!=='ready',spent=(a:any)=>!off(a)&&a.room===0,ready=(a:any)=>!off(a)&&!spent(a),returns=(a:any)=>Math.max(0,...a.windows.filter((w:any)=>w.left===0).map((w:any)=>w.reset));
  const mine=all.filter(a=>a.provider===shown),now=mine.filter(ready).sort((a,b)=>Number(b.best)-Number(a.best)||(b.room??0)-(a.room??0)),later=mine.filter(spent).sort((a,b)=>returns(a)-returns(b)),never=mine.filter(off);
  const short=(a:any)=>a.windows.find((w:any)=>w.name==='5 hours'),long=(a:any)=>a.windows.filter((w:any)=>w.name!=='5 hours').sort((a:any,b:any)=>a.left-b.left)[0];
  const month=now.length>0&&now.every(a=>long(a)?.name==='Month'),name=(a:any)=><span class="name"><i class="dot" style={{background:a.color}}/><span>{a.name}</span></span>;
  const checked=value?.checked?ago(value.checked):'';
  return <div class="page limits">
    <header class="bar"><button class="tap" aria-label="Back" onClick={back}><Icon name="back" size={24}/></button><div class="heading"><b>Limits</b>{checked&&<small>Checked {checked==='now'?'just now':checked+' ago'}</small>}</div><button class="tap" aria-label="Settings" onClick={()=>go('/limits#settings')}><Icon name="settings" size={21}/></button></header>
    {kinds.length>1&&<div class="switcher" role="tablist">{kinds.map(k=><button role="tab" aria-selected={k===shown} onClick={()=>{setKind(k);keep.set('limits',k);}}><Logo of={k} size={16}/>{all.find(a=>a.provider===k).kind}<span class="many">{all.filter(a=>a.provider===k&&ready(a)).length}</span></button>)}</div>}
    <div class="scroll">
      {!value&&<div class="wait"><Spin/></div>}
      {now.length>0&&<section><h3><span class="grow">Ready</span><span>5 hours left</span><span>{month?'Month left':'Week left'}</span></h3>{now.map(a=><div class="limit" key={a.slot}>{name(a)}<Room w={short(a)}/><Room w={long(a)}/></div>)}</section>}
      {later.length>0&&<section><h3><span class="grow">Used up</span><span>Back in</span></h3>{later.map(a=><div class="limit" key={a.slot}>{name(a)}<span class="back">{returns(a)?until(returns(a)):''}</span></div>)}</section>}
      {never.length>0&&<section><h3><span class="grow">Needs a look on the Mac</span></h3>{never.map(a=><div class="limit" key={a.slot}>{name(a)}<span class="why">{NOT[a.status]||'Not checked yet'}</span></div>)}</section>}
    </div>
    {hash==='settings'&&value&&<Settings me={me} setMe={setMe} value={value} setValue={setValue}/>}
  </div>;
}
function Settings({me,setMe,value,setValue}:{me:any,setMe:(m:any)=>void,value:any,setValue:(v:any)=>void}){
  const [busy,setBusy]=useState(false);
  const bell=async(on:boolean)=>{setBusy(true);try{await notify(on,me.pushKey);setMe({...me,push:on});}catch(e){failed(e);}setBusy(false);};
  const auto=async(on:boolean)=>{setValue({...value,autoContinue:on});try{await call('settings',{autoContinue:on});}catch(e){failed(e);setValue({...value,autoContinue:!on});}};
  return <Sheet title="Settings">
    <div class="row"><Icon name="swap"/><span class="grow">Continue on another account at a limit</span><Switch on={value.autoContinue} change={auto} label="Continue on another account at a limit"/></div>
    {canNotify&&<div class="row"><Icon name="bell"/><span class="grow">Notify me when I’m away</span>{busy?<Spin/>:<Switch on={me.push} change={bell} label="Notify me when I’m away"/>}</div>}
    <button class="row" onClick={async()=>{if(!confirm('Disconnect this phone?'))return;try{await call('unpair',{});dispatchEvent(new Event('unpaired'));}catch(e){failed(e);}}}><Icon name="unlink"/><span class="grow">Disconnect this phone</span></button>
  </Sheet>;
}

function Pair({done}:{done:()=>void}){
  const given=useRef(location.hash.match(/^#pair=([\w-]+)/)?.[1]||''),[code,setCode]=useState(given.current),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const pair=async(value:string)=>{setBusy(true);setError('');try{await call('pair',{code:value.trim().replace(/^.*#pair=/,'')});history.replaceState(null,'','/');done();}catch(e){setError((e as Error).message);setBusy(false);}};
  useEffect(()=>{if(given.current){history.replaceState(null,'','/');void pair(given.current);}},[]);
  return <div class="page pair"><img src="/icon-192.png" width="72" height="72" alt=""/><h1>Agent Deck</h1><p>Scan the code on your Mac, or type it.</p>
    <form onSubmit={e=>{e.preventDefault();if(code.trim())void pair(code);}}><input value={code} onInput={e=>setCode((e.target as HTMLInputElement).value)} placeholder="Code" autocapitalize="off" autocomplete="off" spellcheck={false} aria-label="Code"/><button class="primary" disabled={!code.trim()||busy}>{busy?<Spin/>:'Connect'}</button></form>
    {error&&<p class="problem" role="alert">{error}</p>}
  </div>;
}

function App(){
  const place=usePlace(),[me,setMe]=useState<any>(null),[home,setHome]=useState<any>(null),[data,setData]=useState<ChatData|null>(null),[online,setOnline]=useState(true),[image,setImage]=useState(''),[missed,setMissed]=useState(false);
  const seen=useRef(new Map<string,ChatData>());if(data){seen.current.delete(data.id);seen.current.set(data.id,data);if(seen.current.size>12)seen.current.delete(seen.current.keys().next().value!);}
  // A chat opened before shows at once, without its question until the Mac confirms it.
  const before=(id:string)=>{const d=seen.current.get(id);return d&&!d.gone?{...d,state:d.state&&{...d.state,dialog:null}}:null;};
  const chat=me?.paired?place.path.match(/^\/c\/([\w-]+)/)?.[1]||'':'',screen=place.path.endsWith('/screen');
  const check=()=>call('me').then(m=>{setMe(m);setMissed(false);},()=>setMissed(true));
  useEffect(()=>{void check();const out=()=>setMe({paired:false});addEventListener('unpaired',out);
    navigator.serviceWorker?.register('/sw.js').catch(()=>{});
    // A newer app takes over at once outside a chat, or else when this one is out of sight; never over something half typed or files being picked.
    let newer=false;const renew=()=>{if(newer&&(document.visibilityState==='hidden'||!location.pathname.startsWith('/c/'))&&!document.querySelector('.attached,input[data-picking]')&&![...document.querySelectorAll('input,textarea')].some(f=>(f as HTMLInputElement).value))location.reload();};if(navigator.serviceWorker?.controller)navigator.serviceWorker.addEventListener('controllerchange',()=>{newer=true;renew();});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')renew();});
    const opened=(e:MessageEvent)=>{if(e.data?.open)go(e.data.open);};navigator.serviceWorker?.addEventListener('message',opened);
    const from=(url:string)=>{setImage(url);history.pushState({in:true,image:true},'',location.pathname+location.hash);};onImage(from);
    const pop=()=>{if(!history.state?.image)setImage('');};addEventListener('popstate',pop);
    return()=>{removeEventListener('unpaired',out);removeEventListener('popstate',pop);};},[]);
  useEffect(()=>{if(!missed)return;const t=setInterval(check,3000);return()=>clearInterval(t);},[missed]);
  if(!me)return missed?<Away full/>:<div class="page"/>;
  if(!me.paired)return <><Pair done={()=>void check()}/><Toast/></>;
  return <>
    <Feed chat={chat} setHome={setHome} setData={setData} setOnline={setOnline}/>
    <Home home={home} hidden={place.path!=='/'} me={me} setMe={setMe}/>
    {place.path==='/new'&&<New tabs={home?.tabs||[]} hash={place.hash}/>}
    {/^\/files(\/|$)/.test(place.path)&&<Browse path={place.path}/>}
    {place.path==='/limits'&&<Limits me={me} setMe={setMe} hash={place.hash}/>}
    {chat&&<Chat key={chat} id={chat} data={data?.id===chat?data:before(chat)} hash={place.hash} known={home?.chats.find((c:Row)=>c.id===chat)}/>}
    {chat&&screen&&<ScreenView id={chat} state={data?.id===chat?data?.state:null} title={data?.state?.title||''}/>}
    {chat&&place.hash==='menu'&&data?.id===chat&&data.state&&<Menu key={'menu'+chat} id={chat} state={data.state}/>}
    {place.hash.startsWith('file=')&&<FileView key={place.hash} at={place.hash.slice(5)}/>}
    {image&&<button class="viewer" aria-label="Close" onClick={back}><img src={image} alt=""/></button>}
    {!online&&<Away/>}<Toast/>
  </>;
}
function Feed({chat,setHome,setData,setOnline}:any){useFeed(chat,{home:setHome,chat:v=>setData((old:any)=>merge(old,v)),online:setOnline});return null;}
const Away=({full}:{full?:boolean})=><div class={full?'page away':'away-bar'} role="status">{full&&<Icon name="mac" size={40}/>}<b>Can’t reach your Mac</b><span>Check that Tailscale is on.</span></div>;
render(<App/>,document.getElementById('app')!);
