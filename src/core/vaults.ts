import { CONFIG } from '../config';
import { CELL_COUNT, DIRS, canPass, edgeOfSide } from './grid';
import type { BaseMaze } from './mazeGen';
import { rngFor } from './rng';
import { inSealed } from './sealed';
import { isYard, ringDist, sectorOfCell, type Landmark } from './sectors';

export interface Vault {
  cell: number;
  /** The dead end's single open edge. Open in the base maze; the timeline owns its state. */
  door: number;
  sector: number;
  /** The door opens, between waves 2 and 3, on every night that is a multiple of this (vaultOpensOn). */
  period: number;
  /**
   * The share of the 00:00–03:00 window the door stands open (beta 15d, P9's patch: 0.8 a fix), the close kept at 03:00:
   * it opens that much later. Missing is the whole window. The run's to set (game/patchEffects), never the layout's.
   */
  window?: number;
}

/** The moving door, its clock event and the chart must agree when P9 narrows a vault window. */
export function vaultStart(v: Pick<Vault, 'window'>): number {
  const [, start, close] = CONFIG.WAVE_TIMES;
  return close - (close - start) * Math.min(1, Math.max(0, v.window ?? 1));
}

/** Edge of the only open side of `c`, or -1 when `c` is not a dead end. */
function soleOpenEdge(base: BaseMaze, c: number): number {
  const open = DIRS.filter((d) => canPass(base.walls, c, d));
  return open.length === 1 ? edgeOfSide(c, open[0]) : -1;
}

/**
 * One vault per entry of CONFIG.VAULT_PERIODS, in outer dead ends of distinct zones, never on a landmark. None is in the
 * zone of the sealed block, which holds the exit, so the exit's zone holds neither vault (as before the block).
 */
export function placeVaults(seed: number, base: BaseMaze, landmarks: readonly Landmark[]): Vault[] {
  const landmarkCells = new Set(landmarks.map((l) => l.cell));
  const exitZone = sectorOfCell(base.sealed.inside);
  const candidates: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    if (isYard(c) || ringDist(c) < CONFIG.VAULT_MIN_RING || landmarkCells.has(c)) continue;
    if (inSealed(base.sealed, c) || sectorOfCell(c) === exitZone) continue;
    if (soleOpenEdge(base, c) >= 0) candidates.push(c);
  }

  const vaults: Vault[] = [];
  const usedSectors = new Set<number>();
  for (const cell of rngFor(seed, 'vault').shuffle(candidates)) {
    if (vaults.length === CONFIG.VAULT_PERIODS.length) break;
    const sector = sectorOfCell(cell);
    if (usedSectors.has(sector)) continue;
    usedSectors.add(sector);
    vaults.push({ cell, door: soleOpenEdge(base, cell), sector, period: CONFIG.VAULT_PERIODS[vaults.length] });
  }
  if (vaults.length < CONFIG.VAULT_PERIODS.length) {
    throw new Error(`seed ${seed}: only ${vaults.length} vault candidates in distinct sectors, need ${CONFIG.VAULT_PERIODS.length}`);
  }
  return vaults;
}
