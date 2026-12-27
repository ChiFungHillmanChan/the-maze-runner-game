import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import {
  CELL_COUNT, DIRS, EDGE_COUNT, MID, N, SIDE_UNIT, cellCenter, cellIdx, cellXY, edgeBetween, edgeCells, edgeCenter, edgeCenterInto,
  edgeIsVertical, edgeOfSide, neighbor, worldToCell, type Dir,
} from '../core/grid';
import { bfsDistances } from '../core/pathfind';
import { rngFor, type Rng } from '../core/rng';
import { inSealed } from '../core/sealed';
import { isYard, ringDist, sectorOfCell } from '../core/sectors';
import { wallsForState } from '../core/shiftWalls';
import { WALL_LENGTH, shiftWallCenter } from '../core/wallBoxes';
import type { World } from '../core/world';
import type { ClimbKept } from './climbSave';
import type { DevSave } from './devlog';
import { isRaised, ladderStep } from './ladder';
import { flatDay } from './noWalls';
import { PIECE_IDS, PIECE_RULE, PIECE_ZONE, pieceDay, type PieceId } from './pieceIds';
import { isShortcut } from './shortcuts';
import { WHITE_RING, wallTopY, type Pad } from './tops';
import { wallNotes } from './wallNotes';

// Where the maze's six set pieces stand (S20; design docs/superpowers/specs/2026-12-05-maze-set-pieces-design.md), and
// what was done to them this pass. One per zone, near one of its landmarks where one fits (the button: the nearest fit
// to the north gate), in cells the seed picks (rngFor(seed, 'piece', id)): never the Yard, the sealed zone or a vault, so every one is reached from the Yard in every
// wall state, locks and all. A wall the pieces open or shut only ever has a way round on always-open edges (no shift
// wall, gate, door or lock: story/shortcuts' rule), so no edit cuts a cell off or opens a way past a lock. A maze
// with no room for a piece (1 seed in 100 has no ring for the corridor) goes without it. Pure; memoised per world.

/** One piece's place. */
export interface PieceSite {
  id: PieceId;
  zone: number;
  /** The cell it stands in: the doors' stand cell, the corridor ring's start, the cell under a pad. */
  cell: number;
  /** Where it stands, world metres: the doors' and the corridor's stand point, the button's post, the mark, a pad's centre. */
  x: number;
  z: number;
  /** The way it faces (0 north): at the doors, the corridor's first step, out of the button's or the mark's wall. */
  yaw: number;
  /**
   * Doors: the two doorway edges, left then right as you face them (two fixed walls side by side on one wall line).
   * Corridor: the ring's edges in walking order (ring[i] to ring[i + 1], the last back to the first). Button and prompt
   * mark: the fixed wall the prop stands against (the screen's). Pads: none.
   */
  edges: readonly number[];
  /** Corridor: the ring's cells in walking order from `cell`. */
  ring?: readonly number[];
  /** Corridor: the ring edge P24 shuts (the shortcut itself: the ring is its way round). */
  seal?: number;
  /** Floating wall and desk: the pad, at the unraised height (piecePads gives the height as the ladder stands). */
  pad?: Pad;
  /** The marked stretch of climbable wall a walking jump from the pad. */
  launch?: { cell: number; edge: number; x: number; z: number };
  /** A bare, optional wall with a permanent way round, opened as a reward. */
  passage?: number;
}

/** A pad's half width, metres. */
export const PIECE_PAD_HALF = 1;
/**
 * The least a pad's edge stands off every wall top, metres. The maze's walls stand every 4 m, so no spot over it is
 * more than 2.7 m off a top (a 2 m pad); the clearest spot of a zone is 2.7 m in every seed of 1..60. Only a jump
 * reaches a pad, a walking or a sprinting one (8 m, 12 m) from some top.
 */
export const PIECE_PAD_CLEAR = 2.5;
/**
 * The rings a pad's cells may stand in, tried in order: well inside the white model, so the tops round it are finished
 * ones; then up to two rings short of it, for a zone with no clear spot further in (none of seeds 1..60 needs it).
 */
