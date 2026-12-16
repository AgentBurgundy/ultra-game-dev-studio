import type {Job} from './specialists';
import {motionPrinciples} from './motionDirection.ts';
import {finalReport} from './briefContext.ts';
import {displayResults} from './gameSettings.ts';
import {accessResults} from './qaAccess.ts';
import {markedResult} from './qaMark.ts';
import {citedFrames,legacyTarget,motionSequence,samePlayer,startupFrame,useful,validateBeats,validContract,type QaContract} from './qaEvidence.ts';
export {qaContract,qaContractPrompt,type QaContract} from './qaEvidence.ts';

export const motionCheck='Motion check required. Capture at least three distinct frames from the SAME action in chronological order (load, contact, recovery). Cite them in that order in Captures. Report one line in this exact format using your actual action, take ID, increasing times (ms) or frames (f) and files: Motion: jump @ take-1 | load 0ms a.png | contact 120ms b.png | recovery 400ms c.png. Add two separate observations. Normal: input to first visible response and contact at normal speed. Quarter: interruption and recovery at quarter speed. Periodic unrelated screenshots alone cannot establish motion.';
export const artCheck='Art check required. Include Art: identify the actual runtime asset, compare silhouette and facing at normal camera size to its reference, and check joints, shading and readability against the busiest background. Report visible substitutions.';
export const qaReport=[
  'Begin the final report with a verdict and reason. PASS: requires an observed playable loop and retry with all required checks passing. FAIL: means an observed defect. UNTESTED: means required runtime evidence is unavailable or incomplete. If tools are unavailable inspect files once, label static findings and stop. Never invent a result.',
  'For PASS use these literal English labels, one per line, with specific observations in the developer’s language. Build: exact playable entry path. Inputs: reproducible sequence. Loop: decision, feedback and consequence observed. Retry: how you failed or restarted and what changed on the second run. Feel: which cue helped or got in the way. Next: one testable improvement or a question for a player. Captures: exact fresh PNG filenames from this task, at least two different frames showing play and recovery. Also include Motion: or Art: when required. Keep each answer short. Use the same fields where available on other verdicts.',
  'Try the first minute without instructions, one early or late input and a different strategy on retry. Distinguish an intentional challenge from confusing feedback. Do not infer enjoyment from completion, give a fun score, or impersonate a human tester.',
].join('\n');

