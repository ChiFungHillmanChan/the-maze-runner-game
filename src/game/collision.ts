import { CONFIG } from '../config';
import {
  DIRS, EDGE_COUNT, N, cellCenter, cellIdx, cellXY, edgeBetween, edgeCenter, edgeIsVertical,
  type Dir, type Walls,
} from '../core/grid';

/** Axis-aligned wall box. `line` is the axis the wall runs along. */
export interface WallBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  line: 'x' | 'z';
  moving: boolean;
}

/** Wall thickness plus the overlap that closes the corners between neighbouring walls. */
const LENGTH = CONFIG.CELL + CONFIG.WALL_T;

function boxAt(cx: number, cz: number, line: 'x' | 'z'): WallBox {
  const hx = (line === 'z' ? CONFIG.WALL_T : LENGTH) / 2;
  const hz = (line === 'z' ? LENGTH : CONFIG.WALL_T) / 2;
  return { minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, line, moving: false };
}

/** Box for the wall on edge `e`: 0.6 thick, 4.6 long. A vertical edge separates x from x+1, so it runs along z. */
export function edgeBox(e: number): WallBox {
  const c = edgeCenter(e);
  return boxAt(c.x, c.z, edgeIsVertical(e) ? 'z' : 'x');
}

const SIDE_OFFSET: Record<Dir, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

/** Box for the outer-boundary wall on side `d` of cell `c`. */
export function boundaryBox(c: number, d: Dir): WallBox {
  const ctr = cellCenter(c);
  const [ox, oz] = SIDE_OFFSET[d];
  const half = CONFIG.CELL / 2;
  return boxAt(ctr.x + ox * half, ctr.z + oz * half, d === 'N' || d === 'S' ? 'x' : 'z');
}

/**
 * Pushes a circle out of every box it overlaps, three passes.
 * Moving boxes go first and push perpendicular to their `line` toward the side the centre is on (ties go to the +
 * side), so a closing wall can never shove the player along it. Static boxes push along the axis of least penetration.
 */
export function resolveCircle(x: number, z: number, r: number, boxes: readonly WallBox[]): { x: number; z: number } {
  for (let iter = 0; iter < 3; iter++) {
    for (const b of boxes) {
      if (!b.moving || !overlaps(x, z, r, b)) continue;
      if (b.line === 'z') x = x >= (b.minX + b.maxX) / 2 ? b.maxX + r : b.minX - r;
      else z = z >= (b.minZ + b.maxZ) / 2 ? b.maxZ + r : b.minZ - r;
    }
    for (const b of boxes) {
      if (b.moving || !overlaps(x, z, r, b)) continue;
      // Penetration of the box grown by r, per face; the smallest one is the way out.
      const left = x - (b.minX - r), right = b.maxX + r - x;
      const up = z - (b.minZ - r), down = b.maxZ + r - z;
      const m = Math.min(left, right, up, down);
      if (m === left) x = b.minX - r;
      else if (m === right) x = b.maxX + r;
      else if (m === up) z = b.minZ - r;
      else z = b.maxZ + r;
    }
  }
  return { x, z };
}

function overlaps(x: number, z: number, r: number, b: WallBox): boolean {
  const dx = x - Math.min(Math.max(x, b.minX), b.maxX);
  const dz = z - Math.min(Math.max(z, b.minZ), b.maxZ);
  return dx * dx + dz * dz < r * r;
}

/** The boxes that could touch a circle at (x, z). */
export type BoxSource = (x: number, z: number) => WallBox[];

const clampCell = (v: number): number => Math.min(N - 1, Math.max(0, v));

/**
 * Static walls plus boundary boxes for the 3x3 cells around (x, z), clamped to the grid.
 * Boxes are built once and reused; each call allocates only its small result array.
 */
export function staticBoxSource(walls: Walls): BoxSource {
  const edgeCache: (WallBox | undefined)[] = new Array(EDGE_COUNT);
  const boundaryCache = new Map<number, WallBox>();

  const wallBox = (e: number): WallBox => (edgeCache[e] ??= edgeBox(e));
  const boundary = (c: number, di: number): WallBox => {
    const key = c * 4 + di;
    let b = boundaryCache.get(key);
    if (!b) boundaryCache.set(key, (b = boundaryBox(c, DIRS[di])));
    return b;
  };

  return (x, z) => {
    const half = (N - 1) / 2;
    const cx = clampCell(Math.floor(x / CONFIG.CELL + 0.5) + half);
    const cy = clampCell(Math.floor(z / CONFIG.CELL + 0.5) + half);
    const x0 = clampCell(cx - 1), x1 = clampCell(cx + 1);
    const y0 = clampCell(cy - 1), y1 = clampCell(cy + 1);
    const out: WallBox[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let xx = x0; xx <= x1; xx++) {
        const c = cellIdx(xx, y);
        // Each shared edge is emitted once: E and S always, W and N only on the window's first column/row.
        for (let di = 0; di < 4; di++) {
          const d = DIRS[di];
          const owned = d === 'E' || d === 'S' || (d === 'W' && xx === x0) || (d === 'N' && y === y0);
          if (!owned) continue;
          const [ox, oz] = SIDE_OFFSET[d];
          const nx = xx + ox, ny = y + oz;
          if (nx < 0 || nx >= N || ny < 0 || ny >= N) out.push(boundary(c, di));
          else {
            const e = edgeBetween(c, cellIdx(nx, ny));
            if (walls[e] === 1) out.push(wallBox(e));
          }
        }
      }
    }
    return out;
  };
}
