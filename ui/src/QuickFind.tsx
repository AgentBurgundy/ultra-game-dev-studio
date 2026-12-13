import {useEffect,useMemo,useRef,useState} from 'react';
import {results,type Screen,type Destination} from './searchIndex';
import {Glyph} from './PixelBrand';
import {Icon,ICONS} from './kit';
import type {Project} from './types';
import type {GameIndex} from './game';

type Props={projects:Project[];project:number|null;index:GameIndex|null;disabled:boolean;
  navigate:(page:Screen,file?:string)=>void;switchTo:(id:number)=>void};
const searchIcon='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6';
export function QuickFind({projects,project,index,disabled,navigate,switchTo}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const [query,search]=useState('');
  const [cursor,move]=useState(0);
  const [open,setOpen]=useState(false);
  const hits=useMemo(()=>open?results(query,project,projects,index):[],[query,project,projects,index,open]);
  const current=Math.min(cursor,hits.length-1);
  const shortcut=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K';
  function show(){
    if(disabled||document.querySelector('dialog[open]'))return;
    search('');move(0);setOpen(true);dialog.current?.showModal();input.current?.focus();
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
  useEffect(()=>{if(open)dialog.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[open,current,query]);
  function pick(hit?:Destination){
    if(!hit||disabled)return;
    dialog.current?.close();
    if(hit.project)switchTo(hit.project);
    else navigate(hit.page,hit.file);
  }
  return <>
    <button className="quick-find" disabled={disabled} aria-label="Search Studio and project files" aria-keyshortcuts="Control+k Meta+k"
      title={'Find projects, pages and files · '+shortcut} onClick={show}>
      <Icon d={searchIcon}/><span>Find</span><kbd>{shortcut}</kbd>
    </button>
    <dialog ref={dialog} className="find-dialog" aria-label="Quick find" onClose={()=>setOpen(false)}
      onClick={e=>{if(e.target===dialog.current)dialog.current?.close()}}>
      <header><Icon d={searchIcon} size={20}/><input ref={input} role="combobox" aria-label="Find projects, pages and files"
        aria-expanded={open} aria-controls="find-results" aria-autocomplete="list" aria-activedescendant={current>=0?'hit-'+current:undefined}
        placeholder={project?'Search files, pages and projects':'Search pages and projects'} value={query}
        onChange={e=>{search(e.target.value);move(0)}} onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return;
          if(e.key==='Enter'){e.preventDefault();pick(hits[current])}
          if(hits.length&&['ArrowDown','ArrowUp'].includes(e.key)){
            e.preventDefault();move((current+(e.key==='ArrowDown'?1:-1)+hits.length)%hits.length);
          }
        }}/>
        <button className="iconbtn" aria-label="Close search" onClick={()=>dialog.current?.close()}><Icon d={ICONS.x}/></button>
      </header>
      <div role="listbox" id="find-results" aria-label="Results">
        {hits.map((hit,i)=><button key={hit.file||hit.project||hit.page} id={'hit-'+i} role="option" tabIndex={-1}
          aria-selected={current===i} onClick={()=>pick(hit)} title={hit.file||hit.hint||hit.title}>
          <Glyph name={hit.project?'map':hit.page} size={19}/>
          <span>{hit.title}{hit.hint&&<small>{hit.hint}</small>}</span><em>{hit.category}</em>
        </button>)}
        {!hits.length&&<p>No matches. Try a folder, filename or page.</p>}
      </div>
      <footer><span>↑ ↓ Navigate</span><span>Enter to open</span><span>Esc to close</span>
        {index?.truncated&&<span>Partial file scan</span>}</footer>
    </dialog>
  </>;
}
