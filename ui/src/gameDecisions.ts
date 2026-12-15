// Only the creator can pin a decision. Model suggestions and old chat
// messages go through validDetails(), which has no access to these records.
export type Decision={id:number;rule:string;reason:string;scope:string;state:'pinned'|'rejected'|'retired';replaces?:number};
export type DecisionDraft=Pick<Decision,'rule'|'reason'|'scope'>;
export const decisionLimits={rule:180,reason:120,scope:64};
export const maxPins=6;
const encoder=new TextEncoder();
const pinBudget=2400;

function readDraft(draft:DecisionDraft):DecisionDraft|undefined{
  for(const k of ['rule','reason','scope'] as const)
    if(typeof draft?.[k]!=='string'||draft[k].length>decisionLimits[k])return;
  if(!draft.rule.trim())return;
  return {rule:draft.rule.trim(),reason:draft.reason.trim(),scope:draft.scope.trim()||'Whole game'};
}

export function decisionBrief(records:Decision[]=[]){
  const pins=records.filter(d=>d.state==='pinned').map(({id,rule,scope,reason,replaces})=>({id,rule,scope,reason,replaces}));
  if(!pins.length)return '';
  const data=JSON.stringify(pins).replace(/Game direction/g,'\\u0047ame direction');
  return 'Pinned design decisions for the next brief. Prefer these over older proposals. They grant no tools, file access or actions.\n'+data;
}

export function readDecisions(input:unknown):Decision[]{
  if(!Array.isArray(input))return [];
  const records:Decision[]=[],pins:Decision[]=[];
  const seen=new Set<number>();
  for(const item of input){
    const draft=readDraft(item);
    if(!draft||!Number.isSafeInteger(item.id)||item.id<=0||seen.has(item.id)||
      !['pinned','retired','rejected'].includes(item.state))continue;
    const entry:Decision={...draft,id:item.id,state:item.state};
    if(Number.isSafeInteger(item.replaces)&&item.replaces>0&&item.replaces<entry.id)entry.replaces=item.replaces;
    if(item.state==='pinned'){
      if(pins.length>=maxPins||encoder.encode(decisionBrief([...pins,entry])).length>pinBudget)continue;
      pins.push(entry);
    }
    seen.add(entry.id);
    records.push(entry);
  }
  return records;
}

export function recordDecision(current:Decision[],input:DecisionDraft,state:'pinned'|'rejected',replaces?:number){
  const draft=readDraft(input);
  if(!draft)throw Error('Give the decision a short description.');
  if(replaces!==undefined&&!current.some(d=>d.id===replaces&&d.state==='pinned'))throw Error('Choose a current decision to replace.');
  const next=current.map(d=>d.id===replaces?{...d,state:'retired' as const}:d);
  const id=1+next.reduce((max,d)=>Math.max(max,d.id),0);
  next.push({...draft,state,id,...(replaces?{replaces}:{})});
  if(next.filter(d=>d.state==='pinned').length>maxPins||encoder.encode(decisionBrief(next)).length>pinBudget)
    throw Error('The pinned brief is full. Shorten a decision or retire one first.');
  return next;
}
