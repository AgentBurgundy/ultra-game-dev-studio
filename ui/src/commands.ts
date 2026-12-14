// Keep the original message for chat history and agent briefs. Normalize only
// the command at the start, never search quoted text or old chat for an order.
const lead=/^(?:(?:alright|all right|sounds good|good|great|nice|perfect|awesome|cool|thanks|okay|ok|yeah|yep|yes|sure|please|now|hey|director|go ahead(?: and)?|let'?s|(?:can|could|would) you|you (?:gotta|need to|have to)|i (?:want|need) you to|i'd like you to)[,!.: ]+)+/;
export const fixBuildTypo=(s:string)=>s.replace(/^(?:builf|buidl|biuld|buld|builld|buils)(?= (?:the|this|that|it|me|a|an|my|our|new|some|these|those)\b)/i,'build');
export function commandText(input:string){
  const text=input.trim().toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ');
  const body=text.replace(lead,'');
  if(!body||/^(?:good|great|nice|awesome|perfect|cool) build(?:[.!?,]|$)/.test(text))return text;
  if(/^go[.!?]*$/.test(body)&&/let'?s go[.!?]*$/.test(text))return "let's go";
  return fixBuildTypo(body);
}

export const visualCheckCommand=/^(?:(?:run|start|perform) (?:a )?visual qa\b|(?:capture|take) (?:a |an |the )?(?:(?:game|gameplay|in-game|offscreen) )?screenshots?\b)/i;

// An order for new clips is different from a request to fix playback, tune
// transitions or discuss an animation. This flag never authorizes a turn.
export function wantsClips(input:string){
  const s=commandText(input);
  if(/\b(?:animations?|clips?) (?:better|more|less|smoother|faster|slower|fluid|feel|look|play|work)\b/.test(s))return false;
  if(/\b(?:without|skip|no|avoid|remove|delete|disable|don't|do not)\b[^.!?]{0,50}\b(?:animations?|clips?|animators?)\b/.test(s))return false;
  if(/\b(?:sprites?|sprite[- ]?sheets?|pixel art|cut[- ]?scenes?|cinematics?|storyboards?|motion graphics|animation (?:system|controller|editor|player|preview|tool|pipeline|state machine|blending|bug|support|code|speed|timing|transitions?))\b/.test(s))return false;
  return /^(?:(?:get|have|tell|ask|assign|start|spin up) (?:the |an? )?animator (?:to |and )?)?(?:build|create|make|implement|generate|author|add|produce|redo|replace|remake|rebuild|start(?: working on)?)\s+(?:(?!game\b|level\b|prototype\b|poc\b)[\w'-]+ ){0,8}(?:animations?|(?:animation|motion|skeletal) clips?|walk cycle|run cycle)\b/.test(s);
}
