import {lazy,Suspense,useState} from 'react';
import {Glyph} from './PixelBrand';
import './starter-dialog.css';

const StarterDialog=lazy(()=>import('./StarterDialog'));

export function StarterButton({ask,sample=false}:{ask:(text:string)=>boolean|void;sample?:boolean}){
  const [open,setOpen]=useState(false);
  return <>
    <button className="deck-btn open-starters" type="button" aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      <Glyph name="3d" size={17}/>Prototype with free assets
    </button>
    {open&&<Suspense fallback={<span role="status">Loading packs…</span>}>
      <StarterDialog sample={sample} draft={text=>ask(text)!==false} close={()=>setOpen(false)}/>
    </Suspense>}
  </>;
}
