export const sceneChoices=['After the first playable','Include in the first build','No cutscenes'];
export type SceneRequest={brief:string;boardsOnly:boolean;sourcePlan?:number};

// Only a developer request or a saved first-build choice can opt a prototype in.
// Never infer work from a mood, previous assistant messages or the planner's output.
const scene=/\b(?:cut[- ]?scenes?|cinematics|storyboards?|animatics?|cinematic (?:director|team|animator|engineer|intro|opening|ending|sequences?|scenes?)|(?:opening|ending|story|dialogue|intro|outro|scripted|cinematic) (?:sequences?|scenes?)|boss (?:intro(?:duction)?|reveal)|(?:skippable|animated) intro|(?:a|an|the|one|opening|intro|short|skippable|ending|\d+[- ]second) cinematic(?=[,.!?]|$| (?:for|in|at|before|after|where|with|featuring|showing|of|to|that)\b))\b/i;
export function sceneDirective(input:string){
  const s=input.toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ').trim();
  if(!scene.test(s))return;
  const deferred=/\b(?:no|not|never|skip|avoid|without|exclude|remove|delete|disable|omit|defer|hold off|don'?t|do not|maybe|postpone|save|leave out|forget|delay|later|eventually|consider)\b[^.!?;]{0,55}$/;
  const later=/^[^.!?;]{0,55}\b(?:later|eventually|someday|next time|next build|after (?:the |this )?(?:poc|prototype|first build|first playable)|for (?:launch|release|later)|not (?:yet|now|in this build|needed)|can wait|aren't needed|isn't needed|don'?t need|do not need)\b/;
  const match=scene.exec(s)!;
  const before=s.slice(0,match.index), after=s.slice(match.index+match[0].length);
  if(deferred.test(before)||later.test(after))return 'defer';
  if(/\b(?:will (?:eventually )?(?:use|feature|have)|after (?:the )?(?:poc|prototype|first build)(?:,? (?:add|include|make))?)\s+(?:\w+ ){0,3}$/.test(before)||
    /^[^.!?;]{0,65}\b(?:(?:are |is )?(?:disabled|off|optional|deferred)|(?:only )?(?:for|in) the (?:full|final) game|not (?:in |for )?(?:this |the )?(?:prototype|poc|first build))\b/.test(after))return 'defer';
  if(/^(fix|debug|repair|optimi[sz]e|test|playtest|skip|remove|disable)\b/.test(s))return 'defer';
  return 'include';
}

export function sceneRequest(input:string,existing:boolean,choice?:string):SceneRequest|undefined{
  const explicit=sceneDirective(input);
  if(explicit==='defer')return;
  const early=/\b(?:p\.?o\.?c|proof[- ]of[- ]concept|prototype|first (?:build|playable|pass|demo)|initial build|vertical slice|mvp)\b/i.test(input);
  const firstChoice=!existing&&choice===sceneChoices[1]&&/\b(?:build|game|poc|prototype|demo|vertical slice|first playable|platformer|adventure)\b/i.test(input);
  const storyMilestone=existing&&!early&&choice!==sceneChoices[2]&&
    /\b(?:campaign (?:finale|ending|opening)|story (?:reveal|climax|moment)|narrative interlude|dialogue exchange|end credits sequence)\b/i.test(input);
  if(!explicit&&!firstChoice&&!storyMilestone)return;
  const boardsOnly=/\b(?:storyboards?|animatics?)\b/i.test(input)&&
    (/\b(?:only|just|no gameplay|no implementation|without implementation)\b/i.test(input)||
     !/\b(?:game|prototype|poc|implement|integrate|playable|runtime|in[- ]engine)\b/i.test(input));
  const source=input.match(/\bfrom the storyboard in Cinematics\/plan-([1-9]\d{0,12})\/Storyboard\b/);
  const sourcePlan=source&&!boardsOnly?Number(source[1]):undefined;
  return {brief:input.trim().slice(0,1100),boardsOnly,sourcePlan};
}

export function sceneBoundary(order?:SceneRequest){
  if(!order)return 'Cinematics are out of scope for this build. Preserve existing sequences. Never add a cutscene, storyboard or cinematic team. Cinematic visual style only affects presentation.';
  if(order.boardsOnly)return 'Storyboard preview only. Studio assigns the script, shot list and panels. For this request the only allowed role ID is storyboard. Return one storyboard task with the requested beat, empty scope and no dependencies. No gameplay or runtime changes.';
  if(order.sourcePlan)return 'Studio will use the named storyboard and assign camera, performance and sequence tasks. Return a final integration task for the existing game and a review. Skip all new art, story and panel production.';
  return 'Studio assigns the requested cutscene team separately. Plan only other required work, one final integration task and review. For a scene alone, return only integration and review. Preserve existing gameplay. Define the scene trigger, cast, location, duration and return to play in the shared slice.';
}
