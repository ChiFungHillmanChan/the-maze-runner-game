import { CELL_COUNT } from '../../src/core/grid';
import type { Layout } from '../../src/core/layout';
import { inSealed } from '../../src/core/sealed';

// The connectivity rule's one loop, for the tests that sweep wall states (shiftWalls, sealed, locks).

/**
 * How many cells the connectivity rule needs reached that `fromYard` (a BFS from the Yard) did not reach: every cell
 * outside the vaults, and outside the sealed block too unless the core door was open.
 */
export function cutOffCells(l: Pick<Layout, 'base' | 'vaults'>, fromYard: Int32Array, coreDoorOpen: boolean): number {
  const vaultCells = new Set(l.vaults.map((v) => v.cell));
  let n = 0;
  for (let c = 0; c < CELL_COUNT; c++) {
    if (fromYard[c] < 0 && !vaultCells.has(c) && (coreDoorOpen || !inSealed(l.base.sealed, c))) n++;
  }
  return n;
}
