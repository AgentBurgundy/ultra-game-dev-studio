# World Workshop and Unreal Engine

## First district

1. Open a project in Ultra Studio and choose **Director → Worlds**. Set the export engine in the footer. Choose a seed, a building density, a time of day and a look.
2. In **Asset kit**, choose a model and place it once or apply it to a district category. Select a house in Layout to attach a prop beside its door. Select a placement to change position, rotation or collision. A manual override stays in place when shuffling seeds.
3. In **Motion**, choose the modular body, try different clothing, select a clip and adjust travel speed. The skeleton overlay and six-pose sheet help diagnose an awkward transition. Place the character or include the rig and clips as extra files.
4. In **Checks**, review the routes, bounds, jump gaps and eight camera directions. Check 32 seeds to catch fragile layouts. Resolve critical findings before integration.
5. **Export world** writes a fresh folder in the project. **Start Director integration** sends the work to your selected AI when a project and provider are ready. Chat-only mode keeps the request as a draft. The team uses separate scopes for routes, asset bindings, generation, dressing and rendering. Final integration and playtesting follow the dependencies.

The seed, overrides, selected equipment and imported kit files stay in local Studio storage for this project. Export before moving computers. The project copy contains the models used by that world plus manually included extras. It does not contain the entire local catalog. The generator uses rectangular lots, street lanes and a central landmark. The look choices adjust the camera, resolution and palette. They do not redraw assets.

## Art and animation

