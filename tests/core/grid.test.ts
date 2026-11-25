import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  EDGE_COUNT, MID, SIDE_UNIT, WALL_FACE, YARD_CENTRE, anchorOf, cellCenter, cellIdx, edgeBetween, edgeCells, edgeOfSide, gridIndex,
  neighbor, toGrid, worldToCell,
} from '../../src/core/grid';

test('edge count and round trip', () => {
  expect(EDGE_COUNT).toBe(1860);
  for (let e = 0; e < EDGE_COUNT; e++) { const [a, b] = edgeCells(e); expect(edgeBetween(a, b)).toBe(e); }
});

test('sides and boundary', () => {
  expect(edgeOfSide(cellIdx(0, 5), 'W')).toBe(-1);
  expect(edgeOfSide(cellIdx(3, 3), 'E')).toBe(edgeBetween(cellIdx(3, 3), cellIdx(4, 3)));
  expect(neighbor(cellIdx(3, 0), 'N')).toBe(-1);
});

test('world mapping: (15,15) is origin, north is -z', () => {
  expect(cellCenter(cellIdx(15, 15))).toEqual({ x: 0, z: 0 });
  expect(cellCenter(cellIdx(15, 14)).z).toBe(-4);
  expect(worldToCell(0, -4)).toBe(cellIdx(15, 14));
  expect(worldToCell(63, 0)).toBe(-1);
});

test('anchorOf is the cell centre moved 1.5 m toward the side', () => {
  const c = cellIdx(15, 15);
  expect(anchorOf(c, 'N')).toEqual({ x: 0, z: -1.5 });
  expect(anchorOf(c, 'E')).toEqual({ x: 1.5, z: 0 });
  expect(anchorOf(c, 'S')).toEqual({ x: 0, z: 1.5 });
  expect(anchorOf(c, 'W')).toEqual({ x: -1.5, z: 0 });
  for (const d of ['N', 'E', 'S', 'W'] as const) expect(worldToCell(cellCenter(c).x + SIDE_UNIT[d][0] * 4, cellCenter(c).z + SIDE_UNIT[d][1] * 4)).toBe(neighbor(c, d));
});

test('M12: the shared geometry: grid middle, Yard centre, wall face, and the one world-to-grid mapping', () => {
  expect(MID).toBe(15);
  expect(YARD_CENTRE).toBe(cellIdx(15, 15));
  expect(cellCenter(YARD_CENTRE)).toEqual({ x: 0, z: 0 });
  expect(WALL_FACE).toBeCloseTo((CONFIG.CELL - CONFIG.WALL_T) / 2);
  for (const m of [-62, -61.9, -2.0001, -2, 0, 1.9999, 2, 33.3, 61.99]) {
    expect(gridIndex(m)).toBe(Math.floor(toGrid(m)));
    expect(toGrid(m)).toBeCloseTo((m + (CONFIG.GRID * CONFIG.CELL) / 2) / CONFIG.CELL);
  }
  expect(worldToCell(-2.0001, 2)).toBe(cellIdx(gridIndex(-2.0001), gridIndex(2)));
  expect(gridIndex(-62.1)).toBe(-1); // off the grid
});
