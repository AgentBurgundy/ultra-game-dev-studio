# Playtest lab

Open **Playtests → Playtest lab** in a project. All four views work without an AI provider. A **Draft** opens a proposed assignment. Review its contents and file scope before submitting.

## Try a local landing

Choose **Try local jump timing**. The action starts six simulation ticks before contact. Compare a 60 ms buffer with 110 ms at 60 Hz. Version B accepts the jump that A drops. Choose **Reset to A** and **Repeat A ×3** to reproduce the miss at tick 94. Save trace A and load it again to rerun the same local simulation. If a state differs the panel reports its tick and both values.

Use **Try one-tick regression** to change the buffer from six ticks to five. **Input window** offers the dropped attempt at 30, 60 and 120 fps. Select one to reset both simulations at that frame cap and compare at tick 90. These caps control how fixed simulation steps are grouped. Playback on the screen uses your device’s refresh rate.

Adjust either slider or use **Reset to A** and **Reset to B**. The selected value applies to the sample on each reset. **Accept for local exercise** stores the displayed change to `jumpBufferMs` for this project’s sample. **Restore and exit** or leaving this tab returns to the last accepted value. The project’s own game stays unchanged.

The example includes deliberately injected audio delay, camera occlusion, a slow frame and a reconnect discrepancy. These readings describe the example only. For your own game, provide observed data from a trusted adapter.

Under **Economy and local multiplayer**, compare the shortcut and detour strategies. The shortcut reaches the required upgrade four units short. **Save trace and failing strategy** exports the actions through the blocked purchase alongside the original trace. Reload the file to reproduce the simulation. A shortfall applies only to that strategy.

## Reconnect a client

Choose **Reconnect exercise**. This local protocol simulation uses a host and two independent client inventories. It opens no network connections. The host broadcasts pickup 17 once. B applies the update and loses its first receipt, then disconnects. On reconnect the host retries the unacknowledged update. By default B counts two pickups while A and the host count one.

Scrub or replay at quarter speed. Compare the first divergent tick with **Ignore already applied pickup IDs** enabled. Clearing **Drop B’s first receipt** removes the retry. Vary one-way latency or time offline and save the scenario as JSON to reproduce it. The comparison excludes snapshots taken while B is offline or an update is still in flight. Testing an actual multiplayer game requires its own instrumented client runs.

**Run two isolated clients** launches the bundled sample in two dedicated browser workers. The host schedules messages on a 60 Hz virtual clock. Changing a setting returns to the in-memory preview. To repeat a saved run, open the scenario file and launch the workers again. Studio loads only the bundled client code.

An opt-in TypeScript game can copy [the host adapter](../ui/src/pickupProtocol.ts) and implement [the worker interface](../ui/src/pickupClient.worker.ts) in its own trusted development build. Pass a factory that creates a fresh local worker for each player. Keep game code and the worker path inside the project.

```ts
import {pickupScenario, runPickupWorkers} from './pickupProtocol.ts';
const scenario = pickupScenario(JSON.parse(savedScenarioText));
const run = await runPickupWorkers(scenario, () =>
  new Worker(new URL('./myPickupClient.worker.ts', import.meta.url), {type: 'module'}));
console.log(run.first);
```

Each worker processes `reset`, `pickup`, `disconnect` and `reconnect` commands through its own inventory code. Return one `PickupReply` with the request’s ordinal and client, the connection state and the resulting coin count. Delivery ordinals increase even on retries. The pickup ID remains the same. The host rejects unexpected replies and stops both workers on completion, cancellation or a five-second response timeout. This adapter supports the shared pickup scenario only.

## Record a route in your game

Copy the [optional JavaScript recorder](../scripts/playtest-recorder.mjs) to a development build. The recorder accepts only named game actions from your allowlist. It has no keyboard or desktop hooks. Use action IDs and stable hashes or short IDs for relevant state. Leave out player names, text, account information and paths.

```js
import {createRecorder, replayInputs} from './playtest-recorder.mjs';

const route = {
  build: 'courier.12', route: 'last-train', checkpoint: 'roof',
  seed: 42, hz: 60, allowedActions: ['jump', 'dash']
};
const trace = createRecorder(route);

// Each fixed step, after processing actions and updating the game
trace.tick('ground', []);
trace.tick('air', ['jump']);
trace.tick('air', []);
trace.signal('audio', 'takeoff', 1, 2);

// Save this JSON string using your development build's export UI.
const saved = trace.json();
const actionsPerTick = replayInputs(saved, route);
```

To repeat the run, reset your game to the specified checkpoint and seed. Feed each row of `actionsPerTick` into your game’s existing action bindings on the corresponding fixed step. Record the resulting states in a fresh recorder for the new build. Import the two JSON files into **A · Baseline** and **B · Retest**.

