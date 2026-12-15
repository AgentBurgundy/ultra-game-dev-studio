// Read-only audit probes for commit a677dd9. No provider, editor, project or credentials required.
// From the repository root run node --experimental-strip-types docs/audits/2026-12-15/checks.mjs
// These print observations, not passing assertions. The output should change as defects are fixed.
import { motionCheck } from '../../../ui/src/quality.ts';
import { finalReport } from '../../../ui/src/briefContext.ts';
import { explicitBaselineId } from '../../../ui/src/qaBaseline.ts';
import { requestedBaseline } from '../../../ui/src/playDirection.ts';
import { group, groupNames, onboard, rank } from '../../../ui/src/game.ts';
import { hasGame } from '../../../ui/src/iteration.ts';
import { conversationEngine } from '../../../ui/src/buildReadiness.ts';
import { testContext, entryPoints, jobLabel } from '../../../ui/src/workflow.ts';
import { stagedFiles } from '../../../ui/src/unrealPreparation.ts';
import { findDestinations } from '../../../ui/src/searchIndex.ts';
import { unityClipIssue } from '../../../ui/src/delivery.ts';

const show=(id,value)=>console.log(id,JSON.stringify(value));
const file=(path,kind='Script')=>({path,kind,bytes:100,links:[]});
const game=(engine,...entries)=>({profile:{engine,markers:[],checks:[]},entries,truncated:false,analysed:0,git:false});
const indexed=game('Unreal',file('Sky.uproject','Scene'));
const path='Builds/Windows/Sky.exe';
const prompt=testContext('fixture',indexed,[],'Unreal',path);
const frames=['one.png','two.png','three.png'];
const evidence=frames.map(f=>'Playtests/Captures/task-7/'+f);
const job={id:7,evidence,spec:{prompt,engine:'Unreal',project_id:1,role:'review'},status:'review'};
const report=[
  'PASS: crossed the gap',
  'Build: '+path,
  'Inputs: hold W then space',
  'Loop: player reached the exit',
  'Retry: fell and retried from spawn',
  'Feel: landing effect was clear',
  'Next: measure jump delay',
  'Captures: '+frames.join(' ')
].join('\n');
const verdict=(reply,extra='',fields={})=>jobLabel({...job,reply,spec:{...job.spec,prompt:prompt+'\n'+extra},...fields});
show('P01 package identity',{control:verdict(report),different:verdict(report.replace(path,'Elsewhere/Other.exe')),
  nativeFailure:verdict(report,'',{native_checks:[{check:'Launch',status:'Failed',detail:'fixture'}]})});
show('P02 motion detail',verdict(report+'\nMotion: 1 clip exists',motionCheck));
const prefix='Opening the build…\n\n';
const withProgress={...job,reply:prefix+report,reply_start:Buffer.byteLength(prefix,'utf8')};
show('P03 progress prefix',{finalIntact:finalReport(withProgress)===report,label:jobLabel(withProgress)});
const history=[7,9].map(id=>({...job,id,reply:report}));
const polish='Polish the game using playtest #7.';
const reference=s=>({parsed:explicitBaselineId(s)??null,selected:requestedBaseline(history,1,'Unreal',s,true)?.id});
show('P04 baseline after editing',{original:reference(polish),prefixed:reference('Please '+polish)});
show('P05 change of engine',conversationEngine('Switch from Unity to Unreal',[{who:'you',text:'Unity'}])??null);
const onlyTool=game('Auto',file('tools/resize.ts'));
show('P06 tool-only repository',{hasGame:hasGame(onlyTool),entryPoints:entryPoints(onlyTool)});
const save=game('three.js',file('src/LatestSave.ts'));
show('P07 game map grouping',{group:groupNames[group(save.entries[0])],advice:rank(save,[],[]).map(s=>s.title)});
const large=game('Unity',...Array.from({length:10},(_,i)=>file('Assets/'+'LongFolder/'.repeat(13)+'Scene'+i+'.unity','Scene')));
const anchors=onboard(large).goal.split('data only): ').at(-1);
try {show('P08 anchor JSON',JSON.parse(anchors).length)}catch{show('P08 anchor JSON','invalid JSON, '+anchors.length+' characters')}
show('P09 staging receipt',stagedFiles('STAGED_FILES: ["Content/Actors/One.uasset"]'));
try {
  testContext('fixture',game('Unity',file('Assets/Main.unity','Scene')),[{spec:{role:'code',scope:'Builds/Windows'}}],'Unity',path);
  show('P10 Unity package-only scope','accepted');
} catch(e){show('P10 Unity package-only scope',e.message)}
const many=game('three.js',...Array.from({length:50},(_,i)=>file('systems/Room'+i+'.ts')));
const hits=findDestinations('Room',1,[],many,'files');
show('P11 search results',{matched:hits.total,returned:hits.hits.length});
const clip='--- !u!74 &100\nAnimationClip:\n  m_FloatCurves:\n  - curve:\n    - time: 0\n      value: 1.0\n    - time: 1\n      value: 1.00';
show('P12 constant Unity curve',unityClipIssue(new TextEncoder().encode(clip).buffer)??'no issue flagged');
