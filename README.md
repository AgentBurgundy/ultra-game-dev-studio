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

## Status

Phase 0 (spike). See `docs/architecture.md` for the plan and
`docs/research.md` for the verified research the plan is built on.

## Target engines

Roblox Studio · Unity · three.js

## Layout

```
docs/          research + architecture
src-tauri/     Rust: detection, agent adapters, orchestration, MCP, assets
ui/            React + Vite frontend (docking layout, three.js viewport, CodeMirror)
```

## Quick start

> Requires the Rust toolchain, Node 22+, and WebView2 (preinstalled on Windows 11).

```bash
npm --prefix ui install
cargo tauri dev
```
