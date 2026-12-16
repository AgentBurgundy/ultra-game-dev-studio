import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EditorState } from '@codemirror/state';
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { buildSampleRig, resetPose } from './samples';
import { glsl, studioHighlight, theme } from './cmtheme';
import { DEFAULT_VERTEX, GAME_FRAME, SHADER_TEMPLATES, lintShader, validateProgram, type Lint, type MeshKind, type ShaderIssue, type ShaderTemplate, type Stage } from './shaderdata';
import { findTemplate, freshShader, lastMeshTemplate, loadShader, meshOptions, parseShader, rates, shaderFileStem, shaderLimit, type ShaderDraft } from './shaderDraft';
import {shaderControls,bindingValues} from './shaderControls';
import {createFramePass,useShaderFrame} from './shaderFrame';
import {bindModel,skinVertex} from './shaderModel';
import {loadAsset,release} from './world/assets';
import { Icon, ICONS, Segmented } from './kit';
import { CopyText } from './CopyText';
import { call,type GameIndex } from './game';
import './shader-lab.css';

type Checked = Pick<ShaderDraft,'vertex'|'fragment'|'template'> & {issues:ShaderIssue[];lints:Lint[]};
type Props = {
  projectId:number|null;
  projectName:string|null;
  game?:GameIndex|null;
  storageKey:string;
  initial?:string;
  onSavePiece:(name:string,content:string)=>void;
};

