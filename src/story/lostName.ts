import { DIRS, SIDE_UNIT, canPass, cellCenter, edgeCells, neighbor, worldToCell, type Dir, type Walls } from '../core/grid';
import { bfsDistances } from '../core/pathfind';
import { isYard } from '../core/sectors';
import { wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import { deletedFlag, huskOf, plateOf, rescuedFlag, type HuskOwner } from '../people/husks';
import { hasFlag, type PeopleSave } from '../people/state';
import { huskName, learnedFlag, nameSpots, type NameSource } from './huskNames';
import { MEMENTOS, mementoSpots } from './mementos';
import { LOST } from './script/s23lost';
import { CHASE_NIGHT } from './todos';

// The first name (S23; design 2026-12-27): why go deep into the maze. Blind play, rounds 3 to 6: "I never had a reason to
// go deep", and of the Husk that says its lines, "I never learned if calling the name would have saved me". So the Husk
// of the chase's night is always the same one, whose lost thing lies the shortest walk from a gate; from the next
// morning Kit's chalk leads there; the name learned there, called at night, brings them home by the lift. All of that but
// the chalk was in the game already (story/huskNames, story/lift). It is never one of the day's tests. Pure.

/** The days it is offered: from the morning after the chase. Night 6 is the dev's cut, and no Husk walks on night 7. */
export const LOST_DAYS = Object.freeze({ from: CHASE_NIGHT + 1, to: 5 });

/** Whose thing lies by a landmark, out in the maze: the ones the first is picked from. */
const FIRST: readonly { readonly owner: HuskOwner; readonly source: NameSource; readonly hers: boolean }[] = [
  { owner: 'ivo', source: 'ivo.tube', hers: false }, { owner: 'cass', source: 'cass.statue', hers: true },
  { owner: 'oren', source: 'oren.fountain', hers: false }, { owner: 'fen', source: 'fen.chalk', hers: true },
];

/** The first one lost: whose, their Husk's id, where their thing lies, and the gate it is the shortest walk from. */
export interface FirstLost {
  readonly owner: HuskOwner;
  readonly husk: number;
  readonly source: NameSource;
  readonly x: number;
  readonly z: number;
  readonly cell: number;
  readonly gate: Dir;
}

/** The cell just outside gate `d`. */
export const gateFoot = (world: Pick<World, 'base'>, d: Dir): number => edgeCells(world.base.gateEdges[d]).find((c) => !isYard(c))!;

const firsts = new WeakMap<World, FirstLost>();

/** The first one lost in `world`: the same all game, by the walls of the first morning it is asked for. */
export function firstLost(world: World): FirstLost {
  const known = firsts.get(world);
  if (known) return known;
  const walls = wallsAt(world, { day: LOST_DAYS.from, phase: 'day', t: 0 }, { coreDoorOpen: false, gatesHeld: false });
  const from = DIRS.map((gate) => ({ gate, steps: bfsDistances(walls, [gateFoot(world, gate)]) }));
  let best: FirstLost | null = null, least = Infinity;
  for (const { owner, source } of FIRST) {
    const i = MEMENTOS.findIndex((m) => m.source === source);
    const at = i >= 0 ? mementoSpots(world)[i].lies : nameSpots(world).find((s) => s.source === source)!;
    const cell = worldToCell(at.x, at.z);
    for (const { gate, steps } of from) {
      const n = steps[cell] < 0 ? Infinity : steps[cell];
      if (best && n >= least) continue;
      least = n;
      best = Object.freeze({ owner, husk: huskOf(owner), source, x: at.x, z: at.z, cell, gate });
    }
  }
  firsts.set(world, best!);
  return best!;
}

/** What there is to do for them: find the name, call it tonight, or see them home. */
export type LostStage = 'seek' | 'call' | 'home';

/** Where it stands on `day`, `following` when their Husk walks with you now; null when there is nothing (left) to do. */
export function lostStage(world: World, people: PeopleSave, day: number, following: boolean): LostStage | null {
  const { owner } = firstLost(world);
  if (hasFlag(people, rescuedFlag(owner)) || hasFlag(people, deletedFlag(owner))) return null;
  if (following) return 'home';
  if (day < LOST_DAYS.from || day > LOST_DAYS.to) return null;
  return hasFlag(people, learnedFlag(owner)) ? 'call' : 'seek';
}

/** `text` with their plate and name in it (S23). */
export const lostText = (first: FirstLost, text: string): string =>
  text.replace('{plate}', plateOf(first.husk)).replace('{name}', huskName(first.owner));
/** The card's line once the name is known. */
export const callText = (first: FirstLost): string =>
  lostText(first, FIRST.find((f) => f.owner === first.owner)!.hers ? LOST.callHer : LOST.callHim);

// ---- Kit's chalk ----

/**
 * The cells from just outside the gate to where the thing lies, as `walls` stand: a shortest walk, straight on wherever
 * one goes straight on, so it turns as seldom as it can at each step. Empty when there is no way.
 */
export function chalkRoute(world: World, walls: Walls, first: FirstLost = firstLost(world)): number[] {
  const left = bfsDistances(walls, [first.cell]);
  let cell = gateFoot(world, first.gate), way = first.gate;
  if (left[cell] < 0) return [];
  const out = [cell];
  while (left[cell] > 0) {
    const on = (d: Dir): boolean => canPass(walls, cell, d) && left[neighbor(cell, d)] === left[cell] - 1;
    if (!on(way)) way = DIRS.find(on)!;
    cell = neighbor(cell, way);
    out.push(cell);
  }
  return out;
}

/** An arrow on the ground: its middle, and the yaw it points along (forward is (sin, −cos)). */
export interface ChalkArrow {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

/** The chalk on the ground: an arrow at the gate, at every turn and wherever else there is a choice, and the ring round the thing. */
export interface Chalk {
  readonly cells: readonly number[];
  readonly arrows: readonly ChalkArrow[];
  readonly ring: { readonly x: number; readonly z: number };
}

const dirTo = (a: number, b: number): Dir => DIRS.find((d) => neighbor(a, d) === b)!;
const yawOf = (d: Dir): number => Math.atan2(SIDE_UNIT[d][0], 0 - SIDE_UNIT[d][1]);

/** The chalk along `cells` (chalkRoute), as `walls` stand. */
export function chalkOn(cells: readonly number[], walls: Walls, first: FirstLost): Chalk {
  const arrows: ChalkArrow[] = [];
  let came: Dir = first.gate;
  for (let i = 0; i + 1 < cells.length; i++) {
    const cell = cells[i], next = dirTo(cell, cells[i + 1]);
    if (i === 0 || next !== came || DIRS.filter((d) => canPass(walls, cell, d)).length > 2) {
      const c = cellCenter(cell);
      arrows.push({ x: c.x, z: c.z, yaw: yawOf(next) });
    }
    came = next;
  }
  return { cells, arrows, ring: { x: first.x, z: first.z } };
}

/** Whether the way along `cells` is still open. */
export const stillOpen = (cells: readonly number[], walls: Walls): boolean =>
  cells.every((c, i) => i === 0 || canPass(walls, cells[i - 1], dirTo(cells[i - 1], c)));

/** Whether someone in `cell` can see the chalk: on its way, or a step off it. */
export const byChalk = (cells: readonly number[], cell: number): boolean =>
  cells.includes(cell) || DIRS.some((d) => cells.includes(neighbor(cell, d)));
