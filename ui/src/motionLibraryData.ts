import catalog from './motion-packs.json' with {type:'json'};
import {assetDraft,type Install} from './assetInstall.ts';
import {commandText} from './commands.ts';
import type {Proposal} from './retarget.ts';

export const motionPacks=catalog;
export type MotionPack=typeof motionPacks[number];
export type MotionCopy={path:string;manifest:string;reused:boolean};
export const motionPath=(pack:MotionPack)=>'Art/MotionSources/'+pack.id+'-'+pack.sha256.slice(0,12)+'.glb';
export const isMotionSource=(path:string)=>/^Art[\\/]MotionSources[\\/]/i.test(path);

const aliases:Record<string,string>={
  running:'run',jogging:'jog',walking:'walk',jumping:'jump',sprinting:'sprint',swimming:'swim',rolling:'roll',
  dodging:'dodge',blocking:'block',falling:'fall',sitting:'sit',sneak:'crouch',forward:'fwd',backwards:'backward',
  spells:'spell',casting:'spell',magic:'spell',sliding:'slide',talk:'talking',attacks:'attack',dancing:'dance',
  punches:'punch',climbing:'climb',leap:'jump',strafing:'strafe',evasion:'dodge',
  fight:'combat',fighting:'combat',cheering:'cheer',attacking:'attack',punching:'punch',kicking:'kick',
};
const words=(query:string)=>query.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/\broot motion\b/g,'rm')
  .split(/[^a-z0-9]+/).filter(Boolean).map(s=>Object.prototype.hasOwnProperty.call(aliases,s)?aliases[s]:s);
const extras:Record<string,string[]>={
  sprint:['run','locomotion'],jog:['run','locomotion'],walk:['locomotion'],run:['locomotion'],
  sword:['combat','melee'],melee:['combat'],punch:['combat'],kick:['combat'],dodge:['combat'],block:['combat'],
  roll:['dodge'],hit:['reaction'],spellcast:['spell'],spellcasting:['spell'],strafe:['locomotion'],
};

export function searchMotion(query:string,packs:MotionPack[]=motionPacks){
  const terms=words(query);
  const matches=packs.flatMap(pack=>pack.clips.map(clip=>{
    const tags=words(clip.name);
    const all=[...tags,...tags.flatMap(t=>extras[t]??[]),...words(pack.name+' '+pack.author+' '+pack.id)];
    let score=0;
    for(const term of terms){
      if(tags.includes(term))score+=6;
      else if(all.includes(term))score+=3;
      else if(all.some(tag=>tag.startsWith(term)))score++;
      else return;
    }
    const name=tags.join(' '),search=terms.join(' ');
    if(search&&name===search)score+=100;
    else if(search&&name===search+' loop')score+=50;
    return {pack,clip,score};
  })).filter((m):m is NonNullable<typeof m>=>!!m);
  return matches.sort((a,b)=>b.score-a.score);
}

