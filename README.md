# Ultra Game Dev Studio

A Rust desktop harness for AI game development. It detects locally installed AI
coding agents (Claude Code, Codex, MiniMax Code), connects to them, and drives
them as workers under an orchestrator that owns context, task lifecycle,
verification, and preview.

The thesis: **the harness is the product.** A cited audit of Claude Code puts
~98.4% of its codebase in deterministic harness (permission gates, context
pipelines, tool routing, failure recovery) and ~1.6% in model-facing decision
logic. This project is that harness, purpose-built for games, with models as
interchangeable workers.

## Download and update

[Download Studio for Windows x64](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-Latest.exe)
and save it in a writable folder. The portable app needs WebView2 and an
installed agent for production work. Open **Updates** in the top bar to check
GitHub and choose **Update & restart**. Finish active work and save edits first.
Studio checks automatically on startup and every six hours.

Each successful push to `main` publishes a tested Windows build.
See [Release and recovery](docs/release.md) for versioning and rollback.

## Target engines

Roblox Studio · Unity · three.js

## Layout

```
docs/          research + architecture
src-tauri/     Rust: detection, agent adapters, orchestration, MCP, assets
ui/            React + Vite frontend (docking layout, three.js viewport, CodeMirror)
```

## Start with the Director

The app opens in **Director**. Pick an installed provider and describe your game.
Discussion uses a dedicated chat session. Build requests start a project plan. You can brainstorm before
creating a project. Create a project to carry that concept and its saved
details into a game folder. Chat history (the last 40 messages) and details
are stored locally in the app. Sending a message shares context with the selected
provider. Changing providers starts a new session with an excerpt of the conversation.

- **Game details** saves changes automatically and supplies context to the
  Director and new specialist assignments. Review proposed edits in the chat
  before applying them. The game title is separate from the folder name.
- Say **Build a playable prototype** to start production. **Plan only** leaves
  the outline in chat. **Continue the build** resumes unfinished steps, including
  matching work from older plans. Only an explicit request starts work on disk.
- The Director uses the selected provider for each assignment. Each turn can
  incur usage. Project budgets, provider permissions and file conflicts still
  apply. Writers run sequentially in the game folder. **Stop team** stops the
  current task and prevents subsequent launches. Closing Studio interrupts work.
- For a new visual game, Studio checks for image-generated reference sheets in
  `Art/References` before proceeding. Image generation requires a capable
  provider. Model and sprite steps must return project files. Open **Assets**
  in the Director sidebar to inspect sheets, embedded GLBs and shader sources.
- **Play latest** opens a local browser game or Windows build. Hover to inspect
  the target and launch only games you trust. The folder icon opens the project.
  Automatic QA checks for a game entry and passes the folder and files to the
  Playtester. For browser games the QA preview captures the game canvas every
  20 seconds up to 16 frames. The Playtester must open that URL in a compatible
  browser. Other engines rely on agent captures. **Playtests** shows images in
  `Playtests/Captures` or `Screenshots`. The manual Play button does not record.
- **Create artwork** opens a Brand artist assignment. The provider needs
  image generation or local drawing tools to produce files. The app checks
  `Branding/cover.png` and `Branding/icon.png` in the project and prefers newer
  numbered variants such as `cover-2.png`. Apply any isolated changes before
  using the results. **Choose project images** lets you select existing art.
- The header shows provider installation and account status. Open it to refresh.
  An unsupported status check returns unknown. Opening a chat is optional.
- The trash icon removes a project from Studio. **Clear all** removes the listed
  projects, including their local task and usage histories. Both require a
  confirmation and leave game files on disk.

## Quick start

> Requires the Rust toolchain, Node 22+, and WebView2 (preinstalled on Windows 11).

```bash
npm --prefix ui install
cargo tauri dev
```
