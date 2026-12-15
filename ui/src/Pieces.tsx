import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {Icon,ICONS} from './kit';
import {Glyph} from './PixelBrand';
import {Portrait} from './pixel';
import {Markdown} from './markdown';
import {useDictation} from './Dictation';
import type {Project} from './types';
import type {PieceChat} from './usePieceChat';
import type {Builds} from './useBuilds';
import {isActive,roleOf} from './specialists';
import {jobLabel} from './workflow';
import {buildEngine} from './planning';
import {getDetails} from './design';
import {call,type GameIndex} from './game';
import {
  pieceTypes,newPiece,latest,revise,storePiece,readPiece,pieceList,removePiece,namedContent,
  piecePrompt,suggestion,implementation,titleOf,byteSize,exportPath,exportData,
  type Piece,type Kind,type Lab,
} from './pieces.ts';
import './pieces.css';

const Shader=lazy(()=>import('./shaderpreview').then(m=>({default:m.ShaderPreview})));
const Post=lazy(()=>import('./PostStudio').then(m=>({default:m.PostStudio})));
const EventStudio=lazy(()=>import('./EventStudio'));
const PieceTransfer=lazy(()=>import('./PieceTransferDialog'));
type Props={
  page:'pieces'|Lab;navigate:(page:'pieces'|Lab|'deck')=>void;project:Project|null;game:GameIndex|null;
  builds:Builds;chat:PieceChat;agent:string;model:string|null;connected:boolean;scratch:string;
  refresh:()=>void;setup:()=>void;openProject:()=>void;
};
type Edit={id:string;kind:Lab;version:number;content:string;proposal?:number};
const selectionKey='studio-selected-piece';
const changes='studio-piece-complete';
const date=(at:number)=>new Date(at).toLocaleDateString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});

function NewPiece({create}:{create:(kind:Kind)=>void}){
  return <div className="piece-types">{(Object.keys(pieceTypes) as Kind[]).map(kind=>{
    const item=pieceTypes[kind];
    const lab=kind==='shader'||kind==='post'||kind==='audio'||kind==='effect';
    return <button key={kind} data-kind={kind} data-lab={lab} onClick={()=>create(kind)}>
      <span className="piece-tile-top"><Glyph name={item.icon} size={24}/>
        {lab&&<b>Live editor</b>}<Icon d={lab?'M6 18 18 6M7 6h11v11':'M5 12h14m-6-6 6 6-6 6'} size={17}/></span>
      <strong>{item.name}</strong><span>{item.hint}</span>
    </button>;
  })}</div>;
}

