import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import {
  CELL_COUNT, DIRS, EDGE_COUNT, N, SIDE_UNIT, WALL_FACE, cellCenter, cellIdx, edgeBetween, gridIndex, type Dir, type Walls,
} from '../core/grid';
import type { Layout } from '../core/layout';
import { BASE_SOLIDS } from '../core/baseLayout';
import { LANDMARK_FOOTPRINT, landmarkSpot, type LandmarkSpot } from '../core/placements';
import { DOOR_BLOCKS_ABOVE, gatePoseAt, locksAt, shiftPoseAt, vaultDoorPoseAt } from '../core/timeline';
import {
  WALL_LENGTH, boundaryBox, boxAt, edgeBox, gateLeafCenter, lineOf, shiftWallCenter, type WallBox,
} from '../core/wallBoxes';
import { editSets, type EditSets, type WallEdits } from '../core/wallEdits';
import type { World } from '../core/world';

export type { WallBox };

/**
 * Pushes a circle out of every box it overlaps, three passes.
 * Moving boxes go first and push perpendicular to their `line` toward the side the centre is on (ties go to the +
 * side), so a closing wall can never shove the player along it. Static corners follow the contact normal. Inside a box we take the shortest way out.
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
      const dx = x - Math.min(Math.max(x, b.minX), b.maxX);
      const dz = z - Math.min(Math.max(z, b.minZ), b.maxZ);
      if (dx && dz) {
        const excess = r / Math.hypot(dx, dz) - 1;
        x += dx * excess;
        z += dz * excess;
        continue;
      }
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
/** A BoxSource that can take the world's edits (core/wallEdits, as sets) on each call: staticBoxSource's. */
export type EditedSource = (x: number, z: number, edits?: EditSets) => WallBox[];

const clampCell = (v: number): number => Math.min(N - 1, Math.max(0, v));

/**
 * Static walls plus boundary boxes for the 3x3 cells around (x, z), clamped to the grid.
 * Boxes are built once and reused; each call allocates only its small result array.
 */
export function staticBoxSource(walls: Walls): EditedSource {
  const edgeCache: (WallBox | undefined)[] = new Array(EDGE_COUNT);
  const boundaryCache = new Map<number, WallBox>();

  const wallBox = (e: number): WallBox => (edgeCache[e] ??= edgeBox(e));
  const boundary = (c: number, di: number): WallBox => {
    const key = c * 4 + di;
    let b = boundaryCache.get(key);
    if (!b) boundaryCache.set(key, (b = boundaryBox(c, DIRS[di])));
    return b;
  };

  return (x, z, edits) => {
    const cx = clampCell(gridIndex(x));
    const cy = clampCell(gridIndex(z));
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
          const [ox, oz] = SIDE_UNIT[d];
          const nx = xx + ox, ny = y + oz;
          if (nx < 0 || nx >= N || ny < 0 || ny >= N) {
            if (!edits?.sides.has(c * 4 + di)) out.push(boundary(c, di));
          } else {
            const e = edgeBetween(c, cellIdx(nx, ny));
            if (edits ? !edits.open.has(e) && (walls[e] === 1 || edits.closed.has(e)) : walls[e] === 1) out.push(wallBox(e));
          }
        }
      }
    }
    return out;
  };
}

/** The poses at one time point, each worked out on first use, and the core door's (coreDoorPoseAt, real time). */
class PosesAt {
  private shift?: Float32Array;
  private gate?: number;
  /** Every lock standing, by edge: locksAt, once. */
  private locks?: Map<number, number>;
  constructor(private readonly layout: Layout, private readonly tp: TimePoint, readonly corePose: number, private readonly held: boolean) {}
  shiftPose(id: number): number { return (this.shift ??= shiftPoseAt(this.layout, this.tp))[id]; }
  gatePose(): number { return (this.gate ??= gatePoseAt(this.tp, this.held)); }
  /** Gate `d`'s: the north one may be shut by hand by day (beta 15d, core/timeline gatePoseOf). */
  gatePoseOf(d: Dir): number { return d === 'N' ? Math.max(this.gatePose(), this.layout.base.northHand ?? 0) : this.gatePose(); }
  doorPose(vault: number): number { return vaultDoorPoseAt(this.layout.vaults[vault], this.tp); }
  /** The lock on `edge`: 0 while it is down in the floor. */
  lockPose(edge: number): number {
    this.locks ??= new Map(locksAt(this.layout, this.tp).map(({ edge: e, pose }) => [e, pose]));
    return this.locks.get(edge) ?? 0;
  }
}

