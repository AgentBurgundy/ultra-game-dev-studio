import {ProvidedArt,SentFiles,useAttachments} from './AttachmentTray';
import {isArt} from './attachments';
import {assetOrder,assetRole} from './assetInstall';
import {useNoProse} from './NoProsePreview';
import {useDictation} from './Dictation';
import {PlayerSettings} from './PlayerSettings';
import {readPinnedBaseline,writePinnedBaseline} from './reportPin';
import {explicitBaselineId} from './qaBaseline';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Artwork,Banner,brandDraft,type Branding} from './branding';
import {detailsEvent,direction,fields,keys,getDetails,parseReply,saveDetails,saveInterviewDetails,type DetailChange,type Details,type Key} from './design';
import {finished,stepName} from './workflow';
import {layoutIssue,planEngine,recoveryDraft} from './buildReadiness';
import {roleNames,type Destination} from './directorTools';
import {screens,type Screen} from './searchIndex';
import {buildEngine,engineEvent,saveEngine,seedAnswers,readInterview,type Answers,type Interview} from './planning';
import {nextSteps} from './iteration';
import {appendDraft,draftLimit} from './directorAction';
import {TeamModels} from './TeamModels';
import {PlanningCard} from './PlanningCard';
import {ConceptReview,DirectorPlan} from './director';
import {ActivityPane,ActivityStrip} from './AgentActivity';
import type {Builds} from './useBuilds';
import type {DirectorState} from './useDirector';
import {DirectorAssets,frames,artFile} from './DirectorAssets';
import type {Draft,GameIndex} from './game';
import {ENGINES,roleOf} from './specialists';
import {customIdentity} from './customAgents.ts';
import {CopyText} from './CopyText';
import {Glyph} from './PixelBrand';
import {Portrait} from './pixel';
import {Icon,ICONS} from './kit';
import {Markdown} from './markdown';
import type {ConnectInfo,Project} from './types';
import './director-chat.css';
import {Cinematics} from './SceneRoom';
import {EngineControls} from './EngineControls';
import type {Policy} from './enginePolicy';
import {EngineReadiness} from './EngineReadiness';
import {inventory} from './projectInventory';
import {BriefDecisions,GameSource} from './BriefDecisions';
import {DetailsDivider} from './studioLayout';
import {useConversationFind} from './ConversationFind';
import './conversation.css';

function AssetRequest({text}:{text:string}){
  const order=assetOrder(text);
  if(!order)return <>{text}</>;
  const artist=roleOf(assetRole(order.recipe)!).name;
  return <div className="director-asset">
    <strong>{order.recipe==='motion-clip'?'Retarget clip · '+artist:order.recipe.replace(/-/g,' ')+' · '+(order.source==='Create'?artist:'Use original')}</strong>
    {order.path&&<code>{order.path}</code>}
    <span>{order.placement}</span>
    <details><summary>Asset description</summary><p>{text.split(/\r?\n/).slice(5).join('\n')}</p></details>
  </div>;
}

