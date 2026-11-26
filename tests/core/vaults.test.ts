import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { DIRS, canPass, edgeOfSide } from '../../src/core/grid';
import { buildLayout } from '../../src/core/layout';
import { generateBaseMaze } from '../../src/core/mazeGen';
import { isYard, placeLandmarks, ringDist, sectorOfCell } from '../../src/core/sectors';
import { placeVaults } from '../../src/core/vaults';

const L = buildLayout(7);

test('vaults', () => {
  expect(L.vaults).toHaveLength(2); expect(L.vaults[0].sector).not.toBe(L.vaults[1].sector);
  L.vaults.forEach((v, i) => {
    expect(ringDist(v.cell)).toBeGreaterThanOrEqual(CONFIG.VAULT_MIN_RING); expect(v.nights).toEqual(CONFIG.VAULT_NIGHTS[i]);
    const open = DIRS.filter(d => canPass(L.base.walls, v.cell, d)); expect(open).toHaveLength(1);
    expect(edgeOfSide(v.cell, open[0])).toBe(v.door);
  });
});

test('vaults avoid landmarks and the Yard, and record their own sector', () => {
  for (const v of L.vaults) {
    expect(L.landmarks.map(l => l.cell)).not.toContain(v.cell);
    expect(isYard(v.cell)).toBe(false);
    expect(v.sector).toBe(sectorOfCell(v.cell));
  }
});

test('vault doors are open in the base maze and in fixed', () => {
  for (const v of L.vaults) {
    expect(L.base.walls[v.door]).toBe(0);
    expect(L.fixed[v.door]).toBe(0);
  }
});

test('placeVaults is deterministic and seed-dependent', () => {
  const base = generateBaseMaze(7);
  expect(placeVaults(7, base, placeLandmarks(7, base.sealed))).toEqual(L.vaults);
  const other = buildLayout(8).vaults.map(v => v.cell);
  expect(other).not.toEqual(L.vaults.map(v => v.cell));
});

test('placeVaults throws when no two candidates sit in distinct sectors', () => {
  const base = generateBaseMaze(7);
  const allOpen = { ...base, walls: new Uint8Array(base.walls.length) }; // no dead ends at all
  expect(() => placeVaults(7, allOpen, [])).toThrow(/vault/i);
});
