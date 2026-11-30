import { expect, test } from 'vitest';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import { worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { boxSite } from '../../src/story/box';
import { BLOCK_GAP, BLOCKER, blockSpots, TRAPPED_SECONDS } from '../../src/story/gunLine';

// The stolen-gun line's ground (stage 7, Task 1): who blocks you, how far off, and where the two of you stand.

const fwd = (yaw: number) => ({ x: Math.sin(yaw), z: -Math.cos(yaw) });

test('Ivo blocks, 4 m off, and the last bullet waits 3 s', () => {
  expect(BLOCKER).toBe('ivo');
  expect(BLOCK_GAP).toBe(4);
  expect(TRAPPED_SECONDS).toBe(3);
});

test("you stand on the box's spot turned round to face the yard, and Ivo stands 4 m straight ahead, facing you", () => {
  const { spot } = boxSite();
  const { you, blocker } = blockSpots();
  expect(you.x).toBeCloseTo(spot.x, 9);
  expect(you.z).toBeCloseTo(spot.z, 9);
  const f = fwd(you.yaw), s = fwd(spot.yaw);
  expect(f.x).toBeCloseTo(-s.x, 9);
  expect(f.z).toBeCloseTo(-s.z, 9);
  expect(Math.hypot(blocker.x - you.x, blocker.z - you.z)).toBeCloseTo(BLOCK_GAP, 9);
  expect(blocker.x).toBeCloseTo(you.x + f.x * BLOCK_GAP, 9);
  expect(blocker.z).toBeCloseTo(you.z + f.z * BLOCK_GAP, 9);
  const b = fwd(blocker.yaw);
  expect(b.x).toBeCloseTo(-f.x, 9);
  expect(b.z).toBeCloseTo(-f.z, 9);
});

test("with stage 6's box site: you at (17.6, -8.65), Ivo at (17.6, -4.65), in the yard and clear of every solid", () => {
  const { you, blocker } = blockSpots();
  expect(you.x).toBeCloseTo(17.6, 6);
  expect(you.z).toBeCloseTo(-8.65, 6);
  expect(blocker.x).toBeCloseTo(17.6, 6);
  expect(blocker.z).toBeCloseTo(-4.65, 6);
  expect(isYard(worldToCell(blocker.x, blocker.z))).toBe(true);
  const gap = (b: (typeof BASE_SOLIDS)[number]) =>
    Math.hypot(Math.max(b.minX - blocker.x, 0, blocker.x - b.maxX), Math.max(b.minZ - blocker.z, 0, blocker.z - b.maxZ));
  for (const b of BASE_SOLIDS) expect(gap(b)).toBeGreaterThanOrEqual(0.5);
});

test('each call is a fresh copy', () => {
  const a = blockSpots();
  a.you.x = 999;
  expect(blockSpots().you.x).not.toBe(999);
});
