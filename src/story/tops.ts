import { CONFIG } from '../config';
import { DIRS, SIDE_UNIT, WALL_FACE, cellCenter, cellIdx, edgeCells, edgeCenterInto, edgeIsVertical, edgeOfSide, gridIndex, inBounds, worldToCell, type Dir, type Walls } from '../core/grid';
import type { Layout } from '../core/layout';
import { SECTORS, ringDist, sectorOfCell } from '../core/sectors';
import type { ShiftWall } from '../core/shiftWalls';
import { WALL_LENGTH, shiftWallCenter } from '../core/wallBoxes';
import { RAISE } from './climbRoute';

// The wall tops (beta spec §9.4): a second maze 30 m up. Every wall's top is a strip WALL_T (0.6 m) wide and as long as
// its box (WALL_LENGTH: a run of walls, and a corner, overlap, so their tops join); you walk only where tops join, and
// a junction with no wall leaves a 4 m gap no walk crosses. Finished walls (every wall short of the white-model ring, §3)
// stand RAISE higher once the ladder's first fix is in, so their tops never join a white one's. A shift wall's top slides
// with it in a build, and carries you (§9.4: "During a build your wall may slide; you slide with it"). A stack's top is
// a pad of its own. A jump (Space) carries you off a top over a gap onto another, or a little up or down (landingTop).
// Pure: the climb beat and Game step it, the renderer reads the heights.

/** The ring (cells from the centre) the white model starts at (§3): its walls are climbable anywhere and never raised. */
export const WHITE_RING = 54;
/** Half a top's width. */
const HALF_W = CONFIG.WALL_T / 2;
/** Two tops are one height when this near. */
const LEVEL = 0.01;

/** A wall's top, or a stack's: a box `hx` by `hz` m either side of (x, z), `y` m up. */
export interface Top {
  /** `e<edge>` for a wall of the grid, `b<cell><side>` for the outer wall, `s<id>` for a shift wall, a pad's own id. */
  id: string;
  x: number;
  z: number;
  hx: number;
  hz: number;
  y: number;
  /** A finished wall's (raised by the ladder; P1 when walked), else a white-model wall's or a pad's. */
  finished: boolean;
  /** A white-model wall's (P2 when climbed). */
  white: boolean;
  /** The cell the stretch is filed under (the outer of its two). */
  cell: number;
}

/** A stack's top: a square pad `half` m either side of (x, z), `y` m up (story/stacks). */
export interface Pad {
  id: string;
  x: number;
  z: number;
  half: number;
  y: number;
  cell: number;
}

/** What the tops are built from: the walls that never move and the shift walls (core/layout), and where these stand. */
export interface TopWorld {
  layout: Pick<Layout, 'fixed' | 'shiftWalls'>;
  /** The shift walls' poses now (core/timeline shiftPoseAt); empty or missing: every one at 0. */
  pose: ArrayLike<number>;
  /** The ladder's first fix is in: finished walls stand RAISE higher. */
  raised: boolean;
  pads: readonly Pad[];
}

/** Whether a wall of cells `a` and `b` (b -1: the outer wall) is a white-model one: either cell in the white ring. */
export function isWhite(a: number, b = -1): boolean {
  return ringDist(a) >= WHITE_RING || (b >= 0 && ringDist(b) >= WHITE_RING);
}

/** The height of a wall's top: CONFIG.WALL_H, and RAISE more for a finished one once raised. */
export function wallTopY(white: boolean, raised: boolean): number {
  return CONFIG.WALL_H + (raised && !white ? RAISE : 0);
}

const byLayout = new WeakMap<object, Map<number, ShiftWall>>();
/** The shift wall each of its two edges belongs to. */
function shiftByEdge(layout: TopWorld['layout']): Map<number, ShiftWall> {
  let m = byLayout.get(layout);
  if (!m) {
    m = new Map();
    for (const sw of layout.shiftWalls) for (const e of sw.edges) m.set(e, sw);
    byLayout.set(layout, m);
  }
  return m;
}

const C = { x: 0, z: 0 };

function edgeTop(e: number, raised: boolean): Top {
  const [a, b] = edgeCells(e), white = isWhite(a, b);
  edgeCenterInto(e, C);
  const along = edgeIsVertical(e) ? 'z' : 'x';
  return {
    id: `e${e}`, x: C.x, z: C.z, hx: along === 'x' ? WALL_LENGTH / 2 : HALF_W, hz: along === 'z' ? WALL_LENGTH / 2 : HALF_W,
    y: wallTopY(white, raised), finished: !white, white, cell: ringDist(a) >= ringDist(b) ? a : b,
  };
}

