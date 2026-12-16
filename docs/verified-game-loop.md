# From a player goal to a verified build

## First milestone

Use the first tow in Steal a Repo as the reference scenario. The proposed target is for a new player to get a first payout in 90 seconds. Establish a baseline before treating that target as realistic. Measure actual players separately from scripted runs.

1. The developer picks a project, a playable starting point and a goal. The Director proposes one scenario, the metric, a control build and suspected causes.
2. Capture spawn, job acceptance, entering the truck, first hook, yard arrival, payout, reversals and resets. Keep the seed, device settings, route, build revision and checkpoint with each run.
3. Have three specialists inspect the same evidence. Give them separate questions about navigation, interaction and regression risk. The Director reconciles disagreement into one change to test. Require approval before edits.
4. Give writers isolated worktrees. Serialize changes to shared scenes, saves, remotes and project settings. One integrator owns the engine session. Reject patches outside the reviewed scope.
5. Replay the same route before and after. Check that the payout occurs exactly once, the car releases, the next job can start, and a second player cannot collect the same payout. Record frame times and engine errors. Report missing observations as untested.
6. Show a synchronized replay, timing breakdown, changed files and rollback action. Ask the developer to judge feel. Save the decision and the reason alongside the build.

## Build order and acceptance

| Order | Deliverable | Exit criterion |
| --- | --- | --- |
| 1 | Provider health | Each selected provider streams its own unique reply in overlapping live turns. A failed session can be retried independently. |
| 2 | Repeatable engine run | One three.js fixture launches from a clean checkout, repeats a seeded input sequence and produces machine-readable results. A deliberate regression fails the check. |
| 3 | Roblox integration | The user chooses a place. One Studio connection verifies its ID, captures the first-tow scenario and releases play mode on failure. No implicit sync or publish. |
| 4 | Director and isolated edits | A proposed plan declares dependencies, ownership, a budget and acceptance checks. A conflict blocks integration. Rejecting a change preserves the original working tree. |
| 5 | Project map and real previews | Select a game system to see owned files, assets, related tests, open issues and the last passing build. Open a real asset with its scale, skeleton, animations and budget. |
| 6 | Unity runner | Reuse the same scenario and evidence format with Unity-specific EditMode and PlayMode checks. Preserve asset GUIDs and scene ownership. |

Keep the verification contract engine-independent. Store build ID, scenario ID, seed, checkpoint, inputs, observed events, assertions, timings, screenshots and environment. Keep observations separate from model opinions. A missing runner must never yield a passing result.

## Cost and control

Start with one specialist for routine work. Use parallel reviews when the questions are independent. Pass compact evidence and relevant paths to each worker. Keep exact tool logs locally, with secrets excluded. Record elapsed time, tokens, unpriced usage, retries and accepted changes per provider. Stop on a budget limit, repeated identical failures or an unresolved ownership conflict.

## Using the preview

1. Select **Import game**, choose the game's root and scan it. The studio stores the path and opens the project in place. You can browse locally, prepare an audit with an installed agent, or select a trusted Windows ACP executable. The custom agent must speak ACP on stdio either directly or with the single argument `acp`. Canceling the executable picker keeps the local project. Manage the saved adapter in **Game map**.
2. Review the onboarding brief before sending it. The scan is local. The agent receives the prompt and may read project files once started. A read-only instruction and approval requests do not restrict the operating system permissions of a provider. The file inventory omits hidden and generated paths. Reference links are estimates based on source text.
3. The top-right menu reports chat connections, including the separate Director session. The direct provider count covers MiniMax, Claude and Codex. **Connect all three** opens installed built-in sessions without sending a task. Reconnect on open is off by default and applies per project. A custom executable must be connected separately. **Team review** sends three prompts to the live direct sessions. Check replies to verify model access.
4. **Command deck** starts up to four concurrent specialist tasks. Review Director plans, select providers for independent steps and inspect handoffs. Prerequisites in the plan must finish before dependent launches, with isolated patches applied first. A provider suggestion uses recent task completion, failures, cost and workload. The project spend limit is checked against recorded usage at launch. In-flight jobs can exceed it.
5. For an isolated task, select a clean Git root with an initial commit. The worktree is a sibling folder. The studio checks for overlapping declared scopes, allows small scoped source patches to be applied after review and supports reversing the same patch against an unchanged base. The original review tree must still be present and unchanged. Keep or remove worktrees manually after review. Review binary assets in the worktree. Never treat these worktrees as security sandboxes.
6. **Playtests** lists available checks, runs an individual check on demand, and compares the prior run for the same check and seed. Replay accepts a pair of local videos. The Playtester can also run native checks before its agent session starts.

## Native playtests

Choose **Automatic**, **Headless only** or **Manual** in the engine section of **Playtests**. Only use trusted projects. Automatic checks execute local project code in the original checkout and skip isolated worktrees. Manual skips automatic checks. Headless only disables graphics, live connections and interactive editors. Stopping the assignment also stops a pending automatic check. The mode governs Studio's launches and instructions to agents. It does not sandbox a provider's operating system access.

| Engine | Automatic checks | What counts as evidence |
| --- | --- | --- |
| Unreal | Run the Project suite without graphics. For a visual QA request, also render the default map offscreen. | A complete nonempty passing automation report and a separately validated startup image. [Unreal setup and limitations](world-workshop.md#unreal-editor-connection) |
| Unity and Unity Web | Use the matching Hub editor to run EditMode and PlayMode in batch mode without graphics. Skip a locked project. Automatic can also replay a [Studio development player](guide.md#unity-projects) offscreen. | Each suite needs a complete passing NUnit report and at least one passed test. Background replay requires a matching saved export, an ordered action and retry receipt, and at least two distinct game frames. |
| Roblox | Build a local place from `default.project.json` with Rojo, or copy the sole local `.rbxl` or `.rbxlx`. When installed, Studio opens the temporary place in Edit mode, runs a fixed inspection and quits. A window may appear. | Rojo checks packaging. The inspection verifies a local place and Workspace. It does not publish, sync or play the game. Headless only uses Rojo. Live Studio MCP actions still require a selected Studio ID. |

An engine check, a startup frame and an interactive gameplay run answer different questions. See the task report for skipped checks or failures. A screenshot alone cannot establish input response or a successful retry.

## Three.js demonstration

Import the repo's `ui/fixtures/relay` folder after installing the UI dependencies. Run **Seeded smoke** at seed 42 twice. The same simulation used by the browser game should collect six gates, enter the first at frame 74 and finish on frame 510. To play it manually, start the UI dev server and open `/fixtures/relay/` on the displayed local address. Steer with the arrow keys and restart with R.

A project smoke test is a root-level `ugds.smoke.mjs` script executed by Node. Read `UGDS_SEED` from the environment, fail assertions with a nonzero exit, and print a line such as `UGDS_METRICS {"gates":6}`. A clean exit without a valid numeric measurement is a failed smoke test. The harness repeats the fixture and injects a missed input to prove the check detects it.

## Live verification

The normal Rust test suite uses simulated providers. The ignored live_parallel_turns test in src-tauri/tests/parallel.rs runs against installed providers from a temporary empty project, denies ACP permission requests and sends one short prompt per connected provider. It can consume credits. It requires a Windows session with working provider profiles and network access. A successful handshake alone does not pass this test.
