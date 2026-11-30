"""Make the people's bodies: MakeHuman (through MPFB 2) in Blender, on the pack's 23-bone skeleton.

Run from the repo root, without --factory-startup (MPFB must load as the installed extension):

  /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/people/make_people.py -- \
      --only bram --out public/humans

Options after `--`:
  --only ID[,ID]      make only these recipes (default: every recipe in people.json)
  --out DIR           where the GLBs go (default public/humans)
  --update-lock       add lock entries for asset files the lock does not hold yet (never changes an entry)
  --renders DIR       also save Workbench preview renders of each person there (not committed)
  --blend PATH        also save the finished scene as a .blend, for looking at in Blender

Each person's GLB (see tools/people/README.md and tests/people/humanFile.test.ts):
  - CharacterArmature holding the pack's 23 bones (named with dots, as public/characters/Casual_Male.glb does), with
    Foot.L/Foot.R under LowerLeg.L/LowerLeg.R. Every bone's rest direction is the pack's: the limbs are posed to it
    before the pose is applied as rest, the spine's joints are fitted to it, and every bone takes the pack's rest
    orientation.
  - Two skinned meshes on it, lod0 and lod1, each a primitive per part role (skin hair shirt trousers accent features
    eyes spare), with UVs and no images. lod0 has the morph targets blink and jaw, lod1 has blink.
  - Metres, feet on y = 0, facing +z.

Every MakeHuman file the body is built from must match its sha256 in tools/people/assets.lock.json, or the script
stops. The packs come from .cache/makehuman/ by way of tools/people/load_packs.py; nothing is downloaded here.
"""

import argparse
import hashlib
import json
import math
import os
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

from bl_ext.blender_org.mpfb.services import (  # noqa: E402
    AssetService, ExportService, FaceService, HumanService, LocationService, ObjectService, TargetService,
)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
RECIPES = os.path.join(HERE, "people.json")
LOCK = os.path.join(HERE, "assets.lock.json")
PACK_GLB = os.path.join(ROOT, "public", "characters", "Casual_Male.glb")

RIG = "game_engine"
ROLES = ["skin", "hair", "shirt", "trousers", "accent", "features", "eyes", "spare"]

# The pack's joints, parents first, and each one's parent in our skeleton: the pack's, except that the feet hang from
# the lower legs (the pack keeps them, as IK targets, under the root).
PARENT = {
    "Bone": None, "Body": "Bone", "Hips": "Body", "Abdomen": "Hips", "Torso": "Abdomen", "Neck": "Torso", "Head": "Neck",
    "Shoulder.L": "Torso", "UpperArm.L": "Shoulder.L", "LowerArm.L": "UpperArm.L", "Fist.L": "LowerArm.L",
    "Shoulder.R": "Torso", "UpperArm.R": "Shoulder.R", "LowerArm.R": "UpperArm.R", "Fist.R": "LowerArm.R",
    "UpperLeg.L": "Body", "LowerLeg.L": "UpperLeg.L", "Foot.L": "LowerLeg.L",
    "UpperLeg.R": "Body", "LowerLeg.R": "UpperLeg.R", "Foot.R": "LowerLeg.R",
    "PoleTarget.L": "Bone", "PoleTarget.R": "Bone",
}
JOINTS = list(PARENT)

# The joint each bone leads to (its rest direction is head to that joint). The others point along their own axis.
LEADS = {
    "Hips": "Abdomen", "Abdomen": "Torso", "Torso": "Neck", "Neck": "Head",
    "Shoulder.L": "UpperArm.L", "UpperArm.L": "LowerArm.L", "LowerArm.L": "Fist.L",
    "Shoulder.R": "UpperArm.R", "UpperArm.R": "LowerArm.R", "LowerArm.R": "Fist.R",
    "UpperLeg.L": "LowerLeg.L", "LowerLeg.L": "Foot.L", "UpperLeg.R": "LowerLeg.R", "LowerLeg.R": "Foot.R",
}

# The game_engine rig's weights, merged down to our bones (the design's call 1).
FINGERS = ["thumb", "index", "middle", "ring", "pinky"]
WEIGHT_MAP = {"Root": "Bone", "pelvis": "Hips", "spine_01": "Abdomen", "spine_02": "Torso", "spine_03": "Torso",
              "neck_01": "Neck", "head": "Head"}
for _s, _S in (("l", "L"), ("r", "R")):
    WEIGHT_MAP.update({
        "clavicle_" + _s: "Shoulder." + _S, "upperarm_" + _s: "UpperArm." + _S, "lowerarm_" + _s: "LowerArm." + _S,
        "hand_" + _s: "Fist." + _S, "thigh_" + _s: "UpperLeg." + _S, "calf_" + _s: "LowerLeg." + _S,
        "foot_" + _s: "Foot." + _S, "ball_" + _s: "Foot." + _S,
    })
    for _f in FINGERS:
        for _k in ("01", "02", "03"):
            WEIGHT_MAP["%s_%s_%s" % (_f, _k, _s)] = "Fist." + _S

# The glTF exporter writes Blender's (x, y, z) as (x, z, -y): Blender's -Y front is glTF's +z.
GLTF_FROM_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
BLENDER_FROM_GLTF = GLTF_FROM_BLENDER.inverted()

JAW_DEGREES = 20.0            # the jaw morph opens the jaw this far
# Where the morphs may move anything (controller ruling R8): the jaw only below the eyes and within JAW_REACH of the
# Head joint, the blink only within BLINK_REACH of an eye's centre, the hair never. Deltas fade to nothing over
# MORPH_FADE, ending MORPH_MARGIN inside those bounds, and any delta under MORPH_FLOOR is dropped.
JAW_REACH = 0.18
BLINK_REACH = 0.08
MORPH_FADE = 0.005
MORPH_MARGIN = 0.002
MORPH_FLOOR = 0.0005
BLINK_KEYS = ("eyeBlinkLeft", "eyeBlinkRight")
FACE_UNITS = BLINK_KEYS + ("jawOpen",)


def log(*parts):
    print("[make_people]", *parts, flush=True)


# --- the lock ---------------------------------------------------------------------------------------------------------

def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


class Lock:
    """The asset lock: every MakeHuman file a body is built from must be here with its sha256 (licence CC0)."""

    def __init__(self, path, update):
        self.path, self.update = path, update
        with open(path, encoding="utf-8") as f:
            self.entries = json.load(f)
        self.by_id = {e["id"]: e for e in self.entries}
        self.added = []

    def check(self, asset_id, pack, root, rel):
        """Refuses the file root/rel unless the lock holds asset_id for it with its sha256 (or --update-lock adds it)."""
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            sys.exit("missing asset file %s (%s) - load the packs, see tools/people/README.md" % (rel, asset_id))
        digest = sha256(path)
        entry = self.by_id.get(asset_id)
        if entry is None:
            if not self.update:
                sys.exit("%s (%s/%s) is not in the asset lock; rerun with --update-lock to add it" % (asset_id, pack, rel))
            entry = {"id": asset_id, "pack": pack, "file": rel, "sha256": digest, "licence": "CC0", "source": "makehuman"}
            self.entries.append(entry)
            self.by_id[asset_id] = entry
            self.added.append(asset_id)
            return path
        if entry.get("licence") != "CC0":
            sys.exit("%s is locked as %s; only CC0 may be used" % (asset_id, entry.get("licence")))
        if entry["pack"] != pack or entry["file"] != rel or entry["sha256"] != digest:
            sys.exit("%s does not match its lock entry (pack %s, file %s, sha256 %s)" % (asset_id, pack, rel, digest))
        return path

    def ours(self, asset_id, what):
        """A garment we make in this script: locked as source ours, CC0, with no sha256."""
        entry = self.by_id.get(asset_id)
        if entry is None:
            if not self.update:
                sys.exit("%s is not in the asset lock; rerun with --update-lock to add it" % asset_id)
            entry = {"id": asset_id, "pack": "ours", "file": what, "sha256": None, "licence": "CC0", "source": "ours"}
            self.entries.append(entry)
            self.by_id[asset_id] = entry
            self.added.append(asset_id)
        elif entry.get("source") != "ours" or entry.get("licence") != "CC0":
            sys.exit("%s must be locked as source ours, CC0" % asset_id)

    def save(self):
        if self.added:
            with open(self.path, "w", encoding="utf-8") as f:
                json.dump(self.entries, f, indent=2)
                f.write("\n")
            log("lock: added", ", ".join(self.added))


