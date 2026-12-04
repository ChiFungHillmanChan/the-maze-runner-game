import * as THREE from 'three';

// How a props-file model fills the box a layout gives it (base detail parts 5 and 6): the rooms' furniture
// (render/base/rooms) and the serving table (render/food). A box is w along its own x, d along z, h up, its foot's middle
// at the origin. The clean step (scripts/props/clean.py, prompts.json `turn`) has laid each model's long side along x and
// its front toward +z, so only the scale is chosen here.
//   uniform    one scale for all three, the whole model inside the box (the small things, the round things, chairs);
//   surface    its x and z to the box's, and its height so its working surface (surfaceAt) comes to the box's h: what
//              a layout sets on a table, a desk, a bench or a chest stands at h, the vice or the quill above it free;
//   footprint  its x and z to the box's, its height by their mean (a bed: the headboard keeps its own proportion);
//   wall       one scale from the box's width and height alone, its back against the box's back (−z): the things
//              against a wall (the shelves, the racks, the tool wall, the pegs), however deep the model is;
//   hang       one scale from the box's width (and half again its height), its top at the box's top: the herbs hung from
//              a beam, as long as they are.

export type FitMode = 'uniform' | 'surface' | 'footprint' | 'wall' | 'hang';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * The height (from its bounds' bottom) of `g`'s working surface: of the upward-facing faces in its top 45%, the 2 cm
 * band holding the most area (a table's top, the desk's, the workbench's past its vice). Its full height if none faces up.
 */
export function surfaceAt(g: THREE.BufferGeometry): number {
  g.computeBoundingBox();
  const b = g.boundingBox!, height = b.max.y - b.min.y, pos = g.getAttribute('position'), index = g.getIndex();
  const BAND = 0.02, bands = new Map<number, number>();
  const n = index ? index.count : pos.count;
  for (let i = 0; i + 2 < n; i += 3) {
    const ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1, ic = index ? index.getX(i + 2) : i + 2;
    _a.fromBufferAttribute(pos, ia);
    _b.fromBufferAttribute(pos, ib).sub(_a);
    _c.fromBufferAttribute(pos, ic).sub(_a);
    _n.crossVectors(_b, _c);
    const area = _n.length() / 2;
    if (area <= 0 || _n.y / (2 * area) < 0.9) continue;
    const y = (_a.y * 3 + _b.y + _c.y) / 3 - b.min.y;
    if (y < height * 0.55) continue;
    const k = Math.floor(y / BAND);
    bands.set(k, (bands.get(k) ?? 0) + area);
  }
  let best = -1, most = 0;
  for (const [k, area] of bands) if (area > most) [best, most] = [k, area];
  return best < 0 ? height : Math.min(height, (best + 0.5) * BAND);
}

/** A copy of `model` scaled into the box [w, d, h] by `mode`, its foot's middle at the origin (a wall thing: its back at −d/2). */
export function fitModel(model: THREE.BufferGeometry, size: readonly [number, number, number], mode: FitMode = 'uniform'): THREE.BufferGeometry {
  const g = model.clone();
  g.computeBoundingBox();
  const b = g.boundingBox!, sx = Math.max(b.max.x - b.min.x, 1e-3), sy = Math.max(b.max.y - b.min.y, 1e-3), sz = Math.max(b.max.z - b.min.z, 1e-3);
  const [w, d, h] = size;
  let kx: number, ky: number, kz: number;
  switch (mode) {
    case 'surface':
      kx = w / sx;
      kz = d / sz;
      ky = h / Math.max(surfaceAt(g), 1e-3);
      break;
    case 'footprint':
      kx = w / sx;
      kz = d / sz;
      ky = Math.sqrt(kx * kz);
      break;
    case 'wall':
      kx = ky = kz = Math.min(w / sx, h / sy);
      break;
    case 'hang':
      kx = ky = kz = Math.min(w / sx, (1.5 * h) / sy);
      break;
    default:
      kx = ky = kz = Math.min(w / sx, d / sz, h / sy);
  }
  const midX = (b.min.x + b.max.x) / 2, midZ = (b.min.z + b.max.z) / 2;
  g.translate(-midX, -b.min.y, mode === 'wall' ? -b.min.z : -midZ).scale(kx, ky, kz);
  if (mode === 'wall') g.translate(0, 0, -d / 2);
  if (mode === 'hang') g.translate(0, h - sy * ky, 0);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
