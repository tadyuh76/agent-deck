#!/usr/bin/env node
// agd phone: connects a phone to this Mac's deck, and lists or removes them. The
// first time, it sets up what serves the deck to the phone.
const devices=require('./devices'),service=require('./service');
(async()=>{
  const [verb,...rest]=process.argv.slice(2),name=rest.join(' '),list=devices.read().devices;
  if(verb==='list'){console.log(list.length?list.map(d=>d.name+'  since '+new Date(d.paired).toLocaleDateString('en-GB')+(d.push?'  notifications on':'')).join('\n'):'No phone is connected.');return;}
  if(verb==='remove'){
    const gone=list.filter(d=>d.name.toLowerCase()===name.toLowerCase()||name==='all');
    if(!gone.length){console.log('No phone called "'+name+'".');process.exitCode=1;return;}
    devices.write(s=>{s.devices=s.devices.filter(d=>!gone.some(g=>g.id===d.id));});console.log('Removed '+gone.map(d=>d.name).join(', ')+'.');return;
  }
  if(verb==='off'){await service.stop();console.log('The deck can no longer be opened from a phone. agd phone turns it back on.');return;}
  // The installer, after an update.
  if(verb==='start'){await service.start();return;}
  if(verb){console.log('Usage: agd phone [list | remove <name> | off]');process.exitCode=1;return;}
  const me=await devices.self().catch(error=>{if(error.code==='ENOENT'||/ENOENT/.test(error.message))throw new Error('Your phone reaches this Mac over Tailscale, a free private network.\nInstall it here and sign in, then run this again: https://tailscale.com/download/mac');return {};});
  if(!me.online||!me.owner){console.log('Tailscale is off on this Mac. Open it and sign in first.');process.exitCode=1;return;}
  if(!await service.running()){console.log('Setting up…');await service.start();}
  await service.address(me);
  const code=devices.code(),link='https://'+me.host+':'+service.HTTPS+'/#pair='+code;
  console.log('\n1. On the phone, install Tailscale and sign in as '+me.owner+'\n2. Scan this with the camera\n');
  console.log(await require('qrcode').toString(link,{type:'terminal',small:true,errorCorrectionLevel:'L'}));
  console.log('Or open https://'+me.host+':'+service.HTTPS+' and type '+code+'\nWorks once, until this time tomorrow.\n');
})().catch(error=>{console.log(error.message);process.exitCode=1;});