# --- the pack's skeleton ------------------------------------------------------------------------------------------------

def read_pack_skeleton(path):
    """The pack's bind pose, from its inverse bind matrices: each joint's world matrix in Blender's axes, and its height."""
    with open(path, "rb") as f:
        data = f.read()
    json_len = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + json_len])
    bin_start = 20 + json_len + 8
    skin = gltf["skins"][0]
    acc = gltf["accessors"][skin["inverseBindMatrices"]]
    view = gltf["bufferViews"][acc["bufferView"]]
    offset = bin_start + view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    floats = struct.unpack_from("<%df" % (16 * acc["count"]), data, offset)
    world = {}
    for k, node in enumerate(skin["joints"]):
        ibm = Matrix([[floats[16 * k + c * 4 + r] for c in range(4)] for r in range(4)])
        world[gltf["nodes"][node]["name"]] = BLENDER_FROM_GLTF @ ibm.inverted()
    low, high = math.inf, -math.inf
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            pos = gltf["accessors"][prim["attributes"]["POSITION"]]
            low, high = min(low, pos["min"][1]), max(high, pos["max"][1])
    return world, high - low


def rest_directions(world):
    """Each pack joint's rest direction, in Blender's axes: to the joint it leads to, or along its own axis."""
    out = {}
    for j in JOINTS:
        if j in LEADS:
            out[j] = (world[LEADS[j]].translation - world[j].translation).normalized()
        else:
            out[j] = (world[j].to_3x3() @ Vector((0, 1, 0))).normalized()
    return out


# --- scene helpers ------------------------------------------------------------------------------------------------------

def reset_scene():
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.node_groups,
                 bpy.data.cameras, bpy.data.lights):
        for block in list(coll):
            coll.remove(block)


def activate(obj, *others):
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in (obj,) + others:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obj


