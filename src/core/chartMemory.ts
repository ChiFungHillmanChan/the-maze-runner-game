import { CELL_COUNT } from './grid';
import type { Layout } from './layout';
import { MapMemory } from './mapMemory';
import { inSealed } from './sealed';
import { SECTOR_OF_CELL } from './sectors';

// The runners' chart laid over the player's own sight (planner's call C3). The chart covers zones A–F, but never the
// sealed block, which no runner has been inside, nor a vault: the map must give neither away.

const chartableCache = new WeakMap<Layout, Uint8Array>();

/** Per cell, 1 where the runners chart it: worked out once per layout. */
function chartableMask(world: Layout): Uint8Array {
  let mask = chartableCache.get(world);
  if (mask) return mask;
  mask = new Uint8Array(CELL_COUNT);
  for (let c = 0; c < CELL_COUNT; c++) if (SECTOR_OF_CELL[c] >= 0 && !inSealed(world.base.sealed, c)) mask[c] = 1;
  for (const v of world.vaults) mask[v.cell] = 0;
  chartableCache.set(world, mask);
  return mask;
}

/** Whether the runners chart `cell`: a cell of zones A–F outside the sealed block and the vaults (so never the Yard). */
export function chartable(world: Layout, cell: number): boolean {
  return cell >= 0 && cell < CELL_COUNT && chartableMask(world)[cell] === 1;
}

/**
 * Raises the memory's change counter, MapMemory.version, which a cached wall list is keyed on (P3-PF12). The field is
 * written through this view because MapMemory gains its declaration in Task 8; until then the first raise adds it.
 */
function raiseVersion(m: MapMemory): void {
  const counted = m as MapMemory & { version?: number };
  counted.version = (counted.version ?? 0) + 1;
}

/**
 * The map the player holds: per cell, the later of their own sight (`own`) and, where the cell is chartable, its zone's
 * chart (`zoneIndex`, per zone the state index, as chartIndexes gives it). It writes into `into` when given one, raising
 * its version when any cell changes, and never touches `own`.
 */
export function chartedMemory(world: Layout, own: MapMemory, zoneIndex: ArrayLike<number>, into: MapMemory = new MapMemory()): MapMemory {
  const mask = chartableMask(world);
  let changed = false;
  for (let c = 0; c < CELL_COUNT; c++) {
    let k = own.seen[c];
    if (mask[c] === 1) {
      const charted = zoneIndex[SECTOR_OF_CELL[c]];
      if (charted > k) k = charted;
    }
    if (into.seen[c] !== k) {
      into.seen[c] = k;
      changed = true;
    }
  }
  if (changed) raiseVersion(into);
  return into;
}
