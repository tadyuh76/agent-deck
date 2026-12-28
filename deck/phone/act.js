// What the phone does to a chat: writing in it, answering its questions,
// stopping it, starting and resuming chats, and moving one to another account.
const cp=require('child_process'),fs=require('fs'),path=require('path');
const deck=path.dirname(__dirname),paths=require(deck+'/paths'),env=require(deck+'/terminal-env');
const {cli,create,moveChat,MoveRefused,panesShowing,repointPanels,running}=require(deck+'/continuation');
const folders=require(deck+'/folders'),providers=require(deck+'/providers'),panels=require(deck+'/panels'),catalog=require(deck+'/session-catalog');
const chats=require('./chats'),screen=require('./screen'),models=require('./models'),{scroll,roomy,touch}=require('./fit'),{idle}=require('./push');
const {tmux,target,capture}=chats;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// A problem to show on the phone as it is written.
class Problem extends Error{constructor(message,more){super(message);Object.assign(this,more);}}

// One thing at a time in each chat.
const turns=new Map();
function inTurn(id,work){const next=(turns.get(id)||Promise.resolve()).catch(()=>{}).then(work);turns.set(id,next);next.finally(()=>{if(turns.get(id)===next)turns.delete(id);}).catch(()=>{});return next;}
function chat(id){const row=chats.one(id);if(!row)throw new Problem('This chat is gone.',{status:404});return row;}
const isLive=row=>running({tmux_session:row.tmux_session});
const look=async row=>screen.read(await capture(row.tmux_session));
const press=(row,...keys)=>tmux(['send-keys','-t',target(row.tmux_session),...keys]);
const type=(row,text)=>tmux(['send-keys','-t',target(row.tmux_session),'-l','--',text]);
async function until(row,test,time=1500,every=60){for(const end=Date.now()+time;;await wait(every)){const now=await look(row);if(test(now))return now;if(Date.now()>end)return null;}}

// Leaves a message for a chat that is still starting; the deck sends it when the chat is ready.
function leave(row,text){
  return new Promise((resolve,reject)=>{
    const args=['session','send',row.id,'--no-tag','--json',...(row.tool==='codex'?['--codex-composer-fallback']:[]),'--message-file','-'];
    const child=cp.execFile(paths.deck,args,{env,timeout:75000,maxBuffer:4<<20},(error,out,err)=>{
      if(!error)return resolve();
      const said=(err||'')+(out||'');
      fs.appendFileSync(paths.logFile,new Date().toISOString()+' Phone: '+said.replace(/\s+/g,' ').trim()+'\n');
      reject(new Problem('Could not send. Try again.'));
    });
    child.stdin.on('error',()=>{});child.stdin.end(text);
  });
}
// Puts text in the input box of a chat that is ready for it. Claude takes it as typed, line by line;
// Codex takes it as a paste, or the Enter becomes a new line.
async function fill(row,text){
  const at=target(row.tmux_session),body=text.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g,''),lines=body.split('\n');
  if(row.tool==='claude'&&body.length<=6000){
    // A long burst would be taken as a paste, so a long message goes in pieces.
    let args=[],size=0;
    const flush=async last=>{if(args.length)await tmux(args.slice(1));args=[];size=0;if(!last)await wait(45);};
    for(const [n,line] of lines.entries()){
      if(n)args.push(';','send-keys','-t',at,'C-j');
      for(let i=0;i<line.length;){let end=Math.min(line.length,i+300);if(end<line.length&&/[\ud800-\udbff]/.test(line[end-1]))end++;if(size+end-i>400)await flush();args.push(';','send-keys','-t',at,'-l','--',line.slice(i,end).replace(/;$/,'\\;'));size+=end-i;i=end;}
    }
    await flush(true);
  }else{
    const name='phone-'+process.pid+'-'+Date.now();
    await new Promise((resolve,reject)=>{const child=cp.execFile(paths.mux,['-L','agent-deck-managed','load-buffer','-b',name,'-'],{env,timeout:5000},error=>error?reject(error):resolve());child.stdin.on('error',()=>{});child.stdin.end(body);});
    await tmux(['paste-buffer','-p','-r','-d','-b',name,'-t',at]);
  }
}
// Takes out what was left unsent in the input box.
async function clear(row,now){
  if(!now.draft)return '';
  for(let n=0;n<40;n++){await press(row,'C-e','C-u');await wait(25);const left=await look(row);if(!left.draft)break;await press(row,'BSpace');}
  return now.draft;
}
// Writes a message and sends it, seeing that it left the input box.
async function write(row,text,patience=1500){
  await fill(row,text);
  if(!await until(row,s=>s.draft||s.working,patience,40)&&patience>1500)throw new Problem('Could not send. Try again.');await wait(row.tool==='codex'?160:60);
  for(let tries=0;tries<3;tries++){
    await press(row,'Enter');
    if(await until(row,s=>!s.draft||s.working&&!s.draft||s.dialog&&!s.dialog.offer,1200,50))return;
  }
  throw new Problem('Could not send. Try again.');
}
// The first message of a chat that is starting: typed as soon as it can take one.
async function first(row,text){
  const now=await until(row,s=>s.ready||s.dialog,30000,150).catch(()=>null);
  if(!now?.ready||now.dialog)return leave(row,text);
  await wait(400);return write(row,text,10000);
}
async function start(row){
  if(isLive(row))return;
  let failure;try{await cli(['session','start',row.id,'--no-wait','--json'],60000);}catch(error){failure=error;}
  if(!isLive(chat(row.id)))throw failure?new Problem('This chat did not start. Try again.'):new Problem('This chat did not start.');
  chats.forget();
}
// Sends a message. One left unsent on the Mac is taken out first and handed back.
function send(id,text){return inTurn(id,async()=>{
  let row=chat(id);
  if(!isLive(row)){await start(row);row=chat(id);await first(row,text);return {queued:true};}
  const now=await look(row);
  if(now.dialog&&!now.dialog.offer){
    const at=now.dialog.options.findIndex(o=>o.typed);
    if(at<0)throw new Problem('Answer the question first.');
    await pick(row,now,at,text);return {};
  }
  if(!now.ready){await leave(row,text);return {queued:true};}
  const draft=await clear(row,now);
  await write(row,text);
  return draft?{draft}:{};
});}

