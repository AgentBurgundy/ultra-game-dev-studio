import {getDetails} from './design';
import {loadArt} from './attachments';
import {briefConflicts,parseTeamBrief,savedEngine,type Checkout,type TeamBrief} from './team';
import type {Project} from './types';
import './team.css';

export function readBrief(text?:string|null){
  if(!text)return;
  try{return parseTeamBrief(text)}catch{return}
}
export function CheckoutSummary({checkout:c}:{checkout:Checkout}){
  const groups=[['Merge conflicts',c.conflicts],['Missing submodules',c.missing],['Git LFS pointers without asset data',c.pointers]] as const;
  const problems=c.issues.length+groups.reduce((sum,[,files])=>sum+files.length,0);
  if(!c.branch&&!c.partial&&!problems)return null;
  return <section className="team-card team-status" aria-label="Checkout checks">
    <strong>{c.branch?'Git · '+c.branch:'Project scan'}</strong>
    {problems>0?<p className="team-warning">Restore required Git LFS assets, initialize the required submodules or resolve conflicts in your Git client. Rescan here, then choose Continue build to recheck blocked work. Studio never fetches during inspection.</p>:
      <p>{c.partial?'Partial scan':'No conflicts, missing submodules or pointer-only assets detected.'}</p>}
    {groups.map(([label,files])=>!!files.length&&<details key={label} open><summary>{label} · {files.length}</summary>
      <div className="team-scroll">{files.map(file=><code key={file}>{file}</code>)}</div></details>)}
    {c.issues.map(s=><p key={s} className="team-warning">{s}</p>)}
    {c.partial&&<small>Scan limits reached. Check deeper game folders separately.</small>}
  </section>;
}
export function BriefPreview({brief,project,checkout}:{brief:TeamBrief;project?:Project;checkout:Checkout}){
  const conflicts=project?briefConflicts(getDetails(project.id),savedEngine(project.id),loadArt(project.id),brief):[];
  const missing=brief.references.filter(ref=>!checkout.assets.includes(ref));
  return <>
    <strong>Team brief · {brief.design.title||'Untitled'} · {brief.engine}</strong>
    <p>Review the shared fields, pinned rules and reference paths. Applying updates these local choices. Your private notes and provider setup stay on this computer.</p>
    {!!conflicts.length&&<p className="team-warning">Replaces local choices for {conflicts.join(', ')}.</p>}
    {!!missing.length&&<p className="team-warning">Unavailable references will be skipped · {missing.join(', ')}</p>}
    <details open={!!conflicts.length}><summary>Inspect StudioBrief.json</summary><pre>{JSON.stringify(brief,null,2)}</pre></details>
  </>;
}
