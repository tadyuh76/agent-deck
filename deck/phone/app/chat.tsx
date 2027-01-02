// One chat: what was said and done, its questions, and writing to it.
import {memo} from 'preact/compat';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'preact/hooks';
import {Diff,Icon,Logo,Sheet,Spin,Text,ago,copy,diffHtml,failed,fileUrl,hold,openFile,type Ref,toast,tones,viewImage} from './parts';
import {back,call,go,keep,upload} from './net';
import {AccountList} from './accounts';
import {Tuner,effortName,find,modelName,useModels,type Choice} from './tune';
import {Docs,FileIcon,FileList,sent,type Doc} from './file';

export type Item={id:string,kind:string,text?:string,at?:number,icon?:string,title?:string,detail?:string,done?:boolean,ok?:boolean,added?:number,removed?:number,images?:number,questions?:any[],answers?:{question:string,answer:string}[],plan?:string,tone?:string,command?:boolean,files?:Doc[],refs?:Record<string,Ref>};
export type ChatData={id:string,items:Item[],more:boolean,state:any,gone?:boolean};
export function merge(old:ChatData|null,news:any):ChatData{
  if(news.gone)return {id:news.id,items:[],more:false,state:null,gone:true};
  if(!old||old.id!==news.id)old={id:news.id,items:[],more:false,state:null};
  let {items,more}=old;
  if(news.reset){const at=news.items[0]?items.findIndex(i=>i.id===news.items[0].id):-1;if(at>0)items=[...items.slice(0,at),...news.items];else{items=news.items;more=news.more;}}
  else if(news.items){const map=new Map(news.items.map((i:Item)=>[i.id,i]));items=items.map(i=>{const n=map.get(i.id) as Item;if(n)map.delete(i.id);return n||i;});items=[...items,...map.values() as any];}
  return {id:news.id,items,more,state:news.state||old.state};
}
// Files sent from the phone, as a message names them: one to a line, or one after another where the lines were joined.
const SENT=/(?:^|\s)(\/\S*\/agent-deck-phone\/photos\/.+?)(?=\s+\/\S*\/agent-deck-phone\/photos\/|\s*$)/gm,PICTURE=/\.(png|jpe?g|webp|gif)$/i;

function Said({item,chat}:{item:Item,chat:string}){
  const paths=[...(item.text||'').matchAll(SENT)].map(m=>m[1]),photos=paths.filter(p=>PICTURE.test(p)),others=paths.filter(p=>!PICTURE.test(p)).map(sent),text=(item.text||'').replace(SENT,'').replace(/^Look at this:\s*$/,'').trim();
  const [open,setOpen]=useState(false),long=text.length>900||text.split('\n').length>14;
  return <div class="said">
    {(photos.length>0||Boolean(item.images))&&<div class="photos">{photos.map(p=><img loading="lazy" src={fileUrl({path:p})} onClick={()=>viewImage(fileUrl({path:p}))} alt="Photo"/>)}{!photos.length&&Array.from({length:item.images||0},(_,n)=><img loading="lazy" src={`/api/chats/${chat}/image/${encodeURIComponent(item.id)}/${n}`} onClick={e=>viewImage((e.target as HTMLImageElement).src)} alt="Photo"/>)}</div>}
    {others.length>0&&<Docs files={others}/>}
    {text&&<div class={'bubble'+(item.command?' command':'')+(long&&!open?' cut':'')}>{text}</div>}
    {long&&<button class="link" onClick={()=>setOpen(!open)}>{open?'Less':'More'}</button>}
    {item.files&&<Docs files={item.files}/>}
  </div>;
}
function Plan({text,refs}:{text:string,refs?:Record<string,Ref>}){const [open,setOpen]=useState(false);return <div class="plan"><div class={open?'':'cut'}><Text refs={refs}>{text}</Text></div><button class="link" onClick={()=>setOpen(!open)}>{open?'Less':'Whole plan'}</button></div>;}
const One=memo(function One({item,chat}:{item:Item,chat:string}){
  if(item.kind==='user')return <Said item={item} chat={chat}/>;
  if(item.kind==='assistant')return item.files?<div><Text refs={item.refs}>{item.text||''}</Text><Docs files={item.files}/></div>:<Text refs={item.refs}>{item.text||''}</Text>;
  if(item.plan)return item.done?<Plan text={item.plan} refs={item.refs}/>:null;
  if(item.answers)return <div class="answers">{item.answers.map(a=><div><span>{a.question}</span><b>{a.answer}</b></div>)}</div>;
  return <div class={'note'+(item.tone==='error'?' error':'')}>{item.text}</div>;
});
const Steps=memo(function Steps({items,live}:{items:Item[],live:boolean}){
  const [open,setOpen]=useState(false),last=items[items.length-1],running=live&&!last.done,bad=items.filter(i=>i.ok===false).length;
  const kinds=[...new Set(items.map(i=>i.icon||'tool'))].slice(0,4),added=items.reduce((n,i)=>n+(i.added||0),0),removed=items.reduce((n,i)=>n+(i.removed||0),0);
  return <div class="steps">
    <button class="steps-head" aria-expanded={open} onClick={()=>items.length===1?go(location.pathname+'#step='+encodeURIComponent(last.id)):setOpen(!open)}>
      {running?<Spin size={14}/>:<span class="kinds">{kinds.map(k=><Icon name={k} size={15} tone={tones[k]}/>)}</span>}
      <span class="grow">{running||items.length===1?last.title:items.length+' steps'}</span>
      <Counts added={added} removed={removed}/>{bad>0&&!running&&<span class="bad">{bad} failed</span>}
      <Icon name="right" size={14}/>
    </button>
    {open&&<div class="steps-list">{items.map(i=><button onClick={()=>go(location.pathname+'#step='+encodeURIComponent(i.id))}>
      <Icon name={i.icon||'tool'} size={15} tone={i.ok===false?'var(--bad)':tones[i.icon||'tool']}/><span class="grow">{i.title}</span><Counts added={i.added} removed={i.removed}/>{!i.done&&live&&<Spin size={12}/>}
    </button>)}</div>}
  </div>;
});
const Counts=({added,removed}:{added?:number,removed?:number})=>added||removed?<span class="counts">{Boolean(added)&&<ins>+{added}</ins>}{Boolean(removed)&&<del>−{removed}</del>}</span>:null;

