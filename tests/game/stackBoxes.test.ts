import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { cellCenter, cellIdx, MID } from '../../src/core/grid';
import type { WallBox } from '../../src/core/wallBoxes';
import { resolveCircle, type BoxSource } from '../../src/game/collision';
import { STACK_FOOT, stackBox, withStacks } from '../../src/game/stackBoxes';
import { STACK, nearStack, type Stack } from '../../src/story/stacks';

// Beta 15c: a stack of logs (beta spec §9.2, beta stage 05) had no ground collision: you walked through it. Its logs are
// its boxes now, on the ground; a wall top (the tops' walk, NO_BOXES) and a stack's own top are not the ground.

const NONE: BoxSource = () => [];
const cell = cellIdx(MID + 3, MID + 2);
const at = cellCenter(cell);
const stack = (n: number): Stack => ({ cell, n });

test("a stack's box is its logs' footprint on its cell's centre: render's logs are 1.1 m long, crosswise in turn", () => {
  expect(STACK_FOOT).toBe(0.55);
  expect(stackBox(stack(1))).toEqual({ minX: at.x - 0.55, maxX: at.x + 0.55, minZ: at.z - 0.55, maxZ: at.z + 0.55, line: 'x', moving: false });
});

test('withStacks: the stacks near a point join the live boxes; with none, the live source itself', () => {
  const wall: WallBox = { minX: 0, maxX: 1, minZ: 0, maxZ: 1, line: 'x', moving: false };
  const live: BoxSource = () => [wall];
  expect(withStacks(live, [])).toBe(live);
  const src = withStacks(live, [stack(3)]);
  expect(src(at.x + 1, at.z)).toEqual([wall, stackBox(stack(3))]);
  expect(src(at.x + 20, at.z)).toEqual([wall]); // far off: only the live boxes
});

test('walking into a stack stops at its side, still in reach to climb it; any stack, one log or fifty', () => {
  for (const n of [1, STACK.climbable, STACK.crash - 1]) {
    const src = withStacks(NONE, [stack(n)]);
    // from 2 m west, walked 2 m east (into it): stopped at its west side, the player's radius off
    const p = resolveCircle(at.x - 0.1, at.z, CONFIG.PLAYER.radius, src(at.x - 0.1, at.z));
    expect(p.x).toBeCloseTo(at.x - STACK_FOOT - CONFIG.PLAYER.radius, 6);
    expect(nearStack(stack(n), p.x, p.z)).toBe(true); // still where its climb is offered
  }
});

test("Game steps the player's ground collision with the stacks in the save (the tops' walk keeps NO_BOXES)", () => {
  const game = readFileSync('src/game/Game.ts', 'utf8');
  expect(game).toMatch(/this\.lift\.boxes\(withStacks\(liveBoxSource\([^;]*\), this\.story\.climb\.stacks\)\)/);
});
