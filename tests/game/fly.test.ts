import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID, cellIdx } from '../../src/core/grid';
import { FLY, flyCamera, stepFly, takeOff, type FlyInput } from '../../src/game/fly';
import { newPlayer } from '../../src/game/player';

const input = (o: Partial<FlyInput> = {}): FlyInput => ({ forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, ...o });
const start = () => {
  const p = newPlayer(cellIdx(MID, MID));
  return { p, fly: takeOff(p, CONFIG.PLAYER.eye) };
};

describe('the dev flight', () => {
  test('takes off at the eye, standing', () => {
    const p = newPlayer(cellIdx(MID, MID));
    p.crouched = true;
    expect(takeOff(p, 1.2)).toEqual({ y: 1.2 });
    expect(p.crouched).toBe(false);
  });

  test('W flies level north at FLY.speed, Shift times FLY.boost', () => {
    const { p, fly } = start();
    stepFly(p, fly, input({ forward: 1 }), 1);
    expect(p.z).toBeCloseTo(-FLY.speed);
    expect(p.x).toBeCloseTo(0);
    expect(fly.y).toBeCloseTo(CONFIG.PLAYER.eye);
    stepFly(p, fly, input({ forward: 1, sprint: true }), 1);
    expect(p.z).toBeCloseTo(-FLY.speed * (1 + FLY.boost));
  });

  test('W flies where the eye looks: looking down, it dives', () => {
    const { p, fly } = start();
    fly.y = 100;
    p.pitch = -Math.PI / 2 + 0.1;
    stepFly(p, fly, input({ forward: 1 }), 1);
    expect(fly.y).toBeLessThan(100 - FLY.speed * 0.9);
  });

  test('Space rises and C sinks, between the floor and the ceiling', () => {
    const { p, fly } = start();
    stepFly(p, fly, input({ rise: true }), 2);
    expect(fly.y).toBeCloseTo(CONFIG.PLAYER.eye + 2 * FLY.speed);
    stepFly(p, fly, input({ sink: true }), 100);
    expect(fly.y).toBe(FLY.floor);
    stepFly(p, fly, input({ rise: true, sprint: true }), 100);
    expect(fly.y).toBe(FLY.ceiling);
  });

  test('diagonals are not faster, and nothing tires or makes noise', () => {
    const { p, fly } = start();
    p.stamina = 0.2;
    p.noisy = true;
    stepFly(p, fly, input({ forward: 1, strafe: 1, rise: true, sprint: true }), 1);
    expect(Math.hypot(p.x, p.z, fly.y - CONFIG.PLAYER.eye)).toBeCloseTo(FLY.speed * FLY.boost);
    expect(p.stamina).toBe(1);
    expect(p.noisy).toBe(false);
  });

  test('the look goes nearly straight down, and the camera looks the same way', () => {
    const { p, fly } = start();
    stepFly(p, fly, input({ lookDY: 1e6 }), 0.016);
    expect(p.pitch).toBe(-FLY.maxPitch);
    const cam = flyCamera(p, fly, { x: 0, y: 0, z: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 0 });
    expect(cam.y).toBe(fly.y);
    expect(cam.lookY - cam.y).toBeCloseTo(Math.sin(-FLY.maxPitch));
    expect(cam.lookZ - cam.z).toBeCloseTo(-Math.cos(FLY.maxPitch));
  });

  test('never flies off past the margin round the maze', () => {
    const { p, fly } = start();
    stepFly(p, fly, input({ strafe: 1, sprint: true }), 1000);
    expect(p.x).toBe((CONFIG.GRID * CONFIG.CELL) / 2 + FLY.margin);
  });
});
