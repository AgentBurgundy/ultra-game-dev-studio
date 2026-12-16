import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {call,type Entry,type GameIndex} from './game';
import {captured} from './captures';

function usable(entry:Entry){
  return captured(entry)&&entry.bytes>0&&entry.bytes<=25*1024*1024&&
    /\.(?:png|jpe?g|webp)$/i.test(entry.path)&&!/[\\:\0]/.test(entry.path)&&
    entry.path.split('/').every(p=>p&&p!=='.'&&p!=='..');
}
export function latestGameFrame(game?:GameIndex|null):Entry|undefined{
  return game?.entries.filter(usable).sort((a,b)=>
    (b.modified??0)-(a.modified??0)||b.path.localeCompare(a.path,undefined,{numeric:true}))[0];
}

// Only the open lab reads capture metadata, and only on request. The native
// lookup checks the capture directories, avoiding a full game rescan per poll.
export function useGameFrame(projectId:number|null|undefined,game?:GameIndex|null){
  const initial=useMemo(()=>latestGameFrame(game),[game]);
  const [frame,setFrame]=useState<{id:number;entry?:Entry}>();
  const [watching,setWatch]=useState<number>(),[busy,setBusy]=useState(false),[error,fail]=useState('');
  const following=!!projectId&&watching===projectId;
  const follow=useCallback((on:boolean)=>setWatch(on&&projectId?projectId:undefined),[projectId]);
  const generation=useRef(0);
  const reading=useRef<Promise<Entry|undefined>>();
  const indexed=useRef(initial);
  indexed.current=initial;
  const latest=frame&&frame.id===projectId?frame.entry:initial;
  useEffect(()=>{
    setWatch(undefined);fail('');setBusy(false);setFrame(undefined);
    return ()=>{generation.current++;reading.current=undefined};
  },[projectId]);
  const refresh=useCallback(async()=>{
    if(!projectId)return;
    if(reading.current)return reading.current;
    const token=generation.current;
    const scan=async()=>{
      setBusy(true);
      try{
        const found=await call<Entry|null>('latest_game_frame',{projectId});
        if(token!==generation.current)return;
        // The index can also include a nested checkout's screenshot folder.
        const fallback=indexed.current;
        const nested=fallback&&!/^(?:playtests?\/captures|(?:saved\/)?screenshots?)\//i.test(fallback.path);
        const indexedFrame=nested||window.__TAURI__?.preview?fallback:undefined;
        const entry=found&&usable(found)&&(!indexedFrame||(found.modified??0)>=(indexedFrame.modified??0))?found:indexedFrame;
        setFrame(old=>old?.id===projectId&&old.entry?.path===entry?.path&&
          old.entry?.modified===entry?.modified&&old.entry?.bytes===entry?.bytes?old:{id:projectId,entry});
        fail('');return entry;
      }catch{
        if(token!==generation.current)return;
        fail('Couldn’t refresh game captures. Check the project folder or open a screenshot.');
        return indexed.current;
      }finally{
        if(token===generation.current){reading.current=undefined;setBusy(false)}
      }
    };
    reading.current=scan();
    return reading.current;
  },[projectId]);
  useEffect(()=>{
    if(!following||!projectId)return;
    const poll=()=>{if(!document.hidden)void refresh()};
    const timer=window.setInterval(poll,2000);
    document.addEventListener('visibilitychange',poll);
    poll();
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',poll)};
  },[projectId,following,refresh]);
  return {latest,following,follow,error,refresh,busy};
}
