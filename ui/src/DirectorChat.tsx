import {useEffect,useRef,useState} from 'react';
import {Artwork,Banner,brandDraft,type Branding} from './branding';
import {fields,keys,getDetails,saveDetails,intent,type Details,type Key} from './design';
import {buildEngine,requestedEngine,saveEngine,seedAnswers,shouldInterview,type Answers} from './planning';
import {TeamModels} from './TeamModels';
import {PlanningCard} from './PlanningCard';
import {ConceptReview,DirectorPlan} from './director';
import type {Builds} from './useBuilds';
import type {DirectorState} from './useDirector';
import {DirectorAssets,frames,artFile} from './DirectorAssets';
import type {Draft,GameIndex} from './game';
import {ENGINES,roleOf} from './specialists';
import {Glyph} from './PixelBrand';
import {Portrait} from './pixel';
import {Icon,ICONS} from './kit';
import {Markdown} from './markdown';
import type {ConnectInfo,Project} from './types';
import './director-chat.css';

const starters=[
  ['Expand my idea','Help me expand this idea into a game. Give me two distinct directions and recommend the stronger one. My idea is '],
  ['Design the core loop','Walk me through the first minute of play. What does the player do, what makes it satisfying, and what makes them play again? '],
  ['Surprise me','Pitch three original game concepts that a small team could prototype in a week. Give each one a surprising mechanic.'],
];
type Props={
  index:GameIndex|null;refresh:()=>void;builds:Builds; director:DirectorState; project:Project|null; detected:string; art:Branding;
  models:Record<string,ConnectInfo>; working:boolean; assign:(draft:Draft)=>void;
  create:()=>void; rescan:()=>void; scanning:boolean;connectModels?:()=>void;
};
const panelIcon='M3 4h18v16H3zM15 4v16';
export function DirectorChat({index,refresh,builds,director:d,project,detected,art,models,working,assign,create,rescan,scanning,connectModels}:Props){
  const id=project?.id??0;
  const [details,setDetails]=useState(()=>getDetails(id));
  const [engine,setEngine]=useState(()=>localStorage.getItem('engine-'+id)||'Auto');
  const [interview,setInterview]=useState<'edit'|'ask'>();
  const [pane,setPane]=useState('Details');
  const testing=builds.board.running.some(j=>j.spec.role==='review');
  const captures=frames(index);
  const fileCount=index?.entries.filter(artFile).length??0;
  const [saveError,setSaveError]=useState('');
  const [open,setOpen]=useState(()=>localStorage.getItem('details-open')!=='no');
  const [confirmClear,setConfirm]=useState(false);
  const [undo,setUndo]=useState<Details>();
  const [saved,setSaved]=useState(false);
  const scroll=useRef<HTMLDivElement>(null);
  const composer=useRef<HTMLTextAreaElement>(null);
  const stick=useRef(true);
  const {lines,draft}=d.thread;
  const actual=buildEngine(engine,details.planning,detected);
  const options=Array.from(new Set([...(d.session?.models||[]),...(models[d.provider]?.models||[]),d.thread.model].filter(Boolean)));
  const review=builds.pending;
  const current=builds.active?builds.board.rows.find(j=>j.id===builds.active!.id):review??builds.paused;
  const workingIds=builds.active?Object.values(builds.active.links):[];
  const specialists=builds.board.running.filter(j=>workingIds.includes(j.id));
  const teamStatus=specialists.some(j=>j.approvals.length)?'Waiting for permission':
    specialists.length===1?roleOf(specialists[0].spec.role).name+' working':
    specialists.length?specialists.length+' specialists working':current?.status==='review'?'Checking the build':'Planning';
  const unlisted=current&&!lines.some(l=>l.planId===current.id);
  const showTeam=()=>scroll.current?.querySelector('[data-plan="'+current?.id+'"]')?.scrollIntoView({block:'start'});
  const showReview=()=>{stick.current=true;if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight};
  const empty=!lines.length&&!d.pending&&!current;
  const ready=!!draft.trim()&&!!d.selected&&!d.busy;
  const queued=useRef(false);
  useEffect(()=>{
    if(project&&lines[lines.length-1]?.queued&&d.selected&&!d.busy&&!queued.current){
      queued.current=true;
      void d.send(details,actual,lines[lines.length-2]?.text);
    }
  },[project,lines,d.selected]);
  const suggest=lines[lines.length-1]?.suggestions;
  const changes=keys.filter(k=>suggest?.[k]&&details[k]?.trim()!==suggest[k]);
  const title=details.title?.trim()||project?.name||'Untitled game';
  const toggle=(show:boolean)=>{setOpen(show);localStorage.setItem('details-open',show?'yes':'no')};
  useEffect(()=>{if(review){if(!draft)composer.current?.blur();showReview();refresh()}},[review?.id]);
  const status=interview?'Planning the game':review?'Waiting for art review':d.phase==='starting'?'Starting…':builds.active?teamStatus:d.phase==='connecting'?'Connecting…':d.phase==='closing'?'Disconnecting…':d.phase==='thinking'?'Thinking…':
    builds.paused?'Build paused':d.selected?d.selected.name:scanning?'Finding providers…':'Choose a provider';
  useEffect(()=>{
    if(stick.current&&scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;
  },[lines,d.partial,d.pending,d.error,builds.active?.id,builds.active?.references.length,builds.board.rows.map(j=>j.id+j.status+j.approvals.length).join()]);
  useEffect(()=>{
    const el=scroll.current;
    if(!el)return;
    const observer=new ResizeObserver(()=>{if(stick.current)el.scrollTop=el.scrollHeight});
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const el=composer.current;
    if(el){el.style.height='auto';el.style.height=Math.min(152,Math.max(60,el.scrollHeight))+'px'}
  },[draft,open]);
  useEffect(()=>{if(!d.busy&&!confirmClear&&!review)composer.current?.focus()},[d.busy,confirmClear]);
  function save(next:Details){
    setDetails(next);setUndo(undefined);
    try{saveDetails(id,next);setSaved(true);setSaveError('')}
    catch{setSaveError('Could not save these details. Check local storage.')}
  }
  function apply(updates:Details){
    setPane('Details');
    save({...details,...updates});setUndo(details);toggle(true);
  }
  function send(){
    if(!ready)return;
    setConfirm(false);stick.current=true;
    if(shouldInterview(intent(draft),draft,!!details.planning,!!current||!!builds.lastBuild)){
      setInterview('ask');return;
    }
    const explicit=requestedEngine(draft);
    if(explicit&&explicit!==engine){
      try{saveEngine(id,explicit);setEngine(explicit)}catch{setSaveError('Could not save the engine.');return}
    }
    void d.send(details,buildEngine(explicit||engine,details.planning,detected));
  }
  function finishInterview(a:Answers){
    const {engine:choice='Auto',...planning}=a;
    const next={...details,planning};
    try{saveEngine(id,choice);saveDetails(id,next)}
    catch{setSaveError('Could not save the game plan.');return}
    setEngine(choice);setDetails(next);setSaved(true);setSaveError('');setUndo(undefined);
    setInterview(undefined);
    if(interview==='ask')void d.send(next,buildEngine(choice,planning,detected));
  }
  const edit=(k:Key)=>{
    const [label,placeholder,maxLength]=fields[k];
    const input={'aria-label':label,value:details[k]||'',placeholder:k==='title'?title:placeholder,maxLength,
      onChange:(e:{target:{value:string}})=>save({...details,[k]:e.target.value})};
    return <label key={k}>{label}{maxLength<=100?<input {...input}/>:<textarea {...input} rows={k==='loop'||k==='notes'?3:2}/>}</label>;
  };
  return <section className={'director-room'+(open?' with-details':'')} aria-label="Director chat">
    <div className="director-pane">
      <header className="director-bar" data-busy={d.busy||!!specialists.length}>
        <Portrait role="orchestrator" size={34}/>
        <div className="director-name"><strong>Director</strong><small role="status">{status}</small></div>
        {d.session&&<button className="iconbtn" disabled={d.busy} onClick={()=>void d.disconnect()} title="Disconnect Director" aria-label="Disconnect Director"><Icon d={ICONS.power}/></button>}
        <div className="director-actions">
          {specialists.length>0&&<div className="on-shift" aria-hidden="true">
            {specialists.slice(0,4).map(j=><span key={j.id} title={roleOf(j.spec.role).name} data-busy={!j.approvals.length}><Portrait role={j.spec.role} size={23}/></span>)}
          </div>}
          <button className="deck-btn" onClick={()=>{toggle(true);setPane(pane==='Models'&&open?'Details':'Models')}}>Team models</button>
          {review&&<button className="deck-btn" onClick={showReview}>Review art</button>}
          {current&&!review&&<button className="deck-btn" onClick={showTeam}>View team</button>}
          {builds.active&&<button className="deck-btn stop-team" disabled={builds.active.stopped} onClick={()=>{void builds.stop(builds.active!).catch(e=>builds.board.setError(String(e)))}}>Stop team</button>}
          {lines.length>0&&!d.busy&&!builds.active&&<button className="iconbtn" title="Clear Director chat" aria-label="Clear Director chat" onClick={()=>setConfirm(!confirmClear)}><Icon d={ICONS.trash}/></button>}
          {!project&&<button className="deck-btn" onClick={create} disabled={d.busy}><Icon d={ICONS.plus}/>Create project</button>}
          {!open&&<button className="deck-btn" onClick={()=>toggle(true)}><Icon d={panelIcon}/>Game details</button>}
        </div>
      </header>
      {confirmClear&&<div className="director-confirm">Clear this chat? Your game details will stay.
        <button className="deck-btn" onClick={()=>setConfirm(false)}>Cancel</button>
        <button className="deck-btn" onClick={()=>{setConfirm(false);void d.clear()}}>Clear chat</button>
      </div>}
      {interview?<PlanningCard initial={seedAnswers(interview==='ask'?draft:'',engine,details.planning)}
        action={interview==='edit'?'Save choices':intent(draft)==='chat'?'Send idea':!project?'Choose project':intent(draft)==='plan'?'Plan only':'Start build'}
        cancel={()=>setInterview(undefined)} finish={finishInterview}/>:<>
      <div className="director-log" role="log" ref={scroll} onScroll={e=>{
        const el=e.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<90;
      }}>
        {empty?<div className="director-intro">
          <div className="director-cover"><Banner art={art}/></div>
          <div className="director-kicker">{art.icon&&<img src={art.icon} alt=""/>}{project?title:'New concept'}</div>
          <h1>{lines.length===0&&details.pitch?'Where should we take it next?':'What game do you want to make?'}</h1>
          <p>Share an idea or say “build a prototype”. I’ll bring in the artists, developers and playtesters.</p>
          <div className="idea-buttons">{starters.map(([label,seed],i)=>
            <button key={label} className="deck-btn" onClick={()=>{d.draft(seed+draft);composer.current?.focus()}}><Glyph name={['wand','loop','dice'][i]} size={16}/>{label}</button>)}</div>
        </div>:<div className="director-messages">
          {lines.map((line,i)=>{
            const plan=line.planId&&builds.board.rows.find(j=>j.id===line.planId);
            if(line.planId&&lines.slice(i+1).some(l=>l.planId===line.planId))return null;
            return <article key={i} className={'dir-'+line.who}>
              {line.who==='director'?<><Portrait role="orchestrator" size={30}/><div>
                {plan?<DirectorPlan job={plan} builds={builds} inChat/>:<Markdown text={line.planId?'This plan is in your earlier task history.':line.text}/>}
              </div></>:line.text}
            </article>;
          })}
          {!d.busy&&changes.length>0&&<details className="suggested-details">
            <summary>{changes.length} suggested {changes.length===1?'edit':'edits'} to game details</summary>
            {changes.map(k=><div key={k}><span><b>{fields[k][0]}</b>{suggest![k]}</span>
              <button className="deck-btn" aria-label={'Apply '+fields[k][0]} onClick={()=>apply({[k]:suggest![k]})}>Apply</button></div>)}
            {changes.length>1&&<button className="deck-btn" onClick={()=>apply(Object.fromEntries(changes.map(k=>[k,suggest![k]])))}>Apply all suggestions</button>}
          </details>}
          {d.pending&&<><article className="dir-you">{d.pending}</article>
            <article className="dir-director"><Portrait role="orchestrator" size={30}/><div>{d.partial?<Markdown text={d.partial}/>:<span className="typing">{status}</span>}</div></article></>}
          {unlisted&&<DirectorPlan job={current} builds={builds} inChat/>}
          {review&&<ConceptReview key={review.id} job={review} builds={builds}/>}
        </div>}
      </div>
      <div className="director-compose">
        {project&&(testing||captures.length>0)&&<button className="watch-qa" onClick={()=>{toggle(true);setPane('Playtests')}}>
          <Icon d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6" size={15}/>{testing?'Playtesting':'Playtest gallery'} · {captures.length} screenshot{captures.length===1?'':'s'}
        </button>}
        {(d.error||d.storageError)&&<div className="director-error" role="alert">{d.error||d.storageError}</div>}
        {!d.selected&&!scanning&&<div className="director-error">Choose an installed provider. If one is missing, check its CLI and sign-in. <button className="deck-btn" onClick={rescan}>Rescan</button></div>}
        <div className="director-box">
          <textarea ref={composer} aria-label="Message the Director" rows={2} maxLength={8000} disabled={d.busy}
            placeholder={empty?'Describe your game idea…':review?'Ask about the art or say “approve the concept”':builds.paused?'Say “keep going” to resume, or tell me what to change':builds.active?'Ask about progress or direct the team':'Ask a question or say “build it”'} value={draft}
            onChange={e=>d.draft(e.target.value)} onKeyDown={e=>{
              if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}
            }}/>
          <div className="director-tools">
            <select aria-label="Director provider" disabled={d.busy} value={d.provider} onChange={e=>void d.choose(e.target.value)}>
              {!d.selected&&<option value={d.provider} disabled>{scanning?'Scanning…':'Choose provider'}</option>}
              {d.available.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            {options.length>0&&<select aria-label="Director model" disabled={d.busy} value={d.thread.model} onChange={e=>void d.choose(d.provider,e.target.value)}>
              <option value="">{d.session?.current_model&&!d.thread.model?d.session.current_model:'Provider default'}</option>
              {options.map(m=><option value={m} key={m}>{m}</option>)}
            </select>}
            {d.phase==='thinking'?<button className="stop" onClick={()=>void d.disconnect()}>Stop</button>:
              <button disabled={!ready} className="launch send-director" onClick={send}>Send <Icon d={ICONS.send}/></button>}
          </div>
        </div>
        <div className="director-foot">{project?'Build requests run agents in this folder. ':''}Chat and details go to {d.selected?.name||'the selected provider'}.</div>
      </div>
      </>}
    </div>
    {open&&<aside className="game-details" aria-label="Game details">
      <div className="details-heading"><Glyph name={pane==='Details'?'details':pane==='Assets'?'files':'verify'} size={20}/><h2>{pane==='Models'?'Team models':pane==='Details'?'Game details':pane==='Assets'?'Project assets':'Playtest gallery'}</h2>
        <button className="iconbtn" aria-label="Hide game details" title="Hide game details" onClick={()=>toggle(false)}><Icon d={panelIcon} size={17}/></button>
      </div>
      <div className="director-tabs">{(project?['Details','Models','Assets','Playtests']:['Details','Models']).map(label=><button key={label} aria-pressed={pane===label} onClick={()=>setPane(label)}>
        {label}{label==='Assets'&&fileCount>0&&<small>{fileCount}</small>}{label==='Playtests'&&captures.length>0&&<small>{captures.length}</small>}
      </button>)}</div>
      {pane==='Models'?<TeamModels id={id} connect={project?connectModels:undefined} providers={builds.catalog(d.provider)} director={{agent:d.provider,model:d.thread.model||null}}/>:project&&pane!=='Details'?<DirectorAssets key={pane} id={id} index={index} tests={pane==='Playtests'} testing={testing} refresh={refresh} ask={text=>{d.draft(text);composer.current?.focus()}}/>:<><div className="details-scroll">
        {project?<Artwork art={art} working={working} create={()=>assign(brandDraft(title,lines,d.provider))}/>:<div className="concept-note"><Portrait role="concept" size={31}/>Create a project to save your game files and start making concept art.</div>}
        <button className="deck-btn interview-link" disabled={d.busy||!!interview||!!builds.active} onClick={()=>setInterview('edit')}>{details.planning?'Edit game plan':'Plan with Director'}</button>
        {details.planning?.release&&<small>{[details.planning.release,details.planning.portal,details.planning.sdk].filter(Boolean).join(' · ')}</small>}
        {edit('title')}
        <label>Engine<select aria-label="Engine" value={engine} disabled={!!interview} onChange={e=>{
          const v=e.target.value;try{saveEngine(id,v);setEngine(v);setSaved(true)}catch{setSaveError('Could not save the engine.')}
        }}>{ENGINES.map(v=><option key={v} value={v}>{v==='Auto'&&actual!=='Auto'?'Auto · '+actual:v}</option>)}</select></label>
        <div className="details-pair">{edit('genre')}{edit('platform')}</div>
        {keys.slice(3).map(edit)}
      </div>
      <div className="details-footer" role="status">{saveError||<><Icon d={ICONS.check}/>{saved?'Saved locally':'Changes save automatically'}</>}
        {undo&&<button className="deck-btn" onClick={()=>save(undo)}>Undo</button>}
      </div></>}
    </aside>}
  </section>;
}
