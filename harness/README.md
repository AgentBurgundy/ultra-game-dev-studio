# Test harness

The default runner uses fake agents and skips tests that launch installed game
engines. No test code runs inside the app.

## Run everything

    powershell -ExecutionPolicy Bypass -File harness\run-harness.ps1

Flags: -SkipBuild (reuse the current bundle and executable), -SkipTests,
-SkipGui. The script prints one line per layer and exits non-zero if any
layer failed.

## What each layer covers

| Layer | Runs | Proves |
| --- | --- | --- |
| ui: type check | tsc --noEmit | the UI compiles |
| ui: build | vite build | the bundle the executable embeds is current |
| app: build | cargo build | the desktop app links |
| ui: Director checks | node --experimental-strip-types --test harness/director.test.mjs | design conversations, draft persistence, live assignment edits, engine modes, Unreal build rules and playtest evidence |
| rust: tests | cargo test | unit tests including editor ownership and cancellation, headless ACP end-to-end tests, command surface guards |
| docs: prompt pack | node --experimental-strip-types scripts/export-prompts.mjs --check | docs/prompts.md still matches the recipes the app ships |
| docs: prompt checks | node --experimental-strip-types scripts/check-prompts.mjs | every recipe's default prompt passes the prompt checks the app shows |
| gui: end to end | harness/gui-e2e.mjs | the real window works: version label, agent card layout, the new-project dialog (validation, folder picker, creating a missing folder, Escape), connect, host policy switch, prompt, permission request, streamed reply, the usage popover with connected models and cost per project, the preview tabs (model, rig, sprite, code), the shader workbench (compile, template and mesh switch, a broken shader reported against the editor line, a save into the project), the prompt studio (recipes, slots, checks, filters, save, replace, use in chat), mid-session config change, clear transcript, reconnect, disconnect |


The desktop pass also checks a new game with no name or folder, a draft reopened after switching games, a change of direction after brainstorming, and editing and cancelling a running team build. It uses scripted provider replies to verify what Studio sends and when it starts work.

Workspace checks cover the compact 960 × 600 layout, sidebar and inspector controls, Ctrl+K navigation, Ctrl+F conversation search, project ranking and pinning. The blocked assignment fixture checks keyboard focus and pointer access to the module permission, then confirms that only the approved retry gets the extra file.

The desktop pass checks that the first chat leaves Game details closed, opens secondary pages through their sidebar groups, and checks the Studio options menu. At 960 × 600 it opens Autopilot with a blank prompt, types a game idea, and selects **Try starter game**. It checks the empty connection form, plays to the first gate, pauses, and returns to the unsent idea. Probes stay disabled, so this pass never connects to the worker or starts an unattended run.

The first-launch tour checks cover the sample pitch, 3D rig, comparison slider, color grade, minimum window layout and provider setup. The desktop pass replays the tour with F1 from an existing project and verifies that an edited sample lands in a new, unsent Director draft. It also exercises focus view, specialist search, camera presets, quarter-speed inspection and the Direct chat starters.

The revision test discusses a walk cycle, sends *I want a revision*, and checks that the Animator gets the earlier feedback while independent work keeps running. Scheduler tests reopen the Rigger and Animator together in paused and completed plans and verify that the revised handoffs and checks reach integration and playtesting.

Build readiness tests restore a paused plan with progress text joined to blocked reports. They check that reopening the plan starts no jobs, missing Unreal output prevents QA, and a successful retry gives the verified package path to the Playtester. The fixtures simulate engine files and packaging.

## Director actions

The desktop test uses scripted responses from an isolated provider. It sends two amendments while the planner waits for permission, then checks the first Animator and Sound designer prompts. It also checks that an inspection stays in the same conversation, a confirmed revision leaves unrelated work running, and stopping the team preserves the edited file. The Node tests cover invalid actions, stale turns and plan IDs, updated job links and the phone confirmation flow. These tests exercise delivery and execution. They do not measure how reliably a live provider chooses the right action.

The MCP fixture discovers Studio tools, reads project evidence, opens a requested page and replies in the same turn. The text fallback fixture returns a malformed action and checks that one correction is enough. The Unity recovery fixture preserves completed work while retrying blocked Gameplay after setup. It also covers cancellation.

