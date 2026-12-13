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

## Layout

- `src-tauri/src/detect.rs` — agent probe registry and live probes
- `src-tauri/src/acp.rs` — ACP client (JSON-RPC 2.0 over stdio)
- `ui/src/` — React frontend
- `spikes/` — throwaway Node probes used to verify protocols
- `docs/research.md` — verified research with sources
- `docs/spike-01-agents.md` — observed protocol behaviour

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

## Lessons

- (add a line here every time an agent repeats a mistake)