def tris(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def coords(seq, n):
    a = np.empty(n * 3, dtype=np.float64)
    seq.foreach_get("co", a)
    return a.reshape(n, 3)


def group_weights(obj, name):
    """One vertex group's weight on every vertex (0 where it is not)."""
    w = np.zeros(len(obj.data.vertices))
    g = obj.vertex_groups.get(name)
    if g is None:
        return w
    for v in obj.data.vertices:
        for e in v.groups:
            if e.group == g.index:
                w[v.index] = e.weight
    return w


def set_group(obj, name, weights):
    g = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
    for i, w in enumerate(weights):
        if w > 0:
            g.add([i], float(w), "REPLACE")
    return g


# --- shape keys: only blink and jaw ---------------------------------------------------------------------------------------

def key_table(obj):
    """The object's shape keys as {name: coords}, Basis first."""
    me = obj.data
    n = len(me.vertices)
    if not me.shape_keys:
        return {"Basis": coords(me.vertices, n)}
    return {kb.name: coords(kb.data, n) for kb in me.shape_keys.key_blocks}


def write_keys(obj, table):
    """Replaces the object's shape keys with table (Basis first), and its vertices with Basis."""
    me = obj.data
    if me.shape_keys:
        obj.shape_key_clear()
    me.vertices.foreach_set("co", table["Basis"].ravel())
    for name, co in table.items():
        kb = obj.shape_key_add(name=name, from_mix=False)
        kb.data.foreach_set("co", co.ravel())
        kb.value = 0.0  # at rest: the eyes open, the jaw shut (the GLB's default morph weights)
    me.update()


def keep_face_keys(obj, jaw_scale):
    """Keeps eyeBlinkLeft + eyeBlinkRight as blink and jawOpen (scaled to JAW_DEGREES) as jaw; drops every other key."""
    t = key_table(obj)
    basis = t["Basis"]
    blink = basis.copy()
    for k in BLINK_KEYS:
        if k in t:
            blink += t[k] - basis
    jaw = basis + (t["jawOpen"] - basis) * jaw_scale if "jawOpen" in t else basis.copy()
    write_keys(obj, {"Basis": basis, "blink": blink, "jaw": jaw})


def jaw_scale(body):
    """
    The factor that makes jawOpen open the jaw JAW_DEGREES. The angle is the rotation, side on, that best carries the
    jaw's moving vertices (those moving at least half the most) from shut to open: a fit, so no pivot is needed.
    """
    t = key_table(body)
    d = np.linalg.norm(t["jawOpen"] - t["Basis"], axis=1)
    sel = d >= 0.5 * d.max()
    p = t["Basis"][sel][:, 1:3]
    q = t["jawOpen"][sel][:, 1:3]
    p = p - p.mean(0)
    q = q - q.mean(0)
    angle = abs(math.degrees(math.atan2((p[:, 0] * q[:, 1] - p[:, 1] * q[:, 0]).sum(), (p * q).sum())))
    log("jawOpen opens the jaw %.1f degrees (fitted on %d vertices); scaled by %.3f to %.0f"
        % (angle, int(sel.sum()), JAW_DEGREES / angle, JAW_DEGREES))
    return JAW_DEGREES / angle


def eye_centres(eyes):
    """Each eyeball's centre (x > 0 first): the sphere fitted, least squares, to that eye's vertices."""
    co = coords(eyes.data.vertices, len(eyes.data.vertices))
    out = []
    for side in (co[:, 0] > 0, co[:, 0] < 0):
        p = co[side]
        # |p|^2 = 2 p.c + (r^2 - |c|^2): linear in c and the constant.
        sol = np.linalg.lstsq(np.c_[2 * p, np.ones(len(p))], (p * p).sum(1), rcond=None)[0]
        out.append(sol[:3])
    return np.array(out)


def localise_keys(obj, centres, head, still=False, hard=False):
    """
    Keeps each morph where it belongs (R8, see JAW_REACH): the jaw's deltas only below the eyes' centres and near the
    Head joint, the blink's only near an eye, both faded to nothing at the bounds; `still` vertices (True for all, or a
    per-vertex mask: the hair) never move. `hard` keeps or drops each delta whole, for a check after decimation, which
    can carry a small delta just past a bound. Returns how many vertices it changed.
    """
    t = key_table(obj)
    if len(t) == 1:
        return 0
    base = t["Basis"]
    r_eye = np.linalg.norm(base[:, None, :] - centres[None, :, :], axis=2).min(axis=1)
    r_head = np.linalg.norm(base - np.asarray(head), axis=1)

    def room(r):
        w = np.clip((r - MORPH_MARGIN) / MORPH_FADE, 0.0, 1.0)
        return (w > 0).astype(float) if hard else w

    weight = {"blink": room(BLINK_REACH - r_eye),
              "jaw": room(centres[:, 2].mean() - base[:, 2]) * room(JAW_REACH - r_head)}
    still = np.full(len(base), still) if isinstance(still, bool) else np.asarray(still, dtype=bool)
    changed = np.zeros(len(base), dtype=bool)
    for k in t:
        if k == "Basis":
            continue
        d = t[k] - base
        kept = d * weight.get(k, np.ones(len(base)))[:, None]
        kept[np.linalg.norm(kept, axis=1) < MORPH_FLOOR] = 0.0
        kept[still] = 0.0
        changed |= np.linalg.norm(kept - d, axis=1) > 0
        t[k] = base + kept
    write_keys(obj, t)
    return int(changed.sum())


# --- building the human with MPFB -----------------------------------------------------------------------------------------

def asset_file(lock, asset_id, subdir, ext):
    """Locks and returns an asset's file, as MPFB finds it in the loaded packs (pack makehuman_system_assets)."""
    path = AssetService.find_asset_absolute_path("%s/%s.%s" % (asset_id, asset_id, ext), subdir)
    if path is None:
        sys.exit("MPFB cannot find %s/%s.%s - load the packs, see tools/people/README.md" % (subdir, asset_id, ext))
    user = LocationService.get_user_data()
    rel = os.path.relpath(path, user).replace(os.sep, "/")
    entry_id = asset_id if ext in ("mhclo", "proxy") else "%s.%s" % (asset_id, ext)
    return lock.check(entry_id, "makehuman_system_assets", user, rel)


def lock_asset(lock, asset_id, subdir):
    mhclo = asset_file(lock, asset_id, subdir, "mhclo")
    asset_file(lock, asset_id, subdir, "obj")
    return mhclo


def lock_target(lock, name):
    """A target file: MPFB's own (pack mpfb) or a loaded pack's (faceunits from faceunits01)."""
    data = LocationService.get_mpfb_data()
    for ext in (".target.gz", ".target"):
        rel = "targets/" + name + ext
        if os.path.isfile(os.path.join(data, rel)):
            return lock.check("target:" + name, "mpfb", data, rel)
    user = LocationService.get_user_data()
    for ext in (".target", ".target.gz"):
        rel = "targets/" + name + ext
        if os.path.isfile(os.path.join(user, rel)):
            return lock.check("target:" + name, "faceunits01", user, rel)
    sys.exit("no target file for " + name)


def build_human(recipe, lock):
    """MPFB: the human with its macros and targets, the game_engine rig, then its clothes, hair, eyes, brows and lashes."""
    data = LocationService.get_mpfb_data()
    lock.check("mpfb:base.obj", "mpfb", data, "3dobjs/base.obj")
    lock.check("mpfb:rig.%s.json" % RIG, "mpfb", data, "rigs/standard/rig.%s.json" % RIG)
    lock.check("mpfb:weights.%s.json" % RIG, "mpfb", data, "rigs/standard/weights.%s.json" % RIG)

    m = recipe["macros"]
    macros = {k: m[k] for k in ("gender", "age", "muscle", "weight", "proportions", "height")}
    macros.update({"cupsize": 0.5, "firmness": 0.5,
                   "race": {"african": m["african"], "asian": m["asian"], "caucasian": m["caucasian"]}})
    basemesh = HumanService.create_human(scale=0.1, macro_detail_dict=macros)
    for name, weight in TargetService.calculate_target_stack_from_macro_info_dict(macros):
        lock_target(lock, name)
    for t in recipe["targets"]:
        TargetService.load_target(basemesh, lock_target(lock, t["path"]), weight=t["weight"])

    if recipe.get("skin"):
        # The skin whose tone agrees with the palette's. Its images are stripped from the GLB (the game paints skin).
        skin = AssetService.find_asset_absolute_path("%s/%s.mhmat" % (recipe["skin"], recipe["skin"]), "skins")
        if skin is None:
            sys.exit("MPFB cannot find skin " + recipe["skin"])
        user = LocationService.get_user_data()
        lock.check(recipe["skin"], "makehuman_system_assets", user, os.path.relpath(skin, user).replace(os.sep, "/"))
        HumanService.set_character_skin(skin, basemesh, skin_type="GAMEENGINE", material_instances=False)

    rig = HumanService.add_builtin_rig(basemesh, RIG, import_weights=True)

    def add(asset_id, subdir, kind):
        path = lock_asset(lock, asset_id, subdir)
        return HumanService.add_mhclo_asset(path, basemesh, asset_type=kind, subdiv_levels=0, material_type="GAMEENGINE")

    parts = {"clothes": []}
    proxy = recipe.get("lod", {}).get("lod1", {}).get("proxy")
    if proxy:
        # LOD1's body: a MakeHuman proxy, added before the clothes so their delete groups reach it too.
        path = asset_file(lock, proxy, "proxymeshes", "proxy")
        asset_file(lock, proxy, "proxymeshes", "obj")
        parts["proxy"] = HumanService.add_mhclo_asset(path, basemesh, asset_type="Proxymeshes", subdiv_levels=0,
                                                      material_type="NONE")
    for asset_id in recipe["clothes"]:
        if asset_id in recipe.get("made", {}):
            continue
        parts["clothes"].append(add(asset_id, "clothes", "Clothes"))
    hair = recipe["hair"]
    parts["hair_source"] = add(hair if isinstance(hair, str) else hair["shell"]["from"], "hair", "Hair")
    parts["eyes"] = add(recipe["eyes"], "eyes", "Eyes")
    parts["eyebrows"] = add(recipe["eyebrows"], "eyebrows", "Eyebrows")
    parts["eyelashes"] = add(recipe["eyelashes"], "eyelashes", "Eyelashes")
    HumanService.refit(basemesh)
    return basemesh, rig, parts


def export_copy(basemesh, parts, lock):
    """The export copy: targets baked, the blink and jaw face units loaded and carried onto the assets, masks baked."""
    names = {k: (v.name if not isinstance(v, list) else [x.name for x in v]) for k, v in parts.items()}
    copy = ExportService.create_character_copy(basemesh, name_suffix="_export")
    body = ObjectService.find_object_of_type_amongst_nearest_relatives(copy)
    TargetService.bake_targets(body)
    for unit in FACE_UNITS:  # from faceunits01, by the locked file itself
        TargetService.load_target(body, lock_target(lock, "faceunits/" + unit), weight=0.0, name=unit)
    FaceService.interpolate_targets(body)
    proxy = ObjectService.find_object_of_type_amongst_nearest_relatives(body, "Proxymeshes")
    if proxy is not None:
        # MPFB bakes a proxy's masks with a plain apply, which refuses a mesh with shape keys: keep them ourselves.
        masks = [mod.name for mod in proxy.modifiers if mod.type == "MASK"]
        activate(proxy)
        ExportService._apply_modifiers_keep_shapekeys(proxy, masks)
        for mod in list(proxy.modifiers):
            if mod.type == "MASK":
                proxy.modifiers.remove(mod)
    ExportService.bake_modifiers_remove_helpers(body, bake_masks=True, bake_subdiv=False, remove_helpers=True,
                                                also_proxy=False)
    # Drop the originals; keep the copy.
    originals = {basemesh.name, basemesh.parent.name}
    originals |= {o.name for o in bpy.data.objects if o.parent in (basemesh, basemesh.parent)}
    for name in originals:
        if not name.endswith("_export"):
            bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
    found = {}
    for k, v in names.items():
        if isinstance(v, list):
            found[k] = [bpy.data.objects[x + "_export"] for x in v]
        else:
            found[k] = bpy.data.objects[v + "_export"]
    for o in [body] + [o for o in bpy.data.objects if o.type == "MESH" and o is not body]:
        for mod in list(o.modifiers):
            if mod.type != "ARMATURE":
                o.modifiers.remove(mod)
    return copy, body, found


# --- shells: the hair, and the vest ---------------------------------------------------------------------------------------

def neighbours(me):
    out = [[] for _ in me.vertices]
    for e in me.edges:
        a, b = e.vertices
        out[a].append(b)
        out[b].append(a)
    return out


def relax_edge(obj, faces, rounds, amount=0.5):
    """
    Smooths the edge of a region of faces: each vertex on its edge moves towards the middle of its two neighbours along
    the edge, `rounds` times, so a region cut along a quad grid has a smooth edge, not a staircase. Every shape key moves
    with it.
    """
    if rounds <= 0:
        return
    me = obj.data
    region = set(faces)
    count = {}
    for p in me.polygons:
        inside = p.index in region
        for ek in p.edge_keys:
            r, a = count.get(ek, (0, 0))
            count[ek] = (r + (1 if inside else 0), a + 1)
    nb = {}
    for (a, b), (r, _) in count.items():
        if r == 1:
            nb.setdefault(a, []).append(b)
            nb.setdefault(b, []).append(a)
    verts = [v for v, ns in nb.items() if len(ns) == 2]
    t = key_table(obj)
    for _ in range(rounds):
        co = t["Basis"]
        disp = {v: amount * ((co[nb[v][0]] + co[nb[v][1]]) / 2 - co[v]) for v in verts}
        for k in t:
            for v, d in disp.items():
                t[k][v] += d
    write_keys(obj, t)


def shell(obj, faces, thickness, name, rim=True, relax=0):
    """
    A shell over some of obj's faces: a copy of those faces pushed out along their normals by thickness (per vertex),
    with a rim from its edge back down to obj's surface, so it reads as solid from every side. It keeps obj's UVs,
    weights and shape keys (each vertex keeps its source's deltas).
    """
    me = obj.data
    n = len(me.vertices)
    normals = np.empty(n * 3)
    me.vertices.foreach_get("normal", normals)
    offset = normals.reshape(n, 3) * np.asarray(thickness)[:, None]
    new = obj.copy()
    new.data = me.copy()
    new.name = new.data.name = name
    for c in obj.users_collection:
        c.objects.link(new)
    relax_edge(new, faces, relax)
    keep = set(faces)
    bm = bmesh.new()
    bm.from_mesh(new.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    shapes = list(bm.verts.layers.shape.values())
    deform = bm.verts.layers.deform.active
    uv = bm.loops.layers.uv.active
    # Indices match the mesh's until something is deleted: push out first, then cut.
    origin = {}
    for v in bm.verts:
        d = Vector(offset[v.index])
        origin[v] = v.co.copy()
        v.co += d
        for sl in shapes:
            v[sl] = v[sl] + d
    drop = [f for f in bm.faces if f.index not in keep]
    bmesh.ops.delete(bm, geom=drop, context="FACES_ONLY")
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    if rim:
        edges = [e for e in bm.edges if e.is_boundary]
        low = {}
        for e in edges:
            for v in e.verts:
                if v not in low:
                    w = bm.verts.new(origin[v])
                    lift = v.co - origin[v]
                    for sl in shapes:
                        w[sl] = v[sl] - lift
                    if deform is not None:
                        w[deform] = v[deform]
                    low[v] = w
        for e in edges:
            f0 = e.link_faces[0]
            # Wind the rim face against the shell face beside it, so both face out.
            loop = next(lp for lp in f0.loops if lp.edge == e)
            a, b = loop.vert, loop.link_loop_next.vert
            f = bm.faces.new((b, a, low[a], low[b]))
            f.material_index = f0.material_index
            f.smooth = True
            if uv is not None:
                ua = loop[uv].uv.copy()
                ub = loop.link_loop_next[uv].uv.copy()
                for lp, val in zip(f.loops, (ub, ua, ua, ub)):
                    lp[uv].uv = val
    bm.to_mesh(new.data)
    bm.free()
    new.data.update()
    return new


def smooth_mask(me, mask, allowed, rounds):
    """
    A vertex mask with its edge smoothed: the mask as 0/1, averaged with its neighbours `rounds` times, kept where it is
    at least a half (and `allowed`). Notches and specks one or two faces wide go; the edge runs round, not stepped.
    """
    nb = neighbours(me)
    f = mask.astype(float)
    for _ in range(rounds):
        g = f.copy()
        for i, ns in enumerate(nb):
            if ns and allowed[i]:
                g[i] = 0.5 * f[i] + 0.5 * float(np.mean(f[ns]))
        f = g
    return (f >= 0.5) & allowed


def hair_shell(body, source, params):
    """
    Short hair as an opaque shell (no alpha cards): the scalp the MakeHuman haircut `from` covers, pushed out to that
    haircut's outer surface (times `scale`, clamped to [min, max] metres, eased to min at the hairline), with a rim.
    The scalp under it is removed from the body.
    """
    me = body.data
    n = len(me.vertices)
    deps = bpy.context.evaluated_depsgraph_get()
    src = source.evaluated_get(deps).to_mesh()
    tree = BVHTree.FromPolygons([v.co.copy() for v in src.vertices], [p.vertices[:] for p in src.polygons])
    source.evaluated_get(deps).to_mesh_clear()
    head = group_weights(body, "Head") if body.vertex_groups.get("Head") else group_weights(body, "head")
    reach = params.get("reach", 0.05)
    depth = np.zeros(n)
    for v in me.vertices:
        if head[v.index] < 0.5:
            continue
        normal = v.normal.normalized()
        origin = v.co + normal * 0.0005
        far = 0.0
        for _ in range(24):
            hit, _, _, _ = tree.ray_cast(origin, normal, reach)
            if hit is None:
                break
            far = (hit - v.co).length
            if far >= reach:
                break
            origin = hit + normal * 0.0005
        depth[v.index] = far
    covered = smooth_mask(me, depth > 0, head >= 0.5, params.get("soften", 10))
    faces = [p.index for p in me.polygons if all(covered[i] for i in p.vertices)]
    inside = np.zeros(n, dtype=bool)
    for p in faces:
        for i in me.polygons[p].vertices:
            inside[i] = True
    # Thickness: the haircut's depth, scaled and clamped, smoothed, and eased down to min over the hairline's rings.
    t = np.clip(depth * params.get("scale", 0.6), params["min"], params["max"])
    nb = neighbours(me)
    for _ in range(8):
        t2 = t.copy()
        for i in np.nonzero(inside)[0]:
            ns = [j for j in nb[i] if inside[j]]
            if ns:
                t2[i] = 0.5 * t[i] + 0.5 * np.mean(t[ns])
        t = t2
    # The hairline: region vertices that also touch a face outside the region.
    total = np.zeros(n, dtype=int)
    for p in me.polygons:
        for i in p.vertices:
            total[i] += 1
    within = np.zeros(n, dtype=int)
    for p in faces:
        for i in me.polygons[p].vertices:
            within[i] += 1
    edge = inside & (within < total)
    ring = edge.copy()
    for k, ease in enumerate((0.0, 0.35, 0.7)):
        for i in np.nonzero(ring)[0]:
            t[i] = params["min"] + ease * (t[i] - params["min"])
        nxt = np.zeros(n, dtype=bool)
        for i in np.nonzero(ring)[0]:
            for j in nb[i]:
                if inside[j] and not ring[j] and not edge[j]:
                    nxt[j] = True
        edge |= ring
        ring = nxt
    relax_edge(body, faces, params.get("relax", 3))
    hair = shell(body, faces, t, "hair", rim=True)
    keys = key_table(hair)
    write_keys(hair, {k: keys["Basis"] for k in keys})  # the hair is still: no scalp delta rides on it
    scalp = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [me.polygons[f].vertices[:] for f in faces])
    remove_faces(body, faces)
    log("hair shell from %s: %d faces of scalp, %d triangles with its rim" % (params["from"], len(faces), tris(hair)))
    return hair, scalp


def remove_under(obj, surface, within):
    """Removes obj's faces that lie on `surface` (a BVH), every vertex within `within` metres of it."""
    me = obj.data
    near = np.zeros(len(me.vertices), dtype=bool)
    for v in me.vertices:
        hit = surface.find_nearest(v.co, within)
        near[v.index] = hit[0] is not None
    faces = [p.index for p in me.polygons if all(near[i] for i in p.vertices)]
    remove_faces(obj, faces)
    log("%s: %d faces under the hair removed" % (obj.name, len(faces)))


def remove_faces(obj, faces):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    drop = set(faces)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in drop], context="FACES_ONLY")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def components(obj):
    """The mesh's connected pieces, each a set of vertex indices."""
    nb = neighbours(obj.data)
    seen = np.zeros(len(nb), dtype=bool)
    out = []
    for s in range(len(nb)):
        if seen[s]:
            continue
        stack, piece = [s], set()
        seen[s] = True
        while stack:
            i = stack.pop()
            piece.add(i)
            for j in nb[i]:
                if not seen[j]:
                    seen[j] = True
                    stack.append(j)
        out.append(piece)
    return out


