# Godot 4 desktop pilot

This experiment checks whether a change to a jump survives export. The built-in example is **Signal Run**, a small three-gate platform game. The pilot still needs a run on a second machine with Godot installed.

## Try the jump

1. Install a Godot 4 editor and its matching desktop export templates on Windows or Linux. Put `godot4` or `godot` on PATH or set `ULTRA_GODOT` to the absolute path of the editor executable. Restart Studio.
2. Choose an empty game folder and select **Godot** in **Game details**. Choose **Create jump game**. Studio writes the scene, script, project and export presets. Opening an existing folder with `project.godot` skips this step.
3. Review the project before allowing execution. **Play scene** launches the game. Press Space to jump and again after a loss or win to retry.
4. Select **Replay jump**. The expected baseline is 42 physics ticks in the air. In `Main.gd`, change `const AIR_TICKS := 42` to `const AIR_TICKS := 48`. You can also use **Compare jump timing** to draft an edit for the Director.
5. Select **Export & replay** to create a fresh debug player and rerun the same input in it. Expect 48 ticks, gate clearance and a landing. Keep all the files in the resulting `Builds/Godot` subfolder together.

Record the host OS, Godot version, jump and landing ticks, and whether the game felt better. The automated replay checks one input. It cannot judge the rest of the route or the feel of the change.

## Repeat on a second development machine

With the Rust build environment ready, run the installed-editor test from the repository root.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --lib -- --ignored godot::tests::installed_editor_round_trip
```

This opt-in test creates a temporary copy, measures the original jump, changes the timing, exports the player and checks its replay. The ordinary test suite covers scene resolution, report validation and file preservation without running Godot.

## Use another project

Use a root `project.godot` with a main `.tscn` reachable by path or UID. For export, save a matching host preset in Godot and enter its exact name. Studio uses [Godot’s headless debug export](https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html). **Export** works independently of jump replay.

For a custom replay, read the three [user arguments](https://docs.godotengine.org/en/stable/classes/class_os.html#class-os-method-get-cmdline-user-args) after `--`. They are `--studio-replay`, a fresh 16-digit hexadecimal ticket and `scene` or `export`. Simulate the jump through the same input path as the player at tick 40. Write `replay.json` with the original ticket, integer `jump` and `landing` ticks, and boolean `cleared`. Write to `res://Builds/Godot/<ticket>` for the source project or next to the executable for the exported player. Exit successfully only if the jump cleared the gate and the player landed by tick 180. See [the example script](../src-tauri/src/godot/sample/Main.gd).
