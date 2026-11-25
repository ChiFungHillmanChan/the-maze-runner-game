import { expect, test } from 'vitest';
import { EDGE_COUNT, cellCenter, cellIdx, edgeBetween } from '../../src/core/grid';
import { segmentClear } from '../../src/core/los';

test('segmentClear', () => {
  const w = new Uint8Array(EDGE_COUNT);
  expect(segmentClear(w, 0, 0, 0, -12)).toBe(true);
  w[edgeBetween(cellIdx(15, 14), cellIdx(15, 13))] = 1; expect(segmentClear(w, 0, 0, 0, -12)).toBe(false);
});

test('a slanted segment checks only the edges it crosses', () => {
  // (15,15) -> (17,14) runs through (16,15) and (16,14), never through (15,14).
  const a = cellCenter(cellIdx(15, 15)), b = cellCenter(cellIdx(17, 14));
  const w = new Uint8Array(EDGE_COUNT);
  w[edgeBetween(cellIdx(15, 14), cellIdx(16, 14))] = 1;
  expect(segmentClear(w, a.x, a.z, b.x, b.z)).toBe(true);
  w[edgeBetween(cellIdx(16, 15), cellIdx(16, 14))] = 1;
  expect(segmentClear(w, a.x, a.z, b.x, b.z)).toBe(false);
  expect(segmentClear(w, b.x, b.z, a.x, a.z)).toBe(false);
});

test('a segment through a grid corner is blocked by a wall on any of its four edges', () => {
  const a = cellCenter(cellIdx(15, 15)), b = cellCenter(cellIdx(16, 14));
  expect(segmentClear(new Uint8Array(EDGE_COUNT), a.x, a.z, b.x, b.z)).toBe(true);
  for (const [p, q] of [[cellIdx(15, 15), cellIdx(16, 15)], [cellIdx(15, 15), cellIdx(15, 14)], [cellIdx(16, 15), cellIdx(16, 14)], [cellIdx(15, 14), cellIdx(16, 14)]]) {
    const w = new Uint8Array(EDGE_COUNT);
    w[edgeBetween(p, q)] = 1;
    expect(segmentClear(w, a.x, a.z, b.x, b.z)).toBe(false);
  }
});

test('a segment inside one cell is clear; one that leaves the grid is not', () => {
  const w = new Uint8Array(EDGE_COUNT);
  expect(segmentClear(w, 0.5, 0.5, -1, 1.5)).toBe(true);
  expect(segmentClear(w, 0, 0, 0, -70)).toBe(false);
  expect(segmentClear(w, 70, 0, 0, 0)).toBe(false);
});
