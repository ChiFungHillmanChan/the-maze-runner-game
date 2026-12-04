# Blender headless: cut a rigged Tripo GLB (one skinned mesh, its armature and its clips) to its triangle budget, keeping
# the skin's weights, the joints and the clips as they are; its colour image alone kept, shrunk. Its size, turn and
# ground are set by the bake (scripts/bakeProps.ts), which reads the joints and clips too.
# blender -b -P clean_rig.py -- in.glb out.glb <tris> [tex_px=512]
# Run it through clean.mjs (npm run props:clean): an entry with `rig` in prompts.json is cleaned from raw/<rig>.glb.
import os, sys, bpy

a = sys.argv[sys.argv.index('--') + 1:]
src, dst, tris = a[0], a[1], int(a[2])
tex = int(a[3]) if len(a) > 3 else 512

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
# the skinned mesh (the importer may add a shape for its joints, which has no weights)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.vertex_groups]
if len(meshes) != 1: raise SystemExit(f'{src}: {len(meshes)} meshes, not one skinned mesh')
ob = meshes[0]

def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

before = tri_count(ob)
bpy.ops.object.select_all(action='DESELECT')
ob.select_set(True)
bpy.context.view_layer.objects.active = ob
last = None
for _ in range(12):
    # the collapse first in the stack, before the armature's, so it is applied to the mesh at rest; it carries each
    # vertex's weights to the vertices it keeps
    now = tri_count(ob)
    if now <= tris or now == last: break
    last = now
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.ratio = max(tris / now, 0.001)
    m.use_collapse_triangulate = True
    bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
    bpy.ops.object.modifier_apply(modifier=m.name)
if tri_count(ob) > tris: raise SystemExit(f'{src}: the collapse stops at {tri_count(ob)} triangles, over {tris}')

# Only the colour image is kept (the bake reads it alone), shrunk to tex px.
for mat in ob.data.materials:
    if not mat or not mat.use_nodes: continue
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    keep = None
    if bsdf and bsdf.inputs['Base Color'].links:
        keep = bsdf.inputs['Base Color'].links[0].from_node
    for n in list(nt.nodes):
        if n.type == 'TEX_IMAGE' and n != keep: nt.nodes.remove(n)
    for n in list(nt.nodes):
        if n.type == 'NORMAL_MAP': nt.nodes.remove(n)
# the black uv gutters filled from the islands first, at full size (pad.py), so neither the shrink nor the atlas's
# mipmaps blend them into the colour
sys.dont_write_bytecode = True  # no __pycache__ left beside pad.py
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pad import pad_images
lift = float(a[a.index('--lift') + 1]) / 255 if '--lift' in a else None
for name, (share, g) in pad_images(ob, lift).items(): print(f'PAD {name}: {share:.0%} of its texels on the uvs, gamma {g:.2f}')
for img in bpy.data.images:
    if img.size[0] > tex: img.scale(tex, tex)

bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=85,
                          export_yup=True, export_skins=True, export_animations=True, export_morph=False,
                          export_force_sampling=True, export_optimize_animation_size=False)
print(f'CLEAN {src.split("/")[-1]}: {before} -> {tri_count(ob)} tris, rigged')
