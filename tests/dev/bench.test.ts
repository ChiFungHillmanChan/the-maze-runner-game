import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { EDGE_COUNT, MID, N, cellIdx, edgeBetween } from '../../src/core/grid';
import { isPhone } from '../../src/render/gfx/settings';
import { pageBody, source } from './mainPages';
import { asPlayed, benchDevice, benchPreset, benchRequested, callsOf, corridorYaw, longTasksIn, startSettled, summarise, yawToward } from '../../src/dev/bench';

/** The end time of each interval, from the first starting at 0. */
const stamps = (intervals: readonly number[]): number[] => {
  let t = 0;
  return intervals.map((i) => (t += i));
};
const steady = (ms: number, count: number): number[] => Array.from({ length: count }, () => ms);

test('summarise: a steady run with one slow frame', () => {
  expect(summarise('x', [10, 10, 10, 10, 10, 10, 10, 10, 10, 50])).toEqual({ name: 'x', frames: 10, avgMs: 14, p95Ms: 50, worstMs: 50 });
});

test('summarise: p95 is the nearest rank, and no frames is zeros', () => {
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
  expect(summarise('x', hundred).p95Ms).toBe(95);
  expect(summarise('x', [])).toEqual({ name: 'x', frames: 0, avgMs: 0, p95Ms: 0, worstMs: 0 });
});

test('summarise: leaves the intervals as they were, and rounds to hundredths', () => {
  const given = [20, 10, 10];
  expect(summarise('x', given).avgMs).toBe(13.33);
  expect(given).toEqual([20, 10, 10]);
});

test('callsOf: the draw calls per frame of a scene, their mean to a tenth and the most; none is zeros (R3-2)', () => {
  expect(callsOf([120, 130, 125, 190])).toEqual({ avg: 141.3, max: 190 });
  expect(callsOf([])).toEqual({ avg: 0, max: 0 });
});

test('startSettled: smooth from the first frame is settled at 0', () => {
  const iv = steady(16, 80);
  expect(startSettled(iv, stamps(iv))).toBe(0);
});

test('startSettled: the first full second after the last slow frame', () => {
  const iv = [400, 16, 120, ...steady(16, 80)];
  const ts = stamps(iv);
  // the 120 ms frame ends at 400 + 16 + 120 = 536: the second after it is the first with no slow frame in it
  expect(startSettled(iv, ts)).toBe(536);
});

test('startSettled: a slow frame past the first second does not matter once a full second came before it', () => {
  const iv = [...steady(16, 70), 300, ...steady(16, 80)];
  expect(startSettled(iv, stamps(iv))).toBe(0);
});

test('startSettled: a frame of exactly 50 ms is slow; 49.9 is not', () => {
  const slow = [50, ...steady(16, 80)];
  expect(startSettled(slow, stamps(slow))).toBe(50);
  const ok = [49.9, ...steady(16, 80)];
  expect(startSettled(ok, stamps(ok))).toBe(0);
});

test('startSettled: null while a full second has not been seen yet', () => {
  const iv = [300, ...steady(16, 30)]; // 780 ms in all
  expect(startSettled(iv, stamps(iv))).toBeNull();
  expect(startSettled([], [])).toBeNull();
});

test('startSettled: null when slow frames never stop', () => {
  const iv = Array.from({ length: 60 }, (_, i) => (i % 2 ? 16 : 90));
  expect(startSettled(iv, stamps(iv))).toBeNull();
});

test('longTasksIn counts the tasks that ran inside the window, one straddling its start too', () => {
  const entries = [
    { startTime: 100, duration: 80 },
    { startTime: 450, duration: 100 }, // began before the window, ran into it
    { startTime: 1000, duration: 60 },
    { startTime: 1500, duration: 250 },
    { startTime: 3000, duration: 70 },
  ];
  expect(longTasksIn(entries, 500, 2000)).toEqual({ count: 3, totalMs: 410 });
  expect(longTasksIn(entries, 5000, 6000)).toEqual({ count: 0, totalMs: 0 });
  expect(longTasksIn(entries, 0, 0)).toEqual({ count: 0, totalMs: 0 });
  expect(longTasksIn(entries, 180, 450)).toEqual({ count: 0, totalMs: 0 }); // ended at 180; the next began at 450
});