function StepSheet({chat,item}:{chat:string,item?:Item}){
  const [value,set]=useState<any>(null);
  useEffect(()=>{if(item)call('chats/'+chat+'/step/'+encodeURIComponent(item.id)).then(set,e=>{failed(e);back();});},[item?.id,item?.done]);
  if(!item)return null;
  return <Sheet tall title={<span class="with-icon"><Icon name={item.icon||'tool'} size={17} tone={tones[item.icon||'tool']}/>{item.title}</span>}>
    {!value?<div class="wait"><Spin/></div>:<>
      {value.files?.length>0&&<Docs files={value.files}/>}
      {value.diff?<Diff text={value.diff}/>:value.input&&<Block text={value.input} wrap/>}
      {value.images>0&&<div class="shots">{Array.from({length:value.images},(_,n)=>{const url=`/api/chats/${chat}/image/${encodeURIComponent(item.id)}/${n}`;return <img src={url} onClick={()=>viewImage(url)} alt="Result"/>;})}</div>}
      {value.output&&<Block text={value.output}/>}
    </>}
  </Sheet>;
}
const Block=({text,wrap}:{text:string,wrap?:boolean})=><div class={'code'+(wrap?' wrap':'')}><button class="copy" aria-label="Copy" onClick={()=>copy(text)}><Icon name="copy" size={16}/></button><pre><code>{text}</code></pre></div>;

