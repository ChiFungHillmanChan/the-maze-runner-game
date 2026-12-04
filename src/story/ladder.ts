import type { TimePoint } from '../core/clock';
import type { DevSave } from './devlog';
import { LADDER_STEPS, inThreeAm, timesFired } from './patches';
import type { S9ClimbId } from './script/s9climb';

// The climb ladder (beta spec §9.3): the dev's five fixes to the finished walls, one a night at most, each the P1 line
// printed at a build after a climb. What each step leaves on the walls: raised 2 m (1), spikes on the tops (2), an air
// wall over them (3), Kit's chalk wiped and the finished walls smooth (4), and no walls at all the next morning (5).
// White-model walls and root walls are never patched. Pure: the climb beat and the renderer read it from the dev's memory.

/** The fixes in so far this pass, 0..LADDER_STEPS: P1's lines (patches timesFired). */
export function ladderStep(dev: Pick<DevSave, 'notes'> | undefined): number {
  return dev ? Math.min(LADDER_STEPS, timesFired(dev, 'P1')) : 0;
}

export const isRaised = (step: number): boolean => step >= 1;
export const hasSpikes = (step: number): boolean => step >= 2;
export const hasAirWall = (step: number): boolean => step >= 3;
/** Kit's chalk is on the wall until the fourth fix wipes it ("Chalk removed. Finished walls are now smooth."). */
export const kitChalked = (step: number): boolean => step < 4;

/** Kit's line at her route for each step (S9): the next climb she sets you, none once there are no walls to climb. */
const KIT_LINES: readonly (S9ClimbId | null)[] = ['kit.chalk1', 'kit.chalk2', 'kit.spikes', 'kit.air', 'kit.smooth', null];
export const kitLine = (step: number): S9ClimbId | null => KIT_LINES[Math.min(step, KIT_LINES.length - 1)];

/**
 * What a finished wall's rim does to a climber at ladder step `step` at `tp`: `over` onto the top; `air`, held under
 * an air wall you cannot get over (it fails from 03:00 to 05:00, the 03:00 rule); `spikes`, every second of grip gone
 * (gloves from Mara keep it).
 */
export function rimRule(step: number, gloves: boolean, tp: TimePoint): 'over' | 'air' | 'spikes' {
  if (hasAirWall(step) && !inThreeAm(tp)) return 'air';
  if (hasSpikes(step) && !gloves) return 'spikes';
  return 'over';
}

/** The fifth fix ("REMOVED  All walls."): the morning after it is No Walls, once a pass (`answered`: the pass it was). */
export function noWallsDue(dev: Pick<DevSave, 'notes' | 'pass'> | undefined, tp: TimePoint, answered: number): boolean {
  if (!dev || ladderStep(dev) < LADDER_STEPS || answered === dev.pass) return false;
  const fifth = dev.notes.filter((n) => n.lines.some((l) => l.rule === 'P1'))[LADDER_STEPS - 1];
  return fifth !== undefined && tp.day > fifth.day;
}