// Chooses option `at` of the menu on screen, typing `text` where it takes some.
async function pick(row,now,at,text){
  const {dialog}=now,option=dialog.options[at],from=dialog.options.findIndex(o=>o.current);
  if(from<0)throw new Problem('Open the screen to answer this one.');
  if(at!==from)await press(row,...Array(Math.abs(at-from)).fill(at>from?'Down':'Up'));
  const there=await until(row,s=>{const o=s.dialog?.options.find(o=>o.current);return o&&(o.label===option.label||(option.typed&&o.number===option.number));},1200,30);
  if(!there)throw new Problem('The menu moved. Look again.',{changed:true});
  const before=screen.mark(there.dialog);
  if(option.typed&&text!==undefined){
    await type(row,text.replace(/\s*\n\s*/g,' '));await wait(120);await press(row,'Enter');
  }else if(option.checked!==undefined&&!option.typed)await press(row,'Space');
  else await press(row,'Enter');
  await until(row,s=>screen.mark(s.dialog)!==before,1500);
}
// Answers a question as the phone saw it; if another one is up by now, nothing is pressed.
function choose(id,mark,at,text){return inTurn(id,async()=>{
  const row=chat(id);if(!isLive(row))throw new Problem('This chat is not running.');
  const now=await look(row);
  if(!now.dialog||screen.mark(now.dialog)!==mark)throw new Problem('This question changed. Look again.',{changed:true});
  if(!now.dialog.options[at])throw new Problem('Choose one of the options.');
  await pick(row,now,at,text);return {};
});}
function dismiss(id,mark){return inTurn(id,async()=>{
  const row=chat(id),now=await look(row);
  if(!now.dialog||screen.mark(now.dialog)!==mark)throw new Problem('This question changed. Look again.',{changed:true});
  await press(row,'Escape');await until(row,s=>screen.mark(s.dialog)!==mark,1200);return {};
});}
function stop(id){return inTurn(id,async()=>{
  const row=chat(id);if(!(await look(row)).working)return {};
  await press(row,'Escape');await until(row,s=>!s.working,2500);return {};
});}
const KEYS=new Set(['Enter','Escape','Tab','BTab','Up','Down','Left','Right','Space','BSpace','PageUp','PageDown','Home','End','C-c','C-d','C-u','C-r','C-o','C-l','C-b','C-x','C-k','C-s']);
// Typing in the terminal; one thing after another, as it was typed.
function keys(id,{key,text,scroll:lines}){return inTurn(id,async()=>{
  const row=chat(id);if(!isLive(row))throw new Problem('This chat is not running.');
  if(key&&!KEYS.has(key))throw new Problem('Unknown key.');
  await touch(row.tmux_session);
  if(text){await type(row,String(text).slice(0,4000));if(key)await wait(80);}
  if(key)await press(row,key);
  if(lines)await scroll(row.tmux_session,Number(lines)||0);
  await wait(lines?30:70);
  const {cols,raw}=await chats.frame(row.tmux_session);return {cols,lines:screen.plainRuns(raw)};
});}