To run the desktop pass against a specific local executable, set `UGDS_EXE` to its absolute path and `UGDS_EXPECT_LOCAL_REVISION` to the value of `ULTRA_LOCAL_REVISION` used when compiling it, then run `node harness/gui-e2e.mjs`. Leave both unset when testing a numbered build.

## Unity playback in Studio

After building the desktop UI, run these checks with Chrome or Edge installed.

    node harness/unity-window.mjs
    node harness/unity-play.mjs

The window test simulates the desktop player commands. The second test passes WebGL frames through the actual sandbox bridge, drives keyboard input, and compares pixels while editing effects in both labs. It uses a synthetic WebGL scene by default. To test an actual uncompressed Unity Web export under `Builds/Web`, set `UGDS_TEST_UNITY_WEB_ROOT` to a disposable project root in both shells, start the ignored Rust test `play::unity_web::tests::temporary_web_player`, then run the second command while it serves the game. Only use a disposable copy. The fixture writes a temporary preview address in that directory. Keep it private.

## Cloud & Teams

The desktop pass asks Director to inspect a local team and open the planner with an editable goal through MCP. It also adds the offline checkpoint example, claims the two independent assignments and opens the batch preview. Neither operation should start a specialist. Rust fixtures cover private repository access, isolated branch creation, stale saves and commit ID validation.

Run the browser pass separately with Chrome or Edge installed. Set `CHROME_PATH` if the browser is outside the standard locations.

    node harness/cloud-teams.mjs
    node harness/aws-teams.mjs

The AWS pass pairs two disposable profiles using the signing client and Lambda handler with in-memory storage. It checks **Start a team**, **Copy invite link**, clipboard **Join team**, manual fallback, paste and native invitation review, and **Reconnect**. It simulates clipboard and native link delivery without registering a handler or touching your clipboard.

The pass also verifies the paid access gate, expiry, machine availability, routing, explicit local worker launches, handoffs, revocation and rejected invite reuse. The default runner runs the service and CloudFormation template tests without AWS credentials. Run `node scripts/check-public-cloud.mjs` before publishing source.

The GitHub pass simulates two checkouts with separate claims. It checks publishing and joining, parallel workers, handoff review on the second checkout, a missing source commit and a successful retry. Both GitHub and AI providers are simulated. Screenshots and a report are saved under `harness/artifacts/teams-*`.

## Optional adapter and project checks

Pass a built Studio executable and the installed Codex ACP entry script to the offline compatibility check. The adapter runs against a temporary app-server fixture. It checks the temporary thread flag and the Studio MCP configuration without sending a prompt.

    node harness/codex-history.mjs <Studio-executable> <codex-acp/dist/index.js>

The following checks run in Developer PowerShell with Cargo on PATH. The first uses the installed Unity editor to repair a temporary Assets-only project twice and verifies the original script. The second uses signed-in GitHub CLI and Git to clone a public example into a temporary directory, verify its origin and reject a duplicate clone.

    cargo test --manifest-path src-tauri/Cargo.toml --lib -- --ignored live_disposable_setup_from_assets_only
    cargo test --manifest-path src-tauri/Cargo.toml --lib -- --ignored live_clone_and_verify

## Game pieces and live previews

The GUI pass compiles the shader presets, keeps a broken draft across navigation, saves a shader and a post-processing look, and checks rendered pixels and the comparison slider. It tests an image preview and verifies that the image, filename, unrelated piece and Director history stay out of the relevant AI requests. A fake provider proposes a parameter adjustment for preview. The harness saves it as a new version, sends one scoped specialist task and compares the exported JSON with that exact version. The provider simulates the report. This does not verify an engine-specific implementation.

## Test lab

The desktop harness uses two isolated specialist processes and two generated GLB fixtures. It compares their prompts, working directories and rendered pixels. It records a score, notes and a winner, reopens the comparison and checks that the only project change is an explicit import. A second comparison rigs that import, checks both input copies and exercises synchronized playback. The animation test rejects an unrigged mesh before starting agents and checks quarter-speed playback on a rigged pair. The local file comparison checks wireframe mode without another provider turn. The fixture provider supplies the files. This verifies the comparison workflow without measuring model quality or paying for inference.

## Free animation checks