export function ShaderPreview({projectId,projectName,game,storageKey,initial,onSavePiece}:Props) {
  const key = 'shader-lab:' + storageKey;
  const [opened] = useState(() => loadShader(key,initial));
  const [draft,setDraft] = useState(opened.draft);
  const [stage,setStage] = useState<Stage>('fragment');
  const [checked,setChecked] = useState<Checked>();
  const [failed,setFailed] = useState('');
  const [status,setStatus] = useState('');
  const [warning,setWarning] = useState(opened.warning);
  const [needsReplace,setNeedsReplace] = useState(false);
  const [saving,setSaving] = useState(false);
  const [reset,setReset] = useState(false);
  const [showCode,setShowCode] = useState(true);
  const [original,setOriginal]=useState(false);
  const [modelError,setModelError]=useState('');
  const [textureErrors,setTextureErrors]=useState<string[]>([]);
  const [loaded,setLoaded]=useState<ReturnType<typeof bindModel>>();
  const modelRef=useRef<ReturnType<typeof bindModel>>();
  const [revision,setRevision]=useState(0);
  const {template:tpl,vertex,fragment,mesh,param,colorA,colorB,speed,playing,grid,spin,name} = draft;
  const {model,slot=0,clip=0,bindings}=draft;
  const onFrame=tpl===GAME_FRAME.id;
  const controls=useMemo(()=>shaderControls(vertex,fragment,bindings)
    .filter(c=>!onFrame||c.name!=='uGame'),[vertex,fragment,bindings,onFrame]);
  const settings=()=>JSON.stringify({...draft,name:name.trim(),bindings:bindingValues(controls)},null,2);
  const models=useMemo(()=>game?.entries.filter(e=>e.kind==='GLB').map(e=>e.path)??[],[game]);
  const images=useMemo(()=>game?.entries.filter(e=>e.kind==='Image'&&/\.(?:png|jpe?g|webp)$/i.test(e.path)).map(e=>e.path)??[],[game]);
  const available=!!model&&models.includes(model);
  const template = findTemplate(tpl)!;
  const base = 'shaders/' + shaderFileStem(draft);
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const holderRef = useRef<THREE.Group | null>(null);
  const materialRef = useRef<THREE.ShaderMaterial | null>(null);
  const frameRef = useRef<ReturnType<typeof createFramePass>>();
  const previousMesh = useRef<ShaderTemplate>();
  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const clock = useRef<HTMLOutputElement>(null);
  const resetCamera = useRef<() => void>(()=>{});
  const jumpLine = useRef<number|null>(null);
  const documents = useRef(new Map<string, EditorState>());
  const live = useRef(draft);
  live.current = draft;

  function patch(change:Partial<ShaderDraft>) {
    if(change.template&&change.template!==GAME_FRAME.id&&(frame.unity.active||frame.unity.pending))frame.unity.stop();
    setDraft(old => ({...(change.template?{...old,bindings:undefined,model:undefined,slot:undefined,clip:undefined}:old),...change}));
    if(change.template||'model' in change)setOriginal(false);
    setReset(false);
    setStatus('');
    setNeedsReplace(false);
  }

  const scratch = useRef(new Map<string,ShaderDraft>());
  function choose(t:ShaderTemplate){
    if(t.id===tpl)return;
    if(t===GAME_FRAME)setStage('fragment');
    patch(scratch.current.get(t.id)??loadShader(key,initial,t).draft);
    restart();
  }
  useEffect(() => {
    // Preserve the open document in memory even if storage fills up.
    scratch.current.set(tpl,draft);
    if(!onFrame)previousMesh.current=template;
    try {
      localStorage.setItem(key + ':' + tpl,JSON.stringify(draft));
      localStorage.setItem(key,tpl);
      if(!onFrame)localStorage.setItem(key+':last-mesh',tpl);
    } catch {
      setWarning('Draft storage is full or unavailable. Save a copy before leaving.');
    }
  },[key,draft,tpl,onFrame,template]);

  // The WebGL context and material survive edits. Start from a known valid
  // pair so an unfinished or invalid local draft never reaches the renderer.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer:THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
    } catch {
      setFailed('WebGL is unavailable. Enable hardware acceleration to preview and compile shaders.');
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);
    glRef.current = renderer.getContext() as WebGL2RenderingContext;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35,1,0.1,100);
    const floor = new THREE.GridHelper(12,36,0x605280,0x443963);
    floor.material.transparent = true;
    floor.material.opacity = 0.45;
    const holder = new THREE.Group();
    const keyLight=new THREE.DirectionalLight(0xfff6ef,2.4);
    keyLight.position.set(3,5,4);
    scene.add(floor,holder,keyLight,new THREE.HemisphereLight(0xffffff,0x70648f,1.6));
    holderRef.current = holder;

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: {value:0},
        uParam: {value:live.current.param},
        uColorA: {value:new THREE.Color(live.current.colorA)},
        uColorB: {value:new THREE.Color(live.current.colorB)},
        uResolution: {value:new THREE.Vector2(1,1)},
      },
      vertexShader: DEFAULT_VERTEX,
      fragmentShader: SHADER_TEMPLATES[0].fragment,
      transparent:true,
    });
    material.onBeforeCompile=program=>{program.vertexShader=skinVertex(program.vertexShader)};
    materialRef.current = material;
    const screen=createFramePass(material.uniforms);
    frameRef.current=screen;
    const controls = new OrbitControls(camera,renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 1.1;
    controls.maxDistance = 12;
    controls.autoRotateSpeed = 1.6;
    resetCamera.current = () => {
      const flat = !live.current.model&&live.current.mesh === 'plane';
      camera.position.set(flat?0:1.9,flat?1:1.85,flat?3.95:3.1);
      controls.target.set(0,flat?1:0.95,0);
      controls.update();
    };
    const resize = () => {
      const w = Math.max(1,host.clientWidth), h = Math.max(1,host.clientHeight);
      renderer.setSize(w,h,false);
      camera.aspect = w/h;
      camera.fov = 2*THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(17.5))/Math.min(1,camera.aspect)));
      camera.updateProjectionMatrix();
      renderer.getDrawingBufferSize(material.uniforms.uResolution.value);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    let raf = 0, last = performance.now();
    const tick = (now:number) => {
      const dt = Math.min(0.05,(now-last)/1000);
      last = now;
      const s = live.current;
      if (s.playing) material.uniforms.uTime.value += dt*s.speed;
      if(s.playing)modelRef.current?.mixer.update(dt*s.speed);
      material.uniforms.uParam.value = s.param;
      material.uniforms.uColorA.value.set(s.colorA);
      material.uniforms.uColorB.value.set(s.colorB);
      controls.enabled=s.template!==GAME_FRAME.id;
      if(controls.enabled){
        controls.autoRotate = s.spin && s.playing;
        controls.update(dt);
        floor.visible = s.grid;
        renderer.render(scene,camera);
      }else screen.render(renderer);
      host.dataset.time = material.uniforms.uTime.value.toFixed(3);
      if (clock.current) clock.current.value = material.uniforms.uTime.value.toFixed(2)+' s';
      host.dataset.ready = '1';
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      floor.dispose();
      screen.dispose();
      frameRef.current=undefined;
      material.dispose();
      renderer.dispose();
      holderRef.current = null;
      materialRef.current = null;
      glRef.current = null;
      renderer.domElement.remove();
    };
  },[]);

  const frame=useShaderFrame(onFrame,projectId,game,frameRef,()=>choose(GAME_FRAME));
  useEffect(() => {
    const gl = glRef.current, material = onFrame?frameRef.current?.material:materialRef.current;
    if (!gl || !material) return;
    const timer = window.setTimeout(() => {
      const issues = validateProgram(gl,vertex,fragment,true);
      if (!issues.some(i=>i.blocking)) {
        for(const c of shaderControls(vertex,fragment,live.current.bindings)){
          if(onFrame&&c.name==='uGame')continue;
          material.uniforms[c.name]={value:c.kind==='texture'?null:c.kind==='color'?new THREE.Color(c.value):c.value};
        }
        material.vertexShader = vertex;
        material.fragmentShader = fragment;
        material.needsUpdate = true;
      }
      setChecked({template:tpl,vertex,fragment,issues,lints:[...lintShader('vertex',vertex),...lintShader('fragment',fragment)]});
    },175);
    return () => window.clearTimeout(timer);
  },[vertex,fragment,onFrame,tpl]);

  const valid=checked?.template===tpl&&checked.vertex===vertex&&checked.fragment===fragment&&!checked.issues.some(i=>i.blocking);
  useEffect(()=>{
    const material=onFrame?frameRef.current?.material:materialRef.current;
    if(!material||!valid)return;
    for(const c of controls){
      if(c.kind==='float')material.uniforms[c.name].value=c.value;
      if(c.kind==='color')material.uniforms[c.name].value.set(c.value);
    }
  },[controls,valid,onFrame]);

  // Texture loading is independent of slider changes. Use only indexed project
  // files and close decoded bitmaps when a preset, project or binding changes.
  const textureKey=JSON.stringify(controls.filter(c=>c.kind==='texture'&&c.value).map(c=>[c.name,c.value]));
  useEffect(()=>{
    const material=onFrame?frameRef.current?.material:materialRef.current;
    if(!material||!valid)return;
    let closed=false;
    const textures:THREE.Texture[]=[];
    setTextureErrors([]);
    for(const [key,path] of JSON.parse(textureKey) as [string,string][]){
      const uniform=material.uniforms[key];
      void (async()=>{
        if(!images.includes(path)||projectId===null)throw Error('Choose a texture from this project.');
        const data=await call<ArrayBuffer>('read_asset',{projectId,path});
        if(closed)return;
        const bmp=await createImageBitmap(new Blob([data]));
        if(closed){bmp.close();return}
        const texture=new THREE.Texture(bmp);
        textures.push(texture);
        texture.flipY=false;
        texture.colorSpace=THREE.SRGBColorSpace;
        texture.needsUpdate=true;
        uniform.value=texture;
      })().catch(e=>{if(!closed)setTextureErrors(old=>[...old,key+' · '+String(e)])});
    }
    return ()=>{
      closed=true;
      for(const t of textures){t.dispose();(t.image as ImageBitmap).close()}
      for(const [key] of JSON.parse(textureKey) as [string,string][])if(material.uniforms[key])material.uniforms[key].value=null;
    };
  },[projectId,images,textureKey,valid,checked,onFrame]);

  // The object the shader is drawn on. Everything here is rebuilt when the
  // mesh changes; the material itself is shared, so the shader survives.
  useEffect(() => {
    const holder = holderRef.current;
    const material = materialRef.current;
    const host = hostRef.current;
    if (!holder || !material || !host) return;
    setLoaded(undefined);setModelError('');
    if(onFrame){host.dataset.mesh='game-frame';return}
    if(model){
      if(!available||projectId===null){setModelError('Choose a GLB available in this project.');return}
      let closed=false;
      let cleanup=()=>{};
      host.dataset.mesh='loading';
      void (async()=>{
        const bytes=await call<ArrayBuffer>('read_asset',{projectId,path:model});
        if(closed)return;
        const {model:gltf}=await loadAsset(new Blob([bytes]));
        if(closed){release(gltf);return}
        try{
          const binding=bindModel(gltf.scene,gltf.animations,material);
          holder.add(binding.holder);
          modelRef.current=binding;
          setLoaded(binding);
          host.dataset.mesh='project';
          resetCamera.current();
          cleanup=()=>{
            modelRef.current=undefined;
            holder.remove(binding.holder);
            binding.dispose();release(gltf);
          };
        }catch(e){release(gltf);throw e}
      })().catch(e=>{if(!closed)setModelError(String(e))});
      return ()=>{closed=true;cleanup()};
    }

    const geometry: THREE.BufferGeometry[] = [];
    const replaced: THREE.Material[] = [];
    let object: THREE.Object3D;

    if (mesh === 'sphere') {
      const g = new THREE.SphereGeometry(0.75, 64, 48);
      geometry.push(g);
      const m = new THREE.Mesh(g, material);
      m.position.y = 0.95;
      object = m;
    } else if (mesh === 'cube') {
      const g = new THREE.BoxGeometry(1.2, 1.2, 1.2, 8, 8, 8);
      geometry.push(g);
      const m = new THREE.Mesh(g, material);
      m.position.y = 0.9;
      object = m;
    } else if (mesh === 'plane') {
      const g = new THREE.PlaneGeometry(2, 2, 64, 64);
      geometry.push(g);
      const m = new THREE.Mesh(g, material);
      m.position.y = 1.0;
      object = m;
    } else if (mesh === 'knot') {
      const g = new THREE.TorusKnotGeometry(0.49,0.16,240,36);
      geometry.push(g);
      const m = new THREE.Mesh(g,material);
      m.position.y = 0.95;
      object = m;
    } else {
      const rig = buildSampleRig();
      resetPose(rig);
      for (const m of rig.meshes) {
        replaced.push(m.material as THREE.Material);
        m.material = material;
        geometry.push(m.geometry);
      }
      object = rig.root;
    }

    resetCamera.current();
    holder.clear();
    holder.add(object);
    host.dataset.mesh = mesh;

    return () => {
      holder.remove(object);
      for (const g of geometry) g.dispose();
      for (const m of replaced) m.dispose();
    };
  }, [mesh,projectId,model,available,onFrame]);
  useEffect(()=>{loaded?.select(original?null:slot)},[loaded,original,slot]);
  useEffect(()=>{loaded?.play(clip,materialRef.current?.uniforms.uTime.value??0)},[loaded,clip]);

  // Keep distinct undo histories so switching stages never restores the
  // opposite stage's source into the editor.
  useEffect(() => {
    const host = editorRef.current;
    if (!host) return;
    const id = tpl + ':' + stage;
    const cached = documents.current.get(id);
    const source = live.current[stage];
    const state = cached?.doc.toString() === source ? cached : EditorState.create({
      doc:source,
      extensions:[
        lineNumbers(),highlightActiveLine(),highlightActiveLineGutter(),history(),
        EditorView.lineWrapping,EditorView.contentAttributes.of({'aria-label':stage+' shader'}),
        keymap.of([...defaultKeymap,...historyKeymap]),glsl,studioHighlight,theme,
        EditorView.updateListener.of(u=>{
          if (u.docChanged) patch({[stage]:u.state.doc.toString()});
        }),
      ],
    });
    const view = new EditorView({parent:host,state});
    viewRef.current = view;
    return () => {
      documents.current.set(id,view.state);
      view.destroy();
      viewRef.current = null;
    };
  },[stage,tpl,revision]);

  function goToIssue(issue:ShaderIssue) {
    if (!issue.line || issue.stage==='link') return;
    setShowCode(true);
    setStage(issue.stage);
    jumpLine.current = issue.line;
    requestAnimationFrame(()=>{
      const view = viewRef.current, line = jumpLine.current;
      if (!view || !line || line>view.state.doc.lines) return;
      const position = view.state.doc.line(line);
      view.dispatch({selection:{anchor:position.from,head:position.to},scrollIntoView:true});
      view.focus();
      jumpLine.current = null;
    });
  }

  function restoreTemplate() {
    const clean = freshShader(template);
    const view = viewRef.current;
    if (view) view.dispatch({changes:{from:0,to:view.state.doc.length,insert:clean[stage]}});
    patch(clean);
    resetCamera.current();
    restart();
  }

  async function importStage(file:File) {
    const view = viewRef.current;
    if (!view) return;
    if(/\.shader\.json$/i.test(file.name)){
      const before=live.current;
      const imported=file.size<=640*1024?parseShader(await file.text().catch(()=>'')):undefined;
      if(!imported){setStatus('Choose a valid .shader.json package up to 640 KiB.');return}
      if(view!==viewRef.current||before!==live.current)return;
      patch(imported);setRevision(n=>n+1);restart();
      setStatus('Opened both stages and bindings.');return;
    }
    if (file.size > 256*1024 || !/\.(?:glsl|vert|frag)$/i.test(file.name)) {
      setStatus('Open a .glsl, .vert or .frag text file up to 256 KiB.');
      return;
    }
    const suffix = file.name.match(/\.(vert|frag)(?:\.glsl)?$/i)?.[1].toLowerCase();
    if (suffix && !stage.startsWith(suffix)) {
      setStatus('Switch to '+(suffix==='vert'?'Vertex':'Fragment')+' before opening this file.');
      return;
    }
    const oldDoc = view.state.doc;
    try {
      const text = await file.text();
      if (view !== viewRef.current || oldDoc !== view.state.doc) return;
      if (!text.trim() || text.includes('\0')) {
        setStatus('Choose a nonempty GLSL text file.');
        return;
      }
      // Use a normal edit so the previous document remains available via Undo.
      view.dispatch({changes:{from:0,to:oldDoc.length,insert:text},selection:{anchor:0}});
      view.focus();
    } catch {
      setStatus('The shader file could not be read.');
    }
  }

  function restart() {
    const material = materialRef.current;
    if (material) material.uniforms.uTime.value = 0;
    modelRef.current?.mixer.setTime(0);
  }

  const pending = checked?.template!==tpl || checked.vertex !== vertex || checked.fragment !== fragment;
  const issues = pending ? [] : checked.issues;
  const lints = pending ? [] : checked.lints;
  const blocking = issues.filter(i=>i.blocking).length;
  const compiled = !pending && !blocking;
  const canSave = compiled && !!name.trim() && !saving;
  const state = failed ? 'no WebGL' : pending ? 'checking…' : compiled ? 'compiles' : 'does not compile';

  async function save(overwrite:boolean) {
    if (!canSave || projectId === null) return;
    setSaving(true);
    try {
      await call('export_shader',{projectId,stem:shaderFileStem(draft),settings:settings(),overwrite});
      setNeedsReplace(false);
      setStatus('Saved both stages and '+base+'.shader.json.');
    } catch (error) {
      setNeedsReplace(/already exists/.test(String(error)));
      setStatus(String(error));
    } finally {
      setSaving(false);
    }
  }

  function savePiece() {
    if (!canSave) return;
    const content = settings();
    if (new TextEncoder().encode(content).length > shaderLimit) {
      setStatus('This piece exceeds 128 KiB. Shorten the shader or export the GLSL files.');
      return;
    }
    onSavePiece(name.trim(),content);
  }

  return (
    <div
      className={'shpv shader-lab'+(showCode?'':' focus-preview')}
      data-template={tpl}
      data-game-frame={onFrame?frame.state:undefined}
      data-game-live={frame.unity.active?'true':undefined}
      data-original={onFrame&&frame.before?'true':undefined}
      data-stage={stage}
      data-mesh={mesh}
      data-compiled={pending?'pending':compiled?'1':'0'}
      data-issues={blocking}
      data-lint={lints.length}
      data-param={param.toFixed(2)}
    >
      <header className="shader-header">
        <h2><Icon d="M4 7l8-4 8 4-8 4zM4 12l8 4 8-4M4 17l8 4 8-4" size={21}/>Shader lab</h2>
        <input aria-label="Shader name" maxLength={80} value={name} placeholder="Name this shader" onChange={e=>patch({name:e.target.value})}/>
        <span className={warning?'warning':''} role="status">{warning||'Local draft'}</span>
        <button className="btn shader-game" disabled={saving} aria-pressed={onFrame} onClick={()=>choose(onFrame?previousMesh.current??lastMeshTemplate(key):GAME_FRAME)}
          title={onFrame?'Return to the last material and mesh':'Edit a full-screen shader on your latest game capture'}>
          <Icon d={onFrame?'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10':'M3 4h18v14H3zM7 21h10M12 18v3M7 11h4M9 9v4M15 10h.01M17 12h.01'}/>
          {onFrame?'Back to mesh':'My game'}
        </button>
        {frame.unity.controls}
        <button className="btn" aria-pressed={showCode} onClick={()=>setShowCode(!showCode)}>
          <Icon d="M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16"/>{showCode?'Hide code':'Show code'}
        </button>
        <button className="btn primary save-shader-piece" onClick={savePiece} disabled={!canSave}
          title={!name.trim()?'Name this shader':!compiled?'Compile the shader before saving':'Save both stages and settings as a reusable game piece'}>
          <Icon d={ICONS.plus}/>Save as piece
        </button>
      </header>

      <section className="shpvedit">
        <div className="shpvtabs">
          <Segmented label="Stage" value={stage} options={[{id:'fragment',label:'Fragment'},{id:'vertex',label:'Vertex'}]}
            onPick={v=>setStage(v as Stage)}/>
          <div className="shader-source-actions">
            <input ref={fileInput} type="file" accept=".glsl,.vert,.frag,.shader.json" hidden onChange={e=>{
              const file=e.target.files?.[0];
              e.target.value='';
              if (file) void importStage(file);
            }}/>
            <button className="copy-text" title={'Open a .shader.json package or load a local file into the '+stage+' stage'} onClick={()=>fileInput.current?.click()}>
              <Icon d={ICONS.folder} size={13}/>Open
            </button>
            <CopyText value={draft[stage]}/>
          </div>
        </div>
        <div className="codehost" ref={editorRef}/>
        <div className="shpvissues">
          <div className="shader-status">
            <span>GLSL · WebGL 2</span>
            <span role="status" className={'shpvstate '+(pending?'':compiled?'ok':'bad')}>{state}</span>
          </div>
          {issues.map((i,n)=>(
            <button key={n} className={'shpvissue'+(i.blocking?' bad':'')} disabled={!i.line} onClick={()=>goToIssue(i)}>
              <b>{i.where}</b> {i.message}
            </button>
          ))}
          {!!lints.length&&<details>
            <summary>{lints.length} compiler {lints.length===1?'note':'notes'}</summary>
            <ul className="shpvlints">{lints.map((l,i)=><li key={i} className={l.level}>{l.text}</li>)}</ul>
          </details>}
        </div>
      </section>

      <section className="shader-monitor" aria-label="Shader preview">
        {onFrame?frame.camera:<div className="shader-camera">
          <button aria-pressed={grid} onClick={()=>patch({grid:!grid})}><Icon d="M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18"/>Grid</button>
          <button aria-pressed={spin} onClick={()=>patch({spin:!spin})}><Icon d="M16 7c10 2 6 10-4 10S-2 9 8 7M5 4l4 3-4 3M12 2v20"/>Orbit</button>
          <button title="Reset camera" onClick={()=>resetCamera.current()}><Icon d="M3 9V4h5M21 9V4h-5M21 15v5h-5M3 15v5h5M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0"/>Recenter</button>
        </div>}
        <div className="shader-screen">
          <div className="shpvstage" ref={hostRef}>{onFrame&&frame.empty}</div>
          {frame.unity.surface}
        </div>
        {failed&&<div className="view3dfail">{failed}</div>}
        {!!blocking&&<button className="shader-error" onClick={()=>setShowCode(true)}>Compilation failed · Showing last valid shader</button>}
        <div className="shader-clock">
          <button title={playing?'Pause shader time':'Play shader time'} aria-label={playing?'Pause':'Play'} onClick={()=>patch({playing:!playing})}>
            <Icon d={playing?'M8 5v14M16 5v14':'M6 4l13 8-13 8z'} size={18}/>
          </button>
          <button title="Restart animation" aria-label="Restart animation" onClick={restart}><Icon d={ICONS.refresh}/></button>
          <output ref={clock} aria-label="Shader time" aria-live="off"/>
          <select value={speed} aria-label="Playback speed" onChange={e=>patch({speed:Number(e.target.value)})}>
            {rates.map(r=><option key={r} value={r}>{r}×</option>)}
          </select>
        </div>
      </section>

      <aside className="shpvside">
        <div className="shader-tools">
          {onFrame?<>{frame.source}<p>{template.note}</p></>:<>
          <span className="flabel">Material presets</span>
          <div className="tpllist">
            {SHADER_TEMPLATES.map(t=>(
              <button key={t.id} data-id={t.id} className={'tplbtn'+(t.id===tpl?' on':'')}
                aria-pressed={t.id===tpl} disabled={saving} onClick={()=>choose(t)}>
                <i aria-hidden="true"/>{t.title}
              </button>
            ))}
          </div>
          <p>{template.note}</p>

          <Segmented label="Preview mesh" value={model?'project':mesh} options={meshOptions} onPick={v=>patch({mesh:v as MeshKind,model:undefined,slot:undefined,clip:undefined})}/>
          {(projectId!==null||model)&&<div className="shader-model">
            <label>Game model<select value={model??''} disabled={!models.length&&!model}
              onChange={e=>patch({model:e.target.value||undefined,slot:0,clip:0})}>
              <option value="">{models.length?'Use sample mesh':'No indexed GLBs'}</option>
              {model&&!available&&<option value={model}>Missing · {model}</option>}
              {models.map(path=><option key={path}>{path}</option>)}
            </select></label>
            {model&&(modelError?<small role="alert">{modelError}</small>:!loaded?<small>Loading model…</small>:<>
              <label>Material slot<select value={slot} onChange={e=>patch({slot:Number(e.target.value)})}>
                {!loaded.slots[slot]&&<option value={slot}>Missing slot</option>}
                {loaded.slots.map((s,i)=><option key={i} value={i}>{i+1} · {s}</option>)}
              </select></label>
              {!!loaded.clips.length&&<label>Animation<select value={clip} onChange={e=>patch({clip:Number(e.target.value)})}>
                {!loaded.clips[clip]&&<option value={clip}>Missing clip</option>}
                {loaded.clips.map((s,i)=><option key={i} value={i}>{s}</option>)}
              </select></label>}
              <button className="btn" aria-pressed={original} onClick={()=>setOriginal(!original)}>{original?'Show shader':'Show original material'}</button>
            </>)}
          </div>}
          </>}

          <div className="shader-parameters">
            <span className="flabel">Uniforms</span>
            <label title="uParam">{template.parameter}<output>{param.toFixed(2)}</output>
              <input className="scrub" type="range" aria-label="uParam" min="0" max="1" step="0.01" value={param} onChange={e=>patch({param:Number(e.target.value)})}/>
            </label>
            <div className="shader-palette">
              <label>uColorA<input type="color" value={colorA} onChange={e=>patch({colorA:e.target.value})}/></label>
              <button className="iconbtn" title="Swap colors" aria-label="Swap colors" onClick={()=>patch({colorA:colorB,colorB:colorA})}>
                <Icon d="M4 8h16l-4-4M20 16H4l4 4"/>
              </button>
              <label>uColorB<input type="color" value={colorB} onChange={e=>patch({colorB:e.target.value})}/></label>
            </div>
            <small>uTime runs in seconds. uResolution tracks the {onFrame?'displayed frame':'canvas'} in pixels.</small>
            {controls.map(c=><label className="shader-custom" key={c.name}>{c.name}
              {c.kind==='float'?<><output>{Number(c.value.toPrecision(5))}</output>
                <input aria-label={c.name} type="range" min={c.min} max={c.max} step={c.step} value={c.value}
                  onChange={e=>patch({bindings:{...bindings,[c.name]:Number(e.target.value)}})}/></>:
                c.kind==='color'?<input aria-label={c.name} type="color" value={c.value}
                  onChange={e=>patch({bindings:{...bindings,[c.name]:e.target.value}})}/>:
                <select aria-label={c.name} value={c.value} onChange={e=>patch({bindings:{...bindings,[c.name]:e.target.value}})}>
                  <option value="">{images.length?'Choose texture':'No indexed textures'}</option>
                  {c.value&&!images.includes(c.value)&&<option value={c.value}>Missing · {c.value}</option>}
                  {images.map(path=><option key={path}>{path}</option>)}
                </select>}
            </label>)}
            {textureErrors.map(e=><small key={e} role="alert">{e}</small>)}
            <details className="shader-help"><summary>Custom uniforms</summary>
              <small>Add float, vec3 or sampler2D uniforms. The four range values set minimum, maximum, default and step.</small>
              <code>uniform float glow; // @range(0, 4, 1, 0.1)<br/>uniform vec3 tint; // @color(#ffc090)<br/>uniform sampler2D albedo;</code>
            </details>
          </div>

          {reset?<div className="shader-restore">
            <small>Discard this preset’s edits?</small>
            <button className="btn" onClick={restoreTemplate}>Reset preset</button>
            <button className="btn" onClick={()=>setReset(false)}>Cancel</button>
          </div>:<button className="btn subtle" onClick={()=>setReset(true)}><Icon d={ICONS.refresh}/>Reset preset</button>}
        </div>
        <div className="shpvfoot">
          {projectId!==null?<><small title={base}>{base}.vert.glsl + .frag.glsl + .shader.json</small>
            <button className="btn" onClick={()=>save(false)} disabled={!canSave} title={'Export both GLSL stages to '+projectName}>
              <Icon d={ICONS.folder}/>{saving?'Saving…':'Save to project'}
            </button>
            {needsReplace&&<button className="btn" disabled={!canSave} onClick={()=>save(true)}>Replace existing files</button>}
          </>:<small>Choose a project to export GLSL files.</small>}
          {status&&<p className="pstatus" role="status">{status}</p>}
        </div>
      </aside>
    </div>
  );
}
