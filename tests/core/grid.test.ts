import { expect, test } from 'vitest';
import {
  EDGE_COUNT, cellCenter, cellIdx, edgeBetween, edgeCells, edgeOfSide, neighbor, worldToCell,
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
