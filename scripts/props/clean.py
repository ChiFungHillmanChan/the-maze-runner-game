# Blender headless: cut a Tripo GLB to its triangle budget, size it in metres, origin at its base centre, texture shrunk.
# blender -b -P clean.py -- in.glb out.glb <tris> <size_m> <axis: long|height> [tex_px=512] [--upright] [--turn <deg>] [--remesh <share>]
# Run it through clean.mjs (npm run props:clean), which finds Blender and reads the sizes from prompts.json.
import os, sys, bpy, bmesh
from mathutils import Vector

a = sys.argv[sys.argv.index('--') + 1:]
src, dst, tris, size, axis = a[0], a[1], int(a[2]), float(a[3]), a[4]
tex = int(a[5]) if len(a) > 5 else 512

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o != ob: bpy.data.objects.remove(o, do_unlink=True)

def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

if '--upright' in a:
    # a long tool drawn on a slant: turn its main axis (the vertices' first principal direction) to point up (Blender +Z)
    import numpy as np
    from mathutils import Matrix
    co = np.array([v.co[:] for v in ob.data.vertices])
    c = co - co.mean(axis=0)
    w, vec = np.linalg.eigh(c.T @ c)
    axis_v = Vector(vec[:, np.argmax(w)].tolist())
    rot = axis_v.rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4()
    ob.data.transform(rot)
    co = np.array([v.co[:] for v in ob.data.vertices])
    # the heavy end (more vertices in the bottom fifth than the top) goes down
    z = co[:, 2]; lo, hi = z.min(), z.max(); span = hi - lo
    if (z > hi - span / 5).sum() > (z < lo + span / 5).sum(): ob.data.transform(Matrix.Rotation(3.14159265, 4, 'X'))

def collapse(o, budget):
    """Collapse `o` toward `budget` triangles, pass after pass, until under it or a pass gains nothing."""
    last = None
    for _ in range(12):
        now = tri_count(o)
        if now <= budget or now == last: break
        last = now
        m = o.modifiers.new('dec', 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = max(budget / now, 0.001)
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)

def weld(o, dist):
    """`o`'s vertices within `dist` of one another merged into one; the faces left with no area dropped."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=dist * 0.01)
    bm.to_mesh(o.data)
    bm.free()

def dedupe(o):
    """
    Each face over the same vertices as another kept once: a thin leaf's two sides, cut far enough, close onto the same
    vertices, and the collapse stops at the pair (one more cut would make an edge of three faces).
    """
    bm = bmesh.new()
    bm.from_mesh(o.data)
    seen, extra = set(), []
    for f in bm.faces:
        key = frozenset(v.index for v in f.verts)
        if key in seen: extra.append(f)
        else: seen.add(key)
    bmesh.ops.delete(bm, geom=extra, context='FACES_ONLY')
    bm.to_mesh(o.data)
    bm.free()
    return len(extra)

def trim(o, budget):
    """`o`'s smallest faces dropped until it is within `budget`: the last resort of a shape whose holes the collapse keeps."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    over = sum(len(f.verts) - 2 for f in bm.faces) - budget
    if over > 0:
        small = sorted(bm.faces, key=lambda f: f.calc_area())[:over]
        bmesh.ops.delete(bm, geom=small, context='FACES_ONLY')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(o.data)
    bm.free()

def remeshed(src, share, budget, px):
    """
    `src` made again for a low budget: a copy rebuilt from voxels `share` of its size across (closed, its holes and
    handles gone, so the collapse can take it as low as asked), cut to `budget`, unwrapped afresh, and its colour baked
    from `src` (Cycles, selected to active) into a `px` image. `src` is removed; the copy is returned, selected and active.
    """
    scene = bpy.context.scene
    ext = max(src.dimensions) or 1.0
    lo = src.copy()
    lo.data = src.data.copy()
    scene.collection.objects.link(lo)
    while lo.data.uv_layers: lo.data.uv_layers.remove(lo.data.uv_layers[0])
    lo.data.materials.clear()
    bpy.ops.object.select_all(action='DESELECT')
    lo.select_set(True)
    bpy.context.view_layer.objects.active = lo
    m = lo.modifiers.new('remesh', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = ext * share
    m.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=m.name)
    collapse(lo, budget)
    if tri_count(lo) > budget: trim(lo, budget)
    lo.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')
    img = bpy.data.images.new('baked', px, px)
    mat = bpy.data.materials.new('baked')
    mat.use_nodes = True
    nt = mat.node_tree
    node = nt.nodes.new('ShaderNodeTexImage')
    node.image = img
    nt.nodes.active = node
    lo.data.materials.append(mat)
    src.select_set(True)
    lo.select_set(True)
    bpy.context.view_layer.objects.active = lo
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 1
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_selected_to_active=True, cage_extrusion=ext * 0.01,
                        max_ray_distance=ext * 0.05, margin=4)
    nt.links.new(node.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    img.pack()
    bpy.data.objects.remove(src, do_unlink=True)
    return lo

before = tri_count(ob)
if '--remesh' in a:
    ob = remeshed(ob, float(a[a.index('--remesh') + 1]), tris, tex)
elif before > tris:
    # website exports come split at every face (unwelded): weld first, or the collapse has no edges to collapse and
    # stalls near 100k triangles; then collapse again until under the budget or a pass gains nothing (one pass stops
    # short on seams). Stopped over its budget, a model has its doubled faces dropped (dedupe), its small holes closed
    # (weld) and is cut again; still over it, its smallest faces go (trim). The leafy crops need it: their leaves' holes
    # and handles (a closed surface of genus g keeps about 2V + 4g triangles) hold the collapse far over 300.
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    ext = max(ob.dimensions) or 1.0
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=ext * 1e-5)
    bm.to_mesh(ob.data)
    bm.free()
    collapse(ob, tris)
    if tri_count(ob) > tris and dedupe(ob): collapse(ob, tris)
    for share in (0.01, 0.02, 0.04):
        # stopped on its holes and handles (the collapse keeps the shape's topology): close the small ones by welding
        # what lies within `share` of its size, and cut again
        if tri_count(ob) <= tris: break
        weld(ob, ext * share)
        collapse(ob, tris)
    if tri_count(ob) > tris: trim(ob, tris)

if '--turn' in a:
    # turned about the vertical (Blender Z, three's y; counter-clockwise seen from above), so the long side lies along x
    # and the front faces +z (glTF's, three's), as the rooms and the fields set them
    import math
    from mathutils import Matrix
    ob.data.transform(Matrix.Rotation(math.radians(float(a[a.index('--turn') + 1])), 4, 'Z'))

# size: the longest side, or the height (Blender Z after glTF import), in metres
bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
mn = Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
mx = Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
dim = mx - mn
cur = max(dim) if axis == 'long' else dim.z
s = size / cur if cur > 0 else 1.0
ob.scale = (s, s, s)
bpy.ops.object.transform_apply(scale=True)
bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
cx = (min(v.x for v in bb) + max(v.x for v in bb)) / 2
cy = (min(v.y for v in bb) + max(v.y for v in bb)) / 2
bz = min(v.z for v in bb)
for v in ob.data.vertices: v.co -= Vector((cx, cy, bz))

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
                          export_apply=True, export_yup=True)
after = tri_count(ob)
d = [max(v.co[i] for v in ob.data.vertices) - min(v.co[i] for v in ob.data.vertices) for i in range(3)]
print(f'CLEAN {src.split("/")[-1]}: {before} -> {after} tris, size {d[0]:.2f} x {d[1]:.2f} x {d[2]:.2f} m (x, y, z-up)')
