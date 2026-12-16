import type { GameBuild } from './autopilotClient';
import { useDialog } from './AutopilotShared';
import { CopyText } from './CopyText';
import { Icon, ICONS } from './kit';
import './creation-source.css';

export function CreationSource({ build, close }: { build: GameBuild; close: () => void }) {
  const dialog = useDialog();
  const program = build.program == null ? null : JSON.stringify(build.program, null, 2);
  const plan = build.plan;

  return <dialog ref={dialog} className="ap-details ap-source" aria-labelledby="ap-source-title"
    onCancel={event => {
      event.stopPropagation();
      event.preventDefault();
      close();
    }}>
    <header className="ap-toolbar">
      <h2 id="ap-source-title">Game source</h2>
      <CopyText value={program ?? build.code} label={program == null ? 'Copy code' : 'Copy JSON'} />
      <button type="button" className="ap-button ap-quiet" aria-label="Close source" onClick={close}>
        <Icon d={ICONS.x} size={19} />
      </button>
    </header>
    <div className="ap-scroll" tabIndex={0}>
      <section>
        <h3>Prompt</h3>
        <p className="ap-source-prompt">{build.prompt}</p>
      </section>
      {plan && <section>
        <h3>Liquid’s design</h3>
        <p>Liquid picked the game type and cast. Studio built the rules and code from them.</p>
        <dl className="ap-source-plan">
          <dt>Type</dt><dd>{plan.genre}</dd>
          <dt>You play</dt><dd>{plan.heroColor} {plan.hero}</dd>
          <dt>Goal</dt><dd>{plan.goodColor} {plan.good}</dd>
          <dt>Danger</dt><dd>{plan.badColor} {plan.bad}</dd>
          <dt>Feel</dt><dd>{plan.difficulty}, {plan.length}, {plan.theme}</dd>
        </dl>
      </section>}
      <section>
        {plan ? <details>
          <summary>Game rules · JSON</summary>
          <pre><code>{program}</code></pre>
        </details> : <>
          <h3>{program == null ? 'Gameplay JavaScript' : 'Game rules · JSON'}</h3>
          <p>{program == null ? 'The model wrote this code.' : 'Liquid wrote these rules. Studio compiled them into JavaScript.'}
            {' '}Studio supplies the player and built-in 3D assets.</p>
          <pre><code>{program ?? build.code}</code></pre>
        </>}
        {program != null && <details>
          <summary>Compiled JavaScript</summary>
          <CopyText value={build.code} label="Copy code" />
          <pre><code>{build.code}</code></pre>
        </details>}
      </section>
    </div>
  </dialog>;
}