The normal run searches the bundled catalog without downloading packs. It also simulates sending a selected clip to the Animator, integration engineer and QA. To preview a real clip, switch clips, save a pack with its license and verify reuse through the Director, run this in PowerShell.

    $env:UGDS_LIVE_MOTION = '1'
    powershell -ExecutionPolicy Bypass -File harness\run-harness.ps1
    Remove-Item Env:UGDS_LIVE_MOTION

To fetch and verify every catalog pack in temporary projects, run the following in Developer PowerShell with Cargo on PATH. Both live checks need system curl and access to raw.githubusercontent.com.

    cargo test --manifest-path src-tauri/Cargo.toml --lib motion_ -- --include-ignored

## Optional live engine checks

After the default harness finishes, run these from the repository root in
Developer PowerShell for Visual Studio with Cargo on PATH. Set the Unity
version to an installed Hub editor with the bundled Test Framework. Omit
test names for engines you don't have. Keep at least one name in the command
to avoid running unrelated ignored tests.

    $env:ULTRA_UNITY_TEST_VERSION = '6000.0.84f1'
    cargo test --manifest-path src-tauri/Cargo.toml --lib -- --ignored --nocapture live_editor_lifecycle live_offscreen_frame disposable_unity_batch local_studio_smoke --test-threads=2

Each check creates a temporary project. The UE 5.9 checks verify that two
writers reuse one editor, wait for the 90-second idle shutdown, and capture a
nonblank frame using a template map and a graphics device. Unity runs an
EditMode test and advances a frame in PlayMode with the null graphics device.
On Windows, add `disposable_unity_replay` to build and run a temporary Unity
Development player in batch mode. This checks three fresh offscreen frames,
the typed replay receipt and the exported player's identity. Roblox Studio may display a
window while loading the local place. The test requires both a unique load
confirmation and a clean exit. It does not publish anything.

## Pieces

- fake-agent.mjs: a scriptable ACP agent. It reads a JSON config file
  (--config) so parallel tests never fight over environment variables, logs
  every message it sends and receives, and can be told to request
  permissions, emit stdout noise, crash, hang, reject config values or
  answer with a different usage spelling.
- ../src-tauri/tests/acp_e2e.rs: drives the ACP core against the fake agent
  with no window and no Tauri runtime.
- ../src-tauri/tests/command_surface.rs: static guards. Every command that
  is defined is registered, every command the UI invokes exists, every event
  the UI listens for is emitted, and the fake agent still parses.
- gui-e2e.mjs: launches the built executable, attaches to its WebView2
  window over the Chrome DevTools Protocol, and drives it with real mouse
  and keyboard events.

## Isolation

The GUI layer starts the app with:

- UGDS_DATA_DIR pointing at an artifacts-local folder, so the real project
  store is never touched;
- UGDS_AGENT_CMD pointing at the fake agent, so no real agent CLI, account
  or network is involved;
- UGDS_DISABLE_PROBE=1, so the automatic drivability probes never call a
  real agent CLI;
- UGDS_WEBVIEW_DATA_DIR pointing the app's WebView2 profile at an
  artifacts-local folder. WebView2 refuses a second environment on one profile
  when the browser arguments differ, so this is what lets a run start while
  the app is already open;
- WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS opening a DevTools port on
  localhost for the duration of the run.

## Artifacts

Each GUI run writes harness/artifacts/<timestamp>/ with screenshots
(01-agents ... 14-prompt-studio, plus 99-failure when something breaks),
agent.log, report.json, app-output.log on failure, and the isolated data/
and project/ folders. The folder is git-ignored.

## Requirements

Node 22.6 or newer (the prompt pack exporter strips TypeScript types), the Rust toolchain, the MSVC build tools (the runner finds
vcvars64.bat through vswhere), the WebView2 runtime, and npm install already
run in ui/.

## Release

`scripts/release.ps1` cuts a release: it syncs the version, runs this harness
as the gate, builds the release executable, smoke-tests that executable with
the same GUI scenario, and packages it under `dist/`. It commits, tags and
pushes nothing unless asked. See `docs/release.md`.

The GUI layer honours `UGDS_EXE`, so the scenario can run against any
executable, debug or release.

## Running one layer by hand

    npm --prefix ui run build
    cmd /c "call \"C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat\" >nul && cargo test --manifest-path src-tauri\Cargo.toml"
    node harness\gui-e2e.mjs
    $env:UGDS_EXE = 'src-tauri\target\release\ultra-game-dev-studio.exe'; node harness\gui-e2e.mjs
