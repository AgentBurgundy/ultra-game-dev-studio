import {artDecision,canDelegate,intent,reuseCurrentBuild,type Intent,type Line} from './design.ts';
import {revisionContext} from './revisionContext.ts';
import {assetOrder} from './assetInstall.ts';
import {worldOrder} from './world/request.ts';
import {previewRequest} from './noProse.ts';
import {shouldInterview} from './planning.ts';
import {queueCommand,type StopOffer} from './workflow.ts';
import {iterationKind} from './iteration.ts';
import {commandText,wantsClips} from './commands.ts';
import {designDiscussion} from './designIntent.ts';

type State={project:boolean;active:boolean;pending:boolean;paused:boolean;started:boolean;planned:boolean;offer?:StopOffer;revisable?:boolean;history?:Line[]};
export const draftLimit=8000;

export function appendDraft(draft:string,text:string){
  const combined=draft.trim()?draft.trimEnd()+'\n\n'+text:text;
  return combined.length<=draftLimit?combined:undefined;
}

// Before a game is underway, “build bridges” or “make it faster” can
// describe what the player does. Only narrow existing production intents.
function sketchMode(input:string,mode:Intent):Intent{
  const text=commandText(input).replace(/[.!?]+$/,'');
  if(mode==='plan')return /^(?:plan|just plan|only plan|make|create|give me|draft|write|show me)\b/.test(text)?mode:'chat';
  if(mode!=='build'||assetOrder(input)||worldOrder(input)||wantsClips(input)||reuseCurrentBuild(input))return mode;
  if(/(?:^|[.,!] | (?:and|then) )(?:code|implement|prototype|develop|start building|start coding|design and build|build it)\b/.test(text))return mode;
  if(/^make\b.*\b(?:playable|prototype|vertical slice|demo)\b/.test(text))return mode;
  if(/^make (?:it|this|that|the game|this game) /.test(text))return 'chat';
  if(/\b(?:build|make|create|start) (?:[\w'-]+ ){0,6}(?:game|project|prototypes?|demo|poc|vertical slice|playable build|concept art|platformer|rpg|roguelike|shooter|racer|simulator|adventure|metroidvania)\b/.test(text))return mode;
  return 'chat';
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
  const control=!discuss&&project?queueCommand(input,state.offer,!!(active||paused||pending),state.revisable):undefined;
  if(control?.revisionSource){
    const inline=control.revisionSource==='inline';
    const context=revisionContext(inline?[{who:'you',text:input}]:state.history??[]);
    const roles=context?.roles??[];
    const paired=roles.length===2&&roles.includes('rigging')&&roles.includes('animation');
    if(control.roles){
      if(context&&paired)control.revise=input+'\n\n'+context.feedback;
    }else if(context&&(paired||roles.length===1&&(inline||!/\b(?:both|the two)\b/i.test(input)))){
      control.roles=roles;
      control.revise=context.feedback;
    }
  }
  const idle=!paused&&!pending&&!active;
  const sketch=!project||idle&&!started;
  const designing=idle&&designDiscussion(input);
  const requested=discuss||control||designing||follow&&idle?'chat':intent(input);
  const mode=sketch?sketchMode(input,requested):requested;
  const canPlan=!designing&&(!sketch||mode!=='chat'||/^plan\b/.test(commandText(input)));
  const interview=canPlan&&!discuss&&!control&&!approve&&shouldInterview(mode,input,planned,started);
  const label=approve?'Approve art':control?control.team?'Cancel build':control.revisionSource&&!control.roles?'Choose task':
    control.roles&&control.roles.length>1?'Revise tasks':control.revise?'Revise task':'Remove task':
    interview?'Plan together':mode==='chat'?'Send':!project?'Choose folder':
    mode==='test'?'Playtest':mode==='plan'?'Plan only':mode==='resume'?'Direct team':
    wantsClips(input)?'Build animations':iterationKind(input)?'Update game':'Build';
  const mayResume=mode==='chat'&&!control&&!discuss&&paused&&canDelegate(input);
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
