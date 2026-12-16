import {looks,palettes,type Settings} from './layout';
import {Glyph} from '../PixelBrand';

type Theme=Settings['theme'];
type Update=(settings:Partial<Settings>)=>void;

// Small palette illustrations. The large map is the live, editable preview.
const skylines:Record<Theme,[string,string,string,string]>={
  Medieval:['#799ac4','#ffd199','#bb7969','#345953'],
  Fantasy:['#7661cd','#e7a7ed','#8a66ba','#3c376d'],
  'Modern city':['#527fba','#a9e7f5','#6a9ea9','#364e68'],
  'Sci-fi':['#255c95','#58e4d5','#5887b4','#173a72'],
  Cyberpunk:['#291955','#ed62a7','#78328d','#241e51'],
  Racing:['#df625e','#ffce87','#ac4f5d','#353457']
};
function ThemeScene({theme}:{theme:Theme}){
  const [top,light,far,dark]=skylines[theme];
  const [wall,trim,roof,grass,,lamp]=palettes[theme];
  const id='uw-sky-'+theme.replace(/[^a-z]/gi,'');
  const fantasy=theme==='Fantasy',future=theme==='Sci-fi';
  const town=theme==='Medieval'||fantasy;
  return <svg aria-hidden="true" viewBox="0 0 96 45" preserveAspectRatio="xMidYMid slice" shapeRendering="crispEdges">
    <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
      <stop stopColor={top}/><stop offset=".83" stopColor={light}/>
    </linearGradient></defs>
    <rect width="96" height="45" fill={'url(#'+id+')'}/>
    <circle cx={town?65:28} cy={future?22:17} r={future?16:9} fill={future?'#88fff0':'#fff3b9'}/>
    <path fill={far} d="M0 18h7v3h6v4h5v3h6v2h9v-4h6v-3h5v-3h5v4h7v4h12v-7h6v-4h4v-4h8v4h5v2h5v26H0Z"/>
    <path fill={dark} d="M0 27h9v4h8v2h8v4h46v-4h8v-5h8v-6h9v23H0Z"/>
    {town?<g>
      <path fill={grass} d="M0 43h14v-4h17v-3h28v2h11v2h14v3h12v2H0Z"/>
      {[17,25,69,77].map((x,i)=><g key={x} transform={'translate('+x+','+(i%2?3:0)+')'}>
        <path fill={dark} d="M-1 39v-5h-5v-5h2v-4h2v-4h1v-4h2v4h1v4h2v4h2v5h-5v5Z"/>
        <path fill={grass} d="M-4 29v-4h2v-4h1v-4h2v12Z"/>
      </g>)}
      {[29,48,40].map((x,i)=><g key={x} transform={'translate('+x+','+([28,21,fantasy?15:24][i])+')'}>
        <path fill={trim} d="M0 0h13v17H0Z"/>
        <path fill={wall} d="M0 1h8v15H0Z"/>
        <path fill={trim} d="M-1 6h10v1H-1ZM2 9h4v7H2ZM1 2h2v3H1ZM5 2h2v3H5ZM9 -10h2v8H9Z"/>
        <path fill={lamp} d="M9 3h2v2H9ZM9 10h2v2H9Z"/>
        <path fill={roof} d="M-2 0v-3h2v-2h2v-3h2v-2h4v2h2v3h2v2h2v3Z"/>
        <path fill={trim} opacity=".56" d="M5 -10h3v2h2v3h2v2h2v3H9v-3H7v-4H5Z"/>
      </g>)}
      {fantasy&&<path fill="#ffdfa2" d="M45 5V1h7v2h-6v2ZM13 9h2v2h-2zm14 6h2v2h-2zm49-9h2v2h-2Z"/>}
      <path fill={dark} d="M12 44h12v-2h13v-3h7v3h10v-4h11v3h13v4H12Z"/>
    </g>:theme==='Racing'?<g>
      <path fill="#50516c" d="M42 27h12l34 18H8Z"/>
      <path stroke="#ffefcb" strokeWidth="2" d="M45 27 20 45M51 27l25 18"/>
      <path stroke="#f55c47" strokeWidth="4" fill="none" d="M33 34V16H62V34"/>
      <path fill="#211e36" d="M29 13H66V22H29Z"/>
      {Array.from({length:9},(_,i)=><rect key={i} x={30+i*4} y={i%2?14:18} width="4" height="4" fill="#fff"/> )}
      <path fill="#fff" d="M47 30h2v3h-2zm-1 7h4v6h-4Z"/>
    </g>:<g>
      {[9,21,35,47,61,74].map((x,i)=>{
        const y=(future?[26,23,16,7,21,27]:[27,19,24,12,7,21])[i];
        return <g key={x}>
          <rect x={x} y={y} width="13" height={44-y} fill={i%2?trim:dark}/>
          <rect x={x} y={y} width="4" height={44-y} fill={roof}/>
          <rect x={x+5} y={y-5} width="1" height="5" fill={trim}/>
          {future&&<path d={'M'+x+' '+y+'h13v3h-13Z'} fill={wall}/>}
          {Array.from({length:Math.floor((41-y)/4)},(_,n)=><rect key={n} x={x+2} y={y+3+4*n} width={future?8:n%2?6:3} height={future?1:2} fill={i%2?lamp:light}/>)}
        </g>;
      })}
      <path fill={dark} d="M0 35h18v4h16v3h22v-5h19v-4h21v12H0Z"/>
    </g>}
  </svg>;
}

