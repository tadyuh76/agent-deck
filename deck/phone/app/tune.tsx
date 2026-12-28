// Which model a chat uses and how hard it thinks.
import {useEffect,useRef,useState} from 'preact/hooks';
import {Spin,failed} from './parts';
import {call} from './net';
export type Choice={model?:string,effort?:string};
type Model={value:string,label:string,efforts:string[]};
const EFFORTS:Record<string,string>={low:'Low',medium:'Medium',high:'High',xhigh:'xHigh',max:'Max',ultra:'Ultra'};
export const effortName=(e:string)=>EFFORTS[e]||e;
export const modelName=(m:string)=>m.replace(/^GPT-/,'').replace(/ \(.*\)$/,'');
const lists=new Map<string,Model[]>();
export function useModels(slot?:string){
  const [list,set]=useState<Model[]|undefined>(slot?lists.get(slot):undefined);
  useEffect(()=>{if(!slot)return;let on=true;set(lists.get(slot));if(!lists.has(slot))call('models/'+encodeURIComponent(slot)).then(r=>{if(r.models.length)lists.set(slot,r.models);if(on)set(r.models);},e=>{failed(e);if(on)set([]);});return()=>{on=false;};},[slot]);
  return list;
}
const bare=(t:string)=>t.toLowerCase().replace(/[^a-z0-9]/g,'');
// The model a name on screen stands for: "Opus 5.6" is Opus.
export const find=(list:Model[]|undefined,shown='')=>shown?list?.find(m=>bare(modelName(shown))===bare(m.label))||list?.find(m=>/^[a-z]+$/i.test(m.label)&&bare(shown).startsWith(bare(m.label))):undefined;
// The same effort on another model, or the most that one offers.
export const fitting=(m:Model|undefined,effort?:string)=>!effort||!m||m.efforts.includes(effort)?effort:m.efforts[m.efforts.length-1];

function Segments({name,of,value,choose}:{name:string,of:[string,string][],value?:string,choose:(v:string)=>void}){
  const box=useRef<HTMLDivElement>(null);
  useEffect(()=>{const b=box.current,on=b?.querySelector<HTMLElement>('[aria-checked=true]');if(b&&on)b.scrollLeft=on.offsetLeft-(b.clientWidth-on.offsetWidth)/2;},[value,of.length]);
  return <div class="switcher" role="radiogroup" aria-label={name} ref={box}>{of.map(([v,label])=><button role="radio" aria-checked={v===value} onClick={()=>choose(v)}>{label}</button>)}</div>;
}
// With `start`, for a chat that has not begun: either can be left to the account.
export function Tuner({list,model,effort,start,busy,note,change}:{list?:Model[],model?:string,effort?:string,start?:boolean,busy?:boolean,note?:string,change:(c:Choice)=>void}){
  if(!list)return <div class="wait"><Spin/></div>;
  if(!list.length)return null;
  const now=list.find(m=>m.value===model),efforts=now?.efforts||list[0].efforts,own:[string,string][]=start?[['','Default']]:[];
  return <div class="tuner">
    <h3>Model{busy&&<Spin size={13}/>}</h3>
    <Segments name="Model" of={[...own,...list.map(m=>[m.value,m.label] as [string,string])]} value={model??(start?'':undefined)} choose={v=>change({model:v||undefined,effort:fitting(list.find(m=>m.value===v),effort)})}/>
    {note&&<p>{note}</p>}
    <h3>Effort</h3>
    <Segments name="Effort" of={[...own,...efforts.map(e=>[e,effortName(e)] as [string,string])]} value={effort||(start?'':undefined)} choose={v=>change({model,effort:v||undefined})}/>
  </div>;
}
