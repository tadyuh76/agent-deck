// The models a chat can use and how hard each can think, as the phone offers them.
const fs=require('fs'),path=require('path'),{kinds,effortNames}=require(path.dirname(__dirname)+'/models');
const EFFORTS=['low','medium','high','xhigh','max','ultra'];
const lists=new Map();
// Models Claude gave this account beyond the ones everyone has, such as Mythos.
function extra(account){
  if(account.provider!=='claude')return [];
  try{return JSON.parse(fs.readFileSync(account.home+'/.claude.json','utf8')).additionalModelOptionsCache.filter(o=>/^claude-|^[a-z]+$/.test(o.value)).map(o=>({value:o.value,label:String(o.label||o.value).replace(/^Claude /,''),efforts:EFFORTS.slice(0,4)}));}catch{return [];}
}
async function offered(account){
  const kind=kinds[account?.provider];if(!kind)return [];
  const key=account.slot,old=lists.get(key);
  if(old&&Date.now()-old.at<(account.provider==='claude'?60000:6*3600000))return old.value;
  const value=kind.models([account]).then(list=>[...extra(account).filter(m=>!list.some(o=>o.value===m.value)),...list].map(m=>({value:m.value,name:m.label,label:m.label.replace(/^GPT-/,'').replace(/-/g,' '),
    // Claude Code lets a single chat go one step further than what it keeps for all of them.
    efforts:EFFORTS.filter(e=>m.efforts.includes(e)||(e==='max'&&account.provider==='claude'))})));
  lists.set(key,{at:Date.now(),value});
  const done=await value.catch(()=>[]);if(!done.length&&lists.get(key)?.value===value)lists.delete(key);
  return done;
}
const bare=name=>String(name||'').toLowerCase().replace(/\((current|default|recommended)\)|[^a-z0-9]/g,'');
// Whether a name on screen ("Opus 5.6 ✔", "GPT-6.2 Sol (current)") is this model.
const is=(model,shown)=>model.name===model.label?bare(shown).startsWith(bare(model.name)):bare(shown)===bare(model.name);
module.exports={offered,is,EFFORTS,effortNames};