def split_top(suit):
    """A suit's top and bottom: its upper piece (the shirt) and the rest (the trousers), as face lists."""
    me = suit.data
    z = coords(me.vertices, len(me.vertices))[:, 2]
    pieces = components(suit)
    top = max(pieces, key=lambda p: max(z[i] for i in p))
    shirt = [p.index for p in me.polygons if p.vertices[0] in top]
    trousers = [p.index for p in me.polygons if p.vertices[0] not in top]
    return shirt, trousers


def work_vest(suit, shirt_faces, rig, params):
    """
    A work vest (ours, modelled here): the shirt's body without its sleeves (the armholes are where the arm's weight
    takes over), a neckline round the neck, open in a V down the front, stopping above the shirt's hem; pushed out from
    the shirt, with a rim at every edge.
    """
    me = suit.data
    n = len(me.vertices)
    co = coords(me.vertices, n)
    arm = sum(group_weights(suit, g + s) for g in ("upperarm_", "lowerarm_", "hand_") for s in ("l", "r"))
    shirt_verts = sorted({i for f in shirt_faces for i in me.polygons[f].vertices})
    hem = min(co[i, 2] for i in shirt_verts)
    neck = rig.data.bones["neck_01"].head_local
    low = hem + params["hemUp"]
    chest = low + 0.55 * (neck.z - low)

    def keep(i):
        x, y, z = co[i]
        if z < low or arm[i] > params["armhole"]:
            return False
        if math.hypot(x - neck.x, y - neck.y) < params["neckline"] and z > neck.z - params["neckDrop"]:
            return False
        if y < neck.y:  # the front (he faces -y): open down the middle, wider into a V above the chest
            half = params["opening"] + params["vee"] * max(0.0, (z - chest) / max(1e-6, neck.z - chest))
            if abs(x) < half:
                return False
        return True

    in_shirt = np.zeros(n, dtype=bool)
    in_shirt[shirt_verts] = True
    ok = smooth_mask(me, np.array([keep(i) for i in range(n)]), in_shirt, params.get("soften", 3))
    faces = [f for f in shirt_faces if all(ok[i] for i in me.polygons[f].vertices)]
    t = np.full(n, params["thickness"])
    vest = shell(suit, faces, t, "vest", rim=True, relax=params.get("relax", 3))
    # Keep only the largest piece: stray islands at the armholes read as specks.
    pieces = components(vest)
    if len(pieces) > 1:
        big = max(pieces, key=len)
        remove_faces(vest, [p.index for p in vest.data.polygons if p.vertices[0] not in big])
    log("work vest: %d triangles" % tris(vest))
    return vest


