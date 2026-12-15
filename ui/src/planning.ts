// The interview is local. Only explicitly selected, currently visible answers
// become part of the project brief. Hidden branches cannot opt a game into ads.
import {assetOrder} from './assetInstall.ts';
import {sceneChoices} from './cinematicIntent.ts';
export type Answers=Record<string,string>;
type Question={key:string;ask:string;label:string;choices:string[];custom?:boolean;when?:(a:Answers)=>boolean};
const web=(a:Answers)=>a.release==='Web'||a.release==='Steam + web';
const steam=(a:Answers)=>a.release==='Steam'||a.release==='Steam + web';
const crazy=(a:Answers)=>web(a)&&a.portal==='CrazyGames';
export const chapters:{title:string;questions:Question[]}[]=[
  {title:'Where will people play?',questions:[
    {key:'release',label:'Release',ask:'Where do you want to release this game?',choices:['Steam','Web','Steam + web','Mobile','Roblox','Local prototype']},
    {key:'portal',label:'Web host',ask:'Where should the web version live?',choices:['CrazyGames','itch.io','My website','Other portal'],when:web},
    {key:'desktop',label:'Desktop systems',ask:'Which desktop systems should we target?',choices:['Windows','Windows + macOS','Windows + macOS + Linux'],custom:true,when:steam},
    {key:'mobile',label:'Mobile platforms',ask:'Which mobile stores are you targeting?',choices:['iOS','Android','Both'],when:a=>a.release==='Mobile'},
    {key:'engine',label:'Engine',ask:'Which engine do you want to use?',choices:['Auto','Unity','Unreal','three.js','Roblox','Godot']},
  ]},
  {title:'Audience and business model',questions:[
    {key:'audience',label:'Audience',ask:'Who are we making this for?',choices:['Casual players','Genre fans','Competitive players','Families'],custom:true},
    {key:'price',label:'Business model',ask:'How should the game earn money?',choices:['Free','Paid upfront','Free + optional purchases','Demo first'],custom:true},
    {key:'sdk',label:'CrazyGames web version',ask:'Do you want the CrazyGames SDK and video ads on web?',choices:['No SDK','SDK without ads','Rewarded ads','Midgame ads','Both ad formats'],when:crazy},
    {key:'reward',label:'Web ad reward',ask:'What optional reward should an ad offer?',choices:['Extra life','Bonus currency','Temporary boost'],custom:true,when:a=>crazy(a)&&['Rewarded ads','Both ad formats'].includes(a.sdk)},
    {key:'social',label:'Steam features',ask:'What should Steam support at launch?',choices:['Base game only','Achievements','Cloud saves','Both'],custom:true,when:steam},
  ]},
  {title:'The player experience',questions:[
    {key:'hook',label:'Core experience',ask:'What should make players want another round?',choices:['Mastering movement','Solving puzzles','Building a collection','Beating a rival'],custom:true},
    {key:'players',label:'Players',ask:'Who plays together?',choices:['Solo','Local co-op','Online co-op','Competitive multiplayer'],custom:true},
    {key:'inputs',label:'Controls',ask:'What controls should feel great first?',choices:['Keyboard + mouse','Controller','Touch','Keyboard + controller'],custom:true},
    {key:'length',label:'Session length',ask:'How long is a typical session?',choices:['1–3 minutes','5–15 minutes','30+ minutes'],custom:true},
    {key:'failure',label:'Failure and recovery',ask:'What happens when a player fails?',choices:['Instant retry','Last checkpoint','New run','No fail state'],custom:true},
  ]},
  {title:'Art, world and sound',questions:[
    {key:'camera',label:'Camera',ask:'How do players see the world?',choices:['2D side view','2D top-down','Isometric','3D third person','3D first person'],custom:true},
    {key:'visuals',label:'Visual style',ask:'What should the game look like?',choices:['Pixel art','Illustrated','Stylized 3D','Realistic'],custom:true},
    {key:'tone',label:'Mood and story',ask:'What mood or story should guide the team?',choices:['Playful','Cozy','Tense','Dark and cinematic'],custom:true},
    {key:'audio',label:'Audio',ask:'What should players hear?',choices:['Adaptive music + effects','Ambient sound','Effects only','Silent'],custom:true},
  ]},
  {title:'First playable build',questions:[
    {key:'milestone',label:'First milestone',ask:'How much should the first build cover?',choices:['Test one mechanic','One polished level','Short demo','Full game'],custom:true},
    {key:'cinematics',label:'Cutscenes',ask:'When should we make cutscenes? By default, prototypes and first builds skip them.',choices:sceneChoices},
    {key:'progress',label:'Progression',ask:'What should players keep between sessions?',choices:['Nothing','High scores','Unlocks','Campaign progress'],custom:true},
    {key:'access',label:'Accessibility',ask:'Which accessibility features matter most?',choices:['Remappable controls','Reduced motion','High contrast','Subtitles'],custom:true},
    {key:'goal',label:'Acceptance test',ask:'What must work before you’ll call this build playable?',choices:[],custom:true},
  ]},
];
export const visibleQuestions=(page:number,a:Answers)=>chapters[page].questions.filter(q=>!q.when||q.when(a));
export function cleanAnswers(raw:unknown):Answers{
  const result:Answers={};
  if(!raw||typeof raw!=='object')return result;
  for(const {questions} of chapters)for(const q of questions){
    const v=(raw as Answers)[q.key];
    if(typeof v==='string'&&v.trim()&&v.length<=180&&(!q.when||q.when(result))&&(q.custom||q.choices.includes(v)))result[q.key]=v.trim();
  }
  return result;
}
export type Interview={mode:'ask'|'edit';page:number;answers:Answers;request?:string};
export function readInterview(id:number,draft:string):Interview|undefined{
  try{
    const saved=JSON.parse(localStorage.getItem('interview-'+id)||'null');
    if(!saved||!Number.isInteger(saved.page)||!chapters[saved.page])return;
    if(saved.mode!=='edit'&&(saved.mode!=='ask'||!draft.trim()||draft!==saved.request))return;
    return {mode:saved.mode,page:saved.page,answers:cleanAnswers(saved.answers),request:saved.request};
  }catch{return}
}

