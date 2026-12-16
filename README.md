<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/ultra-studio.png">
    <img src="docs/brand/ultra-studio.gif" width="100%" alt="Ultra Studio — a courier races the sunset across a neon skyline">
  </picture>
</p>

<h2 align="center">Pitch a game. Direct the crew. Play the build.</h2>

<p align="center">
  Ultra Studio brings AI artists, programmers and playtesters into your game project.<br>
  Work in <strong>Unreal Engine</strong>, <strong>Unity</strong>, <strong>Roblox Studio</strong> or <strong>three.js</strong>.
</p>

<p align="center">
  <a href="https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-Latest.exe"><img src="docs/brand/download.svg" alt="Download for Windows x64" width="244"></a>
  <a href="https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-macOS-universal.dmg"><img src="docs/brand/mac.svg" alt="Download for macOS, Apple silicon or Intel" width="244"></a>
  <a href="https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-Linux-x64.deb"><img src="docs/brand/linux.svg" alt="Download for Linux x64, Debian package" width="244"></a>
  <br>
  <a href="https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest">All downloads</a> ·
  <a href="https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-Linux-x64.tar.gz">Linux tar.gz</a> ·
  <a href="docs/release.md">Requirements and verification</a>
</p>

<p align="center">
  <a href="#your-first-game">Quick start</a> ·
  <a href="docs/guide.md">Studio guide</a> ·
  <a href="docs/prompts.md">Prompt library</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="SECURITY.md">Security</a>
</p>

## Your first game

> A courier is racing the last train across the rooftops. What if the player could flip gravity and run along the walls? Help me design one great minute of play.

1. **Try the Studio tour.** Press <kbd>F1</kbd> to pick the courier’s move, inspect a walk cycle and try a color grade. Watch the sample build plan change with your choices. The tour runs locally without sending an AI prompt.
2. **Connect one provider.** Open **AI providers** and choose **Use for Director**. [Setup instructions](docs/guide.md#connect-your-ai) cover Codex, Claude Code, MiniMax, Grok, Gemini, DeepSeek and Ollama.
3. **Start a conversation.** Choose **New game** and try the pitch above, or [import a game](docs/guide.md#keep-working-on-an-existing-game). Ask for a plan to review. When you’re ready to build, pick a project folder and check the engine setup in **Game details**.

<p align="center">
  <a href="docs/brand/rig.png"><img src="docs/brand/rig.png" width="49%" alt="An animator inspects the skeleton of a walking robot at quarter speed"></a>
  <a href="docs/brand/grading.png"><img src="docs/brand/grading.png" width="49%" alt="A slider compares the original sunset with a monochrome grade"></a>
  <br><sub>Two hands-on previews from the Studio tour. Select an image to see it full size.</sub>
</p>

## Direct the work

<img src="docs/brand/crew.png" width="100%" alt="Pixel portraits of the Ultra Studio crew">

| What you want to change | Where to go |
| --- | --- |
| “The landing feels weightless.” | [Revise the animation assignment](docs/guide.md#revise-a-build) while unrelated work continues. |
| “Can my desktop and laptop work on one game?” | [Share a private GitHub board or pair computers with Ultra Teams](docs/cloud-teams.md). Paid workspace owners can copy an invite link and route assignments. You start workers on each computer. |
| “Which rig moves better?” | [Compare two models in Test lab](docs/guide.md#compare-agents-in-test-lab). Orbit both cameras and scrub the clips together. |
| “Save this look for the next level.” | [Create a game piece](docs/guide.md#work-on-a-game-piece) with its own chat and version history. Try it in Shader lab or Post-processing. |
| “Can I test it yet?” | [Check the engine and playtest options](docs/guide.md#background-engine-control), or [find what blocked the build](docs/guide.md#when-a-build-pauses-before-playtesting). |

[Director workspace](docs/brand/director.png) · [Free animations](docs/guide.md#free-animations) · [World Workshop](docs/world-workshop.md) · [Mobile controls](docs/guide.md#control-studio-from-your-phone)

## Before you build

The Windows app is unsigned and requires WebView2. The macOS app is ad-hoc signed and has no notarization. Check the [installation guide](docs/guide.md#your-first-game) and [release checksums](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/SHA256SUMS.txt).

Agents can edit files, run commands and send project context to the providers you select. Work in a dedicated folder, back up existing games and review permission requests. Provider usage can cost money. [How Studio handles local data and permissions](docs/guide.md#working-locally)

## Contribute

Try the UI with sample data and no provider account. From the repository root with Node.js 22.6+ and npm, run

```sh
npm ci --prefix ui
npm --prefix ui run dev
```

Open [the browser preview](http://localhost:5173/preview.html). The [contributor guide](CONTRIBUTING.md) covers native builds, tests and pull requests. Changes merged into `main` start a [desktop release](docs/release.md).

[Report a bug or suggest a feature](https://github.com/AgentBurgundy/ultra-game-dev-studio/issues/new/choose) · [Report a vulnerability privately](https://github.com/AgentBurgundy/ultra-game-dev-studio/security/advisories/new)

## License

Ultra Game Dev Studio is open source under the [MIT License](LICENSE). Hosted Ultra Teams access is a separate paid service. Third-party dependencies and assets retain their own licenses, including the [World Kit CC0 dedication](ui/public/world-kit/LICENSE-ASSETS).
