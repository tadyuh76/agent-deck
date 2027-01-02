// The files a chat talks about, and showing them on the phone.
const fs=require('fs'),path=require('path'),os=require('os'),cp=require('child_process'),crypto=require('crypto'),{pipeline}=require('stream/promises');
const home=os.homedir(),data=home+'/.local/share/agent-deck-phone',UPLOADS=data+'/photos',PREVIEWS=data+'/previews';
const KINDS=require('./kinds.json');
const kindOf=Object.fromEntries(Object.entries(KINDS).flatMap(([kind,all])=>all.split(' ').map(e=>[e,kind])));
const ENDS=new RegExp('\\.('+Object.keys(kindOf).sort((a,b)=>b.length-a.length).join('|')+')(?![\\p{L}\\p{N}_])','giu');
const kind=name=>kindOf[path.extname(name).slice(1).toLowerCase()]||'other';

// Never shown, wherever they are: keys, sign-ins and saved passwords, and what other apps keep for themselves.
const secret=name=>/\.(pem|key|p8|p12|pfx|ppk|kdbx|jks|keystore|ovpn|mobileconfig)$|^id_(rsa|dsa|ecdsa|ed25519)\b|^env(\.|$)|\.env(\.[\w-]+)?$|^\.?(client_secret|service[-_]?account|credentials|netrc|npmrc|pypirc|pgpass|git-credentials|htpasswd)|^\.claude\.json|^(auth|tokens?|cookies?)\.(json|txt|db|sqlite)$|(recovery|backup)[-_ ]?codes?|passwords?\b.*\.(txt|csv|json|md|xlsx?|numbers)$/i.test(name);
const PRIVATE=/\/(\.ssh|\.aws|\.gnupg|\.kube|\.docker|\.azure|\.password-store|\.git)(\/|$)|\/\.config\/(gh|gcloud|op|rclone|configstore)(\/|$)|\/\.local\/share\/agent-deck-phone\/(?!photos\/)|\/Library\/(?!Logs\/|LaunchAgents\/)/i;
// What the phone sent itself can always be looked at there.
const sent=p=>p.startsWith(UPLOADS+'/');
const within=(p,rooms)=>rooms.some(r=>p.startsWith(r)),ROOMS=[home+'/','/private/tmp/','/tmp/'];
const hidden=p=>p.split('/').some(part=>part.startsWith('.')&&part!=='.worktrees');
function open(name){
  const full=path.resolve(String(name||'').replace(/^~(?=\/)/,home));
  if(!within(full,ROOMS)||PRIVATE.test(full)||(!sent(full)&&secret(path.basename(full))))return null;
  try{const info=fs.statSync(full,{throwIfNoEntry:false});if(!info?.isFile())return null;const real=fs.realpathSync(full);if(!within(real,[...ROOMS,'/opt/homebrew/','/Volumes/'])||PRIVATE.test(real)||(!sent(real)&&secret(path.basename(real))))return null;return {path:full,real,size:info.size,at:info.mtimeMs};}catch{return null;}
}
// The phone opens only what it was shown: a file in the two folders below or one a chat
// names. Each comes with a key made here, and nothing opens without it.
let own;
function sign(full){
  if(!own){const at=data+'/files-key';try{own=fs.readFileSync(at);}catch{}if(own?.length!==32){fs.mkdirSync(data,{recursive:true,mode:0o700});fs.writeFileSync(at,own=crypto.randomBytes(32),{mode:0o600});}}
  return crypto.createHmac('sha256',own).update(full).digest('base64url').slice(0,24);
}
function given(name,key){
  const f=open(name);if(!f)return null;
  const want=Buffer.from(sign(f.path)),got=Buffer.from(String(key||''));
  return sent(f.path)||(got.length===want.length&&crypto.timingSafeEqual(got,want))?f:null;
}
const card=f=>({path:f.path,key:sign(f.path),name:path.basename(f.path),kind:kind(f.path),size:f.size});

