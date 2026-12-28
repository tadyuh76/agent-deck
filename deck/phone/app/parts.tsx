// Small shared pieces: icons, times, colours, sheets and formatted text.
import type {ComponentChildren} from 'preact';
import {useEffect,useMemo,useRef,useState} from 'preact/hooks';
import {Marked} from 'marked';
import DOMPurify from 'dompurify';
import {icons,logos} from './icons.gen';
import {back,call,go} from './net';

export function Icon({name,size=20,tone}:{name:string,size?:number,tone?:string}){return <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={tone?{color:tone}:undefined} aria-hidden="true" dangerouslySetInnerHTML={{__html:icons[name]||icons.tool}}/>;}
// Colour ids inside a logo are made its own, so two on a page never share one.
let logoCount=0;
export function Logo({of,size=20}:{of:string,size?:number}){
  const html=useMemo(()=>{const n=++logoCount;return (logos[of]||logos.claude).replace(/id="([^"]+)"/g,`id="$1-${n}"`).replace(/url\(#([^)]+)\)/g,`url(#$1-${n})`);},[of]);
  return <span class="logo" style={{width:size+'px',height:size+'px'}} dangerouslySetInnerHTML={{__html:html}}/>;
}
export const Spin=({size=16}:{size?:number})=><span class="spin" style={{width:size+'px',height:size+'px'}}/>;

export function ago(at:number){
  const s=(Date.now()-at)/1000,d=new Date(at),today=new Date();
  if(s<60)return 'now';if(s<3600)return Math.floor(s/60)+'m';if(s<86400&&d.getDate()===today.getDate())return Math.floor(s/3600)+'h';
  if(s<6*86400)return d.toLocaleDateString('en',{weekday:'short'});return d.toLocaleDateString('en',{day:'numeric',month:'short'});
}
export function until(at:number){
  const m=Math.max(1,Math.round((at-Date.now())/60000));if(m<60)return m+'m';const h=Math.floor(m/60);if(h<24)return h+'h '+(m%60?m%60+'m':'');return Math.floor(h/24)+'d '+(h%24?h%24+'h':'');
}
const COLORS=['--c1','--c2','--c3','--c4','--c5','--c6','--c7'];
export const folderColor=(name:string)=>{let n=7;for(const c of name)n=(n*31+c.charCodeAt(0))>>>0;return `var(${COLORS[n%COLORS.length]})`;};
export const tones:Record<string,string>={terminal:'var(--c-term)',file:'var(--c-file)',edit:'var(--c-edit)',search:'var(--c-search)',globe:'var(--c-web)',agent:'var(--c-agent)',tool:'var(--c-tool)',question:'var(--needs)',plan:'var(--c-edit)',image:'var(--c-web)'};

export function Sheet({title,children,tall}:{title?:ComponentChildren,children:ComponentChildren,tall?:boolean}){
  const box=useRef<HTMLDivElement>(null);
  useEffect(()=>{box.current?.focus({preventScroll:true});},[]);
  return <div class="shade" onClick={e=>{if(e.target===e.currentTarget)back();}} onKeyDown={e=>{if(e.key==='Escape')back();}}>
    <div class={'sheet'+(tall?' tall':'')} role="dialog" aria-modal="true" tabIndex={-1} ref={box}>
      {title!==undefined&&<header><div class="grow">{title}</div><button class="tap" aria-label="Close" onClick={back}><Icon name="close"/></button></header>}
      <div class="sheet-body">{children}</div>
    </div>
  </div>;
}
// A tap on a button beside a text box leaves the box in use, so the keyboard stays up.
export const hold=(e:MouseEvent)=>{if((e.target as HTMLElement).closest('button'))e.preventDefault();};
let toastSet:(t:{text:string,at:number}|null)=>void=()=>{};
export const toast=(text:string)=>toastSet({text,at:Date.now()});
export const failed=(e:unknown)=>toast((e as Error).message||'Something went wrong. Try again.');
export function Toast(){
  const [t,set]=useState<{text:string,at:number}|null>(null);toastSet=set;
  useEffect(()=>{if(!t)return;const timer=setTimeout(()=>set(null),4500);return()=>clearTimeout(timer);},[t]);
  return t?<div class="toast" role="status" onClick={()=>set(null)}>{t.text}</div>:null;
}
export function Switch({on,change,label}:{on:boolean,change:(v:boolean)=>void,label:string}){return <button class="switch" role="switch" aria-checked={on} aria-label={label} onClick={()=>change(!on)}><i/></button>;}

// ---- Formatted text
const PATH=/^(~|\/Users\/[^/]+|\/private\/tmp|\/tmp)\/[^\n]*[^/\s]\.[A-Za-z0-9]{1,8}$/;
const LOCAL=/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|[a-z0-9-]+\.localhost)(:\d+)?(\/|$|\?|#)/i;
const esc=(t:string)=>t.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
export const fileUrl=(path:string)=>'/api/file?path='+encodeURIComponent(path.replace(/^file:\/\//,''));
const marked=new Marked({gfm:true,breaks:true,renderer:{
  code({text,lang}){return `<div class="code"><button class="copy" data-copy aria-label="Copy">${`<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">${icons.copy}</svg>`}</button><pre><code>${/^diff$/i.test(lang||'')?diffHtml(text):esc(text)}</code></pre></div>`;},
  codespan({text}){const plain=text.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");return PATH.test(plain)?`<a data-file="${esc(plain)}" href="${esc(fileUrl(plain))}"><code>${esc(plain)}</code></a>`:LOCAL.test(plain)?`<a href="${esc(plain)}"><code>${esc(plain)}</code></a>`:`<code>${esc(plain)}</code>`;},
  link({href,tokens}){const inner=this.parser.parseInline(tokens);return /^(file:\/\/|~\/|\/)/.test(href)?`<a data-file="${esc(decode(href.replace(/^file:\/\//,'').replace(/:\d+$/,'')))}" href="#">${inner}</a>`:`<a href="${esc(href)}">${inner}</a>`;},
  image({href,text}){return `<img loading="lazy" alt="${esc(text||'')}" src="${esc(/^(file:\/\/|~\/|\/)/.test(href)?fileUrl(decode(href)):href)}">`;},
  html({text}){return esc(text);}
}});
const decode=(t:string)=>{try{return decodeURI(t);}catch{return t;}};
export function diffHtml(text:string){return text.split('\n').map(l=>/^\+(?!\+\+)/.test(l)?`<ins>${esc(l.slice(1))||' '}</ins>`:/^-(?!--)/.test(l)?`<del>${esc(l.slice(1))||' '}</del>`:`<span>${esc(l.replace(/^ /,''))||' '}</span>`).join('');}
const made=new Map<string,string>();
function html(text:string){
  let out=made.get(text);
  if(out===undefined){
    out=DOMPurify.sanitize(marked.parse(text) as string,{ADD_ATTR:['data-file','data-copy'],FORBID_TAGS:['style','form','input','iframe'],FORBID_ATTR:['style']}).replace(/<table>/g,'<div class="table"><table>').replace(/<\/table>/g,'</table></div>');
    if(made.size>600)made.clear();made.set(text,out);
  }
  return out;
}
export function Text({children}:{children:string}){const inner=useMemo(()=>html(children),[children]);return <div class="md" onClick={press} dangerouslySetInnerHTML={{__html:inner}}/>;}
export const Diff=({text}:{text:string})=><pre class="diff" dangerouslySetInnerHTML={{__html:diffHtml(text)}}/>;
export async function copy(text:string){try{await navigator.clipboard.writeText(text);toast('Copied');}catch{toast('Could not copy.');}}
let showImage:(url:string)=>void=()=>{};
export const onImage=(f:(url:string)=>void)=>{showImage=f;};
export const viewImage=(url:string)=>showImage(url);
export function openFile(path:string){go(location.pathname+'#file='+encodeURIComponent(path));}
// Links in a message: files on the Mac, pages served on the Mac, or the web.
function press(e:MouseEvent){
  const el=e.target as HTMLElement,button=el.closest('[data-copy]');
  if(button){void copy(button.parentElement!.querySelector('code')!.textContent||'');return;}
  if(el instanceof HTMLImageElement){showImage(el.src);return;}
  const link=el.closest('a');if(!link)return;e.preventDefault();
  if(link.dataset.file){openFile(link.dataset.file);return;}
  const url=link.getAttribute('href')||'';
  if(LOCAL.test(url)){const tab=window.open('about:blank','_blank');call('link',{url}).then(r=>{if(tab){tab.opener=null;tab.location.href=r.url;}else location.href=r.url;}).catch(error=>{tab?.close();failed(error);});}
  else if(/^(https?|mailto|tel):/i.test(url))window.open(url,'_blank','noopener');
}
