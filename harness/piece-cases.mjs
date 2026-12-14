import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  newPiece,revise,latest,readPiece,pieceList,storePiece,removePiece,piecePrompt,namedContent,
  suggestion,implementation,exportData,exportPath,
} from '../ui/src/pieces.ts';
import {looks,parsePost,serializePost} from '../ui/src/postStudioData.ts';

const shader=JSON.stringify({kind:'shader',version:1,name:'Glass tide',template:'toon',
  vertex:'void main(){ gl_Position=vec4(position,1.); }',
  fragment:'void main(){ gl_FragColor=vec4(1.); }',
  param:.2,colorA:'#401241',colorB:'#fcb323',mesh:'sphere',playing:true,speed:1});
const target={project:8,agent:'test-provider',model:'test-choice',engine:'Unreal',
  profile:{engine:'Unreal',markers:['Tide.uproject'],checks:[]},
  placement:'Only the entrance arch',scope:'Content/Lighthouse'};
const propose=(p,patch)=>suggestion(p,'Try this variation.\n<<<CHANGES>>>\n'+JSON.stringify(patch));

function storage(t){
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const store=Object.create({
    getItem(key){return this[key]??null},
    setItem(key,value){this[key]=String(value)},
    removeItem(key){delete this[key]},
  });
  Object.defineProperty(globalThis,'localStorage',{value:store,configurable:true});
  t.after(()=>{
    if(old)Object.defineProperty(globalThis,'localStorage',old);
    else delete globalThis.localStorage;
  });
  return store;
}

