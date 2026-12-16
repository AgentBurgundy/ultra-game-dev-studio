import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

test('Director searches and proposes without writing, then installs only the selected packs before planning a build',()=>{
  const ui=new URL('../ui/',import.meta.url);
  const {buildSync}=createRequire(new URL('package.json',ui))('esbuild');
  const source=String.raw`
    import assert from 'node:assert/strict';
    import {renderToStaticMarkup} from 'react-dom/server';
    import {carryConcept,useDirector} from './src/useDirector';
    import {useBuilds} from './src/useBuilds';
    import {prototypeDraft} from './src/starterDraft';
    import {starterFiles} from './src/starterLibrary';
    const data=new Map(),rows=[],writes=[],sent=[];
    const project={id:12,name:'Game',path:'/game'};
    const index={profile:{engine:'three.js',markers:[],checks:[]},entries:[]};
    const agents=[{id:'fake',name:'Demo',installed:true,auth:'signed in'}];
    const board={rows,running:[],refresh:async()=>rows,launch:async spec=>{
      sent.push(spec);
      // Inspect the planner handoff without launching a provider.
      throw Error('Stop at planner');
    }};
    let director,team,listener,action,conflict=false;
    globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
    globalThis.window={__TAURI__:{event:{listen:async(_,fn)=>{listener=fn;return()=>{}}},core:{invoke:async (cmd,args)=>{
      if(cmd==='inspect_game')return index;
      if(cmd==='install_starters'){
        writes.push(args);
        return conflict?{manifest:'unverified.json',paths:[]}:starterFiles(args.packIds);
      }
      if(cmd==='director_connect')return {session_id:'fake'};
      if(cmd==='acp_prompt'){
        const context=args.text.match(/Tool context (.+)\n/);
        let text;
        if(context)text='<<<STUDIO>>>'+JSON.stringify({...JSON.parse(context[1]),...action});
        else {
          assert.match(args.text,/Bog slime/);
          text='The slime is rigged.';
        }
        listener({payload:{agentId:'director',projectId:12,kind:'agent_message_chunk',update:{content:{text}}}});
        return {stop_reason:'end_turn'};
      }
      throw Error(cmd);
    }}}};
    function Team({game}){
      team=useBuilds(game,board,index,agents,{current:{}});
      director=useDirector(game,agents,()=>{},team,index,-1);
      return null;
    }
    const open=(game=project)=>renderToStaticMarkup(<Team game={game}/>);
    const draft=(text,game=project)=>{
      data.clear();data.set('director-draft-'+(game?.id??-1),text);
      open(game);
    };
    const send=()=>director.send({},'three.js');
    const ids=['adventurer','nature'];
    const request=prototypeDraft('Race to the birch grove.',ids,{adventurer:'run'});
    (async()=>{
      action={tool:'inspect',source:'starters',query:'slime'};
      draft('Find free 3D models and animations for a bog slime.');
      await send();
      const reply=()=>JSON.parse(data.get('director-12')).lines.at(-1).text;
      assert.match(reply(),/slime is rigged/);
      action={tool:'build',packIds:ids};
      draft('Build a prototype of a knight in a forest.');
      await send();
      assert.match(reply(),/Vanguard adventurer, Woodland path/);
      await assert.rejects(team.request('plan',request,[],'','Game','three.js','fake',null,[],[],undefined,undefined,undefined,ids),/require a new prototype build/);
      assert.deepEqual(writes,[]);
      assert.deepEqual(sent,[]);
      draft(request,null);
      await send();
      assert.deepEqual(writes,[]);
      carryConcept(-1,12);
      open();
      const queued=director.takeHandoff(request);
      assert.deepEqual(queued.packIds,ids);
      assert.equal(director.takeHandoff(request),undefined);
      await director.send({},'three.js',{queued});
      assert.deepEqual(writes,[{projectId:12,packIds:ids}]);
      assert.equal(sent.length,1);
      assert.equal(sent[0].role,'orchestrator');
      assert.doesNotMatch(sent[0].prompt,/first build and playtest one room/);
      assert.ok(sent[0].prompt.includes(starterFiles(ids).manifest));
      assert.match(sent[0].prompt,/Use the run clip/);
      conflict=true;
      draft(request);
      await send();
      assert.equal(writes.length,2);
      assert.equal(sent.length,1,'receipt mismatch must stop the build');
    })().catch(error=>{console.error(error);process.exitCode=1});
  `;
  const {outputFiles}=buildSync({stdin:{contents:source,resolveDir:fileURLToPath(ui),loader:'jsx'},
    platform:'node',format:'cjs',bundle:true,jsx:'automatic',write:false,loader:{'.css':'empty'}});
  execFileSync(process.execPath,['-'],{input:outputFiles[0].contents,windowsHide:true});
});
