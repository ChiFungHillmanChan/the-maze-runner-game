import { expect, test } from 'vitest';
import { pixelRatioForBudget } from '../../../src/render/gfx/budget';

test('the user\'s Dell at full screen on High draws at about 0.79', () =>
  expect(pixelRatioForBudget(3360, 1890, 2, 4.0, 1)).toBeCloseTo(0.794, 3));
test('1080p on High: under the screen ratio, so the budget decides', () =>
  expect(pixelRatioForBudget(1920, 1080, 2, 4.0, 1)).toBeCloseTo(1.389, 3));
test('a small window never draws above the screen\'s own ratio', () =>
  expect(pixelRatioForBudget(800, 600, 2, 8.0, 1)).toBe(2));
test('dynamic resolution scales the result', () =>
  expect(pixelRatioForBudget(1920, 1080, 1, 4.0, 0.7)).toBeCloseTo(0.7, 5));
test('never below 0.5 however big the window', () =>
  expect(pixelRatioForBudget(7680, 4320, 2, 1.0, 1)).toBe(0.5));
test('Review Focus 2: a zero-size container (mid-resize) never divides by zero', () =>
  expect(Number.isFinite(pixelRatioForBudget(0, 0, 2, 4.0, 1))).toBe(true));
