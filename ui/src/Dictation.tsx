import {useEffect,useRef,useState,type RefObject} from 'react';
import {Icon,ICONS} from './kit';
import {call} from './game';
import {insertSpeech} from './voice';
import './dictation.css';

type Options={
  field:RefObject<HTMLTextAreaElement>; owner:string; disabled:boolean;
  change:(text:string)=>void;
};
type Request={id:string;off?:()=>void};
const microphone='M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6';

// This hook can change the draft only. The composer retains its usual Send
// path, including the provider, attachments and action confirmation checks.
export function useDictation({field,owner,disabled,change}:Options){
  const local=typeof window!=='undefined'&&window.__STUDIO_OS__==='windows'&&!window.__TAURI__?.preview;
  const current=useRef<Request>();
  const latest=useRef({owner,disabled,change});
  latest.current={owner,disabled,change};
  const [phase,setPhase]=useState<'idle'|'starting'|'listening'>('idle');
  const [error,setError]=useState('');
  const active=phase!=='idle';

  function abort(){
    const request=current.current;
    if(!request)return;
    current.current=undefined;
    request.off?.();
    void call('cancel_dictation',{requestId:request.id}).catch(()=>{});
  }
  function cancel(){
    abort();
    setPhase('idle');
  }
  useEffect(()=>{
    setPhase('idle');setError('');
    return abort;
  },[owner,disabled]);
  useEffect(()=>{
    if(!active)return;
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();cancel()}};
    const visibility=()=>{if(document.hidden)cancel()};
    window.addEventListener('keydown',key);
    window.addEventListener('blur',cancel);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      window.removeEventListener('keydown',key);
      window.removeEventListener('blur',cancel);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[active]);

  async function dictate(){
    const input=field.current;
    if(!local||!input||disabled||current.current)return;
    input.focus();
    setError('');
    const request:Request={id:crypto.randomUUID()};
    current.current=request;
    setPhase('starting');
    const valid=()=>current.current===request&&latest.current.owner===owner&&!latest.current.disabled&&field.current===input;
    try{
      const off=await window.__TAURI__.event.listen('dictation-ready',({payload}:{payload:string})=>{
        if(valid()&&payload===request.id)setPhase('listening');
      });
      if(!valid()){off();return}
      request.off=off;
      const spoken=await call<string>('start_dictation',{requestId:request.id});
      if(!valid())return;
      // Read the current selection to preserve edits made during recognition.
      const result=insertSpeech(input.value,input.selectionStart,input.selectionEnd,spoken,input.maxLength);
      latest.current.change(result.value);
      input.focus();
      requestAnimationFrame(()=>{
        if(field.current===input&&latest.current.owner===owner&&input.value===result.value&&document.activeElement===input)
          input.setSelectionRange(result.caret,result.caret);
      });
    }catch(e){
      if(valid()&&String(e)!=='Dictation cancelled.')setError(e instanceof Error?e.message:String(e));
    }finally{
      if(current.current===request){
        current.current=undefined;
        request.off?.();
        setPhase('idle');
      }
    }
  }
  const label=active?'Cancel dictation':'Dictate message';
  const button=local&&<button type="button" className="iconbtn voice-mic" aria-label={label} aria-pressed={active}
    title={active?'Cancel dictation (Esc)':'Dictate a phrase on this device. Review it before sending.'} disabled={disabled}
    onMouseDown={e=>e.preventDefault()} onClick={()=>current.current?cancel():void dictate()}>
    <Icon size={17} d={active?ICONS.x:microphone}/>
  </button>;
  const status=active?<div className="voice-status" role="status" data-ready={phase==='listening'}>
    <span aria-hidden="true"/>{phase==='starting'?'Starting microphone…':'Listening on this device. Pause to finish.'}
    <button type="button" onClick={cancel}>Cancel</button>
  </div>:error?<div role="alert" className="voice-status">{error}
    <button type="button" onClick={()=>setError('')}>Dismiss</button></div>:null;
  return {button,status,active};
}
