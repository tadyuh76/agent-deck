#!/usr/bin/env node
// The deck on the owner's phone. It listens on this Mac only; Tailscale brings
// the phone to it over the owner's private network, and every request must come
// from a paired phone of theirs. Started at login (service.js).
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const deck=path.dirname(__dirname),{logFile,home}=require(deck+'/paths');
const usage=require(deck+'/account-usage'),registry=require(deck+'/account-registry'),folders=require(deck+'/folders'),providers=require(deck+'/providers'),settings=require(deck+'/settings');
const {choices}=require(deck+'/continuation');
const devices=require('./devices'),push=require('./push'),chats=require('./chats'),act=require('./act'),screen=require('./screen'),fit=require('./fit'),models=require('./models'),links=require('./links'),files=require('./files');
const {Conversation}=require('./transcript'),{Problem}=act;
const {PORT,HTTPS}=require('./service'),DIST=__dirname+'/dist',{UPLOADS}=files;
const log=text=>fs.appendFileSync(logFile,new Date().toISOString()+' Phone: '+String(text).replace(/\s+/g,' ').trim()+'\n');
let me={};

// ---- Who is asking -------------------------------------------------------
async function visitor(req){
  if(req.headers.host!==me.host+':'+HTTPS)return null;
  const device=await devices.who(String(req.headers['x-forwarded-for']||'').split(',')[0].trim());
  if(!device||device.tagged||!me.owner||device.login!==me.owner||req.headers['tailscale-user-login']!==me.owner)return null;
  const token=(req.headers.cookie||'').match(/(?:^|;\s*)__Host-deck=([A-Za-z0-9_-]{20,80})/)?.[1];
  return {device,paired:token?devices.known(token,device.node):undefined};
}

// ---- What is happening ---------------------------------------------------
const listeners=new Set();
const emit=(res,event,value)=>res.write('event: '+event+'\ndata: '+JSON.stringify(value)+'\n\n');
let homeText='',roster=[];
const pending=new Map(),worked=new Map();
function notice(list){
  for(const chat of list){
    const before=worked.get(chat.id);
    if(chat.state==='working')worked.set(chat.id,{state:'working',since:before?.state==='working'?before.since:Date.now()});
    else if(before&&before.state!==chat.state){
      const long=before.state==='working'&&Date.now()-before.since>15000;
      if(chat.state==='needs')pending.set(chat.id,{state:'needs',at:Date.now()});
      else if(long)pending.set(chat.id,{state:'ready',at:Date.now()});
      worked.set(chat.id,{state:chat.state,since:Date.now()});
    }else if(!before)worked.set(chat.id,{state:chat.state,since:Date.now()});
    const due=pending.get(chat.id);
    if(!due)continue;
    if(due.state!==chat.state){pending.delete(chat.id);continue;}
    if(Date.now()-due.at<(due.state==='needs'?2500:7000))continue;
    pending.delete(chat.id);
    if(listeners.size)continue;
    const dialog=chats.stateOf(chat.id)?.dialog;
    void push.tell({title:chat.title,body:chat.state==='needs'?note(dialog)||chat.text:chat.text||'Finished',chat:chat.id,tag:chat.id,needs:chat.state==='needs',...(chat.state==='needs'?answers(dialog):{})});
  }
}
// What is asked, without the words every question shares.
function note(d){
  if(!d)return '';
  const plain=/^(do you want to proceed\??|would you like to run the following command\??)$/i,lines=d.body.split('\n').map(l=>l.trim()).filter(l=>l&&!/^(bash command|environment: \S+)$/i.test(l)).slice(0,6);
  return [d.warning,plain.test(d.question)?'':d.question,...lines].filter(Boolean).join('\n').slice(0,400)||d.question;
}
// Yes and No can be answered from the notification itself.
function answers(d){
  if(!d||d.multiple||d.ask||d.hidden)return {};
  const yes=d.options.findIndex(o=>/^yes(, proceed)?$/i.test(o.label)),no=d.options.findIndex(o=>/^no\b/i.test(o.label));
  return yes>=0&&no>=0?{mark:screen.mark(d),yes,no}:{};
}
async function watchHome(){
  for(;;){
    const looking=listeners.size>0;
    if(looking||push.wanted().length){
      try{
        roster=await chats.live();notice(roster);
        const value={chats:roster,tabs:chats.tabs()},text=JSON.stringify(value);
        if(text!==homeText){homeText=text;for(const l of listeners)emit(l.res,'home',value);}
      }catch(error){log('List: '+error.message);}
    }
    await new Promise(resolve=>{const timer=setTimeout(resolve,looking?1200:4000);wake=()=>{clearTimeout(timer);resolve();};});
  }
}
let wake=()=>{};

