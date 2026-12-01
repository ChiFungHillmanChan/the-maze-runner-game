import { expect, test } from 'vitest';
import { CALL_RANGE, RING_DEAD, RING_HOLD, callTarget, ringAngle, ringPick, steer } from '../../src/story/calling';

test('the call reaches the nearest Husk within 12 m that is not following you already', () => {
  expect(CALL_RANGE).toBe(12);
  const h = (id: number, x: number, mode: 'patrol' | 'chase' | 'called' = 'patrol') => ({ id, x, z: 0, mode });
  expect(callTarget([h(1, 8), h(2, 5, 'chase'), h(3, 2, 'called'), h(4, 13)], 0, 0)).toBe(2);
  expect(callTarget([h(4, 12.5), h(3, 1, 'called')], 0, 0)).toBeNull();
  expect(callTarget([], 0, 0)).toBeNull();
});

test('the ring: the oldest at the top, clockwise; the look picks the nearest place past the dead middle', () => {
  expect(ringAngle(0, 4)).toBe(0);
  expect(ringAngle(1, 4)).toBeCloseTo(Math.PI / 2);
  expect(ringPick(4, 0, -40)).toBe(0); // up
  expect(ringPick(4, 40, 0)).toBe(1); // right
  expect(ringPick(4, 0, 40)).toBe(2); // down
  expect(ringPick(4, -40, 0)).toBe(3); // left
  expect(ringPick(4, -40, -41)).toBe(0); // up-left, nearer up
  expect(ringPick(4, 0, -(RING_DEAD - 1))).toBeNull();
  expect(ringPick(0, 0, -40)).toBeNull();
  expect(ringPick(1, 30, 30)).toBe(0);
  expect(ringPick(12, -1, -40)).toBe(0); // just left of up wraps to the top
});

test('steer sums the look and holds it within reach of the middle', () => {
  const at = { x: 0, y: 0 };
  steer(at, 30, 0);
  steer(at, 0, -10);
  expect(at).toEqual({ x: 30, y: -10 });
  steer(at, 1000, 0);
  expect(Math.hypot(at.x, at.y)).toBeCloseTo(RING_HOLD);
  steer(at, -2 * RING_HOLD, 0);
  expect(ringPick(4, at.x, at.y)).toBe(3); // a turn back picks the other side at once
});