function boundaryTop(c: number, d: Dir): Top {
  const ctr = cellCenter(c), [ox, oz] = SIDE_UNIT[d], half = CONFIG.CELL / 2, along = d === 'N' || d === 'S' ? 'x' : 'z';
  return {
    id: `b${c}${d}`, x: ctr.x + ox * half, z: ctr.z + oz * half, hx: along === 'x' ? WALL_LENGTH / 2 : HALF_W, hz: along === 'z' ? WALL_LENGTH / 2 : HALF_W,
    y: CONFIG.WALL_H, finished: false, white: true, cell: c,
  };
}

/** A shift wall's top: riding stone, never raised (render/maze raises the fixed walls alone). */
function shiftTop(sw: ShiftWall, pose: number): Top {
  const t = edgeTop(sw.edges[0], false), at = shiftWallCenter(sw, pose);
  return { ...t, id: `s${sw.id}`, x: at.x, z: at.z };
}

/** Every top within a cell of (x, z): the walls of the 3 by 3 cells about it, the shift walls among them, and the pads. */
export function topsNear(w: TopWorld, x: number, z: number): Top[] {
  const cx = gridIndex(x), cz = gridIndex(z), seen = new Set<string>(), out: Top[] = [];
  const add = (t: Top): void => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    out.push(t);
  };
  const shifts = shiftByEdge(w.layout);
  for (let gz = cz - 1; gz <= cz + 1; gz++) {
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      if (!inBounds(gx, gz)) continue;
      const c = cellIdx(gx, gz);
      for (const d of DIRS) {
        const e = edgeOfSide(c, d);
        if (e < 0) add(boundaryTop(c, d));
        else if (w.layout.fixed[e] === 1) add(edgeTop(e, w.raised));
        else {
          const sw = shifts.get(e);
          if (sw) add(shiftTop(sw, w.pose[sw.id] ?? 0));
        }
      }
    }
  }
  for (const p of w.pads) if (Math.abs(p.x - x) < CONFIG.CELL && Math.abs(p.z - z) < CONFIG.CELL) add({ id: p.id, x: p.x, z: p.z, hx: p.half, hz: p.half, y: p.y, finished: false, white: false, cell: p.cell });
  return out;
}

/** The squared distance from (x, z) to `t`'s box, and the nearest point of it written into `out`. */
function nearestOn(t: Top, x: number, z: number, out: { x: number; z: number }): number {
  out.x = Math.min(t.x + t.hx, Math.max(t.x - t.hx, x));
  out.z = Math.min(t.z + t.hz, Math.max(t.z - t.hz, z));
  return (out.x - x) ** 2 + (out.z - z) ** 2;
}

const P = { x: 0, z: 0 };

/**
 * The top under (x, z) at height `y` (or the nearest one of that height within `slack` m), or null: a wall's that is
 * not there, a top of another height, a gap.
 */