/** A wall piece that moves: its reach (every box it can ever fill, grown by a cell) and its box, if any, at given poses. */
interface Mover {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** A piece a broken build leaves passable (beta stage 10, Disconnected): a shift wall, the core door, a lock. */
  breaks: boolean;
  boxFor(p: PosesAt): WallBox | null;
}

function mover(extent: WallBox[], boxFor: (p: PosesAt) => WallBox | null, breaks = false): Mover {
  const g = CONFIG.CELL;
  return {
    minX: Math.min(...extent.map((b) => b.minX)) - g, maxX: Math.max(...extent.map((b) => b.maxX)) + g,
    minZ: Math.min(...extent.map((b) => b.minZ)) - g, maxZ: Math.max(...extent.map((b) => b.maxZ)) + g,
    breaks, boxFor,
  };
}

function leafBox(edge: number, side: -1 | 1, pose: number): WallBox {
  const c = gateLeafCenter(edge, side, pose);
  return boxAt(c.x, c.z, lineOf(edge), WALL_LENGTH / 2, true);
}

/**
 * Shift walls, gate half-leaves, vault doors, the core door and a lock on every border passage. Every box they give is
 * `moving`, at rest too, so one that rises or closes where the player stands pushes them out across its line, into one
 * of the cells either side of it, never along it.
 */
