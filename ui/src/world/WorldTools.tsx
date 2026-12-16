import {useEffect,useRef} from 'react';
import {Glyph} from '../PixelBrand';

export const pages=['Layout','Place','Route','Checks','Asset kit','Motion','Export'] as const;
export type Page=typeof pages[number];
export const pageNames:Record<Page,string>={
  Layout:'Shape world',Place:'Place objects',Route:'Draw route',Checks:'Test paths',
  'Asset kit':'Asset kit',Motion:'Motion',Export:'Export'
};
const guide:Record<Page,[string,string]>={
  Layout:['map','Start with the town on screen. Pick a theme, adjust the size or shuffle the buildings. The preview changes as you work.'],
  Place:['3d','Drag a model onto the map. Click an object to move or turn it. Shift-click selects more than one.'],
  Route:['loop','Click to set the starting point, then click again to extend the path. Choose Objective and click to add a destination.'],
  Checks:['verify','Check for blocked paths and walk through the layout at player height. The game engine still needs to test movement and collisions.'],
  'Asset kit':['pieces','Inspect the included models or bring in your own GLBs. You can also ask the Director to make a new kit.'],
  Motion:['rig','Choose a character, preview its animations and add its rig and clips to the export.'],
  Export:['files','Save a separate copy in your game folder. You can then start the Director to connect the level to gameplay and test it.']
};
export const glyph=(page:Page)=>guide[page][0];
export function WorkshopHelp({dismiss,visit}:{dismiss:()=>void;visit:(p:Page)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const node=ref.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  return <dialog ref={ref} className="uw-guide" aria-labelledby="uw-guide-title" onCancel={dismiss}
    onClick={e=>{if(e.target===ref.current)dismiss()}}>
    <div>
      <div className="uw-line"><h2 id="uw-guide-title">Build your first level</h2>
        <button aria-label="Close guide" onClick={dismiss}><ToolIcon icon="close"/></button></div>
      <p>World Workshop is a 3D level editor. Try any step below. Your draft stays on this device until you export a copy to the project.</p>
      {(['Layout','Place','Route','Checks','Export','Asset kit','Motion'] as Page[]).map((p,i)=>
        <div key={p}>{i===5&&<h3>Optional tools</h3>}
          <button className="uw-lesson" onClick={()=>{dismiss();visit(p)}}>
            <Glyph name={glyph(p)} size={22}/><span><b>{pageNames[p]}</b>{guide[p][1]}</span><ToolIcon icon="next"/>
          </button>
        </div>)}
    </div>
  </dialog>;
}
const paths={
  close:'M6 6l12 12M6 18 18 6',
  next:'M4 12h15m-6-6 6 6-6 6',
  undo:'M9 5l-6 6 6 6M4 11h10a6 6 0 0 1 6 6v2',
  redo:'M15 5l6 6-6 6m5-6H10a6 6 0 0 0-6 6v2',
  grid:'M3 3h18v18H3ZM9 3v18m6-18v18M3 9h18M3 15h18',
  left:'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  right:'M21 10a9 9 0 1 0-2 8M21 4v6h-6',
  help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3v.25',
  export:'M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6',
  mouse:'M12 3a7 7 0 0 0-7 7v4a7 7 0 0 0 14 0v-4a7 7 0 0 0-7-7zm0 0v6',
  check:'m4 12 5 5L20 6'
};
export function ToolIcon({icon}:{icon:keyof typeof paths}){
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" fill="none">
    <path d={paths[icon]}/>
  </svg>;
}
export function WorldMark(){
  return <svg aria-hidden="true" width="39" height="39" viewBox="0 0 36 36" shapeRendering="crispEdges">
    <path fill="#6653b8" d="M1 17l17 8 17-8v7l-17 9-17-9Z"/>
    <path fill="#af96fe" d="M1 17l17 8v8L1 24Z"/>
    <path fill="#8fedcd" d="M1 17 18 9l17 8-17 9Z"/>
    <path fill="#44978b" d="M17 18l8-4 4 2-8 4Z"/>
    <path fill="#f5d79c" d="M7 12h13v6l-7 4-6-3Z"/>
    <path fill="#ae6b81" d="M13 12h7v6l-7 4Z"/>
    <path fill="#ff8a79" d="m5 14 5-8 7-3 5 8-8 4Z"/>
    <path fill="#ffe8c1" d="m6 14 4-7 4 8Zm4 2h2v4h-2Z"/>
    <path fill="#41716b" d="M24 17V8h3v9Z"/>
    <path fill="#52cda5" d="M20 14l3-6h-1l4-7 4 7h-1l3 6Z"/>
    <path fill="#327778" d="M26 1l4 7h-1l3 6h-6Z"/>
  </svg>;
}
