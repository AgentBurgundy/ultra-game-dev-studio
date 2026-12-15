import {useState} from 'react';
import type {Job} from './specialists';
import {byRoute,feedbackForm,importSessions,playerRetest,type PlayerSession} from './playerFeedback';

export function PlayerSessions({job,prepare}:{job:Job;prepare?:(text:string)=>void}){
  const key='feedback-'+job.spec.project_id+'-'+job.id;
  const build=typeof job.spec.qa?.buildId==='string'&&job.spec.qa.buildId||'playtest-'+job.id+'-'+job.started;
  const [sessions,setSessions]=useState<PlayerSession[]>(()=>{
    try{return importSessions(JSON.parse(localStorage.getItem(key)||'[]'),[])}
    catch{return []}
  });
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  function save(next:PlayerSession[]){
    if(next.length)localStorage.setItem(key,JSON.stringify(next));
    else localStorage.removeItem(key);
    setSessions(next);
  }
  function download(){
    try{
      const url=URL.createObjectURL(new Blob([feedbackForm(build)],{type:'text/html;charset=UTF-8'}));
      const a=document.createElement('a');
      a.href=url;a.download='playtest-'+job.id+'-feedback.html';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){setNotice(String(e))}
  }
  async function load(files:File[]){
    if(!files.length||busy)return;
    setBusy(true);
    try{
      if(files.length>300||files.some(f=>f.size>16000))throw Error('Choose up to 300 player files of 16 KB each.');
      const next=importSessions(sessions,await Promise.all(files.map(f=>f.text())));
      save(next);
      setNotice((next.length-sessions.length)+' new sessions · '+next.length+' saved locally');
    }catch(e){setNotice(String(e))}
    finally{setBusy(false)}
  }
  return <details className="qa-sessions">
    <summary>Player feedback files · {sessions.length} local</summary>
    <p>Include the offline form with the game. Each player returns one anonymous JSON file per attempt. Build ID · {build}</p>
    {!job.spec.qa?.buildId&&<p>This ID identifies the playtest. Studio has no fingerprint for these game files.</p>}
    <button className="deck-btn" onClick={download}>Save offline form</button>
    <label>Import player files<input type="file" accept=".json" multiple disabled={busy} onChange={e=>{
      const files=Array.from(e.currentTarget.files||[]);
      e.currentTarget.value='';
      void load(files);
    }}/></label>
    {notice&&<p role="status">{notice}</p>}
    {byRoute(sessions).map(group=>{
      const first=group[0],current=first.build===build;
      const retest=playerRetest(job.id,build,group);
      return <details key={JSON.stringify([first.build,first.route])}>
        <summary>{first.route} · {group.length} {group.length===1?'attempt':'attempts'}{current?'':' · other build '+first.build}</summary>
        {group.map(s=><div key={s.id}>
          <p>{s.friction}</p><small>Retry · {s.retry}</small>
          <small>{s.share?'Player permits sharing for a retest':'Private · excluded from agent drafts'}</small>
          <button type="button" className="deck-btn" disabled={busy} onClick={()=>{
            try{save(sessions.filter(x=>x!==s));setNotice('Removed from this device.')}
            catch{setNotice('Couldn’t update local feedback.')}
          }}>Remove from device</button>
        </div>)}
        {retest&&prepare&&<>
          <p>Include the first {Math.min(5,group.filter(s=>s.share).length)} consenting observations. Review the draft before sending.</p>
          <button className="deck-btn" onClick={()=>prepare(retest)}>Draft retest with these observations</button>
        </>}
      </details>;
    })}
  </details>;
}
