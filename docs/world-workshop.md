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

## Unreal Editor connection

Studio recognizes one root .uproject with a numeric FileVersion. Select **Unreal** in planning for a new project. When automatic discovery misses a custom engine installation, set the environment variable `ULTRA_UNREAL_EDITOR` to the absolute path of UnrealEditor and restart Studio.

1. Open the same project in Unreal Editor. Enable Unreal MCP and the desired toolset plugins. All Toolsets enables the standard set. Restart the editor when prompted.
2. In Studio, open **Director → Details → Editor tools** or the project's Playtests panel. Choose **Check tools**. The default endpoint is the loopback address `http://127.0.0.1:8000/mcp`. For a second editor enter its configured port. Studio does not scan the LAN.
3. Check the project, current level and play state. For **UE 5.9**, Tool Search can expose a small discovery surface representing many toolsets. Studio reads the catalog and uses the reported project directory to reject a different editor. A project browser cannot be enabled. **UE 5.8** may need Auto Start Server enabled in editor preferences. If the server omits project metadata, manually verify the selected port before enabling it.
4. **Enable for this project** applies to new write-capable sessions in the main checkout. A compatible ACP agent must advertise HTTP MCP support. Studio supplies the server to that session without rewriting global agent settings. The agent must verify its available tools. Isolated worktrees, custom adapters and advisory roles do not receive the endpoint. A verified snapshot is available to the planner. Disabling the connection affects future sessions. Stop an active assignment separately if needed.

For an existing Unreal game, request a named change and explicitly preserve current assets. For example, ask the Director to improve locomotion transitions on the existing skeleton, verify the feet in the intro room, and build the native player. Use **Unreal Automation** for a non-visual Project suite. It runs the editor in unattended NullRHI mode and requires a non-empty passing report. Close the project first if the editor holds a lock. BuildCookRun packages should be archived under Builds with cooked content. An editor launch, test report and packaged-game playtest are separate outcomes.

### References

- [Epic's UE 5.9 release announcement](https://www.unrealengine.com/news/unreal-engine-5-9-is-now-available)
- [Unreal MCP in the 5.9 editor](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor) and [5.8 setup](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-mcp-in-unreal-editor?application_version=5.8)
- [Agent Client Protocol capabilities](https://agentclientprotocol.com/protocol/initialization) and [MCP transports](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)
- [Unreal editor scripting](https://dev.epicgames.com/documentation/en-us/unreal-engine/scripting-the-unreal-editor-using-python), [automation tests](https://dev.epicgames.com/documentation/en-us/unreal-engine/run-automation-tests-in-unreal-engine) and [packaging](https://dev.epicgames.com/documentation/unreal-engine/build-operations-cooking-packaging-deploying-and-running-projects-in-unreal-engine)
