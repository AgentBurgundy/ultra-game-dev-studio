import {SentFiles,useAttachments} from './AttachmentTray';
import {useNoProse} from './NoProsePreview';
import {useDictation} from './Dictation';
import type { RefObject } from 'react';
import { Markdown } from './markdown';
import { ICONS, Icon, tintFor } from './kit';
import {Glyph} from './PixelBrand';
import {builtinNames} from './providerSetup';
import type { ConnectInfo, LogEntry } from './types';
import './direct-chat.css';

const suggestions=[
  ['map','Explore the project','Walk me through this game’s main scene, player controls and game loop. Point me to the relevant files without changing them.'],
  ['wand','Review gameplay','Review how the player moves and responds to input. Suggest one improvement that would make the game feel better to play. Leave the files unchanged.'],
  ['verify','Plan a playtest','What should I test first in this project? Give me three short checks, including the controls and expected results. Leave the files unchanged.'],
];

export function StageHead({
  conn,
  hasProject,
  status,
  canClear,
  onClear,
  onDisconnect,
  create,
  openProject,
}: {
  conn: ConnectInfo | null;
  hasProject: boolean;
  status: string;
  canClear: boolean;
  onClear: () => void;
  onDisconnect: () => void;
  create:()=>void;
  openProject:()=>void;
}) {
  return (
    <div className="stagehead" data-project={hasProject}>
      <div className="stageinfo">
        <Glyph name="chat" size={21}/><strong>Direct chat</strong>
        {conn ? (
          <span className="chip ok tintchip" title={'Session '+conn.session_id.slice(0, 8)}>
            {builtinNames[conn.agent]||conn.agent} connected
          </span>
        ) : (
          <span className="stagehint">{hasProject ? status : 'No project selected'}</span>
        )}
      </div>
      <div className="stageactions">
        {!hasProject&&<>
          <button className="deck-btn" onClick={openProject}><Icon d={ICONS.folder}/>Import game</button>
          <button className="btn primary" onClick={create}><Icon d={ICONS.plus}/>Choose folder</button>
        </>}
        {conn && (
          <button className="btn subtle" onClick={onDisconnect}>
            <Icon d={ICONS.power} size={13} />
            Disconnect
          </button>
        )}
        {canClear&&<button
          className="iconbtn"
          onClick={onClear}
          aria-label="Clear transcript"
          title="Clear transcript"
        >
          <Icon d={ICONS.trash} size={14} />
        </button>}
      </div>
    </div>
  );
}

export function Transcript({
  log,
  busy,
  agentId,
  hasProject,
  hasConn,
  logRef,
  hidden,
  onDraft,
}: {
  log: LogEntry[];
  busy: boolean;
  agentId: string;
  hasProject: boolean;
  hasConn: boolean;
  logRef: RefObject<HTMLDivElement>;
  hidden?: boolean;
  onDraft?:(text:string)=>void;
}) {
  const tint = tintFor(agentId);
  const lastIsAgent = log.length > 0 && log[log.length - 1].role === 'agent';
  const fresh=hasConn&&!busy&&log.length<=1&&log.every(e=>e.role==='sys');

  return (
    <div className={hidden ? 'transcript hidden' : 'transcript'} ref={logRef} data-idle={!hasConn&&!log.length}
      role="log" aria-label="Direct conversation">
      {!hasConn&&!log.length&&(
        <div className="hero direct-steps">
          <ol aria-label="Direct chat setup">
            <li className={hasProject?'done':''} aria-current={hasProject?undefined:'step'}>
              <span>{hasProject?<Icon d={ICONS.check} size={14}/>:1}</span>{hasProject?'Project selected':'Choose a project'}
            </li>
            <li aria-current={hasProject?'step':undefined}><span>2</span>Connect an agent</li>
            <li><span>3</span>Send a message</li>
          </ol>
        </div>
      )}
      {fresh&&(
        <div className="hero">
          <Glyph name="chat" size={38}/>
          <h2>What should we work on?</h2>
          <p>Your message goes directly to {builtinNames[agentId]||agentId} in this project.</p>
          {onDraft&&<div className="direct-starters" role="group" aria-label="Draft a message">
            {suggestions.map(([glyph,label,prompt])=><button key={glyph} className="deck-btn" title={prompt}
              onClick={()=>onDraft(prompt)}><Glyph name={glyph} size={16}/>{label}</button>)}
          </div>}
        </div>
      )}
      {log.map((e, i) => {
          const last = i === log.length - 1;
          if (e.role === 'you') {
            return (
              <div className="msg you" key={e.id}>
                <div className="bubble">{e.text}<SentFiles names={e.files}/></div>
              </div>
            );
          }
          if (e.role === 'agent') {
            return (
              <div className="msg agent" key={e.id}>
                <span className="avatar" style={{ background: tint }} />
                <div className="bubble agent">
                  <Markdown text={e.text} />
                  {busy && last && <span className="caret" />}
                </div>
              </div>
            );
          }
          return (
            <div className={'event ' + e.role} key={e.id}>
              <span className="etag">{e.role==='sys'?'Session':e.role}</span>
              <span className="etext">{e.text}</span>
            </div>
          );
        })}

      {busy && !lastIsAgent && (
        <div className="msg agent">
          <span className="avatar" style={{ background: tint }} />
          <div className="bubble agent typing" role="status">
            Working
          </div>
        </div>
      )}
    </div>
  );
}

export function Composer({
  files, onFiles, channel, projectId=0,
  value,
  onChange,
  onSend,
  disabled,
  connected,
  hasProject,
  busy,
  taRef,
}: {
  files: File[];
  onFiles: (files: File[]) => void;
  channel: string;
  projectId?:number;
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  disabled: boolean;
  connected: boolean;
  hasProject: boolean;
  busy: boolean;
  taRef: RefObject<HTMLTextAreaElement>;
}) {
  const media=useAttachments(files,onFiles,disabled||busy,channel);
  const cleanup=useNoProse(projectId,value,busy,onChange);
  const voice=useDictation({field:taRef,owner:JSON.stringify([projectId,channel]),disabled:disabled||busy,change:onChange});
  const submit=()=>{if(!voice.active&&!cleanup.previewOnly())onSend()};
  return (
    <div className="composer" {...media.events}>
      {voice.status}
      {cleanup.preview}
      {media.tray('Sent to this agent with your message.')}
      <div className={'composerbox' + (connected ? '' : ' off')}>
        {media.button}
        {voice.button}
        <textarea
          aria-label="Message for this agent"
          ref={taRef}
          rows={1}
          value={value}
          placeholder={
            connected ? 'Describe what to build…' : hasProject ? 'Connect an agent to begin' : 'Add a project to begin'
          }
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button
          className="btn primary send"
          onClick={submit}
          disabled={disabled || busy || voice.active || (!value.trim() && !files.length)}
        >
          <Icon d={ICONS.send} size={14} />
          {busy ? 'Working…' : cleanup.explicit?'Preview only':'Send'}
        </button>
      </div>
      <div className="composerhint">{cleanup.setting} {connected?'Enter to send · Shift+Enter for a new line':'Review your request before sending.'}</div>
    </div>
  );
}