export function planningBrief(input:Answers){
  const a=cleanAnswers(input);
  const lines=chapters.flatMap(c=>c.questions).filter(q=>q.key!=='engine'&&a[q.key]).map(q=>q.label+' - '+a[q.key]);
  if(steam(a))lines.push('Steam needs a native desktop player without ad integrations. Keep any browser release separate.');
  if(crazy(a)&&a.sdk&&a.sdk!=='No SDK'){
    lines.push('Scope the CrazyGames SDK to its web export. Keep the game playable when the SDK is unavailable or ads are disabled.');
    if(['Rewarded ads','Both ad formats'].includes(a.sdk))lines.push('Offer rewarded videos only by choice. Grant the reward once after successful completion.');
    if(['Midgame ads','Both ad formats'].includes(a.sdk))lines.push('Use midgame ads only at natural breaks. Pause play and audio during ads, then restore them on completion or failure.');
  }
  if(!crazy(a)||!a.sdk||a.sdk==='No SDK')lines.push('Do not integrate an ad SDK or serve ads.');
  if(crazy(a)&&a.sdk==='SDK without ads')lines.push('Do not request ads or show monetization prompts.');
  return lines.join('\n');
}

// Keep the fallback for older sessions narrow. A comparison, a source name
// or a quoted example is not a migration. This never authorizes a dispatch.
export function explicitSwitch(input:string){
  const names=String.raw`(unity(?:\s*[356])?|unreal(?:\s+engine)?(?:\s*5(?:\.\d+)?)?|ue\s?5(?:\.\d+)?|roblox|three\.js|godot(?:\s*4(?:\.\d+)*)?)`;
  const pair=new RegExp(String.raw`^(?:please\s+)?(?:switch|migrate|port|move)\s+(?:(?:the|this|our) (?:game|project) )?from\s+${names}\s+to\s+${names}[.!]?$`,'i').exec(input.trim());
  if(!pair)return;
  const engine=(s:string)=>/^unity/i.test(s)?'Unity':/^u/i.test(s)?'Unreal':/^roblox/i.test(s)?'Roblox':/^godot/i.test(s)?'Godot':'three.js';
  const fromEngine=engine(pair[1]),target=engine(pair[2]);
  if(fromEngine!==target)return {fromEngine,engine:target};
}

