import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import {
  DIRS, EDGE_COUNT, N, SIDE_UNIT, cellCenter, cellIdx, edgeBetween, edgeCenter, edgeIsVertical,
  type Dir, type Walls,
} from '../core/grid';
import type { Layout } from '../core/layout';
import { landmarkSpot, type LandmarkSpot } from '../core/placements';
import { SECTORS } from '../core/sectors';
import type { ShiftWall } from '../core/shiftWalls';
import { gatePoseAt, shiftPoseAt, vaultDoorPoseAt } from '../core/timeline';
import type { World } from '../core/world';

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

/** True when a circle at (x, z) of radius r overlaps any of `boxes`. */
export function overlapsAny(x: number, z: number, r: number, boxes: readonly WallBox[]): boolean {
  return boxes.some((b) => overlaps(x, z, r, b));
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

// ---------------------------------------------------------------------------------------------------------------
// Solid props (ruling R7)

/** Distance from a cell centre to the face of the wall on one of its sides. */
const WALL_FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;
/**
 * How far a prop's box may reach from its cell centre toward any side but the wall it backs onto. A wall closing on
 * that side pushes the player flat against it, and this leaves them a player's width plus a little beside the prop,
 * so a closing wall never pins them against a prop (ruling R23).
 */
const PROP_REACH = WALL_FACE - 2 * CONFIG.PLAYER.radius - 0.02;

/** A landmark's solid base in its wall frame: from x0 to x1 along the face, and `depth` from the face into the cell. */
interface Footprint {
  x0: number;
  x1: number;
  depth: number;
}

/**
 * What the player bumps into of each landmark that render/landmarks.ts builds: its parts below head height, cut to
 * PROP_REACH along the face. Higher parts may overhang it, but the eye stays a player radius from the box.
 */
const LANDMARK_FOOTPRINT: Readonly<Record<string, Footprint>> = {
  statue: { x0: -0.88, x1: 0.95, depth: 1.05 },
  fountain: { x0: -0.95, x1: 0.95, depth: 1.15 },
  sun: { x0: -0.68, x1: 0.68, depth: 0.8 },
  arch: { x0: -0.95, x1: 0.95, depth: 1.0 },
  stones: { x0: -0.95, x1: 0.95, depth: 1.0 },
  tree: { x0: -0.5, x1: 0.5, depth: 1.0 },
  bell: { x0: -0.95, x1: 0.95, depth: 0.85 },
  eye: { x0: -0.5, x1: 0.5, depth: 0.8 },
};
/** A landmark shrunk into a corner is solid in a square from this far out from the cell centre to PROP_REACH, on both axes. */
const CORNER_SOLID_FROM = 0.42;

/** Where the Yard's campfire burns, and the half-width of its solid stone ring. render/props.ts builds it here. */
export const CAMPFIRE = { x: 0, z: 3.7, half: 0.5 } as const;
/**
 * The crates on the Yard floor, `size` m a side and turned `turn` radians; render/props.ts builds them, with one more
 * stacked on the first two. Each is solid in its square unturned. The bedroll is ankle-high and stays walkable.
 */
export const YARD_CRATES = [
  { x: -2.7, z: 2.3, size: 0.8, turn: 0.3 },
  { x: -3.6, z: 2.7, size: 0.8, turn: -0.2 },
  { x: 3.1, z: 2.0, size: 0.7, turn: 0.15 },
] as const;

/** The static box spanning the given x and z values. */
const spanBox = (xs: number[], zs: number[]): WallBox => ({
  minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), line: 'x', moving: false,
});

/** The solid box of landmark `kind` standing at `spot` in `cell`, placed as render/landmarks.ts places it. */
export function landmarkBox(kind: string, cell: number, spot: LandmarkSpot): WallBox {
  const c = cellCenter(cell);
  if (spot.length === 2) {
    const sx = spot.includes('E') ? 1 : -1, sz = spot.includes('S') ? 1 : -1;
    return spanBox([c.x + sx * CORNER_SOLID_FROM, c.x + sx * PROP_REACH], [c.z + sz * CORNER_SOLID_FROM, c.z + sz * PROP_REACH]);
  }
  // The wall frame as placeOnWall turns it: the face lies WALL_FACE toward the side, +x runs along it, +z faces in.
  const [nx, nz] = SIDE_UNIT[spot as Dir];
  const f = LANDMARK_FOOTPRINT[kind];
  const xs: number[] = [], zs: number[] = [];
  for (const u of [f.x0, f.x1]) for (const v of [0, f.depth]) {
    xs.push(c.x + nx * WALL_FACE - nz * u - nx * v);
    zs.push(c.z + nz * WALL_FACE + nx * u - nz * v);
  }
  return spanBox(xs, zs);
}

/** Every solid prop as a static box: each sector's landmark (in sector order), then the campfire and the crates. */
export function propBoxes(world: World): WallBox[] {
  return [
    ...SECTORS.map((s) => landmarkBox(s.landmark.kind, world.landmarks[s.id], landmarkSpot(world, world.landmarks[s.id]))),
    spanBox([CAMPFIRE.x - CAMPFIRE.half, CAMPFIRE.x + CAMPFIRE.half], [CAMPFIRE.z - CAMPFIRE.half, CAMPFIRE.z + CAMPFIRE.half]),
    ...YARD_CRATES.map((k) => spanBox([k.x - k.size / 2, k.x + k.size / 2], [k.z - k.size / 2, k.z + k.size / 2])),
  ];
}

const liveParts = new WeakMap<World, { fixed: BoxSource; props: WallBox[]; movers: Mover[] }>();

/**
 * The walls at `tp`: fixed walls, the boundary and the solid props (cached per world), plus the moving pieces at their
 * poses. Only movers whose reach covers (x, z) are posed, and the poses are worked out once per source.
 */
export function liveBoxSource(world: World, tp: TimePoint): BoxSource {
  let parts = liveParts.get(world);
  if (!parts) liveParts.set(world, (parts = { fixed: staticBoxSource(world.fixed), props: propBoxes(world), movers: buildMovers(world) }));
  const { fixed, props, movers } = parts;
  const poses = new PosesAt(world, tp);
  const g = CONFIG.CELL;
  return (x, z) => {
    const out = fixed(x, z);
    for (const b of props) if (x >= b.minX - g && x <= b.maxX + g && z >= b.minZ - g && z <= b.maxZ + g) out.push(b);
    for (const m of movers) {
      if (x < m.minX || x > m.maxX || z < m.minZ || z > m.maxZ) continue;
      const b = m.boxFor(poses);
      if (b) out.push(b);
    }
    return out;
  };
}
