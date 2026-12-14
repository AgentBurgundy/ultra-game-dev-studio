import {currentConcept,getDetails,keys} from './design.ts';
import {loadDraft} from './directorAction.ts';

// Positive ids belong to the native project store. Nonpositive ids only
// separate local design conversations. Zero is the original untitled chat.
const fields=['director','director-draft','chat-only','no-prose','interview','design','engine','direction','routing'];
export type Idea={id:number;label:string};

export function listIdeas(attached:number[]=[]):Idea[]{
  const ids=new Set(attached.filter(id=>id<=0));
  for(const key of Object.keys(localStorage)){
    const match=/^(?:director|director-draft|design|direction|interview|engine)-(0|-[1-9]\d*)$/.exec(key);
    if(match&&Number.isSafeInteger(Number(match[1])))ids.add(Number(match[1]));
  }
  const list:Idea[]=[];
  for(const id of ids){
    const details=getDetails(id);
    let message='';
    try{
      const chat=JSON.parse(localStorage.getItem('director-'+id)||'{}');
      const first=Array.isArray(chat.lines)?currentConcept(chat.lines).find(line=>line.who==='you'):undefined;
      if(typeof first?.text==='string')message=first.text;
    }catch{ /* a damaged transcript can still have a usable game design */ }
    const label=details.title?.trim()||details.pitch?.trim()||message.trim()||loadDraft(id).trim()||
      keys.map(k=>details[k]?.trim()).find(Boolean);
    if(!label&&!details.planning&&!localStorage.getItem('interview-'+id)&&
      !localStorage.getItem('engine-'+id)&&!attached.includes(id))continue;
    list.push({id,label:label?.replace(/\s+/g,' ').slice(0,80)||'Untitled idea'});
  }
  return list.sort((a,b)=>a.id-b.id);
}

export function moveIdea(source:number,project:number){
  if(!Number.isSafeInteger(source)||!Number.isSafeInteger(project)||source>0||project<=0)throw Error('Cannot move this design into the project.');
  // Finish copying before clearing the idea so a storage error is recoverable.
  for(const field of fields){
    const value=localStorage.getItem(field+'-'+source);
    if(value!==null)localStorage.setItem(field+'-'+project,value);
  }
  for(const field of fields)localStorage.removeItem(field+'-'+source);
}
