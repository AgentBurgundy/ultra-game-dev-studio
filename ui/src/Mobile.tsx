import {useEffect,useMemo,useRef,useState} from 'react';
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js';
import {Icon,ICONS} from './kit';
import {Portrait} from './pixel';
import {call} from './game';
import {respond,type Context} from './mobileBridge';
import './mobile.css';

type Link={url:string;code:string;session:string;seconds:number};
type Poll={id?:number;action?:Parameters<typeof respond>[1];paired:boolean;recent:boolean;seconds:number};
const phone='M8 2h8a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3ZM10 5h4M11 19h2';

export function PairCode({value}:{value:string}){
  const {size,path}=useMemo(()=>{
    const qr=new QRCode(0,0);
    qr.addData(value);qr.make();
    const n=qr.getModuleCount();
    let path='';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
    return {size:n+8,path};
  },[value]);
  return <svg viewBox={'0 0 '+size+' '+size} className="pair-code" shapeRendering="crispEdges" role="img" aria-label="Scan to pair with this project">
    <rect width={size} height={size} fill="#fff"/><path d={path} fill="#110c1a"/>
  </svg>;
}

export function Mobile(props:Context){
  const current=useRef(props);current.current=props;
  const projectId=props.project.id;
  const dialog=useRef<HTMLDialogElement>(null);
  const [link,setLink]=useState<Link>();
  const [state,setState]=useState<Poll>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [copied,setCopied]=useState(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[]);
  async function start(){
    if(busy||link)return;
    setBusy(true);setError('');setCopied(false);setState(undefined);
    try{
      const next=await call<Link>('mobile_start',{projectId});
      if(mounted.current&&!current.current.switching)setLink(next);
      else await call('mobile_stop',{session:next.session});
    }catch(e){setError(String(e))}
    finally{setBusy(false)}
  }
  // Keyed by project in App. Unmounting revokes the route and the cookie.
  useEffect(()=>{
    if(!link)return;
    const {session}=link;
    let open=true;
    async function serve(){
      try{
        while(open){
          const next=await call<Poll>('mobile_next',{session,projectId});
          if(!open)return;
          setState({paired:next.paired,recent:next.recent,seconds:next.seconds});
          if(!next.action||!next.id)continue;
          let result;
          try{result=await respond(current.current,next.action)}
          catch(e){result={error:String(e).replace(/^Error: /,'').slice(0,420)}}
          if(open)await call('mobile_reply',{session,projectId,id:next.id,result});
        }
      }catch(e){if(open){setError(String(e));setLink(undefined);setState(undefined)}}
    }
    void serve();
    return ()=>{open=false;void call('mobile_stop',{session}).catch(()=>{})};
  },[link,projectId]);
  const paired=!!state?.paired;
  return <>
    <button className="mobile-open" data-linked={!!link} title="Mobile remote" aria-label="Mobile remote" disabled={props.switching}
      onClick={()=>dialog.current?.showModal()}><Icon d={phone} size={17}/><span>{paired?'Paired':'Mobile'}</span></button>
    <dialog className="mobile-dialog" ref={dialog} aria-labelledby="mobile-title">
      <header><Portrait role="ninja" size={38}/><div><h2 id="mobile-title">Studio on your phone</h2><small>{props.project.name}</small></div>
        <button className="iconbtn" aria-label="Close" onClick={()=>dialog.current?.close()}><Icon d={ICONS.x}/></button></header>
      {link?<>
        {paired?<div className="mobile-connected"><Portrait role="orchestrator" size={52}/>
          <strong>{state?.recent?'Phone connected':'Phone paired'}</strong>
          <p>Keep Studio open and your computer awake. Switching projects ends access. This session expires within 12 hours.</p>
        </div>:<>
          <p>Connect your phone to the same Tailscale network. Scan to pair or open the link and enter this code.</p>
          <PairCode value={link.url+'#'+link.code}/>
          <div className="mobile-pin">{link.code.slice(0,4)} {link.code.slice(4)}</div>
          <small>One phone · Expires in {Math.ceil((state?.seconds??link.seconds)/60)} min · Keep this code private</small>
        </>}
        <button className="mobile-url" title="Copy the address without the pairing code" onClick={()=>void navigator.clipboard.writeText(link.url).then(()=>setCopied(true),()=>setError('Select and copy the address manually.'))}>
          <span>{link.url}</span><b aria-live="polite">{copied?'Copied':'Copy link'}</b></button>
        <p>For a home screen icon, add the link to your phone’s home screen before pairing. Open that icon and enter the code.</p>
        <button className="mobile-end" onClick={()=>{setLink(undefined);setState(undefined);setError('')}}>{paired?'Disconnect phone':'Cancel pairing'}</button>
      </>:<>
        <p>Chat with the Director, review requests and concept art, and control this project’s builds from iPhone or Android. Actions use your desktop agents and budget.</p>
        <ol><li>Connect both devices to the same private Tailscale network.</li>
          <li>Enable MagicDNS and HTTPS certificates in the Tailscale admin console.</li>
          <li>Start pairing here, then scan the code on your phone.</li></ol>
        <p className="mobile-tip">Studio starts a temporary Tailscale Serve route. The HTTPS certificate lists your computer’s network name in public certificate logs. Project access stays private.</p>
        <button className="mobile-start" disabled={busy||props.switching} onClick={()=>void start()}>{busy?'Opening private connection…':'Start pairing'}</button>
      </>}
      {error&&<p role="alert">{error}</p>}
    </dialog>
  </>;
}
