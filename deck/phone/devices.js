// Who may use the deck from outside: phones paired with a code shown on this
// Mac, each tied to its own place in the owner's private Tailscale network.
const fs=require('fs'),cp=require('child_process'),crypto=require('crypto'),os=require('os');
const folder=os.homedir()+'/.local/share/agent-deck-phone',file=folder+'/devices.json';
const tailscale=['/usr/local/bin/tailscale','/opt/homebrew/bin/tailscale','/Applications/Tailscale.app/Contents/MacOS/Tailscale'].find(f=>fs.existsSync(f))||'tailscale';
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
fs.mkdirSync(folder,{recursive:true,mode:0o700});
function read(){try{return {devices:[],codes:[],...JSON.parse(fs.readFileSync(file,'utf8'))};}catch{return {devices:[],codes:[]};}}
function write(change){const value=read();change(value);const temp=file+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify(value,null,1),{mode:0o600});fs.renameSync(temp,file);return value;}
function run(args,timeout=8000){return new Promise((resolve,reject)=>cp.execFile(tailscale,args,{timeout,maxBuffer:8<<20},(error,out,err)=>error?reject(new Error(err||error.message)):resolve(out)));}
// This Mac's name and owner in the network.
async function self(){
  const s=JSON.parse(await run(['status','--json'])),me=s.Self;
  return {online:s.BackendState==='Running',host:me.DNSName.replace(/\.$/,''),ip:me.TailscaleIPs.find(ip=>ip.includes('.')),owner:s.User?.[me.UserID]?.LoginName||'',node:me.ID};
}
// The device a connection comes from, as Tailscale itself knows it.
const seen=new Map();
async function who(ip){
  if(!/^[0-9a-f.:]{3,45}$/i.test(ip||''))return null;
  const old=seen.get(ip);if(old&&Date.now()-old.at<300000)return old.value;
  let value=null;
  try{const w=JSON.parse(await run(['whois','--json',ip]));value={node:w.Node.StableID||w.Node.ID,name:(w.Node.ComputedName||w.Node.Hostinfo?.Hostname||w.Node.Name||'Phone').split('.')[0],os:w.Node.Hostinfo?.OS||'',login:w.UserProfile?.LoginName||'',tagged:Boolean(w.Node.Tags?.length)};}catch{}
  if(value)seen.set(ip,{at:Date.now(),value});
  return value;
}
// A code is used once, within a day.
function code(){
  const value=crypto.randomBytes(16).toString('base64url');
  write(s=>{s.codes=s.codes.filter(c=>c.until>Date.now()).slice(-4);s.codes.push({hash:hash(value),until:Date.now()+86400000});});
  return value;
}
function pair(value,device){
  const given=hash(String(value||'')),token=crypto.randomBytes(32).toString('base64url');let ok=false;
  write(s=>{
    const at=s.codes.findIndex(c=>c.hash===given&&c.until>Date.now());if(at<0)return;
    ok=true;s.codes.splice(at,1);
    s.devices=s.devices.filter(d=>d.node!==device.node);
    s.devices.push({id:crypto.randomBytes(6).toString('hex'),node:device.node,name:device.name,os:device.os,token:hash(token),paired:Date.now()});
  });
  return ok?token:'';
}
function known(token,node){const h=hash(String(token||''));return read().devices.find(d=>d.token===h&&d.node===node);}
module.exports={folder,tailscale,read,write,run,self,who,code,pair,known};
