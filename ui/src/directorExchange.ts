import {call} from './game.ts';
import {parseReply} from './design.ts';
import {nativeStudioTurn,repairInstructions,studioMarker,studioResponse,toolResult,
  type ActionContext,type Inspection,type StudioRequest,type StudioTool} from './directorTools.ts';
import type {ConnectInfo,PromptOutcome} from './types.ts';

type Exchange={
  session:ConnectInfo|null;
  connect:()=>Promise<ConnectInfo>;
  envelope:ActionContext;
  initial:(native:boolean,fresh:boolean)=>string;
  attachments:{name:string;data:string}[];
  inspect:(tool:Inspection)=>Promise<unknown>;
  live:()=>boolean;
  current:()=>boolean;
  preview:(text:string)=>void;
  operation:(text:string)=>void;
  usage:()=>void;
};
type Answer={raw:string;result:PromptOutcome;tool?:Exclude<StudioTool,Inspection>;repaired:boolean;issue?:string};
const reconnect=Symbol('prompt not sent');
const changed='The plan changed while the Director was responding. Review the latest assignments.';

// Keep all retry logic on the read side. No callback here can dispatch an
// assignment, approve work or apply a change. Only the caller can do that.
export async function directorExchange(options:Exchange):Promise<Answer|undefined>{
  const {session,connect,envelope,initial,attachments,inspect,live,current,preview,operation,usage}=options;
  const projectId=envelope.project;
  async function exchange(active:ConnectInfo,fresh:boolean):Promise<Answer|typeof reconnect|undefined>{
    if(!live())return;
    const sessionId=active.session_id;
    let off:(()=>void)|undefined,offTools:(()=>void)|undefined;
    let streaming=false,raw='',deliveryFailed=false,toolReceived=false;
    const native=active.studio_tools?nativeStudioTurn(envelope,current,inspect):undefined;
    try{
      off=await window.__TAURI__.event.listen('acp://update',({payload:p}:any)=>{
        if(!streaming||!live()||p.agentId!=='director'||p.projectId!==projectId||
          p.sessionId&&p.sessionId!==sessionId||p.kind!=='agent_message_chunk')return;
        raw+=p.update?.content?.text??'';
        preview(parseReply(raw).text);
      });
      if(!live())return;
      if(native){
        offTools=await window.__TAURI__.event.listen('director-tool-request',async({payload:p}:{payload:StudioRequest})=>{
          if(p.projectId!==projectId||p.sessionId!==sessionId)return;
          toolReceived=true;
          let reply;
          try{reply=await native.request(p.name,p.args)}
          catch{reply={error:true,result:'Studio could not process this request.'}}
          try{await call('director_tool_reply',{projectId,sessionId,requestId:p.requestId,...reply})}
          catch{deliveryFailed=true}
          if(live())operation('');
        });
        if(!live())return;
      }
      let prompt=initial(!!native,fresh),inspections=0,repair:string|undefined,repaired=false;
      for(let pass=0;;pass++){
        raw='';
        preview('');
        let result:PromptOutcome;
        streaming=true;
        try{
          result=await call<PromptOutcome>('acp_prompt',{agentId:'director',text:prompt,projectId,sessionId,attachments:pass?[]:attachments});
        }catch(error){
          // These are exact host preflight failures, before enqueueing the
          // first prompt. A broken pipe or timeout AFTER send is ambiguous.
          if(!fresh&&!pass&&!raw&&!toolReceived&&current()&&
             (error==='the agent connection is closed'||error==='not connected'))return reconnect;
          throw error;
        }finally{streaming=false}
        if(!live())return;
        usage();
        // Old hosts and browser fixtures supply events only. An authoritative
        // empty reply is meaningful too, so never fall back on truthiness.
        raw=result.director_reply??raw;
        const answer=(issue?:string,tool?:Answer['tool']):Answer=>({raw,result,repaired,issue,tool});
        const completed=result.stop_reason==='end_turn';
        let retry:string|undefined;
        if(native&&!repaired){
          const response=native.finish(completed);
          if(deliveryFailed)return answer('Studio lost the connection to the Director.');
          if(raw.includes(studioMarker))return answer('The Director sent a text command outside its registered tools.');
          if(response.issue)return answer(response.issue);
          if(response.tool||parseReply(raw).text||!completed)return answer(undefined,response.tool);
          // An empty final message after an inspection gets one text-only
          // follow-up. Native actions are already sealed by finish().
          retry='';
        }else{
          if(!completed)return answer();
          const response=studioResponse(raw,envelope,repair);
          if(response.issue)return answer(response.issue);
          const tool=response.tool;
          if(tool?.tool==='inspect'){
            if(++inspections>2)return answer('The Director reached the inspection limit.');
            if(!current())return answer(changed);
            let evidence:unknown;
            try{evidence=await inspect(tool)}
            catch{
              // An unavailable optional check should not disconnect a chat.
              // Never forward a raw local error or treat it as a missing file.
              evidence={source:tool.source,available:false,reason:'This check was unavailable. Report the gap or use other evidence.'};
            }
            if(!live())return;
            if(!current())return answer(changed);
            envelope.turn=crypto.randomUUID();
            prompt=toolResult(evidence,envelope);
            repair=undefined;
            continue;
          }
          if(tool)return answer(undefined,tool);
          retry=response.repair??(!parseReply(raw).text?'':undefined);
          if(retry===undefined)return answer();
        }
        if(repaired)return answer('The Director could not finish this request after one correction.');
        if(!current())return answer(changed);
        repair=retry;
        repaired=true;
        operation(retry?'Checking the Director’s request…':'Recovering the reply…');
        envelope.turn=crypto.randomUUID();
        prompt=repairInstructions(envelope,retry);
      }
    }finally{
      offTools?.();
      off?.();
    }
  }
  const first=await exchange(session??await connect(),!session);
  if(first!==reconnect)return first;
  if(!live())return;
  operation('Reconnecting the Director…');
  envelope.turn=crypto.randomUUID();
  const second=await exchange(await connect(),true);
  if(second===reconnect)throw Error('The Director could not reconnect.');
  return second;
}
