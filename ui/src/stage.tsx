import {SentFiles,useAttachments} from './AttachmentTray';
import {useNoProse} from './NoProsePreview';
import {useDictation} from './Dictation';
import type { RefObject } from 'react';
import { Markdown } from './markdown';
import { ICONS, Icon, tintFor } from './kit';
import type { ConnectInfo, LogEntry } from './types';

export function StageHead({
  conn,
  hasProject,
  status,
  canClear,
  onClear,
  onDisconnect,
}: {
  conn: ConnectInfo | null;
  hasProject: boolean;
  status: string;
  canClear: boolean;
  onClear: () => void;
  onDisconnect: () => void;
}) {
  return (
    <div className="stagehead">
      <div className="stageinfo">
        {conn ? (
          <>
            <span className="chip ok tintchip">{conn.agent}</span>
            <span className="sid">session {conn.session_id.slice(0, 8)}</span>
          </>
        ) : (
          <span className="stagehint">{hasProject ? status : 'No project selected'}</span>
        )}
      </div>
      <div className="stageactions">
        {conn && (
          <button className="btn subtle" onClick={onDisconnect}>
            <Icon d={ICONS.power} size={13} />
            Disconnect
          </button>
        )}
        <button
          className="iconbtn"
          onClick={onClear}
          disabled={!canClear}
          title="Clear transcript"
        >
          <Icon d={ICONS.trash} size={14} />
        </button>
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
}: {
  log: LogEntry[];
  busy: boolean;
  agentId: string;
  hasProject: boolean;
  hasConn: boolean;
  logRef: RefObject<HTMLDivElement>;
  hidden?: boolean;
}) {
  const tint = tintFor(agentId);
  const lastIsAgent = log.length > 0 && log[log.length - 1].role === 'agent';

  return (
    <div className={hidden ? 'transcript hidden' : 'transcript'} ref={logRef}>
      {log.length === 0 ? (
        <div className="hero">
          <div className="heromark">
            <Icon d={ICONS.spark} size={26} />
          </div>
          <h2>Build something</h2>
          <p>Pick a project, connect an agent, then describe what you want built.</p>
          <ol className="steps">
            <li className={hasProject ? 'done' : 'todo'}>
              {hasProject ? <Icon d={ICONS.check} size={13} /> : <span className="ring" />}
              Choose or create a project
            </li>
            <li className={hasConn ? 'done' : 'todo'}>
              {hasConn ? <Icon d={ICONS.check} size={13} /> : <span className="ring" />}
              Connect an agent
            </li>
            <li className={log.length ? 'done' : 'todo'}>
              {log.length ? <Icon d={ICONS.check} size={13} /> : <span className="ring" />}
              Send a prompt
            </li>
          </ol>
        </div>
      ) : (
        log.map((e, i) => {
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
              <span className="etag">{e.role}</span>
              <span className="etext">{e.text}</span>
            </div>
          );
        })
      )}

      {busy && !lastIsAgent && (
        <div className="msg agent">
          <span className="avatar" style={{ background: tint }} />
          <div className="bubble agent typing">
            <i />
            <i />
            <i />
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
      <div className="composerhint">{cleanup.setting} Enter to send · Shift+Enter for a new line</div>
    </div>
  );
}