# --- the pose: the pack's rest directions ---------------------------------------------------------------------------------

def rotate_pose_bone(pb, q, pivot=None):
    """Turns a pose bone by q about its head (or pivot), in armature space."""
    m = pb.matrix.copy()
    p = m.translation.copy() if pivot is None else pivot
    pb.matrix = Matrix.Translation(p) @ q.to_matrix().to_4x4() @ Matrix.Translation(-p) @ m
    bpy.context.view_layer.update()


def pose_to_pack(rig, dirs, recipe):
    """Poses the game_engine rig's limbs so each points as the pack's bone does at rest; the feet stay flat."""
    activate(rig)
    bpy.ops.object.mode_set(mode="POSE")
    pb = rig.pose.bones

    def head(name):
        return pb[name].head.copy()

    def align(bone, lead, target):
        cur = (head(lead) - head(bone)).normalized()
        rotate_pose_bone(pb[bone], cur.rotation_difference(target))

    def keep(names):
        return {nm: pb[nm].matrix.to_3x3().copy() for nm in names}

    def restore(saved):
        for nm, rot in saved.items():
            m = rot.to_4x4()
            m.translation = pb[nm].head
            pb[nm].matrix = m
            bpy.context.view_layer.update()

    hands = recipe.get("hands", {})
    for s, S in (("l", "L"), ("r", "R")):
        feet = keep(["foot_" + s, "ball_" + s])
        align("thigh_" + s, "calf_" + s, dirs["UpperLeg." + S])
        align("calf_" + s, "foot_" + s, dirs["LowerLeg." + S])
        restore(feet)
        align("upperarm_" + s, "lowerarm_" + s, dirs["UpperArm." + S])
        align("lowerarm_" + s, "hand_" + s, dirs["LowerArm." + S])
        # The hand lies along the pack's fist, palm down (thumb forward, as the pack's T-pose has it).
        hand = pb["hand_" + s]
        axis = (hand.tail - hand.head).normalized()
        rotate_pose_bone(hand, axis.rotation_difference(dirs["Fist." + S]))
        axis = dirs["Fist." + S]
        across = head("index_01_" + s) - head("pinky_01_" + s)
        want = Vector((0, -1, 0))
        a = (across - axis * across.dot(axis)).normalized()
        b = (want - axis * want.dot(axis)).normalized()
        angle = a.angle(b)
        if a.cross(b).dot(axis) < 0:
            angle = -angle
        rotate_pose_bone(hand, Quaternion(axis, angle))
        # A relaxed hand: the thumb drawn in beside the index finger, each finger joint bent a little to the palm.
        thumb = pb["thumb_01_" + s]
        d = (thumb.tail - thumb.head).normalized()
        index = (pb["index_01_" + s].tail - pb["index_01_" + s].head).normalized()
        toward = d.lerp(index, hands.get("thumbIn", 0.5)).normalized()
        rotate_pose_bone(thumb, d.rotation_difference(toward))
        down = Vector((0, 0, -1))
        for f in FINGERS[1:]:
            for k, deg in zip(("01", "02", "03"), hands.get("bend", [12, 18, 10])):
                bone = pb["%s_%s_%s" % (f, k, s)]
                d = (bone.tail - bone.head).normalized()
                ax = d.cross(down)
                if ax.length > 1e-6 and deg:
                    rotate_pose_bone(bone, Quaternion(ax.normalized(), math.radians(deg)))
    bpy.ops.object.mode_set(mode="OBJECT")


def apply_pose_keep_keys(rig, meshes):
    """Bakes the rig's pose into each mesh, keeping every shape key (posed with it), then makes the pose the rest."""
    deps = bpy.context.evaluated_depsgraph_get()
    for obj in meshes:
        me = obj.data
        n = len(me.vertices)
        names = [kb.name for kb in me.shape_keys.key_blocks] if me.shape_keys else ["Basis"]
        posed = {}
        for name in names:
            if me.shape_keys:
                for kb in me.shape_keys.key_blocks:
                    kb.value = 1.0 if (kb.name == name and name != "Basis") else 0.0
            obj.update_tag()
            deps = bpy.context.evaluated_depsgraph_get()
            ev = obj.evaluated_get(deps)
            tmp = ev.to_mesh()
            if len(tmp.vertices) != n:
                sys.exit("%s changed its vertex count when posed" % obj.name)
            posed[name] = coords(tmp.vertices, n)
            ev.to_mesh_clear()
        for mod in list(obj.modifiers):
            if mod.type == "ARMATURE":
                obj.modifiers.remove(mod)
        write_keys(obj, posed) if me.shape_keys else me.vertices.foreach_set("co", posed["Basis"].ravel())
        me.update()
    activate(rig)
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")


# --- our skeleton ---------------------------------------------------------------------------------------------------------

