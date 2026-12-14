import {createContext,memo,useContext,useEffect,useRef,useState} from 'react';
import {city,fps,frames} from './skyline';
import {roleOf} from './specialists';

// Original 16px party portraits. Palettes follow each specialist throughout a run.
const portraits:Record<string,string[]>={
 // The specialists have different silhouettes, even when two roles share a palette.
 concept:['..........ww','.........wwwy','......ccwcccy','...wwwcccccs','..wwccccccccc','.wwcccycccyccs','wcccssssssssccs','.sss########ss','..s#ww####ww#s','..s#cc####cc#s','..cs########sc','..ccsyyyyyyscc','..sscwccccwcss','...wcsccccscw','...ssccccccss','.....ss..ss'],
 'character-3d':['...w........w','...cw..ww..wc','...scwwccwwcs','..cwwccyyccwwc','..wwccyyyycccs','.wccssssssssccs','.wc#www##www#cs','.sc##yc##cy##ss','..sc########cs','..ssccswwsccss','...ssccwwccss','..wwsscyycssww','.wcccsccccscccs','.sscsccyyccscss','..ss..cccc..ss'],
 'environment-3d':['.......cw','......cwcc','......cwws','...wccwcccscc','..wwccscccsccs','.wwccsscccssccs','wwccsswwcccssccs','.scssccyyccsscs','..ss########ss','...s#ww##ww#s','...s#cc##cc#s','...cs######sc','..cssccyyccssc','..scsccccccscs','...ssccwwccss'],
 materials:['.......ww','......wwwc','.....wwyccc','....wwyyyycc','...wwyyyyyccs','..wwsyyyyccscs','..wccsycccsscs','..scwscccssscs','...swwscssccs','...sc##cc##cs','....s##cc##s','..wwscsssscsww','..sccscwwscscs','...ssccyyccss','.....ss..ss'],
 animation:['...w........w','..wcc......ccw','..wccs....sccs','..wcswwwwwccss','..wwccyyccccc','.wcccccccccccs','.ccss######sscs','.ss#ww####ww#ss','..s#cc####cc#s','..ss########ss','...ccyyyyyycc','...scwccccwcs','..ccscwccwcscss','..sscccyyccsccs','...ss....sssss'],
 'technical-art':['.......ww','..ww..wccs..ww','.wccwwccccwwccs','.sccccyyyyccccs','..sccyyccyyccs','...scssccsscs','..sc##c##c##cs','.wc#ww#cc#ww#cs','.sc#cy#cc#yc#cs','..ss##s##s##ss','...csscwscss','..ccssccccsscc','..ssscswwscsss','....ccsyyscc','....ss....ss'],
 audio:['.....wwwwww','...wwcccccccs','..wccssssssccs','.wcs########scs','.wc#yy####yy#cs','wwc##########ccc','wcs#ww####ww#scs','wcs#cc####cc#scs','wcs##########scs','.sscc######ccss','....ssccccss','...ccsyyyyscc','..wcsscyycsscs','..ssccccccccss','....ss....ss'],
 import:['.......ww','......wccw','.....wccccw','....wccssccs','..wwccs##scccs','.wwccs#yy#scccs','.wcss######sscs','.sc#ww####ww#cs','.ss#cc####cc#ss','..sc########cs','...scccyycccs','..ccsscyycsscc','..ssccswwsccss','....cccccccc','....ss....ss'],
 economy:['...w...yy...w','...cw.ywwy.wc','...cyyccccyyc','...syyyyyyyys','..wwwccccccccs','.wwcccccccccccs','.wccssssssssccs','.cs#ww####ww#sc','.cs#cy####yc#sc','..ss########ss','...ccwwwwwwcc','...scsccccscs','..yccsyyyysscy','..sscsywwyscss','....sscyycss'],
 performance:['.ww..........ww','.ccw...ww...wcc','..ccwwwwwcccsc','...swwcccccsc','..wcwwcyyccscc','.wccccyyccccccs','.wssssyyyysssscs','.sc##cy######cs','..c#ww####ww#c','..s#cc####cc#s','...s########s','..cscccyycccsc','..ssccyyccccss','....scccyycs','....ss....ss'],
 ninja:['.....ssssss','....swwccccs','...swcccssscs','...scsss####ss','..ss#####mmmmm','..sc####mmwwwm','..ss####ssssss','...ss###ccccs','rr..rrrrrrrr','..rrrppppppps','...sccssccsscs','...scmsccccscs','....ssppppsss','....scsssccs','...scs....scs','..sss.....ssss'],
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

const costumes:Record<string,string>={narrative:'import','cinematic-director':'orchestrator',storyboard:'concept',
  cinematography:'post-process','cinematic-animation':'animation','cinematic-engineering':'technical-art'};
export const Portrait=memo(function Portrait({role,size=44}:{role:string;size?:number}){
 const color=roleOf(role).color;
 const shades:Record<string,string>={w:'#fff4f4',c:role==='ninja'?'#9181dc':color,s:'color-mix(in srgb,'+(role==='ninja'?'#574ea2':color)+' 55%,#302356)',y:'#ffc661','#':'#130e27',m:'#5af6ff',r:'#ff6889',p:'#c12967'};
 const paths:Record<string,string>={};
 (portraits[costumes[role]??role]??portraits.code).forEach((row,y)=>[...row].forEach((p,x)=>{
   if(p!=='.')paths[p]=(paths[p]??'')+'M'+x+' '+y+'h1v1h-1z';
 }));
 return <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" data-role={role} className="portrait">
   {Object.entries(paths).map(([p,d])=><path key={p} data-ink={p} fill={shades[p]} d={d}/>)}
 </svg>;
});

export const Motion=createContext(true);

export function useStudioMotion(){
 const [manual,setManual]=useState<boolean|null>(()=>{
   const saved=localStorage.getItem('studio-motion');
   return saved===null?null:saved==='on';
 });
 const [reduce,setReduce]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
 useEffect(()=>{
   const query=matchMedia('(prefers-reduced-motion: reduce)');
   const sync=()=>setReduce(query.matches);
   query.addEventListener('change',sync);
   return ()=>query.removeEventListener('change',sync);
 },[]);
 const motion=manual??!reduce;
 function toggle(){
   setManual(!motion);
   try{localStorage.setItem('studio-motion',motion?'off':'on')}catch{/* Session-only preference */}
 }
 return {motion,toggle};
}

export const Skyline=memo(function Skyline({deck=false}:{deck?:boolean}){
 const ref=useRef<HTMLCanvasElement>(null);
 const motion=useContext(Motion);
 const frame=useRef(0);
 const draw=useRef<(i:number)=>void>();
 useEffect(()=>{
   draw.current=city(ref.current!,deck?'poster':'studio');
   draw.current(frame.current);
   return ()=>{draw.current=undefined};
 },[deck]);
 useEffect(()=>{
   const canvas=ref.current!;
   if(!motion)return;
   let inView=false,timer:number|undefined;
   const repaint=()=>{
     frame.current=(frame.current+1)%frames;
     draw.current?.(frame.current);
   };
   const sync=()=>{
     window.clearInterval(timer);
     if(inView&&!document.hidden)timer=window.setInterval(repaint,1000/fps);
   };
   const observer=new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;sync()});
   observer.observe(canvas);document.addEventListener('visibilitychange',sync);
   return ()=>{observer.disconnect();window.clearInterval(timer);document.removeEventListener('visibilitychange',sync)};
 },[motion]);
 return <canvas ref={ref} className="skyline" aria-hidden="true"/>;
});