// A question from the chat, answered with a tap.
const LEAVING=1000;
function Question({id,dialog,wait}:{id:string,dialog:any,wait:(v:boolean)=>void}){
  const [busy,setBusy]=useState(-1),[typing,setTyping]=useState(-1),[text,setText]=useState(''),[wide,setWide]=useState(false),shown=useRef(dialog.mark);
  useEffect(()=>{if(shown.current!==dialog.mark){shown.current=dialog.mark;setBusy(-1);setTyping(-1);setText('');}},[dialog.mark]);
  useEffect(()=>{if(busy<0)return;const t=setTimeout(()=>setBusy(-1),25000);return()=>clearTimeout(t);},[busy]);
  const answer=async(at:number,said?:string)=>{
    if(busy>=0)return;setBusy(at);navigator.vibrate?.(8);wait(true);
    try{await call('chats/'+id+'/choose',{mark:dialog.mark,option:at,...(said!==undefined?{text:said}:{})});}catch(e){failed(e);setBusy(-1);}finally{wait(false);}
  };
  const leave=async()=>{if(busy>=0)return;setBusy(LEAVING);navigator.vibrate?.(8);try{await call('chats/'+id+'/dismiss',{mark:dialog.mark});}catch(e){failed(e);setBusy(-1);}};
  const tool=dialog.tool,body=dialog.body;
  const choices=dialog.options.map((o:any,n:number)=>({...o,n})),steps=dialog.multiple?choices.filter((o:any)=>o.checked===undefined&&!o.typed):[],rows=choices.filter((o:any)=>!steps.includes(o));
  return <section class="question" aria-live="polite">
    <div class="q-top"><span class="q-tag"><Icon name={tool?.icon||'question'} size={15}/>{dialog.header||(tool?tool.title:'Needs you')}</span><button class="tap small" aria-label="Dismiss" onClick={leave}>{busy===LEAVING?<Spin size={16}/>:<Icon name="close" size={18}/>}</button></div>
    <div class="q-scroll">
      {dialog.warning&&<p class="warn"><Icon name="warning" size={16}/>{dialog.warning}</p>}
      {body&&<pre class="q-body">{body}</pre>}
      {tool?.detail&&<pre class={'q-code'+(wide?'':' short')} onClick={()=>setWide(!wide)}>{tool.detail}</pre>}
      {tool?.diff&&<Diff text={tool.diff}/>}
      {tool?.plan&&<Text>{tool.plan}</Text>}
      {(dialog.hidden||dialog.missing>0)&&<button class="link" onClick={()=>go('/c/'+id+'/screen')}>{dialog.missing>0?dialog.missing+' more on the screen':'See it all on the screen'}</button>}
    </div>
    {dialog.question&&<h2>{dialog.question}</h2>}
    <div class="q-options">
      {rows.map((o:any)=>typing===o.n?<form class="q-type" onSubmit={e=>{e.preventDefault();if(text.trim())void answer(o.n,text.trim());}}><input autoFocus value={text} onInput={e=>setText((e.target as HTMLInputElement).value)} placeholder="Your answer" enterkeyhint="send"/><button class="send" disabled={!text.trim()||busy>=0} aria-label="Send">{busy===o.n?<Spin/>:<Icon name="up"/>}</button></form>
        :<button class={'q-option'+(o.checked?' on':'')} disabled={busy>=0&&busy!==o.n} onClick={()=>o.typed?setTyping(o.n):answer(o.n)}>
          {o.checked!==undefined&&<span class={'box'+(o.checked?' on':'')}>{o.checked&&<Icon name="check" size={14}/>}</span>}
          <span class="grow"><b>{o.label.split('`').map((t:string,n:number)=>n%2?<code>{t}</code>:t)}</b>{o.about&&<small>{o.about}</small>}</span>{busy===o.n&&<Spin/>}
        </button>)}
      {steps.map((o:any)=><button class="primary" disabled={busy>=0} onClick={()=>answer(o.n)}>{busy===o.n?<Spin/>:o.label}</button>)}
    </div>
  </section>;
}

