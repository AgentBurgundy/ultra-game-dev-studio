import {useMemo,useState} from 'react';
import { ICONS, Icon, SEGMENTS, fmt, usd } from './kit';
import {budgetNotice,coverage,pendingWorkers,projectCoverage,workerBreakdown,workerSummary} from './workerAccounts';
import type { Ledger } from './types';
import './usage.css';

export function reportedCost(row:ReturnType<typeof coverage>){
  if(!row.turns)return '—';
  if(row.estimated_usd===null)return row.missing_turns?'Unknown':'Unpriced';
  const amount=row.estimated_usd>0&&row.estimated_usd<0.0001?'<$0.0001':usd(row.estimated_usd);
  return amount+(row.priced_turns<row.turns?' + ?':'');
}
function duration(seconds:number){
  return seconds>=60?Math.floor(seconds/60)+'m '+seconds%60+'s':seconds+'s';
}
function download(summary:ReturnType<typeof workerSummary>){
  const link=document.createElement('a');
  link.download='studio-usage.json';
  link.href=URL.createObjectURL(new Blob([JSON.stringify(summary,null,2)],{type:'application/json'}));
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
function Attempts({ledger,projectId}:{ledger:Ledger;projectId:number}){
  const [open,setOpen]=useState(false);
  const [limit,setLimit]=useState(12);
  const [filter,setFilter]=useState('all');
  const calculate=()=>workerSummary(ledger,projectId,key=>localStorage.getItem(key));
  const summary=useMemo(()=>open?calculate():null,[ledger,projectId,open]);
  const view=useMemo(()=>summary&&workerBreakdown(summary,filter),[summary,filter]);
  return <section className="usage-attempts">
    <div>{!!ledger.attempts?.length&&<button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?'Hide':'View'} worker attempts ({ledger.attempts?.length??0})
    </button>}
    <button type="button" title="Export the whole project’s cost summary without prompts or paths" onClick={()=>download(summary??calculate())}>Export JSON</button></div>
    {summary&&view&&<>
      <p>Each subtotal includes retries. Studio counts applied patches, approved art, imported trials and outputs kept in completed builds as accepted.</p>
      {filter==='all'&&summary.other_usage.turns>0&&<p>Chat and earlier usage · {reportedCost(summary.other_usage)} · {summary.other_usage.priced_turns}/{summary.other_usage.turns} priced</p>}
      <select aria-label="Filter worker costs" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(12)}}>
        <option value="all">All workers</option>
        <option value="accepted">Accepted changes</option>
        <option value="retries">Assignments with retries</option>
        <option value="trials">Test lab trials</option>
        <optgroup label="Build">
          {Array.from(new Set(summary.changes.flatMap(c=>c.build_id===null?[]:[c.build_id]))).map(id=>
            <option key={id} value={'build/'+id}>Build #{id}</option>)}
        </optgroup>
        <optgroup label="Role">
          {Array.from(new Set(summary.changes.map(c=>c.role))).sort().map(role=>
            <option key={role} value={'role/'+role}>{role}</option>)}
        </optgroup>
      </select>
      <div><span>{view.attempts} {view.attempts===1?'attempt':'attempts'} · {duration(view.seconds)} completed</span><b>{reportedCost(view)}</b></div>
      {view.changes.slice(0,limit).map(change=><article key={change.attempts[0].job_id}>
        <div><strong>{change.role}</strong><b>{reportedCost(change)}</b></div>
        <small>{change.trial??(change.build_id?'Build #'+change.build_id:'Standalone')} · {duration(change.completed_seconds)} completed
          {change.accepted_job_id!==null&&<em> · Accepted #{change.accepted_job_id}</em>}</small>
        {change.attempts.map(a=><div key={a.job_id} className="usage-attempt">
          <span>{a.attempt>1?'Retry '+(a.attempt-1)+' · ':''}#{a.job_id} · {a.result}
            <small>{a.seconds!==null?duration(a.seconds)+' · ':''}{a.turns?a.priced_turns+'/'+a.turns+' priced':a.result==='Running'?'Awaiting usage':'No usage report'}
              {!!a.missing_turns&&' · '+a.missing_turns+' missing'}{!!a.unpriced_turns&&' · '+a.unpriced_turns+' unpriced'}</small></span>
          <b>{reportedCost(a)}</b>
        </div>)}
      </article>)}
      {view.changes.length>limit&&<button type="button" onClick={()=>setLimit(limit+12)}>Show more</button>}
    </>}
  </section>;
}

export function UsagePanel({ledger,projectId}:{ledger:Ledger|null;projectId:number|null}) {
  if(!ledger)return <p className="emptynote">Waiting for usage data…</p>;
  const total=ledger.total_cost_usd;
  const report=projectCoverage(ledger);
  const pending=pendingWorkers(ledger);
  const budget=projectId?Number(localStorage.getItem('budget-'+projectId)):0;
  const queue=budget>0&&localStorage.getItem('budget-queue-'+projectId)==='on';
  const notice=budgetNotice(budget,total,report.unpriced_turns,report.missing_turns,queue);

  return (
    <section className="block">
      <div className="blockhead">
        <span className="blocktitle">
          <Icon d={ICONS.coins} size={13} />
          Usage &amp; cost
        </span>
        {budget>0&&<span className="chip">{usd(budget)} limit</span>}
      </div>

      {ledger.total_turns>0&&<div className="costhero">
        <div className="costlabel">reported estimate</div>
        <div className="costvalue">{reportedCost(report)}</div>
        <div className="costsub">{fmt(report.priced_turns)} of {fmt(report.turns)} turns priced at published list prices</div>
        {!!report.unpriced_turns&&<small>{report.unpriced_turns} with unknown prices</small>}
        {!!report.missing_turns&&<small>{report.missing_turns} missing usage reports</small>}
      </div>}
      {!!pending&&<p className="warnnote">{pending} active {pending===1?'worker has':'workers have'} yet to report usage. This work can increase the estimate{budget>0?' beyond the limit':''}.</p>}
      {notice&&<p className="warnnote">{notice}</p>}
      {!!projectId&&(ledger.total_turns>0||!!ledger.attempts?.length)&&<Attempts key={projectId} ledger={ledger} projectId={projectId}/>}
      {ledger.total_turns === 0 ? (
        <p className="emptynote">No turns recorded for this project yet.</p>
      ) : (
        <>
          {report.missing_turns<report.turns&&<div className="tiles">
            <div className="tile">
              <span>input</span>
              <b>{fmt(ledger.total_input)}</b>
            </div>
            <div className="tile">
              <span>output</span>
              <b>{fmt(ledger.total_output)}</b>
            </div>
            <div className="tile">
              <span>cache read</span>
              <b>{fmt(ledger.total_cache_read)}</b>
            </div>
            <div className="tile">
              <span>cache write</span>
              <b>{fmt(ledger.total_cache_write)}</b>
            </div>
          </div>}

          {total > 0 && (
            <div className="split">
              <div className="splitbar">
                {ledger.rows
                  .filter((r) => r.cost_usd > 0)
                  .map((r, i) => (
                    <span
                      key={i}
                      style={{
                        width: (r.cost_usd / total) * 100 + '%',
                        background: SEGMENTS[i % SEGMENTS.length],
                      }}
                      title={r.model + ' ' + usd(r.cost_usd)}
                    />
                  ))}
              </div>
              <div className="splitlegend">cost share by model</div>
            </div>
          )}

          <div className="modelrows">
            {ledger.rows.map((r, i) => {
              const color = SEGMENTS[i % SEGMENTS.length];
              const pct = total > 0 && r.cost_usd > 0 ? (r.cost_usd / total) * 100 : 0;
              const row=coverage(r);
              return (
                <div className="mrow" key={i}>
                  <div className="mrowtop">
                    <span className="swatch" style={{ background: color }} />
                    <span className="mmodel" title={r.model}>
                      {r.model}
                    </span>
                    <span className="mcost">{reportedCost(row)}</span>
                  </div>
                  <div className="mbar">
                    <span style={{ width: pct + '%', background: color }} />
                  </div>
                  <div className="msub">
                    {r.agent} · {row.priced_turns}/{r.turns} priced
                    {!!row.missing_turns&&' · '+row.missing_turns+' missing'}
                    {!!row.unpriced_turns&&' · '+row.unpriced_turns+' unpriced'}
                    {row.missing_turns<row.turns&&' · in '+fmt(r.input_tokens)+' · out '+fmt(r.output_tokens)}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="footnote">
            Estimates use published API prices for reported tokens. Subscription charges may differ.
          </p>
        </>
      )}
    </section>
  );
}
