import { CONFIG } from '../config';

export interface RunState {
  pages: boolean[];
  caught: number;
  nightsOutside: number;
  status: 'playing' | 'won' | 'lost';
  /** The core door into the sealed block has been opened; it never shuts again. */
  coreDoorOpen: boolean;
}

export function newRun(): RunState {
  return { pages: Array.from({ length: CONFIG.PAGES }, () => false), caught: 0, nightsOutside: 0, status: 'playing', coreDoorOpen: false };
}

/** Being caught on night `nightDay` wakes the player at the dawn of the next cycle: a day is lost. */
export function wakeCycleAfterCaught(nightDay: number): number {
  return nightDay + 1;
}

/** Days 1..CONFIG.DAYS are the regular run; from the next day on the run is in overtime: it has no end but a catch. */
export function isOvertime(day: number): boolean {
  return day > CONFIG.DAYS;
}

/** A catch costs a day in the regular run, but in overtime it ends the run. */
export function caughtEndsRun(nightDay: number): boolean {
  return isOvertime(nightDay);
}

/** A vault opens on its own nights, and on every night in overtime. */
export function vaultOpensOn(nights: readonly number[], day: number): boolean {
  return nights.includes(day) || isOvertime(day);
}

/** Night `night`'s Husk count: CONFIG.HUSKS_PER_NIGHT, whose last entry holds for every night past the table. */
export function husksOnNight(night: number): number {
  return CONFIG.HUSKS_PER_NIGHT[Math.min(night, CONFIG.HUSKS_PER_NIGHT.length) - 1];
}

export function exitUnlocked(pages: boolean[]): boolean {
  return pages.length >= CONFIG.PAGES && pages.every(Boolean);
}

export function codeMatches(code: readonly number[], entered: readonly number[]): boolean {
  return code.length === entered.length && code.every((g, i) => g === entered[i]);
}
