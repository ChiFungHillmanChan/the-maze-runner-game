import type { Walls } from './grid';
import { generateBaseMaze, type BaseMaze } from './mazeGen';
import { placeLandmarks } from './sectors';
import { pickShiftWalls, planNights, type ShiftWall } from './shiftWalls';
import { placeVaults, type Vault } from './vaults';

export interface Layout {
  seed: number;
  base: BaseMaze;
  /** Landmark cell per sector, indexed by sector id. */
  landmarks: number[];
  vaults: Vault[];
  /** Base walls minus every shift-wall edge. Gates and vault doors are 0 here; wallsForState applies them. */
  fixed: Walls;
  shiftWalls: ShiftWall[];
  /** Length 22: k = 0 is the base (all zeros), k = (night-1)*3 + wave is the state after that wave. */
  states: Uint8Array[];
  /** Sectors that shifted at wave k: [] at k = 0 and on a fallback. */
  shiftedSectors: number[][];
  /** Waves where no candidate passed, so the previous state was kept. */
  fallbacks: number;
}

export function buildLayout(seed: number): Layout {
  const base = generateBaseMaze(seed);
  const landmarks = placeLandmarks(seed);
  const vaults = placeVaults(seed, base, landmarks);
  const shiftWalls = pickShiftWalls(seed, base, vaults);
  const fixed = base.walls.slice();
  for (const sw of shiftWalls) for (const e of sw.edges) fixed[e] = 0;
  const plan = planNights(seed, { base, fixed, shiftWalls, vaults });
  return { seed, base, landmarks, vaults, fixed, shiftWalls, ...plan };
}
