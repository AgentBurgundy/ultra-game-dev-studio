import {memo} from 'react';
import {roleOf} from './specialists';

// Original 16px party portraits. Palettes follow each specialist throughout a run.
const portraits:Record<string,string[]>={
 'post-process':['...........y','....ccc...ywy','..ccwwwcc..y','..sssssss','.ccccccccccccc','.c####ccc####c','.c#ww#ccc#ww#c','.s#cc#sss#cc#s','..s###s.s###s','...sccyyyccs','...scwwwwwcs','..ccscccccscc','..sscyyyyyscs','....ss...ss'],
 orchestrator:['.......yy','......yyyy','.....wwccc','....wwccccs','....wccsccss','...wwcccccsss','..wwcccccccsss','.wwyyyyyyyyyyys','ccssssssssssssss','...s########s','...s#ww##ww#s','...s#cc##cc#s','....########','...scwcyycwcs','..sccscyycsccs','..scsccccccscs'],
 branding:['.......yy','......ywwy','.......yy','...wwccccccww','..wcccsssscccs','.wcs########scs','.wc#ww####ww#cs','.wc#cc####cc#cs','.wc##########cs','..scccyyyycccs','...sscwwwwcss','...cccyyyyccc','..cccsccccsccc','..yyssccccssyy','....ss....ss'],
 code:['.........ww','........wcc','.......ccc','....wwccccc','...wcccccccs','..wcccccccccs','..ccssssssscs','.sc#########cs','.sc#ww###ww#cs','.sc#cc###cc#cs','..s#########s','...scccycccs','..ccsccyccscc','..sssccyccsss','...sss###sss'],
 world:['...ww......ww','..wccw.ww.wccw','..ccccwccwcccc','..sccccccccccs','...sccccccccs','..wwcccssccccs','.wwccswwwwscccs','.cccswccccwsccs','.cccs##cc##sccs','..css##cc##ssc','...sscwwwwcss','....sccwwccs','....sccyyccs','...sscyyyycss','...scsccccscs'],
 'model-3d':['......www','....wwwwwcc','..wwwwwccccss','.wwwwccccccccss','.scwccccccccsss','.sccwccccccsccs','.scccwwcccssccs','.scccswwsscccsc','.scccswc##cc##s','.scccswc##cc##s','..sccswccccccs','...ssswcccccs','.....swcccss','......sscs'],
 rigging:['..cw........wc','..ccw......wcc','..sccwwwwwwccs','...swwccccccs','...ccsccccscc','..sc##sccs##cs','..sc##sccs##cs','..ssccc##cccss','...scwwwwwwcs','....s#s##s#s','..yy.sccccs.yy','..syycsccscyys','...ssccyyccss','....ccsyyscc'],
 textures:['....www...cc','..wwcccwwwccc','.wwcccsccccccs','.wcccs#scccsss','.cccs###sssscs','.cys#ww###ww#s','.yys#cc###cc#s','.css########ss','..ccss####sscc','..sccswwwwsccs','...ssccyyccss','....cccwwccc','...ssccwwccss','..scsccccccscs'],
 shaders:['.......cw','......cwc','.....cwcc.c','...c.cccc.cc','..cc.ccccc.cc','..ccscccccccs','.ccccccwwcccs','.scccwwwwcccss','.sccwwyyywcccs','.scwwy##yywccs','..scwy##yywcs','..sscwyyywcss','...ssccwwcss','.....ssssss'],
 netcode:['...w........w','...c........c','...c..wwww..c','..wwwwccccwwww','..wccccccccccs','.ccsssssssssscc','.cs##########sc','.cs#www##www#sc','.cs#ccc##ccc#sc','.cs##########sc','..ccwwwwwwwwcc','...sccccccccs','....sssyysss','...cccyyyyccc','..scscsyyscscs'],
 interface:['..ww........ww','..ccw......wcc','..cccwwwwwwccc','..cwccccccccwc','..wccccccccccs','.ccs###cc###scc','.csww##ss##wwsc','.cswc######cwsc','.cs###cwwc###sc','..ccscwyywcscc','...ssccwwccss','....scyyyycs','...ccwsccswcc','...scsccccscs'],
 review:['......wwww','....wwccccww','...wccccccccw','..wccccccccccs','..ccssccccsscs','.ccswwsccswwscc','.ccsw#sccs#wscc','.ccs##sccs##scc','.cccssccccssccc','.scccccyycccccs','..swwccyyccwws','..cswwwccwwwsc','.cccswwwwwwsccc','..ssscssccscss','....sss..sss']
};

export function Portrait({role,size=44}:{role:string;size?:number}){
 const color=roleOf(role).color;
 role=({concept:'branding',import:'orchestrator',economy:'world',performance:'netcode',animation:'rigging','technical-art':'netcode',audio:'interface',materials:'shaders','character-3d':'model-3d','environment-3d':'world'} as Record<string,string>)[role]??role;
 const shades:Record<string,string>={w:'#fff4f4',c:color,s:'color-mix(in srgb,'+color+' 55%,#302356)',y:'#ffc661','#':'#171329'};
 const paths:Record<string,string>={};
 (portraits[role]??portraits.code).forEach((row,y)=>[...row].forEach((p,x)=>{
   if(p!=='.')paths[p]=(paths[p]??'')+'M'+x+' '+y+'h1v1h-1z';
 }));
 return <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" className="portrait">
   {Object.entries(paths).map(([p,d])=><path key={p} fill={shades[p]} d={d}/>)}
 </svg>;
}

