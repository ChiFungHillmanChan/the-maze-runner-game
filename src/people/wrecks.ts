import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { CAGE_FLAG, MAX_STORE, hasFlag, setFlag, type PeopleState } from './state';

// The wrecks (spec 5.2): the maze swallows a wreck every CAGE.every days, and Rook and Ewan bring in what it carried,
// seeds, cloth and herbs, from WRECK_AT s into the day phase, which is the start of the day's cycle, so a time is past
// a day's wreck once it is later in that day or on a later one. There is no lift and no arrival: the newcomers are
// found at a gate (people/lives arrived).

/** Seconds into the day phase the stores come in on a wreck day: the old rise time. */
export const WRECK_AT = CONFIG.CAGE.riseAt;

/** Whether a wreck brings the stores on `day`: every CAGE.every days from day CAGE.every. */
export function wreckDay(day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day % CONFIG.CAGE.every === 0;
}

/** Whether `tp` is at or past day `day`'s WRECK_AT. */
function pastWreck(tp: TimePoint, day: number): boolean {
  return tp.day > day || (tp.day === day && (tp.phase !== 'day' || tp.t >= WRECK_AT));
}

/**
 * The wreck days (wreckDay) whose WRECK_AT lies in (from, to], in order: those the clock passed between two steps,
 * however it got there (a step, a sleep, Continue or a debug jump, none of which say so with a clock event). A clock
 * that went back passes none.
 */
export function wreckDays(from: TimePoint, to: TimePoint): number[] {
  const days: number[] = [];
  for (let d = from.day; d <= to.day; d++) if (wreckDay(d) && !pastWreck(from, d) && pastWreck(to, d)) days.push(d);
  return days;
}

/**
 * A wreck's stores come in on `day`: CAGE.supplies added to the stores (each held to MAX_STORE), once a day, kept by
 * the one flag CAGE_FLAG, the last day they came, so the flags do not grow by one a wreck day. False, changing
 * nothing, on a day that is no wreck day, or on or before the last day they came (the clock never takes them back:
 * wreckDays). Neither the stores nor the flag are in the dawn save before it, so a reload from that save gets them
 * once more, as it should: the run it reloads never had them.
 */
export function wreckArrive(st: PeopleState, day: number): boolean {
  if (!wreckDay(day) || (hasFlag(st, CAGE_FLAG) && st.story.flags[CAGE_FLAG] >= day)) return false;
  setFlag(st, CAGE_FLAG, day);
  for (const [k, n] of Object.entries(CONFIG.CAGE.supplies) as [keyof typeof CONFIG.CAGE.supplies, number][]) {
    st.stores[k] = Math.min(MAX_STORE, st.stores[k] + n);
  }
  return true;
}
