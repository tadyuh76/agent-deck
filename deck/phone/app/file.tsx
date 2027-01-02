// Files on the Mac: the cards under a message, a chat's list of them, and one opened.
import {useEffect,useRef,useState} from 'preact/hooks';
import {Icon,Sheet,Spin,Text,ago,failed,fileUrl,openFile,type Ref} from './parts';
import {back,call,go,keep} from './net';
import kinds from '../kinds.json';

export type Doc={path:string,key?:string,name:string,kind:string,size?:number,at?:number};
const kindOf=(name:string)=>{const end=name.match(/\.(\w+)$/)?.[1].toLowerCase()||'';return Object.entries(kinds).find(([,all])=>all.split(' ').includes(end))?.[0]||'other';};
// A file sent from the phone, known by its path alone.
export const sent=(path:string):Doc=>{const name=path.split('/').pop()!;return {path,name,kind:kindOf(name)};};
const ICONS:Record<string,[string,string]>={pdf:['pdf','var(--bad)'],sheet:['sheet','var(--c2)'],doc:['doc','var(--c1)'],slides:['slides','var(--c6)'],image:['image','var(--c5)'],video:['video','var(--c4)'],audio:['audio','var(--c4)'],archive:['archive','var(--c3)'],page:['globe','var(--c5)']};
const weight=(n:number)=>n<1000?n+' B':n<1e6?Math.round(n/1e3)+' KB':n<1e9?(n/1e6).toFixed(n<1e7?1:0)+' MB':(n/1e9).toFixed(1)+' GB';
const about=(f:{name:string,size?:number})=>(f.name.match(/\.(\w+)$/)?.[1].toUpperCase()||'File')+(f.size===undefined?'':', '+weight(f.size));
export function FileIcon({kind}:{kind:string}){const [icon,tone]=ICONS[kind]||['file','var(--c7)'];return <Icon name={icon} size={24} tone={tone}/>;}
function Card({f,where}:{f:Doc,where?:boolean}){
  return <button class="doc" onClick={()=>openFile(f)}><FileIcon kind={f.kind}/><span class="grow"><b>{f.name}</b><small>{about(f)}{where&&', '+f.path.split('/').at(-2)}</small></span>{f.at?<time>{ago(f.at)}</time>:null}</button>;
}
export function Docs({files}:{files:Doc[]}){
  const [open,setOpen]=useState(false),shown=open||files.length<5?files:files.slice(0,3);
  return <div class="docs">{shown.map(f=><Card key={f.path} f={f}/>)}{shown.length<files.length&&<button class="link" onClick={()=>setOpen(true)}>{files.length-shown.length} more</button>}</div>;
}
export function FileList({chat}:{chat:string}){
  const [files,set]=useState<Doc[]|null>(null);
  useEffect(()=>{call('chats/'+chat+'/files').then(r=>set(r.files),e=>{failed(e);back();});},[chat]);
  return <Sheet tall title="Files">{!files?<div class="wait"><Spin/></div>:files.length?<div class="docs">{files.map(f=><Card key={f.path} f={f} where/>)}</div>:<div class="empty">No files in this chat yet.</div>}</Sheet>;
}

// Desktop and Downloads, to look through.
type Entry=Doc&{folder?:boolean,count?:number};
const PLACES=['Desktop','Downloads'],seen=new Map<string,{items:Entry[],kept:number}>();
const way=(at:string)=>'/files/'+at.split('/').map(encodeURIComponent).join('/');
export function Browse({path}:{path:string}){
  const said=path.split('/').slice(2).filter(Boolean).map(decodeURIComponent),at=(said.length?said:[keep.get('place')||'Downloads']).join('/'),steps=at.split('/'),top=steps.length===1;
  const [value,set]=useState(seen.get(at)),[problem,setProblem]=useState('');
  useEffect(()=>{
    let on=true;set(seen.get(at));setProblem('');
    const look=()=>{if(document.visibilityState==='visible')call('folder?at='+encodeURIComponent(at)).then(r=>{seen.set(at,r);if(on){set(r);setProblem('');}},e=>{if(on)setProblem(e.message);});};
    look();document.addEventListener('visibilitychange',look);return()=>{on=false;document.removeEventListener('visibilitychange',look);};
  },[at]);
  return <div class="page">
    <header class="bar"><button class="tap" aria-label="Back" onClick={back}><Icon name="back" size={24}/></button><div class="heading"><b>{top?'Files':steps.at(-1)}</b>{!top&&<small>{steps.slice(0,-1).join(' / ')}</small>}</div></header>
    {top&&<div class="switcher places" role="tablist">{PLACES.map(p=><button role="tab" aria-selected={p===at} onClick={()=>{keep.set('place',p);go(way(p),true);}}>{p}</button>)}</div>}
    <div class="scroll entries" key={at}>
      {problem?<div class="empty">{problem}</div>:!value?<div class="wait"><Spin/></div>:!value.items.length&&<div class="empty">Nothing here.</div>}
      {!problem&&value?.items.map(f=><button class="row entry" key={f.name} onClick={()=>f.folder?go(way(at+'/'+f.name)):openFile(f)}>{f.folder?<Icon name="folder" size={24} tone="var(--c5)"/>:<FileIcon kind={f.kind}/>}<span class="grow"><b>{f.name}</b><small>{f.folder?f.count+(f.count===1?' item':' items'):about(f)}</small></span><time>{ago(f.at!)}</time></button>)}
      {!problem&&value&&value.kept>0&&<p class="kept">{value.kept} private {value.kept===1?'file':'files'} not shown</p>}
    </div>
  </div>;
}

