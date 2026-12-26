// Codex keeps each account's conversations in that account's own folder and
// lists only those. This gives every account the conversations of all of them:
// each one is a single file, linked into every account's folder, so it takes no
// more room and stays the same conversation wherever it is continued. The many
// runs of `codex exec` are jobs, not conversations, and stay where they are.
const fs=require('fs'),os=require('os'),path=require('path');
const {root,home,logFile}=require('./paths'),accounts=require('./account-registry').accounts,{withCodex}=require('./codex-app');
const stateFile=root+'/codex-chats.json';
const log=text=>fs.appendFileSync(logFile,new Date().toISOString()+' Codex chats: '+text+'\n');
const stat=file=>{try{return fs.statSync(file);}catch{return null;}};
const names=dir=>{try{return fs.readdirSync(dir);}catch{return [];}};
const day=date=>[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('/');

// chats: conversation → its file inside a sessions folder, and for a helper
// agent's thread the conversation it belongs to; placed: folder → conversations
// it was given or had. One that is gone from a folder was archived or deleted
// there, and is not put back. unlisted: folders given conversations that Codex
// has not taken into its own list yet.
let state=null;
function load(){const empty={chats:{},placed:{},unlisted:[]};try{state={...empty,...JSON.parse(fs.readFileSync(stateFile,'utf8'))};}catch{state=empty;}}
function save(){const temp=stateFile+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600});fs.renameSync(temp,stateFile);}

