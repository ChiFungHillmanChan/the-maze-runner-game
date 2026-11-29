import { describe, expect, test } from 'vitest';
import { generateBaseMaze, isYard } from '../../src/core/mazeGen';
import { bfsDistances } from '../../src/core/pathfind';
import { CONFIG } from '../../src/config';
import { EDGE_COUNT, MID, YARD_CENTRE, cellIdx, edgeBetween, edgeCells, neighbor } from '../../src/core/grid';

const m = generateBaseMaze(7);

describe('generateBaseMaze', () => {
  test('deterministic', () => {
    expect(generateBaseMaze(7).walls).toEqual(m.walls);
    expect(generateBaseMaze(8).walls).not.toEqual(m.walls);
  });

  test('yard open inside, walled outside except gates', () => {
    const gates = new Set(Object.values(m.gateEdges));
    const { YARD_MIN: lo, YARD_MAX: hi } = CONFIG;
    // Each gate is in the middle of its side of the Yard.
    expect(m.gateEdges.N).toBe(edgeBetween(cellIdx(MID, lo), cellIdx(MID, lo - 1)));
    expect(m.gateEdges.E).toBe(edgeBetween(cellIdx(hi, MID), cellIdx(hi + 1, MID)));
    expect(m.gateEdges.S).toBe(edgeBetween(cellIdx(MID, hi), cellIdx(MID, hi + 1)));
    expect(m.gateEdges.W).toBe(edgeBetween(cellIdx(lo, MID), cellIdx(lo - 1, MID)));
    for (let e = 0; e < EDGE_COUNT; e++) {
      const [a, b] = edgeCells(e);
      const ya = isYard(a), yb = isYard(b);
      if (ya && yb) expect(m.walls[e]).toBe(0);
      else if (ya !== yb) expect(m.walls[e]).toBe(gates.has(e) ? 0 : 1);
    }
  });

  test('every cell reachable from the yard (seeds 1..50)', () => {
    for (let s = 1; s <= 50; s++) {
      expect([...bfsDistances(generateBaseMaze(s).walls, [YARD_CENTRE])].every((d) => d >= 0)).toBe(true);
    }
  });

  test('braiding removes dead ends', () => {
    expect(m.deadEnds).toBeLessThan(generateBaseMaze(7, 0).deadEnds * 0.75);
  });

  test('braid parameter does not change the underlying DFS tree', () => {
    const tree = generateBaseMaze(7, 0).walls;
    // Braiding only ever opens walls, so every open edge of the unbraided maze stays open.
    for (let e = 0; e < EDGE_COUNT; e++) if (tree[e] === 0) expect(m.walls[e]).toBe(0);
  });
});

describe('bfsDistances', () => {
  test('distances from the yard centre and unreachable cells', () => {
    const d = bfsDistances(m.walls, [YARD_CENTRE]);
    expect(d[YARD_CENTRE]).toBe(0);
    expect(d[neighbor(YARD_CENTRE, 'N')]).toBe(1);
    const closed = new Uint8Array(EDGE_COUNT).fill(1);
    const corner = cellIdx(0, 0);
    const d2 = bfsDistances(closed, [corner]);
    expect(d2[corner]).toBe(0);
    expect(d2[neighbor(corner, 'E')]).toBe(-1);
  });
});