def fit_chain(points, dirs):
    """
    Joints p0..pk along fixed directions (p[i+1] = p[i] + l[i] dirs[i]) as near as least squares gets them to points.
    """
    k = len(dirs)
    rows, rhs = [], []
    for i, q in enumerate(points):
        for axis in range(3):
            row = [0.0] * (3 + k)
            row[axis] = 1.0
            for j in range(i):
                row[3 + j] = dirs[j][axis]
            rows.append(row)
            rhs.append(q[axis])
    sol = np.linalg.lstsq(np.array(rows), np.array(rhs), rcond=None)[0]
    out = [Vector(sol[:3])]
    for j in range(k):
        out.append(out[-1] + Vector(dirs[j]) * sol[3 + j])
    return out


def joint_positions(rig, pack_world, pack_height, dirs, height):
    """Where our 23 joints go on this body (Blender's axes, metres)."""
    bones = rig.data.bones

    def h(name):
        return bones[name].head_local.copy()

    scale = height / pack_height
    pack = {j: pack_world[j].translation for j in JOINTS}
    J = {"Bone": Vector((0, 0, 0))}
    spine = fit_chain([h("pelvis"), h("spine_01"), h("spine_02"), h("neck_01"), h("head")],
                      [dirs["Hips"], dirs["Abdomen"], dirs["Torso"], dirs["Neck"]])
    for name, p in zip(("Hips", "Abdomen", "Torso", "Neck", "Head"), spine):
        J[name] = p
    J["Body"] = J["Hips"] + (pack["Body"] - pack["Hips"]) * scale
    for s, S in (("l", "L"), ("r", "R")):
        J["UpperArm." + S] = h("upperarm_" + s)
        J["LowerArm." + S] = h("lowerarm_" + s)
        J["Fist." + S] = h("hand_" + s)
        # The shoulder joint lies on the pack's shoulder line back from the arm, as near the clavicle's head as it gets.
        along = (h("upperarm_" + s) - h("clavicle_" + s)).dot(dirs["Shoulder." + S])
        J["Shoulder." + S] = h("upperarm_" + s) - dirs["Shoulder." + S] * along
        J["UpperLeg." + S] = h("thigh_" + s)
        J["LowerLeg." + S] = h("calf_" + s)
        J["Foot." + S] = h("foot_" + s)
        J["PoleTarget." + S] = J["LowerLeg." + S] + (pack["PoleTarget." + S] - pack["LowerLeg." + S]) * scale
    return J