// ---- Model and effort ----------------------------------------------------
// Set in the tool's own menu for this one chat, so what new chats start with stays as it was.
const marked=s=>s.dialog?.options.find(o=>o.current);
// Moves the menu's mark down to the option wanted; null when it is not there.
async function seek(row,wanted){
  let first='';
  for(let n=0;n<24;n++){
    const at=marked(await look(row));if(!at)return null;
    if(wanted(at.label))return at;
    const here=at.number+at.label;if(here===first)return null;first||=here;
    await press(row,'Down');
    if(!await until(row,s=>{const o=marked(s);return o&&o.number+o.label!==here;},900,30))return null;
  }
  return null;
}
async function claudeMenu(row,model,effort){
  if(model&&!await seek(row,label=>models.is(model,label)))throw 0;
  if(effort){
    const order=models.EFFORTS;
    for(let n=0;n<order.length;n++){
      const now=(await look(row)).dialog?.effort;if(!now)break;
      if(now===effort)break;
      await press(row,order.indexOf(now)<order.indexOf(effort)?'Right':'Left');
      if(!await until(row,s=>s.dialog?.effort&&s.dialog.effort!==now,900,30))break;
    }
  }
  await press(row,'s');
}
async function codexMenu(row,model,effort){
  if(model&&!await seek(row,label=>models.is(model,label)))throw 0;
  await press(row,'Enter');
  if(!await until(row,s=>/reasoning/i.test(s.dialog?.question||''),3000,50))throw 0;
  const named=label=>label.toLowerCase().startsWith((models.effortNames[effort]||effort).toLowerCase());
  if(effort&&!await seek(row,named)){
    if(!await seek(row,label=>/^more reasoning/i.test(label)))throw 0;
    await press(row,'Enter');
    if(!await until(row,s=>/advanced/i.test(s.dialog?.question||''),3000,50)||!await seek(row,named))throw 0;
  }
  await press(row,'s');
}
function tune(id,{model:value,effort}){return inTurn(id,async()=>{
  let row=chat(id);const account=chats.account(row.account),list=await models.offered(account),model=value?list.find(m=>m.value===value):null;
  if(!list.length||(value&&!model)||(effort&&!models.EFFORTS.includes(effort)))throw new Problem('That is not available here.');
  if(!isLive(row)){await start(row);row=chat(id);}
  const now=await until(row,s=>s.ready||(s.dialog&&!s.dialog.offer),20000,120);
  if(now?.dialog&&!now.dialog.offer)throw new Problem('Answer the question first.');
  if(!now)throw new Problem('This chat is not ready yet. Try again.');
  chats.tuning.add(id);
  const draft=await clear(row,now);let shrink=async()=>{};
  try{
    shrink=await roomy(row.tmux_session);
    await type(row,'/model');
    if(!await until(row,s=>s.draft==='/model',2500,40))throw 0;
    await wait(120);await press(row,'Enter');
    if(!await until(row,s=>/select model/i.test(s.dialog?.question||''),5000,50))throw 0;
    await (row.tool==='codex'?codexMenu:claudeMenu)(row,model,effort);
    // A long chat asks once more, since the new model has to read it all again.
    const after=await until(row,s=>s.ready||/^switch model/i.test(s.dialog?.question||''),4000,60);
    if(after?.dialog&&!after.dialog.offer){if(!/^yes/i.test(marked(after)?.label||''))throw 0;await press(row,'Enter');}
    if(!await until(row,s=>s.ready&&(!model||!s.model||models.is(model,s.model)),6000,80))throw 0;
    return {};
  }catch(error){
    // Leaves no menu open and nothing typed behind.
    for(let n=0;n<4;n++){const s=await look(row);if(!s.dialog||s.dialog.offer||!/model|reasoning/i.test(s.dialog.question))break;await press(row,'Escape');await wait(350);}
    const left=await look(row);if(left.draft==='/model')await clear(row,left);
    if(error)throw error;
    throw new Problem('Could not change it. Try again.');
  }finally{await shrink();if(draft)await fill(row,draft).catch(()=>{});chats.tuning.delete(id);}
});}

