import type { Walls } from './grid';
import { borderPassages, type Passage } from './locks';
import { generateBaseMaze, type BaseMaze } from './mazeGen';
import { placeLandmarks, type Landmark } from './sectors';
import { extendNights, pickShiftWalls, planNights, type ShiftWall } from './shiftWalls';
import { placeVaults, type Vault } from './vaults';

export interface Layout {
  seed: number;
  base: BaseMaze;
  /** Three landmarks per zone, zone-major then slot (placeLandmarks). */
  landmarks: Landmark[];
  vaults: Vault[];
  /** Base walls minus every shift-wall edge. Gates, vault doors and the core door are 0 here; wallsForState applies them. */
  fixed: Walls;
  shiftWalls: ShiftWall[];
  /**
   * k = 0 is the base (all zeros), k = (night-1)*WAVE_TIMES.length (3) + wave is the state after that wave. Night 1 is planned
   * up front and later nights on demand, as the days have no end: call planThrough before indexing.
   */
  states: Uint8Array[];
  /** Zones that shifted at wave k (all of the night's at wave 1, one at waves 2 and 3): [] at k = 0 and on a fallback. */
  shiftedSectors: number[][];
  /** Waves where no candidate passed, so the previous state was kept. */
  fallbacks: number;
  /** The border passages (C1), in edge order: every edge a night may lock. */
  passages: readonly Passage[];
  /**
   * locks[n] is the edges night n locks, ascending: they rise with its wave 1 and hold until the next nightfall.
   * locks[0] is []. Planned with the states (planThrough).
   */
  locks: number[][];
  /** Nights that locked fewer passages than they drew (planLocks' fallback). */
  lockFallbacks: number;
}

export function buildLayout(seed: number): Layout {
  const base = generateBaseMaze(seed);
  const landmarks = placeLandmarks(seed, base.sealed);
  const vaults = placeVaults(seed, base, landmarks);
  const shiftWalls = pickShiftWalls(seed, base, vaults);
  const fixed = base.walls.slice();
  for (const sw of shiftWalls) for (const e of sw.edges) fixed[e] = 0;
  const passages = borderPassages({ base, shiftWalls, vaults });
  const plan = planNights(seed, { base, fixed, shiftWalls, vaults, passages });
  return { seed, base, landmarks, vaults, fixed, shiftWalls, passages, ...plan };
}

/** Plans `layout.states` (and shiftedSectors, fallbacks, locks) through `night`, in place; nothing when already planned. */
export function planThrough(layout: Layout, night: number): void {
  extendNights(layout.seed, layout, layout, night);
}
