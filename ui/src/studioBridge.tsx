import {useState} from 'react';
import {call} from './game';
import {RobloxSession} from './RobloxSession';
import {missingSessionTools} from './robloxSessionCheck';
type Tool={name:string;description:string;inputSchema:{properties?:Record<string,{type:string;enum?:string[];description?:string}>;required?:string[]}};
export function StudioBridge({projectId}:{projectId:number}){
 const [tools,setTools]=useState<Tool[]>([]);
 const [tool,setTool]=useState('');
 const [place,setPlace]=useState('');
 const [args,setArgs]=useState('{}');
 const [busy,setBusy]=useState(false);
 const [output,setOutput]=useState('');
 const [image,setImage]=useState('');
 const selected=tools.find(t=>t.name===tool);
 async function run(name:string){
   setBusy(true);setOutput('');setImage('');
   try{
     const fields=name&&name!=='list_roblox_studios'?{...JSON.parse(args),studio_id:place.trim()}:{};
     const response=await call<any>('studio_tool',{projectId,name,args:fields});
     if(!name){
       const all:Tool[]=response.tools??[];
       setTools(all);setTool(all.find(t=>t.name==='list_roblox_studios')?.name??all[0]?.name??'');
       if(!all.length)setOutput('No supported inspection or play tools were advertised.');
       return
     }
     const capture=response.content?.find((c:any)=>c.type==='image'&&['image/png','image/jpeg'].includes(c.mimeType));
     if(capture)setImage('data:'+capture.mimeType+';base64,'+capture.data);
     const text=response.content?.map((c:any)=>c.text??'').join('\n');
     setOutput((text||JSON.stringify(response.structuredContent??'Completed',null,2)).slice(0,6000));
   }catch(e){setOutput(String(e))}finally{setBusy(false)}
 }
 return <section className="glass"><header><strong>Roblox Studio · MCP</strong><button className="deck-btn" disabled={busy} onClick={()=>run('')}>Discover tools</button></header>
   <p>List open places first and copy the matching ID. Studio actions are manual. Stop play before leaving this panel.</p>
   {tools.length>0&&<><div className="game-actions">
    <select value={tool} disabled={busy} onChange={e=>{setTool(e.target.value);setArgs('{}')}}>{tools.map(t=><option key={t.name}>{t.name}</option>)}</select>
    {tool!=='list_roblox_studios'&&<input placeholder="Studio ID" value={place} onChange={e=>setPlace(e.target.value)}/>}
    <button className="launch" disabled={busy||!tool||tool!=='list_roblox_studios'&&!place.trim()} onClick={()=>run(tool)}>{busy?'Waiting…':'Run selected tool'}</button>
   </div>
   {selected&&tool!=='list_roblox_studios'&&<div className="asset-detail"><p>{selected.description}</p><details><summary>Live argument schema</summary><pre>{JSON.stringify(selected.inputSchema,null,2)}</pre></details><label>Additional arguments · JSON<input value={args} onChange={e=>setArgs(e.target.value)}/></label></div>}</>}
   {output&&<pre>{output}</pre>}{image&&<img src={image} alt="Studio capture" style={{maxWidth:'100%'}}/>}
   {tools.length>0&&<RobloxSession key={projectId} projectId={projectId} missing={missingSessionTools(tools)}/>}
 </section>
}
