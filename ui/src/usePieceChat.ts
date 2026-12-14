import {useRef,useState} from 'react';
import {call} from './game';
import type {ConnectInfo,PromptOutcome} from './types';

type Session={key:string;id:string};

// Mounted above the workbenches. Changing the visible tab keeps a conversation
// warm. Changing the piece, game, model or provider opens an isolated session.
export function usePieceChat(onDone:()=>void){
  const session=useRef<Session>();
  const sequence=useRef(0);
  const running=useRef(false);
  const closing=useRef<Promise<void>>();
  const [activePieceId,setActivePieceId]=useState<string>();
  const [partial,setPartial]=useState('');

  function finish(){
    running.current=false;
    setActivePieceId(undefined);
    setPartial('');
  }
  async function disconnect(){
    if(closing.current)return closing.current;
    if(!running.current&&!session.current)return;
    ++sequence.current;
    session.current=undefined;
    setPartial('');
    try{
      closing.current=call<void>('acp_disconnect',{agentId:'piece'});
      await closing.current;
    }finally{closing.current=undefined;finish()}
  }
  async function ask(pieceId:string,projectId:number,agent:string,model:string|null,prompt:string):Promise<string>{
    if(running.current||closing.current)throw Error('Finish or stop the current piece chat first.');
    if(!prompt.trim())throw Error('Write a message first.');
    const key=JSON.stringify([pieceId,projectId,agent,model]);
    const ticket=++sequence.current;
    const check=()=>{if(ticket!==sequence.current)throw Error('Piece chat stopped.')};
    running.current=true;
    setActivePieceId(pieceId);
    setPartial('');
    let reply='',off:(()=>void)|undefined;
    try{
      const previous=session.current;
      const reuse=previous?.key===key&&(await call<string[]>('chat_sessions',{projectId})).includes('piece');
      check();
      const id=reuse?previous.id:(await call<ConnectInfo>('piece_connect',{pieceId,projectId,agentId:agent,model})).session_id;
      check();
      session.current={key,id};
      off=await window.__TAURI__.event.listen('acp://update',({payload:p}:any)=>{
        if(ticket!==sequence.current||p.agentId!=='piece'||p.projectId!==projectId||
          p.sessionId!==id||p.kind!=='agent_message_chunk')return;
        reply+=p.update?.content?.text??'';
        setPartial(reply);
      });
      check();
      const result=await call<PromptOutcome>('acp_prompt',{agentId:'piece',projectId,sessionId:id,text:prompt});
      check();
      onDone();
      if(result.stop_reason!=='end_turn'||!reply.trim())throw Error('Incomplete piece reply ('+result.stop_reason+'). Try again.');
      return reply.trim();
    }catch(error){
      check();
      try{await disconnect()}catch{ /* preserve the original failure */ }
      throw error;
    }finally{
      off?.();
      if(ticket===sequence.current)finish();
    }
  }
  return {ask,busy:activePieceId!==undefined,activePieceId,partial,disconnect};
}

export type PieceChat=ReturnType<typeof usePieceChat>;
