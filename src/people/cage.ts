import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { CAST, type NpcId } from './cast';
import { CAGE_FLAG, MAX_STORE, hasFlag, setFlag, type PeopleState } from './state';

// The cage (spec §6.6): what it brings up on a day. Every CAGE.every days it brings supplies (seeds, cloth and herbs,
// ruling C9); on an arrival's day it brings them instead. It comes up at CAGE.riseAt s into the day phase, which is the
// start of the day's cycle, so a time is past a day's rise once it is later in that day or on a later one.

export type CageEvent = { kind: 'supplies' } | { kind: 'arrival'; npc: NpcId };

/** Seconds into their day an arrival stands on the hatch rim: the cage has come up and opened (CONFIG.CAGE). */
export const arriveAt = CONFIG.CAGE.riseAt + CONFIG.CAGE.hatch + CONFIG.CAGE.liftSeconds;

/** What the cage brings up on `day`, or null when it stays down. */
export function cageEvent(day: number): CageEvent | null {
  const arrival = CAST.find((d) => d.arrivesOn === day);
  if (arrival) return { kind: 'arrival', npc: arrival.id };
  return day % CONFIG.CAGE.every === 0 ? { kind: 'supplies' } : null;
}

/** Whether `tp` is at or past day `day`'s rise (CAGE.riseAt into its day phase). */
function pastRise(tp: TimePoint, day: number): boolean {
  return tp.day > day || (tp.day === day && (tp.phase !== 'day' || tp.t >= CONFIG.CAGE.riseAt));
}

/**
 * The days whose rise lies in (from, to], in order: those the clock passed between two steps, however it got there
 * (a step, a sleep, Continue or a debug jump, none of which say so with a clock event). Every day counts, the cage's or
 * not (cageArrive tells); a clock that went back passes none.
 */
export function cageRises(from: TimePoint, to: TimePoint): number[] {
  const days: number[] = [];
  for (let d = from.day; d <= to.day; d++) if (!pastRise(from, d) && pastRise(to, d)) days.push(d);
  return days;
}

/**
 * The cage comes up on `day`: its event (cageEvent), once a day, kept by the one flag CAGE_FLAG, the last day it came
 * up, so the flags do not grow by one a cage day; supplies add CAGE.supplies to the stores (each held to MAX_STORE).
 * Null, changing nothing, on a day it stays down, or on or before the last day it came up (the clock never takes the
 * cage back: cageRises). Neither the stores nor the flag are in the dawn save before it, so a reload from that save
 * gets them once more, as it should: the run it reloads never had them.
 */
export function cageArrive(st: PeopleState, day: number): CageEvent | null {
  if (!Number.isInteger(day) || day < 1) return null;
  const e = cageEvent(day);
  if (!e || (hasFlag(st, CAGE_FLAG) && st.story.flags[CAGE_FLAG] >= day)) return null;
  setFlag(st, CAGE_FLAG, day);
  if (e.kind === 'supplies') {
    for (const [k, n] of Object.entries(CONFIG.CAGE.supplies) as [keyof typeof CONFIG.CAGE.supplies, number][]) {
      st.stores[k] = Math.min(MAX_STORE, st.stores[k] + n);
    }
  }
  return e;
}
