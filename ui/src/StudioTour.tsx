import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {Glyph,Mark,Wordmark} from './PixelBrand';
import {Portrait,Skyline} from './pixel';
import {Icon,ICONS} from './kit';
import {looks} from './postStudioData';
import {ENGINES} from './specialists';
import TourRooftop from './TourRooftop';
import {mergePitch,moves,pitchDraft,pitchFor,planText} from './tourRoom';
import './studio-tour.css';

const Robot=lazy(()=>import('./TourRobot'));
const Look=lazy(()=>import('./TourLook'));
const seen='studio-tour-seen';
export function useStudioTour(loaded:boolean,existing:boolean){
  const [visible,setVisible]=useState(false);
  const checked=useRef(false);
  useEffect(()=>{
    if(!loaded||checked.current)return;
    checked.current=true;
    // Returning users can launch the tour without interrupting an open game.
    try{
      if(!existing&&!localStorage.getItem(seen)&&!localStorage.getItem('provider-welcome-seen')&&
        !localStorage.getItem('last-project')&&!document.querySelector('dialog[open]'))setVisible(true);
    }catch{/* Let the user open it manually if preferences are unavailable. */}
  },[loaded,existing]);
  useEffect(()=>{
    if(!loaded)return;
    const replay=(e:KeyboardEvent)=>{
      if(e.key!=='F1'||e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey||e.isComposing)return;
      e.preventDefault();
      if(!e.repeat&&!document.querySelector('dialog[open]'))setVisible(true);
    };
    window.addEventListener('keydown',replay);
    return ()=>window.removeEventListener('keydown',replay);
  },[loaded]);
  function close(){
    try{localStorage.setItem(seen,'yes')}catch{/* Session only. */}
    setVisible(false);
  }
  return {visible,close,show:()=>setVisible(true)};
}

const team=[
  ['gameplay','code','Gameplay','Tune the pace of each stride.'],
  ['animator','animation','Animator','Inspect the joints at quarter speed.'],
  ['tester','review','Playtester','Check foot contact from the side.']
] as const;
const grades=['ice','amber','silver'].map(id=>looks.find(l=>l.id===id)!);
const steps=['Director','Team','Art tools','Build plan','Start'];
const nextLabels=['Meet the team','Try art tools','Preview the plan','Get started'];
const targets:Record<string,string>={
  Auto:'Connect the route, countdown and retry in one playable scene.',
  Unity:'Add the rooftop scene to the Unity build and verify the player starts in it.',
  Unreal:'Set the default map and pawn, then package the Unreal project.',
  Roblox:'Set the spawn location and connect the timer to the Roblox server.',
  'three.js':'Add the three.js scene to the browser entry point and bind the controls.'
};
const back='M19 12H5m6 6-6-6 6-6';
const arrow='M5 12h14m-6-6 6 6-6 6';
type Props={
  close:()=>void;newGame:()=>void;tryPitch:(text:string,engine:string)=>void;importGame:()=>void;
  setup:()=>void;available:number;scanning:boolean;preview:boolean;openTools:()=>void;openAutopilot:()=>void;busy:boolean;
};

