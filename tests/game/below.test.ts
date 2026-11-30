import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { BELOW_LIGHT, lightPoint, stepBoxes } from '../../src/game/below';
import type { BoxSource } from '../../src/game/collision';
import { skyView } from '../../src/render/scene';
import { skyAt } from '../../src/render/sky';
import { burrowBoxes, burrowStart, heartSpot, upSpot } from '../../src/story/burrow';
import { GARDEN_SPOT } from '../../src/story/deep';

// Stage 10 Task 9: what the run changes while the player, or the eye, is below the roots (Review Focus 3 and 4).

const NOON: TimePoint = { day: 4, phase: 'day', t: 300 };

test("the light below is the held night's, whatever the hour above; anywhere else it is the hour's own", () => {
  expect(BELOW_LIGHT).toEqual({ day: 1, phase: 'night', t: CONFIG.FINAL.holdAt });
  for (const eye of [burrowStart(), upSpot(), heartSpot()]) expect(lightPoint(eye, NOON)).toBe(BELOW_LIGHT);
  expect(lightPoint({ x: 0, z: 0 }, NOON)).toBe(NOON);
  expect(lightPoint(GARDEN_SPOT, NOON)).toBe(NOON); // ending 14's top view is off the grid too, but by day
  const dusk: TimePoint = { day: 2, phase: 'dusk', t: 10 };
  expect(lightPoint({ x: 0, z: 0 }, dusk)).toBe(dusk);
});

test('so the cave is never drawn to a day\'s distance: the fog and the far plane below are the night\'s short ones', () => {
  const below = skyView(skyAt(lightPoint(burrowStart(), NOON))), day = skyView(skyAt(NOON)), night = skyView(skyAt(BELOW_LIGHT));
  expect(below.far).toBe(night.far);
  expect(below.far).toBeLessThan(day.far);
  expect(skyAt(lightPoint(burrowStart(), NOON)).fogFar).toBeLessThan(skyAt(NOON).fogFar);
});

test("the player's collision is the burrow's below, and the maze's elsewhere", () => {
  const live: BoxSource = () => [];
  expect(stepBoxes(true, live)).toBe(burrowBoxes);
  expect(stepBoxes(false, live)).toBe(live);
});
