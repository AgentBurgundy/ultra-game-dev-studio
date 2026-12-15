# Contributing to Ultra Studio

A short reproduction, a clearer setup step or a failing test can be a great first contribution. Search [existing issues](https://github.com/AgentBurgundy/ultra-game-dev-studio/issues) before opening a [bug report](https://github.com/AgentBurgundy/ultra-game-dev-studio/issues/new?template=bug_report.yml) or [feature request](https://github.com/AgentBurgundy/ultra-game-dev-studio/issues/new?template=feature_request.yml). For a larger change, share the game development task you're trying to improve so others can help shape the design.

**Found a security issue?** Follow the [private reporting instructions](SECURITY.md) before sharing details in public.

## Try the UI with sample data

Fork the repository, clone your fork and branch from the latest upstream `main`. From the repository root, use Node.js 22.6 or newer and npm.

```sh
npm ci --prefix ui
npm --prefix ui run dev
```

Open [the browser preview](http://localhost:5173/preview.html). The `/preview.html` page uses simulated providers and project data. The root page expects the native desktop host. You can try the tour and work on the UI without signing in to a provider.

## Check your change

| Area | Where to start | What to run |
| --- | --- | --- |
| UI and Director | [React and TypeScript](ui/src) | `node ui/node_modules/typescript/bin/tsc --noEmit -p ui/tsconfig.json` and `node --experimental-strip-types --test harness/director.test.mjs` |
| Prompt recipes | Edit [promptdata.ts](ui/src/promptdata.ts) and regenerate the library with `node --experimental-strip-types scripts/export-prompts.mjs` | `node --experimental-strip-types scripts/check-prompts.mjs` |
| Desktop and providers | [Rust host](src-tauri/src) and [integration tests](src-tauri/tests) | Build the UI first with `npm --prefix ui run build`, then run `cargo test --locked --manifest-path src-tauri/Cargo.toml` |
| Documentation | Preview the rendered Markdown | Check relative links and try any changed commands |

On Windows, install stable Rust, MSVC C++ build tools and WebView2. Run `powershell -ExecutionPolicy Bypass -File harness\run-harness.ps1` for the [full desktop harness](harness/README.md). It uses scripted agents and temporary projects by default. For Linux and macOS, follow the [native build instructions](docs/release.md#local-builds).

Use a disposable game folder for manual testing. Live agents can run commands, modify files and spend provider credits. The experimental scripts in `spikes/` can contact real providers and print raw responses. Skip them for routine testing.

Keep credentials, pairing links, chat histories, personal paths and private assets out of commits and screenshots. Share only the relevant, redacted excerpt of a log.

## Open a pull request

- Keep one change per pull request. Explain what a game creator will notice and link any related issue.
- Add a regression test for a bug when practical. For visual changes, show the result with sample data and check the 960 × 600 layout.
- Review your staged diff. Call out changes to file access, provider permissions, network requests or dependencies. The [project conventions](AGENTS.md) cover agent sessions, generated files and model discovery.
- Target `main`. Report what you ran, what passed and what still needs a live engine or provider. Pull requests run [checks](.github/workflows/ci.yml). Merging to `main` starts the [release workflow](docs/release.md).

External fork workflows wait for maintainer approval. Before running someone else's branch, inspect changes to install scripts, build steps and workflows. Test unfamiliar code in a disposable environment without personal credentials.

During review, describe the behavior you observed, give a concrete example and distinguish blocking concerns from suggestions. Our [community guidelines](CODE_OF_CONDUCT.md) cover feedback, privacy and conduct.