// A chat started here takes an empty panel on the Mac, so it is there to come back to: in the tab
// it was started in, or else, while nobody is at the Mac, in any tab. Only a panel that already
// works in the chat's folder is used, since a panel keeps the folder of its last chat.
async function showOnMac(id){
  try{
    const tab=chats.tabOf(id);
    if(!tab&&await idle()<120)return;
    const open=JSON.parse(fs.readFileSync(deck+'/open-decks.json','utf8')).open,dir=chat(id).project_path;
    const own=w=>{try{return JSON.parse(fs.readFileSync(deck+'/panels/'+w+'/deck.json','utf8')).folder;}catch{return '';}};
    const free=panels.live().filter(p=>p.view==='empty'&&(p.path||own(p.workspace))===dir&&(tab?p.workspace===tab:open.includes(p.workspace))).sort((a,b)=>open.indexOf(a.workspace)-open.indexOf(b.workspace)||a.slot-b.slot)[0];
    if(free)panels.request(free,{open:id});
  }catch{}
}
async function begin({folder,slot,text,model,effort,tab}){
  const account=chats.account(slot);if(!account)throw new Problem('Choose an account.');
  const dir=folders.resolve(folder||'');
  try{if(!fs.statSync(dir).isDirectory())throw 0;}catch{throw new Problem('That folder does not exist.');}
  if(!providers.installed(account))throw new Problem(providers.of(account).name+' is not installed.');
  const provider=providers.of(account);
  if(model||effort){const list=await models.offered(account);if((model&&!list.some(m=>m.value===model))||(effort&&!models.EFFORTS.includes(effort)))throw new Problem('That is not available here.');}
  const add=['add',dir,'-c',account.tool,'-g',folders.group(dir,account),'--account',account.slot,'--no-parent',...(model?['--model',model]:[]),...(effort?['--effort',effort]:[]),'--json'];
  const made=provider.namesChats?await create([...add,'-t',chats.freeTitle(dir,'New conversation')],account.slot,dir).catch(error=>{if(!/duplicate|already exists|already registered/i.test(error.message))throw error;return create(add,account.slot,dir,'New conversation');}):await create(add,account.slot,dir);
  if(provider.namesChats)await cli(['session','set-title-lock',made.id,'off','--json']);
  if(tab&&chats.tabs().some(t=>t.id===tab))chats.place(made.id,tab);
  let row=chat(made.id);await start(row);row=chat(made.id);
  if(text?.trim())await first(row,text);
  void showOnMac(made.id);
  return {id:made.id};
}
function open(id){return inTurn(id,async()=>{const row=chat(id);await start(row);void showOnMac(id);return {};});}
function close(id){return inTurn(id,async()=>{const row=chat(id);if(isLive(row))await cli(['session','stop',id,'--json'],60000);chats.forget();return {};});}
function move(id,slot){return inTurn(id,async()=>{
  const account=chats.account(slot),info=JSON.parse(await cli(['session','show',id,'--json']));
  if(!account)throw new Problem('Choose an account.');
  if(isLive(info)&&(await look(info)).working)throw new Problem('Stop the current task first.');
  try{
    const panes=panesShowing(info),moved=await moveChat(info,account);
    if(moved.id!==id){repointPanels(id,moved.id,panes);if(chats.tabOf(id))chats.place(moved.id,chats.tabOf(id));}
    chats.forget();return {id:moved.id};
  }catch(error){
    if(error.continuesAt)return {id:error.continuesAt};
    if(error instanceof MoveRefused)throw new Problem(error.message);
    throw error;
  }
});}
module.exports={Problem,send,choose,dismiss,stop,keys,tune,begin,open,close,move,isLive,look};