// A photo goes at the size a chat can take in; anything else goes as it is.
async function shrink(file:File):Promise<{blob:Blob,name:string}>{
  const same={blob:file,name:file.name||'file'};
  if(!/^image\//.test(file.type)||/gif|svg/.test(file.type))return same;
  try{
    const bitmap=await createImageBitmap(file),scale=Math.min(1,2200/Math.max(bitmap.width,bitmap.height));
    if(scale===1&&/png|webp/.test(file.type)&&file.size<2e6)return same;
    const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const blob=await new Promise<Blob|null>(r=>canvas.toBlob(r,'image/jpeg',.88));return blob?{blob,name:same.name.replace(/\.\w+$/,'')+'.jpg'}:same;
  }catch{return same;}
}
export type Attached={id:number,file:File,url:string,path?:string,part:number,failed?:boolean};
// Files picked on the phone, on their way to the Mac one after another.
export function useFiles(){
  const [files,set]=useState<Attached[]>([]),count=useRef(0),line=useRef(Promise.resolve()),stops=useRef(new Map<number,AbortController>());
  const change=(id:number,value:Partial<Attached>)=>set(l=>l.map(f=>f.id===id?{...f,...value}:f));
  const put=({id,file}:Attached)=>{
    const stop=new AbortController();stops.current.set(id,stop);change(id,{failed:false,part:0});
    line.current=line.current.then(async()=>{
      if(stop.signal.aborted)return;
      try{const {blob,name}=await shrink(file);if(stop.signal.aborted)return;change(id,await upload(blob,name,part=>change(id,{part}),stop.signal));}
      catch(e){if(!stop.signal.aborted){failed(e);change(id,{failed:true});}}
    });
  };
  const add=(picked:FileList|File[]|null)=>{const fresh=Array.from(picked||[]).map(file=>({id:++count.current,file,url:PICTURE.test(file.name)?URL.createObjectURL(file):'',part:0}));set(l=>[...l,...fresh]);fresh.forEach(put);};
  useEffect(()=>()=>stops.current.forEach(s=>s.abort()),[]);
  return {files,add,again:put,remove:(id:number)=>{stops.current.get(id)?.abort();set(l=>l.filter(f=>f.id!==id));},set,ready:files.every(f=>f.path)};
}
export function FileRow({files,remove,again}:{files:Attached[],remove:(id:number)=>void,again:(f:Attached)=>void}){return files.length?<div class="attached">{files.map(f=><div key={f.id} class={f.failed?'lost':f.path?'':'going'}>
  {f.url?<img src={f.url} alt={f.file.name}/>:<span class="named">{f.failed?<Icon name="refresh" size={24} tone="var(--bad)"/>:<FileIcon kind={sent(f.file.name).kind}/>}<b>{f.file.name}</b></span>}
  {f.failed?<button class="again" aria-label="Try again" onClick={()=>again(f)}>{f.url&&<Icon name="refresh" size={24}/>}</button>:!f.path&&<i class="meter" style={{'--v':f.part*100+'%'} as any}/>}
  <button class="remove" aria-label="Remove" onClick={()=>remove(f.id)}><Icon name="close" size={12}/></button></div>)}</div>:null;}
export function FileButton({add}:{add:(f:FileList|null)=>void}){const input=useRef<HTMLInputElement>(null);return <><button type="button" class="tap" aria-label="Add files" onClick={()=>{input.current!.dataset.picking='';input.current!.click();}}><Icon name="attach"/></button><input ref={input} type="file" multiple hidden onCancel={e=>{delete (e.target as HTMLInputElement).dataset.picking;}} onChange={e=>{const t=e.target as HTMLInputElement;delete t.dataset.picking;add(t.files);t.value='';}}/></>;}
export const withFiles=(text:string,files:Attached[])=>files.length?(text.trim()||'Look at this:')+'\n\n'+files.map(f=>f.path).join('\n'):text.trim();
export function Grow({value,set,placeholder,send,paste}:{value:string,set:(v:string)=>void,placeholder:string,send?:()=>void,paste?:(f:File[])=>void}){
  const ref=useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(()=>{const t=ref.current!;t.style.height='auto';t.style.height=t.scrollHeight+'px';},[value]);
  return <textarea ref={ref} rows={1} value={value} placeholder={placeholder} aria-label={placeholder} onInput={e=>set((e.target as HTMLTextAreaElement).value)}
    onPaste={e=>{const files=Array.from(e.clipboardData?.files||[]);if(files.length&&paste){e.preventDefault();paste(files);}}}
    onKeyDown={e=>{if(send&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&(e.metaKey||matchMedia('(pointer:fine)').matches)){e.preventDefault();send();}}}/>;
}

type Sending={key:number,text:string,at:number};
// The message a new chat was started with, until the chat shows it itself.
export const firsts=new Map<string,string>();
export function Chat({id,data,hash,known}:{id:string,data:ChatData|null,hash:string,known?:any}){
  const [text,setText]=useState(()=>keep.get('draft-'+id)),[sending,setSending]=useState<Sending[]>(()=>{const first=firsts.get(id);firsts.delete(id);return first?[{key:1,text:first,at:Date.now()}]:[];}),[older,setOlder]=useState<Item[]>([]),[more,setMore]=useState<boolean|null>(null),[loading,setLoading]=useState(false),[stopping,setStopping]=useState(false),[fromMac,setFromMac]=useState('');
  const {files,add,remove,again,set:setFiles,ready}=useFiles(),scroller=useRef<HTMLDivElement>(null),stick=useRef(true),height=useRef(0),[far,setFar]=useState(false);
  const state=data?.state,items=useMemo(()=>{const have=new Set(data?.items.map(i=>i.id));return [...older.filter(i=>!have.has(i.id)),...(data?.items||[])];},[data?.items,older]),canMore=more??Boolean(data?.more);
  const write=(v:string)=>{setText(v);keep.set('draft-'+id,v);};
  // Messages on their way, until the chat itself shows them.
  useEffect(()=>{if(!sending.length)return;const same=(a:string,b:string)=>a.replace(/\s+/g,'')===b.replace(/\s+/g,'');setSending(l=>l.filter(s=>!items.some(i=>i.kind==='user'&&(i.at||0)>s.at-8000&&same(i.text||'',s.text))&&!(state?.queued||[]).some((q:string)=>same(q,s.text))&&Date.now()-s.at<600000));},[items,state?.queued]);
  useEffect(()=>{if(!state?.working)setStopping(false);},[state?.working]);
  useLayoutEffect(()=>{const s=scroller.current;if(!s)return;if(height.current){s.scrollTop+=s.scrollHeight-height.current;height.current=0;}else if(stick.current)s.scrollTop=s.scrollHeight;});
  useEffect(()=>{const s=scroller.current;if(!s)return;const o=new ResizeObserver(()=>{if(stick.current)s.scrollTop=s.scrollHeight;});o.observe(s);if(s.firstElementChild)o.observe(s.firstElementChild);return()=>o.disconnect();},[Boolean(data)]);
  const loadOlder=useCallback(async()=>{
    if(loading||!items.length)return;setLoading(true);
    try{const r=await call('chats/'+id+'/older?before='+encodeURIComponent(items[0].id));height.current=scroller.current?.scrollHeight||0;stick.current=false;setOlder(o=>{const have=new Set(o.map(i=>i.id));return [...r.items.filter((i:Item)=>!have.has(i.id)),...o];});setMore(r.more);}catch(e){failed(e);}finally{setLoading(false);}
  },[id,items,loading]);
  const scrolled=()=>{const s=scroller.current!,gap=s.scrollHeight-s.scrollTop-s.clientHeight;stick.current=gap<60;setFar(gap>500);if(s.scrollTop<300&&canMore&&!loading)void loadOlder();};
  const send=async(said=withFiles(text,files),typed=true)=>{
    if(state?.dialog){(document.activeElement as HTMLElement|null)?.blur();return;}
    if(!said||(typed&&!ready))return;
    const entry={key:Date.now(),text:said,at:Date.now()},before=text,had=files;setSending(l=>[...l,entry]);stick.current=true;if(typed){write('');setFiles([]);}navigator.vibrate?.(8);
    try{const r=await call('chats/'+id+'/send',{text:said});if(r.draft)setFromMac(r.draft);}
    catch(e){failed(e);setSending(l=>l.filter(s=>s.key!==entry.key));if(typed){write(before);setFiles(had);}}
  };
  const stop=async()=>{setStopping(true);try{await call('chats/'+id+'/stop',{});}catch(e){failed(e);setStopping(false);}};
  const blocks=useMemo(()=>{const out:({one:Item}|{steps:Item[]})[]=[];for(const i of items){const step=i.kind==='tool'&&!i.answers&&!i.plan;const last=out[out.length-1] as any;if(step){if(last?.steps)last.steps.push(i);else out.push({steps:[i]});}else out.push({one:i});}return out;},[items]);
  // A question that comes up while something is being typed waits above the box until that is done.
  const [typing,setTyping]=useState(false),answer=()=>(document.activeElement as HTMLElement|null)?.blur(),box=(e:FocusEvent)=>e.target instanceof HTMLTextAreaElement;
  const account=state?.account||known?.account,title=state?.title||known?.title||'',asks=state?.dialog,step=hash.startsWith('step=')?items.find(i=>i.id===hash.slice(5)):null;
  return <div class="page chat">
    <header class="bar">
      <button class="tap" aria-label="Back" onClick={back}><Icon name="back" size={24}/></button>
      <button class="heading" onClick={()=>go(location.pathname+'#menu')}><b>{title}</b>{account&&<Facts account={account} state={state} folder={state?.folder||known?.folder}/>}</button>
      <button class="tap" aria-label="Terminal screen" disabled={!state?.live} onClick={()=>go('/c/'+id+'/screen')}><Icon name="terminal"/></button>
      <button class="tap" aria-label="More" onClick={()=>go(location.pathname+'#menu')}><Icon name="more"/></button>
    </header>
    {data?.gone?<div class="empty">This chat is gone.</div>:<>
      <div class="scroll" ref={scroller} onScroll={scrolled}><div class="talk">
        {canMore&&<div class="wait">{loading&&<Spin/>}</div>}
        {!data&&<div class="wait"><Spin/></div>}
        {data&&!items.length&&!sending.length&&<div class="empty">{state?.live&&!state.ready?'Starting':'Say what to do.'}</div>}
        {blocks.map((b,n)=>'one' in b?<One key={b.one.id} item={b.one} chat={id}/>:<Steps key={b.steps[0].id} items={b.steps} live={Boolean(state?.working)&&n===blocks.length-1}/>)}
        {(state?.queued||[]).map((q:string)=><div class="later"><Said item={{id:'next',kind:'user',text:q}} chat={id}/><small>Next in line</small></div>)}
        {sending.map(s=><div class="later" key={s.key}><Said item={{id:'sending',kind:'user',text:s.text}} chat={id}/><small>{state?.ready||!state?'Sending':'Waiting to start'}</small></div>)}
      </div></div>
      {far&&<button class="latest" aria-label="Latest" onClick={()=>{stick.current=true;scroller.current!.scrollTop=scroller.current!.scrollHeight;}}><Icon name="latest"/></button>}
      {asks&&!typing&&<Question id={id} dialog={asks} wait={()=>{}}/>}
      <div class="dock" hidden={Boolean(asks)&&!typing} onMouseDown={hold} onFocusIn={e=>{if(box(e))setTyping(true);}} onFocusOut={e=>{if(box(e))setTyping(false);}}>
        {asks&&<button class="chip asks" onClick={answer}><Icon name="question" size={16}/><span>{asks.title||asks.question}</span><b>Answer</b></button>}
        {state?.working&&<div class="activity"><Spin size={13}/><span class="grow">{state.activity||'Working'}</span></div>}
        {state?.live&&!state.working&&state.suggestion&&!text&&!files.length&&<button class="chip suggest" onClick={()=>write(state.suggestion)}><Icon name="reply" size={15}/><span>{state.suggestion}</span></button>}
        {(fromMac||state?.draft)&&!text&&<button class="chip suggest" onClick={()=>{write(fromMac||state.draft);setFromMac('');}}><Icon name="draft" size={15}/><span>{fromMac||state.draft}</span></button>}
        <FileRow files={files} remove={remove} again={again}/>
        <div class="composer"><FileButton add={add}/><Grow value={text} set={write} placeholder={!state?'Message':state.live?'Message':'Message to continue'} send={()=>void send()} paste={add}/>
          {state?.working&&!text.trim()&&!files.length?<button class="send stop" aria-label="Stop" disabled={stopping} onClick={stop}>{stopping?<Spin/>:<Icon name="stop" size={18}/>}</button>
            :<button class="send" aria-label="Send" disabled={(!text.trim()&&!files.length)||!ready} onClick={()=>void send()}><Icon name="up"/></button>}
        </div>
      </div>
    </>}
    {step&&<StepSheet chat={id} item={step}/>}
    {hash==='move'&&state&&<Move id={id} state={state}/>}
    {hash==='files'&&<FileList chat={id}/>}
  </div>;
}

// Whose chat it is, where it works and what it runs on, in one line.
function Facts({account,state,folder}:{account:any,state:any,folder?:string}){
  return <small><Logo of={account.provider} size={13}/><span class="tint" style={{'--a':account.color} as any}>{account.name}</span><span class="short">{folder}</span>{state?.model&&<span class="model">{modelName(state.model)}{state.effort&&' '+effortName(state.effort)}<Icon name="down" size={13}/></span>}</small>;
}
export function Menu({id,state}:{id:string,state:any}){
  const [busy,setBusy]=useState(''),list=useModels(state.live?state.account.slot:undefined),[want,setWant]=useState<Choice|null>(null),next=useRef<Choice|null>(null),running=useRef(false);
  const now=want||{model:find(list,state.model)?.value,effort:state.effort||undefined};
  // Shown at once; the last one tapped is what the chat ends up with.
  const tune=async(c:Choice)=>{
    setWant(c);next.current=c;navigator.vibrate?.(8);if(running.current)return;running.current=true;
    try{while(next.current){const v=next.current;next.current=null;await call('chats/'+id+'/tune',v);}await new Promise(r=>setTimeout(r,1200));}catch(e){next.current=null;failed(e);}
    running.current=false;if(!next.current)setWant(null);else void tune(next.current);
  };
  const act=async(verb:string)=>{setBusy(verb);try{await call('chats/'+id+'/'+verb,{});back();}catch(e){failed(e);setBusy('');}};
  return <Sheet title={state.title}>
    {state.live&&<Tuner list={list} model={now.model} effort={now.effort} busy={Boolean(want)} note={state.context>=25?'A new model reads this chat again, which uses more of the limit once.':''} change={c=>void tune(c)}/>}
    <div class="facts">{state.context>0&&<span class="with-icon"><i class="meter" style={{'--v':state.context+'%'} as any}/>Context {Math.round(state.context)}%</span>}{state.mode&&state.mode!=='bypass'&&<span class="cap">{state.mode}</span>}</div>
    <button class="row" onClick={()=>go('/c/'+id+'#files',true)}><Icon name="file"/><span class="grow">Files</span></button>
    <button class="row" onClick={()=>go('/c/'+id+'#move',true)}><Icon name="swap"/><span class="grow">Move to another account</span></button>
    {state.live?<button class="row" disabled={Boolean(busy)} onClick={()=>act('close')}><Icon name="power"/><span class="grow">{state.working?'Stop and close':'Close'}</span>{busy==='close'&&<Spin/>}</button>
      :<button class="row" disabled={Boolean(busy)} onClick={()=>act('open')}><Icon name="play"/><span class="grow">Open again</span>{busy==='open'&&<Spin/>}</button>}
  </Sheet>;
}
function Move({id,state}:{id:string,state:any}){
  const [busy,setBusy]=useState('');
  const move=async(slot:string)=>{if(busy)return;setBusy(slot);try{const r=await call('chats/'+id+'/move',{slot});if(r.id!==id)go('/c/'+r.id,true);else back();}catch(e){failed(e);setBusy('');}};
  return <Sheet tall title="Move to">
    <AccountList provider={state.account.provider} without={state.account.slot} busy={busy} choose={move}/>
  </Sheet>;
}

// The chat's own terminal, for anything the rest does not cover.
const ANSI=['#3a3d44','#e5675f','#6cc08b','#d9b05c','#6ea0ec','#c78bd9','#5fbfc4','#d6d8dc','#7d828c','#f0837b','#8ad3a5','#ecc878','#8fb8f5','#d9a6e8','#84d6da','#ffffff'];
const color=(c:any)=>c==null?undefined:typeof c==='string'?c:c<16?ANSI[c]:c<232?'#'+[Math.floor((c-16)/36),Math.floor((c-16)/6)%6,(c-16)%6].map(v=>(v?55+v*40:0).toString(16).padStart(2,'0')).join(''):'#'+(8+(c-232)*10).toString(16).padStart(2,'0').repeat(3);
const wideChar=(c:string)=>/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/u.test(c);
// Marks a phone would draw as emoji or empty boxes.
const MARK:Record<string,string>={'⏺':'●','⏵':'►','⏸':'‖','⏹':'■'};
// Claude Code and Codex keep two columns at the left for their marks. They can be drawn
// narrower where every line leaves the second one free or is a rule.
const start=(runs:any[])=>{let t='';for(const r of runs){t+=r[0];if(t.length>4)break;}return [...t.replace(/\u00a0/g,' ')];};
const RULE=/^[─━═╌▔▁]$/;
function hangs(lines:any[][]){
  return lines.every(l=>{const [a,b]=start(l);if(a===undefined)return true;if(/[│┃╭╮╰╯┌└├╔╚║]/.test(a))return false;
    return b===undefined||b===' '||RULE.test(a)||(a===' '&&/─\s*$/.test(l[l.length-1][0]));});
}
function Line({runs,hang}:{runs:any[],hang?:boolean}){
  if(hang&&runs.length){
    const [a,b]=start(runs);
    if(b===' '&&!RULE.test(a)){
      let cut=2;const rest=runs.map(([t,...s])=>{const c=[...t],n=Math.min(cut,c.length);cut-=n;return [c.slice(n).join(''),...s];}).filter(r=>r[0]);
      return <div><span class="mark"><Runs runs={[[a,...runs[0].slice(1)]]}/></span><Runs runs={rest}/></div>;
    }
  }
  return <div>{runs.length?<Runs runs={runs}/>:' '}</div>;
}
function Runs({runs}:{runs:any[]}){
  return <>{runs.map(([t,fg,bg,f])=>{
    const a=color(f&16?(bg??0):fg),b=color(f&16?(fg??7):bg),style={color:a,background:b,fontWeight:f&1?600:undefined,opacity:f&2?.6:undefined,fontStyle:f&4?'italic':undefined,textDecoration:f&8?'underline':undefined};
    return <span style={style}>{/^[\x20-\x7e]*$/.test(t)?t:[...t].map(c=>/[\x20-\x7e\u00c0-\u1ef9]/.test(c)?c:<i style={{width:wideChar(c)?'2ch':'1ch'}}>{MARK[c]||c}</i>)}</span>;
  })}</>;
}
const KEYS:[string,string,string?][]=[['Escape','Esc'],['Tab','Tab'],['BTab','⇧Tab'],['Left','','back'],['Up','','up'],['Down','','latest'],['Right','','right']];
const MORE:[string,string,string?][]=[['C-c','^C'],['C-o','^O'],['C-r','^R'],['C-u','^U'],['Space','Space'],['BSpace','⌫'],['PageUp','PgUp'],['PageDown','PgDn']];
// Text size when the terminal takes the phone's own size, and the room one row needs.
const SIZE=11.5,ROW=1.42,SIDES=8;
let ratio=0;
function charWidth(box:HTMLElement){if(!ratio){const s=document.createElement('span');s.className='term';s.style.cssText='position:absolute;visibility:hidden;padding:0;font-size:100px';s.textContent='0'.repeat(20);box.append(s);ratio=s.getBoundingClientRect().width/2000||.602;s.remove();}return ratio;}
export function ScreenView({id,state,title}:{id:string,state:any,title:string}){
  const [shot,setShot]=useState<{lines:any[][],cols:number}|null>(null),[text,setText]=useState(''),[more,setMore]=useState(()=>keep.get('keys')==='1'),[size,setSize]=useState(SIZE);
  const poke=useRef(()=>{}),box=useRef<HTMLDivElement>(null),room=useRef({width:0,height:0,cols:0,rows:0}),stick=useRef(true),touched=useRef(false),cols=shot?.cols||0;
  const hang=shot!==null&&state?.tool!=='shell'&&hangs(shot.lines);
  // The size asked for is that of the page without the keyboard, so typing does not reshape the terminal.
  const measure=()=>{
    const b=box.current!,r=room.current,w=charWidth(b);if(b.clientWidth!==r.width)Object.assign(r,{width:b.clientWidth,height:0});
    if(b.clientHeight>r.height)r.height=b.clientHeight;
    r.cols=Math.floor((r.width-SIDES)/(w*SIZE));r.rows=Math.floor((r.height-12)/(SIZE*ROW));
    if(cols)setSize(Math.max(7.4,Math.min(14,(r.width-SIDES)/(cols*w))));
    if(stick.current)b.scrollTop=b.scrollHeight;
  };
  useLayoutEffect(()=>{measure();const o=new ResizeObserver(measure);o.observe(box.current!);return()=>o.disconnect();},[cols]);
  useLayoutEffect(()=>{if(stick.current)box.current!.scrollTop=box.current!.scrollHeight;},[shot,size]);
  useEffect(()=>{let on=true,timer=0;const look=async()=>{clearTimeout(timer);if(document.visibilityState==='visible')try{const r=await call('chats/'+id+'/screen?cols='+room.current.cols+'&rows='+room.current.rows+(touched.current?'&touched':''));touched.current=false;if(on)setShot(r);}catch(e){if(on&&(e as any).status){failed(e);back();return;}}if(on)timer=window.setTimeout(look,600);};poke.current=()=>{clearTimeout(timer);timer=window.setTimeout(look,150);};void look();return()=>{on=false;clearTimeout(timer);};},[id]);
  const press=(body:any)=>{stick.current=true;return call('chats/'+id+'/keys',body).then(r=>{setShot(r);poke.current();},failed);};
  // Pulling past the end of what is here scrolls the terminal itself.
  const pull=useRef({y:0,left:0,lines:0,busy:false});
  const scroll=async(n:number)=>{const p=pull.current;p.lines+=n;if(p.busy)return;p.busy=true;while(p.lines){const v=p.lines;p.lines=0;try{setShot(await call('chats/'+id+'/keys',{scroll:v}));}catch(e){failed(e);p.lines=0;}}p.busy=false;poke.current();};
  const moved=(e:TouchEvent)=>{
    const p=pull.current,b=box.current!,y=e.touches[0].clientY,d=y-p.y;p.y=y;if(e.touches.length>1)return;
    if(!(d>0?b.scrollTop<=0:b.scrollTop+b.clientHeight>=b.scrollHeight-1)){p.left=0;return;}
    p.left+=d;const n=Math.trunc(p.left/STEP);if(n){p.left-=n*STEP;void scroll(-n);}
  };
  const button=([key,label,icon]:[string,string,string?])=><button class={label.length>3?'long':''} aria-label={label||key} onClick={()=>void press({key})}>{icon?<Icon name={icon} size={18}/>:label}</button>;
  return <div class="page terminal">
    <header class="bar"><button class="tap" aria-label="Back" onClick={back}><Icon name="back" size={24}/></button><button class="heading" onClick={()=>go(location.pathname+'#menu')}><b>{title}</b>{state?.account&&<Facts account={state.account} state={state} folder={state.folder}/>}</button>{state?.working&&<span class="tap" role="status" aria-label="Working"><Spin/></span>}</header>
    <div class="scroll" ref={box} onScroll={()=>{const b=box.current!;stick.current=b.scrollHeight-b.scrollTop-b.clientHeight<24;}} onTouchStart={e=>{touched.current=true;pull.current.y=e.touches[0].clientY;pull.current.left=0;}} onTouchMove={moved}>{shot?<div class="term" style={{fontSize:size+'px'}}>{shot.lines.map(l=><Line runs={l} hang={hang}/>)}</div>:<div class="wait"><Spin/></div>}</div>
    <div class="typing" onMouseDown={hold}>
      <div class="keys">{KEYS.map(button)}<button aria-label="More keys" aria-expanded={more} onClick={()=>{keep.set('keys',more?'':'1');setMore(!more);}}><Icon name="more" size={18}/></button>{more&&MORE.map(button)}</div>
      <form class="composer" onSubmit={e=>{e.preventDefault();void press(text?{text,key:'Enter'}:{key:'Enter'});setText('');}}><input value={text} onInput={e=>setText((e.target as HTMLInputElement).value)} placeholder="Type into the terminal" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck={false} enterkeyhint="send"/>
        {text&&<button type="button" class="chip" aria-label="Type without Enter" onClick={()=>{void press({text});setText('');}}>Type</button>}<button class="send" aria-label={text?'Type and press Enter':'Enter'}><Icon name="enter"/></button></form>
    </div>
  </div>;
}
// How far a finger moves for one turn of the wheel.
const STEP=14;
