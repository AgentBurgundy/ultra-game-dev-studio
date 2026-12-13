import {useEffect,useState} from 'react';
import {Icon,ICONS} from './kit';

export function CopyText({value,label='Copy'}:{value:string;label?:string}){
  const [note,setNote]=useState('');
  useEffect(()=>{
    if(!note)return;
    const timer=setTimeout(()=>setNote(''),2400);
    return ()=>clearTimeout(timer);
  },[note]);
  async function copy(){
    try{await navigator.clipboard.writeText(value);setNote('Copied')}
    catch{setNote('Copy unavailable')}
  }
  return <button className="copy-text" onClick={copy} aria-live="polite">
    <Icon size={13} d={note==='Copied'?ICONS.check:'M8 8h12v13H8zM15 5V3H4v13h1'}/>{note||label}
  </button>;
}