test('same-name pieces retain independent chats, versions and drafts alongside the Director',t=>{
  const data=storage(t);
  data['director-draft-8']='private game plan';
  const a=newPiece('shader','Glass tide',shader);
  const b=newPiece('effect','Glass tide');
  a.lines.push({who:'artist',text:'Try a coral rim',version:1});
  a.draft='Private shader draft';
  b.draft='Burst on jump';
  storePiece(a);
  storePiece(b);
  assert.notEqual(a.id,b.id);
  const v2=revise(readPiece(a.id),shader,'Use a darker rim.');
  const v3=revise(v2,shader.replace('#401241','#111121'));
  storePiece(revise(v3,latest(v3).content));
  assert.equal(readPiece(a.id).versions.length,3);
  assert.deepEqual(readPiece(a.id).versions.slice(0,2),v2.versions);
  assert.deepEqual(readPiece(a.id).lines,a.lines);
  assert.deepEqual(readPiece(b.id),b);
  const prompt=piecePrompt(v3,'Try a colder tint');
  assert.match(prompt,/coral rim/);
  assert.match(prompt,/colder tint/);
  assert.ok(prompt.includes(latest(v3).content));
  assert.doesNotMatch(prompt,/private game plan|Burst on jump|Private shader draft|#401241/);
  removePiece(a.id);
  assert.equal(readPiece(a.id),undefined);
  assert.deepEqual(pieceList(),{pieces:[b],damaged:0});
  assert.equal(data['director-draft-8'],'private game plan');
});

test('unreadable pieces are skipped and failed saves preserve the last good version',t=>{
  const data=storage(t);
  const p=newPiece('effect','Cloud');
  storePiece(p);
  const prefix=Object.keys(data)[0].slice(0,-p.id.length);
  data[prefix+'broken']='{';
  data[prefix+'wrong-id']=JSON.stringify(p);
  data[prefix+'empty']=JSON.stringify({...p,id:'empty',versions:[]});
  data[prefix+'fake']=JSON.stringify({...p,id:'fake',kind:'constructor'});
  data[prefix+'line']=JSON.stringify({...p,id:'line',lines:[null]});
  data[prefix+'job']=JSON.stringify({...p,id:'job',jobs:[null]});
  data[prefix+'time']=JSON.stringify({...p,id:'time',versions:[{...latest(p),at:null}]});
  data[prefix+'settings']=JSON.stringify({...p,id:'settings',versions:[{...latest(p),content:'{'}]});
  assert.deepEqual(pieceList(),{pieces:[p],damaged:8});
  assert.throws(()=>storePiece(revise(p,'é'.repeat(65537))),/128 KB/);
  data.setItem=()=>{throw Error('Quota exceeded')};
  assert.throws(()=>storePiece(revise(p,'','Create a cloud puff.')),/could not save/i);
  assert.deepEqual(readPiece(p.id),p);
});

test('renames preserve old settings and deleting a piece only clears matching editor drafts',t=>{
  const data=storage(t);
  const p=newPiece('shader','Glass tide',shader);
  const copy=revise({...p,name:'Night tide'},namedContent(shader,'Night tide'));
  assert.equal(JSON.parse(exportData(copy)).name,'Night tide');
  assert.equal(copy.versions[0].content,shader);
  assert.equal(revise(newPiece('effect'),'','Trigger on landing').versions.length,1);
  storePiece(copy);
  data['shader-lab:piece-'+copy.id+'-2-editor:toon']=shader;
  data['shader-lab:scratch-2:toon']=shader;
  removePiece(copy.id);
  assert.deepEqual(Object.keys(data),['shader-lab:scratch-2:toon']);
});

test('shader changes are preview data and cannot override unrelated settings',()=>{
  const p=newPiece('shader','Glass tide',shader);
  const patch={colorA:'#aabbcc',param:.9,fragment:'void main(){ gl_FragColor=vec4(.5); }'};
  const view=propose(p,patch);
  assert.deepEqual(JSON.parse(view.content),{...JSON.parse(shader),...patch});
  assert.equal(view.text,'Try this variation.');
  assert.equal(latest(p).content,shader);
  for(const invalid of [{param:-.1},{param:1.1},{param:'0.4'},{colorB:'#FFF'},{vertex:'   '},
    {param:.5,scope:'Content'},{name:'replace my piece'},[],{},null])
    assert.equal(propose(p,invalid),undefined);
  assert.equal(suggestion(p,'<<<CHANGES>>> {'),undefined);
  assert.equal(suggestion(p,'Just advice.'),undefined);
});

test('all looks round trip with disabled stages, edited sliders and mix intact',()=>{
  for(const look of looks)assert.deepEqual(parsePost(serializePost(look)),look);
  const custom=structuredClone(looks[0]);
  Object.assign(custom.values,{grade:false,exposure:-1.25,bloom:false,vignette:42,mix:37});
  const original=serializePost(custom);
  assert.deepEqual(parsePost(original),custom);
  const p=newPiece('post','Blue hour',original);
  const changed=propose(p,{temperature:-80,exposure:1.5,intensity:90,mix:73});
  const values={...custom.values,temperature:-80,exposure:1.5,intensity:90,mix:73};
  assert.deepEqual(parsePost(changed.content),{...custom,values});
  assert.equal(exportData(p),original);
  for(const invalid of [{mix:110},{temperature:-110},{exposure:2.01},{intensity:-5},{grain:null},
    {exposure:1,bloom:false},{grade:{exposure:1}},{constructor:'invalid'}])
    assert.equal(propose(p,invalid),undefined);
  for(const invalid of [{version:9},{format:'other'},{mix:101},{effects:null},{preset:'unknown'}])
    assert.equal(parsePost(JSON.stringify({...JSON.parse(original),...invalid})),undefined);
  assert.equal(parsePost('{'),undefined);
});

test('implementation sends just the chosen revision to one specialist with explicit placement',t=>{
  storage(t)['director-8']='unrelated Director message';
  const p=revise(newPiece('shader','Glass tide','obsolete version'),shader,'Retain the warm edges.');
  p.lines.push({who:'you',version:1,text:'discarded experiment'});
  p.draft='unsent text';
  const job=implementation(p,target);
  assert.equal(job.project_id,target.project);
  assert.equal(job.agent,target.agent);
  assert.equal(job.model,target.model);
  assert.equal(job.role,'shaders');
  assert.equal(job.engine,'Unreal');
  assert.equal(job.scope,target.scope);
  assert.match(job.goal,/Glass tide · v2/);
  assert.ok(job.prompt.includes(target.placement)&&job.prompt.includes(p.brief));
  assert.ok(job.prompt.includes(shader));
  assert.doesNotMatch(job.prompt,/unrelated Director|obsolete version|discarded experiment|unsent text/);
  const saved=serializePost(looks[0]);
  const post=implementation(newPiece('post','Sunset',saved),{...target,agent:'other-provider',engine:'Unity',model:null});
  assert.equal(post.role,'post-process');
  assert.equal(post.agent,'other-provider');
  assert.equal(post.engine,'Unity');
  assert.ok(post.prompt.includes(saved));
  assert.doesNotMatch(post.prompt,/Glass tide/);
  const fx=revise(newPiece('effect','Splash'),'','A short blue ripple.');
  assert.deepEqual(JSON.parse(exportData(fx)),{name:fx.name,type:'effect',brief:fx.brief});
  assert.match(implementation(fx,target).prompt,/short blue ripple/);
  for(const invalid of [{placement:' '},{project:0},{agent:''}])
    assert.throws(()=>implementation(p,{...target,...invalid}));
  assert.throws(()=>implementation(newPiece('effect'),target),/Describe/);
});

test('large shaders use a versioned project path and keep their exact exported source',()=>{
  const big=JSON.stringify({...JSON.parse(shader),fragment:'/*'+'é'.repeat(13000)+'*/void main(){}'});
  const original=newPiece('shader','../../Outside\\folder:a?*',shader);
  const p=revise(original,big);
  assert.match(exportPath(p),/^Art\/StudioPieces\/[a-z0-9-]+-v2\.json$/);
  assert.notEqual(exportPath(p),exportPath(original));
  assert.equal(exportData(p),big);
  const job=implementation(p,target);
  assert.ok(job.prompt.includes(exportPath(p)));
  assert.ok(!job.prompt.includes(big));
  assert.ok(!piecePrompt(p,'Compare this version.').includes(big));
  assert.equal(propose(p,{vertex:'void main(){}'}),undefined);
});
