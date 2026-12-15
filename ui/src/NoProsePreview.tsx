import {useMemo,useState} from 'react';
import {noProse,noProseEnabled,previewRequest} from './noProse';
import {CopyText} from './CopyText';

export function useNoProse(id:number,value:string,disabled:boolean,draft:(text:string)=>void){
  const [on,setOn]=useState(()=>noProseEnabled(id));
  const [open,setOpen]=useState(false);
  const [error,setError]=useState(false);
  const command=previewRequest(value);
  const explicit=command!==undefined;
  const input=command??value.trim();
  const result=useMemo(()=>noProse(input),[input]);
  const expanded=explicit||open;
  const visible=explicit||!!input&&(!!result.parts.length||open);
  function toggle(){
    try{
      localStorage.setItem('no-prose-'+id,on?'off':'on');
      setOn(!on);setError(false);
    }catch{setError(true)}
  }
  const setting=<button type="button" className="chat-toggle" disabled={disabled} aria-pressed={on} onClick={toggle}
    title="Trim filler in agent requests locally. Chat history keeps your words. Type /no-prose for a preview.">{on?'✓ Trim filler':'Trim filler'}</button>;
  const preview=<>
    {error&&<div role="alert" className="director-error">Could not save the cleanup preference. The previous setting still applies.</div>}
    {visible&&<section className="brief-preview" aria-label="No prose preview">
      <header>
        <button type="button" aria-expanded={expanded} disabled={explicit} onClick={()=>setOpen(!open)}>
          {expanded?'▾':'▸'} {explicit?'Local preview':on?'Agent input':'Preview cleanup'}
          {!!result.saved&&<span> · {result.saved} bytes shorter</span>}
        </button>
        {expanded&&!!input&&<CopyText value={result.text} label="Copy brief"/>}
      </header>
      {expanded&&<div className="brief-body">
        {!input?<p>Type a request after /no-prose to preview it here.</p>:
          result.parts.length?result.parts.map((p,i)=><div className="brief-part" key={i}><b>{p.kind}</b><span>{p.text}</span></div>):
          <p>Kept as written. No safe cuts found.</p>}
        <small>{explicit?'Preview only. Press Enter to keep editing without sending.':on?'Only the agent input changes. Your message stays in chat.':'Trim filler is off. The original will be sent.'}</small>
      </div>}
    </section>}
  </>;
  function previewOnly(){
    if(explicit){
      setOpen(true);
      draft(command);
      return true;
    }
    setOpen(false);
    return false;
  }
  return {explicit,previewOnly,setting,preview};
}