For a synchronous simulation, the recorder module also exports `replayGame(saved, route, {reset, step})`. Supply a reset callback taking `{seed, checkpoint}` and a step callback taking `(actions, tick)` and returning the resulting state ID. The first divergent step returns `{tick, expected, actual}`. A complete match returns `{ticks, outcome}`.

Studio plays back the reported states and checks for the first differing tick. A different route, checkpoint, seed, simulation rate or action sequence prevents a direct comparison. Matching state IDs establish agreement only for the recorded values. Include the variables needed for the particular regression.

## Preview a change in a trusted game

Copy [the bounded tuning adapter](../ui/src/playTuning.mjs) to your development build. The example assumes the game already exposes a numeric `controller.jumpBufferMs` setting. Bind the setter explicitly in your own code. Pass a trusted declaration into the recorder, then export a diff from **Review tuning** in Studio.

```js
import {tuningSession} from './playTuning.mjs';
const setting = {key: 'jumpBufferMs', unit: 'ms', value: controller.jumpBufferMs,
  min: 0, max: 170, step: 5};
const recorder = createRecorder({...route, settings: [setting]});
const tuning = tuningSession({...route, setting}, {
  read: () => controller.jumpBufferMs,
  write: value => { controller.jumpBufferMs = value; }
});
// On reset after the player selects a diff file
const diff = JSON.parse(diffText);
tuning.previewDiff(diff);
// Only on explicit approval, call tuning.accept(diff).
// On cancel or exit, call tuning.restore() to undo any unapproved preview.
```

The adapter checks the build, route, key, unit, previous value, bounds and step. It refuses to overwrite an external edit. The game owns persistence and is responsible for calling restore on every exit path.

## Data format

Use version 1 JSON, at most 2 MiB. The [reader and complete types](../ui/src/playTrace.ts) describe the limits. Required fields are `version`, `build`, `route`, `checkpoint`, `seed`, `hz`, `actions` and `states`. Actions are ordered pairs of `tick` and `action` in objects. Store one state ID per tick, starting at zero, for up to ten seconds. **Get example JSON** exports an example with all optional sections.

| Optional section | How to record it |
| --- | --- |
| `signals` | For each cue, give its simulation `tick`, actual presentation tick `shown`, cue ID and lane (`input`, `pose`, `audio` or `camera`). Omit lanes you cannot measure. |
| `settings` | Declare the current value, minimum, maximum, step, unit and key of a tunable property. Save a one-property proposal and preview it in a trusted development build. |
| `sweep` | Supply one result per tested frame cap and signed input offset in simulation ticks. Use `direct`, `buffered` or `dropped`. |
| `frames` | In capture order, give the simulation tick and frame time in ms. Optionally include subject visibility, camera cut, normalized screen coordinates and yaw in degrees. Angle steps of at least 30° are highlighted for inspection. |
| `profile` | Use anonymous device and graphics IDs, resolution, warmup ticks and frame budget in ms. Studio computes nearest-rank percentiles after warmup. Compare unmatched timings only if you understand the difference. |
| `economy` | Supply a finite strategy with starting funds, target cost and a list of actions with signed resource changes. An unaffordable purchase describes that strategy only. |
| `clients` | Sample synchronized host and client state IDs after any expected reconciliation delay. Include tick, simulated lag and connection status. Run trusted local clients separately. |

For flat `UGDS_METRICS` output from a smoke check, use suffixes such as `_ms`, `_ticks` and `_px`. Supply an optional sample count as a companion key, for example `jump_ms_samples` for `jump_ms`. Studio keeps missing measurements visible in the next report.

## Mark brief game actions in browser QA

For a web game running under Studio’s browser playtest, dispatch these optional events on the game window immediately **after** drawing the relevant game canvas frame. Emit the first at contact and the second after drawing recovery.

```js
window.dispatchEvent(new Event('studio:contact'));
// On the recovery frame
window.dispatchEvent(new Event('studio:recovery'));
```

The sampler reserves room for two pairs within the 16-frame cap and queues snapshots in draw order. Markers carry no payload. A hidden page, empty canvas, full queue or failed upload can leave gaps. Check the actual frames before drawing conclusions.

## Compare two game recordings blind

Use **Blind comparison** with two recordings of the same task. Keep the model, effort, starting project and production budget matched. Remove identifying details from both videos. The coordinator enters the build IDs and any known time, cost and manual fixes. Unknown cost should stay blank.

Choose **Randomize A / B** before giving the screen to a reviewer. The reviewer plays both clips, records a reason and locks **A**, **B**, **Tie** or **Neither**. The reveal restores the source mapping. The exported decision includes filenames and review notes. Keep it private unless the reviewer agrees to share it. This protocol tests visual preference only. A live player session is needed to judge controls.

**Accessibility** carries selected checks across visits for this project. The game plan supplies initial checks. Reviewer observations apply to the current selection and clear on a run change. They remain separate from automated test results.
