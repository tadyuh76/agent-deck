// Pages an agent serves on this Mac (localhost) opened on the phone: each port
// is passed on at the Mac's private address, to paired phones only.
const http=require('http'),net=require('net');
let devices,me={};const ports=new Map();
function allow(d,m){devices=d;me=m;}
async function permitted(socket){
  const ip=socket.remoteAddress?.replace(/^::ffff:/,'');if(ip===me.ip)return true;
  const device=await devices.who(ip);
  return Boolean(device&&device.login===me.owner&&devices.read().devices.some(d=>d.node===device.node));
}
function relay(port,host,ip){
  return new Promise((resolve,reject)=>{
    const entry={host},headers=req=>({...req.headers,host:entry.host+':'+port,...(req.headers.origin?{origin:'http://'+entry.host+':'+port}:{})});
    const server=http.createServer(async(req,res)=>{
      if(!await permitted(req.socket)){res.writeHead(403);return res.end('Not available.');}
      const up=http.request({host:'localhost',port,method:req.method,path:req.url,headers:headers(req)},back=>{
        const out={...back.headers};if(out.location)out.location=String(out.location).replace(/^https?:\/\/[^/]*localhost(:\d+)?/,(_,p)=>p===':'+port||!p?'':_);
        res.writeHead(back.statusCode,out);back.pipe(res);
      });
      up.on('error',()=>{if(!res.headersSent)res.writeHead(502,{'content-type':'text/plain'});res.end('This page is not running on your Mac now.');});req.pipe(up);
    });
    server.on('upgrade',async(req,socket,head)=>{
      if(!await permitted(socket))return socket.destroy();
      const up=net.connect(port,'localhost',()=>{const h=headers(req);up.write(req.method+' '+req.url+' HTTP/1.1\r\n'+Object.entries(h).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');if(head.length)up.write(head);socket.pipe(up).pipe(socket);});
      up.on('error',()=>socket.destroy());socket.on('error',()=>up.destroy());
    });
    server.on('error',reject);
    server.listen(port,ip,()=>{entry.server=server;resolve(entry);});
    // Let go of a page nobody has opened for six hours.
    entry.used=Date.now();server.on('request',()=>{entry.used=Date.now();});
  });
}
setInterval(()=>{for(const [port,e] of ports)if(e.server&&Date.now()-e.used>6*3600000){e.server.close();ports.delete(port);}},600000).unref();
async function reach(text,ip){
  const url=new URL(String(text));
  if(!/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|[a-z0-9-]+\.localhost)$/i.test(url.hostname)||url.protocol!=='http:')return url.href;
  const port=Number(url.port||80),host=/\.localhost$/i.test(url.hostname)?url.hostname:'localhost';
  const alive=await new Promise(resolve=>{const s=net.connect(port,'localhost',()=>{s.destroy();resolve(true);});s.on('error',()=>resolve(false));});
  if(!alive)throw Object.assign(new (require('./act').Problem)('This page is not running on your Mac now.'));
  let entry=ports.get(port);
  if(entry)entry.host=host;
  else try{entry=await relay(port,host,ip);ports.set(port,entry);}catch(error){if(error.code!=='EADDRINUSE'&&error.code!=='EACCES')throw error;}
  if(entry)entry.used=Date.now();
  return 'http://'+ip+':'+port+url.pathname+url.search+url.hash;
}
module.exports={reach,allow};
