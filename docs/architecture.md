# Architecture — Ultra Game Dev Studio

## Thesis

The harness is the product. Build a deterministic Rust orchestrator that detects
agents, drives them, owns context, owns task lifecycle, owns verification, and
owns the preview surfaces. Models are interchangeable workers.

## Target engines

Roblox Studio · Unity · three.js — engine-agnostic core with per-engine adapters.

## Design decisions

1. **ACP-first, headless-fallback.** `mcode acp` is native; Claude and Codex use
   `@agentclientprotocol/*` adapters; Gemini uses `--experimental-acp`. Fall back
   to `claude -p`, `codex exec --json`, `mcode exec --stream-json`.
   Detection = PATH probes + packaged-app locations + MSIX + config-dir presence.
   Auth state is inferred from file *presence* or `codex login status` — never by
   reading credentials.

2. **The orchestrator never lets an agent free-run.** Every unit of work is a task
   with an owner, a file-ownership set, a handoff artifact, and a verification gate.
   Parallel agents get disjoint file sets.

3. **Context is compiled, not accumulated.** Per-role prompt = stable prefix
   (role system prompt + project rules + netcode/quality reference) + cache
   breakpoint + variable task text. One session = one model = one effort level.
   Stage transitions write a handoff file and start a clean session.

4. **Model routing is config, not code.** Cheap/mid/top tiers with an escalation
   ladder: start cheap, raise effort first, then advisor, then switch model.
   Prices and model IDs drift, so nothing is compiled in.

5. **Verification is the spine.** Each project defines a `done means` command that
   returns pass/fail in seconds. The studio ships the scaffolding that makes this
   possible: seeded RNG, rules-separate-from-render, headless smoke run, save/load
   jump-to-state.

6. **Previews are first-class.** 3D model viewer, rig view with skeleton overlay and
   animation scrubber, game preview (web build in the embedded browser, or Studio
   playtest via `start_stop_play` + `screen_capture`), code view with diffs.

7. **The bird's-eye view reads a structured model, not screenshots.** A live game
   map — scene/system graph, asset inventory with polycount and rig status,
   netcode authority map, task board — with a ranker that proposes improvements.
   This is a query over the studio's own database, run on the cheap tier.

## Modules

```
src-tauri/src/
  detect/      probe registry: PATH, packaged apps, MSIX, config dirs
  agents/      Adapter trait; acp.rs (JSON-RPC stdio); headless.rs (NDJSON)
  context/     context compiler, cache-friendly prefix builder, token ledger
  orchestrate/ task graph, lifecycle, file-ownership locks, handoffs
  mcp/         MCP client (Roblox Studio) + MCP server (expose studio API)
  engines/     roblox.rs, unity.rs, threejs.rs
  assets/      meshy/tripo/blender adapters, GLB validation, rig gate
  verify/      check runner: build, headless smoke, screenshot diff
  store/       rusqlite schema + migrations
ui/src/
  layout/      dockview shell
  panels/      agents, map, orchestrator, tasks, verify, code
  viewport/    three.js GLB/skeleton/animation viewer
```

## Agent roster

| Role | Tier | Notes |
|---|---|---|
| Orchestrator | top | plans and reviews; never writes game code |
| Gameplay coder | mid | settled implementation |
| Netcode specialist | top | clean session; authority map owner |
| 3D model agent | — | vendor APIs, no LLM needed for generation itself |
| Rigging agent | mid | vendor rig + Blender MCP repair; **human gate** |
| Asset integrator | mid | engine import, budgets |
| Verification / QA | cheap | runs checks, returns conclusions only |
| Scouting subagents | cheapest | return conclusions, never file dumps |
| Reviewer | top | fresh session, read-only tools |

## UI layout

Left rail: detected agents + connection state, projects.
Center: bird's-eye game map. Right: orchestrator chat + task board.
Bottom: verification console and diffs.
Center tabs: **Map · 3D · Rig · Game · Code**.

## Phases

- **P0 — Prove the pipe.** Tauri shell, detection registry, one ACP adapter, one
  headless adapter, streaming into the UI. Plus a GLB-with-skeleton preview spike.
- **P1 — Orchestration core.** Task lifecycle, file locks, context compiler with
  token ledger, check runner, session handoffs.
- **P2 — Roblox.** Studio MCP client, `studio_id` routing, Script Sync bridge,
  Roblox prompt pack (Luau, server authority, remotes validation, R15 import).
- **P3 — Assets.** Meshy/Tripo adapters, GLB validation, 3D + rig preview, human rig gate.
- **P4 — Bird's-eye.** Game map, improvement ranker, cost/quality telemetry.
- **P5 — Ship.** NSIS installer, code signing, updater, winget manifest.

## Open risks

- ACP adapters for Claude and Codex are npm packages → Node runtime dependency.
  Mitigation: bundle a Node runtime, or fall back to headless CLI mode.
- Roblox's documented tool table may lag the live `tools/list`; verify at runtime.
- Rigging quality ceiling is real; keep a human gate.
- Pricing and model IDs drift; keep routing in config.
- Studio-as-MCP-client has no documented config shape yet — don't design around it.
- Anthropic has a policy line about agents remaking specific existing games; this
  shapes how prompt packs are written.
