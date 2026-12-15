# Changelog

All notable changes to Ultra Game Dev Studio. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Unreal builds now list every blocked assignment. **Continue build** rechecks native rigging and animation source files and import tools. Integration handles shared imports and playback checks before QA.
- Unreal UI designers can keep a native HUD. **Edit & retry** can also authorize the matching module file for a single attempt when a widget needs a dependency.
- A bare pass from QA, an outdated Unity player or missing capture evidence can no longer verify an update. Studio reports the missing checks in the Director.
- Production checks inspect actual GLB vertices, skin weights and keyframes across the delivery. They flag broken exports, static tracks, unreadable Unity clips and blank sprite sheets.
- The Director recognizes conversational animation requests and schedules an Animator on the existing rig. Studio checks the delivered files and Unity player before sending the update to QA.
- Saved plans with long file lists can resume without replanning. Studio now applies the desktop host’s 1,500-byte limit and identifies the offending step if a list is too long.
- Follow-up requests to polish an existing game reuse the player and rig. Runtime animation work can deliver controller scripts and native tracks. Studio no longer requires a fresh character export for those tasks.
- Stop a specialist directly in Director chat by role, step or job number. The Director checks the job status before reporting a confirmed stop.

### Added

- **No prose** trims conversational filler locally for the Director, specialist assignments and agent chats. Preview a request with `/no-prose`. Your original words stay in chat and control what starts. Long handoffs reserve space for constraints and playtest checks.
- **Add to game** starts the Director from 14 asset recipes. Create from an edited prompt, import a finished file or use a project asset. Specify placement and let integration and playtesting follow automatically.
- All 28 roles receive task-specific checks. Expand **Agent instructions** on assignments to see the brief. Compare QA reports, record player observations and draft the next improvement.
- Inspect silhouettes, materials and game motion with new model and sprite controls. See [100 workflow, prompt and review improvements](docs/studio-quality.md).
- The Director fills game details from design chats, planning answers and builds. Import a project with a read-only Director review or keep it local. Manual edits take priority.
- Concept art now uses one named image per subject. Enlarge any image, request changes to a specific subject or approve the full set for production.
- Animators now get guidance on weight transfer, fluid timing and connected movement. The editable **Weighty gameplay animation** prompt opens in the Director for a full production pass.
- Ollama setup distinguishes connection failures and includes a copyable SSH command for servers listening on localhost.
- Optional cutscene production with six specialists, editable prompts and a timed storyboard viewer in the Director. Prototypes and first builds skip cutscenes by default.

- Follow running specialists from the Director, preview recent files and see when each agent last reported progress. Ask about a specific task in chat or check the Team screen on your phone.

- Connect Grok, Gemini, DeepSeek and a local or network Ollama server to the Director, individual chats and team assignments.

- Model selection uses each session’s advertised choices and skips redundant changes. Studio flags stale selections and reports a rejected model by name.
- Discover installed agents on first launch, check configured connections without a prompt and choose models in **AI providers**.

- Pair an iPhone or Android phone over trusted home Wi-Fi, a temporary Cloudflare tunnel or Tailscale. Chat with the Director, manage a build, handle one-time requests, review concept art and see playtest screenshots.

- Attach images, audio, documents, scripts and GLBs in Director or individual agent chats. Paste screenshots or drop files directly into the message box.
- Pin your own concept art for new builds. The team uses the supplied images and skips the concept generation step.

- Preview tabs in the stage: 3D model, rig, sprite and code. Each shows a
  sample asset built in code and says so, so nothing here pretends to be your
  project. The rig view draws the skeleton over the model and plays a walk
  cycle you can scrub, pause and slow down; the sprite view plays an
  eight-frame sheet scaled without smoothing; the code view is a read-only
  CodeMirror with the studio highlighting.
- Prompt studio tab: 22 prompt recipes for 3D models, rigging, shaders, 2D art
  and code. Each is written for a named tool (Meshy, Tripo, Roblox Studio, an
  image model, or your coding agent) and tagged by engine, because the rules
  differ by tool. Fill the slots, watch the prompt assemble, and read the
  checks: each one quotes the tool's own documentation where a rule comes from
  a vendor, and says "studio rule" where it does not. A prompt can be copied,
  sent to the composer, or saved into the project as markdown. The same
  recipes are exported to `docs/prompts.md`.
- Shader tab: a live GLSL workbench. Edit the fragment and vertex shaders, read
  the compiler's errors against the editor's own line numbers, and watch the
  result on a sphere, a cube, a plane or the sample character. The compile check
  mirrors what three.js puts in front of a `ShaderMaterial`, so its verdict
  matches the renderer, and the shader on screen is always the last one that
  compiled. Four templates (toon ramp, dissolve, hologram, wind sway), uniform
  sliders, a lint for three.js and portability pitfalls, and a save of both
  stages into the project as `.glsl` files.
- Prompts and shaders can be saved into the active project folder. The path is
  checked in Rust: nothing outside the project, no traversal, a fixed list of
  file types, a size cap, and an existing file is never replaced unless you say
  so.
- three.js and CodeMirror are now dependencies of the UI.

### Fixed

- Removed runtime and inactivity limits on agent tasks and chat. Use **Stop** to end a task.
- For Rigger tasks interrupted by an earlier Studio version, **Verify rigs and continue** resumes from saved work.
- Team models keeps the model choices reported by a provider even if an assignment is interrupted.

- No console windows. Every child process the app starts (the `--version`
  call for each detected agent, the live probes, and the agent session
  itself) is now created without a console window, so launching the app no
  longer flashes three black `cmd` windows.
- The disconnected state says what is actually missing: the top bar and the
  stage show "no project" and the composer asks for a project when none is
  selected, instead of everything reading "disconnected".


## [0.2.0] - 2026-12-13

### Added

- New project dialog: a name, a folder with a native folder picker, an option
  to create the folder when it is missing, and problems explained next to the
  field that has them instead of a silent failure.
- Usage and cost now live behind one small button in the top bar. It shows the
  estimated spend of the active project, the models connected to the session,
  and a cost list per project that also switches project.

### Changed

- The right-hand usage panel is gone: the window is projects, agents and the
  conversation.
- A project folder that does not exist is refused with a clear message unless
  "create the folder" is ticked, and a folder already used by another project
  is rejected.

## [0.1.0] - 2026-12-13

First working build. Not yet published as a GitHub release.

### Added

- Agent detection for MiniMax Code, Codex CLI and Claude Code: install state,
  version, auth state and ACP entry point, plus a live probe for drivability.
- ACP client over stdio: initialize, session/new, session/prompt with streaming
  chunks, session/set_config_option, and permission requests answered by the
  host policy (auto-allow, ask, auto-deny).
- Projects in a local SQLite file, with a per-project usage ledger and estimated
  cost at published list prices. A model with no verified price is reported as
  unpriced rather than guessed.
- Desktop UI: projects and agents panels, session controls for model, effort,
  context window, agent permission mode and host policy, a transcript with
  markdown rendering, permission cards, and a usage and cost panel.
- Test harness: a scriptable fake ACP agent, headless protocol tests, command
  surface guards, and a GUI end-to-end driver that runs the real window.
- Release tooling: `scripts/release.ps1`, `docs/release.md` and CI workflows.
