// The deck's chats as the phone shows them: which run now and what each is
// doing, which are saved from before, and where each is open on the Mac.
const fs=require('fs'),cp=require('child_process'),path=require('path');
const {DatabaseSync}=require('node:sqlite');
const deck=path.dirname(__dirname),{home,mux}=require(deck+'/paths'),env=require(deck+'/terminal-env');
const registry=require(deck+'/account-registry'),panels=require(deck+'/panels'),codexChats=require(deck+'/codex-chats'),{cli}=require(deck+'/continuation');
const {claudeFile,peek}=require('./transcript'),screen=require('./screen');
const data=home+'/.local/share/agent-deck',HOOKS=data+'/hooks/';

function tmux(args,timeout=5000){return new Promise((resolve,reject)=>cp.execFile(mux,['-u','-L','agent-deck-managed',...args],{env,timeout,maxBuffer:32<<20,encoding:'utf8'},(error,out)=>error?reject(error):resolve(out)));}
const target=name=>'='+name+':';
const readJson=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}};

let db;
function rows(sql,...values){
  for(let attempt=0;;attempt++)try{db||=new DatabaseSync(data+'/profiles/default/state.db',{readOnly:true,timeout:3000});return db.prepare(sql).all(...values);}
  catch(error){try{db?.close();}catch{}db=null;if(attempt)throw error;}
}
const FIELDS='id,title,project_path,tool,account,tmux_session,tool_data,created_at,last_accessed,archived_at';
const parsed=new Map();
function details(row){const old=parsed.get(row.id);if(old?.text===row.tool_data)return old.value;let value={};try{value=JSON.parse(row.tool_data);}catch{}parsed.set(row.id,{text:row.tool_data,value});return value;}
const one=id=>/^[a-zA-Z0-9_-]{8,128}$/.test(id||'')?rows('select '+FIELDS+' from instances where id=?',id)[0]:undefined;