/** Pads are looked for every CELL / PAD_GRID m (1 m). */
const PAD_GRID = 4;
/** Clearances past this count as equal (then the nearest a landmark wins): clearance reads tops within 2 cells. */
const PAD_CLEAR_CAP = 4;
export const PAD_RINGS: readonly number[] = [WHITE_RING - 4, WHITE_RING - 2];
/** Cells within this many (each way) of a landmark are tried first, nearest first. */
const NEAR = 10;
/** The button's post and the prompt mark stand this far from the cell's centre toward their wall (0.8 m off its face). */
const PROP_BACK = 0.9;
/** The corridor's ring: this many cells at least (a shortcut's way round is SHORTCUT_MIN steps or more) and at most. */
export const RING_MIN = 9;
export const RING_MAX = 14;
/**
 * The ring's length when zone C has no shortcut ring of RING_MAX cells (1 seed in 20 of 1..20: seed 9's shortest is 20):
 * then the shortest ring of the zone, up to this many.
 */
export const RING_FALLBACK = 24;
/** A doorway's way round (always-open edges) is this many steps at most: story/shortcuts' SHORTCUT_REACH. */
const DOOR_ROUND = 40;

const yawOf = (d: Dir): number => Math.atan2(SIDE_UNIT[d][0], -SIDE_UNIT[d][1]);
const LEFT: Readonly<Record<Dir, Dir>> = { N: 'W', E: 'N', S: 'E', W: 'S' };
const RIGHT: Readonly<Record<Dir, Dir>> = { N: 'E', E: 'S', S: 'W', W: 'N' };
const BACK: Readonly<Record<Dir, Dir>> = { N: 'S', E: 'W', S: 'N', W: 'E' };

/** What placement reads off a world, worked out once. */
interface Ground {
  world: World;
  /** 1 where an edge is open now and always: no fixed wall, shift wall's edge, gate, vault door, core door or passage. */
  open: Uint8Array;
  /**
   * 1 where a cell can hold a piece: out of the Yard, the sealed zone and the vaults. Every such cell is reached from the
   * Yard in every wall state, locks and all (core/shiftWalls allReachable, core/locks planLocks): no lock cuts one off.
   */
  ok: Uint8Array;
  /** The landmarks' cells and those round them: their own (a memento, a name, a keepsake is used there), so no prop stands in one. */
  marks: ReadonlySet<number>;
  /** Fixed walls something else hangs on (a hide spot, a page, the exit, a wall-top note): never a doorway or a prop's wall. */
  busy: Set<number>;
  /** The wall tops by cell (topIndex), for the pads; made when first asked for. */
  tops?: Box[][];
}

function groundOf(world: World): Ground {
  const open = new Uint8Array(EDGE_COUNT);
  for (let e = 0; e < EDGE_COUNT; e++) open[e] = world.fixed[e] === 1 ? 0 : 1;
  const shut = (e: number): void => {
    if (e >= 0) open[e] = 0;
  };
  for (const sw of world.shiftWalls) sw.edges.forEach(shut);
  Object.values(world.base.gateEdges).forEach(shut);
  for (const v of world.vaults) shut(v.door);
  shut(world.base.sealed.door);
  for (const ps of world.passages) shut(ps.edge);

  const vaults = new Set(world.vaults.map((v) => v.cell)), ok = new Uint8Array(CELL_COUNT);
  for (let c = 0; c < CELL_COUNT; c++) ok[c] = !isYard(c) && !inSealed(world.base.sealed, c) && !vaults.has(c) ? 1 : 0;

  const busy = new Set<number>();
  const hang = (cell: number, side: Dir): void => {
    if (cell >= 0) {
      const e = edgeOfSide(cell, side);
      if (e >= 0) busy.add(e);
    }
  };
  for (const h of world.hideSpots) hang(h.cell, h.side);
  for (const p of world.pages) if (!p.held) hang(p.cell, p.side);
  hang(world.exit.cell, world.exit.side);
  const half = CONFIG.CELL / 2;
  for (const n of wallNotes(world)) {
    // A note's top runs north-south (yaw 0) on a wall between two cells side by side, else between two one above the other.
    const a = n.yaw === 0 ? worldToCell(n.x - half, n.z) : worldToCell(n.x, n.z - half);
    const b = n.yaw === 0 ? worldToCell(n.x + half, n.z) : worldToCell(n.x, n.z + half);
    if (a >= 0 && b >= 0) busy.add(edgeBetween(a, b));
  }
  // A landmark's cell and the eight round it: its memento lies off its centre, in reach from the cell next door.
  const marks = new Set<number>();
  for (const l of world.landmarks) {
    const [lx, ly] = cellXY(l.cell);
    for (let y = Math.max(0, ly - 1); y <= Math.min(N - 1, ly + 1); y++) for (let x = Math.max(0, lx - 1); x <= Math.min(N - 1, lx + 1); x++) marks.add(cellIdx(x, y));
  }
  return { world, open, ok, busy, marks };
}

