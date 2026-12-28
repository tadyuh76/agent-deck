// Gives a chat's terminal the size of the phone while the phone is the last place
// it was used from: opening or touching it there takes the size, typing into the
// chat on the Mac takes it back, and so does leaving the page.
const {tmux,target}=require('./chats');
const GONE=5000;
const fitted=new Map();
const second=()=>Math.floor(Date.now()/1000);
const release=name=>tmux(['set-option','-wu','-t',target(name),'window-size']).catch(()=>{});
// When someone last typed or clicked in it on the Mac; the deck's own list also listens in, without a size.
const macUsed=async name=>Math.max(0,...(await tmux(['list-clients','-t','='+name,'-F','#{client_control_mode} #{client_activity}'])).split('\n').filter(l=>l.startsWith('0 ')).map(l=>Number(l.slice(2))));
async function settle(name,f){
  const held=f.held;f.held=await macUsed(name)<=f.used;
  if(f.held)await tmux(['resize-window','-t',target(name),'-x',String(f.cols),'-y',String(f.rows)]);else if(held)await release(name);
}
async function fit(name,cols,rows,touched){
  if(!(cols>=30&&cols<=240&&rows>=10&&rows<=120))return;
  const old=fitted.get(name),f=old||{used:second(),held:false};
  const same=old&&old.cols===cols&&old.rows===rows;Object.assign(f,{cols,rows,at:Date.now()});if(touched)f.used=second();
  if(!old)fitted.set(name,f);
  if(!same||(touched&&!f.held))await settle(name,f);
}
// The phone used it, by a key or a swipe.
const touch=async name=>{const f=fitted.get(name);if(f)await fit(name,f.cols,f.rows,true);};
setInterval(async()=>{for(const [name,f] of [...fitted]){
  if(Date.now()-f.at>GONE){fitted.delete(name);if(f.held)await release(name);}
  else if(f.held&&await macUsed(name).catch(()=>0)>f.used)await settle(name,f).catch(()=>{});
}},1500).unref();
// Makes a terminal too small for a whole menu big enough for one; returns what gives its size back.
async function roomy(name){
  const [w,h]=(await tmux(['display-message','-p','-t',target(name),'#{window_width} #{window_height}'])).trim().split(' ').map(Number);
  if(w>=44&&h>=22)return async()=>{};
  const size=(x,y)=>tmux(['resize-window','-t',target(name),'-x',String(x),'-y',String(y)]);
  await size(Math.max(w,70),Math.max(h,30));
  return async()=>{const f=fitted.get(name);await (f?.held?size(f.cols,f.rows):size(w,h)).catch(()=>{});if(!f?.held)await release(name);};
}
// Sizes still held from a run that ended early.
async function tidy(){
  const rows=await tmux(['list-windows','-a','-F','#{session_name} #{window-size}']).catch(()=>'');
  for(const row of rows.split('\n')){const [name,size]=row.split(' ');if(size==='manual'&&name.startsWith('agentdeck_')&&!fitted.has(name))await release(name);}
}
// Scrolls what the terminal shows, as a mouse wheel would; page keys where the tool has no use for a wheel.
async function scroll(name,lines){
  const n=Math.max(-40,Math.min(40,Math.round(lines)));if(!n)return;
  const [mouse,width,height]=(await tmux(['display-message','-p','-t',target(name),'#{mouse_sgr_flag} #{pane_width} #{pane_height}'])).trim().split(' ').map(Number);
  if(!mouse)return tmux(['send-keys','-t',target(name),n<0?'PageUp':'PageDown']);
  const one='\x1b[<'+(n<0?64:65)+';'+Math.max(1,width>>1)+';'+Math.max(1,height>>2)+'M';
  return tmux(['send-keys','-t',target(name),'-H',...[...Buffer.from(one.repeat(Math.abs(n)))].map(b=>b.toString(16))]);
}
module.exports={fit,touch,roomy,scroll,tidy};
