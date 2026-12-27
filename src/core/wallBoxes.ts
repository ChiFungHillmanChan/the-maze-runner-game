import { CONFIG } from '../config';
import { SIDE_UNIT, cellCenter, edgeCenter, edgeCenterInto, edgeIsVertical, type Dir } from './grid';
import type { ShiftWall } from './shiftWalls';

// Where every wall piece stands as an axis-aligned box: the shared geometry of collision (game/collision.ts), the
// wall meshes (render/maze.ts) and the debug map. Pure: no three, no DOM.

/** Axis-aligned wall box. `line` is the axis the wall runs along. */
export interface WallBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  line: 'x' | 'z';
  moving: boolean;
  /** A walk-in house's wall (core/baseLayout BaseBox.wall): it always cuts the chase arm, however thin. */
  wall?: true;
  /** A walk-in house's furniture (BaseBox.furniture): it stops a body; the camera and a look pass over it. */
  furniture?: true;
  /** Furniture as high as a face (BaseBox.tall): a talk's camera is not put behind it. */
  tall?: true;
}

/**
 * Where the ground segment from (ax, az) to (bx, bz) first enters box `b` grown by `grow` on every side, as a share of the
 * segment (a slab test): 0 when it starts inside, Infinity when it misses or stops short.
 */
export function segmentEntry(
  ax: number, az: number, bx: number, bz: number, b: Readonly<{ minX: number; maxX: number; minZ: number; maxZ: number }>, grow: number,
): number {
  const minX = b.minX - grow, maxX = b.maxX + grow, minZ = b.minZ - grow, maxZ = b.maxZ + grow;
  let from = 0, to = 1;
  const dx = bx - ax, dz = bz - az;
  if (Math.abs(dx) < 1e-9) {
    if (ax < minX || ax > maxX) return Infinity;
  } else {
    const ta = (minX - ax) / dx, tb = (maxX - ax) / dx;
    from = Math.max(from, Math.min(ta, tb));
    to = Math.min(to, Math.max(ta, tb));
  }
  if (Math.abs(dz) < 1e-9) {
    if (az < minZ || az > maxZ) return Infinity;
  } else {
    const ta = (minZ - az) / dz, tb = (maxZ - az) / dz;
    from = Math.max(from, Math.min(ta, tb));
    to = Math.min(to, Math.max(ta, tb));
  }
  return from <= to ? from : Infinity;
}

/** Wall thickness plus the overlap that closes the corners between neighbouring walls. */
export const WALL_LENGTH = CONFIG.CELL + CONFIG.WALL_T;

export function boxAt(cx: number, cz: number, line: 'x' | 'z', len = WALL_LENGTH, moving = false): WallBox {
  const hx = (line === 'z' ? CONFIG.WALL_T : len) / 2;
  const hz = (line === 'z' ? len : CONFIG.WALL_T) / 2;
  return { minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, line, moving };
}

/** The axis the wall on edge `e` runs along: a vertical edge separates x from x+1, so it runs along z. */
export const lineOf = (e: number): 'x' | 'z' => (edgeIsVertical(e) ? 'z' : 'x');

/** Box for the wall on edge `e`: 0.6 thick, 4.6 long. */
export function edgeBox(e: number): WallBox {
  const c = edgeCenter(e);
  return boxAt(c.x, c.z, lineOf(e));
}

/** Box for the outer-boundary wall on side `d` of cell `c`. */
export function boundaryBox(c: number, d: Dir): WallBox {
  const ctr = cellCenter(c);
  const [ox, oz] = SIDE_UNIT[d];
  const half = CONFIG.CELL / 2;
  return boxAt(ctr.x + ox * half, ctr.z + oz * half, d === 'N' || d === 'S' ? 'x' : 'z');
}

/**
 * Scratch for the edge centres gateLeafCenter and shiftWallCenter read, which the render and collision ask for every
 * frame: written and read within one call, never handed out.
 */
const EDGE_A = { x: 0, z: 0 }, EDGE_B = { x: 0, z: 0 };

/** Centre of gate half-leaf `side` (-1 or 1) on gate edge `edge`: pose 0 is open, inside the next wall along, 1 is closed. */
export function gateLeafCenter(edge: number, side: -1 | 1, pose: number): { x: number; z: number } {
  const c = edgeCenterInto(edge, EDGE_A);
  const offset = side * (WALL_LENGTH / 4 + (1 - pose) * (WALL_LENGTH / 2));
  return edgeIsVertical(edge) ? { x: c.x, z: c.z + offset } : { x: c.x + offset, z: c.z };
}

/** Centre of shift wall `sw` at `pose`: on edges[0] at 0 and edges[1] at 1, sliding along their shared line. */
export function shiftWallCenter(sw: ShiftWall, pose: number): { x: number; z: number } {
  const a = edgeCenterInto(sw.edges[0], EDGE_A), b = edgeCenterInto(sw.edges[1], EDGE_B);
  return { x: a.x + (b.x - a.x) * pose, z: a.z + (b.z - a.z) * pose };
}
