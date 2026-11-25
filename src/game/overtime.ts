import { CONFIG } from '../config';
import type { ClockEvent } from '../core/clock';
import { isOvertime } from '../core/rules';

export const GATES_LAST = 'The gates will close one last time.';
export const GATES_FAILED = 'The gates have failed. The Yard is no longer safe.';
export const GATES_OPEN = 'The gates stay open.';

/** The dusk warning for a clock event: the last close on day 7, then "stay open" every dusk of overtime. */
export function overtimeToast(e: ClockEvent): string | null {
  if (e.type !== 'phase' || e.phase !== 'dusk') return null;
  if (isOvertime(e.day)) return GATES_OPEN;
  return e.day === CONFIG.DAYS ? GATES_LAST : null;
}

/**
 * True when the HUD day crosses into overtime. Both are HUD days. This is the only trigger for GATES_FAILED, so every
 * route is caught once: the clock's dawn, a sleep or catch that wakes past it, a debug jump, and a Continue
 * (the game starts with prevDay 0).
 */
export function overtimeEntered(prevDay: number, day: number): boolean {
  return prevDay <= CONFIG.DAYS && day > CONFIG.DAYS;
}
