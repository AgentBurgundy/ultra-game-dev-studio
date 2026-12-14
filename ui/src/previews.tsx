import type {GameIndex} from './game';
import {ProjectFiles} from './DirectorAssets';
import {useState} from 'react';
import { Suspense, lazy } from 'react';

// Loaded on demand: three.js and CodeMirror are most of the bundle, and the
// conversation does not need either of them to start.
const View3D = lazy(() => import('./view3d').then((m) => ({ default: m.View3D })));
const SpritePreview = lazy(() =>
  import('./spritepreview').then((m) => ({ default: m.SpritePreview }))
);
const CodePreview = lazy(() =>
  import('./codepreview').then((m) => ({ default: m.CodePreview }))
);
const ShaderPreview = lazy(() =>
  import('./shaderpreview').then((m) => ({ default: m.ShaderPreview }))
);
const PromptStudio = lazy(() =>
  import('./promptlib').then((m) => ({ default: m.PromptStudio }))
);

export type PreviewTab = 'chat' | 'files' | '3d' | 'rig' | 'sprite' | 'shader' | 'code' | 'prompts';
export type PreviewSurface = Exclude<PreviewTab, 'chat'>;

const TABS: { id: PreviewTab; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'files', label: 'Files' },
  { id: '3d', label: '3D' },
  { id: 'rig', label: 'Rig' },
  { id: 'sprite', label: 'Sprite' },
  { id: 'shader', label: 'Shader' },
  { id: 'code', label: 'Code' },
  { id: 'prompts', label: 'Prompts' },
];

type SurfaceMeta = { title: string; note: string; badge: string; live: boolean };

const SURFACES: Record<PreviewSurface, SurfaceMeta> = {
  files:{title:'Project files',note:'',badge:'',live:false},
  '3d': {
    title: 'Model',
    note: 'A character built in code, so the viewer has something to show.',
    badge: 'sample asset',
    live: false,
  },
  rig: {
    title: 'Rig',
    note: 'The same model with its skeleton, and a walk cycle you can scrub.',
    badge: 'sample asset',
    live: false,
  },
  sprite: {
    title: 'Sprite',
    note: 'An eight-frame sheet and its playback, scaled without smoothing.',
    badge: 'sample asset',
    live: false,
  },
  shader: {
    title: 'Shader',
    note: 'Edit GLSL on the left. The compiler verdict and the result are on the right.',
    badge: 'live GLSL',
    live: true,
  },
  code: {
    title: 'Code',
    note: 'Browse project scripts and shaders up to 256 KB.',
    badge: 'read only',
    live: false,
  },
  prompts: {
    title: 'Prompts',
    note: 'Fill the slots, check the prompt against the rules of its tool, then send it or save it.',
    badge: 'prompt studio',
    live: true,
  },
};

export function PreviewTabs({
  tab,
  onPick,project,
}: {
  project:boolean;
  tab: PreviewTab;
  onPick: (tab: PreviewTab) => void;
}) {
  return (
    <div className="tabbar" role="tablist" aria-label="Stage views">
      {TABS.filter(t=>project||t.id!=='files').map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          className={'tabbtn' + (tab === t.id ? ' on' : '')}
          onClick={() => onPick(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** What the stage shows instead of the transcript. The transcript stays
 *  mounted underneath so its scroll position and content survive a visit. */
export function PreviewPane({
  tab,
  onUsePrompt,
  projectId,
  projectName,game,target,refresh,onAsk,openMotion,
}: {
  refresh:()=>void;
  game:GameIndex|null;
  target:string;
  tab: PreviewSurface;
  onAsk?:(text:string,file?:File,start?:boolean)=>void;
  openMotion?:()=>void;
  onUsePrompt: (text: string) => void;
  projectId: number | null;
  projectName: string | null;
}) {
  const meta = SURFACES[tab];
  const [editing,setEditing]=useState(false);
  if(projectId&&['files','3d','rig','sprite','shader'].includes(tab)&&!editing){
    return <ProjectFiles mode={tab as 'files'|'3d'|'rig'|'sprite'|'shader'} id={projectId} index={game} target={target}
      refresh={refresh} ask={onAsk} openMotion={openMotion} editor={tab==='shader'?()=>setEditing(true):undefined}/>;
  }
  return (
    <div className="previewpane" data-tab={tab}>
      <div className="previewhead">
        {editing&&<button className="deck-btn" onClick={()=>{refresh();setEditing(false)}}>Back to files</button>}
        <span className="previewtitle">{meta.title}</span>
        {tab==='rig'&&openMotion&&<button className="deck-btn open-motion-library" onClick={openMotion}>Free animations</button>}
        <span className={'chip ' + (meta.live ? 'ok' : 'warn')}>{meta.badge}</span>
        <span className="previewnote">{meta.note}</span>
      </div>
      <div className="previewbody">
        <Suspense fallback={<div className="previewloading">Loading preview…</div>}>
          {!projectId&&tab === '3d' && <View3D key="model" mode="model" />}
          {!projectId&&tab === 'rig' && <View3D key="rig" mode="rig" />}
          {!projectId&&tab === 'sprite' && <SpritePreview />}
          {tab === 'shader' && (
            <ShaderPreview projectId={projectId} projectName={projectName} />
          )}
          {tab === 'code' && <CodePreview projectId={projectId} target={target}/>}
          {tab === 'prompts' && (
            <PromptStudio
              game={game}
              onUse={onUsePrompt}
              onDirector={projectId?onAsk:undefined}
              projectId={projectId}
              projectName={projectName}
            />
          )}
        </Suspense>
      </div>
    </div>
  );
}
