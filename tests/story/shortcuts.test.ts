import { describe, expect, test } from 'vitest';
import { EDGE_COUNT, cellIdx, edgeBetween, edgeCells } from '../../src/core/grid';
import { allReachable, wallsForState } from '../../src/core/shiftWalls';
import { createWorld } from '../../src/core/world';
import { crossed, isShortcut } from '../../src/story/shortcuts';

const world = createWorld(7);

/** The first `n` shortcuts found scanning the edges from `from`, each with the ones before it sealed. */
function sealRun(n: number, from = 0): number[] {
  const sealed: number[] = [];
  for (let e = from; e < EDGE_COUNT && sealed.length < n; e += 7) if (isShortcut(world, sealed, e)) sealed.push(e);
  return sealed;
}

describe('shortcuts (story/shortcuts)', () => {
  test('a seed has shortcuts, and none is a wall, a shift edge, a gate or a door', () => {
    const found = sealRun(12);
    expect(found.length).toBe(12);
    const moving = new Set(world.shiftWalls.flatMap((s) => s.edges));
    for (const e of found) {
      expect(world.fixed[e]).toBe(0);
      expect(moving.has(e)).toBe(false);
      expect(Object.values(world.base.gateEdges)).not.toContain(e);
      expect(world.vaults.map((v) => v.door)).not.toContain(e);
    }
  });

  test('sealing shortcuts one after another never cuts a cell off', () => {
    const sealed = sealRun(40, 3);
    expect(sealed.length).toBeGreaterThan(20);
    const opts = { gatesClosed: false, openVaults: [], coreDoorOpen: true, locks: [] };
    for (const state of [world.states[0], world.states[world.states.length - 1]]) {
      const walls = wallsForState(world, state, { ...opts, edits: { open: [], closed: sealed, sides: [] } });
      expect(allReachable(world, walls)).toBe(true);
    }
  });

  test('a sealed edge is no longer a shortcut, and the answer is the same asked twice', () => {
    const [e] = sealRun(1);
    expect(isShortcut(world, [], e)).toBe(true);
    expect(isShortcut(world, [], e)).toBe(true);
    expect(isShortcut(world, [e], e)).toBe(false);
    expect(isShortcut(world, [], -1)).toBe(false);
    expect(isShortcut(world, [], EDGE_COUNT)).toBe(false);
  });

  test('crossed: the edge between two cells a step apart', () => {
    const a = cellIdx(10, 10), b = cellIdx(11, 10);
    expect(crossed(a, b)).toBe(edgeBetween(a, b));
    expect(edgeCells(crossed(a, b)).sort()).toEqual([a, b].sort());
    expect(crossed(a, a)).toBe(-1);
    expect(crossed(a, cellIdx(12, 10))).toBe(-1);
    expect(crossed(-1, a)).toBe(-1);
  });
});
