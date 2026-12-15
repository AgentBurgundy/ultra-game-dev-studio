import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {Icon} from './kit';
import {looks} from './postStudioData';
import {createPostRenderer} from './postStudioRender';
import {renderSample} from './postStudioScene';
import './tour-look.css';

export default function TourLook({look}:{look:string}){
  const preset=looks.find(item=>item.id===look)??looks[0];
  const [split,setSplit]=useState(46);
  const [status,setStatus]=useState<'loading'|'ready'|'unavailable'>('loading');
  const unavailable=status==='unavailable';
  const original=useRef<HTMLCanvasElement>(null);
  const preview=useRef<HTMLDivElement>(null);
  const renderer=useRef<ReturnType<typeof createPostRenderer>>();

  useEffect(()=>{
    if(unavailable)return;
    const host=preview.current!;
    const lost=()=>setStatus('unavailable');
    host.addEventListener('webglcontextlost',lost,true);
    return ()=>{
      host.removeEventListener('webglcontextlost',lost,true);
      renderer.current?.dispose();
      renderer.current=undefined;
    };
  },[unavailable]);

  // Grade the same source as Post-processing studio. Dragging only moves
  // the CSS clip, so the GPU does no additional grading during a comparison.
  useEffect(()=>{
    if(unavailable)return;
    const frame=requestAnimationFrame(()=>{
      try{
        if(!renderer.current){
          const source=original.current!;
          renderSample(source);
          renderer.current=createPostRenderer(preview.current!);
          renderer.current.setSource(source,[],[]);
        }
        renderer.current.render(preset);
        setStatus('ready');
      }catch{
        setStatus('unavailable');
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[preset,unavailable]);

  return <div className="tour-look" style={{'--cut':split+'%'} as CSSProperties}>
    <canvas ref={original} aria-label="Sunset gate, original scene"/>
    <div className="tour-look-preview" ref={preview} hidden={status!=='ready'}/>
    {status==='ready'?<>
      {split>22&&<span className="tour-look-label">Original</span>}
      {split<72&&<span className="tour-look-label graded">{preset.name}</span>}
      <input type="range" min="0" max="100" value={split} aria-label="Compare original and processed scene"
        aria-valuetext={split+'% original, '+(100-split)+'% '+preset.name}
        onChange={e=>setSplit(e.currentTarget.valueAsNumber)}/>
      <div className="tour-look-grip" aria-hidden="true">
        <Icon d="M9 7l-5 5 5 5M15 7l5 5-5 5" size={22}/>
      </div>
    </>:<span className="tour-look-label" role="status">
      {status==='loading'?'Preparing preview…':'Preview unavailable. Comparing looks requires WebGL 2.'}
    </span>}
  </div>;
}