function buildMovers(world: Layout): Mover[] {
  const out: Mover[] = [];
  for (const sw of world.shiftWalls) {
    const line = lineOf(sw.edges[0]);
    out.push(mover(sw.edges.map(edgeBox), (p) => {
      const c = shiftWallCenter(sw, p.shiftPose(sw.id));
      return boxAt(c.x, c.z, line, WALL_LENGTH, true);
    }, true));
  }
  for (const d of DIRS) {
    const e = world.base.gateEdges[d];
    for (const side of [-1, 1] as const) {
      out.push(mover([leafBox(e, side, 0), leafBox(e, side, 1)], (p) => leafBox(e, side, p.gatePoseOf(d))));
    }
  }
  world.vaults.forEach((v, i) => {
    const door: WallBox = { ...edgeBox(v.door), moving: true };
    out.push(mover([door], (p) => (p.doorPose(i) > DOOR_BLOCKS_ABOVE ? door : null)));
  });
  const core: WallBox = { ...edgeBox(world.base.sealed.door), moving: true };
  out.push(mover([core], (p) => (p.corePose > DOOR_BLOCKS_ABOVE ? core : null), true));
  for (const { edge } of world.passages) {
    const lock: WallBox = { ...edgeBox(edge), moving: true };
    out.push(mover([lock], (p) => (p.lockPose(edge) > DOOR_BLOCKS_ABOVE ? lock : null), true));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Solid props (ruling R7)

/**
 * How far a prop's box may reach from its cell centre toward any side but the wall it backs onto. A wall closing on
 * that side pushes the player flat against it, and this leaves them a player's width plus a little beside the prop,
 * so a closing wall never pins them against a prop (ruling R23).
 */
const PROP_REACH = WALL_FACE - 2 * CONFIG.PLAYER.radius - 0.02;

/** A landmark shrunk into a corner is solid in a square from this far out from the cell centre to PROP_REACH, on both axes. */
const CORNER_SOLID_FROM = 0.42;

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

/**
 * Every solid prop as a static box: each landmark (in world.landmarks order), then everything solid in the base
 * (BASE_SOLIDS: its buildings, the shelter's walls and each trunk's square).
 */
export function propBoxes(world: World): WallBox[] {
  return [
    ...world.landmarks.map((l) => landmarkBox(l.kind, l.cell, landmarkSpot(world, l.cell))),
    ...BASE_SOLIDS.map((b): WallBox => ({ ...b, line: 'x', moving: false })),
  ];
}

interface Extent { minX: number; maxX: number; minZ: number; maxZ: number }
/** Cells holding nothing share this list. */
const NONE: readonly never[] = [];

/**
 * The items whose extent, grown by `grow` m, overlaps each cell, in the order given, so a lookup scans the few near a
 * point rather than every one in the maze. A point off the grid looks in the nearest cell, whose list holds every item
 * reaching past it. Cells with none are left empty (read them `?? NONE`).
 */
function byCell<T extends Extent>(items: readonly T[], grow: number): (T[] | undefined)[] {
  const out: (T[] | undefined)[] = new Array(CELL_COUNT);
  for (const m of items) {
    const x0 = clampCell(gridIndex(m.minX - grow)), x1 = clampCell(gridIndex(m.maxX + grow));
    const y0 = clampCell(gridIndex(m.minZ - grow)), y1 = clampCell(gridIndex(m.maxZ + grow));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) (out[cellIdx(x, y)] ??= []).push(m);
  }
  return out;
}

const liveParts = new WeakMap<World, { fixed: EditedSource; props: (WallBox[] | undefined)[]; movers: (Mover[] | undefined)[] }>();

/** A prop counts for a point within this many metres of its box (the 3x3 cells the fixed walls are taken from). */
const PROP_NEAR = CONFIG.CELL;

/**
 * The walls at `tp`: fixed walls, the boundary and the solid props within PROP_NEAR (cached per world, the props
 * bucketed by cell), plus the moving pieces at their poses. Only props and movers listed in the cell of (x, z) are
 * checked, and the poses are worked out once per source. `corePose` is the core door's (coreDoorPoseAt): 1 while the
 * run has it shut. It is required, never a default (I3). `held` is RunWalls.gatesHeld: the gates stand open all night, so
 * their leaves have no box (a ruled exception to I3, as the story is the only thing that holds them). `edits` are the
 * run's (RunWalls.edits, beta stage 08): an open edge or outer side has no box, a shut edge has its wall's. `broken` is a
 * build stuck mid-way (beta stage 10, Disconnected's two minutes: game/loadWindow): the shift walls, the core door and
 * the locks have no box, so they walk through; the gates and the vault doors stand as ever.
 */
export function liveBoxSource(world: World, tp: TimePoint, corePose: number, held = false, edits?: WallEdits, broken = false): BoxSource {
  let parts = liveParts.get(world);
  if (!parts) {
    const props = byCell(propBoxes(world), PROP_NEAR);
    liveParts.set(world, (parts = { fixed: staticBoxSource(world.fixed), props, movers: byCell(buildMovers(world), 0) }));
  }
  const { fixed, props, movers } = parts;
  const poses = new PosesAt(world, tp, corePose, held);
  const g = PROP_NEAR, sets = edits ? editSets(edits) : undefined;
  return (x, z) => {
    const out = fixed(x, z, sets);
    const cell = cellIdx(clampCell(gridIndex(x)), clampCell(gridIndex(z)));
    for (const b of props[cell] ?? NONE) if (x >= b.minX - g && x <= b.maxX + g && z >= b.minZ - g && z <= b.maxZ + g) out.push(b);
    for (const m of movers[cell] ?? NONE) {
      if ((broken && m.breaks) || x < m.minX || x > m.maxX || z < m.minZ || z > m.maxZ) continue;
      const b = m.boxFor(poses);
      if (b) out.push(b);
    }
    return out;
  };
}
