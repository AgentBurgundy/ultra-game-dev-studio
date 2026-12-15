import {useEffect,useRef,useState,type RefObject} from 'react';
import {ICONS,Icon} from './kit';

const searchIcon='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6';
const shortcut=/Mac/.test(navigator.platform)?'⌘ F':'Ctrl F';
type Props={log:RefObject<HTMLElement>;follow:RefObject<HTMLElement>;enabled:boolean};

// Search the rendered conversation, including visible assignments. Ranges
// keep React's markup, selectable text and copy buttons intact.
function findText(root:HTMLElement,query:string){
  const found:Range[]=[];
  if(!query)return found;
  const expression=new RegExp(query.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&'),'giu');
  const nodes=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  let text:Node|null;
  while((text=nodes.nextNode())){
    const parent=text.parentElement;
    if(!parent||parent.closest('button,select,textarea,script,style,[hidden],[aria-hidden="true"]'))continue;
    const content=text.nodeValue||'';
    for(const match of content.matchAll(expression)){
      const range=new Range();
      range.setStart(text,match.index!);range.setEnd(text,match.index!+match[0].length);
      if(range.getClientRects().length)found.push(range);
      if(found.length===1000)return found;
    }
  }
  return found;
}

export function useConversationFind({log,follow,enabled}:Props){
  const [open,show]=useState(false);
  const [query,search]=useState('');
  const [selected,select]=useState(0);
  const [hits,update]=useState<Range[]>([]);
  const input=useRef<HTMLInputElement>(null);
  const current=Math.max(0,Math.min(selected,hits.length-1));
  const step=(direction:number)=>{if(hits.length)select((current+direction+hits.length)%hits.length)};
  function close(){
    show(false);search('');select(0);follow.current?.focus({preventScroll:true});
  }
  useEffect(()=>{
    if(!enabled){show(false);search('');select(0);return}
    function shortcut(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||!(e.metaKey||e.ctrlKey)||
         e.key.toLowerCase()!=='f'||document.querySelector('dialog[open],.cm-editor:focus-within'))return;
      e.preventDefault();
      show(true);input.current?.select();
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[enabled]);
  useEffect(()=>{if(open)input.current?.focus()},[open]);
  useEffect(()=>{
    const root=log.current;
    if(!root||!open||!query.trim()){update([]);return}
    const scan=()=>update(findText(root,query.trim()));
    scan();
    let timer:number;
    const observer=new MutationObserver(()=>{
      window.clearTimeout(timer);
      timer=window.setTimeout(scan,160);
    });
    observer.observe(root,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['open']});
    return ()=>{observer.disconnect();window.clearTimeout(timer)};
  },[open,log,query]);
  useEffect(()=>{
    const root=log.current,hit=hits[current];
    if(!root||!open||!hit)return;
    const article=hit.startContainer.parentElement?.closest('article,.build-card');
    const highlight=typeof Highlight!=='undefined'&&!!CSS.highlights;
    if(highlight){
      CSS.highlights.set('studio-matches',new Highlight(...hits));
      CSS.highlights.set('studio-current',new Highlight(hit));
    }else article?.classList.add('matched-message');
    if(input.current===document.activeElement||document.activeElement?.closest('.conversation-find')){
      const box=root.getBoundingClientRect(),rect=hit.getBoundingClientRect();
      root.scrollTop+=rect.top-box.top-(box.height-rect.height)/2;
    }
    return ()=>{
      article?.classList.remove('matched-message');
      if(highlight){CSS.highlights.delete('studio-matches');CSS.highlights.delete('studio-current')}
    };
  },[hits,current,log,open]);
  const trigger=enabled&&<button className="iconbtn search-chat" onClick={()=>open?close():show(true)}
    title={'Find in conversation · '+shortcut} aria-label="Find in conversation" aria-expanded={open} aria-keyshortcuts="Control+f Meta+f">
    <Icon d={searchIcon} size={16}/>
  </button>;
  const bar=enabled&&open&&<div className="conversation-find" role="search" aria-label="Director conversation"
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();close()}
      if(e.target===input.current&&e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1)}
    }}>
    <Icon d={searchIcon} size={16}/>
    <input ref={input} value={query} aria-label="Search messages" maxLength={240} autoComplete="off" spellCheck={false}
      onChange={e=>{select(0);search(e.target.value)}} placeholder="Find in conversation"/>
    <span role="status">{!query.trim()?'':hits.length?(current+1)+' of '+hits.length+(hits.length===1000?'+':''):'No matches'}</span>
    <button className="iconbtn" title="Previous · Shift + Enter" aria-label="Previous match" disabled={!hits.length} onClick={()=>step(-1)}><Icon d="M6 15l6-6 6 6"/></button>
    <button className="iconbtn" title="Next · Enter" aria-label="Next match" disabled={!hits.length} onClick={()=>step(1)}><Icon d="M6 9l6 6 6-6"/></button>
    <button className="iconbtn" title="Close · Esc" aria-label="Close conversation search" onClick={close}><Icon d={ICONS.x}/></button>
  </div>;
  return {trigger,bar,open};
}
