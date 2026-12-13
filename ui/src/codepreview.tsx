import { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
} from '@codemirror/view';
import { javascript } from '@codemirror/lang-javascript';
import { SAMPLE_CODE, SAMPLE_FILE, SAMPLE_LINE_COUNT } from './codesample';
import { theme, studioHighlight } from './cmtheme';

const invoke=(cmd:string,args:object)=>window.__TAURI__.core.invoke(cmd,args);

export function CodePreview({projectId,target}:{projectId:number|null;target:string}) {
  const [files,setFiles]=useState<string[]>([]);
  const [selected,setSelected]=useState('');
  const [revision,setRevision]=useState(0);
  const [file,setFile]=useState<{path:string;text:string}|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(!!projectId);
  useEffect(()=>{
    if(!projectId)return;
    let live=true;
    setError('');setLoading(true);
    invoke('list_sources',{projectId}).then((paths:string[])=>{
      if(!live)return;
      if(target&&!paths.includes(target))paths=[target,...paths];
      setFiles(paths);
      setSelected(prev=>paths.includes(prev)?prev:target||paths[0]||'');
    }).catch((e:unknown)=>{if(live)setError(String(e))})
      .finally(()=>{if(live)setLoading(false)});
    return ()=>{live=false};
  },[projectId,revision,target]);
  useEffect(()=>{
    if(!selected||!projectId||loading)return;
    let live=true;
    invoke('read_source',{projectId,path:selected}).then((text:string)=>{
      if(live)setFile({path:selected,text});
    }).catch((e:unknown)=>{if(live)setError(String(e))});
    return ()=>{live=false};
  },[selected,projectId,loading,revision]);

  const sample=!projectId&&!selected&&!loading&&!error;
  const text=sample?SAMPLE_CODE:file?.path===selected?file.text:'';
  const lines=sample?SAMPLE_LINE_COUNT:text.split(/\r?\n/).length;
  const ext=selected.split('.').pop()?.toLowerCase()??'';
  const ready=!loading&&!error&&(sample||file?.path===selected);
  const hostRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!ready||!hostRef.current)return;
    const view=new EditorView({
      parent:hostRef.current,
      state:EditorState.create({
        doc:text,
        extensions:[
          lineNumbers(),highlightActiveLine(),highlightActiveLineGutter(),
          sample||['js','ts','jsx','tsx','mjs'].includes(ext)
            ?javascript({typescript:ext.startsWith('ts'),jsx:ext.endsWith('x')}):[],
          studioHighlight,theme,EditorState.readOnly.of(true),EditorView.editable.of(false)
        ],
      }),
    });
    return ()=>view.destroy();
  },[ready,text,ext,selected]);

  return <div className="codepv" data-ready={ready?'1':'0'} data-lines={lines}>
    <div className="codepvhead">
      {files.length>0?<select className="codepath" aria-label="Project source" value={selected}
        onChange={e=>{setError('');setFile(null);setSelected(e.target.value)}}>
        {files.map(path=><option key={path}>{path}</option>)}
      </select>:sample?<span className="codepath">Sample · {SAMPLE_FILE.path}</span>:null}
      {ready&&<><span className="chip">{sample?SAMPLE_FILE.language:ext}</span><span className="chip">{lines} lines</span></>}
      {!!projectId&&<button className="deck-btn" disabled={loading} onClick={()=>{setFile(null);setRevision(n=>n+1)}}>Refresh</button>}
    </div>
    {!ready&&<p className="codepvfoot">{error||(loading||selected?'Loading source…':'No supported source files in this project yet.')}</p>}
    <div className="codehost" ref={hostRef}/>
    <div className="codepvfoot">{sample?'Sample script · No project source loaded':files.length+' files listed · Read only · Refresh to see changes'}</div>
  </div>;
}
