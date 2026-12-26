// Runs the phone's side of the deck: from login on, and again if it stops.
// Set up by the first `agd phone`, brought up to date by the installer, and
// taken away by `agd phone off`.
const fs=require('fs'),cp=require('child_process'),http=require('http'),path=require('path');
const {program,home,binPath}=require('../paths'),devices=require('./devices');
const PORT=47810,HTTPS=8445,label='local.agent-deck.phone',plist=home+'/Library/LaunchAgents/'+label+'.plist',domain='gui/'+process.getuid();
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const launchctl=(...args)=>cp.spawnSync('/bin/launchctl',args,{encoding:'utf8'});
const there=file=>{try{fs.accessSync(file,fs.constants.X_OK);return file;}catch{return '';}};
// Whatever Node this Mac keeps up to date, rather than the exact copy running now.
const node=there(program('node'))||process.execPath;
const file=()=>`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array><string>${node}</string><string>${__dirname}/server.js</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>HOME</key><string>${home}</string><key>PATH</key><string>${home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>LegacyTimers</key><true/>
  <key>StandardErrorPath</key><string>${home}/.local/share/agent-deck/logs/phone.log</string>
</dict>
</plist>
`;
// It answers strangers too, by turning them away.
const answers=()=>new Promise(resolve=>{const req=http.get({host:'127.0.0.1',port:PORT,timeout:2000},res=>{res.resume();resolve(res.statusCode===403);});req.on('timeout',()=>req.destroy());req.on('error',()=>resolve(false));});
// The two packages it runs on, at the versions it was made with.
function packages(){
  const wanted=require('./package.json').dependencies;
  const ready=Object.entries(wanted).every(([name,version])=>{try{return JSON.parse(fs.readFileSync(__dirname+'/node_modules/'+name+'/package.json','utf8')).version===version;}catch{return false;}});
  if(ready)return;
  const npm=there(path.dirname(node)+'/npm')||there(program('npm'))||'npm';
  const done=cp.spawnSync(npm,['ci','--omit=dev','--no-audit','--no-fund','--loglevel=error'],{cwd:__dirname,env:{...process.env,PATH:path.dirname(node)+':'+binPath},encoding:'utf8'});
  if(done.status)throw new Error('The phone app did not install: '+(done.stderr||done.error?.message||'').trim().slice(0,400));
}
// Starts it, or starts it again on the code and settings as they are now.
async function start(){
  packages();
  fs.mkdirSync(home+'/.local/share/agent-deck/logs',{recursive:true});fs.mkdirSync(path.dirname(plist),{recursive:true});
  fs.writeFileSync(plist,file());
  launchctl('bootout',domain+'/'+label);
  // The one before takes a moment to leave.
  let last;for(let i=0;i<20;i++){last=launchctl('bootstrap',domain,plist);if(!last.status)break;await wait(300);}
  if(last.status)throw new Error('The phone app did not start: '+last.stderr.trim());
  for(let i=0;i<40;i++){if(await answers())return;await wait(250);}
  throw new Error('The phone app did not start. See ~/.local/share/agent-deck/logs/phone.log');
}
const running=async()=>fs.existsSync(plist)&&await answers();
// The Mac's private address for it. The first time, Tailscale may ask its owner
// to allow this on a page of theirs, and waits until they have.
async function address(me){
  const web=JSON.parse(await devices.run(['serve','status','--json'])||'{}')?.Web;
  if(web?.[me.host+':'+HTTPS]?.Handlers?.['/']?.Proxy==='http://127.0.0.1:'+PORT)return;
  await new Promise((resolve,reject)=>{
    const child=cp.spawn(devices.tailscale,['serve','--bg','--https='+HTTPS,'http://127.0.0.1:'+PORT]);let said='',shown=false;
    const hear=data=>{said+=data;const page=said.match(/https:\/\/login\.tailscale\.com\/\S+/);if(page&&!shown){shown=true;console.log('\nAllow this Mac to share the deck with your phone, then come back here:\n'+page[0]+'\n');}};
    child.stdout.on('data',hear);child.stderr.on('data',hear);child.on('error',reject);
    child.on('exit',code=>code?reject(new Error(said.trim()||'Tailscale could not share the deck.')):resolve());
  });
}
async function stop(){
  launchctl('bootout',domain+'/'+label);fs.rmSync(plist,{force:true});
  await devices.run(['serve','--https='+HTTPS,'off']).catch(()=>{});
}
module.exports={PORT,HTTPS,start,running,address,stop};