const starters=[
  ['Expand my idea','Explore two directions','wand','Help me expand this idea into a game. Give me two distinct directions and recommend the stronger one. My idea is '],
  ['Design the core loop','Plan the first minute','loop','Walk me through the first minute of play. What does the player do, what makes it satisfying, and what makes them play again? '],
  ['Surprise me','Pitch three prototypes','dice','Pitch three original game concepts that a small team could prototype in a week. Give each one a surprising mechanic.'],
];
const designStarters=[
  ['Guide me','One question at a time','wand','Help me design a game from scratch. Ask one question at a time and give me a few choices.'],
  ['I have a setting','Find a way to play in it','map','Help me find a fun thing for players to do in this setting: '],
  ['Surprise me','Try two unusual ideas','dice','Suggest two unusual things a player could do in a game. Let me pick one to explore.'],
];
const stepHints=['Refine the first minute','Introduce a challenge','Check the latest build'];
const setupStep=['Check setup','code','Check the engine prerequisites and project files on this machine. Tell me what is ready, what is missing and how to fix it.'] as const;
const planStep=['Plan a prototype','deck','Plan a small, playable prototype of our current idea for review. Include a first playable scene and how we will test it.'] as const;
const buildStep=['Check progress','deck','Inspect the current build and the team’s reports. What can I play now, what is still running and what needs my attention?'] as const;
const recoverStep=['Diagnose blockers','deck','Inspect the paused build, the project files and failed assignments. What is blocking progress and what is the shortest way to recover without losing completed work?'] as const;
type Props={
  index:GameIndex|null;refresh:()=>void;builds:Builds; director:DirectorState; project:Project|null; detected:string; art:Branding;
  models:Record<string,ConnectInfo>; working:boolean; assign:(draft:Draft)=>void;
  navigate?:(page:Screen)=>void;create:()=>void; rescan:()=>void; scanning:boolean;connectModels?:()=>void;openMotion?:(query:string)=>void;
  focusMode:boolean;setFocusMode:(active:boolean)=>void;openTour:()=>void;
};
const panelIcon='M3 4h18v16H3zM15 4v16';
export function DirectorChat({index,refresh,builds,director:d,project,detected,art,models,working,assign,navigate,create,rescan,scanning,connectModels,openMotion,focusMode,setFocusMode,openTour}:Props){
  const id=project?.id??d.thread.id;
  const [details,setDetails]=useState(()=>getDetails(id));
  const [engine,setEngine]=useState(()=>localStorage.getItem('engine-'+id)||'Auto');
  const [engineMode,setEngineMode]=useState<Policy>();
  const [interview,setInterview]=useState(()=>readInterview(id,d.thread.draft));
  useEffect(()=>{
    const sync=()=>setEngine(localStorage.getItem('engine-'+id)||'Auto');
    window.addEventListener(engineEvent,sync);
    return ()=>window.removeEventListener(engineEvent,sync);
  },[id]);
  const [away,setAway]=useState(false);
  const [quick,setQuick]=useState(false);
  const [editAsset,setEditAsset]=useState(false);
  const [notice,setNotice]=useState('');
  const {source,game:existing}=useMemo(()=>inventory(index,details.gameEntry),[index,details.gameEntry]);
  const sourceOnly=source&&!existing;
  const [pane,setPane]=useState('Details');
  const [watch,setWatch]=useState<number>();
  const showActivity=(task:number)=>{setWatch(task);setPane('Activity');toggle(true)};
  const [gallery,setGallery]=useState<{task:number;plan:number}>();
  const testing=builds.board.running.some(j=>j.spec.role==='review');
  const captures=useMemo(()=>frames(index),[index]);
  const showFrames=(task?:number,plan?:number)=>{
    setGallery(task&&plan?{task,plan}:undefined);toggle(true);setPane('Playtests');
  };
  const fileCount=useMemo(()=>index?.entries.filter(artFile).length??0,[index]);
  const [saveError,setSaveError]=useState('');
  const [detailsOpen,setOpen]=useState(()=>localStorage.getItem('details-open')!=='no');
  const open=detailsOpen&&!focusMode;
  const [confirmClear,setConfirm]=useState(false);
  const [undo,setUndo]=useState<Details>();
  const [filled,setFilled]=useState(0);
  useEffect(()=>{
    const filledIn=(event:Event)=>{
      const change=(event as CustomEvent<DetailChange>).detail;
      if(change.id!==id)return;
      setDetails(change.after);setUndo(change.before);setFilled(change.changed.length);setSaveError('');
    };
    window.addEventListener(detailsEvent,filledIn);
    return ()=>window.removeEventListener(detailsEvent,filledIn);
  },[id]);
  const [saved,setSaved]=useState(false);
  const scroll=useRef<HTMLDivElement>(null);
  const composer=useRef<HTMLTextAreaElement>(null);
  const stick=useRef(true);
  const {lines,draft}=d.thread;
  const [pinnedReport,setPinnedReport]=useState(()=>readPinnedBaseline(id));
  function pinReport(ref?:number){writePinnedBaseline(id,ref);setPinnedReport(ref)}
  useEffect(()=>{if(!draft&&!d.busy&&pinnedReport)pinReport()},[draft,d.busy,pinnedReport]);
  const cleanup=useNoProse(id,draft,d.busy,d.draft);
  const actual=buildEngine(engine,details.planning,detected);
  const pinnedTask=pinnedReport?builds.board.rows.find(j=>j.id===pinnedReport&&j.spec.project_id===id&&j.spec.role==='review'):undefined;
  const options=Array.from(new Set(d.session?.models??models[d.provider]?.models??[]));
  const unavailable=!!d.thread.model&&!options.includes(d.thread.model);
  const review=builds.pending;
  const current=builds.active?builds.board.rows.find(j=>j.id===builds.active!.id):review??builds.paused;
  const currentRun=current&&builds.get(current);
  const specialists=builds.board.running;
  const lastImport=builds.board.rows[0]?.spec.role==='import'?builds.board.rows[0]:undefined;
  const incompleteImport=lastImport&&!specialists.some(j=>j.id===lastImport.id)&&
    (!finished(lastImport)||!Object.keys(parseReply(lastImport.reply).suggestions??{}).length);
  const teamStatus=specialists.some(j=>j.approvals.length)?'Waiting for permission':
    specialists.length===1?(customIdentity(specialists[0].spec.prompt)?.name??roleOf(specialists[0].spec.role).name)+' working':
    specialists.length?specialists.length+' specialists working':current?.status==='review'?'Checking the build':'Planning';
  const unlisted=current&&!lines.some(l=>l.planId===current.id);
  const showTeam=()=>scroll.current?.querySelector('[data-plan="'+current?.id+'"]')?.scrollIntoView({block:'start'});
  const showReview=()=>{stick.current=true;setAway(false);if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight};
  const empty=!lines.length&&!d.pending&&!current;
  const find=useConversationFind({log:scroll,follow:composer,enabled:!empty&&!interview});
  const lastPlanMessage=useMemo(()=>{
    const positions=new Map<number,number>();
    lines.forEach((line,i)=>{if(line.planId)positions.set(line.planId,i)});
    return positions;
  },[lines]);
  const action=d.composer(draft);
  const paused=builds.paused;
  const actions=[current?(paused?recoverStep:buildStep):planStep,setupStep,...(existing?nextSteps:[])];
  const oldItems=paused&&builds.steps(paused,builds.get(paused));
  const blocker=paused&&currentRun&&!currentRun.stopped&&oldItems?.find(step=>{
    const task=builds.board.rows.find(job=>job.id===currentRun.links[step.slot]);
    return task&&!(step.role==='concept'&&currentRun.review)&&
      (currentRun.missing?.[task.id]||(!finished(task)&&['review','failed','interrupted','cancelled'].includes(task.status)));
  });
  const pauseLabel=blocker&&currentRun?stepName(blocker)+' #'+currentRun.links[blocker.slot]+' · Build paused':'Build paused';
  function reviewPause(){
    if(!paused)return;
    const card=scroll.current?.querySelector('[data-plan="'+paused.id+'"]');
    if(!card)return;
    const expand=card.querySelector<HTMLButtonElement>('.team-toggle[aria-expanded=false]');
    if(blocker)expand?.click();
    requestAnimationFrame(()=>{
      const row=blocker?card.querySelector<HTMLButtonElement>('.build-step[data-slot="'+blocker.slot+'"] .step-toggle'):null;
      const target=row||card.querySelector<HTMLButtonElement>('.build-jump[data-kind=attention],.resume-build');
      if(row?.getAttribute('aria-expanded')==='false')row.click();
      target?.focus({preventScroll:true});
      (target??card).scrollIntoView({block:target?'center':'start'});
    });
  }
  const previous=paused&&oldItems&&planEngine(paused,oldItems,detected);
  const incompatible=paused&&previous&&oldItems&&(layoutIssue(previous,oldItems)||actual!=='Auto'&&previous!=='Auto'&&actual!==previous);
  const recoveryTarget=paused&&incompatible?(actual!=='Auto'?actual:recoveryDraft(paused,engine).engine):undefined;
  const asset=assetOrder(draft);
  const needsFile=asset?.source==='Attachment'&&(d.files.length!==1||d.files[0].name!==asset.path);
  useEffect(()=>{if(!draft)setEditAsset(false)},[draft]);
  const voice=useDictation({field:composer,owner:JSON.stringify([id,d.provider,d.thread.model]),
    disabled:d.busy||!!asset||!!interview||confirmClear,
    change:text=>{d.draft(text);setQuick(false);setNotice('')}});
  const ready=!voice.active&&!!(draft.trim()||d.files.length)&&(cleanup.explicit||!!action.motion||!!d.selected&&d.selected.auth!=='signed out')&&!d.busy&&!currentRun?.changing;
  const draftArt=d.files.filter(isArt);
  const media=useAttachments(d.files,d.setFiles,d.busy||!!interview,id);
  async function pinArt(){
    if(!await d.pin())return;
    setPane('Details');toggle(true);
    if(project)refresh();
    else create();
  }
  const queuedRequest=lines[lines.length-1]?.queued?lines[lines.length-2]?.text:undefined;
  function prepare(text:string){
    if(d.busy||interview){setNotice('Finish the current conversation or planning questions first.');return}
    if(asset||assetOrder(text)&&(draft.trim()||d.files.length)){setNotice('Finish the open draft before adding another request.');return}
    const combined=appendDraft(draft,text);
    if(combined===undefined){setNotice('There isn’t room in this draft. Send or shorten it first.');return}
    const ref=explicitBaselineId(text);
    if(ref&&pinnedReport&&ref!==pinnedReport){setNotice('Remove the current comparison first.');return}
    if(ref)pinReport(ref);
    d.draft(combined);setQuick(false);setNotice('');composer.current?.focus();
  }
  function saveInterview(value?:Interview){
    try{
      if(value)localStorage.setItem('interview-'+id,JSON.stringify(value));
      else localStorage.removeItem('interview-'+id);
      setNotice('');
    }catch{setNotice('Could not save the planning draft on this device.')}
  }
  function startInterview(mode:Interview['mode']){
    const request=mode==='ask'?draft:undefined;
    setInterview({mode,page:0,request,answers:seedAnswers(request||'',engine,details.planning)});
    setQuick(false);
  }
  function endInterview(){
    saveInterview();setInterview(undefined);stick.current=true;setAway(false);
  }
  const queued=useRef(false);
  useEffect(()=>{
    if(project&&queuedRequest&&!draft&&!interview&&d.selected&&!d.busy&&!queued.current){
      const pending=d.takeHandoff(queuedRequest);
      if(!pending)return;
      queued.current=true;
      void d.send(details,actual,{queued:pending});
    }
  },[project,lines,d.selected,d.busy]);
  const suggest=lines[lines.length-1]?.suggestions;
  const changes=keys.filter(k=>suggest?.[k]&&details[k]?.trim()!==suggest[k]?.trim());
  const title=details.title?.trim()||project?.name||'Untitled game';
  const toggle=(show:boolean)=>{
    if(show)setFocusMode(false);
    setOpen(show);
    try{localStorage.setItem('details-open',show?'yes':'no')}catch{/* Use this layout for now. */}
  };
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.repeat||e.isComposing||e.altKey||document.querySelector('dialog[open],.cm-editor:focus-within'))return;
      if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='f'){
        e.preventDefault();setFocusMode(!focusMode);
      }else if(focusMode&&e.key==='Escape'&&!voice.active&&!find.open&&!quick&&!confirmClear&&
          !(e.target instanceof HTMLSelectElement)){
        e.preventDefault();setFocusMode(false);
      }
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[focusMode,setFocusMode,voice.active,find.open,quick,confirmClear]);
  useEffect(()=>{if(review){if(!draft)composer.current?.blur();showReview();refresh()}},[review?.id,!!interview]);
  const status=d.operation|| (interview?'Planning the game':currentRun?.changing?'Updating build…':review?'Waiting for art review':d.phase==='starting'?'Starting…':builds.active?teamStatus:d.phase==='connecting'?'Connecting…':d.phase==='closing'?'Disconnecting…':d.phase==='thinking'?'Thinking…':
    currentRun?.stopped?'Build cancelled':paused?pauseLabel:d.selected?d.selected.name:scanning?'Finding providers…':'Choose a provider');
  useEffect(()=>{
    const el=scroll.current;
    if(!empty&&stick.current&&el&&!el.querySelector('.step-feedback'))el.scrollTop=el.scrollHeight;
  },[interview,lines,d.partial,d.pending,d.error,builds.active?.id,builds.active?.references.length,builds.board.rows.map(j=>j.id+j.status+j.approvals.length).join()]);
  useEffect(()=>{
    const el=scroll.current;
    if(!el||empty)return;
    const observer=new ResizeObserver(()=>{if(stick.current&&!el.querySelector('.step-feedback'))el.scrollTop=el.scrollHeight});
    observer.observe(el);
    if(el.firstElementChild)observer.observe(el.firstElementChild);
    return ()=>observer.disconnect();
  },[!!interview,empty]);
  useEffect(()=>{
    const el=composer.current;
    if(!el)return;
    const size=()=>{el.style.height='auto';el.style.height=Math.min(174,Math.max(58,el.scrollHeight))+'px'};
    size();
    let last=el.clientWidth;
    const resize=new ResizeObserver(()=>{if(last!==el.clientWidth){last=el.clientWidth;size()}});
    resize.observe(el);
    return ()=>resize.disconnect();
  },[draft,open,!!interview,editAsset]);
  useEffect(()=>{
    // A reply can arrive while someone is editing the brief or reading a result.
    if(d.busy||confirmClear||review||document.querySelector('dialog[open]'))return;
    if(document.activeElement===document.body||document.activeElement?.matches('.newprojbtn,.idea-draft,.send-director,.nav-link[data-page=director]'))
      composer.current?.focus({preventScroll:true});
  },[d.busy,confirmClear,!!interview]);
  function save(next:Details){
    setDetails(next);setUndo(undefined);setFilled(0);
    try{saveDetails(id,next);setSaved(true);setSaveError('')}
    catch{setSaveError('Could not save these details. Check local storage.')}
  }
  function apply(updates:Details){
    setPane('Details');
    save({...details,...updates});setUndo(details);toggle(true);
  }
  function openStudio(page:Destination){
    if(page==='Worlds'){window.dispatchEvent(new CustomEvent('ultra-world'));return}
    if(page==='Motion'){openMotion?.('');return}
    if(screens.some(([key])=>key===page)){navigate?.(page as Screen);return}
    setGallery(undefined);setWatch(undefined);setPane(page);toggle(true);
  }
  function send(){
    if(!ready)return;
    if(cleanup.previewOnly()){setQuick(false);setNotice('Preview only. Nothing sent.');return}
    setConfirm(false);stick.current=true;setAway(false);setQuick(false);setNotice('');
    void d.send(details,actual,{desktop:{open:openStudio,create}});
  }
  function finishInterview(a:Answers){
    const {engine:choice='Auto',...planning}=a;
    let next:Details;
    try{saveEngine(id,choice);next=saveInterviewDetails(id,planning)}
    catch{setSaveError('Could not save the game plan.');return}
    setEngine(choice);setDetails(next);setSaved(true);setSaveError('');setUndo(undefined);setFilled(0);
    endInterview();
    if(interview?.mode==='ask'){
      if(!d.selected){setNotice('Game plan saved. Choose a provider to continue.');return}
      void d.send(next,buildEngine(choice,planning,detected),{desktop:{open:openStudio,create}});
    }
  }
  const edit=(k:Key)=>{
    const [label,placeholder,maxLength]=fields[k];
    const input={'aria-label':label,value:details[k]||'',placeholder:k==='title'?(project?title:'Optional · name it later'):placeholder,maxLength,
      onChange:(e:{target:{value:string}})=>save({...details,[k]:e.target.value})};
    return <label key={k}>{label}{maxLength<=100?<input {...input}/>:<textarea {...input} rows={k==='loop'||k==='notes'?3:2}/>}</label>;
  };
  const control=project&&<EngineControls projectId={id} engine={actual} ask={prepare} draft={assign} onMode={setEngineMode}/>;
  const brief=direction(details);
  return <section className={'director-room'+(open?' with-details':'')} aria-label="Director chat">
    <div className="director-pane">
      <header className="director-bar" data-busy={d.busy||!!specialists.length}>
        <Portrait role="orchestrator" size={34}/>
        <div className="director-name"><strong>Director</strong><small role="status" title={status} data-state={d.busy?'working':review||paused?'attention':d.session?'connected':'idle'}>
          {paused&&status===pauseLabel?<button className="review-pause" onClick={reviewPause}>{status}</button>:status}
        </small></div>
        {d.session&&<button className="iconbtn" disabled={d.busy} onClick={()=>void d.disconnect()} title="Disconnect Director" aria-label="Disconnect Director"><Icon d={ICONS.power}/></button>}
        <div className="director-actions">
          {specialists.length>1&&<div className="on-shift">
            {specialists.slice(0,4).map(j=><button key={j.id} className="activity-avatar" aria-label={'View '+(customIdentity(j.spec.prompt)?.name??roleOf(j.spec.role).name)+' activity for task '+j.id} title={customIdentity(j.spec.prompt)?.name??roleOf(j.spec.role).name} onClick={()=>showActivity(j.id)}><span data-busy={!j.approvals.length}><Portrait role={j.spec.role} size={23}/></span></button>)}
          </div>}
          {project&&<button className="deck-btn worlds-button" title="World Workshop · Design a 3D level, walk its paths and export it to your game" onClick={()=>window.dispatchEvent(new CustomEvent('ultra-world'))}><Glyph name="map" size={15}/>Worlds</button>}
          <button className="deck-btn team-models" aria-pressed={open&&pane==='Models'} onClick={()=>{toggle(true);setPane(pane==='Models'&&open?'Details':'Models')}}><Icon d="M15 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M16 4a3.5 3.5 0 0 1 0 7m1 3a5 5 0 0 1 5 5v1" size={15}/>Team models</button>
          {review&&<button className="deck-btn" onClick={()=>{if(interview)endInterview();showReview()}}>Review art</button>}
          {current&&!review&&!interview&&<button className="deck-btn" onClick={showTeam}>View team</button>}
          {currentRun&&(builds.active||review)&&<button className="deck-btn stop-team" disabled={currentRun.changing||currentRun.deciding}
            title="Stop all tasks in this build and keep existing files" onClick={()=>{void builds.stop(currentRun).catch(e=>setNotice(String(e)))}}>{currentRun.changing&&currentRun.stopped?'Cancelling…':'Cancel build'}</button>}
          {find.trigger}
          {lines.length>0&&!interview&&!d.busy&&!builds.active&&<button className="iconbtn" title="Clear Director chat" aria-label="Clear Director chat" onClick={()=>setConfirm(!confirmClear)}><Icon d={ICONS.trash}/></button>}
          {!project&&!interview&&<button className="deck-btn save-game-project" onClick={create} disabled={d.busy}><Icon d={ICONS.folder}/>Choose folder</button>}
          {!open&&<button className="deck-btn" onClick={()=>toggle(true)}><Icon d={panelIcon}/>Game details</button>}
          <button className="iconbtn director-focus" aria-label={focusMode?'Exit focus view':'Focus on Director'} aria-pressed={focusMode}
            aria-keyshortcuts="Control+Shift+f Meta+Shift+f" title={focusMode?'Exit focus view · Esc':'Focus on Director · '+(/Mac/.test(navigator.platform)?'⌘':'Ctrl')+' + Shift + F'}
            onClick={()=>setFocusMode(!focusMode)}>
            <Icon d={focusMode?'M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6':'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6'} size={17}/>
            {focusMode&&<span>Exit focus</span>}
          </button>
        </div>
      </header>
      {find.bar}
      {!!specialists.length&&<ActivityStrip running={specialists} selected={pane==='Activity'&&open?watch:undefined} choose={showActivity}/>}
      {confirmClear&&<div className="director-confirm">Clear this chat? Your game details will stay.
        <button className="deck-btn" onClick={()=>setConfirm(false)}>Cancel</button>
        <button className="deck-btn" onClick={()=>{setConfirm(false);void d.clear()}}>Clear chat</button>
      </div>}
      {(notice||interview&&saveError)&&<div role="status" className="director-error">{notice||saveError}
        {notice&&<button className="iconbtn" aria-label="Dismiss notice" onClick={()=>setNotice('')}><Icon d={ICONS.x}/></button>}
      </div>}
      {interview?<PlanningCard initial={interview.answers} startPage={interview.page}
        remember={(answers,page)=>saveInterview({...interview,answers,page})}
        action={interview.mode==='edit'?'Save choices':'Send to Director'}
        cancel={endInterview} finish={finishInterview}/>:<>
      <div className="director-log" role="log" ref={scroll} onScroll={e=>{
        if(empty)return;
        const el=e.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<65;setAway(!stick.current);
      }}>
        {empty?<div className={project?'director-intro':'director-intro new-game-welcome'} data-existing={existing} data-source-only={sourceOnly}>
          <div className="director-cover"><Banner art={art}/>
            <button type="button" className="tour-open" onClick={openTour} title="Take the Studio tour · F1" aria-haspopup="dialog" aria-keyshortcuts="F1">
              <Icon d="M7 4v16l12-8z" size={14}/>Studio tour
            </button>
          </div>
          <div className="director-kicker">{art.icon&&<img src={art.icon} alt=""/>}{project?title:'New game'}</div>
          <h1>{!project?'What game should we make?':existing?'What should we improve next?':sourceOnly?'What should we do with these files?':details.pitch?'Where should we take it next?':'What game do you want to make?'}</h1>
          {incompleteImport&&<p role="status">Project opened. The review returned no game details. <button className="deck-btn" onClick={()=>showActivity(lastImport.id)}>View task</button></p>}
          {!project?<p>Start with a world, a feeling, or one great move. We’ll build the idea together.</p>:existing&&index?<p className="project-facts"><span>{actual==='Auto'?'Existing game':actual}</span>
            <span>{index.entries.length.toLocaleString()}{index.truncated?'+':''} files</span>
            <span>{fileCount} art assets</span><span>{index.profile.checks.length} checks found</span></p>:
            sourceOnly?<p>I found source files here. I can inspect them, or you can choose the game entry in Game details.</p>:
            <p>Share an idea or say “build a prototype”. I’ll bring in the artists, developers and playtesters.</p>}
          {!asset&&<div className="idea-buttons">{(existing?nextSteps.map(([label,icon,text],i)=>[label,stepHints[i],icon,text]):project?starters:designStarters).map(([label,hint,icon,seed])=>
            <button key={label} className="deck-btn" aria-label={label} title={hint+' · Add to draft'} onClick={()=>{
              if(existing){prepare(seed);return}
              const text=seed+(draft&&seed.endsWith('.')?' ':'')+draft;
              if(text.length>draftLimit){setNotice('Shorten the draft before adding a starter.');return}
              d.draft(text);setQuick(false);composer.current?.focus();
            }}><Glyph name={icon} size={24}/><span>{label}<small>{hint}</small></span></button>)}</div>}
        </div>:<div className="director-messages">
          {lines.map((line,i)=>{
            const plan=line.planId&&builds.board.rows.find(j=>j.id===line.planId);
            if(line.planId&&lastPlanMessage.get(line.planId)!==i)return null;
            return <article key={i} className={'dir-'+line.who}>
              {line.who==='director'?<><Portrait role="orchestrator" size={30}/><div>
                {!plan&&<span className="speaker">Director</span>}
                {plan?<DirectorPlan job={plan} builds={builds} inChat prepare={prepare} showFrames={showFrames} inspect={showActivity}/>:<Markdown text={line.planId?'This plan is in your earlier task history.':line.queued&&project?'Project selected. Your request is saved above.':line.text}/>}
                {line.activityId&&builds.board.rows.some(j=>j.id===line.activityId)&&<button className="deck-btn" onClick={()=>showActivity(line.activityId!)}>View activity</button>}
                {typeof line.motionQuery==='string'&&openMotion&&<button className="deck-btn motion-results-button" onClick={()=>openMotion(line.motionQuery!)}><Glyph name="rig" size={16}/>Browse free animations</button>}
                {!line.planId&&<div className="message-tools"><CopyText value={line.text}/></div>}
              </div></>:<><AssetRequest text={line.text}/><SentFiles names={line.files}/><div className="message-tools" aria-label="Message actions">
                <CopyText value={line.text}/>
                <button disabled={d.busy} onClick={()=>prepare(line.text)}>{draft.trim()?'Add to draft':'Reuse'}</button>
              </div></>}
            </article>;
          })}
          {!d.busy&&d.proposal&&<div className="director-choice" role="group" aria-label="Proposed action">
            <button className="launch" onClick={()=>void d.confirmAction()}>{d.proposal.label??(d.proposal.action.tool==='edit'?'Apply to '+roleNames(d.proposal.action.roles):d.proposal.action.tool==='remove'?'Stop '+roleNames([d.proposal.action.role]):d.proposal.action.tool==='cancel'?'Stop build':'Launch game')}</button>
            <button className="deck-btn" onClick={d.dismissAction}>Dismiss</button>
          </div>}
          {!d.busy&&!d.proposal&&paused&&recoveryTarget&&recoveryTarget!=='Auto'&&<div className="director-choice" role="group" aria-label="Replace incompatible plan">
            <div><strong>New build in {recoveryTarget}</strong><small>Preserves existing files and checks approved artwork for reuse.</small></div>
            <button className="launch" disabled={!!draft.trim()||!!d.files.length||!d.selected||d.selected.auth==='signed out'} onClick={()=>void d.replacePlan(paused.id,recoveryTarget)}>Build in {recoveryTarget}</button>
          </div>}
          {!d.busy&&changes.length>0&&<details className="suggested-details">
            <summary>{changes.length} suggested {changes.length===1?'edit':'edits'} to game details</summary>
            {changes.map(k=><div key={k}><span><b>{fields[k][0]}</b>{suggest![k]}</span>
              <button className="deck-btn" aria-label={'Apply '+fields[k][0]} onClick={()=>apply({[k]:suggest![k]})}>Apply</button></div>)}
            {changes.length>1&&<button className="deck-btn" onClick={()=>apply(Object.fromEntries(changes.map(k=>[k,suggest![k]])))}>Apply all suggestions</button>}
          </details>}
          {d.pending&&<><article className="dir-you">{d.pending}<SentFiles names={d.files.map(f=>f.name)}/></article>
            <article className="dir-director"><Portrait role="orchestrator" size={30}/><div>{d.partial?<Markdown text={d.partial}/>:<span className="typing">{status}</span>}</div></article></>}
          {unlisted&&<DirectorPlan job={current} builds={builds} inChat prepare={prepare} showFrames={showFrames} inspect={showActivity}/>}
          {review&&<ConceptReview key={review.id} job={review} builds={builds}/>}
        </div>}
      </div>
      <div className="director-compose" onKeyDown={e=>{
        if(e.key==='Escape'&&!e.nativeEvent.isComposing&&quick){setQuick(false);composer.current?.focus()}
      }}>
        {project&&(testing||captures.length>0)&&<button className="watch-qa" onClick={()=>showFrames()}>
          <Icon d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6" size={15}/>{testing?'Playtesting':'Playtest gallery'} · {captures.length} screenshot{captures.length===1?'':'s'}
        </button>}
        {pinnedReport&&<button className="deck-btn" onClick={()=>pinReport()} aria-label={'Remove comparison with playtest '+pinnedReport} title="Remove the pinned comparison">{project?.name} · {pinnedTask?.spec.engine??actual} · QA #{pinnedReport}{!pinnedTask?' unavailable':actual!=='Auto'&&pinnedTask.spec.engine!==actual?' · different engine':''} ×</button>}
        {(d.error||d.storageError)&&<div className="director-error" role="alert">
          <Icon d={ICONS.warn} size={16}/>
          <span>{(d.error||d.storageError).replace(/^Error:\s*/,'')}</span>
          <CopyText value={d.error||d.storageError}/>
          {d.error&&<button className="iconbtn" aria-label="Dismiss Director error" onClick={d.dismissError}><Icon d={ICONS.x}/></button>}
        </div>}
        {(!d.selected||d.selected.auth==='signed out')&&!scanning&&!action.motion&&<div className="connect-director">
          <Icon d={ICONS.plug} size={16}/><span>{d.selected?'Sign in to '+d.selected.name+' or choose another provider.':'Connect an AI provider to send your first message.'}</span>
          <button className="deck-btn" onClick={connectModels||rescan}>AI providers</button></div>}
        {quick&&!asset&&<div className="quick-steps" id="director-shortcuts" role="group" aria-label="Draft a message">
          <span>Add to draft</span>
          {actions.map(([label,icon,text])=>
            <button type="button" className="deck-btn" key={label} title={text} disabled={d.busy} onClick={()=>prepare(text)}><Glyph name={icon} size={15}/>{label}</button>)}
        </div>}
        <div className="director-box" {...media.events}>
          {voice.status}
          {!asset&&cleanup.preview}
          {media.tray(action.order?'Saved in your project and shared with the build team.':'Shared with the Director and any new build this starts.',
            !asset&&!!draftArt.length&&(draftArt.every(d.isPinned)?<strong>Concept art pinned</strong>:<button className="deck-btn" disabled={d.busy||!!interview} onClick={()=>void pinArt()}
              title="Save these images as approved references and skip concept generation on new builds">
              {d.provided.length?'Replace concept art':'Use as concept art'}</button>))}
          {asset&&!editAsset?<div className="director-asset-draft">
            <AssetRequest text={draft}/>
            {needsFile&&<strong role="alert">Reattach {asset.path} to use this draft.</strong>}
            <button className="deck-btn" disabled={d.busy} onClick={()=>setEditAsset(true)}>Edit draft</button>
            <button className="deck-btn" disabled={d.busy} onClick={()=>{d.draft('');d.setFiles([])}}>Discard draft</button>
          </div>:<textarea ref={composer} aria-label="Message the Director" rows={2} maxLength={draftLimit} disabled={d.busy}
            placeholder={!project?'Describe an idea or ask for a few directions…':review?'Discuss the artwork or request changes…':currentRun?.planOnly?'What should change in this plan?':builds.active?'Give the team feedback or ask about progress…':'Ask about your game, make a change, or start a build…'} value={draft}
            onChange={e=>{d.draft(e.target.value);setNotice('');setQuick(false)}} onKeyDown={e=>{
              if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}
            }}/>}
          <div className="director-tools">
            {(!asset||needsFile)&&media.button}
            {!asset&&voice.button}
            {!asset&&openMotion&&<button className="iconbtn" type="button" title="Browse free animations" aria-label="Browse free animations" onClick={()=>openMotion('')}><Glyph name="rig" size={18}/></button>}
            {!asset&&<button className="iconbtn quick-open" aria-expanded={quick} aria-controls={quick?'director-shortcuts':undefined} aria-label="Game actions" title="Draft a request for the Director" disabled={d.busy} onClick={()=>setQuick(!quick)}><Icon d={quick?ICONS.x:ICONS.plus}/><span>Actions</span></button>}
            <select aria-label="Director provider" title={d.selected?.name||'Director provider'} disabled={d.busy} value={d.provider} onChange={e=>void d.choose(e.target.value)}>
              {!d.selected&&<option value={d.provider} disabled>{scanning?'Scanning…':'Choose provider'}</option>}
              {d.available.map(a=><option key={a.id} value={a.id}>{a.name}{a.auth==='signed out'?' · Signed out':''}</option>)}
            </select>
            {(options.length>0||unavailable)&&<select aria-label="Director model" title={d.thread.model||d.session?.current_model||models[d.provider]?.current_model||'Provider default'} disabled={d.busy} value={d.thread.model} onChange={e=>void d.choose(d.provider,e.target.value)}>
              <option value="">{!d.thread.model&&(d.session?.current_model||models[d.provider]?.current_model)||'Provider default'}</option>
              {unavailable&&<option disabled value={d.thread.model}>{d.thread.model} · {options.length?'Unavailable':'Unverified'}</option>}
              {options.map(m=><option value={m} key={m}>{m}</option>)}
            </select>}
            {d.phase==='thinking'?<button className="stop" onClick={()=>void d.disconnect()}>Stop</button>:
              <button disabled={!ready||needsFile} className="launch send-director" title="Enter to send · Shift + Enter for a new line" onClick={send}>{draft.trim()?action.label:'Send'} <Icon d={ICONS.send}/></button>}
          </div>
        </div>
        <div className="director-foot">
          {cleanup.setting}
          {d.designing&&!asset&&actual!=='Roblox'&&<label title="For new games, run two extra tasks to build and test one room with temporary art. Full production waits for your approval.">
            <input type="checkbox" checked={d.roomFirst} disabled={d.busy||!!interview} onChange={e=>d.setRoomFirst(e.target.checked)}/>
            Play one room first · +2 tasks
          </label>}
          {!!d.provided.length&&<button className="pinned-link" onClick={()=>{setPane('Details');toggle(true)}} title="View concept art for new builds">{d.provided.length} pinned reference{d.provided.length===1?'':'s'}</button>}
          {paused&&status===pauseLabel&&!cleanup.explicit&&!action.motion?
            <button className="review-pause" onClick={reviewPause} title={currentRun?.issue||pauseLabel}>
              {blocker?'Review '+stepName(blocker)+' #'+currentRun?.links[blocker.slot]+' · '+(specialists.length?'Other work continues':'QA waits'):'Build paused · Review next step'}
            </button>:
            <span>{cleanup.explicit?'Local preview · No agent will run.':action.motion?project&&action.motion.download?'Saves the selected pack to Art/MotionSources.':'Search the free animation library.':currentRun?.stopped?'Build cancelled.':currentRun?.planOnly?'Draft plan · Changes are saved before work begins.':project?(actual==='Auto'?'':actual+' · ')+(review?'Review art to continue.':builds.active?'Send feedback while the team works.':paused?'Build paused.':'The Director can start work.'):draft?'Choose a folder when you’re ready to build.':'You can name your game later.'}</span>}
          {away&&!empty?<button className="deck-btn jump-live" onClick={showReview}><Icon d="M12 4v16m-6-6 6 6 6-6" size={14}/>Latest</button>:
            draft.length<=draftLimit-500&&<small className="line-hint">Shift + Enter for a new line</small>}
          {draft.length>draftLimit-500&&<span>{draft.length} / {draftLimit}</span>}
        </div>
      </div>
      </>}
    </div>
    {open&&<DetailsDivider/>}
    {detailsOpen&&<aside className="game-details" hidden={focusMode} aria-label="Game details">
      <div className="details-heading"><Glyph name={pane==='Details'?'details':pane==='Assets'||pane==='Cinematics'?'files':'verify'} size={20}/><h2>{pane==='Activity'?'Agent activity':pane==='Models'?'Team models':pane==='Details'?'Game details':pane==='Assets'?'Project assets':pane==='Cinematics'?pane:'Playtest gallery'}</h2>
        <button className="iconbtn" aria-label="Hide game details" title="Hide game details" onClick={()=>toggle(false)}><Icon d={panelIcon} size={17}/></button>
      </div>
      <div className={project?'director-tabs project-tabs':'director-tabs'}>{(project?['Details','Activity','Models','Assets','Cinematics','Playtests']:['Details','Models']).map(label=><button key={label} aria-pressed={pane===label} onClick={()=>{setGallery(undefined);setPane(label);if(label==='Activity')setWatch(undefined)}}>
        {label}{label==='Assets'&&fileCount>0&&<small>{fileCount}</small>}{label==='Playtests'&&captures.length>0&&<small>{captures.length}</small>}
      </button>)}</div>
      {pane==='Playtests'&&control}
      {pane==='Cinematics'&&project?<Cinematics key={id} id={id} index={index} refresh={refresh} ask={prepare}/>:
       pane==='Activity'?<ActivityPane key={watch} running={specialists} rows={builds.board.rows} selected={watch} choose={showActivity}/>:
       pane==='Models'?<TeamModels id={id} connect={project?connectModels:undefined} providers={builds.catalog(d.provider)} director={{agent:d.provider,model:d.thread.model||null}}/>:project&&pane!=='Details'?<DirectorAssets key={pane+(gallery?.task??'')} gallery={gallery&&{...gallery,job:builds.board.rows.find(j=>j.id===gallery.task)}} id={id} index={index} tests={pane==='Playtests'} testing={testing} refresh={refresh} ask={prepare}/>:<><div className="details-scroll">
        <div className="brief-section"><Glyph name="prompts" size={17}/>Game brief{brief&&<CopyText value={brief} label="Copy brief"/>}</div>
        {!project&&!brief&&<p className="brief-tip">I’ll fill this in as we talk. Edit any field to guide the design.</p>}
        {project&&edit('title')}
        <button className="deck-btn interview-link" disabled={d.busy||!!interview||!!builds.active} onClick={()=>startInterview('edit')}><Glyph name="wand" size={16}/>{details.planning?'Edit game plan':'Plan with Director'}</button>
        {details.planning?.release&&<small>{[details.planning.release,details.planning.portal,details.planning.sdk].filter(Boolean).join(' · ')}</small>}
        {!project&&<>{edit('pitch')}{edit('loop')}</>}
        <div className="brief-section"><Glyph name="code" size={17}/>Project setup</div>
        <label>Engine<select aria-label="Engine" value={engine} disabled={!!interview} onChange={e=>{
          const v=e.target.value;try{saveEngine(id,v);setEngine(v);setSaved(true)}catch{setSaveError('Could not save the engine.')}
        }}>{ENGINES.map(v=><option key={v} value={v}>{v==='Auto'&&actual!=='Auto'?'Auto · '+actual:v}</option>)}</select></label>
        <PlayerSettings engine={actual} details={details} save={save} project={!!project} draft={prepare}/>
        <EngineReadiness projectId={project?.id??null} engine={actual} mode={engineMode} index={index} preparing={!!currentRun&&builds.preparingUnity(currentRun)}/>
        {project&&index&&<GameSource index={index} details={details} save={save}/>}
        {control}
        <div className="details-pair">{edit('genre')}{edit('platform')}</div>
        <div className="brief-section"><Glyph name="pieces" size={17}/>Game design</div>
        <BriefDecisions details={details} save={save}/>
        {project&&<>{edit('pitch')}{edit('loop')}</>}
        {edit('progression')}
        {edit('art')}
        {project&&<ProvidedArt id={id} paths={d.provided} busy={d.busy} remove={d.unpin} attach={d.attach}/>}
        {project&&<Artwork art={art} working={working} create={()=>assign(brandDraft(title,lines,d.provider))}/>}
        {edit('notes')}
        {!project&&edit('title')}
      </div>
      <div className="details-footer" role="status">{saveError||<><Icon d={ICONS.check}/>{specialists.some(j=>j.spec.role==='import')?'Director is reading the project…':filled?'Director updated '+filled+(filled===1?' field':' fields'):saved?'Saved locally':'Your edits take priority'}</>}
        {undo&&<button className="deck-btn" onClick={()=>save(undo)}>Undo</button>}
      </div></>}
    </aside>}
  </section>;
}