/** A fixed wall nothing else hangs on. */
const bareWall = (g: Ground, e: number): boolean => e >= 0 && g.world.fixed[e] === 1 && !g.busy.has(e);
/** A cell in `zone` that can hold a piece. */
const zoneCell = (g: Ground, c: number, zone: number): boolean => c >= 0 && g.ok[c] === 1 && sectorOfCell(c) === zone;

/**
 * The cells of `zone` in the order a piece tries them: near its landmarks first (the landmarks in a seeded order, each's
 * cells within NEAR nearest first, ties in a seeded order), then the rest of the zone in a seeded order.
 */
function searchOrder(world: World, zone: number, rng: Rng): number[] {
  const zoneCells: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) if (sectorOfCell(c) === zone) zoneCells.push(c);
  const shuffled = rng.shuffle(zoneCells.slice());
  const rank = new Map(shuffled.map((c, i) => [c, i]));
  const seen = new Set<number>(), out: number[] = [];
  for (const l of rng.shuffle(world.landmarks.filter((m) => m.zone === zone))) {
    const [lx, ly] = cellXY(l.cell), near: number[] = [];
    for (let y = Math.max(0, ly - NEAR); y <= Math.min(N - 1, ly + NEAR); y++) {
      for (let x = Math.max(0, lx - NEAR); x <= Math.min(N - 1, lx + NEAR); x++) {
        const c = cellIdx(x, y);
        if (sectorOfCell(c) === zone && !seen.has(c)) near.push(c);
      }
    }
    const d2 = (c: number): number => {
      const [x, y] = cellXY(c);
      return (x - lx) ** 2 + (y - ly) ** 2;
    };
    near.sort((a, b) => d2(a) - d2(b) || rank.get(a)! - rank.get(b)!);
    for (const c of near) {
      seen.add(c);
      out.push(c);
    }
  }
  for (const c of shuffled) if (!seen.has(c)) out.push(c);
  return out;
}

/** The button stands at least this many steps from the north gate: past the first corner, not in the gateway. */
const BUTTON_MIN = 4;

/** Zone A's cells by the walk from the north gate as day 1's walls stand, nearest first, from BUTTON_MIN steps on. */
function fromNorthGate(world: World): number[] {
  const start = edgeCells(world.base.gateEdges.N).find((c) => !isYard(c))!;
  const walls = wallsForState(world, world.states[0], { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: [] });
  const steps = bfsDistances(walls, [start]), out: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) if (sectorOfCell(c) === PIECE_ZONE.button && steps[c] >= BUTTON_MIN) out.push(c);
  return out.sort((a, b) => steps[a] - steps[b] || a - b);
}

type Fit = (g: Ground, c: number, rng: Rng) => Omit<PieceSite, 'id' | 'zone'> | null;

