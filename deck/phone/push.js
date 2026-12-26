// Tells a paired phone when a chat needs its owner or finishes, while nobody
// is at the Mac. What is sent can only be read by that phone.
const fs=require('fs'),cp=require('child_process'),push=require('web-push');
const devices=require('./devices'),keysFile=devices.folder+'/push-keys.json';
let keys;try{keys=JSON.parse(fs.readFileSync(keysFile,'utf8'));}catch{keys=push.generateVAPIDKeys();fs.writeFileSync(keysFile,JSON.stringify(keys),{mode:0o600});}
const AWAY=120;
// Seconds since the Mac's own keyboard, mouse or trackpad was last touched.
function idle(){return new Promise(resolve=>cp.execFile('/usr/sbin/ioreg',['-c','IOHIDSystem','-r','-d','1','-k','HIDIdleTime'],{timeout:4000,maxBuffer:4<<20},(error,out)=>{const m=(out||'').match(/"HIDIdleTime" = (\d+)/);resolve(m?Number(m[1])/1e9:0);}));}
const wanted=()=>devices.read().devices.filter(d=>d.push);
async function deliver(device,note){
  try{await push.sendNotification(device.push,JSON.stringify(note),{TTL:3600,urgency:'high',topic:note.tag?.replace(/[^A-Za-z0-9_-]/g,'').slice(0,32),vapidDetails:{subject:'mailto:noreply@example.com',publicKey:keys.publicKey,privateKey:keys.privateKey}});return true;}
  catch(error){if(error.statusCode===404||error.statusCode===410)devices.write(s=>{const d=s.devices.find(d=>d.id===device.id);if(d)delete d.push;});return false;}
}
async function tell(note){const list=wanted();if(!list.length||await idle()<AWAY)return;await Promise.all(list.map(d=>deliver(d,note)));}
module.exports={publicKey:keys.publicKey,wanted,deliver,tell,idle};
