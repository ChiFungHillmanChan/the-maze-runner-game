import type { TimePoint } from '../core/clock';
import type { Walls } from '../core/grid';
import type { WallEdits } from '../core/wallEdits';
import type { ClimbKept } from './climbSave';
import type { DevSave } from './devlog';
import { noWallsDue } from './ladder';

// No Walls' flat day (beta spec §12.1; beta stage 11): the day after the fifth fix ("REMOVED  All walls.") the maze has
// no inner walls, only flat ground, its landmarks and the outer wall, all day; at its dusk the dev restores a backup
// (the ending: a rollback to that dawn, the walls back). Before stage 11 the ending came on that morning's first step.
// Pure.

type Dev = Pick<DevSave, 'notes' | 'pass'> | undefined;
type Kept = Pick<ClimbKept, 'nowallPass' | 'flatPass'>;

/** The flat day, now: the day after the fifth fix, by day (its dawn still has the walls), before No Walls this pass. */
export function flatDay(dev: Dev, tp: TimePoint, kept: Kept): boolean {
  return tp.phase === 'day' && noWallsDue(dev, tp, kept.nowallPass);
}

/** The flat morning's scene (`nowall.morning`) is owed: the flat day, and not yet shown this pass. */
export function flatMorningDue(dev: Dev, tp: TimePoint, kept: Kept): boolean {
  return dev !== undefined && flatDay(dev, tp, kept) && kept.flatPass !== dev.pass;
}

/** No Walls is reached: the flat day is over (its dusk, or past it), and the ending not yet reached this pass. */
export function noWallsReached(dev: Dev, tp: TimePoint, kept: Kept): boolean {
  return tp.phase !== 'day' && noWallsDue(dev, tp, kept.nowallPass);
}

const flatOpen = new WeakMap<Walls, readonly number[]>();

/** Every inner wall's edge: open on the flat day, whatever else stands on it. */
export function fixedEdges(fixed: Walls): readonly number[] {
  let edges = flatOpen.get(fixed);
  if (!edges) {
    const out: number[] = [];
    for (let e = 0; e < fixed.length; e++) if (fixed[e] === 1) out.push(e);
    flatOpen.set(fixed, (edges = Object.freeze(out)));
  }
  return edges;
}

/** `base` with every inner wall open: the flat day's edits (the outer wall stays: "a boundary, not a wall"). */
export function flatEdits(fixed: Walls, base: WallEdits): WallEdits {
  return { open: [...base.open, ...fixedEdges(fixed)], closed: base.closed, sides: base.sides };
}