// ---- Looking through folders ---------------------------------------------
// Only these two, and only to look: nothing hidden, no keys, no link that leads out of them.
const PLACES=['Desktop','Downloads'];
function folder(name){
  const full=path.resolve(home,String(name||'')),place=PLACES.map(p=>home+'/'+p).find(p=>full===p||full.startsWith(p+'/'));
  if(!place||String(name).includes('\0')||hidden(full))return null;
  let root;const inside=p=>p===root||p.startsWith(root+'/');
  try{root=fs.realpathSync(place);const real=fs.realpathSync(full);if(!inside(real)||hidden(real)||!fs.statSync(real).isDirectory())return null;}catch(error){if(/EPERM|EACCES/.test(error.code))throw error;return null;}
  const items=[];let kept=0;
  for(const e of fs.readdirSync(full,{withFileTypes:true})){
    if(e.name.startsWith('.')||e.name==='node_modules'||/\.(app|photoslibrary|framework|bundle)$/i.test(e.name))continue;
    const at=full+'/'+e.name;
    try{
      const real=fs.realpathSync(at),info=fs.statSync(real);if(!inside(real)||hidden(real))continue;
      if(secret(e.name)||secret(path.basename(real))){kept++;continue;}
      const when=Math.max(info.mtimeMs,info.birthtimeMs);
      if(info.isDirectory())items.push({name:e.name,folder:true,count:fs.readdirSync(real).filter(n=>!n.startsWith('.')).length,at:when});
      else if(info.isFile())items.push({name:e.name,path:at,key:sign(at),kind:kind(e.name),size:info.size,at:when});
    }catch{}
  }
  return {items:items.sort((a,b)=>b.at-a.at).slice(0,1000),kept};
}

// Where in those two folders a path leads, if it is one to look through.
const browsed=p=>{const at=path.relative(home,path.resolve(p.replace(/^~(?=\/)/,home)));try{return PLACES.includes(at.split('/')[0])&&folder(at)?at:'';}catch{return '';}};

