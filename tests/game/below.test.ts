import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { BELOW_LIGHT, lanternShown, liftDeckY, lightPoint, stepBoxes } from '../../src/game/below';
import type { BoxSource } from '../../src/game/collision';
import { skyView } from '../../src/render/scene';
import { skyAt } from '../../src/render/sky';
import { burrowBoxes, burrowStart, heartSpot, upSpot } from '../../src/story/burrow';
import { GARDEN_SPOT } from '../../src/story/deep';
import { LIFT, LIFT_SPOT } from '../../src/story/lift';

// Stage 10 Task 9: what the run changes while the player, or the eye, is below the roots (Review Focus 3 and 4).

const NOON: TimePoint = { day: 4, phase: 'day', t: 300 };

test('the visual step follows all four sides of the square curb, then meets the timber with no sudden change', () => {
  const { x, z } = LIFT_SPOT, edge = LIFT.hatch;
  for (const s of [-1, 1]) {
    expect(liftDeckY(x, z + s * edge)).toBe(0.45);
    expect(liftDeckY(x + s * edge, z)).toBe(0.45);
    expect(liftDeckY(x + s * edge, z + s * edge)).toBe(0.45);
  }
  expect(liftDeckY(x, z + edge + CONFIG.PLAYER.radius)).toBe(0);
  expect(liftDeckY(x, z + LIFT.car)).toBe(0.42);
  for (let offset = LIFT.car; offset < edge + CONFIG.PLAYER.radius; offset += 0.01) {
    expect(Math.abs(liftDeckY(x, z + offset) - liftDeckY(x, z + offset + 0.01))).toBeLessThan(0.02);
  }
  expect(liftDeckY(burrowStart().x, burrowStart().z)).toBe(0);
});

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

test("the lantern's light: the player's in play; held off while a scene films (BG-3), but lit for a scene's eye below, where the cave has no light of its own; never in the grey", () => {
  const above = { x: 0, z: 0 }, below = heartSpot();
  for (const on of [true, false]) {
    expect(lanternShown(on, null, false)).toBe(on); // play: as the player has it
    expect(lanternShown(on, null, true)).toBe(false); // the grey: no hands
    expect(lanternShown(on, above, false)).toBe(false); // a scene above (BG-3)
    expect(lanternShown(on, below, false)).toBe(true); // a scene below: Stand-In's bed, Recycle Bin's beds
    expect(lanternShown(on, burrowStart(), false)).toBe(true);
  }
});
