import { expect, test } from 'vitest';
import { finishPlan } from '../../../src/render/gfx/finishPlan';
import { presetValues, type Preset } from '../../../src/render/gfx/settings';

const of = (p: Preset) => presetValues(p, { touch: false, shortSide: 1080 });

test('Low draws straight to the screen', () =>
  expect(finishPlan(of('low'), of('low'), true)).toEqual({ route: 'direct', samples: 0, ao: false, glow: false, float: false }));

test('Medium: glow, no smoothing. High: everything', () => {
  expect(finishPlan(of('medium'), of('medium'), true)).toEqual({ route: 'passes', samples: 0, ao: false, glow: true, float: true });
  expect(finishPlan(of('high'), of('high'), true)).toEqual({ route: 'passes', samples: 4, ao: true, glow: true, float: true });
});

test('a step turns passes off and never changes the route', () => {
  const h = of('high');
  expect(finishPlan({ ...h, ao: false, glow: false }, h, true)).toEqual({ route: 'passes', samples: 4, ao: false, glow: false, float: true });
});

test('Smoothing alone still takes the scene target', () => {
  const v = { ...of('low'), smoothing: true };
  expect(finishPlan(v, v, true)).toEqual({ route: 'passes', samples: 4, ao: false, glow: false, float: true });
});

test('R4-A2: no half-float targets: every preset draws straight to the screen, Smoothing too (an 8-bit linear target clips before ACES)', () => {
  const direct = { route: 'direct', samples: 0, ao: false, glow: false, float: false };
  for (const p of ['low', 'medium', 'high', 'ultra'] as const) expect(finishPlan(of(p), of(p), false)).toEqual(direct);
  const smooth = { ...of('low'), smoothing: true };
  expect(finishPlan(smooth, smooth, false)).toEqual(direct);
});

test('the passes route is always half-float', () => {
  for (const p of ['medium', 'high', 'ultra'] as const) expect(finishPlan(of(p), of(p), true).float).toBe(true);
});