export function topAt(w: TopWorld, x: number, z: number, y: number, slack = 0): Top | null {
  let best: Top | null = null, bestD = slack * slack + 1e-9;
  for (const t of topsNear(w, x, z)) {
    if (Math.abs(t.y - y) > LEVEL) continue;
    const d = nearestOn(t, x, z, P);
    if (d <= bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

/**
 * A walk on the tops at height `y`: `p` (where the walk took you, written in place) is put on the nearest point of the
 * tops of that height near it, so you never step off (a gap of 4 m is never nearer than the top you are on). The top
 * you end on, or null when there is none of that height near (yours slid away: you fall).
 */
export function stepTop(w: TopWorld, p: { x: number; z: number }, y: number): Top | null {
  let best: Top | null = null, bestD = Infinity, bx = p.x, bz = p.z;
  for (const t of topsNear(w, p.x, p.z)) {
    if (Math.abs(t.y - y) > LEVEL) continue;
    const d = nearestOn(t, p.x, p.z, P);
    if (d < bestD) {
      best = t;
      bestD = d;
      bx = P.x;
      bz = P.z;
    }
  }
  if (!best || bestD > (CONFIG.CELL / 2) ** 2) return null;
  p.x = bx;
  p.z = bz;
  return best;
}

/**
 * Where a jump from a top `y0` m up comes down at (x, z) (game/jump): the nearest top within CONFIG.JUMP.landReach m of
 * it, from landBelow m under `y0` to landAbove m over it (a pad's too), the higher of two as near. Null with none: a fall.
 */
export function landingTop(w: TopWorld, x: number, z: number, y0: number): Top | null {
  const J = CONFIG.JUMP;
  let best: Top | null = null, bestD = J.landReach * J.landReach + 1e-9;
  for (const t of topsNear(w, x, z)) {
    if (t.y < y0 - J.landBelow || t.y > y0 + J.landAbove) continue;
    const d = nearestOn(t, x, z, P);
    if (d < bestD - 1e-9 || (d <= bestD && best !== null && t.y > best.y)) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

/** A sample along a jump's way every this many metres, for a gap under it. */
const GAP_STEP = 0.5;

/**
 * Whether a jump from `a` (a top `y0` m up) to `b` (one `y1` m up) went over a gap: somewhere on the way, sampled every
 * GAP_STEP m, no top of either height is under you. A jump along one run of tops crossed none.
 */
export function overGap(w: TopWorld, a: { x: number; z: number }, b: { x: number; z: number }, y0: number, y1: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / GAP_STEP));
  for (let i = 1; i < n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n;
    if (topAt(w, x, z, y0) === null && topAt(w, x, z, y1) === null) return true;
  }
  return false;
}

/**
 * How far a shift wall under (x, z) at height `y` carried you between poses `before` and `after`: its centre's move,
 * written into `out` (0, 0 on any other top). §9.4: "During a build your wall may slide; you slide with it."
 */
export function rideOf(w: TopWorld, x: number, z: number, y: number, before: ArrayLike<number>, after: ArrayLike<number>, out: { x: number; z: number }): { x: number; z: number } {
  out.x = out.z = 0;
  const t = topAt({ ...w, pose: before }, x, z, y);
  if (!t || t.id[0] !== 's') return out;
  const sw = w.layout.shiftWalls[Number(t.id.slice(1))];
  const a = shiftWallCenter(sw, before[sw.id] ?? 0), b = shiftWallCenter(sw, after[sw.id] ?? 0);
  out.x = b.x - a.x;
  out.z = b.z - a.z;
  return out;
}

/** A wall face in front of someone on the ground: its cells, its outward normal (toward them) and how far it is. */
export interface Face {
  cell: number;
  side: Dir;
  /** -1 for the outer wall. */
  edge: number;
  nx: number;
  nz: number;
  /** Metres from them to the face, along the normal. */
  dist: number;
  white: boolean;
}

/** A face is in front within this, and this far from straight ahead at most (50 degrees). */
const FACE_REACH = 1.2, FACE_COS = Math.cos((50 * Math.PI) / 180);

/**
 * The wall face in front of (x, z) looking along `yaw` (0 north), within reach: of the cell they stand in, a side that
 * is a standing wall (`walls`) or the outer wall, the nearest faced. Null with none.
 */
export function faceAhead(walls: Walls, x: number, z: number, yaw: number): Face | null {
  const c = worldToCell(x, z);
  if (c < 0) return null;
  const ctr = cellCenter(c), fx = Math.sin(yaw), fz = -Math.cos(yaw);
  let best: Face | null = null;
  for (const d of DIRS) {
    const e = edgeOfSide(c, d);
    if (e >= 0 && walls[e] !== 1) continue;
    const [ux, uz] = SIDE_UNIT[d];
    const dist = WALL_FACE - ((x - ctr.x) * ux + (z - ctr.z) * uz);
    if (dist > FACE_REACH || fx * ux + fz * uz < FACE_COS) continue;
    if (best && best.dist <= dist) continue;
    const other = e < 0 ? -1 : edgeCells(e).find((k) => k !== c)!;
    best = { cell: c, side: d, edge: e, nx: -ux, nz: -uz, dist, white: isWhite(c, other) };
  }
  return best;
}

/** The zone a stretch is filed under (P2's `{zone}`): its cell's zone's name, or the base's. */
export function zoneName(cell: number): string {
  const s = sectorOfCell(cell);
  return s < 0 ? 'Base' : SECTORS[s].name;
}

/** The side of a top a look along `yaw` points off: its outward normal (one of the four), for a way down. */
export function sideOff(t: Top, yaw: number): { nx: number; nz: number } {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw);
  if (t.hx > t.hz) return { nx: 0, nz: fz >= 0 ? 1 : -1 }; // along x: off its north or south side
  if (t.hz > t.hx) return { nx: fx >= 0 ? 1 : -1, nz: 0 };
  return Math.abs(fx) >= Math.abs(fz) ? { nx: fx >= 0 ? 1 : -1, nz: 0 } : { nx: 0, nz: fz >= 0 ? 1 : -1 };
}

/** The far edge of the top along a normal: how far its face is from (x, z) on that side. */
export function faceOff(t: Top, x: number, z: number, nx: number, nz: number): number {
  return nx !== 0 ? Math.abs(t.x + nx * t.hx - x) : Math.abs(t.z + nz * t.hz - z);
}