export const qualityBrief:Record<string,string>={
  import:'Follow one playable input from entry to visible feedback. Separate shipped behavior from plans, editor previews and unused assets. Mark uncertain findings explicitly.',
  branding:'Preserve the identifying motif from the approved art. Inspect the cover under a title overlay and the icon at actual launcher size on dark and light backgrounds. Keep text and tiny details out of the icon.',
  narrative:'Make the player’s choice cause a visible consequence. Read lines aloud at target duration and cut exposition already visible on screen.',
  'cinematic-director':'Map each beat to one readable change. Verify eyelines, screen direction, continuity and the return to control, then cut redundant shots.',
  storyboard:'Compare adjacent panels without captions. Keep staging readable and preserve character scale and landmark position through cuts.',
  cinematography:'Scrub the shot at the widest and narrowest supported aspect ratios. Check collision and the transition back to the live camera.',
  'cinematic-animation':'Check contact poses and eyelines from the final lens. Offset breathing, gaze and gestures so the emotional beat lands before the cut.',
  'cinematic-engineering':'Verify skip at the first frame, mid-shot and final beat. Check input restoration, camera, audio and exactly-once progression after replay.',
  orchestrator:'Name the intended feeling and one observable player choice that would support or contradict it in slice.playtest. Give a failure case and an alternate approach on retry. For a new game, prove the signature interaction with a cheap playable blockout before costly polish. Let independent content work proceed after reference approval. Keep the milestone small. Specify actual play camera, control scheme, target hardware and frame budget when known. Do not expand isolated fixes into a new game.',
  code:'On playable work test the signature action early with a minimal blockout. Compare two timings or feedback variants on the same route, keep the stronger one and explain the observed difference. Check immediate input feedback, buffered intentions and frame-rate independence. Preserve deliberate difficulty. Remove temporary stand-ins before final integration.',
  world:'Run a first-time path without waypoints or developer hints. Test a wrong turn and a recovery shortcut. Check a safe introduction, a harder variation, and a deliberate choice with a different payoff.',
  concept:'Show proportions against a common scale. Test a small filled silhouette for recognition and facing. Identify the defining shape to preserve across handoffs. Use a neutral background for model references and gameplay framing for locations.',
  'character-3d':'Block out major volumes first. Match head-to-body ratio, shoulder width, stance and negative spaces to the approved reference. Check flat silhouette from gameplay, profile and back views at actual camera size before detailing. Keep small detail subordinate to the identifying shape. Check extreme bends and rigid-piece intersections. Reopen the exported mesh and correct the largest mismatch.',
  'model-3d':'Test a flat silhouette and contact shadow at gameplay size. Check pivots by rotating movable parts, collision against the player, unapplied transforms, normals and UV scale. Compare counts and material slots to the target device budget. Reopen the export in a clean scene.',
  'environment-3d':'Stress the kit with a repeated row, mirrored corner and sloped join. Check camera occlusion and foreground contrast during traversal. Cull hidden surfaces where safe. Inspect seams and distant readability at gameplay speed.',
  materials:'Inspect under neutral lighting and the actual game lighting at near and normal view distances. Check mip bleed, mirrored seams, excessive shine, dark-value separation and texture memory. Record what survives on the low-cost path.',
  rigging:'Reload the export from disk and compare bind and rest poses. Check normalized weights and hierarchy, then stress asymmetric reach, deep crouch, torso twist and a planted foot. Inspect attachments and joint volume from two angles. Fix the worst deformation before handoff.',
  animation:'Block strong key poses before spline polish. Compare silhouette and timing with the approved direction. Identify the first response, support change, peak, impact and first interruptible frame. Try an early release, abrupt reversal and interrupted recovery. Measure planted-foot displacement relative to its support, including moving surfaces. Report measured values and the worst remaining transition. Reimport every exported take and check playback on its intended rig.',
  'technical-art':'Compare source and runtime poses at the same timestamps. Trace root ownership, masks and event order during a blend. Test slow and fast frame rates, repeated transitions and sudden cancellation. Bind the exact reviewed clips.',
  textures:'Check native pixels on light and dark backdrops. Verify consistent pivots, clean edges and cell gutters, then replay the loop in motion at the intended display scale.',
  interface:'Check the smallest target resolution, long text, alternate controls, loss of focus and a failed action. Use a shape or sound in addition to color for critical cues.',
  audio:'Audition isolated cues and the busiest mix. Keep critical signals audible, prevent retrigger stacking, and check pause and retry for orphaned loops.',
  shaders:'Toggle effects in the same scene. Preserve silhouettes at peak intensity, avoid hiding the next decision and confirm temporary effects release on repeated play.',
  'post-process':'Compare identical frames with effects enabled and disabled. Keep text clear, preserve shadow detail, check reduced motion and avoid exposure pumping across cuts.',
  performance:'Use a repeatable scene and warmed run. Separate CPU and GPU where available. Give frame-time percentiles and the worst hitch with hardware and sample length. Never present an estimate as a measurement.',
  netcode:'Exercise a delayed action, duplicate delivery, disconnect and rejoin. Check that authoritative state and visible feedback reconcile without granting rewards twice.',
  economy:'Trace a new player through the first meaningful purchase. Compare two strategies and check for dead ends, runaway rewards and irreversible mistakes.',
};
export const integrationCheck='Before handoff run a short internal playtest. Compare one risky moment to the baseline with identical inputs. Fix the highest-impact in-scope problem and replay it. Verify newly delivered assets are visible in the actual player, including after reset. Report before, change, observed after and any unverified checks.';
export const unrealAssetCheck='Verify actual output files on disk. Read each staged stream using its expected format and check sizes, records and identifiers against the consumer. Reload saved Unreal assets by object path and verify their classes, references and required bindings. A successful commandlet exit or a manifest alone cannot verify delivery.';

