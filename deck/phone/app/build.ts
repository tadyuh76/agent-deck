// Builds the phone app into ../dist.
import {rmSync,mkdirSync,cpSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root=import.meta.dir,out=root+'/../dist',mods=root+'/../node_modules';
const mingcute=JSON.parse(readFileSync(mods+'/@iconify-json/mingcute/icons.json','utf8')).icons;
const use:{[k:string]:string}={back:'left-line',more:'more-1-line',add:'add-line',up:'arrow-up-line',down:'down-line',right:'right-line',search:'search-line',limits:'dashboard-2-line',settings:'settings-3-line',stop:'stop-fill',
  terminal:'terminal-line',file:'file-line',edit:'edit-2-line',globe:'globe-line',agent:'robot-line',tool:'tool-line',question:'question-line',plan:'list-check-line',image:'pic-line',attach:'attachment-2-line',check:'check-line',close:'close-line',folder:'folder-fill',files:'folder-line',
  mac:'laptop-line',phone:'cellphone-line',warning:'alert-line',bell:'notification-line',swap:'transfer-line',unlink:'unlink-line',keyboard:'keyboard-line',latest:'arrow-down-line',down:'down-line',history:'history-line',refresh:'refresh-2-line',error:'close-circle-line',power:'power-line',draft:'quill-pen-line',play:'play-fill',reply:'corner-down-right-line',enter:'corner-down-left-line',copy:'copy-2-line',
  save:'download-2-line',pdf:'pdf-line',sheet:'xls-line',doc:'doc-line',slides:'ppt-line',video:'video-line',audio:'music-line',archive:'file-zip-line'};
const icons=Object.fromEntries(Object.entries(use).map(([k,v])=>{if(!mingcute[v])throw new Error('No icon '+v);
  // MingCute wraps each icon with an invisible 24px frame; the shape is all that is needed.
  return [k,mingcute[v].body.replace(/<g fill="none"[^>]*>|<\/g>/g,'').replace(/<path d="m?M?[^"]*"(?=[^>]*fill="none")[^>]*\/>/g,'').replace(/<path d="m12\.59[^"]*"\s*\/>/g,'')];}));
const logo=(name:string)=>{let svg=readFileSync(mods+'/@lobehub/icons-static-svg/icons/'+name+'.svg','utf8').replace(/<title>.*?<\/title>/,'').replace(/ (width|height)="1em"/g,'').replace(/ style="[^"]*"/,'');return svg;};
const logos={claude:logo('claude-color'),codex:logo('codex-color'),copilot:logo('copilot-color'),gemini:logo('gemini-color'),agy:logo('antigravity-color'),opencode:logo('opencode'),cursor:logo('cursor')};
writeFileSync(root+'/icons.gen.ts','export const icons:Record<string,string>='+JSON.stringify(icons)+';\nexport const logos:Record<string,string>='+JSON.stringify(logos)+';\n');
rmSync(out,{recursive:true,force:true});mkdirSync(out+'/a',{recursive:true});
const built=await Bun.build({entrypoints:[root+'/main.tsx'],outdir:out+'/a',naming:{entry:'[name]-[hash].[ext]',chunk:'[name]-[hash].[ext]'},splitting:true,publicPath:'/a/',minify:true,target:'browser'});
if(!built.success){console.error(built.logs.join('\n'));process.exit(1);}
const js=built.outputs.find(o=>o.kind==='entry-point')!.path.split('/').pop();
for(const set of ['latin','latin-ext','vietnamese'])cpSync(mods+'/@fontsource-variable/inter/files/inter-'+set+'-wght-normal.woff2',out+'/a/inter-'+set+'.woff2');
// The PDF reader's own parts, fetched only when a PDF is opened.
const pdf=mods+'/pdfjs-dist',reader=out+'/a/pdf-'+JSON.parse(readFileSync(pdf+'/package.json','utf8')).version;
mkdirSync(reader);cpSync(pdf+'/legacy/build/pdf.worker.min.mjs',reader+'/worker.js');
for(const f of ['cmaps','standard_fonts','iccs','wasm'])cpSync(pdf+'/'+f,reader+'/'+f,{recursive:true,filter:p=>!/quickjs/i.test(p)});
const css=(await Bun.build({entrypoints:[root+'/style.css'],minify:true,external:['*.woff2']}));
if(!css.success){console.error(css.logs.join('\n'));process.exit(1);}
const sheet=await css.outputs[0].text(),cssName='style-'+createHash('sha1').update(sheet).digest('hex').slice(0,8)+'.css';writeFileSync(out+'/a/'+cssName,sheet);
for(const f of ['icon-192.png','icon-512.png','icon-mask.png','badge.png'])cpSync(root+'/img/'+f,out+'/'+f);
writeFileSync(out+'/index.html',readFileSync(root+'/index.html','utf8').replace('{css}','/a/'+cssName).replace('{js}','/a/'+js));
writeFileSync(out+'/app.webmanifest',JSON.stringify({id:'/',name:'Agent Deck',short_name:'Deck',start_url:'/',scope:'/',display:'standalone',background_color:'#ffffff',theme_color:'#ffffff',icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icon-512.png',sizes:'512x512',type:'image/png'},{src:'/icon-mask.png',sizes:'512x512',type:'image/png',purpose:'maskable'}],shortcuts:[{name:'New chat',url:'/new',icons:[{src:'/icon-192.png',sizes:'192x192'}]}]}));
const files=['/','/a/'+js,'/a/'+cssName,...['latin','latin-ext','vietnamese'].map(s=>'/a/inter-'+s+'.woff2'),'/icon-192.png'];
writeFileSync(out+'/sw.js',readFileSync(root+'/sw.js','utf8').replace('__FILES__',JSON.stringify(files)).replace('__BUILD__',createHash('sha1').update(files.join()+readFileSync(out+'/index.html')).digest('hex').slice(0,10)));
console.log('built',js,(built.outputs.find(o=>o.kind==='entry-point')!.size/1024).toFixed(0)+' KB');
