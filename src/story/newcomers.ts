import type { TimePoint } from '../core/clock';
import type { Dir } from '../core/grid';
import { cameFlag } from '../people/lives';
import { npcDef, type NpcId } from '../people/cast';
import { mission, type MissionId } from './ids';
import type { Flags } from './missions';
import { GATE_NAMES } from './targets';

// The newcomers (spec 9.3): the two who come to the base after the start, Tove and Arlo; in the beta only one on the
// roster comes (people/roster: Tove, on day 2), Arlo being one of the nine cut before the test. Each comes by progress or by
// day, whichever is first: the morning after their mission is done, or their own day (`arrivesOn`). The night before,
// they lie out in the maze beyond their gate; at dawn their finder brings them in. Pure: when, where and what is said.

export interface Newcomer {
  id: NpcId;
  /** The mission whose doing brings them early: the day after it is done. */
  after: MissionId;
  /** Who finds them at the gate at dawn, and waits there with them. */
  finder: NpcId;
  /** The gate they are found at. */
  gate: Dir;
  /** Their request, done once they have come and been met. */
  mission: MissionId;
  /** Beta stage 07: they come up in the lift (§8.1: Tove on day 2), not out in the maze to be found at a gate. */
  lift?: true;
}

export const NEWCOMERS: readonly Newcomer[] = [
  { id: 'tove', after: 'rescue', finder: 'mara', gate: 'S', mission: 'meettove', lift: true }, // beta: day 2, up in the lift (stage 07)
  { id: 'arlo', after: 'kill', finder: 'oren', gate: 'W', mission: 'meetarlo' },
];

/** How far out (path steps from the gate) a newcomer lies the night before they are found. */
export const NEWCOMER_STEPS = [8, 16] as const;
/** How near (m) the player must come to a newcomer out in the maze to reach them first: ending 17. */
export const NEWCOMER_REACH = 2.5;
/** A newcomer out in the maze cries this often (s). */
export const CRY_EVERY = 9;
/** Seconds into their first day that the finder and the newcomer wait inside the gate. */
export const GREET_UNTIL = 220;

/** The day a newcomer comes: their own day, or the morning after their `after` mission was done, whichever is first. */
export function dueDay(n: Newcomer, flags: Flags): number {
  const own = npcDef(n.id).arrivesOn ?? Infinity;
  const done = flags[mission(n.after)];
  return done === undefined ? own : Math.min(own, done + 1);
}

/** The toast the dawn they are found says. */
export function foundToast(n: Newcomer): string {
  return `${npcDef(n.finder).name} found someone at the ${GATE_NAMES[n.gate]} at dawn. Go and meet them.`;
}

/** Whether `n` lies out in the maze now (never one who comes up in the lift): not come yet, on the dusk or night before the day they are due. */
export function newcomerOut(n: Newcomer, flags: Flags, tp: TimePoint): boolean {
  if (n.lift || Object.hasOwn(flags, cameFlag(n.id))) return false;
  return tp.day === dueDay(n, flags) - 1 && (tp.phase === 'dusk' || tp.phase === 'night');
}