/**
 * Two Doors: `c` and a neighbour beside it (an always-open step apart), each with a bare fixed wall on the same side,
 * whose far cells are in the zone too, and each wall with a way round it on always-open edges (DOOR_ROUND steps at
 * most): each doorway is a pocket that rejoins the path. Opening them joins cells every wall state already joins, so it
 * cuts nothing off and bypasses no lock, gate or moving wall; shutting one again is the wall as it was.
 */
const doorsFit: Fit = (g, c, rng) => {
  const zone = PIECE_ZONE.doors;
  if (!zoneCell(g, c, zone)) return null;
  for (const d of rng.shuffle(DIRS.slice())) {
    const e1 = edgeOfSide(c, d);
    if (!bareWall(g, e1) || !zoneCell(g, neighbor(c, d), zone) || !wayRound(g, c, neighbor(c, d), e1, () => true, DOOR_ROUND)) continue;
    for (const side of rng.shuffle([LEFT[d], RIGHT[d]])) {
      const c2 = neighbor(c, side);
      if (!zoneCell(g, c2, zone) || g.open[edgeBetween(c, c2)] === 0) continue;
      const e2 = edgeOfSide(c2, d);
      if (!bareWall(g, e2) || !zoneCell(g, neighbor(c2, d), zone) || !wayRound(g, c2, neighbor(c2, d), e2, () => true, DOOR_ROUND)) continue;
      const a = cellCenter(c), b = cellCenter(c2);
      return { cell: c, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: yawOf(d), edges: side === LEFT[d] ? [e2, e1] : [e1, e2] };
    }
  }
  return null;
};

/** The button and the prompt mark: a bare fixed wall of `c` to stand against, the side across from it always open. */
function propFit(zone: number): Fit {
  return (g, c, rng) => {
    if (!zoneCell(g, c, zone) || g.marks.has(c)) return null;
    for (const w of rng.shuffle(DIRS.slice())) {
      const wall = edgeOfSide(c, w), ahead = edgeOfSide(c, BACK[w]);
      if (!bareWall(g, wall) || ahead < 0 || g.open[ahead] === 0) continue;
      // The button's third press opens the wall behind it. The two sides must already be linked.
      if (zone === PIECE_ZONE.button && (!zoneCell(g, neighbor(c, w), zone)
          || !wayRound(g, c, neighbor(c, w), wall, (k) => zoneCell(g, k, zone), DOOR_ROUND))) continue;
      const ctr = cellCenter(c), [ux, uz] = SIDE_UNIT[w];
      return { cell: c, x: ctr.x + ux * PROP_BACK, z: ctr.z + uz * PROP_BACK, yaw: yawOf(BACK[w]), edges: [wall],
        ...(zone === PIECE_ZONE.button ? { passage: wall } : {}) };
    }
    return null;
  };
}

/**
 * The corridor: a shortcut out of `c` (story/shortcuts: an always-open edge with a long way round) whose way round, on
 * always-open edges through zone C alone, makes a ring of RING_MIN..`max` cells. Its seal is the shortcut: the ring is
 * the way round, so shutting it cuts nothing off.
 */
const corridorFit = (max: number): Fit => (g, c, rng) => {
  const zone = PIECE_ZONE.corridor;
  if (!zoneCell(g, c, zone)) return null;
  for (const d of rng.shuffle(DIRS.slice())) {
    const b = neighbor(c, d);
    if (!zoneCell(g, b, zone)) continue;
    const e = edgeBetween(c, b);
    if (g.open[e] === 0 || !isShortcut(g.world, [], e)) continue;
    const way = wayRound(g, c, b, e, (k) => zoneCell(g, k, zone), max - 1);
    if (!way || way.length < RING_MIN) continue;
    const ring = way, edges = ring.map((k, i) => edgeBetween(k, ring[(i + 1) % ring.length]));
    const a = cellCenter(ring[0]), n = cellCenter(ring[1]);
    return { cell: c, x: a.x, z: a.z, yaw: Math.atan2(n.x - a.x, -(n.z - a.z)), edges, ring, seal: e };
  }
  return null;
};