// Keep the specialist's acceptance test close to its actual task. Only send
// the checks that apply to its engine, assignment and intended player action.
export function craftCheck(role:string,engine:string,goal:string,design:string,sourceWork=false){
  // A source or import task precedes the serialized Unreal editor pass.
  // Runtime acceptance checks remain on integration and independent QA.
  if(sourceWork){
    if(role==='rigging')return 'Check the available source hierarchy, bone references, bind transforms and socket offsets against the mapping. Test skin weights, joint limits and attachment alignment in stress poses with available source tools. Report the largest measured errors, remaining deformation risks and checks requiring the imported skeleton.';
    if(role==='animation')return motionPrinciples+'\nCheck source track names, skeleton compatibility, sample ranges, state changes and event ordering where available. Compare contact, drift and blend continuity before and after. Give integration one concrete transition to verify.';
    if(role==='technical-art')return 'Validate available input files, dependencies, native binding signatures, import options and target paths as applicable. Check for conflicting names or destructive replacement and document a safe rerun.';
  }
  // History can contain abandoned mechanics. Use a current rule-specific
  // experiment when the Director provided one, or use the legacy templates.
  const current=design.split('Earlier discussion (reference only,')[0];
  const context=goal+' '+current;
  const moving=['rigging','animation','technical-art'].includes(role);
  const visual=moving||['model-3d','character-3d','environment-3d'].includes(role);
  const platform=visual&&(
    engine.startsWith('Unity')?'Confirm the project’s scale, import axes and avatar mode. Match the prefab hierarchy and existing GUIDs. Verify bindings against the imported asset. A preview in the authoring tool cannot prove Unity playback.':
    engine==='three.js'?'Test with the installed loader. Check world bounds and node names after loading. For animation use the actual skinned root and sample the mixer at start, contact and recovery. Check clip names and dispose temporary resources.':
    engine==='Unreal'?'Check centimeter scale and Z up, Interchange orientation, pivots and skeleton bindings against the available assets. Check the actual level and playback where available. Unless explicitly assigned here, hand off any checks needing an imported level or packaged game to integration.':
    engine==='Roblox'?'Check part scale in studs and attachment orientation. Verify compatibility with the actual Motor6D or Bone hierarchy. Keep local exports distinct from published asset IDs.':'');
  const experiments:string[]=[];
  if(!current.includes('Proposed tuning experiment (design data only).')&&['code','animation','technical-art','review','world'].includes(role)){
    if(/\b(jump\w*|platformer|parkour|landing|wall[- ]?run\w*)\b/i.test(context))
      experiments.push('Test a last-edge takeoff, a slightly early landing input and an immediate reversal. Compare the visual contact frame to collision. Keep deliberate timing windows consistent across frame rates.');
    if(/\b(combat|dodge|combo|melee|fight\w*|attack\w*)\b/i.test(context))
      experiments.push('Replay one tap, a full chain, a miss and an interrupted action. Align pose and feedback with the actual event. Confirm each beat fires once, preserves intended movement and returns control without an idle pop.');
    if(/\b(drift\w*|driving|racing|vehicle\w*)\b/i.test(context))
      experiments.push('Replay the same bend at low and high speed. Verify steer-in, traction loss, recovery and camera lag agree with the actual velocity.');
    if(/\b(puzzle\w*|strategy|deckbuilder|turn-based)\b/i.test(context))
      experiments.push('Try a valid and invalid move. Check that the board explains the result and recovery preserves consistent state. Try a second solution without hints.');
  }
  const handoff=({
    'character-3d':'For the rigger, give the exact rest-pose mesh path, units, forward axis, socket landmarks and regions that must stay rigid.',
    'model-3d':'For placement, report exported dimensions, pivot, forward axis, moving part names, material slots and collision envelope.',
    'environment-3d':'For the level designer, give grid spacing, anchor names, entry and exit transforms, traversal bounds and tested joins.',
    rigging:'For the animator, return the actual rig path, root and bone map, socket transforms, usable ranges and the stress pose most likely to break.',
    animation:'For each take list rig path, clip name, duration, travel owner, contact time, exit window and measured drift or why it was unavailable. Give one concrete transition test for integration.',
    'technical-art':'For integration, give the load path, state-to-clip mapping, event callbacks, transition parameters and an exact playback example.',
    textures:'Give the image path, frame rectangles, pivot in pixels, animation order, hold times and filtering settings.',
    interface:'Map each displayed state to the real producer event. Include a test for one missed or repeated event.',
    code:'Give the consuming engineer an exact call example, units, state owner, input sequence and observable pass condition.',
    integration:'List final entry, actual runtime dependencies, inputs to reach the change and a concrete reproduction for independent QA.',
  } as Record<string,string>)[role];
  return [platform,...experiments.slice(0,2),handoff].filter(Boolean).join('\n');
}

