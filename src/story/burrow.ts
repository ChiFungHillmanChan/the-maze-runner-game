import { CONFIG } from '../config';
import { SIDE_UNIT, cellCenter, type Dir } from '../core/grid';
import type { World } from '../core/world';
import { boxAt, segmentEntry, type WallBox } from '../core/wallBoxes';
import type { Spot } from '../people/places';
import type { Pt } from './beat';

// The burrow (spec 5.7): a fixed cave of roots off the grid, the same in every world, so nothing about seeds or saves
// changes. One path of 32 cells, a side branch to the way up, and a 2 x 2 chamber for the heart. Five Husks sleep along
// the path; noise and light stir them, and a full stir wakes one. The lantern has a set measure of oil below. Pure: no
// three, no DOM, no randomness.

/** The burrow's origin: off the grid (CONFIG.GRID 155 cells of 4 m reach ±310 m), far from the garden. */
export const BURROW_ORIGIN = { x: -1000, z: 0 } as const;
/** The path from the start, a move a cell: N is -z, E is +x. 31 moves, 32 cells, never crossing itself. */
export const BURROW_MOVES = 'NNNNEEENNNWWWWWNNNEEEENNNNNWWNN';
/** The side branch to the way up: from path cell 24, three cells east. */
export const BRANCH_FROM = 24;
export const BRANCH_MOVES = 'EEE';
/** The heart's chamber, 2 x 2 cells, joined to the path's last cell through its south-west cell. */
export const CHAMBER: readonly (readonly [number, number])[] = [[0, -18], [1, -18], [0, -19], [1, -19]];
/** The path cells the sleepers lie in, and how far from the cell's centre toward its first closed side (N, E, S, W). */
export const SLEEPER_CELLS = [6, 12, 17, 21, 27] as const;
export const SLEEPER_OFF = 1.1;
export const STIR = { crouch: 1.5, walk: 3.5, sprint: 9, lantern: 3, rise: 1, fall: 0.5, wake: 1.5 } as const;
export const OIL_SECONDS = 90;
export const BURROW_WALL_H = 3.2;

export interface BurrowCell {
  cx: number;
  cy: number;
}

const ORDER: readonly Dir[] = ['N', 'E', 'S', 'W'];
/** The yaw that faces away from a wall on side d: forward is (sin yaw, -cos yaw). */
const YAW_AWAY: Record<Dir, number> = { N: Math.PI, E: -Math.PI / 2, S: 0, W: Math.PI / 2 };

const walk = (from: BurrowCell, moves: string): BurrowCell[] => {
  const out: BurrowCell[] = [];
  let { cx, cy } = from;
  for (const m of moves) {
    const [dx, dz] = SIDE_UNIT[m as Dir];
    cx += dx;
    cy += dz;
    out.push({ cx, cy });
  }
  return out;
};

const PATH: readonly BurrowCell[] = [{ cx: 0, cy: 0 }, ...walk({ cx: 0, cy: 0 }, BURROW_MOVES)];
const BRANCH: readonly BurrowCell[] = walk(PATH[BRANCH_FROM], BRANCH_MOVES);
const CELLS: readonly BurrowCell[] = [...PATH, ...BRANCH, ...CHAMBER.map(([cx, cy]) => ({ cx, cy }))];
const BRANCH0 = PATH.length;
const CHAMBER0 = BRANCH0 + BRANCH.length;

const key = (cx: number, cy: number): string => `${cx},${cy}`;
const INDEX = new Map(CELLS.map((c, i) => [key(c.cx, c.cy), i]));

/** Each joined pair once, as "a,b" with a < b. */
const LINKS = new Set<string>();
const join = (a: number, b: number): void => void LINKS.add(a < b ? `${a},${b}` : `${b},${a}`);
for (let i = 0; i + 1 < PATH.length; i++) join(i, i + 1);
join(BRANCH_FROM, BRANCH0);
for (let i = 0; i + 1 < BRANCH.length; i++) join(BRANCH0 + i, BRANCH0 + i + 1);
join(PATH.length - 1, CHAMBER0);
for (let i = CHAMBER0; i < CELLS.length; i++)
  for (let j = i + 1; j < CELLS.length; j++)
    if (Math.abs(CELLS[i].cx - CELLS[j].cx) + Math.abs(CELLS[i].cy - CELLS[j].cy) === 1) join(i, j);

/** The path's 32 cells, then the branch's 3, then the chamber's 4: local cell coordinates. */
export function burrowCells(): readonly BurrowCell[] {
  return CELLS;
}

/** Whether cells a and b (indices into burrowCells) are joined. */
export function linked(a: number, b: number): boolean {
  return LINKS.has(a < b ? `${a},${b}` : `${b},${a}`);
}

/** Whether side d of cell i is open: its neighbour is a burrow cell joined to it. */
const open = (i: number, d: Dir): boolean => {
  const [dx, dz] = SIDE_UNIT[d];
  const j = INDEX.get(key(CELLS[i].cx + dx, CELLS[i].cy + dz));
  return j !== undefined && linked(i, j);
};

const WALLS: readonly { x: number; z: number; line: 'x' | 'z' }[] = (() => {
  const out: { x: number; z: number; line: 'x' | 'z' }[] = [];
  const seen = new Set<string>();
  const half = CONFIG.CELL / 2;
  CELLS.forEach((c, i) => {
    for (const d of ORDER) {
      if (open(i, d)) continue;
      const [dx, dz] = SIDE_UNIT[d];
      const x = c.cx * CONFIG.CELL + dx * half, z = c.cy * CONFIG.CELL + dz * half;
      const k = key(x, z);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ x, z, line: d === 'N' || d === 'S' ? 'x' : 'z' });
    }
  });
  return out;
})();