def build_armature(J, pack_world, dirs):
    """CharacterArmature: our 23 bones at the joints, each in the pack's rest orientation."""
    data = bpy.data.armatures.new("CharacterArmature")
    arm = bpy.data.objects.new("CharacterArmature", data)
    bpy.context.scene.collection.objects.link(arm)
    activate(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = data.edit_bones
    for j in JOINTS:
        b = eb.new(j)
        length = (J[LEADS[j]] - J[j]).length if j in LEADS else 0.1
        b.head = (0, 0, 0)
        b.tail = (0, max(length, 0.02), 0)
        rot = pack_world[j].to_3x3().normalized().to_quaternion().to_matrix().to_4x4()
        rot.translation = J[j]
        b.matrix = rot
        if PARENT[j]:
            b.parent = eb[PARENT[j]]
        b.use_connect = False
        b.use_deform = True
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def merge_weights(obj, arm):
    """The game_engine groups summed into our bones' groups (normalised); every other group goes."""
    me = obj.data
    n = len(me.vertices)
    index = {g.index: g.name for g in obj.vertex_groups}
    w = {j: np.zeros(n) for j in JOINTS}
    for v in me.vertices:
        for e in v.groups:
            target = WEIGHT_MAP.get(index[e.group])
            if target:
                w[target][v.index] += e.weight
    total = sum(w.values())
    total[total == 0] = 1.0
    for g in list(obj.vertex_groups):
        if not g.name.startswith("_"):  # _marks are the script's own, kept until the join
            obj.vertex_groups.remove(g)
    for j in JOINTS:
        set_group(obj, j, w[j] / total)
    unweighted = int(np.count_nonzero(sum(w.values()) == 0))
    if unweighted:
        log("warning: %s has %d vertices with no weight" % (obj.name, unweighted))
    obj.parent = arm
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm


# --- the LODs ---------------------------------------------------------------------------------------------------------------

def ear_vertices(obj):
    w = group_weights(obj, "_ears")
    return np.nonzero(w > 0.5)[0]


def decimate(obj, ratio, protect=None, factor=50.0):
    """
    Collapse-decimates obj to `ratio` of its faces, keeping its shape keys (carried through as vertex attributes, which
    the collapse interpolates). `protect` (a per-vertex 0..1 array) keeps those vertices from collapsing, 1 = keep.
    """
    if ratio >= 0.999:
        return
    me = obj.data
    n = len(me.vertices)
    names = []
    if me.shape_keys:
        t = key_table(obj)
        for name, co in t.items():
            if name == "Basis":
                continue
            a = me.attributes.new("sk_" + name, "FLOAT_VECTOR", "POINT")
            a.data.foreach_set("vector", (co - t["Basis"]).astype(np.float32).ravel())
            names.append(name)
        obj.shape_key_clear()
    mod = obj.modifiers.new("Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    mod.use_symmetry = True
    mod.symmetry_axis = "X"
    if protect is not None:
        g = set_group(obj, "_decimate", 1.0 - np.asarray(protect))
        mod.vertex_group = g.name
        mod.vertex_group_factor = factor
    activate(obj)
    bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    if obj.vertex_groups.get("_decimate"):
        obj.vertex_groups.remove(obj.vertex_groups["_decimate"])
    if names:
        m = len(me.vertices)
        base = coords(me.vertices, m)
        table = {"Basis": base}
        for name in names:
            d = np.empty(m * 3, dtype=np.float32)
            me.attributes["sk_" + name].data.foreach_get("vector", d)
            table[name] = base + d.reshape(m, 3)
            me.attributes.remove(me.attributes["sk_" + name])
        write_keys(obj, table)


def lift(obj, amount):
    """Pushes every vertex of obj out along its normal by amount (every shape key with it)."""
    if amount <= 0:
        return
    me = obj.data
    n = len(me.vertices)
    normals = np.empty(n * 3)
    me.vertices.foreach_get("normal", normals)
    d = normals.reshape(n, 3) * amount
    t = key_table(obj)
    for k in t:
        t[k] = t[k] + d
    write_keys(obj, t)


def key_motion(obj, name):
    t = key_table(obj)
    if name not in t:
        return np.zeros(len(obj.data.vertices))
    return np.linalg.norm(t[name] - t["Basis"], axis=1)


def duplicate(obj, name):
    new = obj.copy()
    new.data = obj.data.copy()
    new.name = new.data.name = name
    for c in obj.users_collection:
        c.objects.link(new)
    return new


def drop_key(obj, name):
    t = key_table(obj)
    t.pop(name, None)
    write_keys(obj, t)


# --- materials ----------------------------------------------------------------------------------------------------------------

def hex_rgba(h):
    h = h.lstrip("#")
    srgb = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return lin + [1.0], srgb + [1.0]


def role_materials(palette):
    """One plain material per role, coloured from the palette (the game tints by role; these only preview)."""
    colours = {"skin": "#c8a080", "hair": "#4a3020", "shirt": "#7a8a9a", "trousers": "#3a4450", "accent": "#303030",
               "features": "#1e1612", "eyes": "#e8e4dc", "spare": "#808080"}
    colours.update({k: v for k, v in (palette or {}).items() if k in colours})
    out = {}
    for role in ROLES:
        mat = bpy.data.materials.new(role)
        lin, srgb = hex_rgba(colours[role])
        mat.diffuse_color = lin
        if mat.node_tree is None:  # Blender before 5 makes node trees only on request
            mat.use_nodes = True
        nodes = mat.node_tree.nodes
        nodes.clear()
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
        outp = nodes.new("ShaderNodeOutputMaterial")
        mat.node_tree.links.new(bsdf.outputs["BSDF"], outp.inputs["Surface"])
        bsdf.inputs["Base Color"].default_value = lin
        bsdf.inputs["Roughness"].default_value = 0.8 if role != "eyes" else 0.2
        bsdf.inputs["Metallic"].default_value = 0.0
        out[role] = mat
    return out


def set_role(obj, mats, role, faces=None, others=None):
    """Gives obj's faces a role: all of them, or `faces` this role and the rest `others`."""
    me = obj.data
    me.materials.clear()
    me.materials.append(mats[role])
    if others:
        me.materials.append(mats[others])
        keep = set(faces)
        idx = [0 if p.index in keep else 1 for p in me.polygons]
        me.polygons.foreach_set("material_index", idx)
    else:
        me.polygons.foreach_set("material_index", [0] * len(me.polygons))


def preview_iris(obj, degrees, colour):
    """
    For the preview renders only, after the export: each eye's faces within `degrees` of straight ahead (from the
    eye's middle) take a dark preview material, so the renders do not show blank white eyes. The GLB keeps each whole
    eyeball in the eyes part (the game turns it, and draws its iris itself).
    """
    me = obj.data
    eyes = me.materials.find("eyes")
    faces = [p for p in me.polygons if p.material_index == eyes]
    if not faces:
        return
    ids = sorted({i for p in faces for i in p.vertices})
    co = np.array([tuple(me.vertices[i].co) for i in ids])
    left = co[:, 0] > 0
    middle = {True: Vector(co[left].mean(0)), False: Vector(co[~left].mean(0))}
    ahead = Vector((0, -1, 0))
    mat = bpy.data.materials.new("iris (preview only)")
    mat.diffuse_color = hex_rgba(colour)[0]
    slot = len(me.materials)
    me.materials.append(mat)
    for p in faces:
        c = Vector(p.center)
        if (c - middle[c.x > 0]).angle(ahead, math.pi) < math.radians(degrees):
            p.material_index = slot


def tidy_uvs(obj):
    """One UV layer, named UVMap, on every part, so the joined LOD has one UV set (TEXCOORD_0)."""
    me = obj.data
    if not me.uv_layers:
        sys.exit("%s has no UVs" % obj.name)
    active = me.uv_layers.active
    for layer in list(me.uv_layers):
        if layer != active:
            me.uv_layers.remove(layer)
    me.uv_layers[0].name = "UVMap"


def join(parts, name, keys):
    """Joins the parts into one mesh object called name, every part carrying exactly `keys` (after Basis)."""
    for p in parts:
        for g in list(p.vertex_groups):
            if g.name.startswith("_"):
                p.vertex_groups.remove(g)
        t = key_table(p)
        table = {"Basis": t["Basis"]}
        for k in keys:
            table[k] = t.get(k, t["Basis"])
        write_keys(p, table)
        tidy_uvs(p)
        for mod in list(p.modifiers):
            p.modifiers.remove(mod)
    activate(parts[0], *parts[1:])
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = obj.data.name = name
    # Merge material slots that point at the same role material.
    me = obj.data
    order, remap = [], []
    for m in me.materials:
        if m not in order:
            order.append(m)
        remap.append(order.index(m))
    idx = np.empty(len(me.polygons), dtype=np.int32)
    me.polygons.foreach_get("material_index", idx)
    idx = np.array(remap, dtype=np.int32)[idx]
    me.materials.clear()
    for m in order:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", idx)
    # Drop roles no face uses.
    used = set(idx.tolist())
    for k in reversed(range(len(order))):
        if k not in used:
            me.materials.pop(index=k)
            idx[idx > k] -= 1
    me.polygons.foreach_set("material_index", idx)
    return obj


# --- the person -----------------------------------------------------------------------------------------------------------------

def make_person(recipe, lock, args):
    reset_scene()
    pid = recipe["id"]
    log("making", pid)
    pack_world, pack_height = read_pack_skeleton(PACK_GLB)
    dirs = rest_directions(pack_world)

    basemesh, rig, parts = build_human(recipe, lock)
    copy, body, parts = export_copy(basemesh, parts, lock)
    rig = copy
    scale = jaw_scale(body)
    set_group(body, "_ears", group_weights(body, "ears"))
    proxy = parts.get("proxy")
    meshes = [body, parts["hair_source"], parts["eyes"], parts["eyebrows"], parts["eyelashes"]] + parts["clothes"]
    meshes += [proxy] if proxy else []
    for o in meshes:
        keep_face_keys(o, scale)

    # The hair shell, from the haircut's cover; the haircut itself goes.
    hair_params = recipe["hair"]["shell"] if isinstance(recipe["hair"], dict) else None
    if hair_params:
        hair, scalp = hair_shell(body, parts["hair_source"], hair_params)
        bpy.data.objects.remove(parts["hair_source"], do_unlink=True)
        if proxy:
            remove_under(proxy, scalp, hair_params.get("under", 0.008))
    else:
        hair = parts["hair_source"]

    # The clothes: the suit's top is the shirt and its bottom the trousers; shoes are accent; made garments are ours.
    mats = role_materials(recipe.get("palette"))
    garments = []
    suit = None
    for o in parts["clothes"]:
        if suit is None and "suit" in o.name:
            suit = o
    made = recipe.get("made", {})
    for asset_id, spec in made.items():
        lock.ours(asset_id, "tools/people/make_people.py")
        if spec["kind"] == "vest":
            shirt_faces, _ = split_top(suit)
            vest = work_vest(suit, shirt_faces, rig, spec)
            set_role(vest, mats, spec.get("role", "accent"))
            garments.append(vest)
    for o in parts["clothes"]:
        if o is suit:
            shirt_faces, _ = split_top(suit)
            set_role(o, mats, "shirt", shirt_faces, "trousers")
        else:
            set_role(o, mats, "accent")
    set_role(body, mats, "skin")
    if proxy:
        set_role(proxy, mats, "skin")
    set_role(hair, mats, "hair")
    set_role(parts["eyes"], mats, "eyes")
    set_role(parts["eyebrows"], mats, "features")
    set_role(parts["eyelashes"], mats, "features")
    lod0 = [body, hair, parts["eyes"], parts["eyebrows"], parts["eyelashes"]] + parts["clothes"] + garments
    every = lod0 + ([proxy] if proxy else [])
    for o in every:
        if not any(m.type == "ARMATURE" for m in o.modifiers):
            o.parent = rig
            o.modifiers.new("Armature", "ARMATURE").object = rig

    # The pose: the limbs turned to the pack's rest directions, then made the rest.
    pose_to_pack(rig, dirs, recipe)
    apply_pose_keep_keys(rig, every)

    # Feet on the ground.
    low = min(coords(o.data.vertices, len(o.data.vertices))[:, 2].min() for o in lod0)
    for o in every:
        t = key_table(o)
        for k in t:
            t[k][:, 2] -= low
        write_keys(o, t)
    activate(rig)
    bpy.ops.object.mode_set(mode="EDIT")
    for b in rig.data.edit_bones:
        b.head.z -= low
        b.tail.z -= low
    bpy.ops.object.mode_set(mode="OBJECT")
    height = max(coords(o.data.vertices, len(o.data.vertices))[:, 2].max() for o in lod0)

    # Our skeleton, the weights merged into it, and the old rig gone.
    J = joint_positions(rig, pack_world, pack_height, dirs, height)
    arm = build_armature(J, pack_world, dirs)
    for o in every:
        for mod in list(o.modifiers):
            o.modifiers.remove(mod)
        merge_weights(o, arm)
    bpy.data.objects.remove(rig, do_unlink=True)

    # The morphs only where they belong (R8), in the bind pose: from the eyeballs' centres and the Head joint.
    centres = eye_centres(parts["eyes"])
    head = np.array(J["Head"])
    for o in every:
        n = localise_keys(o, centres, head, still=o is hair)
        if n:
            log("%s: %d vertices' morphs kept to their bounds" % (o.name, n))

    # LOD0: the hands, ears and boots lighter, the face untouched.
    budget = recipe.get("lod", {})
    fist = group_weights(body, "Fist.L") + group_weights(body, "Fist.R")
    dec0 = budget.get("lod0", {})
    if dec0.get("hands"):
        share = np.count_nonzero(fist > 0.5) / len(body.data.vertices)
        decimate(body, 1.0 - dec0["hands"] * share, protect=(fist < 0.5).astype(float))
    if dec0.get("ears"):
        ears = np.zeros(len(body.data.vertices))
        ears[ear_vertices(body)] = 1.0
        share = ears.sum() / len(body.data.vertices)
        decimate(body, 1.0 - dec0["ears"] * share, protect=1.0 - ears)
    for o in parts["clothes"]:
        if o is not suit and dec0.get("shoes"):
            decimate(o, dec0["shoes"])
        if o is suit and dec0.get("suit"):
            decimate(o, dec0["suit"])
    if dec0.get("eyes"):
        decimate(parts["eyes"], dec0["eyes"])
    for g in garments:
        lift(g, dec0.get("garmentLift", 0.0))  # clear of the decimated shirt, and of its folds at the armpits

    # LOD1: the proxy body (or a decimated copy of the body), and a decimated copy of every other part but the lashes,
    # the lids kept so the blink still closes them.
    dec1 = budget.get("lod1", {})
    lod1 = []
    if proxy:
        drop_key(proxy, "jaw")
        lod1.append(proxy)
    for o in lod0:
        if o is parts["eyelashes"] or (proxy and o is body):
            continue
        c = duplicate(o, o.name + "_lod1")
        drop_key(c, "jaw")
        lids = np.clip(key_motion(c, "blink") / 0.001, 0, 1)
        role = c.data.materials[0].name
        ratio = dec1.get(role, dec1.get("default", 0.25))
        if o is parts["eyebrows"]:
            ratio = 1.0
        decimate(c, ratio, protect=lids if lids.any() else None, factor=dec1.get("lidFactor", 20.0))
        if o in garments:
            # Decimated apart, a garment and the shirt under it would cross: lift the garment clear of the shirt.
            lift(c, dec1.get("garmentLift", 0.008))
        lod1.append(c)

    log("lod0 parts: " + ", ".join("%s %d" % (o.name, tris(o)) for o in lod0))
    log("lod1 parts: " + ", ".join("%s %d" % (o.name, tris(o)) for o in lod1))
    lod0_obj = join(lod0, "lod0", ["blink", "jaw"])
    lod1_obj = join(lod1, "lod1", ["blink"])
    for o in (lod0_obj, lod1_obj):
        hair_slot = o.data.materials.find("hair")
        still = np.zeros(len(o.data.vertices), dtype=bool)
        for p in o.data.polygons:
            if p.material_index == hair_slot:
                still[list(p.vertices)] = True
        log("%s: the morph check after decimation trimmed %d vertices" % (o.name, localise_keys(o, centres, head, still,
                                                                                               hard=True)))
    for o in (lod0_obj, lod1_obj):
        o.parent = arm
        o.modifiers.new("Armature", "ARMATURE").object = arm

    # No images anywhere.
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)

    n0, n1 = tris(lod0_obj), tris(lod1_obj)
    eyes = [p for p in lod0_obj.data.polygons if lod0_obj.data.materials[p.material_index].name == "eyes"]
    eye_z = np.mean([lod0_obj.data.vertices[i].co.z for p in eyes for i in p.vertices])
    log("%s: lod0 %d triangles, lod1 %d, height %.3f m, eyes at %.3f m" % (pid, n0, n1, height, eye_z))
    worst = report_directions(arm, J, dirs)

    os.makedirs(args.out, exist_ok=True)
    path = os.path.join(args.out, pid + ".glb")
    activate(arm, lod0_obj, lod1_obj)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_animations=False, export_skins=True, export_morph=True, export_morph_normal=False,
        export_morph_tangent=False, export_image_format="NONE", export_materials="EXPORT", export_texcoords=True,
        export_normals=True, export_tangents=False, export_def_bones=False, export_rest_position_armature=True,
        export_influence_nb=4, export_vertex_color="NONE", export_extras=False, export_cameras=False,
        export_lights=False, export_attributes=False)
    log("wrote %s (%d bytes)" % (os.path.relpath(path, ROOT), os.path.getsize(path)))
    stats = {"id": pid, "lod0": n0, "lod1": n1, "height": round(height, 4), "eyes": round(float(eye_z), 4),
             "bytes": os.path.getsize(path), "worstDegrees": worst}
    log("STATS " + json.dumps(stats))
    if args.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
    if args.renders:
        render_previews(arm, lod0_obj, lod1_obj, args.renders, pid, float(eye_z), recipe.get("iris", 30))
    return stats


