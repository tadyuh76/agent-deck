// Reads a chat's terminal screen: whether the agent is working, the question
// or menu waiting for an answer, a draft or suggested reply in the input box,
// and the screen itself as coloured text.

const ESC=/\x1b(?:\[([0-9;:?]*)([ -/]*[@-~])|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

function applyStyle(style,params){
  const list=(params||'0').split(/[;:]/).map(n=>n===''?0:Number(n));
  for(let i=0;i<list.length;i++){
    const n=list[i];
    if(n===0){style.fg=style.bg=null;style.bold=style.dim=style.italic=style.underline=style.inverse=false;}
    else if(n===1)style.bold=true;else if(n===2)style.dim=true;else if(n===3)style.italic=true;else if(n===4)style.underline=true;else if(n===7)style.inverse=true;
    else if(n===22)style.bold=style.dim=false;else if(n===23)style.italic=false;else if(n===24)style.underline=false;else if(n===27)style.inverse=false;
    else if(n>=30&&n<=37)style.fg=n-30;else if(n>=90&&n<=97)style.fg=n-82;else if(n===39)style.fg=null;
    else if(n>=40&&n<=47)style.bg=n-40;else if(n>=100&&n<=107)style.bg=n-92;else if(n===49)style.bg=null;
    else if(n===38||n===48){
      const key=n===38?'fg':'bg';
      if(list[i+1]===5){style[key]=list[i+2];i+=2;}
      else if(list[i+1]===2){style[key]='#'+list.slice(i+2,i+5).map(v=>Math.max(0,Math.min(255,v||0)).toString(16).padStart(2,'0')).join('');i+=4;}
    }
  }
}
// The screen as lines of runs: [{text, fg, bg, bold, dim, …}]. Styles carry over line ends.
function runs(raw){
  const style={fg:null,bg:null,bold:false,dim:false,italic:false,underline:false,inverse:false},lines=[];
  for(const line of raw.replace(/\n$/,'').split('\n')){
    const out=[];let at=0,m;ESC.lastIndex=0;
    const push=text=>{if(text)out.push({text,...style});};
    while((m=ESC.exec(line))){push(line.slice(at,m.index));at=ESC.lastIndex;if(m[2]==='m')applyStyle(style,m[1]);}
    push(line.slice(at));lines.push(out);
  }
  return lines;
}
const plain=line=>line.map(r=>r.text).join('');
// Grey text: descriptions, hints and suggested replies.
function muted(run){
  if(run.dim)return true;
  if(typeof run.fg==='number')return run.fg===8||(run.fg>=236&&run.fg<=250);
  if(typeof run.fg==='string'){const [r,g,b]=[1,3,5].map(i=>parseInt(run.fg.slice(i,i+2),16));return Math.max(r,g,b)-Math.min(r,g,b)<28&&Math.max(r,g,b)<186&&Math.max(r,g,b)>60;}
  return false;
}

const RULE=/^\s*[─━▔]{8,}/;
const HINT=/\b(enter|return)\b[^.]{0,14}\b(confirm|select|save|choose|submit|continue)\b|\besc\b[^.]{0,6}\b(cancel|exit|back|dismiss|close)\b|\bspace to toggle\b/i;
const PLACEHOLDER=/^(Try "|Press up to edit|Ask Codex|Type your|Message )/;
const TYPED=/^(type something|type here|tell claude what|tell codex what)/i;

// The input box: the last pair of rules around a line starting with the prompt mark.
function composer(lines,text){
  let bottom=-1;
  for(let i=text.length-1;i>=0;i--){
    if(!RULE.test(text[i]))continue;
    if(bottom<0){bottom=i;continue;}
    const first=text[i+1]||'';
    if(!/^\s?[❯›»!>]/.test(first)||bottom-i<2)return null;
    const body=[],shown=[];
    for(let n=i+1;n<bottom;n++){
      let skip=n===i+1;
      for(const run of lines[n]){
        let t=run.text;
        if(skip){const m=t.match(/^\s*[❯›»!>]?\s?/);t=t.slice(m[0].length);if(/[❯›»!>]/.test(m[0])||t)skip=false;}
        if(t){body.push({...run,text:t});shown.push(t);}
      }
      if(n<bottom-1)shown.push('\n');
    }
    const typed=shown.join('').split('\n').map(l=>l.replace(/^\s{2}/,'').trimEnd()).join('\n').trim(),grey=body.filter(r=>r.text.trim()).every(r=>muted(r)||r.inverse);
    return {top:i,bottom,draft:typed&&!grey?typed:'',suggestion:typed&&grey&&!PLACEHOLDER.test(typed)&&!typed.includes('\n')?typed:''};
  }
  return null;
}

const OPTION=/^(\s*)([❯›]\s{0,6})?(\d{1,2}\.\s+|[▸▾]\s+)?(\[[ ✔✓x]\]\s+)?(\S.*)$/;
// The menu around the line holding the cursor, if that is what it is.
function menu(lines,text,from,to){
  let cursor=-1;
  for(let i=to-1;i>=from;i--)if(/^\s*[❯›]\s+\S/.test(text[i])){cursor=i;break;}
  if(cursor<0)return null;
  let hint=-1;for(let i=cursor+1;i<to;i++)if(HINT.test(text[i])){hint=i;break;}
  if(hint<0)return null;
  const mark=text[cursor].search(/[❯›]/),after=text[cursor].slice(mark+1),column=mark+1+after.search(/\S/),numbered=/^\d{1,2}\.\s/.test(after.trimStart());
  const indent=i=>text[i].search(/\S/);
  // Numbered rows share a column; "Next" and "Submit" below them sit further in.
  let start=null;
  for(let i=hint-1;i>=from;i--){const m=text[i].match(/^(\s*)(?:[❯›]\s{0,6})?(\d{1,2})\.\s+\S/);if(m){start=text[i].search(/\d/);break;}}
  const col=numbered?column:start!==null&&column>start?start:column,isNumbered=numbered||col!==column;
  const isRow=i=>{
    const t=text[i];if(!t.trim())return false;
    const body=t.replace(/^(\s*)[❯›]/,'$1 ');
    if(isNumbered)return (body.search(/\S/)===col&&/^\s*(\d{1,2}\.|[▸▾])\s+\S/.test(body))||/^\s+(Next|Submit)\s*$/.test(body);
    return body.search(/\S/)===col;
  };
  let first=cursor,last=cursor;
  for(let i=cursor-1;i>=from;i--){
    if(!text[i].trim()){if(!isNumbered||!text.slice(from,i).some((_,n)=>isRow(from+n)&&/\d\./.test(text[from+n])))break;continue;}
    if(isRow(i)){first=i;if(isNumbered&&/^\s*[❯›]?\s*1\.\s/.test(text[i]))break;continue;}
    if(indent(i)<=col)break;
  }
  for(let i=cursor+1;i<hint;i++){
    if(!text[i].trim()){if(isNumbered&&text.slice(i+1,hint).some((_,n)=>isRow(i+1+n)))continue;break;}
    if(isRow(i))last=i;else if(indent(i)<=col)break;else last=i;
  }
  const options=[];
  for(let i=first;i<=last;i++){
    if(!text[i].trim())continue;
    if(isRow(i)){
      const m=text[i].match(OPTION),offset=text[i].length-m[5].length;
      options.push({number:m[3]?.match(/\d+/)?.[0]||'',checked:m[4]?/[✔✓x]/.test(m[4]):undefined,current:i===cursor,label:[],about:[],bare:m[5]});
      collect(options.at(-1),lines[i],offset);
    }else if(options.length)collect(options.at(-1),lines[i],0);
  }
  if(options.length<1)return null;
  return {first,last,hint,options:options.map(finish)};
}
// Sorts a line's text into an option's name (normal text) and its description (grey).
function collect(option,line,offset){
  let at=0;const label=[],about=[];
  for(const run of line){
    const from=Math.max(0,offset-at);at+=run.text.length;
    const t=run.text.slice(from);if(!t)continue;
    (muted(run)?about:label).push(t);
  }
  const a=label.join('').trim(),b=about.join('').trim();
  if(a)option.label.push(a);if(b)option.about.push(b);
}
function finish(option){
  let label=option.label.join(' ').replace(/^[▸▾]\s*/,'').replace(/^\[[ ✔✓x]\]\s*/,'').trim(),about=option.about.join(' ').replace(/^[·•]\s*/,'').replace(/\s+/g,' ').trim();
  if(!label){label=about;about='';}
  // Two columns in one colour: "Name    What it does".
  const split=label.match(/^(.+?)\s{2,}(\S.*)$/);
  if(split){label=split[1];about=[split[2],about].filter(Boolean).join(' ');}
  label=label.replace(/\s+/g,' ').replace(/ shift\+tab to approve with this feedback$/,'');
  return {label:label.replace(/\s*\((y|p|n|esc|shift\+tab)\)$/,''),about,number:option.number,current:option.current,...(option.checked!==undefined?{checked:option.checked}:{}),...(TYPED.test(label)?{typed:true}:{})};
}
// What stands above a menu: the question, a warning, and the rest as shown.
function heading(lines,text,first,from){
  let end=first-1;while(end>=from&&!text[end].trim())end--;
  let top=end+1,blank=0;
  for(let i=end;i>=from;i--){
    if(/^[─━▔]{8,}/.test(text[i])||/^\s?[•⏺]\s/.test(text[i])||/^\s?[❯›]\s/.test(text[i]))break;
    blank=text[i].trim()?0:blank+1;if(blank>1)break;
    top=i;
  }
  const rows=[];let section=0;
  for(let i=top;i<=end;i++){
    const line=text[i].replace(/^(\s*)│/,'$1 ').replace(/\s+[↑↓]$/,'');
    if(/^\s*[╌┄─━▔-]{6,}\s*$/.test(line)){if(/[╌┄]{6,}/.test(line))section=rows.length+1;rows.push('');continue;}
    if(/^\s+Ask\s+\S.*\bSubmit\s*$/.test(line))continue;
    rows.push(line);
  }
  const pad=Math.min(...rows.filter(l=>l.trim()).map(l=>l.search(/\S/)),99),parts=rows.map(l=>l.slice(pad).trimEnd()).join('\n').replace(/^\n+|\n+$/g,'').replace(/\n{3,}/g,'\n\n').split('\n\n').filter(Boolean);
  // The question ends with a question mark; a menu without one goes by its title.
  let at=parts.findLastIndex(p=>/\?\s*$/.test(p)&&p.split('\n').length<4&&!/^Reason:/.test(p)),question;
  if(at<0){at=0;const [title,...rest]=(parts[0]||'').split('\n');question=title;if(rest.length)parts.splice(1,0,rest.join('\n'));}else question=parts[at];
  parts.splice(at,1);
  // What a permission prompt says under the command is why it asks.
  const reason=section?rows.slice(section).join(' ').replace(/\s+/g,' ').trim():'',warning=reason&&reason.endsWith(question.replace(/\s+/g,' ').trim())&&!/^ready to code/i.test(parts[0]||'')?reason.slice(0,-question.replace(/\s+/g,' ').trim().length).trim():'';
  if(warning)parts.pop();
  return {question:question.replace(/\s+/g,' ').trim(),body:parts.join('\n\n'),...(warning?{warning}:{})};
}

const SPIN=/^\s{0,2}[·✢✳✶✻✽∗*+•◦]\s+(\S.*?…|Working)\s*(?:\((.*)\))?/;
function read(raw){
  const lines=runs(raw),text=lines.map(l=>plain(l).replace(/\u00a0/g,' ').trimEnd());
  let end=text.length;while(end&&!text[end-1].trim())end--;
  const box=composer(lines,text);
  const footer=box?text.slice(box.bottom+1,end).join('\n'):text.slice(Math.max(0,end-4),end).join('\n');
  // A menu takes the place of the input box; one shown above it is only an offer.
  const menuTo=box?box.top:end,found=menu(lines,text,Math.max(0,menuTo-(box?14:text.length)),menuTo);
  const dialog=found&&(!box||/type to continue/i.test(text[found.hint]))?(()=>{
    const {question,body,warning}=heading(lines,text,found.first,0),cut=text.slice(found.last+1,found.hint+2).join(' ').match(/↑ (\d+) more/);
    const steps=text.slice(0,found.first).findLast?.(l=>/^\s+Ask\s+\S.*\bSubmit\s*$/.test(l));
    const review=steps&&/^submit answers/i.test(found.options[0].label);
    // How hard the model thinks, set with the arrow keys in Claude's model menu.
    const effort=text.slice(found.last+1,found.hint+1).join('\n').match(/^\s*[○◐●◉◈]\s+(\w+) effort\b/m)?.[1].toLowerCase();
    return {...(effort?{effort}:{}),question:review?'Send these answers?':question,body:review?[question,body].filter(Boolean).join('\n').trim():steps?'':body,...(warning?{warning}:{}),options:found.options,multiple:found.options.some(o=>o.checked!==undefined),...(steps?{ask:true}:{}),...(cut?{hidden:Number(cut[1])}:{}),...(box?{offer:true}:{})};
  })():null;
  let working=/esc to interrupt/i.test(footer),activity='';
  for(let i=(box?box.top:end)-1,n=0;i>=0&&n<14;i--,n++){
    const m=text[i].match(SPIN);if(!m)continue;
    if(/…$/.test(m[1])||/esc to interrupt/.test(m[2]||'')){working=true;activity=m[1].replace(/…$/,'');const time=(m[2]||'').match(/\b(?:\d+h )?(?:\d+m )?\d+s\b/);if(time)activity+=' '+time[0];}
    break;
  }
  if(dialog&&!dialog.offer)working=false;
  const status=footer.match(/^\s*([A-Z][\w.-]*(?: [\w.-]+){0,3}) \|(.*)$/m),codex=footer.match(/^\s*(GPT-[\w.]+(?: [A-Z]\w+)?)(?: (\w+))? · /mi);
  return {
    working,activity,dialog,
    ready:Boolean(box),draft:box?.draft||'',suggestion:working||dialog?'':box?.suggestion||'',
    model:status?.[1]||codex?.[1]||'',// Claude names it only at the top of a chat; later on it is in the conversation.
    effort:codex?.[2]?.toLowerCase()||text.slice(0,8).join('\n').match(/ with (\w+) effort\b/)?.[1].toLowerCase()||'',context:Number(status?.[2].match(/Context ([\d.]+)%/)?.[1]||0),
    mode:footer.match(/(plan|manual|auto) mode on|(accept edits) on|(bypass) permissions on/i)?.slice(1).find(Boolean)?.toLowerCase()||'',
  };
}
// The same question on screen as when it was sent to the phone.
const mark=dialog=>dialog?require('crypto').createHash('sha1').update(JSON.stringify([dialog.question,dialog.body,dialog.options.map(o=>[o.label,o.checked])])).digest('hex').slice(0,16):'';
// The screen as the phone draws it, without the empty lines at its end.
function plainRuns(raw){
  const lines=runs(raw).map(l=>l.map(r=>[r.text,r.fg,r.bg,(r.bold?1:0)|(r.dim?2:0)|(r.italic?4:0)|(r.underline?8:0)|(r.inverse?16:0)]));
  while(lines.length&&!lines.at(-1).some(r=>r[0].trim()||r[2]!=null||r[3]&16))lines.pop();
  return lines;
}
module.exports={read,runs,plainRuns,mark};
