import { CONFIG } from '../config';

export interface RunState {
  pages: boolean[];
  caught: number;
  nightsOutside: number;
  status: 'playing' | 'won' | 'lost';
}

export function newRun(): RunState {
  return { pages: Array.from({ length: CONFIG.PAGES }, () => false), caught: 0, nightsOutside: 0, status: 'playing' };
}

/** Being caught on night `nightDay` wakes the player at the dawn of the next cycle: a day is lost. */
export function wakeCycleAfterCaught(nightDay: number): number {
  return nightDay + 1;
}

export function caughtEndsRun(nightDay: number): boolean {
  return nightDay + 1 >= CONFIG.DAYS;
}

export function exitUnlocked(pages: boolean[]): boolean {
  return pages.length >= CONFIG.PAGES && pages.every(Boolean);
}

export function codeMatches(code: readonly number[], entered: readonly number[]): boolean {
  return code.length === entered.length && code.every((g, i) => g === entered[i]);
}
