# The gutters of a colour image filled (push-pull) from the islands the mesh's uvs cover, before it is shrunk.
# Tripo leaves its uv islands on pure black, and a goat's fur islands are small and ragged: shrunk (img.scale) and then
# mipmapped in the atlas, the black bled into the fur and the goats read near black at any distance. Filled, every
# texel outside the islands holds its nearest islands' colour, at every mip level.
import numpy as np


def coverage(ob, w, h):
    """Which of a w × h image's texels have their centre on one of `ob`'s triangles in its active uv layer."""
    me = ob.data
    me.calc_loop_triangles()
    uv_layer = me.uv_layers.active
    mask = np.zeros((h, w), dtype=bool)
    if uv_layer is None: return mask
    n = len(uv_layer.data)
    uv = np.empty(n * 2, dtype=np.float64)
    uv_layer.data.foreach_get('uv', uv)
    uv = uv.reshape(n, 2) * (w, h)
    for t in me.loop_triangles:
        (ax, ay), (bx, by), (cx, cy) = uv[t.loops[0]], uv[t.loops[1]], uv[t.loops[2]]
        x0, x1 = max(int(np.floor(min(ax, bx, cx))), 0), min(int(np.ceil(max(ax, bx, cx))), w - 1)
        y0, y1 = max(int(np.floor(min(ay, by, cy))), 0), min(int(np.ceil(max(ay, by, cy))), h - 1)
        if x1 < x0 or y1 < y0: continue
        d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(d) < 1e-12: continue
        px, py = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d
        l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d
        e = -1e-6
        mask[y0:y1 + 1, x0:x1 + 1] |= (l1 >= e) & (l2 >= e) & (1 - l1 - l2 >= e)
    return mask


def push_pull(rgb, mask):
    """`rgb` (h × w × 3) with the texels outside `mask` filled from those in it: averaged down a pyramid, then each
    empty texel takes the coarser level's colour on the way back up."""
    levels = []
    c, wt = rgb * mask[..., None], mask.astype(np.float64)
    while True:
        levels.append((c, wt))
        h, w = wt.shape
        if h == 1 and w == 1: break
        h2, w2 = (h + 1) // 2, (w + 1) // 2
        cp = np.zeros((h2 * 2, w2 * 2, 3)); cp[:h, :w] = c
        wp = np.zeros((h2 * 2, w2 * 2)); wp[:h, :w] = wt
        c = cp.reshape(h2, 2, w2, 2, 3).sum(axis=(1, 3))
        wt = wp.reshape(h2, 2, w2, 2).sum(axis=(1, 3))
    c, wt = levels[-1]
    out = c / np.maximum(wt, 1e-12)[..., None]
    for c, wt in reversed(levels[:-1]):
        h, w = wt.shape
        up = np.repeat(np.repeat(out, 2, axis=0), 2, axis=1)[:h, :w]
        mine = c / np.maximum(wt, 1e-12)[..., None]
        out = np.where((wt > 0)[..., None], mine, up)
    return np.where(mask[..., None], rgb, out)


def lifted(rgb, mask, target):
    """`rgb` (0–1, as stored: sRGB) brightened by one gamma curve that brings its covered texels' mean grey to `target`
    (0–1), keeping black black and white white. A model whose colour image is far darker than the rest (Tripo's goat:
    grey-brown fur near 0.35, which reads near black under the base's daylight, where Tripo's own viewer shows it light
    grey) is lifted toward the others' range."""
    grey = rgb[mask].mean()
    if not 0 < grey < 1 or not 0 < target < 1: return rgb, 1.0
    g = np.log(target) / np.log(grey)
    return np.clip(rgb, 0, 1) ** g, g


def pad_images(ob, lift=None):
    """Every image `ob`'s materials draw from, its gutters filled from the islands `ob`'s uvs cover (and lifted, given
    `lift`: the covered texels' mean grey wanted, 0–1). Returns what was done to each: its covered share and the gamma."""
    done = {}
    for mat in ob.data.materials:
        if not mat or not mat.use_nodes: continue
        for node in mat.node_tree.nodes:
            img = getattr(node, 'image', None) if node.type == 'TEX_IMAGE' else None
            if img is None or img.name in done: continue
            w, h = img.size
            if w == 0 or h == 0: continue
            mask = coverage(ob, w, h)
            if not mask.any(): continue
            px = np.empty(w * h * 4, dtype=np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(h, w, 4)
            rgb, g = px[..., :3].astype(np.float64), 1.0
            if lift is not None: rgb, g = lifted(rgb, mask, lift)
            px[..., :3] = push_pull(rgb, mask).astype(np.float32)
            img.pixels.foreach_set(px.ravel())
            img.update()
            done[img.name] = (float(mask.mean()), float(g))
    return done
