// Accounts and how much room each has left.
import {useEffect,useState} from 'preact/hooks';
import {Icon,Logo,Spin,failed,until} from './parts';
import {call} from './net';
let last:any=null;
export function useAccounts(fresh=false){
  const [value,set]=useState<any>(last);
  useEffect(()=>{let on=true;const load=(q='')=>call('accounts'+q).then(v=>{last=v;if(on)set(v);},failed);void load(fresh?'?fresh':'');const timer=setInterval(()=>load(),fresh?5000:30000);return()=>{on=false;clearInterval(timer);};},[]);
  return [value,set] as const;
}
export const Bar=({left}:{left:number})=><i class={'room'+(left<=5?' out':left<=25?' low':'')} style={{'--v':left+'%'} as any}/>;
const off=(a:any)=>a.status==='signed-out'||a.status==='mismatch',usable=(a:any)=>!off(a)&&(a.room===null||a.room>0);
export function AccountList({provider,without,busy,chosen,choose}:{provider?:string,without?:string,busy?:string,chosen?:string,choose:(slot:string)=>void}){
  const [value]=useAccounts();if(!value)return <div class="wait"><Spin/></div>;
  const list=value.accounts.filter((a:any)=>a.slot!==without&&(!provider||a.provider===provider)),kinds=[...new Set(list.map((a:any)=>a.provider))] as string[];
  return <>{kinds.map(k=>{const mine=list.filter((a:any)=>a.provider===k).sort((a:any,b:any)=>Number(off(a))-Number(off(b))||Number(b.best)-Number(a.best)||(b.room??50)-(a.room??50));return <section class="accounts">
    <h3>{provider?<span class="grow">Account</span>:<><Logo of={k} size={15}/><span class="grow">{mine[0].kind}</span></>}<span>Left</span></h3>
    {mine.map((a:any)=>{const tight=a.windows.length?a.windows.reduce((m:any,w:any)=>w.left<m.left?w:m):null;return <button class={'row account'+(chosen===a.slot?' chosen':'')+(usable(a)?'':' spent')} disabled={Boolean(busy)||off(a)} onClick={()=>choose(a.slot)}>
      <i class="dot" style={{background:a.color}}/><span class="grow">{a.name}</span>
      {busy===a.slot?<Spin/>:chosen===a.slot?<Icon name="check" size={18}/>:null}
      {off(a)&&<span class="left">{a.status==='mismatch'?'Another account is signed in':'Signed out'}</span>}
      {tight&&!off(a)&&<span class="left">{usable(a)?tight.left+'%':tight.reset?'in '+until(tight.reset):'0%'}<Bar left={tight.left}/></span>}
    </button>;})}
  </section>;})}</>;
}
