import {useState} from 'react';
import type {PendingEdit} from './planEdits';
import type {Assignment} from './staffing';
import {stepName,taskSummary} from './workflow';

export function PlanChange({pending,items,disabled,resolve}:{
  pending:PendingEdit;items:Assignment[];disabled:boolean;resolve:(slots?:number[])=>void;
}){
  const [selected,setSelected]=useState<number[]>([]);
  const candidates=items.filter(item=>pending.candidates.includes(item.slot));
  const current=candidates.filter(t=>selected.includes(t.slot));
  return <fieldset className="prepare-assets" disabled={disabled}>
    <legend>Pending change</legend>
    <p>{pending.edit.revise}</p>
    <p>{pending.reason}</p>
    {candidates.map(t=><p key={t.slot}><label>
      <input type="checkbox" checked={selected.includes(t.slot)} onChange={e=>setSelected(e.target.checked?
        [...selected,t.slot]:selected.filter(slot=>slot!==t.slot))}/>
      <span>{items.indexOf(t)+1}. {stepName(t)} · {taskSummary(t)}{t.scope&&<code>{t.scope}</code>}</span>
    </label></p>)}
    <button type="button" className="deck-btn" disabled={!current.length}
      onClick={()=>resolve(current.map(t=>t.slot))}>Apply to selected</button>{' '}
    <button type="button" className="deck-btn" onClick={()=>resolve()}>Dismiss change</button>
  </fieldset>;
}