/** The shortest walk from `a` to `b` (cells, both ends in) on always-open edges but `skip`, through cells `inside` takes, in `max` steps; else null. */
function wayRound(g: Ground, a: number, b: number, skip: number, inside: (c: number) => boolean, max: number): number[] | null {
  const from = new Map<number, number>([[a, -1]]);
  let frontier = [a];
  for (let step = 1; step <= max && frontier.length > 0; step++) {
    const next: number[] = [];
    for (const c of frontier) {
      for (const d of DIRS) {
        const n = neighbor(c, d);
        if (n < 0 || from.has(n) || !inside(n)) continue;
        const e = edgeBetween(c, n);
        if (e === skip || g.open[e] === 0) continue;
        from.set(n, c);
        if (n === b) {
          const path = [b];
          for (let k = c; k >= 0; k = from.get(k)!) path.push(k);
          return path.reverse();
        }
        next.push(n);
      }
    }
    frontier = next;
  }
  return null;
}

/** A wall's top as a box: centre and half sizes, metres. */
interface Box { x: number; z: number; hx: number; hz: number }

const EDGE_AT = { x: 0, z: 0 };
const stripOf = (e: number, x: number, z: number): Box =>
  edgeIsVertical(e) ? { x, z, hx: CONFIG.WALL_T / 2, hz: WALL_LENGTH / 2 } : { x, z, hx: WALL_LENGTH / 2, hz: CONFIG.WALL_T / 2 };

/**
 * Every wall top that stands or slides, filed under a cell: a fixed wall's under the cell west or north of it, a shift
 * wall's whole slide (the box round it at both ends) under the cell its middle lies in.
 */
function topIndex(world: World): Box[][] {
  const byCell: Box[][] = Array.from({ length: CELL_COUNT }, () => []);
  for (let c = 0; c < CELL_COUNT; c++) {
    for (const d of ['E', 'S'] as const) {
      const e = edgeOfSide(c, d);
      if (e < 0 || world.fixed[e] !== 1) continue;
      edgeCenterInto(e, EDGE_AT);
      byCell[c].push(stripOf(e, EDGE_AT.x, EDGE_AT.z));
    }
  }
  for (const sw of world.shiftWalls) {
    const a = shiftWallCenter(sw, 0), b = shiftWallCenter(sw, 1), s = stripOf(sw.edges[0], 0, 0);
    const x0 = Math.min(a.x, b.x) - s.hx, x1 = Math.max(a.x, b.x) + s.hx, z0 = Math.min(a.z, b.z) - s.hz, z1 = Math.max(a.z, b.z) + s.hz;
    const box = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 }, c = worldToCell(box.x, box.z);
    if (c >= 0) byCell[c].push(box);
  }
  return byCell;
}

/** Cells either way a top that can come within PIECE_PAD_CLEAR of a pad is filed: its middle is under 8 m off the pad's. */
const TOP_REACH = 2;

/** How far a square pad `half` m either side of (x, z) in cell (gx, gy) stands off the nearest top (Infinity: none within reach). */
function clearance(tops: readonly Box[][], gx: number, gy: number, x: number, z: number, half: number): number {
  let best = Infinity;
  for (let y = Math.max(0, gy - TOP_REACH); y <= Math.min(N - 1, gy + TOP_REACH); y++) {
    for (let k = Math.max(0, gx - TOP_REACH); k <= Math.min(N - 1, gx + TOP_REACH); k++) {
      for (const t of tops[cellIdx(k, y)]) {
        const dx = Math.max(Math.abs(x - t.x) - t.hx - half, 0), dz = Math.max(Math.abs(z - t.z) - t.hz - half, 0);
        best = Math.min(best, Math.hypot(dx, dz));
      }
    }
  }
  return best;
}