const fields=['Build','Inputs','Loop','Retry','Feel','Next','Motion','Normal','Quarter','Art','Captures','Editor','Launch'] as const;
type Field=typeof fields[number];
type Review=Pick<Job,'spec'|'evidence'|'evidence_meta'|'id'|'native_checks'>&Partial<Pick<Job,'reply'|'reply_start'|'progress'>>;
export function reviewFacts(report:string,job?:Review){
  const values:Partial<Record<Field,string>>={};
  // Only apply a byte offset to the public transcript it was recorded against.
  const final=job?.reply===report?finalReport(job as Job):report;
  const clean=final.replace(/[*\x60]/g,'').trim();
  const lines=clean.split(/\r?\n/).map(line=>line.replace(/^[#>\s•-]+/,'').trim());
  const conflicts=new Set<Field>();
  for(const line of lines){
    const i=line.indexOf(':');
    if(i<1)continue;
    const label=fields.find(f=>f.toLowerCase()===line.slice(0,i).trim().toLowerCase());
    const value=line.slice(i+1).trim();
    if(!label||!useful(value))continue;
    if(values[label]&&values[label]!==value)conflicts.add(label);
    values[label]=value;
  }
  const prompt=job?.spec.prompt||'';
  const supplied=job?.spec.qa;
  const contract:QaContract|undefined=supplied&&validContract(supplied)?supplied:undefined;
  const motion=contract?.motion??prompt.includes('Motion check required.');
  const art=contract?.art??prompt.includes('Art check required.');
  const required=fields.filter(f=>!['Captures','Editor','Launch'].includes(f)&&
    (!['Motion','Normal','Quarter'].includes(f)||motion)&&(f!=='Art'||art));
  const missing:string[]=required.filter(f=>!values[f]);
  if(supplied!==undefined&&!contract)missing.push('Valid saved playtest requirements');
  for(const field of conflicts)if(['Build','Launch','Motion','Captures'].includes(field))missing.push('Conflicting '+field+' entries');
  const minimum=motion?3:2;
  const startup=job?.evidence?.some(path=>path==='Playtests/Captures/task-'+job.id+'/unreal-start.png')||
    job?.native_checks?.some(c=>c.status==='Passed'&&startupFrame.test(c.detail));
  const frames=citedFrames(job?.id,job?.evidence||[],values.Captures);
  if(frames.length<minimum)missing.push(minimum+' distinct game frames ('+frames.length+' verified)');
  const sequence=motionSequence(values.Motion||'',frames);
  if(motion&&values.Motion&&!sequence)missing.push('One take with ordered load, contact and recovery times and matching frames');
  const beats=validateBeats(contract?.beats||[],lines,frames);
  const untested=beats.filter(b=>b.status==='untested');
  if(untested.length)missing.push('Untested interactions · '+untested.map(b=>b.id).join(', '));
  const target=contract?contract.target:legacyTarget(prompt);
  const launched=contract?.launch;
  if(target&&values.Build&&!samePlayer(target,values.Build)){
    missing.push('Selected player '+target+' differs from reported build '+values.Build);
  }
  const display=displayResults(contract?.display,lines,frames,job);
  missing.push(...display.missing);
  const access=accessResults(contract?.access,lines);
  for(const check of access)if(check.status==='untested')missing.push(check.name+' observation');
  const marked=markedResult(contract?.marked,lines,frames,job?.id);
  if(marked?.status==='untested')missing.push('Marked frame comparison at '+marked.test.time+' · '+marked.test.view);
  const expected=target||values.Build;
  if(contract?.buildId&&job&&['Unreal','Unity','Unity Web'].includes(job.spec.engine)){
    if(contract.backgroundReplay&&!job.native_checks?.some(c=>c.check==='Unity background replay'&&c.status==='Passed'))
      missing.push('Verified Unity background replay');
    const check=job.spec.engine==='Unreal'?'Unreal package identity':'Unity package identity';
    if(!launched&&!values.Launch)missing.push('Actual launch path');
    if(!job.native_checks?.some(c=>c.check===check&&c.status==='Passed'))
      missing.push('Unchanged package after playtesting');
  }
  if(expected&&launched&&!samePlayer(expected,launched))missing.push('Studio launched '+launched+' instead of '+expected);
  if(expected&&values.Launch&&!samePlayer(expected,values.Launch))missing.push('Playtester launched '+values.Launch+' instead of '+expected);
  if(prompt.includes('No exported Unity player detected.'))missing.push('Exported Unity player');
  if(prompt.includes('\nStudio found newer Unity source: '))missing.push('Unity player built from current source');
  if(/\b(?:could(?:n['’]t| not)|unable to|failed to|did(?:n['’]t| not)|cannot|can['’]t)\s+(?:actually |successfully )?(?:launch|open the (?:game|player)|run the (?:game|player|build)|playtest|test the (?:game|player|build)|verify (?:the )?(?:loop|retry))\b|\b(?:player|build) (?:was |is )?(?:stale|outdated|not launched)\b/i.test(clean))missing.push('Verified runtime');
  const nativeFailure=job?.native_checks?.find(check=>check.status==='Failed');
  const nativeSkip=job?.native_checks?.find(check=>check.status==='Skipped');
  const failed=display.failed||nativeFailure||lines.some(l=>/^FAIL\s*:/i.test(l))||beats.some(b=>b.status==='failed')||
    access.some(c=>c.status==='failed')||marked?.status==='failed';
  const pass=/^PASS\s*:\s*\S/i.test(lines[0]);
  const prefix=final&&report.trimEnd().endsWith(final)?report.trimEnd().slice(0,-final.length):'';
  if(pass&&/^[#>\s•*-]*(?:FAIL|UNTESTED)\s*:/im.test(prefix))missing.push('An earlier verdict disagrees with the final report');
  const verdict=failed?'Needs fixes':nativeSkip||/\bUNTESTED\b/i.test(clean)||pass&&missing.length?'Untested':pass?'QA passed':'Report ready';
  return {verdict,required,missing,values,frames,minimum,pass,motion,art,startup,nativeIssue:nativeFailure??nativeSkip,target,launched,sequence,beats,access,marked};
}

// Include host results when a later Director turn needs to investigate an
// issue, even when the agent's report says everything passed.
export function checkHandoff(job:Pick<Job,'native_checks'|'reply'>){
  const issues=job.native_checks?.filter(c=>c.status!=='Passed');
  if(!issues?.length)return job.reply;
  return 'Studio checks take precedence. '+JSON.stringify(issues)+'\nPlaytester report\n'+job.reply;
}
