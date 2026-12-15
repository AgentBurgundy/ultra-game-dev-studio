import { useEffect, useRef, useState } from 'react';
import { ICONS, Icon, fmt } from './kit';
import { UsagePanel, reportedCost } from './usage';
import { coverage, projectCoverage, pendingWorkers } from './workerAccounts';
import type { Ledger, ProjectTotal } from './types';

/** Usage and cost live behind one small button in the top bar. The numbers are
 *  per project: the popover names the active project and lists every project's
 *  spend, and the available models sit next to it. */
export function UsageButton({
  ledger,
  projectName,
  totals,
  activeProjectId,
  models,
  currentModel,
  onSelectProject,
  running,
  refresh,
}: {
  ledger: Ledger | null;
  projectName: string | null;
  totals: ProjectTotal[];
  activeProjectId: number | null;
  models: string[];
  currentModel: string | null;
  onSelectProject: (id: number) => void;
  running:number;
  refresh:()=>Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const latest=useRef(refresh);
  latest.current=refresh;
  useEffect(()=>{
    if(open||running)void latest.current();
    if(open&&running){
      const timer=window.setInterval(()=>void latest.current(),5000);
      return ()=>clearInterval(timer);
    }
  },[open,running,activeProjectId]);
  const pending=ledger?pendingWorkers(ledger):0;

  return (
    <div className="usagewrap" ref={wrap}>
      <button
        className={'costpill' + (open ? ' open' : '')}
        onClick={() => setOpen((v) => !v)}
        title={projectName ? 'Usage and cost for ' + projectName : 'Usage and cost'}
        aria-label="Usage and cost"
        aria-expanded={open}
      >
        <Icon d={ICONS.coins} size={14} />
        <b>{!ledger?'…':!ledger.total_turns&&pending?'Pending':reportedCost(projectCoverage(ledger))}</b>
        {!!pending&&<i className="usage-pending" title={pending+' workers awaiting usage reports'}/>}
        <span>est.</span>
      </button>

      {open && (
        <div className="usagepop">
          <div className="usagehead">
            <span className="usageproject">{projectName ?? 'No project selected'}</span>
            {ledger && ledger.total_turns > 0 && (
              <span className="chip">{fmt(ledger.total_turns)} turns</span>
            )}
          </div>

          <UsagePanel ledger={ledger} projectId={activeProjectId} />

          {models.length > 0 && (
            <div className="connmodels">
              <span className="flabel">connected models</span>
              <div className="chiprow">
                {models.map((m) => (
                  <span key={m} className={'chip' + (m === currentModel ? ' ok' : '')}>
                    {m}
                  </span>
                ))}
              </div>
            </div>
          )}

          {totals.length > 0 && (
            <div className="projtotals">
              <span className="flabel">cost by project</span>
              {totals.map((t) => (
                <button
                  key={t.project_id}
                  className={'prow' + (t.project_id === activeProjectId ? ' on' : '')}
                  onClick={() => onSelectProject(t.project_id)}
                  title={'Switch to ' + t.name}
                >
                  <span className="pname">{t.name}</span>
                  <span className="pturns">{fmt(coverage(t).priced_turns)}/{fmt(t.turns)} priced</span>
                  <span className="pcost">{reportedCost(coverage(t))}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
