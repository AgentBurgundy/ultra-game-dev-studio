import {lanHost,makeIdentity} from './mobileLan';
import {useEffect,useMemo,useRef,useState} from 'react';
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js';
import {Icon,ICONS} from './kit';
import {Portrait} from './pixel';
import {call} from './game';
import {respond,type Context} from './mobileBridge';
import './mobile.css';

type Mode='wifi'|'anywhere'|'tailscale';
type Link={url:string;code:string;session:string;seconds:number;mode:Mode;ticket?:string;identity?:Awaited<ReturnType<typeof makeIdentity>>};
const modes:Record<Mode,string>={wifi:'Home Wi-Fi',anywhere:'Anywhere',tailscale:'Tailscale'};
export function pairingLink(link:Link){
  return link.url+'#'+(link.mode==='wifi'?'wifi.'+link.ticket+'.'+link.identity!.hash+'.':'')+link.code;
}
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
  const [mode,setMode]=useState<Mode>('wifi');
  const [addresses,setAddresses]=useState<string[]>([]);
  const [address,setAddress]=useState('');
  const [link,setLink]=useState<Link>();
  const lastSeen=useRef(0);
  const windows=(globalThis as {__STUDIO_OS__?:string}).__STUDIO_OS__==='windows';
  const [state,setState]=useState<Poll>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [copied,setCopied]=useState(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[]);
  async function scan(){
    try{
      const list=await call<string[]>('mobile_addresses',{});
      setAddresses(list);setAddress(old=>list.includes(old)?old:list[0]||'');
    }catch(e){setError(String(e))}
  }
  function open(){
    if(!link&&!busy){setError('');void scan()}
    dialog.current?.showModal();
  }
  async function start(){
    if(busy||link)return;
    setBusy(true);setError('');setCopied(false);setState(undefined);
    try{
      lastSeen.current=0;
      const identity=mode==='wifi'?await makeIdentity():undefined;
      const next=await call<Link>('mobile_start',{projectId,mode,address:address||null});
      next.identity=identity;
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
    const local=link.identity&&lanHost(link.identity,new URL(link.url).hostname,
      key=>call<string>('mobile_lan_pair',{session,projectId,key}),
      action=>respond(current.current,action),()=>{lastSeen.current=Date.now()});
    async function serve(){
      try{
        while(open){
          const next=await call<Poll>('mobile_next',{session,projectId});
          if(!open)return;
          setState({paired:next.paired,recent:local?Date.now()-lastSeen.current<10000:next.recent,seconds:next.seconds});
          if(!next.action||!next.id)continue;
          let result;
          try{
            const signal=next.action as {kind:string;offer?:string};
            result=local?await local.answer(signal.offer||''):await respond(current.current,next.action);
          }
          catch(e){result={error:String(e).replace(/^Error: /,'').slice(0,420)}}
          if(open)await call('mobile_reply',{session,projectId,id:next.id,result});
        }
      }catch(e){if(open){setError(String(e));setLink(undefined);setState(undefined)}}
    }
    void serve();
    return ()=>{open=false;local?.close();void call('mobile_stop',{session}).catch(()=>{})};
  },[link,projectId]);
  const paired=!!state?.paired;
  return <>
    <button className="mobile-open" data-linked={!!link} title="Mobile remote" aria-label="Mobile remote" disabled={props.switching}
      onClick={open}><Icon d={phone} size={17}/><span>{paired?'Paired':'Mobile'}</span></button>
    <dialog className="mobile-dialog" ref={dialog} aria-labelledby="mobile-title">
      <header><Portrait role="ninja" size={38}/><div><h2 id="mobile-title">Studio on your phone</h2><small>{props.project.name}</small></div>
        <button className="iconbtn" aria-label="Close" onClick={()=>dialog.current?.close()}><Icon d={ICONS.x}/></button></header>
      {link?<>
        {paired?<div className="mobile-connected"><Portrait role="orchestrator" size={52}/>
          <strong>{state?.recent?'Phone connected':'Phone paired'}</strong>
          <p>Keep Studio open and your computer awake. Switching projects ends access. This session expires within 12 hours.</p>
        </div>:<>
          <p>{link.mode==='wifi'?'Connect to the same trusted network and scan with your camera.':link.mode==='anywhere'?'Scan with your phone before you leave. You can switch to cellular after pairing.':'Connect to Tailscale and scan, or open the link and enter this code.'}</p>
          <PairCode value={pairingLink(link)}/>
          {link.mode==='tailscale'&&<div className="mobile-pin">{link.code.slice(0,4)} {link.code.slice(4)}</div>}
          <small>One phone · Expires in {Math.ceil((state?.seconds??link.seconds)/60)} min · Keep this QR private</small>
        </>}
        {!paired&&<button className="mobile-url" onClick={()=>void navigator.clipboard.writeText(link.mode==='tailscale'?link.url:pairingLink(link)).then(()=>setCopied(true),()=>setError('Clipboard unavailable. Scan the QR code instead.'))}>
          <span>{link.url}</span><b aria-live="polite">{copied?'Copied':link.mode==='tailscale'?'Copy link':'Copy private link'}</b></button>}
        {link.mode==='tailscale'?<p>For a home screen icon, add the link to your phone’s home screen before pairing. Open that icon and enter the code.</p>:
          <p>{link.mode==='wifi'?'Keep this page open on your phone. If you reload it, start a new pairing.':'This temporary Cloudflare address changes with every session.'}</p>}
        <button className="mobile-end" onClick={()=>{setLink(undefined);setState(undefined);setError('')}}>{paired?'Disconnect phone':'Cancel pairing'}</button>
      </>:<>
        <div className="mobile-modes" role="group" aria-label="Connection method">
          {(Object.keys(modes) as Mode[]).map(key=><button key={key} disabled={busy} aria-pressed={mode===key} onClick={()=>{setMode(key);setError('')}}>{modes[key]}</button>)}
        </div>
        {mode==='wifi'?<>
          <p>Connect your phone and this computer to the same home network. Scan the QR code with your phone camera. No extra app or account needed.</p>
          <div className="mobile-interface">
            <select aria-label="Home network address" value={address} disabled={busy} onChange={e=>setAddress(e.target.value)}>
              {!addresses.length&&<option value="">No private address found</option>}
              {addresses.map(a=><option key={a} value={a}>{a}</option>)}
            </select>
            <button className="iconbtn" disabled={busy} title="Refresh addresses" aria-label="Refresh addresses" onClick={()=>void scan()}><Icon d={ICONS.refresh}/></button>
          </div>
          <p className="mobile-tip">Use trusted Wi-Fi only. The setup page loads over HTTP. Studio messages and controls travel over an encrypted WebRTC connection. If your network blocks it, choose Anywhere.</p>
        </>:mode==='anywhere'?<>
          <p>Use Wi-Fi or cellular, even away from home. Leave this computer awake with Studio running. No phone app, account or router changes needed.</p>
          <p>{windows?'First use downloads a verified 53 MB Cloudflare helper into Studio’s app data folder.':'Install cloudflared on this computer using your package manager first.'}</p>
          <p className="mobile-tip">Starting opens a temporary public HTTPS address via Cloudflare Quick Tunnel. Cloudflare handles the traffic. The private pairing link grants access to this project. Keep it to yourself. This test service may disconnect.</p>
        </>:<>
          <p>Connect both devices to the same private Tailscale network. Enable MagicDNS and HTTPS certificates in the admin console, then scan the code.</p>
          <p className="mobile-tip">Studio starts a temporary Tailscale Serve route. The HTTPS certificate lists your computer’s network name in public certificate logs.</p>
        </>}
        <p className="mobile-scope">The paired phone can read chat, direct builds and approve one-time requests using your desktop budget.</p>
        <button className="mobile-start" disabled={busy||props.switching||mode==='wifi'&&!address} onClick={()=>void start()}>{busy?(mode==='anywhere'?'Preparing Cloudflare…':'Starting…'):mode==='anywhere'?'Start temporary tunnel':'Start pairing'}</button>
      </>}
      {error&&<p role="alert">{error}</p>}
    </dialog>
  </>;
}