test('benchDevice: a desktop, whatever a headless browser says of its screen', () => {
  expect(benchDevice(1117, 945)).toEqual({ touch: false, shortSide: 1117 });
  const headless = benchDevice(300, 945); // the screen is tiny, the window is not
  expect(headless.touch).toBe(false);
  expect(headless.shortSide).toBe(945);
  const small = benchDevice(300, 400); // even a small window is never a phone
  expect(small.shortSide).toBeGreaterThanOrEqual(CONFIG.QUALITY.tabletShortSide);
  expect(isPhone(small)).toBe(false);
});

test('yawToward: 0 faces north (-z) and it grows clockwise from above', () => {
  expect(yawToward(0, 0, 0, -5)).toBeCloseTo(0);
  expect(yawToward(0, 0, 5, 0)).toBeCloseTo(Math.PI / 2);
  expect(yawToward(0, 0, 0, 5)).toBeCloseTo(Math.PI);
  expect(yawToward(0, 0, -5, 0)).toBeCloseTo(-Math.PI / 2);
});

test('corridorYaw looks down the longest open run of the cell', () => {
  const walls = new Uint8Array(EDGE_COUNT).fill(1);
  const open = (a: number, b: number): void => {
    walls[edgeBetween(a, b)] = 0;
  };
  const cell = cellIdx(MID, CONFIG.YARD_MIN - 1);
  // east: three cells; west: one; north: two
  for (let i = 0; i < 3; i++) open(cell + i, cell + i + 1);
  open(cell, cell - 1);
  open(cell, cell - N);
  open(cell - N, cell - 2 * N);
  expect(corridorYaw(walls, cell)).toBeCloseTo(Math.PI / 2);
  // now north runs four cells, longer than east
  open(cell - 2 * N, cell - 3 * N);
  open(cell - 3 * N, cell - 4 * N);
  expect(corridorYaw(walls, cell)).toBeCloseTo(0);
});

test('corridorYaw never looks the way it is told not to (dev/shots: back through the gate into the Yard)', () => {
  const walls = new Uint8Array(EDGE_COUNT).fill(1);
  const cell = cellIdx(MID, CONFIG.YARD_MIN - 1);
  // south: five cells; east: two
  for (let i = 0; i < 5; i++) walls[edgeBetween(cell + i * N, cell + (i + 1) * N)] = 0;
  for (let i = 0; i < 2; i++) walls[edgeBetween(cell + i, cell + i + 1)] = 0;
  expect(corridorYaw(walls, cell)).toBeCloseTo(Math.PI);
  expect(corridorYaw(walls, cell, 'S')).toBeCloseTo(Math.PI / 2);
});

test('corridorYaw faces north in a cell walled in on every side', () => {
  expect(corridorYaw(new Uint8Array(EDGE_COUNT).fill(1), cellIdx(MID, CONFIG.YARD_MIN - 1))).toBe(0);
});

test('benchPreset: bench=1 with a preset, high without one, null otherwise', () => {
  expect(benchPreset('?bench=1&preset=low')).toBe('low');
  expect(benchPreset('?preset=ultra&bench=1')).toBe('ultra');
  expect(benchPreset('?bench=1')).toBe('high');
  expect(benchPreset('?bench=1&preset=auto')).toBeNull();
  expect(benchPreset('?preset=low')).toBeNull();
  expect(benchPreset('')).toBeNull();
});

test('one ?bench= parser', () => {
  expect(benchRequested('?bench=1&preset=low')).toBe(true);
  expect(benchRequested('?bench=%31')).toBe(true);
  expect(benchRequested('?bench=10')).toBe(false);
  expect(benchRequested('?drill=lose-context')).toBe(false);
  expect(benchPreset('?bench=%31&preset=low')).toBe('low'); // benchPreset reads it the same way
});

test('R3-16: asPlayed turns the shader-error check off, and the bench page does it before the run is built; dev play keeps it', () => {
  const renderer = { debug: { checkShaderErrors: true } };
  asPlayed(renderer);
  expect(renderer.debug.checkShaderErrors).toBe(false);
  const body = pageBody('runBenchPage');
  expect(body.indexOf('bench.asPlayed(renderer)')).toBeGreaterThan(-1);
  expect(body.indexOf('bench.asPlayed(renderer)')).toBeLessThan(body.indexOf('startRun('));
  expect(source('main.ts').match(/asPlayed\(/g)).toHaveLength(2); // the bench and shots pages only
  expect(source('render/scene.ts')).toContain('renderer.debug.checkShaderErrors = import.meta.env.DEV;');
});