export default function Pieces({page,navigate,project,game,builds,chat,agent,model,connected,scratch,refresh,setup,openProject,target}:Props&{target?:string}){
  const [library,reload]=useState(pieceList);
  const [chosen,select]=useState(()=>localStorage.getItem(selectionKey));
  const [edit,setEdit]=useState<Edit>();
  const [query,search]=useState('');
  const [event,setEvent]=useState<{id:string;version:number}>();
  const [transfer,setTransfer]=useState<File|Piece>();
  const packageFile=useRef<HTMLInputElement>(null);
  useEffect(()=>{setEvent(undefined);setTransfer(undefined)},[page]);
  const [creating,setCreating]=useState(false);
  const [error,fail]=useState('');
  const [notice,notify]=useState('');
  const [writing,setWriting]=useState(false);
  const [placement,place]=useState('');
  const [scope,limit]=useState('');
  const confirm=useRef<HTMLDialogElement>(null);
  const deletion=useRef<HTMLDialogElement>(null);
  const log=useRef<HTMLDivElement>(null);
  const title=useRef<HTMLInputElement>(null);
  const brief=useRef<HTMLTextAreaElement>(null);
  const newButton=useRef<HTMLButtonElement>(null);
  const cards=useRef<HTMLDivElement>(null);
  const [reading,setReading]=useState(false);
  const piece=library.pieces.find(p=>p.id===chosen)??library.pieces[0];
  const working=!!piece&&chat.activePieceId===piece.id;
  const composer=useRef<HTMLTextAreaElement>(null);
  const voice=useDictation({field:composer,owner:JSON.stringify([scratch,piece?.id,agent,model]),
    disabled:working||creating||!piece||page!=='pieces',change:text=>save({...piece,draft:text})});
  const onPage=edit?.kind===page?edit:undefined;
  useEffect(()=>{if(page!==edit?.kind)setEdit(undefined);fail('')},[page]);
  useEffect(()=>{
    // A chat or job can finish while a different screen is open.
    const refresh=()=>reload(pieceList());
    window.addEventListener(changes,refresh);
    return ()=>window.removeEventListener(changes,refresh);
  },[]);
  function latestMessage(){
    const el=log.current;
    if(el)el.scrollTop=el.scrollHeight;
    setReading(false);
  }
  useEffect(()=>{
    if(piece?.lines.length)latestMessage();
    else setReading(false);
  },[piece?.id,page,creating]);
  useEffect(()=>{if(!reading&&piece?.lines.length)latestMessage()},[piece?.lines.length,chat.partial,working]);
  useEffect(()=>{if(creating)cards.current?.querySelector<HTMLButtonElement>('button[data-kind]')?.focus({preventScroll:true})},[creating]);
  useEffect(()=>{place('');limit('')},[piece?.id]);
  function choose(id:string){
    select(id);setCreating(false);fail('');notify('');
    try{localStorage.setItem(selectionKey,id)}catch{ /* keeping the selection is optional */ }
  }
  useEffect(()=>{
    if(!target?.startsWith('piece:')||page!=='pieces')return;
    const id=target.split(':')[1];
    if(!library.pieces.some(p=>p.id===id)){fail('This game piece is no longer available.');return}
    search('');choose(id);
    const frame=requestAnimationFrame(()=>title.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[page,target]);
  function save(p:Piece){
    try{
      storePiece(p);
      reload(old=>({...old,pieces:old.pieces.some(item=>item.id===p.id)?
        old.pieces.map(item=>item.id===p.id?p:item):[p,...old.pieces]}));
      fail('');notify('');return true;
    }catch(e){fail(String(e));return false}
  }
  function create(kind:Kind){
    search('');
    if(kind==='shader'||kind==='post'){setEdit(undefined);navigate(kind);return}
    const p=newPiece(kind);
    if(save(p)){
      choose(p.id);
      requestAnimationFrame(()=>title.current?.focus());
    }
  }
  function openLab(p:Piece,content=latest(p).content,proposal?:number){
    if(p.kind!=='shader'&&p.kind!=='post')return;
    setEdit({id:p.id,version:p.versions.length,kind:p.kind,content,proposal});
    navigate(p.kind);
  }
  function saveLab(name:string,content:string){
    if(page==='pieces')return;
    const old=onPage&&readPiece(onPage.id);
    if(onPage&&(!old||old.versions.length!==onPage.version)){
      fail('This piece changed while you were editing. Return to Game pieces to open the latest version.');return;
    }
    const p=old?revise({...old,name},content):newPiece(page,name,content);
    if(!save(p))return;
    choose(p.id);search('');notify('Saved locally · v'+p.versions.length);navigate('pieces');
  }
  async function discuss(p:Piece){
    const text=p.draft.trim();
    if(chat.busy||!text||!connected)return;
    const version=p.versions.length;
    const sent:Piece={...p,draft:'',lines:[...p.lines,{who:'you',text,version}]};
    if(!save(sent))return;
    latestMessage();
    try{
      const reply=await chat.ask(p.id,project?.id??0,agent,model,piecePrompt(p,text));
      const current=readPiece(p.id);
      if(current)storePiece({...current,lines:[...current.lines,{who:'artist',text:reply,version}]});
    }catch(e){
      const current=readPiece(p.id);
      if(current&&current.lines.length===sent.lines.length)save({...current,lines:p.lines,draft:text});
      fail(String(e));
    }finally{window.dispatchEvent(new Event(changes))}
  }
  function finishRename(p:Piece){
    const content=latest(p).content;
    const renamed=namedContent(content,titleOf(p));
    if(renamed!==content)save(revise(p,renamed));
  }
  function saveBrief(p:Piece){
    const next=revise(p,latest(p).content);
    if(save(next))notify('Saved locally · v'+next.versions.length);
  }
  const info=piece&&pieceTypes[piece.kind];
  const provider=info&&builds.route(info.role,{agent,model});
  const profile=game?.profile??builds.board.profile;
  const engine=project?buildEngine(localStorage.getItem('engine-'+project.id)||'Auto',getDetails(project.id).planning,profile.engine):'Auto';
  const lastJob=piece?.jobs.slice().reverse().find(j=>j.project===project?.id);
  const job=lastJob&&builds.board.rows.find(j=>j.id===lastJob.id&&j.spec.project_id===lastJob.project);
  const active=!!job&&isActive(job);
  const ready=piece&&(!!latest(piece).content||!!piece.brief.trim());
  async function write(p:Piece,launch:boolean){
    if(!project||writing||!ready)return;
    setWriting(true);fail('');notify('');
    try{
      const version=revise(p,latest(p).content);
      if(!save(version))return;
      const spec=launch?implementation(version,{project:project.id,profile,engine,agent:provider.agent,model:provider.model,scope,placement}):null;
      if(!launch||byteSize(latest(version).content)>24000){
        const path=exportPath(version);
        await call('write_project_file',{projectId:project.id,relPath:path,contents:exportData(version),overwrite:false});
        refresh();notify('Exported '+path);
      }
      if(spec){
        const result=await builds.board.launch(spec);
        const current=readPiece(version.id);
        if(current)storePiece({...current,jobs:[...current.jobs,{id:result.id,project:project.id,version:version.versions.length}]});
        window.dispatchEvent(new Event(changes));
        confirm.current?.close();
      }
    }catch(e){fail(String(e))}
    finally{setWriting(false)}
  }
  if(page!=='pieces'){
    const storageKey=onPage?'piece-'+onPage.id+'-'+onPage.version+'-'+(onPage.proposal??'editor'):'scratch-'+scratch;
    const props={storageKey,initial:onPage?.content,onSavePiece:saveLab,game,projectId:project?.id??null};
    return <div className="piece-lab">
      {onPage&&<div className="piece-return"><button className="deck-btn" onClick={()=>navigate('pieces')}>← Game pieces</button>
        <span>{onPage.proposal?'Previewing suggested changes':'Editing'} · {piece&&titleOf(piece)} · v{onPage.version}</span>
        <small>Saving adds a version to this piece</small></div>}
      {error&&<div role="alert" className="piece-error">{error}</div>}
      <Suspense fallback={<div className="previewloading">Opening editor…</div>}>
        {page==='shader'?<Shader key={storageKey} {...props} projectName={project?.name??null}/>:<Post key={storageKey} {...props}/>}
      </Suspense>
    </div>;
  }

  if(event&&piece?.id===event.id&&(piece.kind==='audio'||piece.kind==='effect')){
    return <div className="piece-lab">
      {error&&<div className="piece-error" role="alert">{error}</div>}
      <Suspense fallback={<div className="previewloading">Opening editor…</div>}>
        <EventStudio key={piece.id+'-'+event.version} kind={piece.kind} name={piece.name}
          content={latest(piece).content} game={game} projectId={project?.id??null} onCancel={()=>setEvent(undefined)}
          onSave={(name,content)=>{
            const current=readPiece(piece.id);
            if(!current||current.versions.length!==event.version)throw Error('This piece changed. Reopen the latest version.');
            const next=revise({...current,name},content);
            if(save(next)){setEvent(undefined);notify('Saved locally · v'+next.versions.length)}
          }}/>
      </Suspense>
    </div>;
  }

  const matches=library.pieces.filter(p=>(titleOf(p)+' '+pieceTypes[p.kind].name).toLowerCase().includes(query.trim().toLowerCase()));
  const message=error?<div role="alert" className="piece-error">{error}</div>:notice?<div role="status" className="piece-notice">{notice}</div>:null;
  const dirty=piece&&latest(piece).brief!==piece.brief;
  const starters=['What would make this stand out?',piece&&latest(piece).content?'Suggest a more dramatic variation.':
    piece?.brief.trim()?'Suggest one change to this brief.':'Help me write a first brief.'];
  const activeChat=chat.busy&&!working&&library.pieces.find(p=>p.id===chat.activePieceId);
  const taskLabel=job&&jobLabel(job);
  function closeCards(){
    setCreating(false);
    newButton.current?.focus();
  }
  return <div className="piece-workspace" data-kind={piece?.kind} data-version={piece?.versions.length}>
    {transfer&&<Suspense fallback={null}>
      <PieceTransfer source={transfer} game={game} onCancel={()=>setTransfer(undefined)}
        onAccept={incoming=>{
          storePiece(incoming);reload(pieceList());choose(incoming.id);search('');setTransfer(undefined);
          notify('Imported '+titleOf(incoming)+' · v'+incoming.versions.length);
        }}/>
    </Suspense>}
    <aside className="piece-library">
      <h2>Game pieces <span>{library.pieces.length}</span></h2>
      <button className="launch" ref={newButton} onClick={()=>{setCreating(true);fail('');notify('')}}><Icon d={ICONS.plus}/>New piece</button>
      <input hidden type="file" ref={packageFile} accept=".piece.json,.json" onChange={e=>{
        const file=e.target.files?.[0];e.target.value='';if(file)setTransfer(file);
      }}/>
      <button className="piece-link piece-import" onClick={()=>packageFile.current?.click()}><Icon d={ICONS.folder}/>Import package</button>
      <input type="search" aria-label="Search game pieces" title="Search by name or type" placeholder="Find a piece…" value={query} onChange={e=>search(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&matches.length){
          choose(matches[0].id);requestAnimationFrame(()=>composer.current?.focus());
        }}}/>
      <div className="piece-list">
        {matches.map(p=><button key={p.id} className="piece-row" data-kind={p.kind} title={titleOf(p)} aria-pressed={!creating&&piece?.id===p.id} onClick={()=>choose(p.id)}>
          <Glyph size={21} name={pieceTypes[p.kind].icon}/><span><b>{titleOf(p)}</b><small>{pieceTypes[p.kind].name} · {chat.activePieceId===p.id?'Replying…':p.brief!==latest(p).brief?'Draft':'v'+p.versions.length}</small></span>
        </button>)}
        {!matches.length&&<p>{query?<>No matching pieces. <button className="piece-link" onClick={()=>search('')}>Clear search</button></>:'Saved pieces appear here.'}</p>}
        {!!library.damaged&&<p role="alert">Couldn’t read {library.damaged} saved piece(s). The originals are untouched.</p>}
      </div>
      <small className="piece-local" title="Pieces on this device are available in every game"><Icon d={ICONS.folder}/>All games · Local</small>
    </aside>
    {creating||!piece?<div className="piece-start" ref={cards} onKeyDown={e=>{if(e.key==='Escape'&&piece)closeCards()}}>
      <div className="piece-start-head"><div className="piece-kicker">New piece</div>
        {piece&&<button className="piece-link" onClick={closeCards}><Icon d={ICONS.x}/>Cancel</button>}</div>
      <h1>What do you want to work on?</h1>
      <p>Each piece has its own chat, brief and version history. Experiment here, then choose a game to use it in.</p>
      <NewPiece create={create}/>{message}
    </div>:<>
      <header className="piece-header">
        <Glyph name={info.icon} size={26}/>
        <div><input ref={title} className="piece-title" aria-label="Piece name" title="Click to rename" maxLength={80} value={piece.name} placeholder={'Untitled '+info.name.toLowerCase()} onChange={e=>save({...piece,name:e.target.value})}
          onBlur={()=>finishRename(piece)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
          <small>{info.name} · v{piece.versions.length} · {dirty?'Draft saved locally':'Saved on this device'}</small></div>
        {piece.kind==='audio'||piece.kind==='effect'?<button className="deck-btn piece-edit" onClick={()=>{fail('');setEvent({id:piece.id,version:piece.versions.length})}}>
          {piece.kind==='audio'?'Open Sound Studio':'Open VFX Studio'} <span>↗</span>
        </button>:latest(piece).content&&<button className="deck-btn piece-edit" onClick={()=>openLab(piece)}>{piece.kind==='shader'?'Edit in Shader Lab':'Edit in Post Studio'} <span>↗</span></button>}
        <button className="iconbtn" title="Duplicate piece" aria-label="Duplicate piece" onClick={()=>{
          const name=titleOf(piece).slice(0,75)+' copy';
          const copy=newPiece(piece.kind,name,namedContent(latest(piece).content,name));
          copy.brief=piece.brief;latest(copy).brief=piece.brief;
          if(save(copy)){search('');choose(copy.id)}
        }}><Icon d="M9 9h11v11H9zM15 6V4H4v11h2" size={19}/></button>
        <button className="iconbtn" title="Delete piece" aria-label="Delete piece" disabled={working||active||writing} onClick={()=>deletion.current?.showModal()}><Icon d={ICONS.trash} size={18}/></button>
      </header>
      <section className="piece-thread">
        <div className="piece-team"><Portrait role={info.role} size={36}/><div><strong>{roleOf(info.role).name}</strong><small>Uses this piece’s chat, brief and settings</small></div></div>
        <div className="piece-log" key={piece.id} ref={log} role="log" aria-label="Piece discussion" tabIndex={0}
          onScroll={e=>{const el=e.currentTarget;setReading(el.scrollHeight-el.scrollTop-el.clientHeight>64)}}>
          {!piece.lines.length&&<div className="piece-greeting">
            <Glyph name={info.icon} size={38}/><h3>Let’s shape this {piece.kind==='post'?'look':info.name.toLowerCase()}.</h3>
            <p>{latest(piece).content?'Ask for a variation or describe the scene you have in mind.':'Describe the moment you want to create, or start with a question.'} Your game stays unchanged while you explore.</p>
            {(!piece.draft.trim()||starters.includes(piece.draft))&&starters.map(s=>
              <button key={s} className="deck-btn" aria-pressed={piece.draft===s} disabled={voice.active} onClick={()=>{if(save({...piece,draft:s}))composer.current?.focus()}}>{s}</button>)}
          </div>}
          {piece.lines.map((line,i)=>{
            const change=line.who==='artist'&&suggestion(piece,line.text);
            const text=change?change.text:line.text;
            const appended=[piece.brief,text].filter(Boolean).join('\n\n');
            const unavailable=piece.brief.includes(text)?'✓ In brief':appended.length>5000?'Too long to add':'';
            return <div className={'piece-line '+line.who} key={i}><small>{line.who==='you'?'You':roleOf(info.role).name} · v{line.version}</small>
              <Markdown text={text}/>
              {change&&<details><summary>Suggested settings</summary><pre>{change.details}</pre></details>}
              {change&&line.version===piece.versions.length&&<button className="deck-btn piece-try" onClick={()=>openLab(piece,change.content,i+1)}>Preview changes</button>}
              {line.who==='artist'&&text&&<button className="piece-link" disabled={!!unavailable}
                onClick={()=>{if(save({...piece,brief:appended}))requestAnimationFrame(()=>{
                  brief.current?.focus();brief.current?.setSelectionRange(appended.length,appended.length);
                })}}>{unavailable||'+ Add to brief'}</button>}
            </div>;
          })}
          {working&&<div className="piece-line artist"><small>{roleOf(info.role).name}</small><Markdown text={chat.partial.split('<<<CHANGES>>>')[0]||'Thinking…'}/></div>}
        </div>
        {reading&&!!piece.lines.length&&<div className="piece-jump"><button className="deck-btn" onClick={latestMessage}>Latest message ↓</button></div>}
        <div className="piece-compose">
          {activeChat&&<button className="piece-link" onClick={()=>choose(activeChat.id)}>Replying to {titleOf(activeChat)} · View chat ↗</button>}
          {!connected&&<button className="piece-link" onClick={setup}>Connect an AI provider to discuss this piece ↗</button>}
          {voice.status}
          <textarea ref={composer} className="piece-chat-input" value={piece.draft} aria-label="Discuss this piece" maxLength={5000} disabled={working}
            placeholder={'Ask about this '+(piece.kind==='post'?'look':info.name.toLowerCase())+'…'}
            onChange={e=>save({...piece,draft:e.target.value})}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(!voice.active)void discuss(piece)}}}/>
          <footer><small title={model||''}>{connected?agent+' · '+(model||'Provider default'):'Private piece chat'}</small>
            {piece.draft.length>=4500&&<small>{piece.draft.length}/5000</small>}
            {voice.button}
            {working?<button className="deck-btn" onClick={()=>void chat.disconnect().catch(e=>fail(String(e)))}>Stop</button>:
              <button className="launch piece-chat-send" disabled={chat.busy||voice.active||!piece.draft.trim()||!connected} onClick={()=>void discuss(piece)}>Send <Icon d={ICONS.send}/></button>}</footer>
        </div>
      </section>
      <aside key={piece.id} className="piece-inspector">
        <label><span>Piece brief <small>{piece.brief.length}/5000</small></span><textarea ref={brief} aria-label="Piece brief" maxLength={5000} placeholder={latest(piece).content?'What matters most about this version?':'Describe the behavior, timing and the result you want.'} value={piece.brief} onChange={e=>save({...piece,brief:e.target.value})}
          onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(dirty)saveBrief(piece)}}}/></label>
        {dirty&&<button className="deck-btn piece-save-brief" title="Save version (Ctrl+S)" onClick={()=>saveBrief(piece)}>Save version</button>}
        <details className="piece-history"><summary>Saved versions <span>{piece.versions.length}</span></summary>
          {piece.versions.map((v,i)=><div key={i}><span>v{i+1} · {date(v.at)}</span>
            {(i!==piece.versions.length-1||dirty)&&<button className="piece-link" onClick={()=>{
              const next=revise(piece,latest(piece).content);
              const restored=revise(next,namedContent(v.content,titleOf(piece)),v.brief);
              if(save(restored))notify('Restored v'+(i+1)+' as v'+restored.versions.length);
            }} title={'Restore v'+(i+1)+' and keep your newer versions'}>Restore</button>}
            {v.brief&&<p title={v.brief}>{v.brief}</p>}</div>).reverse()}
        </details>
        {latest(piece).content&&<details className="piece-history"><summary>Source & settings</summary><pre>{latest(piece).content}</pre></details>}
        <button className="deck-btn piece-package" disabled={dirty||!ready} title={dirty?'Save a version before sharing':'Export saved versions without private chat or tasks'} onClick={()=>setTransfer(piece)}>Share piece package</button>
        {job&&<div className="piece-task" data-status={job.status} data-state={taskLabel==='Complete'?'done':active&&!job.approvals?.length?'active':'attention'}>
          <div><strong role="status">{taskLabel}</strong><small>Task #{job.id} · v{lastJob?.version}</small></div>
          <p>{job.activity}</p>
          {job.reply&&<details><summary>Specialist report</summary><Markdown text={job.reply}/></details>}
          {active&&<button className="deck-btn" onClick={()=>void builds.board.command('cancel_job',job.id)}>Stop task</button>}
          <button className="piece-link" onClick={()=>navigate('deck')}>Command deck ↗</button>
        </div>}
        {message}
        <section className="piece-use">
          <div className="piece-kicker">Current game</div>
          {project?<><b title={project.name}>{project.name}</b><small>{engine} · {roleOf(info.role).name}</small>
            {!ready&&<button className="piece-link" onClick={()=>brief.current?.focus()}>Write a brief to enable implementation</button>}
            <button className="launch piece-implement" disabled={!ready||active||writing} onClick={()=>{fail('');confirm.current?.showModal()}}>Implement in game <Icon d="M4 12h16m-6-6 6 6-6 6"/></button>
            <button className="deck-btn" disabled={!ready||writing} onClick={()=>void write(piece,false)}>Export JSON to project</button></>:
            <><p>Open a game to use this piece.</p><button className="deck-btn" onClick={openProject}>Import game</button></>}
        </section>
      </aside>
      <dialog className="piece-confirm" ref={confirm} onCancel={e=>{if(writing)e.preventDefault()}}>
        <form onSubmit={e=>{e.preventDefault();void write(piece,true)}}>
          <div className="piece-kicker">Single specialist task</div><h2>Implement {titleOf(piece)}</h2>
          <p>{project?.name} · {engine} · {roleOf(info.role).name} · {provider.agent} {provider.model}</p>
          <label>Where should it appear?<textarea className="piece-placement" maxLength={1800} value={placement} onChange={e=>place(e.target.value)}
            placeholder="Describe the scene, object or event and how to verify the result." required/></label>
          <label>Limit edits to files or folders (optional)<input maxLength={500} value={scope} onChange={e=>limit(e.target.value)} placeholder="Project-relative paths, separated by commas"/></label>
          <p>Starts one task that can edit this game. It receives the saved version, your brief and the instructions above. The chat stays here.</p>
          {byteSize(latest(piece).content)>24000&&<p>The full source will be saved to {exportPath(piece)} for the specialist.</p>}
          {!connected&&<button type="button" className="piece-link" onClick={()=>{confirm.current?.close();setup()}}>Choose an AI provider</button>}
          {provider.blocked&&<div className="piece-error">{provider.reason}</div>}
          {error&&<div className="piece-error" role="alert">{error}</div>}
          <footer><button type="button" disabled={writing} className="deck-btn" onClick={()=>confirm.current?.close()}>Cancel</button>
            <button className="launch piece-submit" disabled={active||writing||!placement.trim()||!connected||provider.blocked}>{writing?'Starting…':'Start implementation'}</button></footer>
        </form>
      </dialog>
      <dialog className="piece-confirm" ref={deletion}><h2>Delete {titleOf(piece)}?</h2><p>Deletes this local piece, versions and chat. Files already exported to a game will remain.</p>
        <footer><button className="deck-btn" onClick={()=>deletion.current?.close()}>Cancel</button>
          <button className="deck-btn" onClick={()=>{removePiece(piece.id);deletion.current?.close();reload(pieceList());select(null);fail('');notify('')}}>Delete piece</button></footer>
      </dialog>
    </>}
  </div>;
}
