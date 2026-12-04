import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { TRUCK_HOME } from '../../src/core/truck';
import { createWorld } from '../../src/core/world';
import { liveBoxSource, type BoxSource, type WallBox } from '../../src/game/collision';
import {
  chaseCam, inTruck, nextSpeed, overlapsTruck, pushOutOfTruck, rectBoxPush, stepTruck, truckBoxes, yawRate, type TruckState,
} from '../../src/game/truckDrive';
import { VIEW_FOV } from '../../src/render/scene';

const E = 9;
const NONE: BoxSource = () => [];
const box = (minX: number, maxX: number, minZ: number, maxZ: number): WallBox => ({ minX, maxX, minZ, maxZ, line: 'x', moving: false });

describe('nextSpeed', () => {
  test.each([
    [0, 1, 1, 3], [6, 1, 1, 7], [7, 0.5, 1, 5],
    [5, 0, 1, 3], [1, 0, 1, 0],
    [5, -1, 0.5, 1], [0, -1, 0.5, -1.5], [0, -1, 1, -3],
    [-2, 1, 0.5, 0],
  ])('(%d, %d, %d) is %d', (speed, throttle, dt, want) => {
    expect(nextSpeed(speed, throttle, dt)).toBeCloseTo(want, E);
  });
});

describe('yawRate', () => {
  test('speed / wheelbase × tan(steer × 0.6)', () => {
    expect(yawRate(3.6, 1)).toBeCloseTo(Math.tan(0.6), E);
    expect(yawRate(-3.6, 1)).toBeCloseTo(-Math.tan(0.6), E);
    expect(yawRate(0, 1)).toBeCloseTo(0, E);
    expect(yawRate(7, -0.5)).toBeCloseTo(-(7 / 3.6) * Math.tan(0.3), E);
  });
});

describe('stepTruck', () => {
  test('straight, turning and reversing', () => {
    const a: TruckState = { x: 0, z: 0, yaw: 0, speed: 7 };
    expect(stepTruck(a, { throttle: 1, steer: 0 }, 1, NONE).bumped).toBe(false);
    expect(a.x).toBeCloseTo(0, E);
    expect(a.z).toBeCloseTo(-7, E);
    expect(a.speed).toBeCloseTo(7, E);

    const b: TruckState = { x: 0, z: 0, yaw: 0, speed: 7 };
    stepTruck(b, { throttle: 1, steer: 1 }, 0.1, NONE);
    expect(b.yaw).toBeCloseTo((7 / 3.6) * Math.tan(0.6) * 0.1, E);
    expect(b.x).toBeGreaterThan(0);
    expect(b.z).toBeLessThan(0);

    const c: TruckState = { x: 0, z: 0, yaw: 0, speed: -3 };
    stepTruck(c, { throttle: -1, steer: 0 }, 1, NONE);
    expect(c.z).toBeCloseTo(3, E);
  });

  test('a bump stops her with her nose on the wall', () => {
    const wall = box(-5, 5, -5.6, -5);
    const t: TruckState = { x: 0, z: 0, yaw: 0, speed: 7 };
    expect(stepTruck(t, { throttle: 1, steer: 0 }, 1, () => [wall]).bumped).toBe(true);
    expect(t.speed).toBe(0);
    expect(t.z).toBeCloseTo(-2, 6);
  });

  test('fuzz: 2,000 random steps in the base never leave her in a wall', () => {
    const src = liveBoxSource(createWorld(1), { day: 2, phase: 'day', t: 100 }, 1);
    const t: TruckState = { ...TRUCK_HOME, speed: 0 };
    expect(overlapsTruck(t, truckBoxes(t, src), 0.02)).toBe(false);
    let s = 1;
    const rnd = (): number => {
      s = (s * 16807) % 2147483647;
      return (s / 2147483647) * 2 - 1;
    };
    let input = { throttle: 0, steer: 0 };
    for (let i = 0; i < 2000; i++) {
      if (i % 30 === 0) input = { throttle: rnd(), steer: rnd() };
      stepTruck(t, input, 1 / 30, src);
      expect(Number.isFinite(t.x) && Number.isFinite(t.z)).toBe(true);
      expect(overlapsTruck(t, truckBoxes(t, src), 0.02)).toBe(false);
    }
  });
});

