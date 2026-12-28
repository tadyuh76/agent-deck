// A PDF's pages, drawn as they come into view. Only the parts being read are fetched.
import {useEffect,useRef,useState} from 'preact/hooks';
import {GlobalWorkerOptions,getDocument,version} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {Spin} from './parts';
const base='/a/pdf-'+version+'/';
GlobalWorkerOptions.workerSrc=base+'worker.js';

function Page({doc,n,ratio,zoom}:{doc:any,n:number,ratio:number,zoom:number}){
  const box=useRef<HTMLDivElement>(null),[near,setNear]=useState(false),[shape,setShape]=useState(ratio);
  useEffect(()=>{const o=new IntersectionObserver(e=>setNear(e[e.length-1].isIntersecting),{root:box.current!.closest('.scroll'),rootMargin:'100% 0px'});o.observe(box.current!);return()=>o.disconnect();},[]);
  useEffect(()=>{
    if(!near){box.current?.replaceChildren();return;}
    let on=true,task:any;
    (async()=>{
      const page=await doc.getPage(n);if(!on)return;
      const one=page.getViewport({scale:1}),width=box.current!.clientWidth*Math.min(devicePixelRatio,3)*zoom;setShape(one.height/one.width);
      const viewport=page.getViewport({scale:Math.min(width/one.width,Math.sqrt(9e6/(one.width*one.height)))}),canvas=document.createElement('canvas');
      canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
      task=page.render({canvas,viewport});await task.promise;if(on)box.current?.replaceChildren(canvas);
    })().catch(()=>{});
    return()=>{on=false;task?.cancel();};
  },[near,zoom]);
  return <div class="leaf" ref={box} style={{aspectRatio:String(1/shape)}}/>;
}
export function Pdf({url,fail}:{url:string,fail:()=>void}){
  const [doc,setDoc]=useState<any>(null),[ratio,setRatio]=useState(1.414),[zoom,setZoom]=useState(1),[at,setAt]=useState(1),pages=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    let on=true;
    const task=getDocument({url,cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',iccUrl:base+'iccs/',rangeChunkSize:1<<18,disableAutoFetch:true,disableStream:true});
    task.promise.then(async(d:any)=>{const v=(await d.getPage(1)).getViewport({scale:1});if(on){setRatio(v.height/v.width);setDoc(d);}}).catch(()=>{if(on)fail();});
    return()=>{on=false;void task.destroy();};
  },[url]);
  // Pages are drawn again, sharper, once a pinch settles.
  useEffect(()=>{const v=window.visualViewport;if(!v)return;let timer=0;const f=()=>{clearTimeout(timer);timer=window.setTimeout(()=>setZoom(Math.min(3,Math.max(1,Math.ceil(v.scale*2-.2)/2))),250);};v.addEventListener('resize',f);return()=>{clearTimeout(timer);v.removeEventListener('resize',f);};},[]);
  if(!doc)return <div class="wait"><Spin/></div>;
  const moved=(e:Event)=>{const s=e.currentTarget as HTMLElement,middle=s.scrollTop+s.clientHeight/2,all=[...pages.current!.children] as HTMLElement[];const n=all.findIndex(p=>p.offsetTop+p.offsetHeight>=middle);setAt(n<0?all.length:n+1);};
  return <><div class="scroll" onScroll={moved}><div class="leaves" ref={pages}>{Array.from({length:doc.numPages},(_,n)=><Page key={n} doc={doc} n={n+1} ratio={ratio} zoom={zoom}/>)}</div></div>{doc.numPages>1&&<span class="count">{at} / {doc.numPages}</span>}</>;
}
