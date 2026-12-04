# Blender headless: cut a Tripo GLB to its triangle budget, size it in metres, origin at its base centre, texture shrunk.
# blender -b -P clean.py -- in.glb out.glb <tris> <size_m> <axis: long|height> [tex_px=512] [--upright]
# Run it through clean.mjs (npm run props:clean), which finds Blender and reads the sizes from prompts.json.
import sys, bpy, bmesh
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

before = tri_count(ob)
if before > tris:
    # website exports come split at every face (unwelded): weld first, or the collapse has no edges to collapse and
    # stalls near 100k triangles; then collapse again until under the budget (one pass stops short on seams)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    ext = max(ob.dimensions) or 1.0
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=ext * 1e-5)
    bm.to_mesh(ob.data)
    bm.free()
    for _ in range(6):
        now = tri_count(ob)
        if now <= tris: break
        m = ob.modifiers.new('dec', 'DECIMATE')
        m.decimate_type = 'COLLAPSE'
        m.ratio = max(tris / now, 0.001)
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)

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

for img in bpy.data.images:
    if img.size[0] > tex: img.scale(tex, tex)

bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=85,
                          export_apply=True, export_yup=True)
after = tri_count(ob)
d = [max(v.co[i] for v in ob.data.vertices) - min(v.co[i] for v in ob.data.vertices) for i in range(3)]
print(f'CLEAN {src.split("/")[-1]}: {before} -> {after} tris, size {d[0]:.2f} x {d[1]:.2f} x {d[2]:.2f} m (x, y, z-up)')