describe('rectBoxPush', () => {
  test('the smallest way out, or null', () => {
    const a = rectBoxPush({ x: 0, z: 0, yaw: 0 }, box(1, 2, -0.5, 0.5))!;
    expect(a.x).toBeCloseTo(-0.4, E);
    expect(a.z).toBeCloseTo(0, E);
    const b = rectBoxPush({ x: 0, z: 0, yaw: Math.PI / 2 }, box(2.5, 3.5, -0.2, 0.2))!;
    expect(b.x).toBeCloseTo(-0.5, E);
    expect(b.z).toBeCloseTo(0, E);
    expect(rectBoxPush({ x: 0, z: 0, yaw: 0 }, box(10, 11, 10, 11))).toBeNull();
  });
});

test('truckBoxes asks at nose, centre and tail, each box once', () => {
  const a = box(0, 1, 0, 1), b = box(5, 6, 5, 6);
  expect(truckBoxes({ x: 0, z: 0, yaw: 0 }, () => [a, b])).toEqual([a, b]);
});

test('pushOutOfTruck', () => {
  const p = { x: 0, z: 0, yaw: 0 };
  const a = pushOutOfTruck(p, 1.6, 0, 0.35);
  expect(a.x).toBeCloseTo(1.75, E);
  expect(a.z).toBeCloseTo(0, E);
  const b = pushOutOfTruck(p, 0, -3.2, 0.35);
  expect(b.x).toBeCloseTo(0, E);
  expect(b.z).toBeCloseTo(-3.35, E);
  expect(pushOutOfTruck(p, 3, 0, 0.35)).toEqual({ x: 3, z: 0 });
});

test('inTruck by halves', () => {
  expect(inTruck(TRUCK_HOME, -32, 40.8, 0.4, 'front')).toBe(true);
  expect(inTruck(TRUCK_HOME, -32, 40.8, 0.4, 'rear')).toBe(false);
  expect(inTruck(TRUCK_HOME, -32, 47.2, 0.4, 'rear')).toBe(true);
  expect(inTruck(TRUCK_HOME, -32, 47.2, 0.4, 'front')).toBe(false);
  expect(inTruck(TRUCK_HOME, -29, 44, 0.4, 'front')).toBe(false);
  expect(inTruck(TRUCK_HOME, -29, 44, 0.4, 'rear')).toBe(false);
});

describe('chaseCam', () => {
  const p = { x: 0, z: 0, yaw: 0 };
  test('behind her, raised, looking at her centre', () => {
    const c = chaseCam(p, 0, 0, NONE);
    const want = { x: 0, y: 1.6 + 7.5 * Math.sin(0.3), z: 7.5 * Math.cos(0.3), lookX: 0, lookY: 1.6, lookZ: 0 };
    for (const [k, v] of Object.entries(want)) expect(c[k as keyof typeof want]).toBeCloseTo(v, E);
    expect(c.fov).toBe(VIEW_FOV);
  });

  test('the elevation is clamped', () => {
    const low = chaseCam(p, 0, 0.5, NONE);
    expect(low.y).toBeCloseTo(1.6 + 7.5 * Math.sin(0.05), E);
    expect(low.z).toBeCloseTo(7.5 * Math.cos(0.05), E);
    const high = chaseCam(p, 0, -2, NONE);
    expect(high.y).toBeCloseTo(1.6 + 7.5 * Math.sin(1.2), E);
    expect(high.z).toBeCloseTo(7.5 * Math.cos(1.2), E);
  });

  test('a wall pulls it in', () => {
    const c = chaseCam(p, 0, 0, () => [box(-5, 5, 4, 4.6)]);
    expect(c.z).toBeCloseTo(3.7, E);
    expect(c.y).toBeCloseTo(1.6 + 3.7 * Math.tan(0.3), E);
  });
});

test('truckDrive loads no three: render is reached only by import type', () => {
  const src = readFileSync('src/game/truckDrive.ts', 'utf8');
  expect(src).not.toMatch(/from ['"]three['"]/);
  for (const line of src.split('\n').filter((l) => /from ['"]\.\.\/render\//.test(l))) expect(line).toMatch(/^import type /);
});