/** A wall on every cell side that is not joined, each shared side once: its centre in local metres, and the way it runs. */
export function burrowWalls(): readonly { x: number; z: number; line: 'x' | 'z' }[] {
  return WALLS;
}

const BOXES: readonly WallBox[] = WALLS.map((w) => boxAt(BURROW_ORIGIN.x + w.x, BURROW_ORIGIN.z + w.z, w.line));
/** A wall whose centre is this near counts as near: a whole box then lies within 8 m, and any wall a body touches is in. */
const NEAR = 5.5;

/**
 * The walls near (x, z), in world metres, as core/wallBoxes' boxAt makes them (not moving): the player's collision
 * below. The same shape as game/collision's BoxSource, which a pure layer may not import.
 */
export const burrowBoxes = (x: number, z: number): WallBox[] => {
  const out: WallBox[] = [];
  for (const b of BOXES) {
    const dx = (b.minX + b.maxX) / 2 - x, dz = (b.minZ + b.maxZ) / 2 - z;
    if (dx * dx + dz * dz <= NEAR * NEAR) out.push(b);
  }
  return out;
};

/** Beta 15e: no burrow wall between (ax, az) and (bx, bz), world metres (a shot's line below: the delete tool on a sleeper). */
export function burrowSight(ax: number, az: number, bx: number, bz: number): boolean {
  for (let i = 0; i < BOXES.length; i++) if (segmentEntry(ax, az, bx, bz, BOXES[i], 0) !== Infinity) return false;
  return true;
}

/** Inside the burrow's bounds (with a margin): the player, or the camera, is below. */
export function isBelow(x: number, z: number): boolean {
  return Math.abs(x - BURROW_ORIGIN.x) < 60 && z < BURROW_ORIGIN.z + 20 && z > BURROW_ORIGIN.z - 100;
}

const centre = (c: BurrowCell): Pt => ({ x: BURROW_ORIGIN.x + c.cx * CONFIG.CELL, z: BURROW_ORIGIN.z + c.cy * CONFIG.CELL });

/** Where you land going down: the first cell's centre, facing north (yaw 0). */
export function burrowStart(): Spot {
  return { ...centre(PATH[0]), yaw: 0 };
}

/** The way up: the branch's last cell's centre. */
export function upSpot(): Pt {
  return centre(BRANCH[BRANCH.length - 1]);
}

/** The heart: the chamber's centre, facing north. */
export function heartSpot(): Spot {
  const cs = CELLS.slice(CHAMBER0).map(centre);
  return { x: cs.reduce((s, c) => s + c.x, 0) / cs.length, z: cs.reduce((s, c) => s + c.z, 0) / cs.length, yaw: 0 };
}

/** The way down, and where the way up comes out: the sealed block's outer maze cell's centre, facing away from its door. */
export function mouthAt(world: Pick<World, 'base'>): Spot {
  const out = cellCenter(world.base.sealed.outside), inn = cellCenter(world.base.sealed.inside);
  return { x: out.x, z: out.z, yaw: Math.atan2(out.x - inn.x, -(out.z - inn.z)) };
}

/**
 * Path cell `i`'s place against a wall (beta stage 07's beds, and the old sleepers): `off` m from its centre toward its
 * first closed side (N, E, S, W), facing away from that wall.
 */
export function pathSpot(i: number, off = SLEEPER_OFF): Spot {
  const d = ORDER.find((s) => !open(i, s))!;
  const [dx, dz] = SIDE_UNIT[d];
  const c = centre(PATH[i]);
  return { x: c.x + dx * off, z: c.z + dz * off, yaw: YAW_AWAY[d] };
}

/** Path cell `i`'s centre (beta stage 07: `_cut/`'s plates and calls are measured from a bed's cell). */
export function pathCentre(i: number): Pt {
  return centre(PATH[i]);
}

const SLEEPERS: readonly Spot[] = SLEEPER_CELLS.map((i) => pathSpot(i));

/** The five sleepers, each facing away from its wall. */
export function sleeperSpots(): readonly Spot[] {
  return SLEEPERS;
}

export interface Stirrer {
  x: number;
  z: number;
  crouched: boolean;
  sprinting: boolean;
  lantern: boolean;
}

/** How far a sleeper hears you: the crouch, walk or sprint reach, plus the lantern's. */
export function stirRadius(p: Stirrer): number {
  const steps = p.crouched ? STIR.crouch : p.sprinting ? STIR.sprint : STIR.walk;
  return steps + (p.lantern ? STIR.lantern : 0);
}

/** One step of the sleepers' stir: each one within reach rises by STIR.rise·dt, each one out of it falls by STIR.fall·dt (not below 0). */
export function stirStep(levels: readonly number[], p: Stirrer, dt: number): number[] {
  const r = stirRadius(p);
  return levels.map((v, i) => {
    const s = SLEEPERS[i];
    const dx = s.x - p.x, dz = s.z - p.z;
    return dx * dx + dz * dz < r * r ? v + STIR.rise * dt : Math.max(0, v - STIR.fall * dt);
  });
}

/** The first sleeper at STIR.wake or more, or -1. */
export function woken(levels: readonly number[]): number {
  return levels.findIndex((v) => v >= STIR.wake);
}

/** The lantern's oil after `dt` s: it burns only while lit. */
export function oilStep(oil: number, lit: boolean, dt: number): number {
  return lit ? Math.max(0, oil - dt) : oil;
}