export function StudioTour({close,newGame,tryPitch,importGame,setup,available,scanning,preview,openTools,openAutopilot,busy}:Props){
  const modal=useRef<HTMLDialogElement>(null);
  const title=useRef<HTMLHeadingElement>(null);
  const [step,select]=useState(0);
  const [pitch,pick]=useState(0);
  const [specialist,inspect]=useState<typeof team[number][0]>('animator');
  const [look,apply]=useState(grades[0]);
  const [engine,target]=useState('Auto');
  const [length,tune]=useState(4);
  const choices=planText(pitch,length,look.name);
  const [edited,setEdited]=useState<{text:string;base:typeof choices}>();
  const example=pitchFor(pitch,length);
  const starter=edited?.text??pitchDraft(choices);
  const changes=edited&&[edited.base.hook!==choices.hook&&(pitch===0?length+' m dash':moves[pitch]),
    edited.base.palette!==choices.palette&&look.name].filter(Boolean).join(' · ');
  const merged=edited?mergePitch(starter,edited.base,choices):starter;
  const assignments=[
    ['code','Gameplay',example.task],
    ['post-process','Post-processing','Use the '+look.name+' grade and keep the route easy to read.'],
    ['technical-art','Integration',targets[engine]],
    ['review','Playtester',example.test]
  ];
  const last=step===steps.length-1;
  const ready=available>0;
  useEffect(()=>{
    const dialog=modal.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  useEffect(()=>{
    title.current?.focus({preventScroll:true});
    if(modal.current)modal.current.scrollTop=0;
  },[step]);
  function leave(action?:()=>void){
    modal.current?.close();
    close();
    action?.();
  }
  return <dialog className="studio-tour" ref={modal} aria-label="Ultra Studio tour" onCancel={e=>{e.preventDefault();leave()}}
    onKeyDown={e=>{
      if(e.defaultPrevented||e.nativeEvent.isComposing||e.altKey||e.metaKey||e.ctrlKey||
        (e.target as HTMLElement).closest('textarea,input,.tour-robot-stage,.tour-rooftop'))return;
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
        e.preventDefault();select(Math.min(steps.length-1,Math.max(0,step+(e.key==='ArrowRight'?1:-1))));
      }
    }}>
    <header>
      <div className="tour-brand" aria-hidden="true"><Mark/><Wordmark/></div>
      <nav aria-label="Tour steps">{steps.map((label,i)=>
        <button type="button" key={label} aria-current={step===i?'step':undefined} data-step={i} onClick={()=>select(i)}>
          <span>{i+1}</span>{label}
        </button>)}</nav>
      <button type="button" className="tour-skip" onClick={()=>leave()}>{last?'Close':'Skip tour'}<Icon d={ICONS.x} size={15}/></button>
    </header>
    <div className="tour-spread" data-step={step}>
      <section className="tour-media" aria-label="Interactive sample">
        {step===0||last?<div className="tour-pitch">
          {last?<div className="tour-sky"><Skyline/><strong>Night Shift</strong></div>:
            <TourRooftop key={pitch} move={pitch} length={length} tune={tune}/>}
          {last?<div className="tour-draft">
            {changes&&<div className="tour-changes" role="status">
              <span>Plan changed · {changes}{merged.length>1200&&' · Shorten your draft to merge.'}</span>
              <button type="button" disabled={merged.length>1200} onClick={()=>setEdited({base:choices,text:merged})}>Merge</button>
              <button type="button" onClick={()=>setEdited({base:choices,text:starter})}>Keep mine</button>
            </div>}
            <label>Sample message{engine!=='Auto'&&' · '+engine}<textarea aria-label="Sample message" maxLength={1200} rows={4} value={starter} onChange={e=>setEdited({text:e.target.value,base:edited?.base??choices})}/></label>
            <div>{edited!==undefined&&<button className="tour-reset" onClick={()=>setEdited(undefined)}>Reset</button>}
              <button type="button" className="tour-use" disabled={busy||!!changes||!starter.trim()} onClick={()=>leave(()=>tryPitch(starter.trim(),engine))}>
                Open as a new draft <Icon d={arrow} size={15}/>
              </button></div>
          </div>:<div className="tour-response" aria-live="polite">
            <Portrait role="orchestrator" size={36}/>
            <div><b>Director</b><p>{example.hook}</p></div>
          </div>}
        </div>:step===3?<div className="tour-plan">
          <header><strong>Night Shift</strong><span>{engine==='Auto'?'First playable':engine}</span></header>
          <ol aria-live="polite">{assignments.map(([role,name,goal])=>
            <li key={name}><Portrait role={role} size={32}/><div><strong>{name}</strong><p>{goal}</p></div></li>
          )}</ol>
        </div>:<Suspense fallback={<div className="tour-loading" role="status">Opening preview…</div>}>
          {step===1?<Robot role={specialist}/>:<Look look={look.id}/>}
        </Suspense>}
        <span className="tour-tag"><i/>{step===1?'Sample rig':step===2?'Sample scene':step===3?'Sample plan':step===0?'Play Night Shift':'Sample game'}</span>
      </section>
      <div className="tour-content">
        <div className="tour-kicker">{['Meet the Director','Your specialists','Post-processing','Build and playtest','Your workspace'][step]}</div>
        <h1 tabIndex={-1} ref={title}>{['Pitch your first game.','Direct the team.','Set the mood.','Plan a playable build.','Make it yours.'][step]}</h1>
        {step===0?<><p>Describe a game to the Director. It helps you shape the idea, then coordinates AI artists, developers and playtesters.</p>
          <h2>Try a special move. Can your courier reach the next roof?</h2>
          <div className="tour-options" role="group" aria-label="Choose a move">
            {moves.map((name,i)=><button key={name} aria-pressed={pitch===i} onClick={()=>pick(i)}>
              <Glyph name={['wand','loop','dice'][i]} size={22}/>{name}<i/>
            </button>)}
          </div></>:step===1?<><p>Give feedback while a build runs. You can revise a single assignment and keep the rest of the team working.</p>
          <h2>See the same walk through three roles.</h2>
          <div className="tour-options" role="group" aria-label="Inspect a role">
            {team.map(([role,id,label,detail])=><button key={role} data-specialist={role} aria-pressed={role===specialist} onClick={()=>inspect(role)}>
              <Portrait role={id} size={30}/><span>{label}<small>{detail}</small></span><i/>
            </button>)}
          </div></>:step===2?<><p>Try a look in Post-processing, save it as a game piece, then ask a specialist to apply it to your project.</p>
          <h2>Pick a grade and drag the divider.</h2>
          <div className="tour-options" role="group" aria-label="Choose a color grade">
            {grades.map(l=><button key={l.id} aria-pressed={l===look} onClick={()=>apply(l)}>
              <span className="tour-swatch" data-grade={l.id}/>{l.name}<i/>
            </button>)}
          </div></>:step===3?<><p>Here’s how the team could turn your choices into one playable level. Switch engines to see how the integration work changes.</p>
          <h2>Which engine would you like to try?</h2>
          <div className="tour-options tour-engines" role="group" aria-label="Sample engine">
            {ENGINES.filter(e=>e!=='Auto').map(e=><button key={e} data-engine={e} aria-pressed={e===engine} onClick={()=>target(e)}>
              {e}<i/>
            </button>)}
          </div>
          <button className="tour-auto" aria-pressed={engine==='Auto'} onClick={()=>target('Auto')}>
            <Icon d={engine==='Auto'?ICONS.check:ICONS.refresh} size={15}/>Choose later
          </button>
          <small>Only the sample draft uses this choice. Game details shows setup checks for your engine.</small>
          </>:<>
          <p>Open your sample as a draft or start with your own idea. Connect a provider when you’re ready to chat.</p>
          <button className="tour-provider" onClick={setup}><Icon d={ICONS.plug} size={19}/>
            <span>{preview?'Preview providers':ready?'Choose your AI':'Connect your AI'}
              <small>{preview?'Sample models in this browser':ready?'Models listed for '+available+' provider'+(available===1?'':'s'):scanning?'Checking this computer…':'One provider is enough to start.'}</small></span>
            <Icon d={arrow} size={16}/>
          </button>
          <div className="tour-options tour-links">
            <button className="tour-new" disabled={busy} onClick={()=>leave(newGame)}><Glyph name="director" size={19}/>Start a new game<Icon d={arrow} size={15}/></button>
            <button disabled={busy} onClick={()=>leave(importGame)}><Glyph name="files" size={19}/>Import a game<Icon d={arrow} size={15}/></button>
            <button onClick={()=>leave(openAutopilot)}><Glyph name="loop" size={19}/>Open three.js Autopilot<Icon d={arrow} size={15}/></button>
            <button onClick={()=>leave(openTools)}><Glyph name="post" size={19}/>Explore Post-processing<Icon d={arrow} size={15}/></button>
          </div>
          {busy&&<small role="status">Finish the active chat before switching games.</small>}
        </>}
      </div>
    </div>
    <footer>
      <span><Icon d={ICONS.shield} size={15}/>{last?'AI requests can use provider credits.':'Local preview · No AI messages sent'}</span>
      {step>0&&<button type="button" className="tour-back" onClick={()=>select(step-1)}><Icon d={back} size={15}/>Back</button>}
      {!last?<button type="button" className="launch tour-next" onClick={()=>select(step+1)}>{nextLabels[step]}<Icon d={arrow} size={17}/></button>:
        <button type="button" className="tour-finish" onClick={()=>leave()}>Finish tour<Icon d={ICONS.check} size={16}/></button>}
    </footer>
  </dialog>;
}
