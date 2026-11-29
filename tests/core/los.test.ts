import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { EDGE_COUNT, MID, N, cellCenter, cellIdx, edgeBetween } from '../../src/core/grid';
import { segmentClear } from '../../src/core/los';

/** A cell `dx` east and `dy` south of the grid's middle cell, whose centre is the origin. */
const at = (dx: number, dy: number) => cellIdx(MID + dx, MID + dy);
/** Metres from the origin to just past the outer boundary. */
const OFF = (N * CONFIG.CELL) / 2 + 8;

test('segmentClear', () => {
  const w = new Uint8Array(EDGE_COUNT);
  expect(segmentClear(w, 0, 0, 0, -12)).toBe(true);
  w[edgeBetween(at(0, -1), at(0, -2))] = 1; expect(segmentClear(w, 0, 0, 0, -12)).toBe(false);
});

test('a slanted segment checks only the edges it crosses', () => {
  // (0,0) -> (2,-1) runs through (1,0) and (1,-1), never through (0,-1).
  const a = cellCenter(at(0, 0)), b = cellCenter(at(2, -1));
  const w = new Uint8Array(EDGE_COUNT);
  w[edgeBetween(at(0, -1), at(1, -1))] = 1;
  expect(segmentClear(w, a.x, a.z, b.x, b.z)).toBe(true);
  w[edgeBetween(at(1, 0), at(1, -1))] = 1;
  expect(segmentClear(w, a.x, a.z, b.x, b.z)).toBe(false);
  expect(segmentClear(w, b.x, b.z, a.x, a.z)).toBe(false);
});

test('a segment through a grid corner is blocked by a wall on any of its four edges', () => {
  const a = cellCenter(at(0, 0)), b = cellCenter(at(1, -1));
  expect(segmentClear(new Uint8Array(EDGE_COUNT), a.x, a.z, b.x, b.z)).toBe(true);
  for (const [p, q] of [[at(0, 0), at(1, 0)], [at(0, 0), at(0, -1)], [at(1, 0), at(1, -1)], [at(0, -1), at(1, -1)]]) {
    const w = new Uint8Array(EDGE_COUNT);
    w[edgeBetween(p, q)] = 1;
    expect(segmentClear(w, a.x, a.z, b.x, b.z)).toBe(false);
  }
});

test('a segment inside one cell is clear; one that leaves the grid is not', () => {
  const w = new Uint8Array(EDGE_COUNT);
  expect(segmentClear(w, 0.5, 0.5, -1, 1.5)).toBe(true);
  expect(segmentClear(w, 0, 0, 0, -OFF)).toBe(false);
  expect(segmentClear(w, OFF, 0, 0, 0)).toBe(false);
});
