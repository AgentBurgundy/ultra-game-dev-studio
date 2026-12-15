import {useEffect,useMemo,useRef,useState} from 'react';
import {findDestinations,hitKey,type FindScope,type Screen,type Destination} from './searchIndex';
import {Glyph} from './PixelBrand';
import {Icon,ICONS} from './kit';
import type {Project} from './types';
import type {GameIndex} from './game';
import './quick-find.css';

type Props={projects:Project[];project:number|null;index:GameIndex|null;disabled:boolean;
  navigate:(page:Screen,file?:string)=>void;switchTo:(id:number)=>void};
const searchIcon='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6';
const filters:[FindScope,string][]=[['all','All'],['pages','Pages'],['projects','Projects'],['files','Files']];
const fileIcon:Record<string,string>={Script:'code',Web:'code',Stylesheet:'code',Scene:'map',GLB:'3d',Model:'3d',Image:'sprite',Animation:'rig',Shader:'shader'};
const placeholders:Record<FindScope,string>={
  all:'Search files, pages and projects',pages:'Find a Studio page',projects:'Find a project by name or folder',
  files:'Find a filename, folder or file type',
};

function highlight(text:string,query:string){
  const term=query.trim();
  const start=text.toLowerCase().indexOf(term.toLowerCase());
  if(!term||start<0)return text;
  return <>{text.slice(0,start)}<mark>{text.slice(start,start+term.length)}</mark>{text.slice(start+term.length)}</>;
}

