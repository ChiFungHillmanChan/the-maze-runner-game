import * as THREE from 'three';
import { CONFIG } from '../../config';
import { SIDE_UNIT, WALL_FACE, type Dir } from '../../core/grid';
import { WALL_LENGTH } from '../../core/wallBoxes';
import { BURROW_WALL_H, burrowCells, burrowWalls } from '../../story/burrow';
import { part, type Part } from '../props';

// A section of the lab built into the rock, behind the collision plane. +z from the glass is into the
// passage. The glass itself is on the collision plane, so even a close chase camera stays outside.
export interface Bay {
  x: number;
  z: number;
  yaw: number;
  number: number;
}

// Cell and wall viewed from the path. The last four flank the machines in the chamber.
// These are unoccupied growth tanks and unfinished casts, distinct from the named, wakeable sleepers.
const WINDOWS: readonly [number, Dir][] = [
  [1, 'W'], [2, 'E'], [4, 'N'], [5, 'S'], [7, 'E'], [10, 'N'], [13, 'S'], [16, 'W'],
  [19, 'N'], [22, 'E'], [25, 'W'], [28, 'N'], [30, 'W'], [34, 'E'],
  [35, 'W'], [36, 'S'], [37, 'N'], [38, 'N'],
];

export const bays: readonly Bay[] = WINDOWS.map(([index, side], i) => {
  const { cx, cy } = burrowCells()[index], [dx, dz] = SIDE_UNIT[side];
  return { x: cx * CONFIG.CELL + dx * WALL_FACE, z: cy * CONFIG.CELL + dz * WALL_FACE, yaw: Math.atan2(-dx, -dz), number: i + 1 };
});

export const WINDOW = 2.72;
const PLATE = 0x596363;

/** The tunnels retain their original floor, roof and collision boxes. Split just the panels
 * with observation windows. Their sealed backs, fixtures and glazing are in the two detail batches. */
export function burrowParts(): Part[] {
  const out: Part[] = [];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const t = CONFIG.WALL_T, h = BURROW_WALL_H;
  for (const w of burrowWalls()) {
    const along = w.line === 'x';
    const sx = along ? WALL_LENGTH : t, sz = along ? t : WALL_LENGTH;
    x0 = Math.min(x0, w.x - sx / 2);
    x1 = Math.max(x1, w.x + sx / 2);
    z0 = Math.min(z0, w.z - sz / 2);
    z1 = Math.max(z1, w.z + sz / 2);
    const window = bays.some((b) => Math.hypot(b.x - w.x, b.z - w.z) < t);
    const width = window ? (WALL_LENGTH - WINDOW) / 2 : WALL_LENGTH;
    const wall = new THREE.BoxGeometry(along ? width : t, h, along ? t : width);
    for (const sign of window ? [-1, 1] : [0]) {
      const offset = sign * (WALL_LENGTH - width) / 2;
      out.push(part(wall.clone(), PLATE, [w.x + (along ? offset : 0), h / 2, w.z + (along ? 0 : offset)]));
    }
  }
  const slab = new THREE.BoxGeometry(x1 - x0, 0.2, z1 - z0);
  out.push(part(slab.clone(), 0x485252, [(x1 + x0) / 2, -0.1, (z1 + z0) / 2]));
  out.push(part(slab, 0x29333a, [(x1 + x0) / 2, h + 0.1, (z1 + z0) / 2]));
  return out;
}