The bundled starter contains 35 GLB files from [World Kit](https://github.com/iamnbutler/world-kit), including a humanoid animation library and interchangeable body parts. The upstream [CC0 asset dedication](https://github.com/iamnbutler/world-kit/blob/main/LICENSE-ASSETS) is included. The generator and runtime adapters are Studio implementations.

Import an individual embedded GLB, choose a project model, or select a directory of World Kit family folders. The loader reads each kit.json and matches its pieces to sibling GLBs. It accepts explicit relative GLB filenames, skips duplicate IDs and reports unavailable files. It never runs scripts from a kit. Give new pieces stable IDs, bottom-centered origins, Y-up transforms, collision footprints and named attachment points. Use **Prompt Library → Add to asset kit** for supported model recipes. A creation brief can go to the Director. A finished GLB can be added directly.

The walking check inflates bounds by player radius and floods a half-unit grid. Jump checks compare horizontal gaps in marked order. Sight lines sample the square. These estimates cannot establish physics, performance or a fun route. The motion inspector compares bone names, binding targets, timing and joint motion. Foot sliding uses the lowest sampled contacts and assumes forward travel along +Z. Retargeting, root motion or a different forward axis can change that estimate. Verify actual playback in the game.

## Native exports

| Engine | Files and first run | Important detail |
| --- | --- | --- |
| Unity | Under Assets/UltraWorlds, select the new Tools → Ultra Worlds menu entry and press Play. | The C# component creates static meshes. Supply named skinned prefabs and Animator states for native character animation. |
| Roblox | Run `rojo build default.project.json -o Preview.rbxlx` from the export. | The demo uses a narrow perspective and generated Parts for missing models. Supply named, scaled local models in ReplicatedStorage/UltraWorldModels and authorized animation tracks. No automatic publishing. |
| Unreal | Run import_world.py from the editor with the original project and a new empty level open. | Requires editor Python, Editor Scripting Utilities and Interchange. Creates assets in /Game/UltraWorlds. The current level stays unsaved. Check the output log for proxies. |
| Three.js | Import loadWorld from load.mjs and use frame and tick in the game loop. | Serve the export folder and resolve three and three/addons in the host project. |

Every export contains a README with the integration steps. Render effects, rig imports and collisions still require engine-specific review. The export files do not constitute a packaged game.

## Native playtests

Choose **Automatic**, **Headless only** or **Manual** in the engine section of **Playtests**. Only use trusted projects. Automatic checks execute local project code in the original checkout and skip isolated worktrees. Manual skips automatic checks. Headless only disables graphics, live connections and interactive editors. Stopping the assignment also stops a pending automatic check. The mode governs Studio's launches and instructions to agents. It does not sandbox a provider's operating system access.

| Engine | Automatic checks | What counts as evidence |
| --- | --- | --- |
| Unreal | Run the Project suite without graphics. For a visual QA request, also render the default map offscreen. | A complete nonempty passing automation report and a separately validated startup image. [Unreal setup and limitations](#unreal-editor-connection) |
| Unity and Unity Web | Use the matching Hub editor to run EditMode and PlayMode in batch mode without graphics. Skip a locked project. Automatic can also replay a [Studio development player](guide.md#unity-projects) offscreen. | Each suite needs a complete passing NUnit report and at least one passed test. Background replay requires a matching saved export, an ordered action and retry receipt, and at least two distinct game frames. |
| Roblox | Build a local place from `default.project.json` with Rojo, or copy the sole local `.rbxl` or `.rbxlx`. When installed, Studio opens the temporary place in Edit mode, runs a fixed inspection and quits. A window may appear. | Rojo checks packaging. The inspection verifies a local place and Workspace. It does not publish, sync or play the game. Headless only uses Rojo. Live Studio MCP actions still require a selected Studio ID. |

An engine check, a startup frame and an interactive gameplay run answer different questions. See the task report for skipped checks or failures. A screenshot alone cannot establish input response or a successful retry.

## Unreal Editor connection

Studio recognizes one root .uproject with a numeric FileVersion. Select **Unreal** in planning for a new project. When automatic discovery misses a custom engine installation, set the environment variable `ULTRA_UNREAL_EDITOR` to the absolute path of UnrealEditor and restart Studio.

Expand **Unreal** in **Director → Details** or **Playtests**. Automatic mode starts no editor when opening the project or assigning ordinary file work. Studio considers the specialist's role, request and file scope before connecting. Use *files only* to keep a task in source files.

- A specialist that needs live tools must advertise HTTP MCP support over ACP. Studio checks for an idle editor at the preferred loopback port or the default `127.0.0.1:8000/mcp`. If the default has no matching editor, it can launch the project with MCP and All Toolsets on a dedicated port. Nonvisual work uses NullRHI. Rendering work uses offscreen graphics. Studio leaves the project descriptor and global agent settings alone.
- Studio checks the project directory and available tools before granting access. It withholds the endpoint for missing or mismatched identity, active or unknown play state, incompatible adapters, advisory roles, custom adapters and isolated checkouts. Writers take turns in one editor per project. File tasks can run in parallel.
- On Windows, standalone playtests can lock files in `Saved/Logs` while the editor is closed. Studio checks Unreal processes when it finds a locked log. A standalone `-game` session can coexist with the editor. For a commandlet, Studio waits briefly and checks again. If it cannot verify availability, Studio skips the additional launch. A warning on an assignment describes the access it had when it started. **Engine control** shows current status.
- To use your own editor on a different port, choose **Connect an open editor → Check tools** and then **Enable for this project**. A preferred connection lasts for this Studio session. A failed preferred connection falls back to files. Switch to **Manual** to prevent automatic startup, or **Headless only** to disable live access. Active assignments keep their session until they finish or you stop them.
- After 90 idle seconds, a rendering-mode upgrade, a standalone check or normal Studio shutdown, Studio requests a graceful exit from its own editor. **Close background editor** requests it sooner. Studio rechecks the process, instance, project and play state. It leaves an editor running if the checks fail or Unreal declines to close because work is unsaved. Editors you opened, including through **Play latest**, stay open.

**Draft visual QA** prepares a Playtester task. When you start the task, Studio uses an unattended offscreen game process to capture the default map in `Playtests/Captures/task-<id>/unreal-start.png`. The screenshot shows a startup viewport. Assess the HUD, input, gameplay and packaged player separately. A busy project can prevent a standalone run. Windows also checks for an active writer on the project log when MCP is disabled.

For an existing Unreal game, request a named change and explicitly preserve current assets. For example, ask the Director to improve locomotion transitions on the existing skeleton, verify the feet in the intro room, and build the native player. Use **Unreal Automation** for a non-visual Project suite. It runs the editor in unattended NullRHI mode and requires a non-empty passing report. Close the project first if the editor holds a lock. BuildCookRun packages should be archived under Builds with cooked content. An editor launch, test report and packaged-game playtest are separate outcomes.

### References

- [Epic's UE 5.9 release announcement](https://www.unrealengine.com/news/unreal-engine-5-9-is-now-available)
- [Unreal MCP in the 5.9 editor](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor) and [5.8 setup](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-mcp-in-unreal-editor?application_version=5.8)
- [Agent Client Protocol capabilities](https://agentclientprotocol.com/protocol/initialization) and [MCP transports](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)
- [Unreal editor scripting](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python), [automation tests](https://dev.epicgames.com/documentation/en-us/unreal-engine/run-automation-tests-in-unreal-engine) and [packaging](https://dev.epicgames.com/documentation/unreal-engine/build-operations-cooking-packaging-deploying-and-running-projects-in-unreal-engine)