/**
 * A pad over nothing (the floating wall, the desk): the spot of `zone` (every metre) furthest from every wall top whose
 * cells under the pad can all hold a piece; of spots as clear, the nearest a landmark of the zone the seed picks. In
 * PAD_RINGS' first band if its clearest spot is PIECE_PAD_CLEAR m clear, else the next band's clearest; null with none.
 */
function padSite(g: Ground, id: 'floatWall' | 'desk', rng: Rng): Omit<PieceSite, 'id' | 'zone'> | null {
  const zone = PIECE_ZONE[id], tops = (g.tops ??= topIndex(g.world));
  const lm = rng.pick(g.world.landmarks.filter((l) => l.zone === zone)), at = cellCenter(lm.cell);
  const under: number[] = [], Q = PAD_GRID;
  let best: { x: number; z: number; clear: number; d2: number } | null = null;
  for (const ringMax of PAD_RINGS) {
    best = null;
    // Spots every CELL / Q m: (qx, qy) in Q-ths of a cell from the grid's north-west corner.
    for (let qy = 1; qy < Q * N; qy++) {
      for (let qx = 1; qx < Q * N; qx++) {
        const gx = Math.floor(qx / Q), gy = Math.floor(qy / Q);
        if (sectorOfCell(cellIdx(gx, gy)) !== zone) continue;
        const x = (qx / Q - 0.5 - MID) * CONFIG.CELL, z = (qy / Q - 0.5 - MID) * CONFIG.CELL;
        under.length = 0;
        for (const ox of [-PIECE_PAD_HALF, PIECE_PAD_HALF]) for (const oz of [-PIECE_PAD_HALF, PIECE_PAD_HALF]) under.push(worldToCell(x + ox, z + oz));
        if (!under.every((c) => zoneCell(g, c, zone) && ringDist(c) <= ringMax)) continue;
        const clear = Math.min(PAD_CLEAR_CAP, clearance(tops, gx, gy, x, z, PIECE_PAD_HALF));
        const d2 = (x - at.x) ** 2 + (z - at.z) ** 2;
        // The clearest; of spots as clear, the nearest the landmark.
        if (!best || clear > best.clear + 1e-9 || (Math.abs(clear - best.clear) <= 1e-9 && d2 < best.d2)) best = { x, z, clear, d2 };
      }
    }
    if (best && best.clear >= PIECE_PAD_CLEAR) break;
  }
  if (!best) return null;
  const cell = worldToCell(best.x, best.z);
  const pad: Pad = { id: `piece.${id}`, x: best.x, z: best.z, half: PIECE_PAD_HALF, y: wallTopY(false, false), cell };
  return { cell, x: best.x, z: best.z, yaw: 0, edges: [], pad };
}

/** The fits a piece tries, in order: each over the whole zone (near a landmark first) before the next. */
const FITS: Readonly<Record<Exclude<PieceId, 'floatWall' | 'desk'>, readonly Fit[]>> = {
  doors: [doorsFit], button: [propFit(PIECE_ZONE.button)], promptMark: [propFit(PIECE_ZONE.promptMark)],
  corridor: [corridorFit(RING_MAX), ...Array.from({ length: RING_FALLBACK - RING_MAX }, (_, i) => corridorFit(RING_MAX + 1 + i))],
};

