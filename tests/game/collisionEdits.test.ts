import { describe, expect, test } from 'vitest';
import { N, cellCenter, cellIdx, edgeBetween } from '../../src/core/grid';
import { edgeBox, boundaryBox } from '../../src/core/wallBoxes';
import { sideKey } from '../../src/core/wallEdits';
import { createWorld } from '../../src/core/world';
import { liveBoxSource, staticBoxSource } from '../../src/game/collision';
import { editSets } from '../../src/core/wallEdits';

const same = (a: { minX: number; minZ: number; maxX: number; maxZ: number }, b: typeof a): boolean =>
  Math.abs(a.minX - b.minX) < 1e-9 && Math.abs(a.maxX - b.maxX) < 1e-9 && Math.abs(a.minZ - b.minZ) < 1e-9 && Math.abs(a.maxZ - b.maxZ) < 1e-9;

describe('the player boxes take the world edits (game/collision)', () => {
  test('staticBoxSource: an open edge has no box, a shut edge has its wall, an open outer side has none', () => {
    const walls = new Uint8Array(new Array((N - 1) * N * 2).fill(0));
    const a = cellIdx(10, 10), b = cellIdx(11, 10), c = cellIdx(10, 11);
    const ab = edgeBetween(a, b), ac = edgeBetween(a, c);
    walls[ab] = 1;
    const src = staticBoxSource(walls), at = cellCenter(a);
    expect(src(at.x, at.z).some((x) => same(x, edgeBox(ab)))).toBe(true);
    const sets = editSets({ open: [ab], closed: [ac], sides: [] });
    const edited = src(at.x, at.z, sets);
    expect(edited.some((x) => same(x, edgeBox(ab)))).toBe(false);
    expect(edited.some((x) => same(x, edgeBox(ac)))).toBe(true);

    const corner = cellIdx(0, 5), cc = cellCenter(corner);
    expect(src(cc.x, cc.z).some((x) => same(x, boundaryBox(corner, 'W')))).toBe(true);
    const out = src(cc.x, cc.z, editSets({ open: [], closed: [], sides: [sideKey(corner, 'W')] }));
    expect(out.some((x) => same(x, boundaryBox(corner, 'W')))).toBe(false);
  });

  test('liveBoxSource passes the run edits to the fixed walls', () => {
    const world = createWorld(7);
    const e = world.fixed.findIndex((v, i) => v === 1 && i > 1000);
    const box = edgeBox(e), x = (box.minX + box.maxX) / 2, z = (box.minZ + box.maxZ) / 2;
    const tp = { day: 1, phase: 'day' as const, t: 10 };
    expect(liveBoxSource(world, tp, 1)(x, z).some((b) => same(b, box))).toBe(true);
    expect(liveBoxSource(world, tp, 1, false, { open: [e], closed: [], sides: [] })(x, z).some((b) => same(b, box))).toBe(false);
  });
});
