import {useEffect,useRef,useState} from 'react';
import {advance,ceiling,ledge,moveCourier,newAttempt,roof} from './tourRoom';

const towers=Array.from({length:25},(_,i)=>({x:i*16-7,y:51+(i*73%67),w:13+(i*3%11)}));
function Runner({x,y,flip=false,echo=false}:{x:number;y:number;flip?:boolean;echo?:boolean}){
  return <g transform={'translate('+x+' '+y+') scale(1 '+(flip?-1:1)+')'} opacity={echo?.48:1}>
    <path fill="#100e31" d="M-3-18h9v7H4v6H0v2h-4v3h-6v-3h4v-3h2v-6h-2v-4h3zM1-5h5v3h2v2H3z"/>
    <path fill="#9076ea" d="M-4-16h2v-3h7v2h-6v2h-3zM-4-10h3v4h-3zM4-2h4v2H4zM-11-2h6v2h-6z"/>
    <path fill="#78fff5" d="M0-15h7v2H0zM1-10h4v2H1z"/>
    <path fill="#ff6085" d="M-5-13h5v3h-7v1h-6v-2h-6v-2h7v2h4v-2z"/>
  </g>;
}
const label=['Dash','Flip','Rewind'];
const ready=['Jump, then dash across the gap.','Flip near the top, then flip back over the sun.','Rewind at the gate. Your echo opens it.'];
export default function TourRooftop({move,length,tune}:{move:number;length:number;tune:(n:number)=>void}){
  const [room,draw]=useState(newAttempt);
  const sim=useRef(newAttempt());
  const flying=room.phase==='air';
  const canMove=move===2?room.tick>0&&!room.echo&&room.phase!=='landed':flying&&(move===1||room.charge);
  function act(action:'jump'|'move'|'reset'){
    const s=sim.current;
    if(action==='reset')sim.current=newAttempt();
    else if(action==='jump'&&s.phase!=='air')sim.current={...newAttempt(),phase:'air'};
    else if(action==='move'&&canMove)moveCourier(s,move,length);
    draw({...sim.current});
  }
  useEffect(()=>{
    if(!flying)return;
    let id=0,previous=performance.now(),elapsed=0;
    function frame(now:number){
      elapsed+=Math.max(0,Math.min(100,now-previous));previous=now;
      while(elapsed>=1000/60){advance(sim.current,move);elapsed-=1000/60}
      draw({...sim.current});
      if(sim.current.phase==='air')id=requestAnimationFrame(frame);
    }
    id=requestAnimationFrame(frame);
    return ()=>cancelAnimationFrame(id);
  },[flying,move]);
  const echo=room.echo&&room.trail[Math.min(room.trail.length-1,room.tick)];
  const gateOpen=echo&&room.tick>=36&&room.trail.length>=36;
  const message=room.phase==='ready'?ready[move]:room.phase==='gate'?room.echo?'Echo too short. Retry and rewind at the gate.':'Gate closed. Rewind now.':
    room.phase==='miss'?move===0?'Missed. Try a longer dash.':'Missed. Jump to retry.':
    room.phase==='landed'?'Landed '+((room.x-ledge)/12).toFixed(1)+' m past the edge.':
    move===0?!room.charge?'Dash spent':room.spark?'Dash now!':'Recharged!':move===1?room.flipped?'Flip back over the sun!':'Flip gravity!':room.echo?'Follow the echo.':'Reach the gate.';
  return <div className="tour-rooftop" tabIndex={0} role="group" aria-label="Play Night Shift. J to jump, K for the special move, R to retry."
    onKeyDown={e=>{
      if(e.altKey||e.ctrlKey||e.metaKey||e.nativeEvent.isComposing)return;
      const key=e.key.toLowerCase();
      if(!['j','k','r'].includes(key))return;
      e.preventDefault();
      if(!e.repeat)act(key==='j'?'jump':key==='k'?'move':'reset');
    }}>
    <svg viewBox="0 0 360 172" preserveAspectRatio="xMidYMid meet" role="img" aria-label={'Night Shift. '+message} data-phase={room.phase}>
      <defs>
        <linearGradient id="ns-sky" x1="0" x2="0" y2="1">
          <stop stopColor="#432689"/><stop offset=".46" stopColor="#e8578c"/><stop offset=".8" stopColor="#ffb06e"/>
        </linearGradient>
        <pattern id="ns-panes" width="9" height="7" patternUnits="userSpaceOnUse"><rect x="1" y="2" width="4" height="2" fill="#ffa2b8" opacity=".32"/></pattern>
      </defs>
      <rect width="360" height="172" fill="url(#ns-sky)"/>
      <circle cx="183" cy="81" r="36" fill="#ffe6a2"/>
      <path fill="#ffc4b4" opacity=".52" d="M80 52h96v2H80zM142 68h78v2h-78zM180 78h79v1h-79zM4 71h56v1H4zM248 39h84v3h-84z"/>
      {towers.map(({x,y,w},i)=><g key={x}>
        <path d={'M'+(x+5)+' '+(y-8)+'v9'} stroke="#6b336d"/>
        <rect x={x} y={y} width={w} height={126} fill={i%2?'#8a407a':'#5b316a'}/>
        <rect x={x} y={y} width={w} height={126} fill="url(#ns-panes)"/>
      </g>)}
      {[0,ledge].map(x=><g key={x} transform={'translate('+x+' '+roof+')'}>
        <rect width={x?146:102} height="51" fill="#171130"/>
        <rect width={x?146:102} height="3" fill="#85f3ef"/>
        <path d="M3 6h92M8 12h17m2 0h22m6 0h18M8 18h9" stroke="#553b8e" strokeWidth="3"/>
      </g>)}
      <path fill="#fcedb3" d="M323 121V76h2v1h22l-7 6 7 6h-22v32z"/>
      {move===0&&room.spark&&<path fill="#89fff8" stroke="#19678e" strokeWidth="1" d="M180 28l3 10 8 2-8 3-3 9-3-9-8-3 8-2z"/>}
      {move===1&&<path d={'M0 '+ceiling+'h360'} stroke="#94ecff" strokeWidth={4}/>}
      {move===2&&<path d="M195 15V162" stroke={gateOpen?'#98ffeb':'#ff3263'} opacity={gateOpen?.23:1} strokeWidth="5"/>}
      {echo&&<Runner x={echo.x} y={echo.y} echo/>}
      <Runner x={room.x} y={room.y} flip={room.flipped}/>
      {room.phase==='landed'&&<path d={'M'+ledge+' 138H'+room.x} stroke="#b6ffeb" strokeDasharray="3 2" strokeWidth={2}/>}
    </svg>
    <strong role="status">{message}</strong>
    <div>
      <button onClick={()=>act('jump')} aria-disabled={flying}><kbd>J</kbd>{room.tick&&!flying?'Retry jump':'Jump'}</button>
      <button onClick={()=>act('move')} aria-disabled={!canMove}><kbd>K</kbd>{label[move]}</button>
      <button onClick={()=>act('reset')}><kbd>R</kbd>Reset</button>
    </div>
    {move===0&&<label>Dash length <input type="range" min="2" max="7" step=".5" value={length} disabled={flying}
      aria-valuetext={length+' metres'} onChange={e=>{tune(Number(e.target.value));act('reset')}}/><b>{length} m</b></label>}
  </div>;
}
