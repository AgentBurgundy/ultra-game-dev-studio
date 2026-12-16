import {useEffect,useMemo,useRef,useState} from 'react';
import {customAgentsChanged,customLimits,customRoles,readCustomAgents,writeCustomAgents,type CustomAgent} from './customAgents.ts';
import {Icon,ICONS} from './kit';
import {Portrait} from './pixel';
import {roleOf} from './specialists';
import './custom-agents.css';

export function useCustomAgents(projectId:number){
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    const refresh=()=>setVersion(v=>v+1);
    window.addEventListener(customAgentsChanged,refresh);
    window.addEventListener('storage',refresh);
    return ()=>{
      window.removeEventListener(customAgentsChanged,refresh);
      window.removeEventListener('storage',refresh);
    };
  },[]);
  return useMemo(()=>readCustomAgents(projectId),[projectId,version]);
}

type Props={projectId:number;draft?:(agent:CustomAgent)=>void};
export function CustomAgents(props:Props){
  const [open,setOpen]=useState(false);
  return <>
    <button className="deck-btn manage-agents" type="button" aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      <Icon d={ICONS.spark}/>Custom agents
    </button>
    {open&&<Manager key={props.projectId} {...props} close={()=>setOpen(false)}/>}
  </>;
}

function newProfile():CustomAgent{
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
  return {id:'custom-'+id,name:'',role:'code',description:'',prompt:'',enabled:false};
}

function Manager({projectId,draft,close}:Props&{close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const agents=useCustomAgents(projectId);
  const [editing,setEditing]=useState<CustomAgent>();
  const [deleting,setDeleting]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{dialog.current?.showModal()},[]);
  useEffect(()=>{
    dialog.current?.scrollTo(0,0);
    dialog.current?.querySelector<HTMLElement>(editing?'input[name="name"]':'.new-agent')?.focus();
  },[editing?.id]);
  function edit(agent?:CustomAgent){
    setError('');setDeleting('');setEditing(agent);
  }
  function save(next:CustomAgent[]){
    try{writeCustomAgents(projectId,next);edit()}
    catch(e){setError(e instanceof Error?e.message:String(e))}
  }
  function replace(agent:CustomAgent){
    save(agents.some(a=>a.id===agent.id)?agents.map(a=>a.id===agent.id?agent:a):[...agents,agent]);
  }
  const full=agents.length>=customLimits.agents;
  return <dialog ref={dialog} className="inspector custom-agents" aria-label="Custom agents"
    onCancel={e=>{e.preventDefault();if(editing||deleting)edit();else close()}}>
    <div className="inspector-body brief-form">
      <button type="button" className="deck-x" aria-label="Close custom agents" onClick={close}><Icon d={ICONS.x}/></button>
      <div className="sheet-head"><div><small>Game roster</small>
        <h2>{editing?(agents.some(a=>a.id===editing.id)?'Edit agent':'New agent'):'Custom agents'}</h2>
      </div></div>
      {editing?<form className="brief-form custom-agent-editor" onSubmit={e=>{e.preventDefault();replace(editing)}}>
        <div className="fields">
          <label>Name<input name="name" aria-label="Name" required autoComplete="off" maxLength={customLimits.name} placeholder="Movement coach"
            value={editing.name} onChange={e=>setEditing({...editing,name:e.target.value})}/></label>
          <label>Base specialist<select aria-label="Base specialist" value={editing.role}
            onChange={e=>setEditing({...editing,role:e.target.value})}>
            {customRoles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
          </select></label>
        </div>
        <p>Director uses this specialist’s model settings, file rules and permissions.</p>
        <label>When to use<input aria-label="When to use" required maxLength={customLimits.description}
          placeholder="Tune jumps, air control and landing feedback in platformers."
          value={editing.description} onChange={e=>setEditing({...editing,description:e.target.value})}/></label>
        <label>Custom prompt<small>{editing.prompt.length.toLocaleString()} / {customLimits.prompt.toLocaleString()}</small>
          <textarea aria-label="Custom prompt" required rows={6} maxLength={customLimits.prompt}
            placeholder="Measure jump height and time to apex. Preserve the existing control bindings and compare the same jump at two frame rates."
            value={editing.prompt} onChange={e=>setEditing({...editing,prompt:e.target.value})}/>
        </label>
        <label className="budget-queue"><input type="checkbox" aria-label="Let Director assign" checked={editing.enabled}
          onChange={e=>setEditing({...editing,enabled:e.target.checked})}/>Let Director assign</label>
        <p>{editing.enabled?'Director can choose this agent using its name, base specialist and description. Only the assigned worker receives the custom prompt.':'Launch this agent yourself from the Command deck. Director won’t see it when planning.'}</p>
        {error&&<p role="alert">{error}</p>}
        <div className="deck-actions"><button className="deck-btn" type="button" onClick={()=>edit()}>Cancel</button>
          <button type="submit" className="launch">Save agent</button></div>
      </form>:<>
        <p>Save specialist prompts locally for this game. You can launch any agent from the Command deck and choose which ones Director can assign.</p>
        <div className="custom-agent-toolbar">
          <button className="launch new-agent" disabled={full} onClick={()=>edit(newProfile())}><Icon d={ICONS.plus}/>New agent</button>
          <small>{agents.length} / {customLimits.agents} saved · {agents.filter(a=>a.enabled).length} available to Director</small>
        </div>
        {error&&<p role="alert">{error}</p>}
        <div className="custom-agent-list">{agents.map(a=>
          <article key={a.id}>
            <div className="custom-agent-heading"><Portrait role={a.role} size={32}/>
              <div><strong>{a.name}</strong><small>{roleOf(a.role).name}</small></div>
              <button className="deck-btn" aria-label={'Edit '+a.name} onClick={()=>edit(a)}>Edit</button>
              <button className="deck-btn" aria-label={'Delete '+a.name} title="Delete agent" onClick={()=>setDeleting(a.id)}><Icon d={ICONS.trash}/></button>
            </div>
            <p>{a.description}</p>
            {a.id===deleting?<div className="custom-agent-confirm">
              <p>Remove {a.name} from this game? Existing task history will stay.</p>
              <button className="deck-btn" onClick={()=>setDeleting('')}>Cancel</button>
              <button className="stop" onClick={()=>save(agents.filter(item=>item.id!==a.id))}>Confirm delete</button>
            </div>:<div className="custom-agent-toolbar">
              <label className="budget-queue"><input type="checkbox" aria-label={'Let Director assign '+a.name} checked={a.enabled}
                onChange={e=>replace({...a,enabled:e.target.checked})}/>Let Director assign</label>
              {draft&&<button className="deck-btn" onClick={()=>{close();draft(a)}}>Draft task</button>}
            </div>}
          </article>)}</div>
      </>}
    </div>
  </dialog>;
}