// An Office file as the Mac draws it. Sheets are wide, so they open at a size that can be read.
function Paper({value}:{value:any}){
  const [at,setAt]=useState(0),[size,setSize]=useState<{w:number,h:number}|null>(null),box=useRef<HTMLDivElement>(null),room=box.current?.clientWidth||innerWidth,wide=value.width||room;
  const measure=(e:Event)=>{const d=(e.currentTarget as HTMLIFrameElement).contentDocument;if(!d)return;const s=d.createElement('style');s.textContent='html,body{overflow:hidden!important;height:auto!important;min-height:0!important}';d.head.append(s);setSize({w:Math.max(d.documentElement.scrollWidth,d.body.scrollWidth),h:Math.max(d.documentElement.scrollHeight,d.body.scrollHeight)});};
  const w=size?.w||wide,h=size?.h||box.current?.clientHeight||600,scale=value.kind==='sheet'?Math.min(1,Math.max(room/w,.8)):room/w;
  return <>
    {value.pages.length>1&&<nav class="tabs" aria-label="Sheets">{value.pages.map((p:any,n:number)=><button aria-pressed={n===at} onClick={()=>{if(n!==at){setAt(n);setSize(null);box.current?.scrollTo(0,0);}}}>{p.name}</button>)}</nav>}
    <div class="scroll paper" ref={box}>{!size&&<div class="wait"><Spin/></div>}<div style={{width:w*scale+'px',height:h*scale+'px',visibility:size?'visible':'hidden'}}><iframe key={at} title={value.name} sandbox="allow-same-origin" src={value.pages[at].url} onLoad={measure} style={{width:w+'px',height:h+'px',transform:`scale(${scale})`}}/></div></div>
  </>;
}
// What a text file says, up to its first megabyte.
function useWords(url:string){
  const [text,set]=useState<string|null>(null);
  useEffect(()=>{fetch(url,{headers:{range:'bytes=0-1048575'}}).then(r=>r.ok?r.text():'').then(set,failed);},[url]);
  return text;
}
// Source with its line numbers, opened at the line that was meant.
const ROW=19;
function Source({url,line}:{url:string,line:number}){
  const text=useWords(url),box=useRef<HTMLDivElement>(null),count=text===null?0:text.replace(/\n$/,'').split('\n').length;
  useEffect(()=>{if(count&&line)box.current!.scrollTop=(line-1)*ROW-box.current!.clientHeight/3;},[count]);
  return <div class="scroll source" ref={box}>{text===null?<div class="wait"><Spin/></div>:<div>{line>0&&line<=count&&<i style={{top:(line-1)*ROW+'px'}}/>}<pre aria-hidden="true">{Array.from({length:count},(_,n)=>n+1).join('\n')}</pre><pre>{text}</pre></div>}</div>;
}
function Words({url,name}:{url:string,name:string}){
  const text=useWords(url);
  return <div class="scroll words">{text===null?<div class="wait"><Spin/></div>:/\.md$/i.test(name)?<Text>{text}</Text>:<pre>{text}</pre>}</div>;
}
function PdfFile({url,fail}:{url:string,fail:()=>void}){
  const [View,set]=useState<any>(null);
  useEffect(()=>{import('./pdf').then(m=>set(()=>m.Pdf),fail);},[]);
  return View?<View url={url} fail={fail}/>:<div class="wait"><Spin/></div>;
}
export function FileView({at}:{at:string}){
  const [key,said,...rest]=at.split(':'),path=rest.join(':'),line=Number(said)||0,[value,set]=useState<any>(null),[problem,setProblem]=useState(''),name=path.split('/').pop()||'',url=fileUrl({path,key}),plain=()=>set((v:any)=>({...v,kind:'other',pdf:''}));
  useEffect(()=>{set(null);setProblem('');call(url.slice(5).replace(/^file/,'about')).then(set,e=>setProblem(e.message));},[url]);
  const kind=value?.kind,save=<><Icon name="save" size={20}/></>;
  return <div class="page file">
    <header class="bar"><button class="tap" aria-label="Back" onClick={back}><Icon name="back" size={24}/></button><div class="heading"><b>{name}</b>{value&&<small>{about(value)}{line>0&&', line '+line}</small>}</div>{value&&<a class="tap" aria-label="Save to phone" href={url+'&save'} download={name}>{save}</a>}</header>
    {problem?<div class="empty">{problem}</div>:!value?<div class="wait"><Spin/></div>
      :kind==='pdf'||value.pdf?<PdfFile url={value.pdf||url} fail={plain}/>
      :value.pages?<Paper value={value}/>
      :kind==='image'?<div class="scroll still"><img src={url} alt={name}/></div>
      :kind==='video'?<div class="still"><video controls playsInline preload="metadata" src={url}/></div>
      :kind==='audio'?<div class="still"><audio controls src={url}/></div>
      :kind==='code'||(line>0&&/^(page|text)$/.test(kind)&&!/\.md$/i.test(name))?<Source url={url} line={line}/>
      :kind==='page'?<iframe class="web" title={name} sandbox="allow-scripts" src={url}/>
      :kind==='text'?<Words url={url} name={name}/>
      :<div class="still"><a class="primary" href={url+'&save'} download={name}>{save}Save to phone</a></div>}
  </div>;
}