export const Skyline=memo(function Skyline(){
 let seed=1711;
 const rand=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
 const range=(n:number)=>Array.from({length:n},(_,i)=>i);
 function city(layer:number){
   const blocks=[];let x=-2;
   while(x<640){
     const w=Math.floor(6+rand()*10+layer*3),h=Math.floor(8+rand()*(32-7*layer)+Math.abs(x-460)/10+Math.max(0,x-500)/6);
     const y=113-h+layer*5;
     const ink=['#733e97','#392771','#171633'][layer];
     const glow=['#d478bc','#a059bc','#583793'][layer];
     blocks.push(<g key={x}>
       <path d={'M'+x+' 117V'+y+'h'+w+'V117Z'} fill={ink}/>
       <rect x={x} y={y} width={w} height="1" fill={glow}/>
       <rect x={x} y={y} width={Math.floor(w*.28)} height="65" fill="#1b1645" opacity=".26"/>
       {rand()<.54&&<><rect x={x+3} y={y-4} width={Math.floor(w*.55)} height={5} fill={ink}/><rect x={x+4} y={y-10} width="1" height="7" fill={ink}/><rect x={x+4} y={y-11} width="1" height="1" fill="#ff89a9"/></>}
       {range(Math.min(12,Math.floor(h/4))).map(r=>range(Math.floor(w/4)-1).map(c=>rand()<.49?<rect key={r*100+c} x={x+2+c*4} y={y+3+r*4} width={rand()>.78?3:2} height={rand()>.7?2:1} fill={rand()<.22?'#ffc098':rand()<.2?'#78cbff':glow}/>:null))}
     </g>);
     x+=w+Math.floor(rand()*3);
   }
   return blocks;
 }
 return <svg className="skyline" viewBox="0 0 640 112" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" shapeRendering="crispEdges">
   <defs>
     <linearGradient id="dusk" x2="0" y2="1"><stop stopColor="#302063"/><stop offset=".32" stopColor="#7245b7"/><stop offset=".62" stopColor="#dc6dba"/><stop offset=".86" stopColor="#ff9e86"/></linearGradient>
     <linearGradient id="sun" x2="0" y2="1"><stop stopColor="#fff4b6"/><stop offset=".54" stopColor="#ffbe85"/><stop offset="1" stopColor="#ff82a2"/></linearGradient>
     <radialGradient id="haze"><stop stopColor="#ff887d" stopOpacity=".82"/><stop offset="1" stopColor="#ff8096" stopOpacity="0"/></radialGradient>
   </defs>
   <rect width="640" height="112" fill="url(#dusk)"/>
   <ellipse cx="462" cy="62" rx="142" ry="109" fill="url(#haze)"/>
   {range(128).map(i=><rect key={i} x={Math.floor(rand()*640)} y={Math.floor(rand()*54)} width="1" height="1" fill="white" opacity={rand()*.87}/>)}
   {[[366,20],[523,13],[419,7],[391,33],[568,27],[623,9],[277,24]].map(([x,y])=><path key={x} d={`M${x} ${y}h1v2h2v1h-2v2h-1v-2h-2v-1h2z`} fill="#ffe1dd"/>)}
   <circle cx="462" cy="53" r="32" fill="url(#sun)"/>
   {[53,58,64,71,79].map((y,i)=><rect key={y} x="430" width="64" y={y} height={1+i*.5} fill="#e880a9"/>)}
   {range(16).map(i=><g key={i} fill={i%2?'#fc91c6':'#ae67cf'} opacity=".55" transform={`translate(${Math.floor(230+rand()*400)} ${Math.floor(20+rand()*44)})`}>
    <path d="M0 0h14v-2h9v-2h8v2h5v2h13v1H0Z"/><path d="M-6 3h30v1H-6Z"/></g>)}
   <path d="M269 95L354 52 390 71 419 56 481 92 508 59 523 68 572 27 640 81V112H250Z" fill="#884aa3"/>
   {city(0)}{city(1)}
   <g fill="#241b51">
     <path d="M528 98V39h3v-7h3v-6h3v-9h1v9h4v7h4v6h3v59Z"/><path fill="#ff86b9" d="M528 39h2v39h-2zm5-7h10v1h-10zm4-17h1v2h-1z"/>
     <path d="M552 93V52h15V33h2V18h2v15h12v17h5v43z"/><path fill="#755acc" d="M567 33h15v2h-13v32h-2z"/>
     {range(8).map(i=><path key={i} d={`M534 ${42+4*i}h9v1h-9z M572 ${38+i*3}h8v1h-8z`} fill={i%2?'#ba6ce2':'#9064e3'}/>)}
   </g>
   {city(2)}
   <path d="M345 112v-9h19v-6h30v-8h36v3h5v5h-14v15zm200 0V90h24V77h25V66h46v46z" fill="#0f1026"/>
   <path d="M394 89h36v1h-36zM545 90h23v1h-23zM569 77h24v1h-24z" fill="#e882b5"/>
   <g transform="translate(403,65)" fill="#111128">
     <path d="M2 24v-3h1v-7H1V7h2V3h1V0h7v2h2v5h-2v2h2v6h-2v5h1v2h2v2H9l-2-8-1 8z"/>
     <path fill="#ffaf9d" d="M6 0h6v2h1v2h-1V2H6zm5 8h1v2h-1zm1 2h1v5h-1z"/>
     <path fill="#66edff" d="M9 4h4v1H9z"/><path fill="#f96294" d="M2 7h9v2H0v2h-6v2h-9v-2h-6V9h6v1h7V9h7V8h3z"/>
   </g>
   <path d="M570 47Q600 67 638 44M580 45Q615 73 642 54" stroke="#1b1537" fill="none"/>
 </svg>;
});
