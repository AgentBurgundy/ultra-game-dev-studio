import {useState} from 'react';
import {CopyText} from './CopyText';
import {call} from './game';
import {checkSessionState,sessionResult,sessionText} from './robloxSessionCheck';

type Session={id:string;file:string};
export function RobloxSession({projectId,missing}:{projectId:number;missing:string[]}){
  const [session,save]=useState<Session>();
  const [place,select]=useState('');
  const [busy,wait]=useState(false);
  const [problem,fail]=useState('');
  const [result,show]=useState<ReturnType<typeof sessionResult>>();
  async function perform(action:()=>Promise<void>){
    if(busy)return;
    wait(true);fail('');show(undefined);
    try{await action()}catch(e){fail(String(e))}finally{wait(false)}
  }
  async function inspect(){
    if(!session||!place.trim())return;
    const studio=place.trim();
    const read=(name:string)=>call<Parameters<typeof sessionText>[0]>('studio_tool',{projectId,name,args:{studio_id:studio}});
    checkSessionState(await read('get_studio_state'),studio);
    const observed=sessionResult(session.id,sessionText(await read('get_console_output')));
    checkSessionState(await read('get_studio_state'),studio);
    show(observed);
  }
  return <details className="asset-detail">
    <summary>Check local spawn, input and reset</summary>
    {!!missing.length&&<p role="status">Live checks unavailable. Missing or incompatible tools · {missing.join(', ')}. The place load check still runs separately.</p>}
    {!session?<><p>Use a trusted .rbxlx file or Rojo project. Studio adds a temporary test script to a local copy. Playing it executes the game’s scripts. Leave the copy unpublished.</p>
      <button type="button" className="deck-btn" disabled={busy||!!missing.length} onClick={()=>void perform(async()=>{
        save(await call<Session>('prepare_roblox_session',{projectId,remove:null}));
      })}>Create local test copy</button></>:<>
      <p>Open this copy in Roblox Studio and start local Play. Press J after spawning, then reset the character. Keep Play running for the check.</p>
      <code style={{overflowWrap:'anywhere'}}>{session.file}</code> <CopyText value={session.file} label="Copy path"/>
      <p>Use the place list above to find this test copy’s Studio ID.</p>
      <div className="game-actions">
        <label>Test copy Studio ID<input disabled={busy} value={place} onChange={e=>{select(e.target.value);show(undefined);fail('')}}/></label>
        <button className="launch" type="button" disabled={busy||!!missing.length||!place.trim()} onClick={()=>void perform(inspect)}>Check live session</button>
        <button className="deck-btn" type="button" disabled={busy} onClick={()=>void perform(async()=>{
          await call('prepare_roblox_session',{projectId,remove:session.id});save(undefined);select('');
        })}>Remove test copy</button>
      </div>
      {result&&<p role="status">{result.seen} of 4 · {result.detail}</p>}
      <p>Stop Play and close the copy without saving before removing it. The test covers a temporary input event. Verify game-specific actions separately.</p>
    </>}
    {problem&&<p className="deck-error" role="alert">{problem}</p>}
  </details>
}
