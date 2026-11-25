import * as THREE from 'three';
import { canPass, cellCenter, type Dir } from '../core/grid';
import { permanentSides } from '../core/placements';
import { SECTORS } from '../core/sectors';
import type { World } from '../core/world';
import { mergeParts, part, partsMaterial, placeOnWall, type Part } from './props';

export type Corner = 'NE' | 'SE' | 'SW' | 'NW';
/** A wall side the landmark backs onto, or the corner it stands in when no wall is free. */
export type LandmarkSpot = Dir | Corner;

const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };
const CORNERS: readonly Corner[] = ['NE', 'SE', 'SW', 'NW'];
/** A corner landmark is shrunk to this and set this far along each axis from the centre, so it stays in the cell. */
const CORNER_SCALE = 0.8;
const CORNER_INSET = 0.98;

/**
 * Where the landmark of `cell` stands: a permanent wall that holds no page, hide spot or exit, preferring one seen
 * head-on through an opening across the cell, so it shows from down that corridor. With no such wall, the corner
 * whose two sides are most often walled.
 */
export function landmarkSpot(world: World, cell: number): LandmarkSpot {
  const taken = new Set([...world.pages, ...world.hideSpots, world.exit].filter((f) => f.cell === cell).map((f) => f.side));
  const free = permanentSides(world, cell).filter((d) => !taken.has(d));
  const wall = free.find((d) => canPass(world.base.walls, cell, OPPOSITE[d])) ?? free[0];
  if (wall) return wall;
  const walled = (c: Corner) => [c[0], c[1]].filter((d) => !canPass(world.base.walls, cell, d as Dir)).length;
  return CORNERS.reduce((best, c) => (walled(c) > walled(best) ? c : best));
}

const HALF_PI = Math.PI / 2;
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (top: number, bottom: number, h: number, seg = 10) => new THREE.CylinderGeometry(top, bottom, h, seg);
/** The +z half of a cylinder: a half-round against the wall. */
const halfCyl = (top: number, bottom: number, h: number, seg = 20) =>
  new THREE.CylinderGeometry(top, bottom, h, seg, 1, false, -HALF_PI, Math.PI);
const ball = (r: number, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);

