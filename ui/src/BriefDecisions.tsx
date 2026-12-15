import {useId,useMemo,useState} from 'react';
import type {GameIndex} from './game';
import type {Details} from './design';
import {decisionLimits,maxPins,recordDecision,type Decision,type DecisionDraft} from './gameDecisions';
import {inventory,sourceCandidate} from './projectInventory';
import './brief-decisions.css';

type Props={details:Details;save:(next:Details)=>void};
export function GameSource({index,details,save}:Props&{index:GameIndex}){
  const list=useId();
  const [query,search]=useState('');
  const files=useMemo(()=>index.entries.filter(e=>sourceCandidate(e)&&e.path.length<=512),[index]);
  const state=inventory(index,details.gameEntry);
  if(!state.source&&!details.gameEntry)return null;
  const selected=files.find(e=>e.path===query);
  const matches=files.filter(e=>e.path.toLowerCase().includes(query.toLowerCase())).slice(0,50);
  return <details className="brief-decisions">
    <summary>{state.selected?'Game source selected':details.gameEntry?'Game source missing':state.game?'Game source detected':'Source found · Identify game'}</summary>
    <p>{state.target?'Scene or entry candidate found.':'No standard launch target detected.'} Playability needs a separate check.</p>
    {details.gameEntry&&<div>{!state.selected&&<strong>Missing · </strong>}{details.gameEntry}
      <button className="deck-btn" onClick={()=>save({...details,gameEntry:undefined})}>Clear selection</button></div>}
    <p>Identify your game for the Director by choosing an indexed file. This does not launch it.</p>
    <label>Game source path<input list={list} value={query} placeholder="Search files" onChange={e=>search(e.target.value)}/></label>
    <datalist id={list}>{matches.map(e=><option value={e.path} key={e.path}/>)}</datalist>
    <button className="deck-btn" disabled={!selected||query===state.selected} onClick={()=>{
      if(selected){save({...details,gameEntry:selected.path});search('')}
    }}>Use this file</button>
  </details>;
}

const blank={rule:'',scope:'',reason:''};
export function BriefDecisions({details,save}:Props){
  const [draft,change]=useState<DecisionDraft>(blank);
  const [replace,setReplace]=useState<number>();
  const [error,setError]=useState('');
  const records=details.decisions??[];
  const pins=records.filter(d=>d.state==='pinned'),history=records.filter(d=>d.state!=='pinned');
  function reset(){change(blank);setReplace(undefined);setError('')}
  function create(state:'pinned'|'rejected'){
    try{save({...details,decisions:recordDecision(records,draft,state,replace)});reset()}
    catch(e){setError(String(e))}
  }
  function decision(d:Decision){
    return <div className="brief-decision" key={d.id}>
      <small>#{d.id} · {d.scope}{d.replaces?' · replaces #'+d.replaces:''}{d.state!=='pinned'?' · '+d.state:''}</small>
      <strong>{d.rule}</strong>
      {d.reason&&<p>{d.reason}</p>}
      {d.state==='pinned'&&<div>
        <button className="deck-btn" onClick={()=>{change({rule:d.rule,scope:d.scope,reason:d.reason});setReplace(d.id);setError('')}}>Replace</button>
        <button className="deck-btn" onClick={()=>{
          save({...details,decisions:records.map(x=>x.id===d.id?{...x,state:'retired'}:x)});
          if(replace===d.id)reset();
        }}>Retire</button>
      </div>}
    </div>;
  }
  return <details className="brief-decisions">
    <summary>Design decisions · {pins.length} pinned</summary>
    <p>Only pinned decisions join the next brief. Pin up to {maxPins}. Retired and rejected choices stay in local history.</p>
    {pins.map(decision)}
    <label>{replace?'Replacement for #'+replace:'Decision'}<textarea rows={2} maxLength={decisionLimits.rule} value={draft.rule}
      placeholder="Keep the camera level on landing" onChange={e=>change({...draft,rule:e.target.value})}/></label>
    <label>Applies to<input maxLength={decisionLimits.scope} value={draft.scope} placeholder="Whole game"
      onChange={e=>change({...draft,scope:e.target.value})}/></label>
    <label>Reason<input maxLength={decisionLimits.reason} value={draft.reason} placeholder="Keep the next rooftop visible"
      onChange={e=>change({...draft,reason:e.target.value})}/></label>
    <div><button className="deck-btn" disabled={!draft.rule.trim()} onClick={()=>create('pinned')}>{replace?'Replace decision':'Pin decision'}</button>
      {replace?<button className="deck-btn" onClick={reset}>Cancel</button>:
        <button className="deck-btn" disabled={!draft.rule.trim()} onClick={()=>create('rejected')}>Save as rejected</button>}</div>
    {error&&<small role="alert">{error}</small>}
    {!!history.length&&<details><summary>History · {history.length}</summary>{history.reverse().map(decision)}</details>}
  </details>;
}