export function WorldStyle({settings:s,update,shuffle,edited,reset}:{settings:Settings;update:Update;shuffle:()=>void;edited:boolean;reset:()=>void}){
  const [season,weather]=[s.season,s.weather];
  return <>
    <section className="uw-style">
      <h3>World theme</h3>
      <p>Pick a look for the buildings, streets and scenery.</p>
      <div className="uw-themes">
        {(['Medieval','Fantasy','Cyberpunk','Modern city','Sci-fi','Racing'] as const).map(t=>
          <button key={t} aria-pressed={s.theme===t} onClick={()=>{if(t!==s.theme)update({theme:t})}}>
            <ThemeScene theme={t}/><span>{t}</span>
            {s.theme===t&&<i aria-hidden="true">✓</i>}
          </button>)}
      </div>
    </section>
    <section className="uw-style">
      <div className="uw-line"><h3>Town layout</h3>
        <button className="uw-shuffle" onClick={shuffle}><Glyph name="dice" size={16}/>Shuffle layout</button>
      </div>
      <p>{edited?'Shuffling keeps your manual edits.':'Try new buildings and trees. Undo at any time.'}</p>
      <div className="uw-scale"><b>Map size</b><span>{s.radius*16+8} × {s.radius*16+8} m</span></div>
      <div className="uw-switch" role="group" aria-label="Map size">
        {[1,2,3,4,5].map(r=><button key={r} aria-pressed={s.radius===r}
          aria-label={(r*16+8)+' metre square'} onClick={()=>{if(r!==s.radius)update({radius:r})}}>{r*16+8} m</button>)}
      </div>
      <label><span className="uw-scale"><b>Building density</b><span>{Math.round(s.density*100)}%</span></span>
        <input aria-label="Building density" type="range" min="0" max="1" step=".05" value={s.density} onChange={e=>update({density:+e.target.value})}/>
      </label>
      {edited&&<details><summary>Manual placements</summary>
        <p>Remove your additions and restore the generated scenery. You can undo this change.</p>
        <button onClick={reset}>Reset placements</button>
      </details>}
    </section>
    <section className="uw-style">
      <h3>Atmosphere</h3>
      <div className="uw-switch" role="group" aria-label="Time of day">
        {(['day','sunset','night'] as const).map(time=>
          <button key={time} aria-pressed={time===s.time} onClick={()=>{if(s.time!==time)update({time})}}>
            <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke={time==='night'?'#b8beff':'#ffd495'} strokeLinecap="round" strokeWidth="1.8">
              <path d={time==='day'?'M17 12a5 5 0 1 0-10 0 5 5 0 0 0 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1':
                time==='sunset'?'M6 15a6 6 0 1 1 12 0M2 15h20M5 19h14M12 3v2M4 7l1 1m14 0 1-1':
                'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z'}/>
            </svg>{time.charAt(0).toUpperCase()+time.slice(1)}</button>)}
      </div>
      <div className="uw-pair">
        <label>Season<select value={season} onChange={e=>update({season:e.target.value as Settings['season']})}>
          {['summer','autumn','winter','spring'].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}
        </select></label>
        <label>Weather<select value={weather} onChange={e=>update({weather:e.target.value as Settings['weather']})}>
          {['clear','rain','snow'].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}
        </select></label>
      </div>
      <label>Rendering style<select value={s.look} onChange={e=>update({look:e.target.value as Settings['look']})}>
        {Object.keys(looks).map(t=><option key={t}>{t}</option>)}
      </select></label>
    </section>
  </>;
}
