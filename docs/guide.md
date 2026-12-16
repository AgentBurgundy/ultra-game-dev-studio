# Ultra Studio guide

[Download Studio](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest) · [Back to the project](../README.md) · [Contribute](../CONTRIBUTING.md)

| I want to… | Go to |
| --- | --- |
| Get started | [First game](#your-first-game) · [Connect an AI provider](#connect-your-ai) · [Import a game](#keep-working-on-an-existing-game) · [Connect GitHub](#connect-github) |
| Make an asset | [Game pieces and shaders](#work-on-a-game-piece) · [Compare agents](#compare-agents-in-test-lab) · [Free animations](#free-animations) · [Add my own files](#bring-your-own-artwork-and-files) |
| Direct a build | [Choose the team](#meet-the-crew) · [Revise work in progress](#revise-a-build) · [Follow a task](#follow-a-running-task) · [Recover a paused build](#when-a-build-pauses-before-playtesting) |
| Set up the engine | [Background controls](#background-engine-control) · [Unity](#unity-projects) · [Unreal](world-workshop.md#unreal-editor-connection) · [World Workshop](#build-a-world) · [Cinematics](#add-cinematics-when-youre-ready) |
| Manage access | [Local data and provider permissions](#working-locally) · [Pair a phone](#control-studio-from-your-phone) · [Updates](#updates) · [Security](../SECURITY.md) |

## Your first game

| Platform | How to open Studio |
| --- | --- |
| Windows x64 | Open the portable EXE from a writable folder with [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) installed. The EXE is unsigned. |
| macOS 13+ | Open the universal DMG and drag Ultra Studio to Applications. The Mac build is ad-hoc signed and has no Apple notarization. Gatekeeper may block it. |
| Linux x64 | Install the DEB on Ubuntu 22.04+ or Debian 12+. On other compatible distributions, extract the tar.gz and run `./ultra-game-dev-studio` with GTK 3 and WebKitGTK 4.1 installed. |

On first launch, try the **Studio tour**. Choose a special move for a rooftop courier, inspect a sample walk cycle from three perspectives, then drag the divider to compare color grades. Switch engines to see how the sample build plan changes. The previews work without sending an AI request.

On the last screen, edit the example and choose **Open as a new draft** to take it and your engine choice into a separate Director chat. Review the text before sending. **Start a new game** gives you a blank chat for your own idea.

Skip the tour at any point. Press **F1** or choose **Studio tour** on the Director welcome screen to replay it.

1. Open **AI providers**. Studio looks for installed agents and asks configured providers for a model list without sending a prompt. Choose a model and select **Use for Director**. One working provider is enough.
2. Choose **New game** to start a fresh Director chat. Share a rough idea or pick **Guide me** and send the prompt. The Director walks through the design one question at a time. Use **Import game** to open an existing game.
3. When ready, click **Choose folder** or ask the Director to build it. The conversation and game details follow you into the project. Leave the name blank to use the folder name.

Starting another game keeps unfinished ideas under **Projects** as local drafts, including unsent text. Unsent attachments stay in memory until you close Studio.

### Find your way around

Open **Projects** to search your library and pin games. Press `Ctrl+K` to jump to a page, project or indexed file. Use `Ctrl+\` to collapse the sidebar. Drag the left edge of **Game details** to resize it, or double-click to reset. Use Command in place of Ctrl on macOS.

Press `Ctrl+Shift+F` in Director to hide both panels while you write. Press Esc to return to your previous layout. Use `Ctrl+/` for a list of shortcuts.

In **Command deck**, filter the roster by discipline or type a skill like *skin weights*. Press the down arrow to focus the first match, or Enter to select a single match. You can review the assignment before starting work.

In Director, use `Ctrl+F` to search the conversation. Press Enter for the next match, Shift+Enter for the previous match and Esc to return to your draft. The **+** menu puts a suggested request in the composer for you to edit before sending.

If a build pauses, choose **Review issue** or the issue count to jump to a blocked assignment. Choose **Edit & retry** to see the reason and revise the task. Switching assignments keeps your unsent notes while the build card stays open. Any permission to edit an additional module file applies to one retry.

### Dictate a message on Windows

Select **Dictate** in Director, Direct chat or a Game Pieces conversation, or press `Ctrl+Shift+M` in the message box. Wait for **Listening** and speak normally. The preview updates as you pause. Choose **Stop** or press the shortcut again to insert the transcript at your cursor. A selection is replaced. Edit the draft before pressing **Send**. Press **Esc** or **Cancel** to discard dictation. Switching chats or leaving the app also turns off the microphone.

The Windows desktop app listens for up to one minute using your default microphone and an installed speech recognizer. Studio keeps the transcript like any other draft and sends the text when you submit it. It does not save or upload the recording. If the microphone fails, check **Settings → System → Sound → Input**, allow desktop apps in **Microphone privacy settings** and check the installed language in **Time & language → Speech**. Then choose **Retry** in Studio.

### Work with the Director

Ask for ideas freely. If you change direction during design, earlier pitches stay in the chat while the new idea goes to the team. Use **Send** for questions and instructions. The Director uses your conversation, engine choice and current assignments to decide what to do. A request to build can start work and use provider credits. Ask for a plan for review first if you want to approve it before development.

The Director can inspect indexed filenames, recent job reports, the latest build and the animation catalog. It can open Studio pages, save an engine choice, start or resume development and request a playtest. Launching an export or stopping work from a conversation requires confirmation. You can still use **Cancel build** directly on the build card.

Ask *What’s missing for a Unity build on this computer?* or *Check the last build and reopen the animation assignment with my feedback.* With a compatible provider the Director can inspect the project up to four times and propose one change in one turn. Studio checks the request against the current project and plan. For text-only providers, Studio asks the model to correct a malformed action once before showing an error.

Try a prompt like this one.

> A robot courier has one night to deliver a package across a city of moving rooftops. Build a playable browser prototype with a double jump, a shortcut and a race against the first train.

<p align="center">
  <img src="brand/director.png" width="100%" alt="A new Director chat with the game brief and engine selection open">
  <br><sub>A fresh Director conversation with sample provider data.</sub>
</p>

## Work on a game piece

Open **Game pieces → New piece**. Choose a shader, post-processing look, visual effect, gameplay mechanic, interface element, audio cue, animation or material. A piece has its own brief, versions and conversation. It stays in the local library across game switches. You can start one before choosing a project.

**Shader lab** offers eight GLSL presets and five preview meshes. Import a vertex or fragment file, adjust the colors and playback, and select a compiler diagnostic to jump to its line. Each preset keeps a separate local draft. If a change breaks compilation, the last working shader stays visible and saving is disabled.

**Post-processing** has six looks with live grading, bloom, lens controls and a global mix. Use the comparison slider to check the change on the sample scene or your own PNG, JPEG or WebP. Your reference image stays in the preview. The saved look contains the settings only.

For a [Unity project](#unity-projects), select **Play with effects** in either lab and click the game to use its controls. Edit the screen shader in **Shader lab** or adjust the look in **Post-processing** as you play. Compare the result with the original frame. If you only have a capture, use **My game**. Studio previews these effects locally. It does not install them in Unity.

1. Choose **Save as piece** to keep the current source and settings. Ask about variations in the piece chat or edit the brief directly. Press `Ctrl+S` in the brief to save a version. Chat uses the selected AI provider in a separate scratch folder. Studio denies tool permission requests during discussion.
2. **Preview changes** opens a suggested adjustment when the provider returns compatible settings. Save it to create another version. **Restore** brings an older version forward and keeps the newer work in history.
3. With a game open, choose **Implement in game**, describe where the piece belongs and optionally limit edits to specific files or folders. Confirm to send a single specialist the brief, saved version and placement. This leaves your Director chat and any unsent draft alone. Check the task report and verify the result in the game.

**Export JSON to project** saves a copy under `Art/StudioPieces` without starting an AI task. Large shader sources also use that folder during implementation. The specialist adapts the saved look or shader to the target engine. Some renderers support only a subset of the preview effects.

## Compare agents in Test lab

Open a game and choose **Test lab → AI comparison**. Pick a 3D prop, character, environment, rigging, animation or concept art test. Start with an example or write a shared brief. Use a project file up to 32 MiB or browse for a local file up to 8 MiB. Rigging takes a self-contained GLB. Animation needs a skinned GLB. Other tests accept a PNG or JPEG as an optional reference.

1. Choose a provider and model for A and B. The same settings on both sides let you test consistency. **Run comparison** sends the same brief and copies of the same source to two specialist sessions. Both can incur charges against the project budget. Each has its own approvals and stop control.
2. Inspect the outputs side by side. Drag to orbit both models, zoom, show wireframes or skeletons, and choose an animation on each side. The longer clip sets the cycle time. Scrubbing compares the same percentage of both clips. In **Compare files**, drop two local GLBs together or one on each side. This works without an agent or a project.
3. Compare the reported model, elapsed time, tokens and estimated cost. The file checks cover mesh structure, skinning and keyed movement as appropriate. Judge the appearance and motion yourself. Rate each result from 1 to 5, add notes and choose a winner or a tie.
4. **Import to game** copies the selected output to a new file under `Art/Trials`. You can use an imported model for a rigging test, then test animation on the winning rig. Importing does not wire the asset into a scene. Reopen **Recent comparisons** to review scores or choose **Set up rematch** to reuse the original input snapshot.

Comparison folders live under `Trials` in Studio’s local app data. Each agent starts in its own directory outside the game. These directories do not provide an operating-system sandbox. Review access requests as you would for any coding agent. Local history stores the brief, selections, notes and results. The trial folders can also contain large intermediate files.

### Free animations

Open **Rig & animation → Free animations** or ask the Director to **Find free running animations**. Search works offline. Choose **Preview** to play a clip on its source character, scrub through the motion or slow it down. Previewing a pack leaves the project untouched.

The catalog includes humanoid clips from Quaternius’ [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) and [Library 2](https://quaternius.com/packs/universalanimationlibrary2.html), and Kay Lousberg’s [KayKit Adventurers](https://kaylousberg.itch.io/kaykit-adventurers). The first preview or download needs internet access and system `curl`. Studio checks each pack against its recorded SHA-256 hash.

- **Download free sprint animations** saves the best matching pack in `Art/MotionSources` with a JSON record of its author, CC0 license, source and clips. **Add pack** saves the pack you selected in the browser. Studio reuses matching local copies and preserves edited files.
- In a playable project with a rigged character, choose a clip and **Draft retarget request**. Review it in the Director before sending. The Animator adapts the motion to the game’s skeleton, then the team connects and tests it in play.
- To include sourcing in a build request, try **Add free online sprint animations to the character**. Studio downloads the source before assigning work. The source mannequin stays separate from the playable character.

### Preview the request an agent receives

**Trim filler** is on by default for each project. Type `/no-prose` followed by a request in the desktop Director to see a local preview. For example, try the following.

> /no-prose Hey Director, please improve the landing. Keep the current rig. No new player model. Verify at 0.25x. Thanks!

The preview separates the requested change, constraints and checks. Press Enter once to return to the original draft without sending anything. You can also expand **Agent input** while typing normally. Switch **Trim filler** off to keep the wording unchanged.

Studio uses local rules to trim greetings, repeated constraints and sign-offs. It leaves recognized code, quotes, asset recipes and transcripts alone. Chat history and action selection use your original wording. The preview covers your text only. The Director also supplies project context and role instructions. No extra model call is required.

## Connect your AI

Open provider setup from the last step of the tour or **AI providers** in the top bar. You can add another provider, refresh after signing in or turn off automatic connections. **Ready** means Studio opened a session and received a response. The provider can still reject a turn because of account limits or model access.

| Provider | What to install on the computer running Studio |
| --- | --- |
| Codex, Claude Code or MiniMax | Install and sign in to the corresponding CLI. Codex and Claude adapters also use Node.js and npm. Use **Connect** to fetch a missing adapter. |
| Grok | [Grok Build](https://github.com/xai-org/grok-build) and `grok login` |
| Gemini | [Antigravity CLI](https://antigravity.google/docs/install/) and `agy login`. Studio also recognizes Gemini CLI when Antigravity is absent. |
| DeepSeek | [OpenCode](https://opencode.ai/docs/) and `opencode auth login deepseek`, or configure `DEEPSEEK_API_KEY` for OpenCode. |
| Ollama | [OpenCode](https://opencode.ai/docs/) and system curl. Ollama can run on a different computer. |

Studio requests temporary sessions from the built-in Codex and Claude Code adapters. Game conversations stay in Studio. Existing conversations in your provider’s history are untouched.

### Use a homelab server

1. Run Ollama on a trusted private network. Make sure the Studio computer can reach the server. Choose a [tool-capable coding model with at least 64K context](https://docs.ollama.com/integrations/opencode).
2. In **AI providers → Ollama → Add server**, enter a hostname such as `nas.local` or an address like `http://192.168.1.50:11434`. Select **Find models**. Studio calls the server's [model list endpoint](https://docs.ollama.com/api/tags). It saves one address and the model names locally and refreshes them automatically when enabled.
3. Choose a model and **Use for Director**. New assignments follow an Ollama Director by default. Check **Team models** for saved overrides, which still apply. Pick a local model on the server if you want inference to stay on your network.

Studio sends project context to the selected endpoint. Keep it private. The server needs to serve `/api/tags` and the OpenAI-compatible `/v1` API without a separate login. **Forget** removes the saved connection from Studio.

## Control Studio from your phone

Open a project in Studio, choose **Mobile** in the top bar and pick a connection. Scan the QR code with your iPhone or Android camera. The phone opens the companion in its browser. Keep Studio open and the computer awake.

- **Anywhere** works at home and on cellular. Before leaving, choose **Start temporary tunnel** and pair your phone. On Windows, the first use downloads a 53 MB Cloudflare helper and checks its SHA-256 against the pinned release checksum. On macOS and Linux, [install cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) first. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) provide a temporary public HTTPS address and handle the traffic. Each session gets a new address. This service is intended for testing and has no uptime guarantee.
- **Home Wi-Fi** connects directly on your trusted home network. Choose the computer's private Wi-Fi or Ethernet address, then **Start pairing**. The setup page loads over HTTP, so use a network you trust. Studio sends messages and controls over an encrypted WebRTC channel. Keep the page open. If you reload, pair again. If the firewall prompts, allow Studio only on your private network. If your network blocks connections between devices, try **Anywhere**.
- **Tailscale** is optional. Connect both devices to the same [Tailscale network](https://tailscale.com/download), enable MagicDNS and [HTTPS certificates](https://tailscale.com/kb/1153/enabling-https), and allow the desktop CLI to use [Serve](https://tailscale.com/kb/1312/serve). The computer's network name appears in public certificate logs. Choose **Start pairing**. For a home screen shortcut, open the plain address, choose **Add to Home Screen**, then open the icon and enter the eight-digit code.

**Keep the QR code and pairing link private.** Anyone with an unused pairing link for Anywhere can take control of this project. Mobile is off by default. Pairing is limited to one phone, five minutes and five failed attempts. Access ends after 12 hours, when you switch projects or exit Studio, or when you select **Disconnect phone**. None of these modes requires router port forwarding.

**Director** sends questions and instructions to the same desktop agent. Review each message before sending because it can start work using your desktop budget. Confirm proposed revisions on the desktop. **Team** shows assignments, build controls and one-time approvals. **Gallery** shows concept reviews and playtest screenshots. Planning interviews, provider setup and broader permission grants stay on the computer.

## Bring your own artwork and files

In Director or an individual agent chat, use the **paperclip**, paste an image or drop files onto the message box. Remove a file with **×** before sending. You can send files without typing a question.

- **Discuss a file** by sending it with a question. Studio keeps the filename in the transcript. Draft files stay in memory. The selected provider receives the content and may retain it.
- **Use your concept art** by attaching PNG, JPEG or WebP images in Director and choosing **Use as concept art**. Studio copies the images into `Art/References/Provided`. New builds skip concept generation. Manage the references in **Game details**. Replacing or unpinning leaves existing files and running builds alone.
- **Share files with a build** by attaching them to a new build or plan request. Studio saves copies in `StudioInputs` and shares them with the assigned agents. Keep private files out of shared projects and check your Git changes before publishing.

Attach up to six files, 8 MB each and 12 MB total. Studio accepts PNG, JPEG, WebP, WAV, MP3, OGG, PDF, GLB and common UTF-8 text, code and shader files up to 256 KB each. Binary chat support depends on the provider and model. If the provider lacks the required attachment capability, Studio keeps the draft so you can switch providers. Build agents also get project-relative paths for local inspection.

## Keep working on an existing game

Choose **Import game** and select the source folder. **Local scan only** opens the Director without starting an agent. Studio works in that folder, so keep a backup or a clean commit.

- Pick **Polish gameplay**, **Add a level** or **Playtest** for an editable request. In an ongoing chat, use **+** beside the provider. Ask about tradeoffs to discuss a change, or tell the Director what to implement.
- Press **Ctrl+K** or **⌘ K** to find a page, project or indexed file. Use **Draft change** in a file preview to bring its path into the Director.
- Expand **Full report** for test evidence. Use **Screenshots** to see frames from that run. Pin one and choose another to compare. **Draft fixes** references a failed report and leaves the request open for editing.

For example, try *Polish the rooftop landing. Keep the jump arc and controls. Compare the landing before and after, then test the checkpoint and retry.* Or try *Add a second rooftop level with a moving train. Keep level one intact and test the transition in both directions.*

### Connect GitHub

Open **GitHub** in the sidebar or choose **Import game → GitHub**. Studio uses local Git and the GitHub CLI account on this computer, independently of your AI provider. Sign in from the panel on Windows or run `gh auth login --hostname github.com --web`, then choose **Refresh**.

Choose a repository or enter `owner/name`. **Clone & scan** creates a new folder and lets you review the game before opening it. **Link this game** can initialize Git and add an origin after confirmation. Studio preserves existing remotes and leaves committing and pushing to you.

### Coordinate work in Cloud & Teams

Open a game and choose **Cloud & Teams → Plan with Director → Try checkpoint example** to explore the local board without an AI request. Local planning and private GitHub boards work without a paid workspace.

Hosted sync starts off. Paid workspace owners use **Cloud sync → Start a team** with the operator’s setup link, then **Copy invite link**. On another computer, open the same game, copy the trusted invite and click **Join team** at the top of **Cloud & Teams**. Joining starts no AI work. Each teammate starts workers locally and shares game files separately. [Walk through pairing, assignments and review](cloud-teams.md).

### Revise a build

Open **What to playtest** on a build card to see the interaction the team is aiming for. When the plan includes timing and feedback cues, compare the intended response with what happens on a miss. These are goals. Check the final report and fresh captures for results.

Send follow-ups while the Director is planning. Studio saves each change on the build card and applies it to the relevant assignments before they start. If several steps match, Studio pauses for you to choose one. A draft stays a draft until you use **Build when ready**, run it or ask the Director to start.

For work already assigned, describe the problem and ask for a revision. Check the proposed change and choose **Apply** for the named specialists. You can dismiss the proposal without interrupting work.

You can also name the work directly. Try *Revise the Rigger and Animator. Keep the feet planted and give the landing more weight.* For a specific assignment, say *Redo step 2* with feedback or open **View team** and choose **Edit task** or **Edit & retry**.

You can edit queued work and retry running or finished assignments, even after the latest game build finishes. Studio waits for the old attempts and any dependent jobs to stop before reassigning them. Unrelated work continues. A retry uses the existing project files, roles and scopes and can use provider credits. Plan-only and concept review builds keep their approval steps.

**Cancel build** or *cancel this build* stops the current plan and its active jobs. Files already written and task history stay in place. Use **Continue build** to resume an existing plan.

### When a build pauses before playtesting

Expand **Show assignments** and look for **Blocked** or **Missing output**. Each blocked assignment shows its reason. Studio waits for prerequisite work before starting the Playtester. For a compatible plan, fix the missing input or edit the responsible task before continuing.

For a blocked Unreal UI task with native source folders, open **Edit & retry**. **Use native HUD** fills in a request to keep the C++ HUD and send any outstanding build and test checks to integration. Review the text before submitting. If the design requires widgets, you can instead allow edits to the matching module’s existing `.Build.cs` file for that attempt. Check the exact path first. **Continue build** keeps the original file scope. Neither choice marks the task complete or treats tests on an older binary as verification of new source.

For Unreal rigging and motion work assigned to `Source` and `Tools/Unreal`, **Continue build** asks the specialists to recheck the saved implementation and import tools. Studio keeps the original assets in place. Integration receives the import scripts, source paths and unresolved checks. It owns the serial import, level setup, playback checks and packaging. Missing source files, failed assignments and missing packages still stop progress. The project index records file metadata for Unreal Python tools without running the scripts.

If Gameplay needs imported Unreal assets before Integration can start, choose **Prepare assets & retry** on the paused build. Studio offers this when the plan includes upstream import tools and a later Integration task owns the required Content folders. Check the displayed write scope first. One extra Integration assignment prepares the inputs. Studio checks that each reported file exists and has data before Gameplay retries. Completed work stays in place, and final integration, packaging and playtesting still run.

If Unreal cannot link the editor module, save and close any editor you opened for this project, then choose **Continue build**. Studio reserves the project for asset preparation and final integration. It releases its own verified idle editor before starting those tasks and leaves user sessions open. Integration rebuilds the native Editor target and checks the startup map, GameMode, player control and packaged game. A stale Editor module can leave the level visible while Play falls back to a default game mode.

If the plan put the game inside another project folder, use the draft button on the build card to prepare a replacement plan. Check the engine and review the draft before sending it. Drafting leaves the files and the existing job history intact.

Unreal integration requires a root-level `.uproject` and a packaged game with cooked content. Studio checks local Unreal installations even in an empty project and supplies the discovered editor and packaging paths to the planner. QA receives the package path so it can check whether the player actually starts.

### Improve a tested game

After a passing playtest, **Draft polish pass** prepares a request to compare one change with the original. For a failure, use **Draft fixes**. Edit the draft and send it when ready. The team gets the selected report’s inputs, observations, native check problems and verified capture paths when available. A retest requires new evidence. Player observations stay private unless you explicitly include them.

For an ordinary improvement request, Studio uses the latest available playtest from the same project and engine. When revising a finished build it preserves the identity of that build’s playtest. [How Studio connects the work](agent-quality.md)

## Build a world

Open **Director → Worlds** to generate a district, preview a GLB, fit modular gear, inspect clips and check navigation. Export a fresh copy for Unity, Roblox, Unreal Engine or Three.js. **Start Director integration** assigns the team and schedules a playtest. [World Workshop and engine setup](world-workshop.md) covers the native adapters and their limits.

### Background engine control

Open a trusted game folder and expand the engine name in **Director → Details** or **Playtests**. Studio saves the setting per project. Starting a specialist or a playtest can execute project code.

In **Game details**, choose an engine and expand its setup checklist to see what Studio found on this computer. **Setup guide** opens the installation instructions. Select **Recheck** after making changes. The 3D and rig previews also show Blender’s version and location when available. Expand the Blender status for setup help.

| Setting | What Studio does |
| --- | --- |
| **Automatic** (default) | Keeps ordinary work in files. Compatible Unreal specialists share a verified editor. Playtester runs available native checks for Unreal, Unity and Roblox. |
| **Headless only** | Uses nonvisual checks such as Unreal Project automation, Unity EditMode and PlayMode, and Rojo build. Skips live editor connections, graphics and Roblox Studio launches. |
| **Manual** | Leaves startup and checks to you. Use **Playtests** for individual checks and **Connect an open editor** to choose an Unreal MCP server. |

For Unreal, import the folder containing one `.uproject`. Try *Run visual QA on the default map* or use **Draft visual QA** in Automatic mode. The Playtester requests a fresh offscreen frame. See [background editor behavior and limits](world-workshop.md#unreal-editor-connection) and [native check evidence](world-workshop.md#native-playtests).

## Add cinematics when you're ready

The Director skips cutscenes in prototypes and first builds by default. You can opt in under **First playable build** in the game plan, or ask for a specific sequence in chat. Cinematic lighting, a camera style and a request for the whole team leave cutscene production off.

- **“Create a storyboard only for the opening.”** The narrative designer scripts the beat, the cinematic director times the shots and the storyboard artist makes a panel for each one. This requires a connected agent with image generation.
- **“Add a skippable introduction cutscene for the new level.”** The cinematographer and cinematic animator work from the boards. The cinematic engineer coordinates playback, captions and sound. Integration and QA check skipping, replay and the return to gameplay.

Open **Director → Cinematics** to play timed panels, save notes per shot and draft revisions. Once the board works, choose **Draft implementation from board** to reuse it. You can edit every draft before sending. Use the playable build to check the final scene.

## Meet the crew

<img src="brand/crew.png" width="100%" alt="Pixel portraits of the Director and crew">

The Director picks specialists for your game. Independent tasks can run together. Work that needs another artist’s output waits for it. [See how the team shares decisions and checks the playable build.](agent-quality.md)

| You want to… | In Studio |
| --- | --- |
| Explore a pitch | Choose **Expand my idea** or **Design the core loop**. Edit the brief in **Game details**. |
| Plan a game | The Director asks about release, business model, controls, art and scope. Use **Game details** → **Edit game plan** to revisit answers. CrazyGames ad options appear only for that web host. |
| Choose the team | Open **Team models** in Director. Use **Best available**, follow the Director, or choose a provider and model for the whole project or each role. |
| Check a specialist | Click the activity strip under the Director header or open **Activity** in the sidebar. Choose a running task to see its latest note, elapsed time, recent files and actions. |
| Extend a game | Use **Import game** on the source folder. Start with **Local scan only** or review the optional read-only audit. Ask the Director to fix a specific interaction or add a level. |
| Set the look | Review reference sheets in chat. Approve the art or describe what to change before modeling or sprite work starts. |
| See what’s being built | Open **Assets** for models, images and shaders. Use **Command deck** to inspect individual assignments. |
| Try the latest build | Choose **Play latest** when Studio finds a game entry point. Open the Director’s **Playtests** tab for captured frames and the build card for the report. |

### Unity projects

On Windows, choose **Play in Studio** in the sidebar to run an existing Windows Unity player in the Studio window. Click the game or select **Focus game** for input. **Stop game** closes that player. Only run builds you trust.

For live effects, export a Unity Web build to `Builds/Web` with **Compression Format** set to **Disabled**. Keep the exported `index.html` and its `Build` directory together. Open **Shader lab** or **Post-processing** and select **Play with effects**. The same export works across effect edits. Export again to pick up gameplay or scene changes. A project containing only Unity source files needs a first build. The local preview runs in a sandbox, so games that rely on external services or browser storage may not work.

Ask the Director to **playtest** a trusted project to keep working on your computer. Studio runs EditMode and PlayMode with the matching editor in [batch mode without graphics](https://docs.unity3d.com/6000.0/Documentation/Manual/EditorCommandLineArguments.html). If a PlayMode test needs a GPU, select **Manual** under **Playtests → Unity** and run that check yourself. Use **Play Unity** when you want the game on screen.

In **Automatic**, Studio can also run a compatible local development player in [background mode](https://docs.unity3d.com/6000.0/Documentation/Manual/PlayerCommandLineArguments.html). The game drives its own inputs and renders the camera offscreen. It has 90 seconds to show an action, miss, retry and second action. Check the frames and native results in **Playtests**. A missing replay leaves gameplay unverified. Studio asks agents to avoid controlling your desktop and to use a headless browser for Unity Web. A provider with independent system access can still run its own commands.

For a new game the integration brief asks for a Development player in `Builds/StudioReplay` and a replay script in `Assets/UltraStudio/UltraReplay.cs`. For an existing game, ask the Director to integrate background replay and include both `Assets/UltraStudio` and `Builds` in the approved integration scope. Studio verifies the export against a saved build and checks the run’s receipt and game frames. Keep release exports separate. The [Windows test fixture](../src-tauri/src/verify/UltraReplay.cs) demonstrates the protocol.

If a new integration task reports success and Studio finds a missing or stale player, Studio can send one repair to integration with the original file scope and the failed check. The repair uses the normal worker budget and permissions. It requires a valid scene and permission to write the export. Studio checks the new player before sending it to QA. A repeated failure pauses the build and keeps the other assignments.

Select **Unity** in the interview or in **Game details**. Studio looks for the standard project files at the root and a scene in `Assets`. **Play Unity** launches a native desktop player. **Open in Unity** opens the project with its matching installed editor when no player is available. A web-only Unity release needs an uncompressed Unity Web export with its loader, data and WebAssembly files. An unrelated HTML game cannot satisfy the Unity launch or QA checks.

If a build paused because `ProjectSettings` or `Packages` was missing, open **Game details → Unity setup** and verify the folder. Install and activate the matching editor in Unity Hub. For a new project Studio uses the newest installed release editor. For custom locations, set `ULTRA_UNITY_EDITORS` to the folder containing the version directories and restart Studio.

Choose **Automatic** or **Headless only**, close any Unity session holding the project lock and select **Continue build**. Studio uses the editor to generate defaults in a temporary project and copies missing setup files into the game root, including projects pinned to a specific editor. Existing files and completed work stay in place. Repairing an existing dependency file still requires review. Restore any custom project settings from source control. Batch setup and tests work without Unity MCP. For live tools, verify the connection in the provider you selected. A working Claude connection does not establish Codex access.

### Follow a running task

Ask **What is the rigger doing?** or **Is task #69 stuck?** to get a local status update when the task is running. The Director can show a task even when you started it separately from the Command deck. A **Quiet** label means Studio has seen no update for five minutes. The task stays open until you stop it, the agent exits or it returns a result.

While a task runs, Studio checks for recently modified game files in its assigned folders every six seconds. This scan uses filenames, sizes and timestamps. Another process can change the same files. Select a supported file to preview it, including pose sheets, GLB models, scripts and shaders. Files in separate Git worktrees are listed without previews. Providers differ in how often they report activity. The history keeps up to 24 recent actions and 12 files, with command contents and raw tool results excluded.

### How model selection works

**Best available** favors stronger model tiers and matches provider descriptions to each assignment. These are estimates. Check the reason below each role in **Team models**. If Studio lacks a usable ranking, it follows the Director. Use **AI providers** to see available models. Assignments that have started keep their existing session. Expand a task to compare its request with the model recorded for the session.

### Working locally

Studio stores project records, Director messages, unsent drafts and unfinished planning answers locally. Cancel the planning questions to discard that planning draft. Agent turns send relevant context to the selected providers and can incur usage charges. Automatic selection can use different providers for different roles. Pin the team to a provider to keep work with that provider. Capabilities vary by provider. Generated reference sheets need image generation access.

**Team models → Claude permissions** controls how Claude handles Director assignments in this project. **Auto review** asks Claude to evaluate edits and commands when the session supports it. Choose **Manual** to review requests yourself. Studio still displays escalated requests. Planning, QA, and direct chat keep their own permissions.

### Auto-approve worker permissions

For fewer prompts, choose **Allow routine edits** on a running Director build or in **Team models → Worker permissions**. This lets workers read recognized game files and edit files within their assignments for this project until you quit Studio or select **Turn off**. It covers eligible pending requests, retries and later builds. Studio uses one-time approvals only. Commands, permanent grants, unrecognized requests, Test lab sessions and edits beyond an assignment still need review. Use this with trusted providers, since Studio relies on the file operations a provider reports.

In **Director → Team models → Worker permissions**, choose **Auto-approve all** and confirm the project. You can also enable it from a pending worker request. Studio immediately answers pending requests and approves future worker tool requests for this game, including Test lab and background workers. It starts off. Use **Turn off** in the status bar or quit Studio to stop new automatic approvals. Switching games leaves the original game’s workers running under its own setting.

Only enable this with trusted code and providers. Commands and file changes can affect data outside the game folder. Studio prefers a one-time allow option. If a provider offers only a permanent grant, the provider may remember the choice after you turn Studio’s setting off. Requests without a usable allow option still need attention. Direct chat, provider restrictions, operating system prompts, concept reviews and budget limits remain separate.

Studio places no time limit on agent work, even when an agent stays silent. Use **Stop** to end a task. Studio saves new progress notes every ten seconds. After a restart, use **Continue build** to pick up interrupted work. For a Rigger with saved files, choose **Verify rigs and continue**. The specialist starts a new session with the previous notes and files to check. Studio keeps completed assignments.

Agents can modify files and run commands. Use a dedicated folder or a version-controlled checkout and review permission requests before approving them. Removing a project from Studio clears its local records and leaves the game files on disk.

### Updates

Studio checks GitHub on startup and every six hours. Finish active tasks and open **Updates**. Choose **Update & restart** on Windows or **Download update** on macOS and Linux. The [release workflow](https://github.com/AgentBurgundy/ultra-game-dev-studio/actions/workflows/release.yml) tests each push to `main` before publishing. See the [release guide](release.md) for verification and rollback.
