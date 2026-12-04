import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { DIRS, MID, canPass, cellCenter, cellIdx, edgeOfSide, SIDE_UNIT } from '../../src/core/grid';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { AXE_SWING, BRAM_HUSK, axeTarget } from '../../src/story/axeSwing';
import type { HuskView } from '../../src/story/beat';

// Beta 15e: which Husk an axe swing goes to (§8.2).

const W = createWorld(7);
const walls = wallsAt(W, { day: 2, phase: 'night', t: 30 }, { coreDoorOpen: false });
const CELL = cellIdx(MID - 20, MID - 20);
const c = cellCenter(CELL);
const you = { x: c.x, z: c.z, yaw: 0 }; // facing north (-z)
const h = (id: number, dx: number, dz: number, mode: HuskView['mode'] = 'chase'): HuskView => ({ id, x: c.x + dx, z: c.z + dz, mode });

test('the nearest Husk in reach and inside the arc; none behind, none past the reach', () => {
  expect(axeTarget(you, [h(1, 0, -1.8), h(2, 0.3, -1.2)], walls)?.id).toBe(2);
  expect(axeTarget(you, [h(1, 0, 1.2)], walls)).toBeNull(); // behind you
  expect(axeTarget(you, [h(1, 0, -(AXE_SWING.reach + 0.1))], walls)).toBeNull();
  expect(axeTarget(you, [h(1, 1.5, -0.2)], walls)).toBeNull(); // off to the side, past the 60 degree arc
  expect(axeTarget(you, [h(1, 0, 0)], walls)?.id).toBe(1); // on top of you
});

test('passed over: one following you, one struck already, one reaching out, one fleeing fire', () => {
  for (const mode of ['called', 'struck', 'reach', 'flee'] as const) expect(axeTarget(you, [h(1, 0, -1, mode)], walls)).toBeNull();
});

test("Bram's Husk (NPC_05) in reach is the one a swing goes to, nearer ones or not", () => {
  expect(BRAM_HUSK).toBe(4);
  expect(axeTarget(you, [h(1, 0, -0.8), h(BRAM_HUSK, 0.2, -2)], walls)?.id).toBe(BRAM_HUSK);
});

test('a wall between: no swing', () => {
  const d = DIRS.find((s) => !canPass(walls, CELL, s) && edgeOfSide(CELL, s) >= 0)!;
  const [ux, uz] = SIDE_UNIT[d], edge = CONFIG.CELL / 2;
  const near = { x: c.x + ux * (edge - 0.5), z: c.z + uz * (edge - 0.5), yaw: Math.atan2(ux, -uz) };
  const across: HuskView = { id: 1, x: c.x + ux * (edge + 1), z: c.z + uz * (edge + 1), mode: 'chase' };
  expect(axeTarget(near, [across], walls)).toBeNull();
});
