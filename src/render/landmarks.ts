import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cellCenter, type Dir } from '../core/grid';
import { landmarkSpot, type LandmarkSpot } from '../core/placements';
import type { World } from '../core/world';
import { archStones, menhir, patina, pedestal, statue } from './landmarkCarving';
import { carvedMaterial, mergeParts, part, partsMaterial, placeOnWall, type Part } from './props';

/** A corner landmark is shrunk to this and set this far along each axis from the centre, so it stays in the cell. */
const CORNER_SCALE = 0.8;
const CORNER_INSET = 0.98;

const HALF_PI = Math.PI / 2;
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (top: number, bottom: number, h: number, seg = 10) => new THREE.CylinderGeometry(top, bottom, h, seg);
/** The +z half of a cylinder: a half-round against the wall. */
const halfCyl = (top: number, bottom: number, h: number, seg = 20) =>
  new THREE.CylinderGeometry(top, bottom, h, seg, 1, false, -HALF_PI, Math.PI);
const ball = (r: number, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);

/** The yard's bark runs along U. Give each limb its own length and girth in metres
 * before turning it into place. The cuts across the ends use their own planar UVs. */
function timber(top: number, bottom: number, length: number, sides: number): THREE.BufferGeometry {
  const g = cyl(top, bottom, length, sides);
  const uv = g.getAttribute('uv'), pos = g.getAttribute('position'), n = g.getAttribute('normal');
  const around = 1.65 * Math.PI * (top + bottom);
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(n.getY(i)) > .99) uv.setXY(i, pos.getX(i), pos.getZ(i));
    else uv.setXY(i, uv.getY(i) * length, (1 - uv.getX(i)) * around);
  }
  return g;
}

/** A turned bowl, rolled over the rim and hollow down to a dark floor. */
function bowl(r: number, h: number, y: number, z: number, stone: number, dry: number): Part[] {
  const profile = [[.35, 0], [.43, .14], [.78, .39], [.9, .67], [1, .77], [1, .95],
    [.95, 1], [.857, 1], [.824, .73], [.68, .52], [.48, .4]].map(([u, v]) => new THREE.Vector2(r * u, h * v));
  return [
    part(new THREE.LatheGeometry(profile, 14), stone, [0, y, z]),
    part(cyl(.53 * r, .36 * r, .4 * h, 14), dry, [0, y + .2 * h, z]),
  ];
}

