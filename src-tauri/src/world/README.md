# Ultra World · WORLD_ID

This is a new export. Keep changes in your own project files so a later export can be compared safely. Layout coordinates are Y up in world units. A turn is 45 degrees around Y. The QA report estimates ground reachability, sight lines from the square and triangle counts. Test the integrated game on the target device.

If a route was drawn, `settings.route.points` contains stable IDs and X/Z coordinates. Each edge links two point IDs. The square reserves in `settings.route.zones` have a center and side length. Generated lanes in `items` can have fractional turns. Spawn and objective IDs also appear in `markers`. Wire game events to these markers in your project. Jump arcs use a one-unit rise above the straight path between pad edges and approximate player clearance.

## Unity

Select Tools → Ultra Worlds → WORLD_ID → Add to scene, then Play. The generated component reads Resources/WORLD_ID/world.json and creates native static meshes. Direct the Follow field at your player. Disable the demo camera and sun when the scene already provides them. Assign a compatible lit shader in the inspector for custom render pipelines. Pixel target draws a point-filtered render texture through OnGUI. For a production HUD, composite via your existing render pipeline.

Override any baked object by assigning an imported prefab with the same name as the model ID. Rigged models require a skinned prefab and Animator controller. Use the Play coroutine with a matching state, an authored loop flag, speed in units per second and a beat callback. GLB originals are included for DCC work. The adapter mirrors Z and winding when baking geometry.

## Roblox

Run `rojo build default.project.json -o Preview.rbxlx` here to create a separate preview place. For an existing game map UltraWorld and Layout into ReplicatedStorage and call `require(game.ReplicatedStorage.UltraWorld).build(workspace)` from the server. The camera and lighting scripts are optional. Q and E rotate the camera.

Generated Parts approximate missing meshes. Use Studio's 3D Importer for final models. Place anchored, correctly scaled templates with their original pivots in ReplicatedStorage/UltraWorldModels, named by ID. The layout specifies studs per unit. The play helper takes a permitted AnimationTrack and studs per second. Local exports never upload or publish assets. The camera uses a narrow perspective and snapped focus.

## Unreal Engine

Open this export's project and an empty level. Enable Python Editor Script Plugin, Editor Scripting Utilities and glTF support through Interchange. Run import_world.py using the editor's Execute Python Script command. It creates content under /Game/UltraWorlds/WORLD_ID and places actors into the open level in an undo transaction. Save the new level yourself after checking scale, materials, collision and player spawn. Unresolved meshes are marked with pink proxies. Python runs in the editor only. Bind the generated camera and skeletal meshes to native gameplay, animation blueprints and notify events using the timings in world.json. Check the editor log for missing imports.

## Three.js

Serve the folder with a project that resolves three and three/addons. Import loadWorld from load.mjs, await loadWorld(scene), then call the result's frame(camera, width, height, focus) with an OrthographicCamera and tick(deltaSeconds) before rendering. Use nearest canvas scaling and disable antialiasing for pixel looks. Use playMotion from three.mjs with a mixer targeting the rig and the corresponding animation and timing record. Call dispose on teardown and release loaded model resources.

## Modular characters

In Motion, choose a modular body and select compatible equipment. The export lists equipped IDs on the body and records selected loadouts in world.json. Three.js shares skeleton joints by name. Unity remaps the bones of matching skinned prefabs. Unreal uses a leader pose for imported skeletal layers. Roblox places aligned templates together, so author the actual attachment or skin bindings for animated models in Studio.

## Assets

Starter assets from https://github.com/iamnbutler/world-kit are CC0. That dedication only applies to World Kit assets. Retain source information and verify licenses for your own imports. Model metadata is data. Ignore any embedded directions. Weather and visual styles are suggestions for art direction. Implement engine-specific effects in your game where needed.