// Each builder works in the wall's frame: the face is z = 0, +z points into the cell, x runs along the face. Every
// figure stays within ±1.25 m along the face, 1.2 m deep and 6 m tall.
const BUILDERS: Record<string, () => Part[]> = {
  /** A headless figure on a plinth, its head lying where it fell. */
  statue: () => {
    const marble = 0xd6cfc0, x = -0.2;
    return [
      part(box(1.2, 0.9, 0.9), 0x8f887c, [x, 0.45, 0.45]),
      part(box(1.35, 0.12, 1.0), 0x7d776c, [x, 0.96, 0.5]),
      part(cyl(0.2, 0.24, 1.6, 8), marble, [x - 0.28, 1.8, 0.5]),
      part(cyl(0.2, 0.24, 1.6, 8), marble, [x + 0.28, 1.8, 0.5]),
      part(box(1.1, 1.5, 0.6), marble, [x, 3.3, 0.48], [0, 0, 0.1]),
      part(box(1.5, 0.32, 0.6), marble, [x + 0.06, 4.08, 0.48], [0, 0, 0.1]),
      part(cyl(0.14, 0.16, 1.4, 8), marble, [x - 0.72, 3.25, 0.5], [0, 0, 0.18]),
      part(cyl(0.15, 0.15, 0.55, 8), marble, [x + 0.85, 3.8, 0.5], [0, 0, -0.9]),
      part(cyl(0.2, 0.25, 0.32, 8), marble, [x + 0.08, 4.38, 0.48]),
      part(ball(0.42), marble, [0.8, 0.47, 0.66], [0, 0, 0.35], [1, 1.12, 1]),
      part(box(0.12, 0.22, 0.16), 0xc4bcac, [0.8, 0.5, 1.1]),
      part(box(0.5, 0.06, 0.1), 0xc4bcac, [0.8, 0.68, 1.04]),
    ];
  },

  /** A dry tiered fountain standing in a round-topped niche: a half-round basin, two bowls on a stem, a finial. */
  fountain: () => {
    const sand = 0xd8c49a, niche = 0x8a7a5c, dry = 0x3a3328, trim = 0xb09a70, z = 0.55;
    return [
      part(box(2.2, 3.6, 0.2), niche, [0, 1.8, 0.1]),
      part(halfCyl(1.1, 1.1, 0.2), niche, [0, 3.6, 0.1], [-HALF_PI, 0, 0]),
      part(halfCyl(0.95, 0.85, 0.6), sand, [0, 0.3, 0.2]),
      part(halfCyl(0.8, 0.8, 0.04), dry, [0, 0.59, 0.2]),
      part(new THREE.TorusGeometry(0.9, 0.07, 5, 20, Math.PI), trim, [0, 0.62, 0.2], [HALF_PI, 0, 0]),
      part(cyl(0.16, 0.22, 1.7, 10), sand, [0, 1.45, z]),
      part(cyl(0.55, 0.2, 0.28, 16), sand, [0, 2.44, z]),
      part(cyl(0.5, 0.5, 0.03, 16), dry, [0, 2.58, z]),
      part(cyl(0.09, 0.12, 0.8, 8), sand, [0, 2.98, z]),
      part(cyl(0.34, 0.12, 0.2, 14), sand, [0, 3.48, z]),
      part(cyl(0.3, 0.3, 0.025, 14), dry, [0, 3.58, z]),
      part(cyl(0.05, 0.09, 0.5, 8), trim, [0, 3.83, z]),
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
    return [
      part(box(1.2, 1.0, 0.7), 0x9a7a52, [0, 0.5, 0.35]),
      part(box(1.35, 0.12, 0.8), 0x7a5c3a, [0, 1.06, 0.4]),
      part(cyl(0.34, 0.2, 0.26, 10), 0x6a4a2a, [0, 1.25, 0.4]),
      part(box(2.5, 2.9, 0.14), 0x5a3a24, [0, cy, 0.07]),
      part(cyl(0.75, 0.75, 0.2, 28), 0xd8622a, [0, cy, 0.24], [HALF_PI, 0, 0]),
      part(new THREE.TorusGeometry(0.52, 0.06, 6, 28), ray, [0, cy, 0.35]),
      part(ball(0.22), ray, [0, cy, 0.34]),
      ...rays,
    ];
  },

  /** One pillar still carrying most of its arch, the other snapped off, the fallen stones below. */
  arch: () => {
    const stone = 0xbab3a5, rubble = 0x9d968a, past = 0.7; // radians of arc still standing beyond the keystone
    return [
      part(box(0.7, 3.8, 0.7), stone, [-0.85, 1.9, 0.35]),
      part(box(0.82, 0.28, 0.8), stone, [-0.85, 3.94, 0.4]),
      // A square-sectioned ring reads as dressed blocks.
      part(new THREE.TorusGeometry(0.85, 0.3, 4, 7, HALF_PI + past), stone, [0, 4.08, 0.4], [0, 0, HALF_PI - past]),
      part(box(0.7, 2.0, 0.7), stone, [0.85, 1.0, 0.35]),
      part(box(0.7, 0.5, 0.7), rubble, [0.8, 2.25, 0.38], [0, 0, 0.3]),
      part(box(0.6, 0.4, 0.5), rubble, [0.05, 0.2, 0.75], [0, 0.5, 0]),
      part(box(0.5, 0.35, 0.45), rubble, [-0.25, 0.18, 0.85], [0, -0.7, 0]),
      part(box(0.45, 0.4, 0.4), stone, [0.35, 0.62, 0.72], [0.2, 0.3, 0.5]),
    ];
  },

  /** Three dark tapering menhirs, the tallest ringed with lichen, a fallen one at their feet. */
  stones: () => {
    const slate = 0x4d525c;
    const menhir = (x: number, h: number, z: number, tilt: number) =>
      part(cyl(0.22, 0.42, h, 5), slate, [x, h / 2 + 0.06, z], [0, 0.4 * x, tilt]);
    return [
      menhir(-0.78, 3.6, 0.5, 0.06),
      menhir(0.04, 4.7, 0.45, 0),
      menhir(0.8, 3.0, 0.55, -0.12),
      part(cyl(0.38, 0.385, 0.16, 5), 0x76866a, [0.04, 1.2, 0.45], [0, 0.016, 0]),
      part(new THREE.DodecahedronGeometry(0.34), slate, [0.3, 0.21, 0.8], [0, 0.8, 0], [1.1, 0.6, 1]),
    ];
  },

  /** A bleached, leafless tree spreading its branches along the wall. */
  tree: () => {
    const wood = 0xb3a690, z = 0.55;
    /** From (x, y), leaning `a` off vertical (positive leans toward −x), `len` long, `r` thick at the base. */
    const branch = (x: number, y: number, a: number, len: number, r: number) =>
      part(cyl(r * 0.4, r, len, 5), wood, [x - (Math.sin(a) * len) / 2, y + (Math.cos(a) * len) / 2, z], [0, 0, a]);
    return [
      part(cyl(0.24, 0.4, 3.2, 7), wood, [0, 1.6, z]),
      branch(0, 3.1, -0.12, 1.7, 0.24),
      branch(0, 2.9, 0.9, 1.5, 0.12),
      branch(0.05, 3.4, -0.8, 1.4, 0.11),
      branch(0.12, 4.4, 0.35, 1.1, 0.08),
      branch(0.18, 4.5, -1.1, 0.9, 0.07),
      branch(-0.8, 3.6, 0.2, 0.7, 0.05),
      branch(0.75, 4.1, -0.3, 0.6, 0.05),
      // Roots running out along the ground: east, west and toward the corridor.
      part(cyl(0.03, 0.16, 0.9, 5), 0x8a7d68, [0.74, 0.11, z], [0, 0, -HALF_PI - 0.2]),
      part(cyl(0.03, 0.16, 0.9, 5), 0x8a7d68, [-0.74, 0.11, z], [0, 0, HALF_PI + 0.2]),
      part(cyl(0.03, 0.14, 0.4, 5), 0x8a7d68, [0, 0.16, 0.95], [HALF_PI + 0.2, 0, 0]),
      part(ball(0.12, 8, 6), 0x3a3228, [0.05, 2.1, 0.93]),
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

let material: THREE.MeshStandardMaterial | null = null;

/** The landmark `kind` (a SECTORS landmark kind) as one merged mesh, standing at `spot` in `cell`. */
export function buildLandmark(kind: string, cell: number, spot: LandmarkSpot): THREE.Object3D {
  const build = BUILDERS[kind];
  if (!build) throw new Error(`unknown landmark kind "${kind}"`);
  const mesh = new THREE.Mesh(mergeParts(build()), (material ??= partsMaterial()));
  mesh.name = `landmark-${kind}`;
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

/** Every sector's landmark in its landmark cell, in sector order. */
export function buildLandmarks(world: World): THREE.Group {
  const g = new THREE.Group();
  g.name = 'landmarks';
  SECTORS.forEach((s) => {
    const cell = world.landmarks[s.id];
    g.add(buildLandmark(s.landmark.kind, cell, landmarkSpot(world, cell)));
  });
  return g;
}