// Each builder works in the wall's frame: the face is z = 0, +z points into the cell, x runs along the face. Every
// figure stays within ±1.25 m along the face, 1.2 m deep and 6 m tall.
const BUILDERS: Record<string, () => Part[] | THREE.BufferGeometry> = {
  /** A headless figure on a plinth, its head lying where it fell. */
  statue,

  /** A dry tiered fountain standing in a round-topped niche: a half-round basin, two bowls on a stem, a finial. */
  fountain: () => {
    const sand = 0xd8c49a, niche = 0x8a7a5c, dry = 0x3a3328, trim = 0xb09a70, z = 0.55;
    return [
      part(box(2.2, 3.6, 0.2), niche, [0, 1.8, 0.1]),
      part(halfCyl(1.1, 1.1, 0.2), niche, [0, 3.6, 0.1], [-HALF_PI, 0, 0]),
      part(new THREE.TorusGeometry(1.018, .065, 5, 18, Math.PI), trim, [0, 3.6, .205]),
      ...[-1, 1].map(side => part(box(.1, 3.6, .1), trim, [side * 1.018, 1.8, .21])),
      part(halfCyl(0.95, 0.85, 0.6), sand, [0, 0.3, 0.2]),
      part(halfCyl(0.8, 0.8, 0.04), dry, [0, 0.59, 0.2]),
      part(new THREE.TorusGeometry(0.9, 0.07, 5, 20, Math.PI), trim, [0, 0.62, 0.2], [HALF_PI, 0, 0]),
      part(cyl(.205, .29, .17), trim, [0, .68, z]),
      part(cyl(.16, .22, 1.7), sand, [0, 1.45, z]),
      part(cyl(.21, .15, .11), trim, [0, 2.25, z]),
      ...bowl(.55, .28, 2.3, z, sand, dry),
      part(cyl(.09, .12, .98, 8), sand, [0, 2.89, z]),
      ...bowl(.34, .2, 3.38, z, sand, dry),
      part(cyl(.05, .09, .64, 8), trim, [0, 3.76, z]),
      part(ball(0.12, 10, 8), trim, [0, 4.15, z]),
    ];
  },

  /** A great rayed sun disc carved high on a dark slab, an altar with an offering bowl below. */
  sun: () => {
    const cy = 3.8, ray = 0xead8aa;
    const rays = Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2, long = i % 2 === 0;
      const r = long ? 1.0 : 0.92;
      return part(new THREE.ConeGeometry(long ? 0.15 : 0.11, long ? 0.5 : 0.32, 4), ray,
        [Math.cos(a) * r, cy + Math.sin(a) * r, 0.24], [0, 0, a - HALF_PI]);
    });
    const relief = mergeParts([
      ...bowl(.34, .26, 1.12, .4, 0x80603b, 0x47331e),
      part(box(2.5, 2.9, 0.14), 0x5a3a24, [0, cy, 0.07]),
      part(cyl(0.75, 0.75, 0.2, 28), 0xd8622a, [0, cy, 0.24], [HALF_PI, 0, 0]),
      part(new THREE.TorusGeometry(0.52, 0.06, 6, 28), ray, [0, cy, 0.35]),
      part(ball(0.22), ray, [0, cy, 0.34]),
      ...rays,
    ]);
    return mergeGeometries([pedestal(0, 1.35, 1.12, .8, 0x9a7a52), relief])!;
  },

  /** One pillar still carrying most of its arch, the other snapped off, the fallen stones below. */
  arch: () => {
    const stone = 0xbab3a5, rubble = 0x9d968a;
    const ruins = mergeParts([
      part(box(.76, .09, .76), rubble, [-.85, 3.72, .38]),
      part(box(0.82, 0.28, 0.8), stone, [-0.85, 3.94, 0.4]),
      part(box(0.7, 0.5, 0.7), rubble, [0.8, 2.25, 0.38], [0, 0, 0.3]),
      part(box(0.6, 0.4, 0.5), rubble, [0.05, 0.2, 0.75], [0, 0.5, 0]),
      part(box(0.5, 0.35, 0.45), rubble, [-0.25, 0.18, 0.85], [0, -0.7, 0]),
      part(box(0.45, 0.4, 0.4), stone, [0.35, 0.62, 0.72], [0.2, 0.3, 0.5]),
    ]);
    return mergeGeometries([archStones(), ruins])!;
  },

  /** Three dark tapering menhirs, the tallest ringed with lichen, a fallen one at their feet. */
  stones: () => {
    const slate = 0x4d525c;
    const lichen = mergeParts([
      part(cyl(0.38, 0.385, 0.16, 5), 0x76866a, [0.04, 1.2, 0.45], [0, 0.016, 0]),
      part(new THREE.DodecahedronGeometry(0.34), slate, [0.3, 0.21, 0.8], [0, 0.8, 0], [1.1, 0.6, 1]),
    ]);
    return mergeGeometries([
      menhir(-0.78, 3.6, 0.5, 0.06),
      menhir(0.04, 4.7, 0.45, 0),
      menhir(0.8, 3.0, 0.55, -0.12),
      lichen,
    ])!;
  },

  /** A bleached, leafless tree spreading its branches along the wall. */
  tree: () => {
    const wood = 0xb3a690, z = 0.55;
    const scar = new THREE.TorusGeometry(.107, .04, 5, 16);
    const points = scar.getAttribute('position');
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i), y = points.getY(i), f = y / .15;
      points.setXYZ(i, x * (1 - .48 * f * f) + .016 * f, y * (1 + .16 * f),
        points.getZ(i) - x * x * 1.6 + .009 * Math.sin(54 * y));
    }
    scar.computeVertexNormals();
    /** From (x, y), leaning `a` off vertical (positive leans toward −x), `len` long, `r` thick at the base. */
    const branch = (x: number, y: number, a: number, len: number, r: number) =>
      part(timber(r * 0.4, r, len, 5), wood, [x - (Math.sin(a) * len) / 2, y + (Math.cos(a) * len) / 2, z], [0, 0, a]);
    return [
      part(timber(0.24, 0.4, 3.2, 7), wood, [0, 1.6, z]),
      branch(0, 3.1, -0.12, 1.7, 0.24),
      branch(0, 2.9, 0.9, 1.5, 0.12),
      branch(0.05, 3.4, -0.8, 1.4, 0.11),
      branch(0.12, 4.4, 0.35, 1.1, 0.08),
      branch(0.18, 4.5, -1.1, 0.9, 0.07),
      branch(-0.8, 3.6, 0.2, 0.7, 0.05),
      branch(0.75, 4.1, -0.3, 0.6, 0.05),
      // Roots running out along the ground: east, west and toward the corridor.
      part(timber(0.03, 0.16, 0.9, 5), 0x8a7d68, [0.74, 0.11, z], [0, 0, -HALF_PI - 0.2]),
      part(timber(0.03, 0.16, 0.9, 5), 0x8a7d68, [-0.74, 0.11, z], [0, 0, HALF_PI + 0.2]),
      part(timber(0.03, 0.14, 0.4, 5), 0x8a7d68, [0, 0.16, 0.95], [HALF_PI + 0.2, 0, 0]),
      // An oval scar with a raised lip following the taper of the trunk.
      part(scar, 0xa28a6c, [.038, 2.10, .832], [-.04, .18, -.10], [.87, 1.64, 1]),
      part(ball(.102, 10, 6), 0x553c26, [.038, 2.10, .836], [-.04, .18, -.16], [.8, 1.35, .19]),
    ];
  },

  /** A timber bell frame whose bell hangs askew from one fixing, a wedge cracked out of it and lying below. */
  bell: () => {
    const wood = 0x9a8468, bronze = 0x5b8a6e, iron = 0x3a3a3a, z = 0.6;
    const profile = [[0.55, 0], [0.53, 0.06], [0.45, 0.2], [0.38, 0.5], [0.35, 0.85], [0.3, 1.05], [0.17, 1.17], [0, 1.2]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    // The missing wedge faces into the corridor.
    const bell = new THREE.LatheGeometry(profile, 18, 0.55, Math.PI * 2 - 1.1).translate(0, -1.2, 0);
    return [
      part(box(0.28, 4.4, 0.28), wood, [-1.0, 2.2, z]),
      part(box(0.28, 4.4, 0.28), wood, [1.0, 2.2, z]),
      part(box(2.4, 0.3, 0.34), wood, [0, 4.45, z]),
      part(box(0.12, 0.85, 0.12), wood, [-0.75, 3.95, z], [0, 0, -0.75]),
      part(box(0.12, 0.85, 0.12), wood, [0.75, 3.95, z], [0, 0, 0.75]),
      part(box(0.5, 0.2, 0.26), iron, [0, 4.2, z]),
      part(bell, bronze, [0, 4.1, z], [0, 0, -0.22]),
      part(cyl(0.035, 0.035, 0.85, 5), iron, [0, 3.65, z]),
      part(ball(0.11, 8, 6), iron, [0, 3.2, z]),
      part(box(0.5, 0.07, 0.32), bronze, [0.55, 0.035, 0.85], [0, 0.4, 0]),
      part(new THREE.DodecahedronGeometry(0.12), bronze, [-0.4, 0.12, 0.9]),
    ];
  },

  /** A huge lidded eye on a slate pillar, staring down the corridor. */
  eye: () => {
    const slate = 0x2f3640, cy = 3.95;
    const lash = (a: number) =>
      part(new THREE.ConeGeometry(0.1, 0.55, 4), slate, [Math.cos(a) * 1.0, cy + Math.sin(a) * 0.78, 0.3], [0, 0, a - HALF_PI]);
    return [
      part(box(1.0, 0.35, 0.8), slate, [0, 0.175, 0.4]),
      part(box(0.7, 3.2, 0.6), slate, [0, 1.75, 0.3]),
      part(ball(1, 20, 12), slate, [0, cy, 0.3], [0, 0, 0], [1.2, 0.62, 0.3]),
      part(ball(1, 20, 12), 0xe6e0d0, [0, cy, 0.36], [0, 0, 0], [1.0, 0.48, 0.3]),
      part(cyl(0.36, 0.36, 0.1, 22), 0x5a86a6, [0, cy, 0.66], [HALF_PI, 0, 0]),
      part(cyl(0.16, 0.16, 0.06, 16), 0x0e1014, [0, cy, 0.72], [HALF_PI, 0, 0]),
      part(new THREE.TorusGeometry(1.12, 0.08, 5, 24, Math.PI), slate, [0, cy, 0.42], [0, 0, 0], [1, 0.66, 1]),
      ...[0.55, 1.05, 1.57, 2.09, 2.59].map(lash),
    ];
  },
};