// Keep browsing and downloading separate from production. Derive a search
// phrase only from an explicit library request, never from provider output.
export function motionCommand(input:string){
  const text=commandText(input).replace(/\bfor (?:my|our|this|the) (?:game|character|project)\b/g,' ');
  const command=/^(?:find and )?(download|fetch|get|find|show|browse|preview|search(?: for)?|look up|look for)\s+(.+?)[.!?]*$/.exec(text);
  // Mixed model and motion requests need the Director's starter catalog.
  if(!command||/\b(?:models?|assets?|starters?|meshes?|rigged|props?|environments?|robots?|studio sample)\b/.test(text)||
    !/\b(?:animations?|motion clips?|animation packs?|walk cycle|run cycle)\b/.test(text)||
    /\b(?:don't|avoid|without|no|not|if|unless|whether|issues?|errors?|bugs?|fix|missing|existing|current|status|progress|tasks?|animator|local|my|how|why|would|instead|integrate|retarget|install|build|implement|replace|apply|attach|add|and then|videos?|sprites?|2d)\b|[<>"“”:/]/.test(text))return;
  const query=command[2].replace(/\bmotion clips?\b/g,' ').replace(/\b(?:high[- ]quality|royalty[- ]free|online|free|cc0|open source|3d|game|character|humanoid|skeletal|me|please|great|good|best|some|a|an|the|from|on|internet|web|sources?|animations?|clips?|library|packs?|for|cycles?|of|to|download|available|too)\b/g,' ')
    .replace(/[.,!?]/g,' ').replace(/\s+/g,' ').trim();
  // "Get animations working" is a request for help with playback.
  if(command[1]==='get'&&query&&!/\b(?:cc0|free|online|quaternius|kaykit)\b/.test(text)&&!searchMotion(query).length)return;
  return {query,download:['download','fetch','get'].includes(command[1])};
}

export function motionDraft(pack:MotionPack,clip:string,path:string,proposal?:Proposal){
  const placement='Retarget "'+clip+'" to '+(proposal?'the exact target using the proposed joint map and root mode below':'my current character')+'. Bind it to the matching gameplay state and check the transition in play.';
  return assetDraft({recipe:'motion-clip',source:'Project',path,placement},
    'Source rig · '+pack.rig+'\n'+pack.name+' by '+pack.author+' · '+pack.license+
    (proposal?'\nLocal preview · links are [source joint, target joint]. Verify the mapping against both rest poses before baking.\n'+JSON.stringify(proposal):'')+
    '\nKeep the character mesh and original rig. Check root motion, scale, contacts and timing at normal and quarter speed.');
}

export function motionForBuild(input:string,order?:Install){
  if(order?.recipe==='motion-clip'){
    const pack=motionPacks.find(p=>order.source==='Project'&&motionPath(p)===order.path);
    const clip=pack?.clips.find(c=>order.placement.includes('"'+c.name+'"'));
    if(!pack||!clip)throw Error('Select a verified clip in Free animations and draft the request again.');
    return {pack,clips:[clip.name]};
  }
  const text=input.toLowerCase().replace(/[’‘]/g,"'");
  if(order||/\b(?:no|not|never|don't|do not|avoid|without|offline|original only|instead of|maybe|if|whether|2d|sprites?)\b|[?<>“”"]/.test(text))return;
  const request=text.split(/[.!?\n]/).find(sentence=>
    /\b(?:use|using|with|fetch|get|source|download|include|add|integrate|retarget)\b[^.!?\n]{0,130}\b(?:animations?|motion clips?)\b/.test(sentence)&&
    /\b(?:(?:free|online|cc0|kaykit|quaternius)\s+(?:[\w-]+ ){0,6}(?:animations?|motion clips?)|(?:animations?|motion clips?) (?:from |using )?(?:free|online|cc0|quaternius|kaykit))\b/.test(sentence));
  if(!request||/https?:\/\/|\b(?:animations?|motion clips?) from (?!free\b|online\b|cc0\b|quaternius\b|kaykit\b|(?:the )?(?:web|internet|library)\b)/.test(request))return;
  // Prefer direct clip matches over category synonyms. Never construct a URL
  // from text or silently substitute a pack for a specifically requested one.
  const packs=motionPacks.filter(p=>!/\b(kaykit|quaternius)\b/i.test(request)||request.includes(p.id.split('-')[0]));
  const terms=[...new Set(words(request).filter(w=>/^(?:run|sprint|walk|jog|jump|swim|dance|idle|dodge|melee|roll|punch|sword|block|attack|climb|slide|sit|spell|crouch|combat|locomotion|strafe|zombie|cheer|kick|throw|interact|talking|shield|dash|death|hit|rm)$/.test(w)))];
  const ranked=packs.map(pack=>{
    // Prefer one clip satisfying the complete phrase, e.g. a zombie walk.
    const combined=terms.length>1&&searchMotion(terms.join(' '),[pack])[0];
    if(combined)return {pack,clips:[combined.clip.name],score:terms.length*6+combined.score};
    const hits=terms.map(term=>searchMotion(term,[pack])[0]).filter(Boolean);
    return {pack,clips:[...new Set(hits.map(m=>m.clip.name))],score:hits.reduce((n,m)=>n+Math.min(m.score,6),0)};
  }).sort((a,b)=>b.score-a.score);
  if(terms.length&&!ranked[0]?.score)throw Error('No matching free clip found. Browse Free animations to choose a source.');
  return ranked[0];
}

export function motionBrief(pack:MotionPack,clips:string[]){
  const path=motionPath(pack);
  return 'Verified motion source · '+path+' · '+pack.name+' by '+pack.author+' ('+pack.license+'). '+
    (clips.length?'Requested motion candidates: '+clips.join(', ')+'. ':'Inspect the companion JSON for clip names and durations. ')+
    'Have the Animator map the source joints, rest pose, scale and root motion onto the game rig. Keep the source read-only. Use only the animation data, never the source character. Save a separate engine-native result, check contacts, loops and transitions, and report any unavailable moves honestly.';
}