/** Where piece `id` stands, or null when its zone has no room for it. */
function placePiece(g: Ground, id: PieceId): PieceSite | null {
  const rng = rngFor(g.world.seed, 'piece', id), zone = PIECE_ZONE[id];
  if (id === 'floatWall' || id === 'desk') {
    const at = padSite(g, id, rng);
    if (!at) return null;
    const pad: PieceSite = { id, zone, ...at };
    const [px, py] = cellXY(pad.cell);
    let miss = Infinity, nearest = Infinity;
    for (let y = py - 4; y <= py + 4; y++) for (let x = px - 4; x <= px + 4; x++) {
      const c = cellIdx(x, y);
      if (!zoneCell(g, c, zone)) continue;
      for (const side of DIRS) {
        const e = edgeOfSide(c, side), far = neighbor(c, side);
        if (!bareWall(g, e) || !zoneCell(g, far, zone)) continue;
        const at = edgeCenter(e), r = Math.hypot(at.x - pad.x, at.z - pad.z);
        const error = Math.abs(r - CONFIG.CELL * CONFIG.JUMP.walkCells);
        if (error < miss && ringDist(c) < WHITE_RING && ringDist(far) < WHITE_RING) {
          miss = error;
          pad.launch = { cell: c, edge: e, ...at };
        }
        if (id === 'floatWall' && r < nearest && error > PIECE_PAD_HALF
            && wayRound(g, c, far, e, (k) => zoneCell(g, k, zone), DOOR_ROUND)) {
          nearest = r;
          pad.passage = e;
        }
      }
    }
    return pad;
  }
  const order = id === 'button' ? fromNorthGate(g.world) : searchOrder(g.world, zone, rng);
  for (const fit of FITS[id]) {
    for (const c of order) {
      const s = fit(g, c, rng);
      if (s) return { id, zone, ...s };
    }
  }
  return null;
}

const byWorld = new WeakMap<World, readonly PieceSite[]>();

/** The pieces' places for `world`, in PIECE_IDS order (one per zone, A to F), without any the maze has no room for: find one by its id or zone. */
export function pieceSites(world: World): readonly PieceSite[] {
  let sites = byWorld.get(world);
  if (!sites) {
    const g = groundOf(world);
    sites = Object.freeze(PIECE_IDS.map((id) => placePiece(g, id)).filter((s) => s !== null).map((s) => Object.freeze(s)));
    byWorld.set(world, sites);
  }
  return sites;
}

type Dev = Pick<DevSave, 'notes' | 'pass'>;

/** The piece was fixed at a build this pass: a line of this pass's patch notes is its rule's (P22–P26). The Prompt Mark never is. */
export function pieceFixed(dev: Dev, id: PieceId): boolean {
  const rule = PIECE_RULE[id];
  return rule !== undefined && dev.notes.some((n) => n.lines.some((l) => l.rule === rule));
}

/** The floating wall's and the desk's pads, level with the finished tops as the ladder stands (raised or not). */
export function piecePads(world: World, dev: Dev): readonly Pad[] {
  const y = wallTopY(false, isRaised(ladderStep(dev)));
  // A fixed desk is moved, but its bare slab and note stay to land on (S20 P26); a fixed floating wall is gone (P25).
  return pieceSites(world).flatMap((s) => (s.pad && (s.id === 'desk' || !pieceFixed(dev, s.id)) ? [{ ...s.pad, y }] : []));
}

/** Piece `id` is out: from its first day (pieceDay), by day, and not on No Walls' flat day. */
export function pieceOpen(id: PieceId, tp: TimePoint, dev: Dev, kept: Pick<ClimbKept, 'nowallPass' | 'flatPass'>): boolean {
  return tp.day >= pieceDay(id) && tp.phase === 'day' && !flatDay(dev, tp, kept);
}

/**
 * The pieces' standing wall edits: the Two Doors' doorways open (only the left once P22 fixed them: "There was only ever
 * one door"), and the corridor's seal shut once P24 fixed it. The doors' live seal of the right doorway is the beat's.
 */
export function fixedEdits(world: World, dev: Dev): { open: number[]; closed: number[] } {
  const doors = pieceSites(world).find((s) => s.id === 'doors')?.edges ?? [];
  return {
    open: doors.slice(0, pieceFixed(dev, 'doors') ? 1 : 2),
    // The corridor's fix (P24) is a seal in the world save (game/worldSystem build), checked as P3's are.
    closed: [],
  };
}

/** Whether `e` is one of the corridor ring's edges: the ring is the piece's, so its crossings are no P3 shortcut. */
export function isRingEdge(world: World, e: number): boolean {
  return pieceSites(world).find((s) => s.id === 'corridor')?.edges.includes(e) ?? false;
}
