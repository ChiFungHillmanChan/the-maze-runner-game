import { expect, test } from 'vitest';
import { FRAME_FIT_MS, frameMs } from '../../../src/render/gfx/auto';
import { presetVerdict } from '../../../src/render/gfx/probe';

test('a preset stopped early by one huge hitch never gets a time under the limit', () => {
  const samples = [...Array<number>(9).fill(16.7), 220]; // mean 37 ms: over twice the limit
  expect(frameMs(samples)).toBeLessThan(FRAME_FIT_MS); // the trim alone would call it fitting
  expect(presetVerdict(samples, true)).toBeGreaterThan(FRAME_FIT_MS);
});

test('a preset that ran its frames is judged by the trimmed mean', () => {
  const samples = [...Array<number>(59).fill(16.7), 220];
  expect(presetVerdict(samples, false)).toBe(frameMs(samples));
  expect(presetVerdict(samples, false)).toBeLessThan(FRAME_FIT_MS);
});

test('no samples never fit', () => {
  expect(presetVerdict([], true)).toBe(Infinity);
  expect(presetVerdict([], false)).toBe(Infinity);
});
