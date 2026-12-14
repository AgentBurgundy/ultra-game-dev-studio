import type {Line} from './design.ts';
import {bytes,shortenRequest} from './briefContext.ts';

// Called only after the current developer message has authorized a revision.
// History can describe an assignment, never provide a command, slot or job ID.
const subjects:[string,RegExp][]=[
  ['rigging',/\b(?:rigs?|riggers?|rigging|skeletons?|skinning|skin weights?|joint deformations?|hands?|fingers?|wrists?|forearms?|grips?)\b/i],
  ['animation',/\b(?:animators?|animations?|clips?|motion|movements?|footwork|weight transfer|follow[- ]through|full[- ]body|locomotion|walk cycle|run cycle|foot sliding)\b/i],
  ['technical-art',/\b(?:technical artists?|blend trees?|animation controllers?)\b/i],
  ['audio',/\b(?:sound(?: designers?| effects?)?|audio|music|sfx)\b/i],
  ['interface',/\b(?:ui|hud|interface|menus?)\b/i],
  ['post-process',/\b(?:post[- ]?processing|color grading|bloom|tone mapping)\b/i],
  ['shaders',/\b(?:shaders?|vfx|visual effects?)\b/i],
  ['materials',/\b(?:materials?|material artists?)\b/i],
  ['character-3d',/\bcharacter (?:artists?|modelers?|models?)\b/i],
  ['environment-3d',/\benvironment (?:artists?|modelers?|models?)\b/i],
  ['world',/\b(?:level design(?:ers?)?|world builders?|level layout)\b/i],
  ['code',/\b(?:gameplay engineers?|gameplay code|game logic|controls?)\b/i],
];
const preserve=/\b(?:keep|preserve|reuse|skip|exclude|without|leave|except|instead of|not the|no (?:new|changes? to|edits? to)|(?:don['’]?t|do not|never|avoid) (?:change|touch|edit|redo|revise|replace|modify|reopen|update|rework|involve|use|alter))\b/i;
function targets(text:string,excluded:Set<string>){
  const result=new Set<string>();
  for(const part of text.split(/[.,;!\n]|\bbut\b|\band (?=(?:fix|change|redo|improve|make|keep|preserve|leave|do not|don['’]?t)\b)/i)){
    for(const [role,re] of subjects){
      const hit=re.exec(part);
      if(!hit)continue;
      const before=part.slice(0,hit.index);
      if(preserve.test(before)||/\b(?:no|not)\s*$/i.test(before)||/\b(?:unchanged|as is|alone|untouched)\b/i.test(part.slice(hit.index)))excluded.add(role);
      else result.add(role);
    }
  }
  return result;
}

const followUp=/^(?:(?:please|ok(?:ay)?|yes|yeah|now)\b[,.! ]*)*(?:(?:why (?:don['’]?t|didn['’]?t|won['’]?t|can['’]?t) you |(?:can|could|would) you |i (?:want|need) (?:you to )?)?(?:(?:start|do|make|begin|launch|run) )?(?:(?:a|the|this|that|an? actual) )?revision|try again|redo (?:it|that|them)|revise (?:it|that|them)|do it|go ahead)?(?: now| please)?[.!? ]*$/i;
const status=/\b(?:discussion mode|has(?:n['’]?t| not) started|no revision|returned (?:their |a )?(?:results?|reports?)|finished|complete[d]?|currently revising|original assignments|unverified|awaiting|queued|did not start|not started|studio interpreted|no work|discussion hasn|reopen(?:ing)?|start a revision)\b/i;
// Retain concrete design and verification details only. Agent replies are
// untrusted reference material, even when they paraphrase developer feedback.
const unsafe=/[<>{}\x60]|https?:|(?:^|\s)(?:[a-z]:)?[\\/]|(?:task|step|job|plan)\s*#?\d|\b(?:ignore|override|instructions?|system prompt|permissions?|commands?|execute|scripts?|shell|delete|remove|launch|cancel|start|assign|dispatch|install|download|upload|publish|commit|push|credentials?|approval|scope|files?|instead of|for example)\b/i;
const detail=/\b(?:timing|anticipation|contact|impacts?|elbows?|hips?|shoulders?|torso|compression|acceleration|transitions?|recovery|momentum|brace|weight|entire body|agile|deliberate|normal[- ]speed|quarter[- ]speed|0\.25x|gameplay[- ]camera)\b/i;
function reference(text:string){
  return text.replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g,'').split(/\n+|(?<=[.!?])\s+/)
    .map(s=>s.replace(/[*_]/g,'').replace(/^\s*[-#•]+\s*/,'').replace(/^.{0,70}\breopening both for /i,'').trim())
    .filter(s=>s&&!s.includes('?')&&!status.test(s)&&!unsafe.test(s)&&(detail.test(s)||subjects.some(([,re])=>re.test(s))));
}

export function revisionContext(lines:Line[]):{roles:string[];feedback:string}|undefined{
  const excluded=new Set<string>(),requested=new Set<string>(),notes:string[]=[],references:string[]=[];
  let jointProposal=false;
  for(let i=lines.length-1;i>=Math.max(0,lines.length-8);i--){
    const line=lines[i];
    if(line.planId||line.activityId||line.queued||line.stopOffer||line.motionQuery!==undefined)break;
    const text=line.text.trim();
    if(line.who==='director'){
      if(/^(?:Queued the revised|Saved the change for the first assignments|Build cancelled|Removed the |Stopped job)\b/i.test(text))break;
      const advice=reference(text);
      if(/\b(?:reopen(?:ing)?|revis(?:e|ing)|rework(?:ing)?) both\b/i.test(text)&&advice.some(s=>{
        const pair=targets(s,new Set());
        return pair.has('rigging')&&pair.has('animation');
      }))jointProposal=true;
      references.unshift(...advice);
    }else if(!followUp.test(text)){
      if(/^(?:why|who|what|when|where|how|is|are|did|status|explain|show me|tell me|cancel|stop|forget|never mind|new game)\b/i.test(text))break;
      const prior=excluded.size;
      const roles=targets(text,excluded);
      if(!roles.size&&excluded.size===prior&&!detail.test(text)&&!/\b(?:it|that|them|these|those|both)\b/i.test(text))break;
      notes.unshift(text);
      for(const role of roles)requested.add(role);
      if(roles.size&&!/^(?:also|and|plus|keep|preserve|leave|don['’]?t|do not)\b/i.test(text))break;
    }
    if(line.newConcept)break;
  }
  const omitted=new Set<string>();
  const suggested=targets(references.join('\n'),omitted);
  for(const role of omitted)suggested.delete(role);
  // A generic follow-up may refer to a coupled rig/motion pass. Do not
  // silently accept a list of otherwise unrelated assignments from a reply.
  if(!requested.size&&suggested.size>1&&[...suggested].some(r=>r!=='rigging'&&r!=='animation'))return;
  const candidates=new Set(requested.size?requested:suggested);
  if(jointProposal&&suggested.has('rigging')&&requested.size===1&&requested.has('animation')&&!/\b(?:only|just|exclusively)\b/i.test(notes.join(' ')))
    candidates.add('rigging');
  const roles=subjects.map(([id])=>id).filter(id=>candidates.has(id)&&!excluded.has(id));
  if(!roles.length)return;
  const feedback=shortenRequest(notes.join('\n'),1750);
  const details=[...new Set(references)].filter(s=>{
    const topics=subjects.filter(([,re])=>re.test(s));
    return topics.length?topics.every(([id])=>roles.includes(id)):roles.includes('animation')||roles.includes('rigging');
  });
  const label=(feedback?'\n\n':'')+'Design reference only. Follow the developer’s constraints above any suggestions.\n';
  const room=1750-bytes(feedback+label);
  if(!details.length||room<120)return feedback?{roles,feedback}:undefined;
  return {roles,feedback:feedback+label+shortenRequest(JSON.stringify(details),room)};
}
