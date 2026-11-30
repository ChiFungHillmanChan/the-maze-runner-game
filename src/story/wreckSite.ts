import { CONFIG } from '../config';
import { DIRS } from '../core/grid';
import { rngFor } from '../core/rng';
import { wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import { brokeFlag, burntFlag, type BreakLook, type Flags } from '../people/breakables';
import { MAX_STORE, type PeopleSave } from '../people/state';
import { wreckDay } from '../people/wrecks';
import { barredCells, cellsOut } from './sites';

// The latest wreck in the maze (the plan's Decision 4): the wreck day's wreck lies a few steps out from a seeded gate,
// on the walls of that day's dawn, until the next wreck day. Broken once it gives the stores planks and canvas; burnt it
// gives nothing. Nobody owns it and nobody mends it. Its broken state is `broke.wreck` and `burnt.wreck`, which count
// only on or after the wreck day they are read for.

export const WRECK_ID = 'wreck';
/** How far out from its gate the wreck lies, in path steps. */
export const WRECK_STEPS = [6, 12] as const;
export const WRECK_SALVAGE = { logs: 2, cloth: 1 } as const;
export const SALVAGE_TOAST = 'Planks and canvas from the wreck: 2 logs and 1 cloth for the stores.';
export const WRECK_BURNT_TOAST = 'The wreck burned. Nothing left worth carrying.';
/** Tries at a cell before the wreck gives up. */
const TRIES = 8;

/** The latest wreck day (stage 3's wreckDay) on or before `day`, else null. */
export function lastWreck(day: number): number | null {
  const w = Math.floor(day / CONFIG.CAGE.every) * CONFIG.CAGE.every;
  return wreckDay(w) ? w : null;
}

/**
 * Where wreck day `w`'s wreck lies: WRECK_STEPS out from a seeded gate on that day's dawn walls, the first of TRIES
 * picks that is neither barred (the Yard, the sealed block, a vault, a hide spot, a burrow, the exit) nor a page's
 * cell; null when every try fails.
 */
export function wreckCell(world: World, seed: number, w: number): number | null {
  const gate = DIRS[rngFor(seed, 'wreckGate', w).int(4)];
  const walls = wallsAt(world, { day: w, phase: 'day', t: 0 }, { coreDoorOpen: false, gatesHeld: false });
  const barred = barredCells(world);
  const pages = new Set(world.pages.map((p) => p.cell));
  for (let k = 0; k < TRIES; k++) {
    const c = cellsOut(world, walls, gate, WRECK_STEPS, seed, 'wreck', w, k);
    if (c === null) return null;
    if (!barred(c) && !pages.has(c)) return c;
  }
  return null;
}

/** Whether `flag` is set on or after day `w`. */
const since = (flags: Flags, flag: string, w: number): boolean => Object.hasOwn(flags, flag) && flags[flag] >= w;

/** 'intact' unless broke.wreck (and so burnt.wreck) is on or after `w`. */
export function wreckLook(flags: Flags, w: number): BreakLook {
  if (!since(flags, brokeFlag(WRECK_ID), w)) return 'intact';
  return since(flags, burntFlag(WRECK_ID), w) ? 'burnt' : 'broken';
}

/** Adds WRECK_SALVAGE to the stores, each held to MAX_STORE. */
export function salvage(s: PeopleSave): void {
  for (const [k, n] of Object.entries(WRECK_SALVAGE) as [keyof typeof WRECK_SALVAGE, number][]) {
    s.stores[k] = Math.min(MAX_STORE, s.stores[k] + n);
  }
}
