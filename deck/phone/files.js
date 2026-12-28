// The files a chat talks about, and showing them on the phone.
const fs=require('fs'),path=require('path'),os=require('os'),cp=require('child_process'),crypto=require('crypto');
const home=os.homedir(),data=home+'/.local/share/agent-deck-phone',UPLOADS=data+'/photos',PREVIEWS=data+'/previews';
const KINDS={pdf:'pdf',sheet:'xlsx xls xlsm csv tsv numbers ods',doc:'docx doc rtf odt pages',slides:'pptx ppt odp',image:'png jpg jpeg gif webp svg',video:'mp4 mov webm m4v',audio:'mp3 wav m4a',archive:'zip 7z rar tar gz apk dmg',page:'html htm',text:'md txt log'};
const kindOf=Object.fromEntries(Object.entries(KINDS).flatMap(([kind,all])=>all.split(' ').map(e=>[e,kind])));
const ENDS=new RegExp('\\.('+Object.keys(kindOf).sort((a,b)=>b.length-a.length).join('|')+')(?![\\p{L}\\p{N}_])','giu');
const kind=name=>kindOf[path.extname(name).slice(1).toLowerCase()]||'other';

// Only files of the owner's own work: nothing hidden, no app data, no links that lead there.
const hidden=p=>!p.startsWith(UPLOADS+'/')&&p.split('/').some(part=>part.startsWith('.')&&part!=='.worktrees');
// Keys and saved passwords are never shown, wherever they are.
const secret=name=>/\.(pem|key|p8|p12|pfx|ppk|kdbx|jks|keystore|ovpn|mobileconfig)$|^id_(rsa|dsa|ecdsa|ed25519)\b|^env(\.|$)|\.env(\.[\w-]+)?$|^(client_secret|service[-_]?account|credentials)|(recovery|backup)[-_ ]?codes?|passwords?\b.*\.(txt|csv|json|md|xlsx?|numbers)$/i.test(name);
function open(name){
  const full=path.resolve(String(name||'').replace(/^~(?=\/)/,home));
  if(![home+'/','/private/tmp/','/tmp/'].some(r=>full.startsWith(r))||hidden(full))return null;
  try{const real=fs.realpathSync(full);if(hidden(real)||/\/Library\//.test(real)||secret(path.basename(full))||secret(path.basename(real)))return null;const info=fs.statSync(real);return info.isFile()?{path:full,real,size:info.size,at:info.mtimeMs}:null;}catch{return null;}
}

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
      else if(info.isFile())items.push({name:e.name,path:at,kind:kind(e.name),size:info.size,at:when});
    }catch{}
  }
  return {items:items.sort((a,b)=>b.at-a.at).slice(0,1000),kept};
}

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
// Names can hold spaces, so each one is read back from its ending to the longest that exists.
function mentioned(text,folder,places,exact){
  const out=new Map();
  for(const line of text.replace(/!\[[^\]]*\]\([^)]*\)/g,' ').split('\n')){
    if(line.length>6000)continue;let past=0;
    for(const m of line.matchAll(ENDS)){
      const end=m.index+m[0].length,from=Math.max(past,end-400),part=line.slice(from,end);
      const starts=[0,...[...part.matchAll(/[\s"'`“‘(\[<*:=]+|file:\/\//g)].map(s=>s.index+s[0].length)];
      search:for(const at of new Set(starts))for(const said of plain(part.slice(at))){
        let hit=null;
        if(/^(~\/|\/)/.test(said))hit=open(said);
        else if(exact||/^(page|text)$/.test(kind(said)))continue;
        else if(said.includes('/'))hit=open(path.join(folder,said));
        // The same name in several places means the latest copy.
        else for(const place of places){const p=names(place).get(said.normalize('NFC')),f=p&&open(p);if(f&&(!hit||f.at>hit.at))hit=f;}
        if(hit){if(!hit.path.startsWith(UPLOADS+'/'))out.set(hit.path,{path:hit.path,name:path.basename(hit.path),kind:kind(hit.path),size:hit.size});past=end;break search;}
      }
    }
  }
  return [...out.values()];
}
// Where a chat has been working, from its steps.
function visited(items,places){
  for(const i of items){
    if(i.kind!=='tool'||!i.detail)continue;
    for(const m of i.detail.slice(0,6000).matchAll(/"((?:~|\/)[^"\n]+)"|'((?:~|\/)[^'\n]+)'|(?:^|[\s=])((?:~|\/Users|\/private\/tmp|\/tmp)\/(?:\\.|[^\s"'\\;|&)])+)|^(\/[^\n]+)$/gm)){
      const p=path.resolve((m[1]||m[2]||m[3]?.replace(/\\(.)/g,'$1')||m[4]).replace(/^~(?=\/)/,home));
      if(!p.startsWith(home+'/')&&!/^\/(private\/)?tmp\//.test(p)||hidden(p)||/\/(Library|node_modules)(\/|$)/.test(p))continue;
      const dir=path.extname(p)?path.dirname(p):p;places.delete(dir);places.add(dir);
      if(places.size>40)places.delete(places.values().next().value);
    }
  }
}
const around=(folder,places)=>[folder,home+'/Downloads',home+'/Desktop',...places].filter(Boolean);
// Gives each message the files it means.
function mark(items,folder,places){
  visited(items,places);const near=around(folder,places);
  for(const i of items)if(i.text&&(i.kind==='assistant'||i.kind==='user')&&!i.command){const files=mentioned(i.text,folder,near,i.kind==='user');if(files.length)i.files=files;else delete i.files;}
  return items;
}
// Every file of a whole chat, the latest first.
async function all(conversation,folder){
  const said=[],places=new Set();
  do{conversation.older(60);const items=conversation.items;visited(items.slice().reverse(),places);said.unshift(...items.filter(i=>i.text&&(i.kind==='assistant'||i.kind==='user')&&!i.command).map(({kind,text,at})=>({kind,text,at})));conversation.items=[];await new Promise(setImmediate);}
  while(conversation.more&&conversation.end-conversation.start<600<<20);
  const near=around(folder,places),out=new Map();
  for(const i of said.reverse())for(const f of mentioned(i.text,folder,near,i.kind==='user'))if(!out.has(f.path))out.set(f.path,{...f,at:i.at});
  return [...out.values()].slice(0,200);
}

// ---- Showing one ---------------------------------------------------------
const TYPES={'.pdf':'application/pdf','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.svg':'image/svg+xml','.mp4':'video/mp4','.m4v':'video/mp4','.mov':'video/quicktime','.webm':'video/webm','.mp3':'audio/mpeg','.wav':'audio/wav','.m4a':'audio/mp4','.html':'text/html; charset=utf-8','.htm':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.csv':'text/csv; charset=utf-8','.zip':'application/zip','.apk':'application/vnd.android.package-archive','.rtf':'application/rtf',
  '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','.xls':'application/vnd.ms-excel','.doc':'application/msword','.ppt':'application/vnd.ms-powerpoint'};
function serve(req,res,name,save){
  const f=open(name);if(!f)return false;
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
async function about(name){
  const f=open(name);if(!f)return null;
  const value={name:path.basename(f.path),kind:kind(f.path),size:f.size};
  if(value.kind==='other'&&f.size<4<<20&&isText(f))value.kind='text';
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
function tidy(){for(const folder of [UPLOADS,PREVIEWS])try{for(const f of fs.readdirSync(folder))if(Date.now()-fs.statSync(folder+'/'+f).mtimeMs>14*86400000)fs.rmSync(folder+'/'+f,{recursive:true,force:true});}catch{}}
module.exports={UPLOADS,folder,mark,all,serve,about,part,tidy};