const helpers=new Map();
function helper(file){
  if(helpers.has(file))return helpers.get(file);
  let head='';try{const fd=fs.openSync(file,'r');try{const b=Buffer.alloc(65536);head=b.subarray(0,fs.readSync(fd,b,0,b.length,0)).toString('latin1');}finally{fs.closeSync(fd);}}catch{return false;}
  const kind=head.match(/"entrypoint":"([^"]*)"/)?.[1];if(!kind)return false;
  if(helpers.size>500)helpers.clear();helpers.set(file,kind.startsWith('sdk'));return helpers.get(file);
}
// Codex starts a conversation only with its first message, too late for the deck to learn which one
// it is. It is the one file the chat's Codex has open.
const run=(file,args)=>new Promise(resolve=>cp.execFile(file,args,{timeout:8000,maxBuffer:16<<20},(error,out)=>resolve(out||'')));
const linking=new Map();
async function link(row,shot){
  const old=linking.get(row.id);if(old&&(old.busy||old.shot===shot||Date.now()-old.at<3000))return;
  const now={busy:true,shot,at:Date.now()};linking.set(row.id,now);
  try{
    const pid=Number(await tmux(['display-message','-p','-t',target(row.tmux_session),'#{pane_pid}'])),pairs=(await run('ps',['-axo','pid=,ppid='])).trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number)),under=[pid];
    for(let i=0;i<under.length;i++)for(const [child,parent] of pairs)if(parent===under[i])under.push(child);
    const ids=new Set([...(await run('lsof',['-nP','-w','-p',under.join()])).matchAll(/\/rollout-[^/\n]*?([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl/g)].map(m=>m[1]));
    if(ids.size===1)await cli(['session','set',row.id,'codex-session-id',[...ids][0],'--json']);
  }catch{}finally{now.busy=false;now.at=Date.now();}
}
// The conversation a chat holds: its id and file.
function conversation(row){
  const saved=details(row);
  if(row.tool==='claude'){
    // A chat that was cleared goes on in a new conversation, which its hook names first.
    // Runs the chat itself starts in the background also report to its hook; they are not the chat.
    for(const id of [readJson(HOOKS+row.id+'.json')?.session_id,saved.claude_session_id]){const file=claudeFile(id,row.project_path);if(file&&(id===saved.claude_session_id||!helper(file)))return {id,file};}
    return {id:saved.claude_session_id||'',file:''};
  }
  if(row.tool==='codex'){const id=saved.codex_session_id||'',a=account(row.account);return {id,file:id&&a?codexChats.fileOf(a.home,id):''};}
  return {id:'',file:''};
}
const account=slot=>registry.accounts.find(a=>a.slot===slot);
function person(slot){const a=account(slot);return a?{slot,name:a.name||a.title,provider:a.provider,color:'rgb('+a.color.split(';').join(',')+')'}:{slot,name:slot||'',provider:'',color:'#888'};}
const folderName=dir=>dir===home?'~':path.basename(dir||'');
const named=(title,asked)=>/^New conversation( \(\d+\))?$/.test(title)?asked||'New chat':title.replace(/ \(\d+\)$/,'').replace(/^(\[Image #\d+\]\s*)+/,'')||'New chat';

// The Mac's deck tabs, in order, with what their panels show.
// The tab a chat was started in from the phone, until a panel on the Mac shows it.
const PLACES=data+'-phone/tabs.json';
let placed=new Map(Object.entries(readJson(PLACES)||{}));
const tabOf=id=>placed.get(id)||'';
function place(id,tab){
  placed.delete(id);placed.set(id,tab);while(placed.size>500)placed.delete(placed.keys().next().value);
  const temp=PLACES+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify(Object.fromEntries(placed)),{mode:0o600});fs.renameSync(temp,PLACES);
}
function tabs(){
  const open=readJson(deck+'/open-decks.json')?.open||[],number=w=>w==='claude-desk'?1:Number(w.split('-').pop());
  return open.filter(w=>panels.WORKSPACE.test(w)).map(w=>{
    const record=readJson(deck+'/panels/'+w+'/deck.json')||{},chats=[],used=new Map(record.folder?[[record.folder,99]]:[]);
    for(let slot=1;slot<=6;slot++){const p=panels.read(w,slot);if(p.view==='chat'&&p.chatId)chats.push(p.chatId);if(p.path)used.set(p.path,(used.get(p.path)||0)+1);}
    // The folders its panels work in, the usual one first.
    const folders=[...used].sort((a,b)=>b[1]-a[1]).map(([dir])=>dir).filter(dir=>!dir.includes('/.')&&fs.existsSync(dir)).slice(0,3).map(dir=>({path:dir,name:folderName(dir)}));
    return {id:w,name:record.name||(record.folder?path.basename(record.folder):'Deck '+number(w)),chats,folders};
  });
}

// What a question is about, in one line.
function brief(dialog){
  const [first,second]=dialog.body.split('\n').map(l=>l.trim()).filter(Boolean);
  if(/^bash command$/i.test(first||'')&&second)return second;
  return dialog.question||first||'Waiting for you';
}
async function captures(names){
  if(!names.length)return new Map();
  const cut='\u241e'+Math.random().toString(36).slice(2),args=[];
  for(const name of names)args.push(...(args.length?[';']:[]),'capture-pane','-p','-e','-t',target(name),';','display-message','-p',cut);
  const parts=(await tmux(args)).split(cut+'\n');
  return new Map(names.map((name,i)=>[name,parts[i]||'']));
}
const capture=name=>tmux(['capture-pane','-p','-e','-t',target(name)]);
// The screen with how wide it is.
async function frame(name){const out=await tmux(['display-message','-p','-t',target(name),'#{pane_width}',';','capture-pane','-p','-e','-t',target(name)]),at=out.indexOf('\n');return {cols:Number(out.slice(0,at)),raw:out.slice(at+1)};}

let states=new Map();
// Chats whose model menu the phone has open: a menu of its own making is not a question.
const tuning=new Set();
// The chats running now.
async function live(){
  let sessions=[];
  try{sessions=(await tmux(['list-sessions','-F','#{session_name}'])).split('\n').filter(n=>n.startsWith('agentdeck_'));}catch{}
  const found=sessions.length?rows('select '+FIELDS+' from instances where tmux_session in ('+sessions.map(()=>'?').join()+')',...sessions):[];
  const newest=new Map();for(const row of found){const old=newest.get(row.tmux_session);if(!old||row.created_at>old.created_at)newest.set(row.tmux_session,row);}
  let shots;try{shots=await captures([...newest.keys()]);}catch{shots=new Map();}
  const where=new Map(),every=tabs(),there=new Set(every.map(t=>t.id));for(const tab of every)for(const id of tab.chats)where.set(id,tab.id);
  const list=[],next=new Map();
  for(const [name,row] of newest){
    const shot=shots.get(name),seen=shot?screen.read(shot):null,said=(f=>f?peek(f,row.tool):null)(conversation(row).file);await breathe();
    if(row.tool==='codex'&&shot&&!details(row).codex_session_id)void link(row,shot);
    const asks=seen?.dialog&&!seen.dialog.offer&&!tuning.has(row.id),state=asks?'needs':seen?.working?'working':seen&&!seen.ready&&!said?'starting':'ready';
    const old=states.get(row.id),since=old?.state===state?old.since:Date.now();
    next.set(row.id,{state,since,dialog:asks?seen.dialog:null});
    list.push({id:row.id,title:named(row.title,said?.asked),account:person(row.account),tool:row.tool,folder:folderName(row.project_path),state,
      text:asks?brief(seen.dialog):said?.text||'',by:asks?'question':said?.by||'',activity:state==='working'?seen.activity:'',
      at:said?.at||row.created_at*1000,since,tab:where.get(row.id)||(there.has(tabOf(row.id))?tabOf(row.id):'')});
  }
  states=next;
  return list.sort((a,b)=>b.at-a.at);
}
const stateOf=id=>states.get(id);

// Saved chats that are not running, latest first; each conversation once.
let past={at:0,list:[]};
// Lets waiting taps through between one chat's history and the next.
const breathe=()=>new Promise(resolve=>setImmediate(resolve));
async function saved(query='',limit=60){
  if(Date.now()-past.at>20000){
    const seen=new Set(),list=[],running=new Set(states.keys());
    for(const row of rows('select '+FIELDS+' from instances where tool in (\'claude\',\'codex\') order by created_at desc')){
      const c=conversation(row);if(!c.file||seen.has(c.id))continue;seen.add(c.id);
      if(running.has(row.id))continue;
      let at=0;try{at=fs.statSync(c.file).mtimeMs;}catch{continue;}
      list.push({row,file:c.file,at});
    }
    // A conversation running under another entry is not a saved one.
    const active=new Set([...running].map(id=>one(id)).filter(Boolean).map(r=>conversation(r).id));
    past={at:Date.now(),list:list.filter(e=>!active.has(conversation(e.row).id)).sort((a,b)=>b.at-a.at)};
  }
  const words=query.toLowerCase().split(/\s+/).filter(Boolean),out=[];
  for(const e of past.list){
    if(stateOf(e.row.id))continue;
    if(words.length&&!words.every(w=>(e.row.title+' '+e.row.project_path+' '+person(e.row.account).name).toLowerCase().includes(w)))continue;
    const said=peek(e.file,e.row.tool);await breathe();
    out.push({id:e.row.id,title:named(e.row.title,said?.asked),account:person(e.row.account),tool:e.row.tool,folder:folderName(e.row.project_path),state:'saved',text:said?.text||'',by:said?.by||'',activity:'',at:said?.at||e.at,tab:''});
    if(out.length>=limit)break;
  }
  return out;
}
const forget=()=>{past.at=0;};
// Folders chats were started in lately.
function recentFolders(limit=10){
  const seen=new Set(),out=[];
  for(const {project_path:dir} of rows('select project_path from instances order by created_at desc limit 400')){
    if(seen.has(dir)||/\/\.worktrees\/|^\/private\/tmp|\/\.cache\//.test(dir))continue;seen.add(dir);
    try{if(fs.statSync(dir).isDirectory())out.push({path:dir,name:folderName(dir)});}catch{}
    if(out.length>=limit)break;
  }
  return out;
}
// A title no other chat in the folder has.
function freeTitle(folder,base){const used=new Set(rows('select title from instances where project_path=?',folder).map(r=>r.title));let title=base;for(let n=2;used.has(title);n++)title=base+' ('+n+')';return title;}
module.exports={tuning,place,tabOf,freeTitle,tmux,target,capture,frame,one,conversation,person,account,folderName,named,tabs,live,stateOf,saved,forget,recentFolders,brief};
