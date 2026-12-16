import {starterPacks,starterRequest,starterSelection,type StarterPack} from './starterLibrary.ts';

const finish='Keep the loop short. Show the controls, include a win or loss condition and a quick restart, then playtest it.';

export const prototypeIdeas=[
  {name:'Forest dash',idea:'Race along a forest path as a knight. Dodge slimes and reach the finish before time runs out.',ids:['adventurer','creature','nature']},
  {name:'Market courier',idea:'Carry three crates from a market stall to the village fountain before the bell rings.',ids:['adventurer','market','streets']},
  {name:'Slime trail',idea:'Guide a bog slime around rocks and collect five glowing seeds to grow larger.',ids:['creature','nature']},
  {name:'Robot relay',idea:'Guide the sample robot between charging pads. Collect three batteries and return to base before power runs out.',ids:['robot']},
];

export const previewClip=({clips}:StarterPack)=>['run','walk'].find(c=>clips.includes(c))??clips[0];

export function prototypeDraft(idea:string,ids:string[],clips:Record<string,string>){
  const chosen=starterPacks.filter(p=>ids.includes(p.id));
  // Keep the pack directive on its own line even when the idea was pasted.
  const goal=idea.replace(/\s+/g,' ').trim();
  if(!chosen.length||!goal)return;
  const motion=chosen.filter(p=>p.clips.includes(clips[p.id])).map(p=>'Use the '+clips[p.id]+' clip on '+p.name+'.');
  return [
    starterRequest(chosen.map(p=>p.id)),
    goal,...motion,
    finish,
  ].join('\n');
}

// If the creator turns the draft into a question, a plan or a different
// request, leave the decision with the Director and the pack review step.
export function prototypeOrder(text:string){
  const ids=starterSelection(text);
  if(!ids||!text.trim().endsWith('\n'+finish))return;
  const [, ,idea,...rest]=text.trim().split(/\r?\n/);
  if(!idea||/[?<>]|\b(?:plan|discuss|instead|avoid|never|without|no|not|don.t|unless|only if|wait|stop|cancel|hold|2d)\b/i.test(idea))return;
  const clips=starterPacks.filter(p=>ids.includes(p.id)).flatMap(p=>p.clips.map(c=>'Use the '+c+' clip on '+p.name+'.'));
  if(rest.slice(0,-1).every(line=>clips.includes(line)))return ids;
}