let stone: THREE.MeshStandardMaterial | undefined, bark: THREE.MeshStandardMaterial | undefined, plain: THREE.MeshStandardMaterial | undefined;

/** The eye and bell combine unlike surfaces. Keep their own colours and the plain program
 * used later by the crystal. Scale back the grain on the worn carvings to keep chisel marks legible. */
function landmarkMaterial(kind: string): THREE.MeshStandardMaterial {
  if (kind === 'bell' || kind === 'eye') return plain ??= partsMaterial();
  if (kind === 'tree') return bark ??= carvedMaterial('bark', .72);
  return stone ??= carvedMaterial('mazerock', .52);
}

/** The landmark `kind` (a kind from a SECTORS entry's landmarks) as one merged mesh, standing at `spot` in `cell`. */
export function buildLandmark(kind: string, cell: number, spot: LandmarkSpot): THREE.Object3D {
  const build = BUILDERS[kind];
  if (!build) throw new Error(`unknown landmark kind "${kind}"`);
  const pieces = build();
  const geometry = Array.isArray(pieces) ? mergeParts(pieces, kind === 'tree') : pieces;
  if (kind !== 'tree' && kind !== 'bell' && kind !== 'eye') patina(geometry);
  const mesh = new THREE.Mesh(geometry, landmarkMaterial(kind));
  mesh.name = `landmark-${kind}`;
  mesh.userData.mazeCell = cell;
  mesh.castShadow = mesh.receiveShadow = true;
  if (spot.length === 1) return placeOnWall(mesh, cell, spot as Dir);
  // In a corner: shrunk, set in toward the corner, its back to it and facing the cell centre.
  const c = cellCenter(cell);
  const sx = spot.includes('E') ? 1 : -1, sz = spot.includes('S') ? 1 : -1;
  mesh.position.set(c.x + sx * CORNER_INSET, 0, c.z + sz * CORNER_INSET);
  mesh.rotation.set(0, Math.atan2(-sx, -sz), 0);
  mesh.scale.setScalar(CORNER_SCALE);
  return mesh;
}

/** Every landmark in its cell, in world.landmarks order (zone-major, then slot). */
export function buildLandmarks(world: World): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmarks';
  for (const l of world.landmarks) g.add(buildLandmark(l.kind, l.cell, landmarkSpot(world, l.cell)));
  return g;
}
