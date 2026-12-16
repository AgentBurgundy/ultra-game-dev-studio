# AGENTS.md — Ultra Game Dev Studio

Rust harness that detects AI coding agents and orchestrates them for game
development. Target engines: Roblox Studio, Unity, three.js.

## Build

Windows needs the MSVC environment **and** cargo on PATH. Git's GNU `link.exe`
shadows MSVC's, so a bare `cargo build` fails with `link: extra operand`.

```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
cmd /c "call \"C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat\" >nul && cd /d src-tauri && cargo build"
```

UI must be built before the Rust build (`tauri::generate_context!` embeds
`ui/dist`):

```powershell
npm --prefix ui install
npm --prefix ui run build
```

## Test

One runner covers every layer: type check, UI build, app build, `cargo test`,
and a GUI end-to-end pass that drives the real window.

```powershell
powershell -ExecutionPolicy Bypass -File harness\run-harness.ps1
```

Flags: `-SkipBuild`, `-SkipTests`, `-SkipGui`. The GUI layer drives the debug
executable, so do not pass `-SkipBuild` on a cold tree. `harness/README.md`
describes what each layer proves, how the app is isolated from real data and
real agents, and where artifacts land.

## Layout

- `src-tauri/src/detect.rs` — agent probe registry and live probes
- `src-tauri/src/acp.rs` — ACP client (JSON-RPC 2.0 over stdio)
- `ui/src/` — React frontend
- `ui/src/previews.tsx` — stage tabs: Chat, 3D, Rig, Sprite, Shader, Code, Prompts (previews are lazy chunks)
- `ui/src/view3d.tsx` — three.js viewport for the model and rig previews
- `ui/src/spritepreview.tsx`, `codepreview.tsx` — sprite sheet playback, CodeMirror view
- `ui/src/samples.ts`, `spritesample.ts`, `codesample.ts` — the sample assets the previews show
- `ui/src/promptdata.ts`, `promptcheck.ts`, `promptlib.tsx` — prompt recipes, the prompt checks, the Prompt studio
- `ui/src/shaderdata.ts`, `shaderpreview.tsx` — GLSL prefixes mirrored from three.js, the compile check, the lint, the templates, the Shader workbench
- `ui/src/cmtheme.ts` — shared CodeMirror theme and the GLSL mode
- `src-tauri/src/files.rs` — writing generated text into a project folder, with path checks
- `docs/prompts.md` — the prompt pack, generated from `ui/src/promptdata.ts`
- `scripts/export-prompts.mjs` — generates (or verifies) `docs/prompts.md`
- `scripts/check-prompts.mjs` — fails when a recipe's default prompt trips one of the prompt checks

- `spikes/` — throwaway Node probes used to verify protocols
- `docs/research.md` — verified research with sources
- `docs/spike-01-agents.md` — observed protocol behaviour
- `docs/release.md` — release and versioning process
- `scripts/release.ps1` — version sync, release build, packaging, optional tag and publish
- `scripts/cargo.ps1` — shared helper that runs cargo inside the MSVC environment
- `CHANGELOG.md` — user-facing changes per version

## Rules

- Do not hardcode an agent's model list, tool inventory, or version. Read them
  from `session/new`, `tools/list`, and `--version` at runtime.
- Never read or log credential contents. Probe auth by file presence or a cheap
  live call, and report installed / authenticated / drivable as separate states.
- Always set `permissionMode` and `thinkingEffort` explicitly on an ACP session.
  MCode defaults to `bypassPermissions` and M4 defaults to effort `max`.
- Drop `available_commands_update` notifications before they reach worker context.
- Normalize usage field names: `cacheReadTokens` (mcode exec) vs
  `cachedReadTokens` (ACP session/prompt).
- One session, one model, one effort level. Changing model or effort mid-session
  invalidates the prefix cache and forces a full recompute.
- Never spawn a fresh `claude -p` per task. Each process pays a ~49k-token 1-hour
  cache write (~$0.40) before doing any work, and the cache is not reused across
  processes. Reuse one session via ACP, `--resume` or `--continue`.
- Claude Code defaults to `claude-opus-5-5` with a 1M context window. Pin a
  cheaper model for cheap roles instead of inheriting that default.
- Every request the agent sends to the host MUST be answered, or the turn hangs.
  `session/request_permission` is resolved by the host policy (allow / ask / deny);
  any other method gets a `-32601` error rather than silence.
- Advertise only client capabilities we actually implement. We currently send
  `clientCapabilities: {}` because fs/terminal delegation is not built yet.
- Apply session config in this order: model -> thinkingEffort -> contextWindow ->
  permissionMode. Changing the model resets effort and context window to that
  model's defaults, so a later effort setting would otherwise be discarded.
- The shader prefixes in `ui/src/shaderdata.ts` mirror three.js
  `WebGLProgram.js`. When the three.js version changes, re-read that file: a
  prefix that drifts turns into shader errors the preview does not show, or
  errors it invents.
- `docs/prompts.md` is generated. Change `ui/src/promptdata.ts`, then run
  `node --experimental-strip-types scripts/export-prompts.mjs`; the harness
  fails when the two disagree.
- Cost figures are ESTIMATES at published list API prices.
 A model with no entry in
  `src-tauri/pricing.json` is reported as unpriced; never invent a price.

## Lessons

- Inside a PowerShell array literal the comma binds tighter than `+`, so
  `@('call "' + $x + '" >nul')` becomes three elements. Build each
  concatenated line in its own variable first.
- In a TypeScript string literal a Windows path loses its backslashes: `'C:\Projects'`
  is `C:Projects`. Write `C:\\Projects` (or build the path by joining segments). A
  JSX attribute string is different: it keeps backslashes as written.
- Windows PowerShell 5.1 `Get-Content -Raw` reads a BOM-less UTF-8 file as ANSI,
  so a read-replace-`Set-Content` round trip turns `’` into `â€™`. Edit such files
  with the Edit tool or Python instead.
- (add a line here every time an agent repeats a mistake)
