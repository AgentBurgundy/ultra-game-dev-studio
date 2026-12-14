import {artDecision,canDelegate,intent} from './design.ts';
import {assetOrder} from './assetInstall.ts';
import {worldOrder} from './world/request.ts';
import {previewRequest} from './noProse.ts';
import {shouldInterview} from './planning.ts';
import {queueCommand,type StopOffer} from './workflow.ts';
import {iterationKind} from './iteration.ts';
import {commandText,wantsClips} from './commands.ts';

type State={project:boolean;active:boolean;pending:boolean;paused:boolean;started:boolean;planned:boolean;offer?:StopOffer};
export const draftLimit=8000;

export function appendDraft(draft:string,text:string){
  const combined=draft.trim()?draft.trimEnd()+'\n\n'+text:text;
  return combined.length<=draftLimit?combined:undefined;
}

// The composer and the dispatcher must agree, especially for a follow-up
// like "continue" after a conversation or a paused plan.
export function directorAction(text:string,state:State,discuss=false){
  const input=text.trim();
  const {project,active,pending,paused,started,planned}=state;
  if(!discuss&&project&&worldOrder(input))return {mode:'build' as const,interview:false,label:'Integrate world',control:undefined,approve:false,mayResume:false};
  if(previewRequest(input)!==undefined)return {mode:'chat' as const,interview:false,label:'Preview only',control:undefined,approve:false,mayResume:false};
  if(!discuss&&project&&assetOrder(input))return {mode:'build' as const,interview:false,label:'Add to game',control:undefined,approve:false,mayResume:false};
  const follow=/^(?:continue|resume|proceed|go ahead|carry on|keep going|do it|let['’]?s go)[.!]*$/i.test(commandText(input));
  const approve=!discuss&&project&&pending&&artDecision(input);
  const control=!discuss&&project?queueCommand(input,state.offer):undefined;
  const mode=discuss||follow&&!paused&&!pending&&!active?'chat':intent(input);
  const interview=!discuss&&!control&&!approve&&shouldInterview(mode,input,planned,started);
  const label=approve?'Approve art':control?control.team?'Stop team':'Remove task':
    interview?'Plan together':mode==='chat'?'Send':!project?'Choose project':
    mode==='test'?'Playtest':mode==='plan'?'Plan only':mode==='resume'?'Direct team':
    wantsClips(input)?'Build animations':iterationKind(input)?'Update game':'Build';
  const mayResume=mode==='chat'&&!discuss&&paused&&canDelegate(input);
  return {mode,interview,label,control,approve,mayResume};
}

export function loadDraft(id:number){
  try{return (localStorage.getItem('director-draft-'+id)||'').slice(0,draftLimit)}
  catch{return ''}
}
export function saveDraft(id:number,text:string){
  if(text)localStorage.setItem('director-draft-'+id,text.slice(0,draftLimit));
  else localStorage.removeItem('director-draft-'+id);
}
