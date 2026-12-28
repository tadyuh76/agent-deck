// Reads a chat's saved conversation as it grows, from the end backwards: some
// are over a gigabyte. Claude Code and Codex keep different records; both
// come out as the same items: user, assistant, tool and note.
const fs=require('fs'),path=require('path'),os=require('os');
const home=os.homedir(),CHUNK=1<<20,PAGE_BYTES=48<<20;
const clip=(text,n)=>text.length>n?text.slice(0,n)+'…':text;
const base=file=>path.basename(String(file||''));
const oneLine=text=>String(text||'').replace(/\s+/g,' ').trim();

// What a person typed, without the wrappers the tools add.
function typed(text){
  return text.replace(/<pasted_content id="[^"]*">\n?/g,'').replace(/\n?<\/pasted_content(?: id="[^"]*")?>/g,'\n').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g,'').replace(/\[Image #\d+\]\s?/g,'').replace(/\n{3,}/g,'\n\n').trim();
}
const tag=(text,name)=>text.match(new RegExp('<'+name+'>([\\s\\S]*?)</'+name+'>'))?.[1]?.trim()||'';

function claudeTool(name,input={}){
  const lines=text=>String(text||'').split('\n').length;
  switch(name){
    case 'Bash':return {icon:'terminal',title:oneLine(input.description)||clip(oneLine(input.command),90),detail:clip(input.command||'',6000)};
    case 'Read':return {icon:'file',title:'Read '+base(input.file_path),detail:input.file_path};
    case 'Write':return {icon:'edit',title:'Wrote '+base(input.file_path),detail:input.file_path,added:lines(input.content)};
    case 'Edit':case 'MultiEdit':{
      const edits=input.edits||[input];
      return {icon:'edit',title:'Edited '+base(input.file_path),detail:input.file_path,added:edits.reduce((n,e)=>n+(e.new_string?lines(e.new_string):0),0),removed:edits.reduce((n,e)=>n+(e.old_string?lines(e.old_string):0),0)};
    }
    case 'NotebookEdit':return {icon:'edit',title:'Edited '+base(input.notebook_path),detail:input.notebook_path};
    case 'Glob':case 'Grep':return {icon:'search',title:'Searched '+clip(oneLine(input.pattern),70),detail:[input.pattern,input.path].filter(Boolean).join('\n')};
    case 'WebSearch':return {icon:'search',title:'Searched '+clip(oneLine(input.query),80),detail:input.query};
    case 'WebFetch':return {icon:'globe',title:'Opened '+clip(oneLine(input.url).replace(/^https?:\/\/(www\.)?/,''),70),detail:input.url};
    case 'Agent':case 'Task':return {icon:'agent',title:oneLine(input.description)||'Agent',detail:clip(input.prompt||'',6000)};
    case 'SendMessage':return {icon:'agent',title:'Messaged '+(input.to||'agent'),detail:clip(String(input.message||input.summary||''),4000)};
    case 'Workflow':return {icon:'agent',title:'Workflow '+(input.name||input.script?.match(/name:\s*['"]([^'"]+)/)?.[1]||''),detail:''};
    case 'Skill':return {icon:'tool',title:'Skill '+(input.skill||''),detail:input.args||''};
    case 'ToolSearch':return {icon:'tool',title:'Loaded tools',detail:input.query||''};
    case 'TodoWrite':return {icon:'tool',title:'Updated the plan',detail:(input.todos||[]).map(t=>(t.status==='completed'?'✓ ':t.status==='in_progress'?'› ':'  ')+t.content).join('\n')};
    case 'AskUserQuestion':return {icon:'question',title:clip(oneLine(input.questions?.[0]?.question),90)||'Question',detail:(input.questions||[]).map(q=>q.question).join('\n')};
    case 'ExitPlanMode':return {icon:'plan',title:'Plan',plan:clip(input.plan||'',30000),planFile:input.planFilePath};
    default:{
      const mcp=name.match(/^mcp__(.+?)__(.+)$/),text=Object.entries(input).map(([k,v])=>k+': '+(typeof v==='string'?v:JSON.stringify(v))).join('\n');
      return {icon:'tool',title:mcp?mcp[1].replace(/^plugin_|^claude_ai_/,'').replace(/[_-]+/g,' ')+', '+mcp[2].replace(/_/g,' '):name,detail:clip(text,4000)};
    }
  }
}
function resultText(content){
  if(typeof content==='string')return content;
  return (content||[]).map(p=>p.type==='text'?p.text:'').filter(Boolean).join('\n');
}

// What /model and /effort say when they are done → a short note, and the effort from then on.
function chosen(said){
  const model=said.match(/^Set model to `?([^`]+?)`?(?= and saved| for this session| with|$)/)?.[1],effort=(said.match(/ with `?(\w+)`? effort/)||said.match(/^Set effort level to (\w+)/))?.[1].toLowerCase()||'';
  return model||effort?{effort,text:model?'Now on '+model+(effort?', '+effort+' effort':''):'Now at '+effort+' effort'}:null;
}
// One Claude Code row → {items, results, queue, effort}.
function claudeRow(row,where){
  const at=Date.parse(row.timestamp)||0,out={items:[],results:[]};
  if(row.isSidechain)return out;
  if(row.type==='assistant'){
    const blocks=row.message?.content;if(!Array.isArray(blocks))return out;
    if(row.effort)out.effort=row.effort;
    blocks.forEach((b,n)=>{
      const id=row.uuid+(n?':'+n:'');
      if(b.type==='text'&&b.text?.trim()){
        if(row.isApiErrorMessage)out.items.push({id,kind:'note',tone:'error',text:clip(oneLine(b.text),600),at});
        else out.items.push({id,kind:'assistant',text:clip(b.text,80000),at});
      }else if(b.type==='tool_use'){
        const tool=claudeTool(b.name,b.input);
        out.items.push({id,kind:'tool',call:b.id,name:b.name,...tool,at,where,...(b.name==='AskUserQuestion'?{questions:b.input?.questions}:{})});
      }
    });
    return out;
  }
  if(row.type==='user'){
    const content=row.message?.content,blocks=typeof content==='string'?[{type:'text',text:content}]:content||[];
    for(const b of blocks)if(b.type==='tool_result'){
      const images=Array.isArray(b.content)?b.content.filter(p=>p.type==='image').length:0;
      const answers=row.toolUseResult?.answers,plan=row.toolUseResult?.plan;
      out.results.push({call:b.tool_use_id,ok:!b.is_error,where,images,size:resultText(b.content).length,...(answers&&typeof answers==='object'?{answers:Object.entries(answers).map(([q,a])=>({question:q,answer:Array.isArray(a)?a.join(', '):String(a)}))}:{}),...(typeof plan==='string'&&plan?{plan:clip(plan,30000)}:{})});
    }
    if(row.isCompactSummary)return out;
    const text=blocks.filter(b=>b.type==='text').map(b=>b.text).join('\n'),images=blocks.filter(b=>b.type==='image').length;
    if(/^\[Request interrupted by user/.test(text)){out.items.push({id:row.uuid,kind:'note',text:'Stopped',at});return out;}
    if(row.isMeta)return out;
    if(/^\s*<task-notification>/.test(text)){const s=tag(text,'summary');if(s)out.items.push({id:row.uuid,kind:'note',text:clip(oneLine(s),200),at});return out;}
    if(/<command-name>/.test(text)){
      const name=tag(text,'command-name'),args=tag(text,'command-args');
      // What came of these says it all.
      if(/^\/(model|effort)$/.test(name))return out;
      out.items.push({id:row.uuid,kind:'user',text:(name+' '+args).trim(),command:true,at,parent:row.parentUuid});return out;
    }
    if(/^\s*<(local-command-stdout|local-command-stderr)>/.test(text)){
      const said=oneLine((tag(text,'local-command-stdout')||tag(text,'local-command-stderr')).replace(/\x1b\[[0-9;]*m/g,''));
      const set=chosen(said);if(set){out.effort=set.effort;out.items.push({id:row.uuid,kind:'note',text:set.text,at});return out;}
      if(/^(Kept model as|Cancelled$)/.test(said))return out;
      if(said)out.items.push({id:row.uuid,kind:'note',text:clip(said,300),at});return out;
    }
    if(/^\s*<bash-input>/.test(text)){out.items.push({id:row.uuid,kind:'user',text:'! '+tag(text,'bash-input'),command:true,at,parent:row.parentUuid});return out;}
    if(/^\s*<(bash-stdout|bash-stderr|local-command-caveat)/.test(text)||(row.origin?.kind&&row.origin.kind!=='human'))return out;
    const said=typed(text);
    if(said||images)out.items.push({id:row.uuid,kind:'user',text:clip(said,40000),at,where,images,parent:row.parentUuid});
    return out;
  }
  if(row.type==='attachment'){
    const a=row.attachment||{};
    if(a.type==='queued_command'&&a.commandMode==='prompt'&&(!a.origin?.kind||a.origin.kind==='human')){
      const text=typeof a.prompt==='string'?a.prompt:(a.prompt||[]).filter(b=>b.type==='text').map(b=>b.text).join('\n');
      if(!/^\s*</.test(text)||/^\s*<pasted_content/.test(text))out.items.push({id:row.uuid,kind:'user',text:clip(typed(text),40000),at});
    }
    return out;
  }
  if(row.type==='queue-operation'){out.queue={op:row.operation,text:typeof row.content==='string'?row.content:''};return out;}
  if(row.type==='system'){
    if(row.subtype==='compact_boundary')out.items.push({id:row.uuid,kind:'note',text:'Earlier messages summarized',at});
    else if(row.subtype==='model_refusal_fallback')out.items.push({id:row.uuid,kind:'note',text:clip(oneLine(row.content).replace(/ You can learn more:.*$/,''),300),at});
    else if(row.subtype==='api_error')out.items.push({id:row.uuid,kind:'note',tone:'error',text:clip(oneLine(row.content||row.error?.message||'Connection problem, trying again'),300),at});
  }
  return out;
}

const fromUrl=value=>{const s=String(value||'');try{return s.startsWith('file://')?decodeURIComponent(new URL(s).pathname):s;}catch{return s;}};
const pictures=item=>(item?.content||[]).filter(c=>c.type==='local_image'&&/\.(png|jpe?g|gif|webp)$/i.test(c.path||'')&&fs.existsSync(c.path)).map(c=>c.path);
// One Codex row → the same.
function codexRow(row,where){
  const at=Date.parse(row.timestamp)||0,out={items:[],results:[]},p=row.payload||{};
  if(row.type!=='event_msg')return out;
  const id='c'+(row.ordinal??where.join('-'));
  if(p.type==='turn_aborted'){out.items.push({id,kind:'note',text:'Stopped',at});return out;}
  if(p.type==='task_complete'){if(p.error)out.items.push({id,kind:'note',tone:'error',text:clip(oneLine(p.error.message),400),at});return out;}
  if(p.type==='user_message'){out.items.push({id,kind:'user',text:clip(typed(p.message||''),40000),at});return out;}
  if(p.type==='agent_message'){out.items.push({id,kind:'assistant',text:clip(p.message||'',80000),at});return out;}
  if(p.type!=='item_completed')return out;
  const item=p.item||{},text=(item.content||[]).map(c=>c.text||'').join('\n'),tool=(icon,title,detail,more={})=>out.items.push({id,kind:'tool',call:id,icon,title,detail,at,where,done:true,ok:item.status!=='failed',...more});
  switch(item.type){
    case 'UserMessage':{const said=typed(text),shown=pictures(item);if(said||(item.content||[]).some(c=>/image/i.test(c.type||'')))out.items.push({id,kind:'user',text:clip(said,40000),at,where,images:shown.length});break;}
    case 'AgentMessage':if(text.trim())out.items.push({id,kind:'assistant',text:clip(text,80000),at});break;
    case 'CommandExecution':{const c=item.command||[],command=Array.isArray(c)?(c[1]==='-lc'||c[1]==='-c'?c[2]:c.join(' ')):String(c);tool('terminal',clip(oneLine(command),90),clip(command,6000),{size:(item.aggregated_output||'').length,ok:item.status!=='failed'&&!(item.exit_code>0)});break;}
    case 'FileChange':{
      const files=Object.entries(item.changes||{});let added=0,removed=0;
      for(const [,c] of files){for(const l of String(c.unified_diff||'').split('\n')){if(/^\+(?!\+\+)/.test(l))added++;else if(/^-(?!--)/.test(l))removed++;}if(c.type==='add')added+=String(c.content||'').split('\n').length;}
      tool('edit','Edited '+(files.length===1?base(files[0][0]):files.length+' files'),files.map(([f])=>f).join('\n'),{added,removed,size:1});break;
    }
    case 'Extension':tool(/search/.test(item.kind||'')?'search':'globe',item.action?.type==='openPage'?'Opened '+clip(oneLine(item.query).replace(/^https?:\/\/(www\.)?/,''),70):'Searched '+clip(oneLine(item.query),80),item.query||'');break;
    case 'ImageView':tool('image','Looked at '+base(fromUrl(item.path)),fromUrl(item.path),{file:fromUrl(item.path)});break;
    case 'McpToolCall':tool('tool',[item.appName||item.server,(item.actionName||item.tool||'').replace(/[_.]/g,' ')].filter(Boolean).join(', '),clip(JSON.stringify(item.arguments||{},null,1),4000),{size:1});break;
    case 'SubAgentActivity':tool('agent',(item.kind==='started'?'Started ':'')+'agent '+base(item.agent_path),item.agent_path||'');break;
    case 'ContextCompaction':out.items.push({id,kind:'note',text:'Earlier messages summarized',at});break;
    case 'Plan':if(text.trim()||item.text)out.items.push({id,kind:'tool',call:id,icon:'plan',title:'Plan',plan:text||item.text,at,done:true,ok:true});break;
  }
  return out;
}
const SKIP=/^\{"type":"(api-request|file-history|mode|permission-mode|session-owner|atis|tools-used|call-started|last-prompt|ai-title|custom-title)/;
const CODEX_KEEP=/"type":"event_msg","payload":\{"type":"(item_completed|user_message|agent_message|turn_aborted|task_complete)"/;

// A row without its pictures: they are most of a long chat's file, and are read only when shown.
const PICTURE=[Buffer.from('"data":"'),Buffer.from('"base64":"')];
function slim(line){
  if(line.length<32768)return line;
  const parts=[],next=PICTURE.map(k=>line.indexOf(k));let from=0;
  for(;;){
    const k=next[0]<0?1:next[1]<0||next[0]<next[1]?0:1;if(next[k]<0)break;
    const start=next[k]+PICTURE[k].length,end=line.indexOf(34,start);if(end<0)break;
    if(end-start>1024&&line[end-1]!==92){parts.push(line.subarray(from,start));from=end;}
    for(const n of [0,1])if(next[n]>=0&&next[n]<end)next[n]=line.indexOf(PICTURE[n],end);
  }
  if(!from)return line;
  parts.push(line.subarray(from));return Buffer.concat(parts);
}
class Conversation{
  constructor(file,tool){this.file=file;this.parse=tool==='codex'?codexRow:claudeRow;this.codex=tool==='codex';this.items=[];this.byId=new Map();this.calls=new Map();this.results=new Map();this.parents=new Map();this.queued=[];this.effort=undefined;this.start=0;this.end=0;this.loaded=false;}
  row(line,offset){
    if(line.length<20)return null;
    if(this.codex){if(!CODEX_KEEP.test(line.subarray(0,260).toString('latin1')))return null;}
    else if(SKIP.test(line.subarray(0,48).toString('latin1')))return null;
    let row;try{row=JSON.parse(slim(line).toString('utf8'));}catch{return null;}
    if(!this.codex&&row.uuid)this.parents.set(row.uuid,row.parentUuid);
    return this.parse(row,[offset,line.length]);
  }
  settle(item){
    this.byId.set(item.id,item);
    if(item.kind==='tool'){this.calls.set(item.call,item);const r=this.results.get(item.call);if(r)Object.assign(item,r);}
  }
  result(r){const {call,where,...rest}=r,value={...rest,done:true,output:where};this.results.set(call,value);const item=this.calls.get(call);if(item){Object.assign(item,value);return item;}return null;}
  // Reads back from the start of what is loaded until `want` more items are found.
  older(want=60){
    let fd;const found=[];
    try{
      fd=fs.openSync(this.file,'r');
      if(!this.loaded){this.start=this.end=fs.fstatSync(fd).size;this.loaded=true;this.tail=Buffer.alloc(0);}
      let carry=Buffer.alloc(0),pos=this.start,read=0,visible=0,first=true;
      while(pos>0&&visible<want&&read<PAGE_BYTES){
        const size=Math.min(CHUNK,pos),buffer=Buffer.alloc(size);fs.readSync(fd,buffer,0,size,pos-size);pos-=size;read+=size;
        let block=carry.length?Buffer.concat([buffer,carry]):buffer,end=block.length;
        // The last piece of the file may be a line still being written.
        if(first&&this.start===this.end){const cut=block.lastIndexOf(10)+1;this.tail=Buffer.from(block.subarray(cut));end=cut;first=false;}
        const rows=[];
        for(let stop=end;stop>0;){
          const from=block.lastIndexOf(10,stop-2)+1;
          if(from===0&&pos>0)break;
          const line=block.subarray(from,block[stop-1]===10?stop-1:stop);
          rows.push([this.row(line,pos+from),pos+from]);
          stop=from;end=from;if(from===0)break;
        }
        for(const [out] of rows){
          if(!out)continue;
          this.effort??=out.effort;
          for(const r of out.results)this.result(r);
          for(const item of out.items.slice().reverse()){this.settle(item);found.push(item);if(item.kind!=='tool')visible+=1;else visible+=0.25;}
          // Notes about waiting messages only matter while they are new.
        }
        carry=Buffer.from(block.subarray(0,end));this.start=pos+end;
        if(end===0)carry=Buffer.alloc(0);
      }
      if(pos===0&&carry.length){const out=this.row(carry,0);if(out)for(const item of out.items){this.settle(item);found.push(item);}this.start=0;}
    }catch(error){if(error.code!=='ENOENT')throw error;}finally{if(fd!==undefined)fs.closeSync(fd);}
    found.reverse();this.items.unshift(...found);
    return found;
  }
  get more(){return this.start>0;}
  forget(){this.items=[];this.queued=[];for(const m of [this.byId,this.calls,this.results,this.parents])m.clear();}
  // What was written since the last look: new and changed items, and whether earlier ones went away.
  newer(){
    let size;try{size=fs.statSync(this.file).size;}catch{return null;}
    if(!this.loaded){this.older();return {items:this.items,reset:true};}
    if(size<this.end){Object.assign(this,new Conversation(this.file,this.codex?'codex':'claude'));this.older();return {items:this.items,reset:true};}
    if(size===this.end)return null;
    const changed=new Map();let reset=false,queue=false;
    const fd=fs.openSync(this.file,'r');
    try{
      while(this.end<size){
        const n=Math.min(8*CHUNK,size-this.end),buffer=Buffer.alloc(n);fs.readSync(fd,buffer,0,n,this.end);
        const block=this.tail.length?Buffer.concat([this.tail,buffer]):buffer,offset=this.end-this.tail.length;this.end+=n;
        let from=0;
        for(let nl;(nl=block.indexOf(10,from))>=0;from=nl+1){
          const out=this.row(block.subarray(from,nl),offset+from);if(!out)continue;
          if(out.effort!==undefined)this.effort=out.effort;
          for(const r of out.results){const item=this.result(r);if(item)changed.set(item.id,item);}
          for(const item of out.items){
            if(this.byId.has(item.id))continue;
            if(item.kind==='user'&&item.parent&&this.rewind(item.parent))reset=true;
            this.settle(item);this.items.push(item);changed.set(item.id,item);
            if(item.kind==='user'){const i=this.queued.findIndex(q=>oneLine(typed(q))===oneLine(item.text));if(i>=0){this.queued.splice(i,1);queue=true;}}
          }
          if(out.queue){this.queue(out.queue);queue=true;}
        }
        this.tail=Buffer.from(block.subarray(from));
      }
    }finally{fs.closeSync(fd);}
    if(this.items.length>1500){this.items.splice(0,this.items.length-800);}
    return {items:reset?this.items:[...changed.values()],reset,queue};
  }
  queue({op,text}){
    if(op==='enqueue'){if(text&&!/^\s*<task-notification/.test(text))this.queued.push(text);}
    else if(op==='popAll')this.queued=[];
    else if(op==='remove'){const i=this.queued.indexOf(text);if(i>=0)this.queued.splice(i,1);}
    else if(op==='dequeue')this.queued.shift();
  }
  // A message sent after going back to an earlier point replaces what came after that point.
  rewind(parent){
    let id=parent;for(let n=0;id&&n<4000;n++){const at=this.items.findLastIndex(i=>i.id===id||i.id.startsWith(id+':'));if(at>=0){const gone=this.items.slice(at+1).filter(i=>i.kind==='user'||i.kind==='assistant');if(!gone.length)return false;this.items.length=at+1;return true;}id=this.parents.get(id);}
    return false;
  }
  // A row of the file again, for a step's full input, output or pictures.
  at([offset,length]){
    const fd=fs.openSync(this.file,'r');
    try{const buffer=Buffer.alloc(length);fs.readSync(fd,buffer,0,length,offset);return JSON.parse(buffer.toString('utf8'));}finally{fs.closeSync(fd);}
  }
  step(id){
    const item=this.byId.get(id);if(!item)return null;
    if(this.codex){
      const p=this.at(item.where).payload.item;
      const diff=p.changes&&Object.entries(p.changes).map(([f,c])=>f+'\n'+(c.unified_diff||c.content||'')).join('\n\n');
      return {input:item.detail||'',diff:diff?clip(diff,60000):'',output:clip(p.aggregated_output||(p.result&&resultText(p.result.content))||p.stderr||'',60000),images:0};
    }
    const input=(this.at(item.where).message.content.find(b=>b.id===item.call)||{}).input||{};
    let output='',images=0;
    if(item.output){const b=(this.at(item.output).message.content||[]).find(b=>b.tool_use_id===item.call);output=resultText(b?.content);images=item.images||0;}
    const edits=input.edits||(input.old_string!==undefined?[input]:[]),diff=edits.map(e=>[...String(e.old_string||'').split('\n').map(l=>'-'+l),...String(e.new_string||'').split('\n').map(l=>'+'+l)].join('\n')).join('\n\n');
    return {input:input.command||input.content||item.detail||'',diff:clip(diff,60000),output:clip(output,60000),images};
  }
  // The nth picture in a message or a step's result, as {type, data}.
  image(id,n){
    const item=this.byId.get(id);if(!item)return null;
    // Codex keeps where a picture was, not the picture.
    if(this.codex){
      const file=item.kind==='user'&&item.images?pictures(this.at(item.where).payload?.item)[n]:'';
      return file?{type:'image/'+path.extname(file).slice(1).toLowerCase().replace('jpg','jpeg'),data:fs.readFileSync(file)}:null;
    }
    const row=this.at(item.kind==='tool'?item.output:item.where),content=row.message.content;
    const blocks=item.kind==='tool'?(content.find(b=>b.tool_use_id===item.call)?.content||[]):content,image=blocks.filter(b=>b.type==='image')[n];
    return image?.source?.data?{type:image.source.media_type,data:Buffer.from(image.source.data,'base64')}:null;
  }
}

// The file of a Claude Code conversation: every account shares one folder.
const known=new Map();
function claudeFile(id,folder){
  if(!/^[0-9a-f-]{36}$/.test(id||''))return '';
  if(known.has(id)&&fs.existsSync(known.get(id)))return known.get(id);
  const root=home+'/.claude/projects',guess=root+'/'+String(folder||'').replace(/[^A-Za-z0-9]/g,'-')+'/'+id+'.jsonl';
  let file=fs.existsSync(guess)?guess:'';
  if(!file)try{for(const d of fs.readdirSync(root)){const f=root+'/'+d+'/'+id+'.jsonl';if(fs.existsSync(f)){file=f;break;}}}catch{}
  if(file)known.set(id,file);
  return file;
}
// The latest thing said in a conversation, for the list. Each file is followed from where it was
// last read, keeping only what the list shows.
const peeks=new Map(),isSaid=i=>i.kind==='assistant'||i.kind==='user'||i.tone==='error',isAsked=i=>i.kind==='user'&&!i.command;
function peek(file,tool){
  let info;try{info=fs.statSync(file);}catch{return null;}
  let p=peeks.get(file);
  if(p&&p.size===info.size)return p.value;
  if(p&&info.size<p.size)p=null;
  const c=p?.conv||new Conversation(file,tool);let {said,asked}=p||{};
  if(p)c.newer();else for(let n=0;n<3&&!said;n++){const got=c.older(n?40:14);said=c.items.findLast(isSaid);if(!c.more||(!got.length&&n))break;}
  said=c.items.findLast(isSaid)||said;asked=c.items.findLast(isAsked)||asked;
  c.forget();
  const value={at:said?.at||0,by:said?.kind||'',text:clip(oneLine((said?.text||'').replace(/```[\s\S]*?```/g,' ').replace(/[*_`#>|]+/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')),220),asked:clip(oneLine(asked?.text),120)};
  peeks.delete(file);peeks.set(file,{size:info.size,conv:c,said,asked,value});
  if(peeks.size>150)peeks.delete(peeks.keys().next().value);
  return value;
}
module.exports={Conversation,claudeFile,peek};
