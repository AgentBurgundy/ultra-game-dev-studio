import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Glyph} from './PixelBrand';
import {Icon,ICONS} from './kit';
import {CopyText} from './CopyText';

function preference(key:string){
  try{return localStorage.getItem(key)}catch{return null}
}
function store(key:string,value:string|null){
  try{if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value)}
  catch{/* This window can still use the selected layout. */}
}

export function useSidebar(){
  const [focused,setFocused]=useState(false);
  const [narrow,setNarrow]=useState(()=>matchMedia('(max-width: 1140px)').matches);
  const key=narrow?'studio-sidebar-compact':'studio-sidebar';
  const [overrides,choose]=useState<Record<string,boolean>>({});
  const saved=preference(key);
  const collapsed=overrides[key]??(saved===null?narrow:saved==='rail');
  function toggle(){
    if(focused){setFocused(false);return}
    store(key,collapsed?'full':'rail');
    choose(prev=>({...prev,[key]:!collapsed}));
  }
  useEffect(()=>{
    const query=matchMedia('(max-width: 1140px)');
    const resize=()=>setNarrow(query.matches);
    query.addEventListener('change',resize);
    return ()=>query.removeEventListener('change',resize);
  },[]);
  useEffect(()=>{
    function keyDown(e:KeyboardEvent){
      if(e.defaultPrevented||e.repeat||e.isComposing||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey)||
        e.key!=='\\'||document.querySelector('dialog[open], .cm-editor:focus-within'))return;
      e.preventDefault();toggle();
    }
    window.addEventListener('keydown',keyDown);
    return ()=>window.removeEventListener('keydown',keyDown);
  },[collapsed,key,focused]);
  const text=focused?'Exit focus view':collapsed?'Expand sidebar':'Collapse sidebar';
  const control=<button type="button" className="sidebar-toggle iconbtn" aria-expanded={!collapsed&&!focused} aria-controls="studio-navigation"
    aria-label={text} title={text+' · '+(/Mac/.test(navigator.platform)?'⌘':'Ctrl')+' + \\'} onClick={toggle}>
    <Icon d="M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM9 4v16" size={18}/>
  </button>;
  return {collapsed,control,focused,setFocused};
}

const keyboardIcon='M2 5h20v14H2zM5 9h.2M8.5 9h.2M12 9h.2M15.5 9h.2M19 9h.2M5 12h.2M8.5 12h.2M12 12h.2M15.5 12h.2M19 12h.2M8 15h8';
export function KeyboardGuide({openTour}:{openTour:()=>void}){
  const guide=useRef<HTMLDialogElement>(null);
  const cmd=/Mac/.test(navigator.platform)?'⌘':'Ctrl';
  const groups=[
    ['Studio', [['Find a page, project or file',cmd,'K'],['Toggle sidebar',cmd,'\\'],['Keyboard shortcuts',cmd,'/']]],
    ['Director', [['Toggle focus view',cmd,'Shift','F'],['Find in conversation',cmd,'F'],['Next match','Enter'],['Previous match','Shift','Enter'],
      ['Apply an assignment edit',cmd,'Enter']]],
    ['Writing', [['New line in a message','Shift','Enter'],['Save a game piece brief',cmd,'S']]]
  ] as const;
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if(e.key!=='/'||!(e.ctrlKey||e.metaKey)||e.repeat||e.isComposing||e.defaultPrevented||e.altKey||e.shiftKey)return;
      const dialog=guide.current;
      if(!dialog||!dialog.open&&document.querySelector('dialog[open],.cm-editor:focus-within'))return;
      e.preventDefault();
      if(dialog.open)dialog.close();
      else dialog.showModal();
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[]);
  return <>
    <button type="button" className="key-help" title={'Keyboard shortcuts · '+cmd+' + /'} aria-label="Keyboard shortcuts"
      aria-haspopup="dialog" aria-keyshortcuts="Control+/ Meta+/" onClick={()=>guide.current?.showModal()}>
      <Icon d={keyboardIcon} size={18}/>
    </button>
    {createPortal(<dialog className="key-guide" ref={guide} aria-labelledby="shortcut-heading"
      onClick={e=>{if(e.target===e.currentTarget)guide.current?.close()}}>
      <div>
        <header><Icon d={keyboardIcon} size={21}/><h2 id="shortcut-heading">Keyboard shortcuts</h2>
          <button className="iconbtn" aria-label="Close shortcuts" onClick={()=>guide.current?.close()}><Icon d={ICONS.x}/></button>
        </header>
        {groups.map(([section,rows])=><section key={section}><h3>{section}</h3>
          {rows.map(([label,...keys])=><div key={label}><span>{label}</span>{keys.map(k=><kbd key={k}>{k}</kbd>)}</div>)}
        </section>)}
        <button className="key-tour" onClick={()=>{guide.current?.close();openTour()}}>Take the Studio tour <kbd>F1</kbd></button>
      </div>
    </dialog>,document.body)}
  </>;
}