// One open chat, for everyone looking at it.
const open=new Map();
class Viewer{
  constructor(id){this.id=id;this.clients=new Set();this.conv=null;this.state=null;this.stateText='';this.checked=0;this.left=Date.now();this.places=new Set();}
  static of(id){let v=open.get(id);if(!v){if(!chats.one(id))return null;v=new Viewer(id);open.set(id,v);}v.left=Date.now();return v;}
  locate(){
    const row=this.row=chats.one(this.id);if(!row)return false;
    const {file}=chats.conversation(row);
    if(file&&file!==this.conv?.file){this.conv=new Conversation(file,row.tool);this.conv.older(50);return true;}
    return false;
  }
  async look(){
    const row=this.row;let now=null;
    try{now=screen.read(await chats.capture(row.tmux_session));}catch{}
    // A look that failed or caught the screen half drawn changes nothing yet: what is being typed
    // on the phone would be interrupted for it.
    const before=this.state,half=!now||(before?.dialog&&!now.dialog&&!now.ready&&!now.working);
    if(before?.live&&(chats.tuning.has(this.id)||(half&&(this.misses=(this.misses||0)+1)<3)))return before;
    this.misses=0;
    const asks=now?.dialog&&!now.dialog.offer?this.explain(now.dialog):null;
    const known=roster.find(c=>c.id===this.id);
    return {live:Boolean(now),ready:Boolean(now?.ready),working:Boolean(now?.working),activity:now?.activity||'',dialog:asks,suggestion:now?.suggestion||'',draft:now?.draft||'',model:now?.model||before?.model||'',effort:(row.tool==='claude'&&this.conv?.effort)||now?.effort||(now?.model?'':before?.effort)||'',context:now?.context||0,mode:now?.mode||'',
      title:chats.named(row.title,known?.title&&!/^New chat$/.test(known.title)?known.title:this.conv?.items.find(i=>i.kind==='user'&&!i.command)?.text.slice(0,80)),account:chats.person(row.account),folder:chats.folderName(row.project_path),tool:row.tool,readable:Boolean(this.conv),queued:this.conv?.queued||[]};
  }
  // Fills in what does not fit on the chat's screen: a whole command, change, plan or list of
  // answers. It is shown only where it agrees with the screen; otherwise the screen's own words are.
  explain(dialog){
    const value={...dialog,mark:screen.mark(dialog),title:chats.brief(dialog)},squash=t=>String(t||'').replace(/[\s│↓↑]+/g,''),body=squash(dialog.body);
    // Codex shows the command it asks about under its reason.
    const asked=dialog.body.match(/(?:^|\n)\$ ([\s\S]+)$/);
    if(asked&&this.row.tool==='codex'){value.tool={icon:'terminal',title:'Run a command',detail:asked[1].split('\n').map(l=>l.replace(/^ {2}/,'')).join('\n').trim()};value.body=(dialog.body.slice(0,asked.index).match(/Reason:\s*([\s\S]+)/)?.[1]||'').replace(/\s+/g,' ').trim();return value;}
    const waiting=(this.conv?.items||[]).slice(-40).filter(i=>i.kind==='tool'&&!i.done);
    if(dialog.ask){
      const q=waiting.flatMap(i=>i.questions||[]).find(q=>squash(q.question)===squash(dialog.question));
      if(q){
        value.header=q.header;
        value.options=dialog.options.map(o=>{const full=q.options.find(x=>squash(x.label)===squash(o.label));return full?{...o,label:full.label,about:full.description||o.about}:o;});
        value.missing=q.options.length-value.options.filter(o=>q.options.some(x=>x.label===o.label)).length;
      }
      return value;
    }
    for(const call of waiting){
      if(call.name==='Bash'&&call.detail){const whole=squash(call.detail);if(body.includes(whole.slice(0,60))||(dialog.hidden&&whole.length>30&&body.includes(whole.slice(-30))))value.tool={icon:'terminal',title:call.title,detail:call.detail};}
      else if(call.name==='ExitPlanMode'){
        // The plan as it stands now: the one kept with the question can be an older draft.
        let plan='';try{if(/^\/Users\/[^/]+\/\.claude[\w-]*\/plans\/[^/]+\.md$/.test(call.planFile||''))plan=fs.readFileSync(call.planFile,'utf8').slice(0,30000);}catch{}
        plan=[plan,call.plan].find(p=>{const first=squash(String(p||'').split('\n').find(l=>l.trim())?.replace(/[#*`_]/g,''));return first&&squash(body.replace(/[#*`_]/g,'')).includes(first.slice(0,50));});
        if(plan)value.tool={icon:'plan',title:'Plan',plan};
      }else if(/^(Write|Edit|MultiEdit)$/.test(call.name)&&squash(dialog.question+dialog.body).includes(squash(path.basename(call.detail||'\0'))))try{
        const step=this.conv.step(call.id),diff=step.diff||String(step.input).replace(/\n$/,'').split('\n').map(l=>'+'+l).join('\n'),line=diff.split('\n').map(l=>squash(l.slice(1))).find(l=>l.length>3);
        if(!line||body.includes(line.slice(0,30)))value.tool={icon:'edit',title:path.basename(call.detail),file:call.detail,diff:diff.slice(0,40000)};
      }catch{}
      if(value.tool){value.body='';break;}
    }
    return value;
  }
  // Messages as the phone gets them, with the files they mean.
  marked(items){return files.mark(items,this.row?.project_path,this.places);}
  snapshot(){return {id:this.id,reset:true,items:this.marked(this.conv?.items.slice(-120)||[]),more:Boolean(this.conv&&(this.conv.more||this.conv.items.length>120)),state:this.state};}
  send(value){for(const res of this.clients)emit(res,'chat',{id:this.id,...value});}
  async run(){
    if(this.running)return;this.running=true;
    while(this.clients.size){
      const out={};
      try{
        if(Date.now()-this.checked>2000){this.checked=Date.now();if(this.locate())Object.assign(out,this.snapshot());}
        if(!this.row){this.send({gone:true});break;}
        const news=this.conv?.newer();
        if(news&&!out.reset){if(news.reset)Object.assign(out,this.snapshot());else if(news.items.length)out.items=this.marked(news.items);}
        const state=await this.look(),text=JSON.stringify(state);
        if(text!==this.stateText){this.stateText=text;this.state=state;out.state=state;}
        if(Object.keys(out).length)this.send(out);
      }catch(error){log('Chat: '+error.message);}
      await new Promise(resolve=>{const timer=setTimeout(resolve,this.state?.working||this.hot>Date.now()?450:900);this.wake=()=>{clearTimeout(timer);resolve();};});
    }
    this.running=false;this.left=Date.now();
  }
  async join(res){
    this.locate();if(this.conv&&this.running!==true)this.conv.newer();
    if(this.row){this.state=await this.look();this.stateText=JSON.stringify(this.state);}
    emit(res,'chat',this.row?this.snapshot():{id:this.id,gone:true});
    this.clients.add(res);void this.run();
  }
}
setInterval(()=>{for(const [id,v] of open)if(!v.clients.size&&Date.now()-v.left>180000)open.delete(id);},60000).unref();
const touch=id=>{const v=open.get(id);if(v){v.hot=Date.now()+4000;v.wake?.();}wake();};

// ---- Requests ------------------------------------------------------------
function body(req,limit=1<<20){return new Promise((resolve,reject)=>{const parts=[];let size=0;req.on('data',d=>{size+=d.length;if(size>limit){reject(new Problem('That is too large.'));req.destroy();}else parts.push(d);});req.on('end',()=>resolve(Buffer.concat(parts)));req.on('error',reject);});}
const json=async req=>{try{return JSON.parse((await body(req)).toString('utf8')||'{}');}catch(error){if(error instanceof Problem)throw error;throw new Problem('Could not read that.');}};
function reply(res,status,value,headers={}){const text=JSON.stringify(value);res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...headers});res.end(text);}
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.wasm':'application/wasm','.webmanifest':'application/manifest+json','.css':'text/css; charset=utf-8','.png':'image/png','.woff2':'font/woff2'};
const SAFE={'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
function page(res,url){
  let file=path.normalize(url.pathname);if(file==='/'||/^\/(c|new|limits|files)(\/|$)/.test(file))file='/index.html';
  const full=DIST+file;if(!full.startsWith(DIST+'/')||!fs.existsSync(full)||!fs.statSync(full).isFile()){res.writeHead(404,SAFE);return res.end();}
  res.writeHead(200,{...SAFE,'content-type':TYPES[path.extname(full)]||'application/octet-stream','cache-control':file.startsWith('/a/')?'public, max-age=31536000, immutable':'no-cache'});
  fs.createReadStream(full).pipe(res);
}
function limits(value){
  if(!value)return {status:'unknown',windows:[]};
  const now=Date.now(),list=(value.windows||[]).filter(w=>typeof w.used_pct==='number').map(w=>{const reset=Date.parse(w.resets_at),fresh=!Number.isFinite(reset)||reset<=now;return {name:({'5h':'5 hours','7d':'Week',Week:'Week','30d':'Month','7d-model':(w.model||'Opus')+' week'})[w.window]||w.window,left:fresh?100:Math.max(0,Math.round(100-w.used_pct)),reset:fresh?0:reset};});
  return {status:value.status,windows:list};
}
function accounts(){
  usage.refresh();registry.refresh();
  const snapshot=usage.read(),best={};
  for(const kind of ['claude','codex']){const first=registry.accounts.find(a=>a.provider===kind);if(first)best[kind]=choices({account:first.slot},snapshot,Date.now(),true).find(c=>c.recommended)?.account.slot;}
  return {accounts:registry.accounts.map(a=>{const l=limits(snapshot.accounts[a.slot]),room=l.windows.length?Math.min(...l.windows.map(w=>w.left)):null;return {...chats.person(a.slot),kind:providers.of(a).name,...l,room,best:best[a.provider]===a.slot};}),autoContinue:settings.read().autoContinue,checked:snapshot.checked_at||0};
}

async function api(req,res,url,guest){
  const parts=url.pathname.split('/').slice(2),[area,id,verb,item,n]=parts;
  if(req.method==='POST'){
    if(req.headers['x-deck']!=='1'||(req.headers.origin&&req.headers.origin!=='https://'+me.host+':'+HTTPS))return reply(res,403,{error:'Not allowed.'});
    if(area==='pair'){
      const token=devices.pair((await json(req)).code,guest.device);
      if(!token)return reply(res,403,{error:'This code has expired. Show a new one on your Mac.'});
      log('paired '+guest.device.name);
      return reply(res,200,{ok:true},{'set-cookie':'__Host-deck='+token+'; Path=/; Max-Age=34560000; Secure; HttpOnly; SameSite=Lax'});
    }
  }
  if(area==='me'&&!guest.paired)return reply(res,200,{paired:false,name:guest.device.name});
  if(!guest.paired)return reply(res,401,{error:'This phone is not paired.'});
  if(req.method==='GET')switch(area){
    case 'me':return reply(res,200,{paired:true,name:guest.paired.name,push:Boolean(guest.paired.push),pushKey:push.publicKey,mac:me.host.split('.')[0]});
    case 'stream':{
      res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','x-accel-buffering':'no'});res.write('retry: 1500\n\n');
      const listener={res,device:guest.paired.id};listeners.add(listener);wake();
      if(homeText)emit(res,'home',JSON.parse(homeText));
      const chat=url.searchParams.get('chat'),viewer=chat&&Viewer.of(chat);
      if(chat&&!viewer)emit(res,'chat',{id:chat,gone:true});
      const beat=setInterval(()=>res.write(': \n\n'),15000);
      // An unpaired phone is let go at once.
      const still=setInterval(()=>{if(!devices.read().devices.some(d=>d.id===listener.device))res.end();},5000);
      const end=()=>{clearInterval(beat);clearInterval(still);listeners.delete(listener);viewer?.clients.delete(res);viewer?.wake?.();};
      req.on('close',end);res.on('error',end);
      if(viewer)await viewer.join(res);
      return;
    }
    case 'models':return reply(res,200,{models:(await models.offered(chats.account(id))).map(({value,label,efforts})=>({value,label,efforts}))});
    case 'saved':return reply(res,200,{chats:await chats.saved(url.searchParams.get('q')||'')});
    case 'accounts':if(url.searchParams.has('fresh'))usage.refresh(true);return reply(res,200,{...accounts(),folders:chats.recentFolders()});
    case 'folders':return reply(res,200,{folders:folders.suggestions(url.searchParams.get('q')||'').slice(0,40).map(f=>({name:f.name.replace(/\/$/,''),path:folders.resolve(f.value.replace(/\/$/,'')),where:f.value.replace(/[^/]+\/$/,'').replace(/\/$/,'')}))});
    case 'folder':{let value;try{value=files.folder(url.searchParams.get('at'));}catch(error){log(error.message);throw new Problem('This Mac does not let the deck look in this folder.',{status:403});}if(!value)throw new Problem('This folder is gone or cannot be opened here.',{status:404});return reply(res,200,value);}
    case 'file':if(!files.serve(req,res,url.searchParams.get('path'),url.searchParams.get('key'),url.searchParams.has('save')))throw new Problem('This file is gone or cannot be opened here.',{status:404});return;
    case 'about':{const value=await files.about(url.searchParams.get('path'),url.searchParams.get('key'));if(!value)throw new Problem('This file is gone or cannot be opened here.',{status:404});return reply(res,200,value);}
    case 'preview':if(!files.part(req,res,id,verb)){res.writeHead(404);res.end();}return;
    case 'chats':{
      const v=Viewer.of(id);if(!v)throw new Problem('This chat is gone.',{status:404});if(!v.conv)v.locate();
      if(verb==='older'){const before=url.searchParams.get('before'),at=v.conv?v.conv.items.findIndex(i=>i.id===before):-1;if(at>0)return reply(res,200,{items:v.marked(v.conv.items.slice(Math.max(0,at-60),at)),more:at>60||v.conv.more});const items=v.marked(v.conv?.older(50)||[]);return reply(res,200,{items,more:Boolean(v.conv?.more)});}
      if(verb==='files'){const at=v.conv?.file;return reply(res,200,{files:at?await files.all(new Conversation(at,v.row.tool),v.row.project_path):[]});}
      if(verb==='step'){const s=v.conv?.step(item);if(!s)throw new Problem('This step is gone.',{status:404});return reply(res,200,{...s,files:files.used(v.conv.byId.get(item),v.row.project_path,v.places)});}
      if(verb==='image'){const image=v.conv?.image(item,Number(n)||0);if(!image||!/^image\/(png|jpeg|gif|webp)$/.test(image.type)){res.writeHead(404);return res.end();}res.writeHead(200,{'content-type':image.type,'cache-control':'private, max-age=86400','x-content-type-options':'nosniff'});return res.end(image.data);}
      if(verb==='screen'){const row=chats.one(id);await fit.fit(row.tmux_session,Number(url.searchParams.get('cols')),Number(url.searchParams.get('rows')),url.searchParams.has('touched')).catch(()=>{});const {cols,raw}=await chats.frame(row.tmux_session).catch(()=>{throw new Problem('This chat is not running.');});return reply(res,200,{cols,lines:screen.plainRuns(raw)});}
    }
  }
  if(req.method==='POST')switch(area){
    case 'photo':{
      const type=String(req.headers['content-type']||''),ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','application/pdf':'pdf'}[type];
      if(!ext)throw new Problem('Send a photo or a PDF.');
      const bytes=await body(req,30<<20);fs.mkdirSync(UPLOADS,{recursive:true,mode:0o700});
      const name=UPLOADS+'/'+new Date().toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-')+'-'+crypto.randomBytes(2).toString('hex')+'.'+ext;
      fs.writeFileSync(name,bytes,{mode:0o600});return reply(res,200,{path:name});
    }
    case 'push':{
      const {subscription}=await json(req);
      if(subscription&&!/^https:\/\//.test(subscription.endpoint||''))throw new Problem('Could not turn on notifications.');
      devices.write(s=>{const d=s.devices.find(d=>d.id===guest.paired.id);if(!d)return;if(subscription)d.push=subscription;else delete d.push;});wake();
      if(subscription)void push.deliver({...guest.paired,push:subscription},{title:'Agent Deck',body:'You will hear from your chats here while you are away from the Mac.',tag:'hello'});
      return reply(res,200,{ok:true});
    }
    case 'unpair':devices.write(s=>{s.devices=s.devices.filter(d=>d.id!==guest.paired.id);});return reply(res,200,{ok:true},{'set-cookie':'__Host-deck=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax'});
    case 'settings':{const {autoContinue}=await json(req);if(typeof autoContinue==='boolean')settings.write({autoContinue});return reply(res,200,{ok:true});}
    case 'link':return reply(res,200,{url:await links.reach((await json(req)).url,me.ip)});
    case 'chats':{
      const value=await json(req);let out;
      if(!id)out=await act.begin(value);
      else switch(verb){
        case 'send':{const text=String(value.text||'').trim();if(!text)throw new Problem('Write something first.');out=await act.send(id,text.slice(0,100000));break;}
        case 'choose':out=await act.choose(id,String(value.mark||''),Number(value.option),value.text===undefined?undefined:String(value.text));break;
        case 'dismiss':out=await act.dismiss(id,String(value.mark||''));break;
        case 'stop':out=await act.stop(id);break;
        case 'keys':out=await act.keys(id,value);break;
        case 'tune':out=await act.tune(id,{model:value.model&&String(value.model),effort:value.effort&&String(value.effort)});break;
        case 'open':out=await act.open(id);break;
        case 'close':out=await act.close(id);break;
        case 'move':out=await act.move(id,String(value.slot||''));break;
        default:throw new Problem('Unknown request.',{status:404});
      }
      if(id)touch(id);else wake();
      return reply(res,200,out);
    }
  }
  reply(res,404,{error:'Not found.'});
}
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://deck'),guest=await visitor(req);
    if(!guest){res.writeHead(403,{'content-type':'text/plain'});return res.end('Not available.');}
    if(url.pathname.startsWith('/api/'))await api(req,res,url,guest);
    else if(req.method==='GET'||req.method==='HEAD')page(res,url);
    else{res.writeHead(405);res.end();}
  }catch(error){
    if(!(error instanceof Problem))log(error.stack||error.message);
    if(res.headersSent)return res.end();
    reply(res,error.status||(error instanceof Problem?409:500),{error:error instanceof Problem?error.message:'Something went wrong. Try again.',...(error.changed?{changed:true}:{})});
  }
});

// Keeps this Mac's private address pointing here.
async function address(){
  try{
    const now=await devices.self();if(now.online&&now.owner)me=now;
    if(!me.host)return;
    links.allow(devices,me);
    const config=JSON.parse(await devices.run(['serve','status','--json']))||{},handler=config.Web?.[me.host+':'+HTTPS]?.Handlers?.['/'];
    if(handler?.Proxy!=='http://127.0.0.1:'+PORT)await devices.run(['serve','--bg','--https='+HTTPS,'http://127.0.0.1:'+PORT],20000);
  }catch(error){log('Address: '+error.message);}
}
process.on('unhandledRejection',error=>log(error?.stack||error));
// After a restart Tailscale takes a while to come up, so look often until it does.
async function keepAddress(){await address();setTimeout(keepAddress,me.host?120000:4000);}
server.listen(PORT,'127.0.0.1',async()=>{void keepAddress();void fit.tidy();files.tidy();setInterval(files.tidy,86400000);void watchHome();});
server.on('error',error=>{log(error.message);process.exit(1);});
