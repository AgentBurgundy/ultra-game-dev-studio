import {useState} from 'react';
import {roleTitle,ticket} from './board.ts';
import {applyRoutes,distribute,slots,type Route} from './machinePolicy.ts';
import type {Session} from './types';

export function Routes({s,close}:{s:Session;close:()=>void}){
  const fleet=s.fleet!;
  const [rows,set]=useState(()=>distribute(s.space,fleet.machines));
  const [error,fail]=useState('');
  const pool=fleet.machines.filter(m=>slots(s.space,m)>0);
  const count=rows.filter(row=>row.key).length;
  function patch(id:string,values:Partial<Route>){
    set(current=>current.map(r=>r.id===id?{...r,...values}:r));
    fail('');
  }
  async function submit(){
    fail('');
    try{
      await s.change('Routed '+count+' assignment'+(count===1?'':'s')+' to team machines',copy=>applyRoutes(copy,fleet.machines,rows));
      close();
    }catch(e){fail(e instanceof Error?e.message:String(e))}
  }
  return <div className="ct-routes ct-editor">
    <p>Spread independent assignments across free slots. Each machine reviews its own prompts and starts its own workers. Source files stay in your checkouts.</p>
    {!pool.length&&<p className="ct-notice">No free slots. In Cloud sync, select a provider and save availability on each computer. Keep Cloud &amp; Teams open on both.</p>}
    {rows.map(({id,key,provider})=>{
      const t=ticket(s.space,id),host=pool.find(m=>m.key===key);
      return <div className="ct-route-row" key={id}>
        <div><small>{roleTitle(s.space,t.role)}</small><strong>{t.title}</strong><code>{t.scope||'Read only'}</code></div>
        <label>Machine<select disabled={s.busy} value={key} onChange={e=>{
          const machine=pool.find(m=>m.key===e.target.value);
          patch(id,{key:e.target.value,provider:machine?.providers[0]??''});
        }}>
          <option value="">Leave open</option>
          {key&&!host&&<option value={key} disabled>Unavailable</option>}
          {pool.map(m=><option key={m.key} value={m.key}>{m.name}{m.key===fleet.key?' (here)':''} · {slots(s.space,m)} free</option>)}
        </select></label>
        <label>Provider<select disabled={!host||s.busy} value={provider} onChange={e=>patch(id,{provider:e.target.value})}>
          {!host?.providers.includes(provider)&&<option value={provider}>{provider?'Unavailable':'—'}</option>}
          {host?.providers.map(p=><option key={p} value={p}>{s.agents.find(a=>a.id===p)?.name||p}</option>)}
        </select></label>
      </div>
    })}
    {error&&<p role="alert">{error}</p>}
    <div className="ct-actions"><b>{count} of {rows.length} selected</b>
      <button className="ct-btn" disabled={s.busy} onClick={()=>{set(distribute(s.space,fleet.machines));fail('')}}>Rebalance</button>
      <button className="ct-btn ct-primary" disabled={!count||s.busy||!s.writable} onClick={()=>void submit()}>Send to machines</button>
    </div>
  </div>
}
