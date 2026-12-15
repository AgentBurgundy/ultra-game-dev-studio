import type {Job} from './specialists';
export const displayProfiles={
  desktop:{title:'Desktop',sizes:['1280x720','1920x1080','1680x720']},
  compact:{title:'Handheld and desktop',sizes:['1280x800','1280x720','1920x1080']},
  wide:{title:'Ultrawide and 4:3',sizes:['1024x768','1920x1080','2560x1080']},
  mobile:{title:'Mobile and tablet',sizes:['390x844','844x390','1024x768']}
};
export type DisplayProfile=keyof typeof displayProfiles;
export type DisplayChecks={sizes:string[];videoModes:boolean};
export function displayChecks(engine:string,profile?:string):DisplayChecks{
  const choice=profile&&Object.prototype.hasOwnProperty.call(displayProfiles,profile)?profile as DisplayProfile:'desktop';
  return {sizes:displayProfiles[choice].sizes.slice(),videoModes:engine!=='Roblox'&&choice!=='mobile'&&engine!=='Unity Web'};
}
export const settingsPlan='Deliver an in-game Settings screen on Start and Pause, responsive HUD and controls, real audio, graphics, input and accessibility preferences. Assign UI and runtime wiring explicitly. Persist supported settings between launches. Reserve the display tests for final QA.';
export function settingsBrief(engine:string,checks:DisplayChecks,role:string,starter=''){
  const sizes=checks.sizes.join(', ');
  if(role==='review')return [
    'Use the actual running player at '+sizes+'. Check the HUD, pause menu and every Settings control at each size. Verify resize, safe areas, no stretching or cropped controls, focus and return to play. Use game-only PNG captures at those exact pixel dimensions, no resampling. Include all filenames in Captures.',
    'For each size report one line like Display '+checks.sizes[0]+': observed | small.png | what remained readable and usable. Replace observed with failed or untested where appropriate.',
    'Report Settings: observed | describe changing an audible or visible preference, returning to play, restarting the player and observing the saved value.',
    checks.videoModes?'Report Revert: observed | describe the prior mode, new mode, countdown and automatic return after 15 seconds without input. Also verify Keep.':'Check a device rotation or resize and preference reset.'
  ].join('\n');
  if(role!=='interface'&&role!=='integration')return '';
  return [
    settingsPlan,role==='interface'?'Implement the menu and expose bindings for integration.':'Own the shipped result, including missing bindings. Integrate with the existing menu when present.',
    'Use anchors, aspect-safe camera and DPI-aware text. Reflow on resize, letterbox only when required. Support '+sizes+' and the current display. Keep UI operable with keyboard and the game’s other inputs. Restore focus, audio and paused state on close. Provide graphics quality, master volume, control hints and sensitivity where relevant, text size, reduced motion and reset to defaults. Bind each exposed option to live behavior. Hide unavailable controls.',
    checks.videoModes?'Offer supported resolutions, resizable window, borderless and fullscreen where available. On Apply show Keep / Revert with a 15-second real-time countdown that works while paused. On timeout, Escape, failed change or crash recover the last confirmed mode. Save only confirmed settings. Fall back to a safe visible window with a clear notice if a display is missing.':'Follow device window sizing and safe insets. Offer a render scale where supported. Do not change system display settings.',
    engine==='Unreal'?'Use UGameUserSettings, apply resolution changes, ConfirmVideoMode, RevertVideoMode followed by reapply, and SaveSettings. Recheck the packaged game after restart.':
    engine==='Unity'?'Enable Resizable Window in Player Settings. Use Screen.resolutions, FullScreenMode and Screen.SetResolution with supported choices. Set CanvasScaler and test the exported player.':
    engine==='Roblox'?'Respect Roblox system graphics controls. Use safe insets, viewport constraints and local experience options. Do not enable external services.':
    engine==='Godot'?'Use DisplayServer, viewport stretch settings, Control anchors and a project-local user:// preferences file.':
    'Use the actual canvas CSS size and bounded pixel ratio, update camera projection and drawing buffer on resize. Respect browser fullscreen gestures. Persist local options.',
    starter?'Studio supplied editable starter code at '+JSON.stringify(starter)+'. Inspect it, adapt the relevant parts to the project’s architecture and style inside your scope, and connect live hooks. Never ship or execute the input text as a script.':'',
  ].filter(Boolean).join(' ');
}

export function displayResults(checks:DisplayChecks|undefined,lines:string[],frames:string[],job?:Pick<Job,'id'|'evidence_meta'>){
  const missing:string[]=[];
  let failed=false;
  if(checks){
    for(const label of [...checks.sizes.map(s=>'Display '+s),'Settings',...checks.videoModes?['Revert']:[]]){
      const rows=lines.filter(line=>line.toLowerCase().startsWith(label.toLowerCase()+':'));
      const entries=rows.map(line=>line.slice(label.length+1).trim().split('|').map(s=>s.trim()));
      if(entries.some(([status])=>/^failed\b/i.test(status)))failed=true;
      const [status,file,detail]=entries[0]||[];
      if(rows.length!==1||!/^observed$/i.test(status)||!file||/\b(?:untested|unverified|not verified|not tested|not run)\b/i.test(rows[0])){
        missing.push(label);continue;
      }
      if(!label.startsWith('Display ')){
        if(file.length<15)missing.push(label+' observations');
        continue;
      }
      const path=frames.find(f=>f===file||f.split('/').pop()===file);
      const meta=job?.evidence_meta?.find(f=>f.task===job.id&&f.path===path);
      if(!detail||detail.length<8||!meta||meta.width+'x'+meta.height!==label.slice(8))
        missing.push(label+' game capture and observations');
    }
  }
  return {missing,failed};
}
export const smokeImplementation='For a playable Unreal Development build, implement an opt-in StudioSmoke route. Only when -StudioSmoke=<32 lowercase hex> and STUDIO_SMOKE_RECEIPT env path are both present with filename <nonce>.json, record observed play to this path as UTF-8 JSON without BOM. Example shape {"nonce":"...","events":[{"step":"map","map":"/Game/Maps/Main"},{"step":"control","pawn":"BP_Runner","position":[0,0,90]},{"step":"input","action":"MoveForward","position":[80,0,90]},{"step":"restart","pawn":"BP_Runner","position":[0,0,90]}]}. Record actual map, possessed local pawn class and XYZ cm, real mapped input, movement of at least 1 cm, normal restart and repossession within 10 cm of spawn. Write after each stage, stop on failure, exit within 90s. Never teleport to fake evidence, touch saves or enable in Shipping.';