// What a conversation file says it is, or null while Codex has yet to write it.
function describe(file){
  let fd;
  try{
    fd=fs.openSync(file,'r');const buffer=Buffer.alloc(16384),text=buffer.toString('utf8',0,fs.readSync(fd,buffer,0,buffer.length,0)).split('"base_instructions"')[0];
    if(!text.includes('"session_meta"'))return null;
    const value=key=>text.match(new RegExp('"'+key+'":"([^"]*)"'))?.[1]||'';
    return {id:file.slice(-42,-6),helper:/"source":\{/.test(text),job:value('source')==='exec'||value('originator')==='codex_exec',of:value('session_id')};
  }catch{return null;}finally{if(fd!==undefined)fs.closeSync(fd);}
}
// Every Codex folder on this Mac, those of accounts since removed included.
const folders=()=>names(home).filter(n=>/^\.codex(-|$)/.test(n)).map(n=>home+'/'+n).filter(dir=>stat(dir+'/sessions'));
const targets=()=>[...new Set([home+'/.codex',...accounts.filter(a=>a.provider==='codex').map(a=>a.home)])].filter(dir=>stat(dir));

const seen=new Map(),settled=new Set();
// Notes the conversations in one day's folder. Unchanged folders are skipped.
function scan(dir,date){
  const folder=dir+'/sessions/'+date,changed=stat(folder)?.mtimeMs;
  if(!changed||seen.get(folder)===changed)return false;
  let found=false,complete=true;
  for(const name of names(folder)){
    if(!/^rollout-.*\.jsonl$/.test(name)||settled.has(name))continue;
    const about=describe(folder+'/'+name);
    if(!about){complete=false;continue;}
    settled.add(name);
    if(about.job||state.chats[about.id])continue;
    state.chats[about.id]={file:date+'/'+name,...(about.helper?{of:about.of}:{})};found=true;
  }
  if(complete)seen.set(folder,changed);
  return found;
}
// Whether `long` begins with everything in `short`.
function continues(short,long,size){
  const a=fs.openSync(short,'r'),b=fs.openSync(long,'r');
  try{
    const x=Buffer.alloc(1<<20),y=Buffer.alloc(1<<20);
    for(let at=0;at<size;){const n=fs.readSync(a,x,0,Math.min(x.length,size-at),at);if(!n||fs.readSync(b,y,0,n,at)!==n||x.compare(y,0,n,0,n))return false;at+=n;}
    return true;
  }finally{fs.closeSync(a);fs.closeSync(b);}
}
function place(file,to){fs.mkdirSync(path.dirname(to),{recursive:true,mode:0o700});const temp=to+'.'+process.pid+'.tmp';fs.linkSync(file,temp);fs.renameSync(temp,to);}
// Codex marks a new conversation as its account's own, and the /resume of every
// other account leaves it out. The mark is blanked in place, at the same length,
// so a conversation being written meanwhile is not disturbed.
const MARK='"account_scoped":true,',open=new Set();
function openToAll(file,info){
  if(open.has(info.ino))return;
  const fd=fs.openSync(file,'r+');
  try{
    const buffer=Buffer.alloc(16384),about=buffer.toString('latin1',0,fs.readSync(fd,buffer,0,buffer.length,0)).split('\n')[0].split('"base_instructions"')[0],at=about.indexOf(MARK);
    if(at>=0){fs.writeSync(fd,Buffer.alloc(MARK.length,' '),0,MARK.length,at);fs.futimesSync(fd,info.atime,info.mtime);}
    open.add(info.ino);
  }finally{fs.closeSync(fd);}
}
// Codex will not open a conversation that is open already, but looks only within
// one account. With one folder of locks for all, that holds between them too.
// Locks held now move along and stay held.
const locks=root+'/codex-locks';
function shareLocks(dir){
  const own=dir+'/thread-writer-locks',old=own+'.'+process.pid+'.'+Date.now();
  fs.mkdirSync(locks,{recursive:true,mode:0o700});
  let info;try{info=fs.lstatSync(own);}catch{}
  if(info?.isSymbolicLink())return;
  if(info)fs.renameSync(own,old);
  try{fs.symlinkSync(locks,own);}
  finally{if(info){for(const name of names(old))if(name!=='.coordination.lock'&&!stat(locks+'/'+name))fs.renameSync(old+'/'+name,locks+'/'+name);fs.rmSync(old,{recursive:true});}}
}
// Puts a conversation in every folder that should have it. When a folder's own
// copy fell behind, it is brought up to the newest; copies that went separate
// ways are both kept.
const apart=new Set();
function share(id,chat,dirs,to){
  const copies=dirs.map(dir=>({dir,file:dir+'/sessions/'+chat.file})).map(c=>({...c,info:stat(c.file)})).filter(c=>c.info);
  if(!copies.length)return false;
  for(const {file,info} of copies)openToAll(file,info);
  const newest=copies.reduce((a,b)=>b.info.size>a.info.size?b:a);
  let changed=false;
  for(const {dir,file,info} of copies){
    const had=state.placed[dir]||(state.placed[dir]=[]);
    if(!had.includes(id)){had.push(id);changed=true;}
    if(info.ino===newest.info.ino||apart.has(file)||Date.now()-info.mtimeMs<60000)continue;
    if(continues(file,newest.file,info.size))place(newest.file,file);
    else{apart.add(file);log('kept two versions of '+id+' ('+path.basename(dir)+', '+path.basename(newest.dir)+')');}
  }
  for(const dir of to){
    const had=state.placed[dir]||(state.placed[dir]=[]);
    if(had.includes(id))continue;
    place(newest.file,dir+'/sessions/'+chat.file);had.push(id);changed=true;
    if(!chat.of&&!state.unlisted.includes(dir))state.unlisted.push(dir);
  }
  return changed;
}
// Codex's /resume shows only what is in its list; asked for its conversations,
// it looks through the folder and adds the ones it finds.
const list=request=>request('thread/list',{limit:100});
let listing=false;
async function listNew(){
  if(listing)return;
  listing=true;
  try{while(state.unlisted.length){
    const dir=state.unlisted[0];
    try{await withCodex(dir,async request=>{
      const listed=new Set((await list(request)).data.map(chat=>chat.id));
      // A conversation that began as a branch of another is passed over there; opening it adds it.
      for(const id of state.placed[dir]||[])if(state.chats[id]&&!state.chats[id].of&&!listed.has(id))await request('thread/read',{threadId:id}).catch(()=>{});
    },60000);}catch(error){log(path.basename(dir)+': '+error.message);}
    state.unlisted=state.unlisted.filter(d=>d!==dir);save();
  }}finally{listing=false;}
}
// One pass. The first looks through all saved days; after that, new
// conversations only appear in the days around now.
function sync(){
  const dirs=folders(),to=targets(),first=!state;
  if(first)load();
  for(const dir of to)try{shareLocks(dir);}catch(error){log(path.basename(dir)+' locks: '+error.message);}
  let changed=false;
  const around=[-1,0,1].map(n=>day(new Date(Date.now()+n*86400000)));
  for(const dir of dirs){
    const dates=first?names(dir+'/sessions').flatMap(y=>names(dir+'/sessions/'+y).flatMap(m=>names(dir+'/sessions/'+y+'/'+m).map(d=>y+'/'+m+'/'+d))):around;
    for(const date of dates)if(scan(dir,date))changed=true;
  }
  for(const [id,chat] of Object.entries(state.chats)){
    if(chat.of&&!state.chats[chat.of])continue;
    try{if(share(id,chat,dirs,to))changed=true;}catch(error){if(!apart.has(id)){apart.add(id);log(id+': '+error.message);}}
  }
  if(changed)save();
  void listNew();
}
// A conversation's file in an account's folder. Its id holds when it began,
// which names the day's folder.
function fileOf(dir,id){
  if(!/^[0-9a-f-]{36}$/.test(id||''))return '';
  const began=parseInt(id.replace(/-/g,'').slice(0,12),16);
  for(const n of [0,-1,1]){
    const folder=dir+'/sessions/'+day(new Date(began+n*86400000)),name=names(folder).find(f=>f.endsWith(id+'.jsonl'));
    if(name)return folder+'/'+name;
  }
  return '';
}
module.exports={sync,list,fileOf};
