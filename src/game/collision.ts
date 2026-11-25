import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import {
  DIRS, EDGE_COUNT, N, cellCenter, cellIdx, edgeBetween, edgeCenter, edgeIsVertical,
  type Dir, type Walls,
} from '../core/grid';
import type { Layout } from '../core/layout';
import type { ShiftWall } from '../core/shiftWalls';
import { gatePoseAt, shiftPoseAt, vaultDoorPoseAt } from '../core/timeline';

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

function boxAt(cx: number, cz: number, line: 'x' | 'z', len = LENGTH, moving = false): WallBox {
  const hx = (line === 'z' ? CONFIG.WALL_T : len) / 2;
  const hz = (line === 'z' ? len : CONFIG.WALL_T) / 2;
  return { minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, line, moving };
}

const lineOf = (e: number): 'x' | 'z' => (edgeIsVertical(e) ? 'z' : 'x');

/** Box for the wall on edge `e`: 0.6 thick, 4.6 long. A vertical edge separates x from x+1, so it runs along z. */
export function edgeBox(e: number): WallBox {
  const c = edgeCenter(e);
  return boxAt(c.x, c.z, lineOf(e));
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

/** Centre of gate half-leaf `side` (-1 or 1) on gate edge `edge`: pose 0 is open, inside the next wall along, 1 is closed. */
export function gateLeafCenter(edge: number, side: -1 | 1, pose: number): { x: number; z: number } {
  const c = edgeCenter(edge);
  const offset = side * (LENGTH / 4 + (1 - pose) * (LENGTH / 2));
  return edgeIsVertical(edge) ? { x: c.x, z: c.z + offset } : { x: c.x + offset, z: c.z };
}

/** Centre of shift wall `sw` at `pose`: on edges[0] at 0 and edges[1] at 1, sliding along their shared line. */
export function shiftWallCenter(sw: ShiftWall, pose: number): { x: number; z: number } {
  const a = edgeCenter(sw.edges[0]), b = edgeCenter(sw.edges[1]);
  return { x: a.x + (b.x - a.x) * pose, z: a.z + (b.z - a.z) * pose };
}

/** A vault door only blocks once it has risen past this pose. */
const DOOR_BLOCKS_ABOVE = 0.1;

/** The poses at one time point, each worked out on first use. */
class PosesAt {
  private shift?: Float32Array;
  private gate?: number;
  constructor(private readonly layout: Layout, private readonly tp: TimePoint) {}
  shiftPose(id: number): number { return (this.shift ??= shiftPoseAt(this.layout, this.tp))[id]; }
  gatePose(): number { return (this.gate ??= gatePoseAt(this.tp)); }
  doorPose(vault: number): number { return vaultDoorPoseAt(this.layout.vaults[vault], this.tp); }
}

/** A wall piece that moves: its reach (every box it can ever fill, grown by a cell) and its box, if any, at given poses. */
interface Mover {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  boxFor(p: PosesAt): WallBox | null;
}

function mover(extent: WallBox[], boxFor: (p: PosesAt) => WallBox | null): Mover {
  const g = CONFIG.CELL;
  return {
    minX: Math.min(...extent.map((b) => b.minX)) - g, maxX: Math.max(...extent.map((b) => b.maxX)) + g,
    minZ: Math.min(...extent.map((b) => b.minZ)) - g, maxZ: Math.max(...extent.map((b) => b.maxZ)) + g,
    boxFor,
  };
}

function leafBox(edge: number, side: -1 | 1, pose: number): WallBox {
  const c = gateLeafCenter(edge, side, pose);
  return boxAt(c.x, c.z, lineOf(edge), LENGTH / 2, true);
}

/** Shift walls, gate half-leaves and vault doors. Every box they give is `moving`, at rest too. */
function buildMovers(world: Layout): Mover[] {
  const out: Mover[] = [];
  for (const sw of world.shiftWalls) {
    const line = lineOf(sw.edges[0]);
    out.push(mover(sw.edges.map(edgeBox), (p) => {
      const c = shiftWallCenter(sw, p.shiftPose(sw.id));
      return boxAt(c.x, c.z, line, LENGTH, true);
    }));
  }
  for (const d of DIRS) {
    const e = world.base.gateEdges[d];
    for (const side of [-1, 1] as const) {
      out.push(mover([leafBox(e, side, 0), leafBox(e, side, 1)], (p) => leafBox(e, side, p.gatePose())));
    }
  }
  world.vaults.forEach((v, i) => {
    const door: WallBox = { ...edgeBox(v.door), moving: true };
    out.push(mover([door], (p) => (p.doorPose(i) > DOOR_BLOCKS_ABOVE ? door : null)));
  });
  return out;
}

const liveParts = new WeakMap<Layout, { fixed: BoxSource; movers: Mover[] }>();

/**
 * The walls at `tp`: fixed walls and the boundary (cached per world), plus the moving pieces at their poses.
 * Only movers whose reach covers (x, z) are posed, and the poses are worked out once per source.
 */
export function liveBoxSource(world: Layout, tp: TimePoint): BoxSource {
  let parts = liveParts.get(world);
  if (!parts) liveParts.set(world, (parts = { fixed: staticBoxSource(world.fixed), movers: buildMovers(world) }));
  const { fixed, movers } = parts;
  const poses = new PosesAt(world, tp);
  return (x, z) => {
    const out = fixed(x, z);
    for (const m of movers) {
      if (x < m.minX || x > m.maxX || z < m.minZ || z > m.maxZ) continue;
      const b = m.boxFor(poses);
      if (b) out.push(b);
    }
    return out;
  };
}
