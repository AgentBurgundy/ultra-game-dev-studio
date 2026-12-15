import {useState} from 'react';
import type {Details} from './design';
import {displayChecks,displayProfiles,type DisplayProfile,settingsPlan} from './gameSettings';
import {starterFor} from './playerStarter';
import './playerSettings.css';

export function PlayerSettings({engine,details,save,project,draft}:{engine:string;details:Details;save:(d:Details)=>void;project:boolean;draft:(s:string)=>void}){
  const profile=details.displayProfile??'desktop';
  const checks=displayChecks(engine,profile);
  const [message,setMessage]=useState('');
  async function copy(){
    try{
      const item=await starterFor(engine);
      if(!item)return;
      await navigator.clipboard.writeText(item.source);
      setMessage('Copied '+item.name+' with integration instructions.');
    }catch{setMessage('Could not copy. Check clipboard access.')}
  }
  return <details className="player-settings">
    <summary>In-game settings <span>{displayProfiles[profile].title}</span></summary>
    <p>New games include a Settings menu on Start and Pause, with sound, graphics, text size and reduced motion.</p>
    <label>Display tests<select value={profile} onChange={e=>save({...details,displayProfile:e.target.value as DisplayProfile})}>
      {Object.entries(displayProfiles).map(([id,p])=><option value={id} key={id}>{p.title}</option>)}
    </select></label>
    <div className="display-sizes">{checks.sizes.map(s=><span key={s}>{s.replace('x','×')}</span>)}</div>
    <p>{checks.videoModes?'Players have 15 seconds to keep a display change before the game restores the last working mode.':'Use the device’s display and check the menu after resizing.'} QA requires captures at all three sizes.</p>
    {project&&<label className="check-updates"><input type="checkbox" checked={!!details.settingsOnUpdate} onChange={event=>save({...details,settingsOnUpdate:event.target.checked})}/>Include in gameplay updates</label>}
    {project&&<button className="deck-btn" onClick={()=>{save({...details,settingsOnUpdate:true});draft('Update the current game. '+settingsPlan+' Test '+checks.sizes.join(', ')+'. Reuse working UI. Integrate and package the updated game for review.')}}>Draft settings update</button>}
    {['Unreal','Unity','Unity Web','three.js','Browser'].includes(engine)&&<button className="deck-btn" onClick={copy}>Copy {engine} starter code</button>}
    {message&&<output>{message}</output>}
  </details>;
}
