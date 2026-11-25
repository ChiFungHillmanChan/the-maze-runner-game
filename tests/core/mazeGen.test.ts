import { describe, expect, test } from 'vitest';
import { generateBaseMaze, isYard } from '../../src/core/mazeGen';
import { bfsDistances } from '../../src/core/pathfind';
import { EDGE_COUNT, cellIdx, edgeBetween, edgeCells } from '../../src/core/grid';

const m = generateBaseMaze(7);

describe('generateBaseMaze', () => {
  test('deterministic', () => {
    expect(generateBaseMaze(7).walls).toEqual(m.walls);
    expect(generateBaseMaze(8).walls).not.toEqual(m.walls);
  });

  test('yard open inside, walled outside except gates', () => {
    const gates = new Set(Object.values(m.gateEdges));
    expect(m.gateEdges.N).toBe(edgeBetween(cellIdx(15, 12), cellIdx(15, 11)));
    expect(m.gateEdges.E).toBe(edgeBetween(cellIdx(18, 15), cellIdx(19, 15)));
    expect(m.gateEdges.S).toBe(edgeBetween(cellIdx(15, 18), cellIdx(15, 19)));
    expect(m.gateEdges.W).toBe(edgeBetween(cellIdx(12, 15), cellIdx(11, 15)));
    for (let e = 0; e < EDGE_COUNT; e++) {
      const [a, b] = edgeCells(e);
      const ya = isYard(a), yb = isYard(b);
      if (ya && yb) expect(m.walls[e]).toBe(0);
      else if (ya !== yb) expect(m.walls[e]).toBe(gates.has(e) ? 0 : 1);
    }
  });

  test('every cell reachable from the yard (seeds 1..50)', () => {
    for (let s = 1; s <= 50; s++) {
      expect([...bfsDistances(generateBaseMaze(s).walls, [cellIdx(15, 15)])].every((d) => d >= 0)).toBe(true);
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
    const d = bfsDistances(m.walls, [cellIdx(15, 15)]);
    expect(d[cellIdx(15, 15)]).toBe(0);
    expect(d[cellIdx(15, 14)]).toBe(1);
    const closed = new Uint8Array(EDGE_COUNT).fill(1);
    const d2 = bfsDistances(closed, [cellIdx(0, 0)]);
    expect(d2[cellIdx(0, 0)]).toBe(0);
    expect(d2[cellIdx(1, 0)]).toBe(-1);
  });
});