export function requestedEngine(input:string){
  if(assetOrder(input))return;
  const s=input.trim().toLowerCase().replace(/[’]/g,"'");
  if(/\b(?:unreal(?:\s+engine)?|ue\s?5)(?:\s*5)?(?:\.\d+)?\b/.test(s)){
    if(/^(?:what|which|why|can unreal|does|how|should|is |would)|\b(?:compare|vs|unity|roblox|godot|three\.js)\b/.test(s))return;
    if(/\b(?:avoid|without|skip|not|don't|no|instead of|from)\s+(?:(?:use|using|build|building|in|with|the|a|an)\s+)*(?:unreal|ue\s?5)\b/.test(s))return;
    if(/^(?:unreal|ue\s?5)\b|\b(?:in|using|use|with|to|for|on|engine\s*[:=-]?)\s+(?:the\s+)?(?:unreal|ue\s?5)\b|\bunreal(?: engine)?(?: 5(?:\.\d+)?)? (?:game|project|prototype)\b/.test(s))return 'Unreal';
    return;
  }
  if(!s||/^(?:why|what|which|would|should|is |does |do |how |can unity|could unity)|\b(?:whether|compare|maybe|instead of|from unity|vs)\b/.test(s))return;
  if(/\bgodot\b/.test(s)){
    if(/\b(?:without|not|avoid|no|skip|don't|unity|roblox|three\.js)\b/.test(s))return;
    if(/^(?:godot(?:\s*4(?:\.\d+)*)?)[.!]?$|\b(?:use|in|with|using|to)\s+godot\b/.test(s))return 'Godot';
    return;
  }
  if(/\b(?:not|avoid|without|skip|don't|do not|no)\s+(?:(?:use|using|in|the)\s+)*(?:unity|three\.js|roblox)\b/.test(s))return;
  const match=s.match(/\b(unity(?:\s*[356])?|three\.js|roblox)\b/g);
  if(!match||match.length!==1)return;
  if(!/^(?:unity(?:\s*[356])?|three\.js|roblox)[.!]?$/.test(s)&&
     !/\b(?:in|using|use|with|to|for|on|engine\s*[:=-]?)\s+(?:the\s+)?(?:unity|three\.js|roblox)\b|\b(?:unity|three\.js|roblox)\s+(?:(?:2d|3d|pixel[- ]art|action|adventure|puzzle|6)\s+)*(?:game|project|prototype|platformer)\b/.test(s))return;
  return match[0].startsWith('unity')?'Unity':match[0]==='roblox'?'Roblox':'three.js';
}
export function seedAnswers(input:string,preference:string,answers?:Answers):Answers{
  const a={...answers,engine:explicitSwitch(input)?.engine||requestedEngine(input)||preference} as Answers;
  if(!/\b(?:no|not|without|skip|avoid|don't|instead of)\s+(?:a |the |use )?(?:web|webgl|steam|browser|crazygames)\b/i.test(input)){
    const desktop=/\bsteam\b/i.test(input);
    const browser=/\b(?:web|webgl|browser|crazygames)\b/i.test(input);
    if(!a.release)a.release=desktop?(browser?'Steam + web':'Steam'):browser?'Web':a.engine==='Roblox'?'Roblox':'';
    if(/\bcrazygames\b/i.test(input))a.portal='CrazyGames';
  }
  return cleanAnswers(a);
}
export function buildEngine(selected:string,a:Answers|undefined,detected='Auto'){
  if(a?.release==='Roblox')return 'Roblox';
  const engine=selected==='Auto'?detected:selected;
  if(a?.release==='Web'){
    if(engine==='Unity')return 'Unity Web';
    if(engine==='Auto')return 'Browser';
  }
  if(a&&steam(a)&&engine==='Auto')return 'Unity';
  return engine;
}
export const unityEngine=(engine:string)=>engine==='Unity'||engine==='Unity Web';
export const engineEvent='studio-engine';
export function saveEngine(id:number,engine:string){
  localStorage.setItem('engine-'+id,engine);
  window.dispatchEvent(new Event(engineEvent));
}
export function shouldInterview(mode:string,input:string,hasAnswers:boolean,started:boolean){
  if(/\b(?:skip (?:the )?(?:questions|interview)|no questions|just build it|decide (?:for me|everything))\b/i.test(input))return false;
  if(hasAnswers||started||mode==='test')return false;
  if(mode==='plan')return true;
  if(/\b(?:fix|repair|debug|review|playtest|rework|change|add|update|replace|edit|polish|only|resume|continue)\b/i.test(input))return false;
  if(mode==='build'||mode==='resume')return /\b(?:game|platformer|rpg|roguelike|puzzle|prototype|demo|poc|build it|make it|vertical slice|shooter|racer|simulator|adventure|metroidvania|first playable)\b/i.test(input);
  return /\b(?:i want|let['’]?s|idea for|plan|planning|i'm making|design|help me make|thinking (?:of|about))\b/i.test(input)&&
    /\b(?:game|platformer|rpg|roguelike|puzzle|prototype|demo|shooter|racer|simulator|adventure|metroidvania)\b/i.test(input);
}
