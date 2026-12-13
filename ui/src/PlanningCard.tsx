import {useEffect,useRef,useState} from 'react';
import {chapters,cleanAnswers,visibleQuestions,type Answers} from './planning';
import {Portrait} from './pixel';

type Props={initial:Answers;startPage?:number;remember?:(answers:Answers,page:number)=>void;action:string;cancel:()=>void;finish:(answers:Answers)=>void};
export function PlanningCard({initial,startPage=0,remember,action,cancel,finish}:Props){
  const [page,setPage]=useState(startPage);
  const [answers,setAnswers]=useState(initial);
  useEffect(()=>{remember?.(answers,page)},[answers,page]);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus({preventScroll:true});heading.current?.parentElement?.scrollTo(0,0)},[page]);
  const change=(key:string,value:string)=>{
    const next={...answers,[key]:value};
    if(key==='release'&&value==='Roblox')next.engine='Roblox';
    if(key==='release'&&value!=='Roblox'&&next.engine==='Roblox')next.engine='Auto';
    setAnswers(cleanAnswers(next));
  };
  const last=page===chapters.length-1;
  return <section className="brief-interview" aria-label="Plan with the Director">
    <header><Portrait role="orchestrator" size={34}/><strong>Director</strong><span>{page+1} / {chapters.length}</span></header>
    <nav className="brief-progress" aria-label="Planning sections">{chapters.map((chapter,i)=>
      <button key={chapter.title} onClick={()=>setPage(i)} title={chapter.title} aria-label={chapter.title} aria-current={page===i?'step':undefined} data-done={i<page}/>
    )}</nav>
    <div className="brief-questions">
      <h2 ref={heading} tabIndex={-1}>{chapters[page].title}</h2>
      <p>Skip any question. I’ll choose the rest. Ads stay off unless you opt in.</p>
      {visibleQuestions(page,answers).map(q=>{
        const value=answers[q.key]||'';
        const choices=q.key!=='engine'?q.choices:answers.release==='Roblox'?['Roblox']:answers.release?q.choices.filter(v=>v!=='Roblox'):q.choices;
        return <fieldset key={q.key}><legend>{q.ask}</legend>
          <div>{choices.map(v=><button type="button" className="deck-btn" key={v} aria-pressed={value===v}
            onClick={()=>change(q.key,value===v?(q.key==='engine'?'Auto':''):v)}>{v}</button>)}</div>
          {q.custom&&<input aria-label={q.label} placeholder={choices.length?'Or give your own answer':'Describe a win, a failure and a retry'} maxLength={180}
            value={choices.includes(value)?'':value} onChange={e=>setAnswers({...answers,[q.key]:e.target.value})}/>}
          {q.key==='engine'&&value==='Unity'&&<small>{answers.release==='Web'?'Play will look for a Unity Web export.':'Play will look for a native Unity player. A source project opens in the editor.'}</small>}
        </fieldset>;
      })}
    </div>
    <footer><button className="deck-btn" onClick={cancel}>Cancel</button>
      {page>0&&<button className="deck-btn" onClick={()=>setPage(page-1)}>Back</button>}
      {!last&&<button className="deck-btn finish-brief" onClick={()=>finish(cleanAnswers(answers))}>Let Director decide the rest · {action}</button>}
      <button className="launch" onClick={()=>last?finish(cleanAnswers(answers)):setPage(page+1)}>{last?action:'Next'}</button></footer>
  </section>;
}