def report_directions(arm, J, dirs):
    """The worst angle between one of our bones' rest direction and the pack's, in degrees (logged)."""
    worst, at = -1.0, ""
    for j in JOINTS:
        if j in LEADS:
            ours = (J[LEADS[j]] - J[j]).normalized()
        else:
            ours = (arm.data.bones[j].matrix_local.to_3x3() @ Vector((0, 1, 0))).normalized()
        angle = math.degrees(ours.angle(dirs[j]))
        if angle > worst:
            worst, at = angle, j
    log("worst rest direction: %.4f degrees, at %s" % (worst, at))
    return {"degrees": round(worst, 4), "bone": at}


def render_previews(arm, lod0, lod1, out, pid, eye_z, iris):
    """Workbench previews: LOD0 front, three-quarter and face, and LOD1 front (after the export: irises painted)."""
    os.makedirs(out, exist_ok=True)
    for o in (lod0, lod1):
        preview_iris(o, iris, "#1e1612")
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_cavity = True
    sc.display.shading.show_object_outline = False
    cam = bpy.data.objects.new("preview", bpy.data.cameras.new("preview"))
    sc.collection.objects.link(cam)
    sc.camera = cam

    def shot(name, eye, target, lens, size):
        cam.location = eye
        cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.resolution_x, sc.render.resolution_y = size
        sc.render.filepath = os.path.join(out, "%s-%s.png" % (pid, name))
        bpy.ops.render.render(write_still=True)

    lod1.hide_render = True
    shot("lod0-front", (0, -3.9, 1.0), (0, 0, 0.9), 50, (700, 1000))
    shot("lod0-three-quarter", (2.4, -3.1, 1.2), (0, 0, 0.9), 50, (700, 1000))
    shot("lod0-face", (0.32, -0.95, eye_z + 0.04), (0, 0, eye_z - 0.02), 85, (800, 800))
    lod1.hide_render = False
    lod0.hide_render = True
    shot("lod1-front", (0, -3.9, 1.0), (0, 0, 0.9), 50, (700, 1000))
    lod0.hide_render = False


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="make_people.py")
    ap.add_argument("--only", default="")
    ap.add_argument("--out", default=os.path.join("public", "humans"))
    ap.add_argument("--update-lock", action="store_true")
    ap.add_argument("--renders", default="")
    ap.add_argument("--blend", default="")
    args = ap.parse_args(argv)
    args.out = os.path.join(ROOT, args.out) if not os.path.isabs(args.out) else args.out
    with open(RECIPES, encoding="utf-8") as f:
        recipes = json.load(f)
    only = [s for s in args.only.split(",") if s]
    chosen = [r for r in recipes if not only or r["id"] in only]
    if only and len(chosen) != len(only):
        sys.exit("unknown recipe in --only: %s" % args.only)
    lock = Lock(LOCK, args.update_lock)
    for recipe in chosen:
        make_person(recipe, lock, args)
    lock.save()


if __name__ == "__main__":
    main()