const min=286;
const widthKey='studio-details-width';
export function DetailsDivider(){
  const divider=useRef<HTMLDivElement>(null);
  const drag=useRef<{x:number;width:number;pointer:number}>();
  const [bounds,setBounds]=useState({width:min,max:500});
  function set(value?:number,save=true){
    const room=divider.current?.parentElement;
    if(!room)return;
    const px=value===undefined?null:Math.max(min,Math.min(bounds.max,Math.round(value)))+'px';
    room.style.setProperty('--details-width',px??'');
    if(save)store(widthKey,px);
  }
  useEffect(()=>{
    const room=divider.current!.parentElement!;
    const side=divider.current!.nextElementSibling!;
    const value=preference(widthKey);
    if(value&&/^\d{3}px$/.test(value))room.style.setProperty('--details-width',value);
    const observer=new ResizeObserver(()=>{
      const width=side.clientWidth+1,max=Math.max(min,Math.min(500,room.clientWidth-468));
      setBounds(last=>width===last.width&&max===last.max?last:{width,max});
    });
    observer.observe(room);observer.observe(side);
    return ()=>observer.disconnect();
  },[]);
  return <div className="details-divider" role="separator" aria-label="Resize game details" aria-orientation="vertical"
    title="Drag to resize · Double-click to reset" ref={divider} tabIndex={0}
    aria-valuemin={min} aria-valuenow={bounds.width} aria-valuemax={bounds.max} aria-valuetext={bounds.width+' pixels'}
    onKeyDown={e=>{
      const step=e.shiftKey?48:16;
      if(e.key==='ArrowLeft')set(bounds.width+step);
      else if(e.key==='ArrowRight')set(bounds.width-step);
      else if(e.key==='Home')set(min);
      else if(e.key==='End')set(bounds.max);
      else if(e.key==='Enter')set();
      else return;
      e.preventDefault();
    }}
    onDoubleClick={()=>set()}
    onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={pointer:e.pointerId,x:e.clientX,width:bounds.width};
    }}
    onPointerMove={e=>{
      const start=drag.current;
      if(start?.pointer===e.pointerId)set(start.width+start.x-e.clientX,false);
    }}
    onLostPointerCapture={e=>{
      if(drag.current?.pointer!==e.pointerId)return;
      drag.current=undefined;
      store(widthKey,e.currentTarget.parentElement!.style.getPropertyValue('--details-width')||null);
    }}/>
}

export function WorkspaceAlert({message,dismiss}:{message:string;dismiss:()=>void}){
  return <div className="workspace-alert">
    <Icon d={ICONS.warn} size={18}/>
    <span role="alert">{message.replace(/^Error:\s*/,'')}</span>
    <CopyText value={message}/>
    <button className="iconbtn" aria-label="Dismiss message" onClick={dismiss}><Icon d={ICONS.x}/></button>
  </div>;
}

export function OpenGame({page,create,open,github}:{page:'map'|'verify';create:()=>void;open:()=>void;github:()=>void}){
  const tests=page==='verify';
  return <div className="game-page game-empty">
    <div>
      <Glyph name={page} size={44}/>
      <h1>{tests?'What would you like to test?':'Explore your game files'}</h1>
      <p>{tests?'Open a project to see available checks, run playtests and review results with the Director.':
        'Open a game folder to see the engine, source files, assets and checks Studio found.'}</p>
      <div>
        <button className="launch" onClick={open}><Icon d={ICONS.folder}/>Import game</button>
        <button className="deck-btn" onClick={github}>Clone from GitHub</button>
      </div>
      <button className="start-local" onClick={create}>Choose a folder for a new game</button>
    </div>
  </div>;
}