// ---- Which files a message means ----------------------------------------
// What is in a folder, by name; a folder of work is looked into one level further.
const lists=new Map();
function names(folder){
  const had=lists.get(folder);if(had&&Date.now()-had.at<15000)return had.names;
  const found=new Map(),wide=folder===home||path.dirname(folder)===home;let left=4000;
  const look=(dir,deeper)=>{let all;try{all=fs.readdirSync(dir,{withFileTypes:true});}catch{return;}for(const e of all){
    if(left--<=0)return;if(e.name.startsWith('.')||e.name==='node_modules'||e.name==='Library')continue;
    if(e.isFile()){const key=e.name.normalize('NFC');if(!found.has(key))found.set(key,dir+'/'+e.name);}else if(deeper&&e.isDirectory())look(dir+'/'+e.name,false);
  }};
  look(folder,!wide);
  if(lists.size>200)lists.clear();lists.set(folder,{at:Date.now(),names:found});return found;
}
const plain=text=>{const all=[text,text.replace(/\\(.)/g,'$1')];try{all.push(decodeURIComponent(text));}catch{}return [...new Set(all)];};
// Looked up again only after a while, as the same names come back in many messages.
const looked=new Map();
function look(p){
  const old=looked.get(p);if(old&&Date.now()-old.at<10000)return old.value;
  if(looked.size>6000)looked.clear();const value=open(p);looked.set(p,{at:Date.now(),value});return value;
}
// Where a path that does not start at the top can be from: the chat's folder, the ones it
// has worked in, latest first, and those around them.
function roots(folder,places){
  const list=[folder,...[...places].reverse().slice(0,14)].filter(Boolean),out=new Set(list);
  for(const p of list)for(let d=path.dirname(p);d.startsWith(home+'/')||/^\/(private\/)?tmp\//.test(d);d=path.dirname(d))out.add(d);
  return [...out].slice(0,40);
}
// Names can hold spaces, so each one is read back from its ending to the longest that exists.
function mentioned(text,where,exact){
  const out=[];
  for(const line of text.replace(/!\[[^\]]*\]\([^)]*\)/g,' ').split('\n')){
    if(line.length>6000)continue;let past=0;
    for(const m of line.matchAll(ENDS)){
      const end=m.index+m[0].length,from=Math.max(past,end-400),part=line.slice(from,end);
      const starts=[0,...[...part.matchAll(/[\s"'`“‘(\[<*:=]+|file:\/\//g)].map(s=>s.index+s[0].length)];
      search:for(const at of new Set(starts))for(const said of plain(part.slice(at))){
        let hit=null;const source=/^(page|text|code)$/.test(kind(said)),full=/^(~\/|\/)/.test(said);
        if(full)hit=look(said);
        else if(exact||(source&&(!said.includes('/')||/\s/.test(said))))continue;
        else if(said.includes('/'))for(const r of /\s/.test(said)?where.roots.slice(0,1):where.roots){if(hit=look(path.join(r,said)))break;}
        // The same name in several places means the latest copy.
        else for(const place of where.near){const p=names(place).get(said.normalize('NFC')),f=p&&look(p);if(f&&(!hit||f.at>hit.at))hit=f;}
        // A document gets a card of its own; source and notes named in passing are only links.
        if(hit){out.push({said:part.slice(at),file:hit,card:kind(hit.path)!=='code'&&(full||!source)});past=end;break search;}
      }
    }
  }
  return out;
}
const cards=found=>{const out=new Map();for(const {file,card:shown} of found)if(shown&&!sent(file.path))out.set(file.path,card(file));return [...out.values()];};
// Every path a message names, as it is written there: in code, as a link or in passing, with the line it points at.
const LINE=/(?::(\d+)(?:[:-]\d+)?|#L(\d+)(?:-L?\d+)?)$/,PLAIN=/^(Makefile|Dockerfile|LICENSE|README|Procfile|Gemfile|Podfile)$/;
function refs(text,where,found){
  const out={},tried=new Set();let left=500;
  const meet=(said,alone)=>{
    if(out[said])return true;if(!said||said.length>400||tried.has(said)||left--<=0)return false;tried.add(said);
    const m=said.match(LINE),line=m?Number(m[1]||m[2]):0;
    for(const v of plain((m?said.slice(0,m.index):said).replace(/^file:\/\//,''))){
      let hit=null;
      if(/^(~\/|\/)/.test(v)){hit=look(v);const at=!hit&&browsed(v);if(at){out[said]={folder:at};return true;}}
      else if(/[<>{}|*$"`\n]|:\/\/|^-/.test(v))continue;
      else if(v.includes('/'))for(const r of where.roots){if(hit=look(path.join(r,v)))break;}
      else if(alone&&(kindOf[path.extname(v).slice(1).toLowerCase()]||PLAIN.test(v)))for(const p of [...where.near.slice(0,1),...where.near.slice(3).reverse(),...where.near.slice(1,3)]){const n=names(p).get(v.normalize('NFC'));if(n&&(hit=look(n)))break;}
      if(hit){out[said]={path:hit.path,key:sign(hit.path),...(line?{line}:{})};return true;}
    }
    return false;
  };
  const words=part=>{for(const m of part.matchAll(/"([^"\n]+)"|'([^'\n]+)'|((?:\\.|[^\s"'`;|&()<>,])+)/g)){const w=(m[1]||m[2]||m[3]).replace(/[.:]+$/,'');if(/\/|\.\w{1,8}(:\d+)?$/.test(w))meet(w,true);}};
  for(const f of found)meet(f.said,false);
  const rest=text.replace(/^( *)(```+|~~~+)[^\n]*\n([\s\S]*?)(^ *\2|$(?![\s\S]))/gm,(_,a,b,inside)=>{words(inside);return '\n';})
    .replace(/(`+)([^`\n]+)\1/g,(_,a,inside)=>{const said=inside.trim();if(!meet(said,true)&&/\s/.test(said))words(said);return ' ';})
    .replace(/\]\(<?([^)\n>]+)>?\)/g,(_,to)=>{if(!/^(https?|mailto|tel):/i.test(to))meet(to,true);return '] ';});
  for(const m of rest.matchAll(/(?<![\w/.~-])(?:~|\/Users|\/private\/tmp|\/tmp|\.{1,2}|[\w@.-]+)\/(?:\\.|[^\s"'“”<>|*;,()\[\]])+/g))meet(m[0].replace(/[.:!?]+$/,''),false);
  return out;
}

// Where a chat has been working, from its steps.
function visited(items,places){
  for(const i of items){
    if(i.kind!=='tool'||!i.detail)continue;
    for(const m of i.detail.slice(0,6000).matchAll(/"((?:~|\/)[^"\n]+)"|'((?:~|\/)[^'\n]+)'|(?:^|[\s=])((?:~|\/Users|\/private\/tmp|\/tmp)\/(?:\\.|[^\s"'\\;|&)])+)|^(\/[^\n]+)$/gm)){
      const p=path.resolve((m[1]||m[2]||m[3]?.replace(/\\(.)/g,'$1')||m[4]).replace(/^~(?=\/)/,home));
      if(!p.startsWith(home+'/')&&!/^\/(private\/)?tmp\//.test(p)||PRIVATE.test(p+'/')||/\/(Library|node_modules)(\/|$)/.test(p))continue;
      const dir=path.extname(p)?path.dirname(p):p;places.delete(dir);places.add(dir);
      if(places.size>40)places.delete(places.values().next().value);
    }
  }
}
const around=(folder,places)=>[folder,home+'/Downloads',home+'/Desktop',...places].filter(Boolean);
// Gives each message the files it means, and what in it can be tapped.
function mark(items,folder,places){
  visited(items,places);const where={near:around(folder,places),roots:roots(folder,places)};
  for(const i of items){
    const text=i.text||i.plan;if(!text||i.command||!(i.plan||i.kind==='assistant'||i.kind==='user'))continue;
    const found=mentioned(text,where,i.kind==='user'),files=i.plan?[]:cards(found);
    if(files.length)i.files=files;else delete i.files;
    if(i.kind==='user')continue;
    const named=refs(text,where,found);if(Object.keys(named).length)i.refs=named;else delete i.refs;
  }
  return items;
}
// The file a step read or changed.
function used(item,folder,places){
  const where={near:[],roots:roots(folder,places)},out=new Map();
  if(/^(file|edit)$/.test(item?.icon))for(const l of String(item.detail||'').split('\n').slice(0,20)){const f=/^(~?\/)/.test(l)?look(l.trim()):l.trim()&&where.roots.map(r=>look(path.join(r,l.trim()))).find(Boolean);if(f)out.set(f.path,card(f));}
  return [...out.values()];
}
// Every file of a whole chat, the latest first.
async function all(conversation,folder){
  const said=[],places=new Set();
  do{conversation.older(60);const items=conversation.items;visited(items.slice().reverse(),places);said.unshift(...items.filter(i=>i.text&&(i.kind==='assistant'||i.kind==='user')&&!i.command).map(({kind,text,at})=>({kind,text,at})));conversation.items=[];await new Promise(setImmediate);}
  while(conversation.more&&conversation.end-conversation.start<600<<20);
  const where={near:around(folder,places),roots:roots(folder,places)},out=new Map();
  for(const i of said.reverse())for(const f of cards(mentioned(i.text,where,i.kind==='user')))if(!out.has(f.path))out.set(f.path,{...f,at:i.at});
  return [...out.values()].slice(0,200);
}

// ---- Showing one ---------------------------------------------------------
const TYPES={'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.svg':'image/svg+xml','.mp4':'video/mp4','.m4v':'video/mp4','.mov':'video/quicktime','.webm':'video/webm','.mp3':'audio/mpeg','.wav':'audio/wav','.m4a':'audio/mp4','.html':'text/html; charset=utf-8','.htm':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.csv':'text/csv; charset=utf-8','.zip':'application/zip','.apk':'application/vnd.android.package-archive','.rtf':'application/rtf',
  '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','.xls':'application/vnd.ms-excel','.doc':'application/msword','.ppt':'application/vnd.ms-powerpoint'};
function serve(req,res,name,key,save){
  const f=given(name,key);if(!f)return false;
  const type=TYPES[path.extname(f.real).toLowerCase()]||(isText(f)?'text/plain; charset=utf-8':'application/octet-stream');
  return stream(req,res,f,{'content-type':type,'cache-control':'no-store','content-security-policy':'sandbox allow-scripts','content-disposition':(save?'attachment':'inline')+'; filename*=UTF-8\'\''+encodeURIComponent(path.basename(f.path)).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())});
}
function stream(req,res,{real,size},headers){
  const range=String(req.headers.range||'').match(/^bytes=(\d+)-(\d*)$/);
  const from=range?Number(range[1]):0,to=range&&range[2]?Math.min(Number(range[2]),size-1):size-1;
  if(from>to&&size){res.writeHead(416);res.end();return true;}
  res.writeHead(range?206:200,{...headers,'content-length':Math.max(0,to-from+1),'accept-ranges':'bytes','x-content-type-options':'nosniff',...(range?{'content-range':'bytes '+from+'-'+to+'/'+size}:{})});
  if(!size)res.end();else fs.createReadStream(real,{start:from,end:to}).on('error',()=>res.destroy()).pipe(res);
  return true;
}
function isText(f){let fd;try{fd=fs.openSync(f.real,'r');const b=Buffer.alloc(4096);return !b.subarray(0,fs.readSync(fd,b,0,4096,0)).includes(0);}catch{return false;}finally{if(fd!==undefined)fs.closeSync(fd);}}
const run=(file,args,timeout)=>new Promise(resolve=>cp.execFile(file,args,{timeout,maxBuffer:8<<20},error=>resolve(!error)));

// Slides need LibreOffice, in Docker, to look as they were made. One set at a time.
let turn=Promise.resolve();
const slides=(from,folder)=>turn=turn.then(async()=>{
  const name='agent-deck-preview-'+process.pid,file='slides'+path.extname(from).toLowerCase();
  fs.copyFileSync(from,folder+'/'+file);
  const done=await run('docker',['run','--rm','--pull','never','--name',name,'--network','none','--memory','1500m','-v',folder+':/w','--entrypoint','soffice','gotenberg/gotenberg:8','--headless','--convert-to','pdf','--outdir','/w','/w/'+file],75000);
  if(!done)await run('docker',['rm','-f',name],10000);
  fs.rmSync(folder+'/'+file,{force:true});return done&&fs.existsSync(folder+'/slides.pdf');
}).catch(()=>false);

// Other Office files are drawn by the Mac's own Quick Look. Each version of a file is drawn once.
const drawing=new Map();
function draw(f){
  const key=crypto.createHash('sha1').update(f.real+'\0'+f.size+'\0'+f.at).digest('hex').slice(0,24),folder=PREVIEWS+'/'+key;
  if(fs.existsSync(folder)){const now=new Date();try{fs.utimesSync(folder,now,now);}catch{}return Promise.resolve(key);}
  if(!drawing.has(key))drawing.set(key,(async()=>{
    fs.mkdirSync(PREVIEWS,{recursive:true,mode:0o700});const temp=fs.mkdtempSync(PREVIEWS+'/new-');
    try{
      if(kind(f.path)==='slides'){if(!await slides(f.real,temp))return '';fs.renameSync(temp,folder);return key;}
      await run('/usr/bin/qlmanage',['-p','-o',temp,f.real],60000);
      const made=fs.readdirSync(temp).find(n=>n.endsWith('.qlpreview')),from=temp+'/'+made;
      if(!made||!fs.existsSync(from+'/Preview.html'))return '';
      if(fs.readdirSync(from).some(n=>/\.pdf$/i.test(n)))await run('/usr/bin/osascript',['-l','JavaScript',__dirname+'/pictures.jxa.js',from],90000);
      for(const n of fs.readdirSync(from))if(/\.html$/i.test(n))fs.writeFileSync(from+'/'+n,fs.readFileSync(from+'/'+n,'utf8').replace(/(src="[^"]+)\.pdf"/gi,(all,name)=>fs.existsSync(from+'/'+name.slice(5)+'.png')?name+'.png"':all));
      fs.renameSync(from,folder);return key;
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
  })().finally(()=>drawing.delete(key)));
  return drawing.get(key);
}
const words=html=>html.replace(/<[^>]*>/g,'').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(n)).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').trim();
async function about(name,key){
  const f=given(name,key);if(!f)return null;
  const value={name:path.basename(f.path),kind:kind(f.path),size:f.size};
  if(value.kind==='code'||(value.kind==='other'&&f.size<4<<20))value.kind=isText(f)?'code':'other';
  if(/^(sheet|doc|slides)$/.test(value.kind)&&f.size<80<<20){
    const key=await draw(f);
    if(key&&value.kind==='slides')value.pdf='/api/preview/'+key+'/slides.pdf';
    else if(key){
      const html=fs.readFileSync(PREVIEWS+'/'+key+'/Preview.html','utf8'),at='/api/preview/'+key+'/';
      value.width=Number(html.match(/<meta name="viewport" content="width=(\d+)/)?.[1])||0;
      const tabs=[...html.matchAll(/<div class="TabHeader">([\s\S]*?)<\/div>\s*<a href="([\w.-]+)"/g)].map(m=>({name:words(m[1]),url:at+m[2]}));
      value.pages=tabs.length?tabs:[{name:'',url:at+'Preview.html'}];
    }
  }
  return value;
}
function part(req,res,key,name){
  if(!/^[0-9a-f]{24}$/.test(key||'')||!/^[\w-]+\.\w+$/.test(name||''))return false;
  const full=PREVIEWS+'/'+key+'/'+name,type={...TYPES,'.tiff':'image/tiff'}[path.extname(name).toLowerCase()];
  if(!type||!fs.existsSync(full))return false;
  return stream(req,res,{real:full,size:fs.statSync(full).size},{'content-type':type,'cache-control':'private, max-age=86400','content-security-policy':"sandbox allow-same-origin; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'"});
}
// ---- Taking one from the phone -------------------------------------------
// Under the name it had there, made safe to write in a message: a word that starts with @ or $
// would open a menu in the chat.
function named(said){
  const name=path.basename(String(said||'').normalize('NFC').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069\\/:]+/gu,'_').replace(/\s+/g,' ').replace(/(^| )[@$]+/g,'$1').trim());
  if(/^\.*$/.test(name))return 'file';
  const end=path.extname(name).slice(0,20);let stem=[...name.slice(0,name.length-path.extname(name).length)];
  while(Buffer.byteLength(stem.join('')+end)>180)stem.pop();
  return stem.join('')+end;
}
// Written as it arrives, so its size does not matter as long as the Mac has room for it.
async function receive(req,said){
  const size=Number(req.headers['content-length'])||0;fs.mkdirSync(UPLOADS,{recursive:true,mode:0o700});
  const {bavail,bsize}=fs.statfsSync(UPLOADS);if(size>bavail*bsize-(1<<30))throw new Error('ENOSPC');
  const folder=UPLOADS+'/'+new Date().toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-')+'-'+crypto.randomBytes(2).toString('hex'),full=folder+'/'+named(said);
  fs.mkdirSync(folder,{mode:0o700});
  try{await pipeline(req,fs.createWriteStream(full,{flags:'wx',mode:0o600}));return full;}catch(error){fs.rmSync(folder,{recursive:true,force:true});throw error;}
}
function tidy(){for(const folder of [UPLOADS,PREVIEWS])try{for(const f of fs.readdirSync(folder))if(Date.now()-fs.statSync(folder+'/'+f).mtimeMs>14*86400000)fs.rmSync(folder+'/'+f,{recursive:true,force:true});}catch{}}
module.exports={receive,folder,mark,used,all,serve,about,part,tidy};
