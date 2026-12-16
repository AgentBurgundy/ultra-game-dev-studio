import {useEffect,useRef,useState,type RefObject} from 'react';
import {Icon,ICONS} from './kit';
import {call} from './game';
import {insertSpeech} from './voice';
import './dictation.css';

type Options={
  field:RefObject<HTMLTextAreaElement>; owner:string; disabled:boolean;
  change:(text:string)=>void;
};
type Request={id:string;off:Array<()=>void>;started:boolean;finishing?:boolean};
const microphone='M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6';
const stopIcon='M5 5h14v14H5z';
// Native cancellation waits for the microphone to be released. Serialize a
// quick retry (even in a different chat) behind that acknowledgment.
let releasing:Promise<unknown>=Promise.resolve();

function ListeningTime(){
  const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{
    const started=Date.now();
    const timer=window.setInterval(()=>setElapsed(Math.min(60,Math.floor((Date.now()-started)/1000))),1000);
    return ()=>window.clearInterval(timer);
  },[]);
  return <time aria-hidden="true">{elapsed===60?'1:00':'0:'+String(elapsed).padStart(2,'0')} / 1:00</time>;
}

// This hook can change the draft only. The composer retains its usual Send
// path, including the provider, attachments and action confirmation checks.
export function useDictation({field,owner,disabled,change}:Options){
  const local=typeof window!=='undefined'&&window.__STUDIO_OS__==='windows'&&!window.__TAURI__?.preview;
  const current=useRef<Request>();
  const latest=useRef({owner,disabled,change});
  latest.current={owner,disabled,change};
  const [phase,setPhase]=useState<'idle'|'starting'|'listening'|'finishing'>('idle');
  const [error,setError]=useState('');
  const [preview,setPreview]=useState('');
  const active=phase!=='idle';

  function abort(){
    const request=current.current;
    if(!request)return;
    current.current=undefined;
    request.off.forEach(off=>off());
    if(request.started)releasing=call('cancel_dictation',{requestId:request.id}).catch(()=>{});
  }
  function cancel(){
    abort();
    setPreview('');
    setPhase('idle');
  }
  useEffect(()=>{
    setPhase('idle');setError('');setPreview('');
    return abort;
  },[owner,disabled]);
  useEffect(()=>{
    if(!local||disabled)return;
    const shortcut=(e:KeyboardEvent)=>{
      if(e.target!==field.current||e.repeat||e.altKey||e.isComposing||e.defaultPrevented||
        !e.ctrlKey||!e.shiftKey||e.key.toLowerCase()!=='m')return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[local,owner,disabled,phase]);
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

  function toggle(){
    const request=current.current;
    if(!request){void dictate();return}
    if(phase==='starting'){cancel();return}
    if(request.finishing)return;
    request.finishing=true;
    setPhase('finishing');
    void call('finish_dictation',{requestId:request.id}).catch(()=>{
      if(current.current!==request)return;
      cancel();
      setError('Could not finish dictation. Retry the microphone.');
    });
  }

  async function dictate(){
    const input=field.current;
    if(!local||!input||disabled||current.current)return;
    input.focus();
    setError('');
    const request:Request={id:crypto.randomUUID(),off:[],started:false};
    current.current=request;
    setPhase('starting');
    const valid=()=>current.current===request&&latest.current.owner===owner&&!latest.current.disabled&&field.current===input;
    try{
      await releasing;
      if(!valid())return;
      const ready=await window.__TAURI__.event.listen('dictation-ready',({payload}:{payload:string})=>{
        if(valid()&&payload===request.id&&!request.finishing)setPhase('listening');
      });
      if(!valid()){ready();return}
      request.off.push(ready);
      const update=await window.__TAURI__.event.listen('dictation-preview',({payload}:{payload:[string,string]})=>{
        if(valid()&&payload?.[0]===request.id&&typeof payload[1]==='string')setPreview(payload[1]);
      });
      if(!valid()){update();return}
      request.off.push(update);
      request.started=true;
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
        request.off.forEach(off=>off());
        setPreview('');
        setPhase('idle');
      }
    }
  }
  const listening=phase==='listening';
  const label=phase==='starting'?'Cancel dictation':phase==='finishing'?'Finishing dictation':listening?'Stop dictation':'Dictate message';
  const hint=active?listening?'Stop and add text to your draft (Ctrl+Shift+M). Esc discards it.':label:
    'Dictate with your microphone (Ctrl+Shift+M). Audio stays on this device. Review the text before sending.';
  const button=local&&<button type="button" className="iconbtn voice-mic" aria-label={label} aria-pressed={active}
    aria-keyshortcuts="Control+Shift+M" title={hint} disabled={disabled||phase==='finishing'}
    onMouseDown={e=>e.preventDefault()} onClick={toggle}>
    <Icon size={17} d={listening?stopIcon:active?ICONS.x:microphone}/>
    <span>{listening?'Stop':phase==='starting'?'Cancel':phase==='finishing'?'Ending…':'Dictate'}</span>
  </button>;
  const status=active?<div className="voice-status" role="status" data-ready={listening}>
    <span aria-hidden="true"/>
    {phase==='starting'?'Starting microphone…':listening?'Listening':'Finishing dictation…'}
    {listening&&<ListeningTime/>}
    <button type="button" title="Discard dictation (Esc)" onClick={cancel}>Cancel</button>
    {listening&&<div className="voice-preview">{preview.length>160?'…'+preview.slice(-160):
      preview||'Speak, then press Stop to add text to your draft.'}</div>}
  </div>:error?<div role="alert" className="voice-status">{error}
    <button type="button" onClick={toggle} disabled={disabled}>Retry</button>
    <button type="button" onClick={()=>setError('')}>Dismiss</button></div>:null;
  return {button,status,active};
}
