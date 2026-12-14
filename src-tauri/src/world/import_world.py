"""Run in Unreal Editor's Python environment with a new, empty level open."""
import json
import math
from pathlib import Path
import re
import unreal as ue

ROOT = Path(__file__).resolve().parent
DATA = json.loads((ROOT / "world.json").read_text(encoding="utf-8"))
if DATA["engine"] != "Unreal" or DATA["version"] != 1 or not re.fullmatch(r"W\d+_\d+", ROOT.name):
    raise RuntimeError("Select a complete Unreal export from World Workshop.")
if ROOT.parent.parent != Path(ue.Paths.convert_relative_path_to_full(ue.Paths.project_dir())).resolve():
    raise RuntimeError("The open project does not own this export.")
DEST = "/Game/UltraWorlds/" + ROOT.name
ACTORS = ue.get_editor_subsystem(ue.EditorActorSubsystem)
TOOLS = ue.AssetToolsHelpers.get_asset_tools()
LIB = ue.EditorAssetLibrary
CUBE = ue.load_asset("/Engine/BasicShapes/Cube")
PAINT = {}
MESHES = {}


def point(x, y, z):
    return ue.Vector(-100*z, 100*x, 100*y)


def import_mesh(asset):
    name = asset["id"]
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,95}", name):
        raise ValueError("Invalid asset ID")
    folder = DEST + "/Models/" + name
    path = ROOT / "Models" / (name + ".glb")
    if path.resolve().parent != ROOT / "Models" or not path.is_file():
        raise RuntimeError("Missing model " + name)
    if not LIB.does_directory_exist(folder):
        task = ue.AssetImportTask()
        for key, value in dict(filename=str(path), destination_path=folder, automated=True,
                               replace_existing=False, save=True).items():
            task.set_editor_property(key, value)
        TOOLS.import_asset_tasks([task])
    result = [LIB.load_asset(p) for p in LIB.list_assets(folder, recursive=True)]
    meshes = [m for m in result if isinstance(m, (ue.StaticMesh, ue.SkeletalMesh))]
    if len(meshes) == 1:
        MESHES[name] = meshes[0]
    elif not meshes:
        ue.log_warning("No mesh for " + name + ". Check Interchange and animation targets.")
    else:
        ue.log_warning("Multiple meshes for " + name + ". Assign the assembled prefab manually.")


def material(color, glow):
    if not re.fullmatch(r"#[a-fA-F0-9]{6}", color):
        raise ValueError("Invalid color")
    name = "M_" + color[1:] + ("_Glow" if glow else "")
    if name in PAINT:
        return PAINT[name]
    path = DEST + "/" + name
    if LIB.does_asset_exist(path):
        mat = LIB.load_asset(path)
    else:
        mat = TOOLS.create_asset(name, DEST, ue.Material, ue.MaterialFactoryNew())
        api = ue.MaterialEditingLibrary
        node = api.create_material_expression(mat, ue.MaterialExpressionConstant3Vector, -350, 0)
        rgb = [(int(color[i:i+2], 16)/255.0)**2.2 for i in (1, 3, 5)]
        node.set_editor_property("constant", ue.LinearColor(*rgb, 1.0))
        api.connect_material_property(node, "", ue.MaterialProperty.MP_BASE_COLOR)
        if glow:
            api.connect_material_property(node, "", ue.MaterialProperty.MP_EMISSIVE_COLOR)
        api.recompile_material(mat)
        LIB.save_loaded_asset(mat)
    PAINT[name] = mat
    return mat


def spawn(model, label, location, rotation):
    actor = ACTORS.spawn_actor_from_object(model, location, rotation)
    if not actor:
        raise RuntimeError("Could not place " + label)
    actor.set_actor_label(label)
    actor.set_folder_path(ROOT.name)
    return actor


def block(p, b, yaw, label):
    a = math.radians(-yaw)
    x = p["x"] + math.cos(a)*b["x"] + math.sin(a)*b["z"]
    z = p["z"] - math.sin(a)*b["x"] + math.cos(a)*b["z"]
    actor = spawn(CUBE, label, point(x, p["y"]+b["y"], z), ue.Rotator(yaw=yaw))
    actor.set_actor_scale3d(ue.Vector(b["d"], b["w"], b["h"]))
    mesh = actor.get_component_by_class(ue.StaticMeshComponent)
    mesh.set_material(0, material(b["color"], b.get("glow", False)))


def build():
    if any(str(a.get_folder_path()) == ROOT.name for a in ACTORS.get_all_level_actors()):
        raise RuntimeError("This export is already in the current level.")
    for asset in DATA["assets"]:
        import_mesh(asset)
    assets = {asset["id"]: asset for asset in DATA["assets"]}
    with ue.ScopedEditorTransaction("Place Ultra World " + ROOT.name):
        for p in DATA["items"]:
            yaw = -45.0*p["turn"]
            if p["id"] in MESHES:
                actor = spawn(MESHES[p["id"]], p["key"], point(p["x"], p["y"], p["z"]), ue.Rotator(yaw=yaw))
                actor.set_actor_enable_collision(p["solid"] or p["kind"] == "ground_tile")
                for name in assets[p["id"]].get("gear", []):
                    if name not in MESHES:
                        ue.log_warning("Unresolved equipment " + name)
                        continue
                    layer = spawn(MESHES[name], p["key"] + "_" + name,
                                  point(p["x"], p["y"], p["z"]), ue.Rotator(yaw=yaw))
                    leader = actor.get_component_by_class(ue.SkeletalMeshComponent)
                    follower = layer.get_component_by_class(ue.SkeletalMeshComponent)
                    if leader and follower:
                        follower.set_leader_pose_component(leader)
                    layer.set_actor_enable_collision(False)
            elif p["id"]:
                block(p, dict(x=0, y=p["h"]/2, z=0, w=p["w"], h=p["h"], d=p["d"], color="#fd5189"), yaw, "Proxy_"+p["key"])
                ue.log_warning("Proxy for " + p["id"] + " at " + p["key"])
            for i, b in enumerate(p["parts"]):
                block(p, b, yaw, p["key"]+"_"+str(i))
        for m in DATA["markers"]:
            spawn(ue.PlayerStart if m["name"] == "Spawn" else ue.TargetPoint,
                  m["name"], point(m["x"], 1.05, m["z"]), ue.Rotator())
        view = DATA["camera"]
        az, el = math.radians(view["turn"]*45), math.radians(view["elevation"])
        camera = spawn(ue.CameraActor, "UltraCamera", point(50*math.sin(az)*math.cos(el),
                       1+50*math.sin(el), 50*math.cos(az)*math.cos(el)),
                       ue.Rotator(pitch=-view["elevation"], yaw=-45*view["turn"]))
        component = camera.get_component_by_class(ue.CameraComponent)
        component.set_editor_property("projection_mode", ue.CameraProjectionMode.ORTHOGRAPHIC)
        component.set_editor_property("ortho_width", 85400.0/view["ppu"])
        sun = spawn(ue.DirectionalLight, "UltraSun", point(-12, 18, 9), ue.Rotator(pitch=-52, yaw=30))
        sun.get_component_by_class(ue.DirectionalLightComponent).set_intensity(5*DATA["ambient"])
        for p in DATA["items"]:
            if p["id"] == "lamppost_a" and DATA["settings"]["time"] != "day":
                spawn(ue.PointLight, "Lamp_"+p["key"], point(p["x"], p["y"]+2.95, p["z"]), ue.Rotator())
    ue.log("Placed " + ROOT.name + ". Check scale, collision and spawn. Save as a new map when ready.")


if __name__ == "__main__":
    build()