export function QuickFind({projects,project,index,disabled,navigate,switchTo}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const [query,search]=useState('');
  const [cursor,move]=useState(0);
  const [open,setOpen]=useState(false);
  const [scope,setScope]=useState<FindScope>('all');
  // Keep only a few destination keys in memory. Revalidate them against the
  // current project on every open so a deleted file can never be launched.
  const [recent,setRecent]=useState<string[]>([]);
  const {hits,total}=useMemo(()=>open?findDestinations(query,project,projects,index,scope,recent):{hits:[],total:0},
    [query,project,projects,index,open,scope,recent]);
  const current=Math.min(cursor,hits.length-1);
  const shortcut=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K';
  const pending=!!project&&!index&&(scope==='all'||scope==='files');
  const filtered=!!query.trim();
  const count=total>hits.length?hits.length+' of '+total.toLocaleString():total+' result'+(total===1?'':'s');
  function filter(next:FindScope){
    setScope(next);move(0);input.current?.focus();
  }
  function show(){
    if(disabled||document.querySelector('dialog[open]'))return;
    search('');setScope('all');move(0);setOpen(true);dialog.current?.showModal();input.current?.focus();
  }
  useEffect(()=>{
    function shortcutKey(e:KeyboardEvent){
      if(e.isComposing||e.defaultPrevented||e.shiftKey||e.altKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='k')return;
      e.preventDefault();
      if(e.repeat)return;
      if(dialog.current?.open)dialog.current.close();
      else show();
    }
    window.addEventListener('keydown',shortcutKey);
    return ()=>window.removeEventListener('keydown',shortcutKey);
  },[disabled]);
  useEffect(()=>{if(disabled)dialog.current?.close()},[disabled]);
  useEffect(()=>{
    if(!open||!list.current)return;
    if(current<1)list.current.scrollTop=0;
    else list.current.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
  },[open,current,hits]);
  function pick(hit?:Destination){
    if(!hit||disabled)return;
    const key=hitKey(hit,project);
    setRecent(previous=>[key,...previous.filter(k=>k!==key)].slice(0,5));
    dialog.current?.close();
    if(hit.project)switchTo(hit.project);
    else navigate(hit.page,hit.file);
  }
  return <>
    <button className="quick-find" disabled={disabled} aria-label="Search Studio and project files" aria-keyshortcuts="Control+k Meta+k"
      title={'Find projects, pages and files · '+shortcut} onClick={show}>
      <Icon d={searchIcon}/><span>Search Studio</span><kbd>{shortcut}</kbd>
    </button>
    <dialog ref={dialog} className="find-dialog" aria-label="Quick find" onClose={e=>{if(!e.currentTarget.open)setOpen(false)}}
      onClick={e=>{if(e.target===dialog.current)dialog.current?.close()}}>
      <header><Icon d={searchIcon} size={20}/><input ref={input} role="combobox" aria-label="Find projects, pages and files"
        autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={512}
        aria-expanded={open} aria-controls="find-results" aria-autocomplete="list" aria-activedescendant={current>=0?'hit-'+current:undefined}
        placeholder={!project&&scope==='all'?'Search pages and projects':placeholders[scope]} value={query}
        onChange={e=>{search(e.target.value);move(0)}} onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return;
          if(e.key==='Enter'){e.preventDefault();pick(hits[current])}
          if(hits.length&&['ArrowDown','ArrowUp'].includes(e.key)){
            e.preventDefault();move((current+(e.key==='ArrowDown'?1:-1)+hits.length)%hits.length);
          }
          if(hits.length&&(e.key==='PageUp'||e.key==='PageDown')){
            e.preventDefault();
            const row=list.current?.querySelector<HTMLElement>('[aria-selected=true]');
            const page=Math.max(1,Math.floor((list.current?.clientHeight||0)/(row?.offsetHeight||48))-1);
            move(Math.max(0,Math.min(hits.length-1,current+(e.key==='PageDown'?page:-page))));
          }
        }}/>
        {query&&<button className="find-clear" onClick={()=>{search('');filter(scope)}}>Clear</button>}
        <button className="iconbtn" aria-label="Close search" onClick={()=>dialog.current?.close()}><Icon d={ICONS.x}/></button>
      </header>
      <div className="find-scope" role="group" aria-label="Search in">
        {filters.map(([id,name])=>(id!=='files'||project!==null)&&
          <button key={id} aria-pressed={scope===id} onClick={()=>filter(id)}>{name}</button>)}
        <span role="status" aria-atomic="true">{pending&&!hits.length?'Indexing…':count}</span>
      </div>
      <div className="find-body">
        <div ref={list} role="listbox" id="find-results" aria-label="Results">
          {hits.map((hit,i)=>{
            const key=hitKey(hit,project);
            const icon=hit.project?'map':hit.file?fileIcon[hit.category]||'files':hit.page;
            return <button key={key} id={'hit-'+i} role="option" tabIndex={-1} aria-selected={current===i}
              onMouseDown={e=>e.preventDefault()} onClick={()=>pick(hit)} title={hit.file||hit.hint||hit.title}>
              <Glyph name={icon} size={19}/>
              <span>{highlight(hit.title,query)}{hit.hint&&<small>{highlight(hit.hint,query)}</small>}</span>
              {!filtered&&recent.includes(key)&&<span className="find-recent">Recent</span>}
              <em>{hit.category}</em>
              <i aria-hidden="true"><Icon d="M20 5v10H4m5-5-5 5 5 5"/></i>
            </button>;
          })}
        </div>
        {!hits.length&&<div className="find-empty">
          <Glyph name={scope==='files'?'files':'map'} size={30}/>
          <strong>{pending?'Indexing this project…':filtered?'No matches':scope==='files'?'No indexed files':'No other projects'}</strong>
          {pending?'Try again when the file list is ready.':filtered?scope==='all'?'Try a shorter name or a different search term.':
            <button onClick={()=>filter('all')}>Search all categories</button>:
            scope==='files'?'Files appear here after the project scan.':'Create or import another game to switch projects here.'}
        </div>}
      </div>
      <footer>
        <span><kbd>↑</kbd><kbd>↓</kbd> Select</span><span><kbd>Enter</kbd> Open</span><span><kbd>Esc</kbd> Close</span>
        {!!project&&index?.truncated&&(scope==='files'||scope==='all')&&<span className="find-warning">Partial file scan</span>}
      </footer>
    </dialog>
  </>;
}
