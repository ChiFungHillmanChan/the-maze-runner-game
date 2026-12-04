import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import {
  DIRS, SIDE_UNIT, WALL_FACE, canPass, cellCenter, cellIdx, edgeBetween, edgeCenter, type Dir, type Walls,
} from '../core/grid';
import { segmentClear } from '../core/los';
import { astar, bfsDistances } from '../core/pathfind';
import { rngFor } from '../core/rng';
import { inSealed } from '../core/sealed';
import { SECTORS, isYard, sectorOfCell } from '../core/sectors';
import type { World } from '../core/world';
import type { Spot } from '../people/places';
import type { Pt } from './beat';

// Where the story's sites stand (Phase 4): the gates' trigger lines, the rescue's site and cache, the trap's dead ends and
// the first run's route. Pure placement over the walls it is given: with Phase 3's locks shut, so every path here takes
// a lock's detour. The seed and the day decide every choice, through rngFor.

/**
 * The Yard's cell at each gate and the maze cell just outside it, the two the gate's edge joins. The same cells as
 * mazeGen's gateEdges (which is private to it and needs a built maze); tests pin the two together.
 */
const MID_CELL = (CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2;
const GATE_CELLS: Readonly<Record<Dir, readonly [number, number]>> = {
  N: [cellIdx(MID_CELL, CONFIG.YARD_MIN), cellIdx(MID_CELL, CONFIG.YARD_MIN - 1)],
  E: [cellIdx(CONFIG.YARD_MAX, MID_CELL), cellIdx(CONFIG.YARD_MAX + 1, MID_CELL)],
  S: [cellIdx(MID_CELL, CONFIG.YARD_MAX), cellIdx(MID_CELL, CONFIG.YARD_MAX + 1)],
  W: [cellIdx(CONFIG.YARD_MIN, MID_CELL), cellIdx(CONFIG.YARD_MIN - 1, MID_CELL)],
};
const OUTSIDE_CELLS: readonly number[] = DIRS.map((d) => GATE_CELLS[d][1]);

/** A gate's trigger line: its centre, the unit vector heading out through it, and half its width. */
export interface GateLine {
  gate: Dir;
  /** The line's centre, CONFIG.GATES.trigger m inside the gate's opening. */
  x: number;
  z: number;
  out: Pt;
  half: number;
}

const yawAlong = (x: number, z: number): number => Math.atan2(x, -z);

/** The gate's opening: the middle of the edge its two cells share. */
const openingOf = (d: Dir): Pt => edgeCenter(edgeBetween(GATE_CELLS[d][0], GATE_CELLS[d][1]));

const LINES: readonly GateLine[] = Object.freeze(DIRS.map((gate): GateLine => {
  const [ux, uz] = SIDE_UNIT[gate], at = openingOf(gate);
  return Object.freeze({
    gate, x: at.x - ux * CONFIG.GATES.trigger, z: at.z - uz * CONFIG.GATES.trigger, out: Object.freeze({ x: ux, z: uz }), half: WALL_FACE,
  });
}));

/** The four gates' trigger lines, N, E, S, W. */
export const gateLines = (): readonly GateLine[] => LINES;

/**
 * The gate whose line `prev` to `now` crosses heading out, or null. The step must pass the line within its width, so
 * walking past a gate's side wall, or in, reports nothing.
 */
export function crossedGate(prev: Pt, now: Pt): GateLine | null {
  for (const g of LINES) {
    const before = (prev.x - g.x) * g.out.x + (prev.z - g.z) * g.out.z;
    const after = (now.x - g.x) * g.out.x + (now.z - g.z) * g.out.z;
    if (!(before < 0 && after >= 0)) continue;
    const k = before / (before - after);
    const along = (prev.x + (now.x - prev.x) * k - g.x) * -g.out.z + (prev.z + (now.z - prev.z) * k - g.z) * g.out.x;
    if (Math.abs(along) <= g.half) return g;
  }
  return null;
}

/** A spot `back` m inside the gate's opening, facing in. */
export function insideGate(g: GateLine, back: number): Spot {
  const at = openingOf(g.gate);
  return { x: at.x - g.out.x * back, z: at.z - g.out.z * back, yaw: yawAlong(-g.out.x, -g.out.z) };
}

/** The gate whose line lies nearest `cell`'s centre, as the crow flies; the first in N, E, S, W order on a tie. */
export function nearestGate(cell: number): GateLine {
  const c = cellCenter(cell);
  let best = LINES[0], bestD = Infinity;
  for (const g of LINES) {
    const d = (g.x - c.x) ** 2 + (g.z - c.z) ** 2;
    if (d < bestD) { best = g; bestD = d; }
  }
  return best;
}

// ---- the rescue ----

/** Seconds until the gates begin to close (over the last GATE_CLOSE s of dusk); 0 from then until they are open again. */
export function gatesShutIn(tp: TimePoint): number {
  const closeAt = CONFIG.DUSK - CONFIG.GATE_CLOSE;
  if (tp.phase === 'day') return CONFIG.DAY - tp.t + closeAt;
  if (tp.phase === 'dusk') return Math.max(0, closeAt - tp.t);
  return 0;
}

/**
 * Metres of path from `cell` to the Yard: the steps to the nearest gate's Yard cell, times CELL. Counted from the cells
 * outside the gates, so shut gates do not change it. 0 in the Yard, Infinity when no gate can be reached.
 */
export function homeMetres(walls: Walls, cell: number): number {
  if (isYard(cell)) return 0;
  const steps = bfsDistances(walls, [...OUTSIDE_CELLS])[cell];
  return steps < 0 ? Infinity : (steps + 1) * CONFIG.CELL;
}

/**
 * C13's "you can't both get back" window: the path home is too long to walk back at the half pace of sharing it, yet
 * short enough to walk alone with RESCUE.leaveSpare seconds to spare. `secondsLeft` is gatesShutIn.
 */
export const rescueWindow = (home: number, secondsLeft: number): boolean =>
  home > secondsLeft * CONFIG.PLAYER.walk * CONFIG.RESCUE.pace && home <= (secondsLeft - CONFIG.RESCUE.leaveSpare) * CONFIG.PLAYER.walk;

/** The rescue's cells: Ivo's, his cache (a dead end) and the slab, which lies in the cache's cell. */
export interface RescueSite { ivo: number; cache: number; slab: number }

const openSides = (walls: Walls, c: number): number => DIRS.filter((d) => canPass(walls, c, d)).length;

const barredByWorld = new WeakMap<World, (c: number) => boolean>();

/**
 * The cells no site stands in: the Yard, the sealed block, a vault, a hide spot, the exit and a Husk's burrow (a Husk
 * rises in it every night: beside Ivo, or in the trap with no lure). Built once per world.
 */
export function barredCells(world: World): (c: number) => boolean {
  let barred = barredByWorld.get(world);
  if (!barred) {
    const vaults = new Set(world.vaults.map((v) => v.cell));
    const hides = new Set(world.hideSpots.map((h) => h.cell));
    const burrows = new Set(world.burrows);
    barred = (c) =>
      isYard(c) || inSealed(world.base.sealed, c) || vaults.has(c) || hides.has(c) || burrows.has(c) || c === world.exit.cell;
    barredByWorld.set(world, barred);
  }
  return barred;
}

/**
 * Ivo's site for a rescue on `day`: a cell of `zone` RESCUE.ivoSteps path steps from `from`, out of sight of it and not
 * barred, and a dead end RESCUE.cacheSteps steps from him for the cache. The seed and the day choose; null when the
 * zone has nowhere (the story tries again on the next runner day).
 */
export function rescueSite(world: World, walls: Walls, from: number, zone: number, seed: number, day: number): RescueSite | null {
  const barred = barredCells(world);
  const [nearMin, nearMax] = CONFIG.RESCUE.ivoSteps;
  const [cacheMin, cacheMax] = CONFIG.RESCUE.cacheSteps;
  const fromAt = cellCenter(from);
  const away = bfsDistances(walls, [from], nearMax);
  const spots: number[] = [];
  for (let c = 0; c < away.length; c++) {
    if (away[c] < nearMin || away[c] > nearMax || sectorOfCell(c) !== zone || barred(c)) continue;
    const at = cellCenter(c);
    if (!segmentClear(walls, fromAt.x, fromAt.z, at.x, at.z)) spots.push(c);
  }
  const rng = rngFor(seed, 'rescue', day);
  for (const ivo of rng.shuffle(spots)) {
    const near = bfsDistances(walls, [ivo], cacheMax);
    const caches: number[] = [];
    for (let c = 0; c < near.length; c++) {
      if (near[c] >= cacheMin && near[c] <= cacheMax && openSides(walls, c) === 1 && !barred(c)) caches.push(c);
    }
    if (caches.length > 0) {
      const cache = rng.pick(caches);
      return { ivo, cache, slab: cache };
    }
  }
  return null;
}

/**
 * A maze cell `steps` path steps out from gate `gate` (counted from the cell just outside it, both ends included), not
 * one no site stands in (barredCells: the Yard, the sealed block, a vault, a hide spot, the exit, a Husk's burrow):
 * where a newcomer lies the night before they are found, or Ivo's map tube when nothing else placed it.
 * `rngFor(seed, 'cellsOut', gate, ...keys)` picks; null when no cell fits.
 */
export function cellsOut(
  world: World, walls: Walls, gate: Dir, steps: readonly [number, number], seed: number, ...keys: (string | number)[]
): number | null {
  const [min, max] = steps;
  const barred = barredCells(world);
  const away = bfsDistances(walls, [GATE_CELLS[gate][1]], max);
  const cells: number[] = [];
  for (let c = 0; c < away.length; c++) {
    if (away[c] < min || away[c] > max || barred(c)) continue;
    cells.push(c);
  }
  return cells.length === 0 ? null : rngFor(seed, 'cellsOut', gate, ...keys).pick(cells);
}

// ---- the trap and the first run ----

/** C20: a dead end of zones A to F that is not a vault, the sealed block, the exit, a hide spot or a burrow, in `walls`. */
export function trapCellOk(world: World, walls: Walls, cell: number): boolean {
  return sectorOfCell(cell) >= 0 && openSides(walls, cell) === 1 && !barredCells(world)(cell);
}

const ZONE_A = SECTORS.findIndex((s) => s.letter === 'A');

export interface FirstRunRoute { gate: GateLine; cells: number[] }

/**
 * The first run's way: the gate nearest zone A's first landmark, and the cells from that gate's Yard cell to the
 * landmark. Null when there is no such landmark or no way to it: Phase 3's connectivity rules it out, but the beat asks
 * in play, so a world that breaks it costs only the guided run (Mara says it is too late), never a throw.
 */
export function firstRunRoute(world: World, walls: Walls): FirstRunRoute | null {
  const landmark = world.landmarks.find((l) => l.zone === ZONE_A && l.slot === 0);
  if (!landmark) return null;
  const gate = nearestGate(landmark.cell);
  const cells = astar(walls, GATE_CELLS[gate.gate][0], landmark.cell, Infinity);
  return cells ? { gate, cells } : null;
}

/**
 * The seconds to walk a first-run route out and back at the player's walk (P4-PF10: Mara offers it only with time to
 * spare). Conservative: it counts every cell of the route, the start cell included, so it runs a cell long each way.
 */
export const firstRunSeconds = (route: Pick<FirstRunRoute, 'cells'>): number => (2 * route.cells.length * CONFIG.CELL) / CONFIG.PLAYER.walk;
