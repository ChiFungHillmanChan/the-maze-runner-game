import { expect, test } from 'vitest';
import { MotionCamera } from '../../src/game/motionCamera';

test('sprint widening is bounded, independent of refresh rate, suppressed in reduced motion', () => {
  for (const rate of [30, 60, 144]) {
    const lens = new MotionCamera();
    lens.step(0.1, 4, Infinity, false);
    expect(lens.widen).toBe(0);
    for (let i = 0; i < rate; i++) lens.step(1 / rate, 7, Infinity, false);
    expect(lens.widen).toBeCloseTo(3, 2);
    lens.lock(0.8);
    lens.step(1 / 60, 7, 0.04, false);
    expect(Math.abs(lens.lift)).toBeLessThan(0.06);
    expect(lens.lift).not.toBe(0);
    lens.step(1 / 60, 7, 0.05, true);
    expect([lens.lift, lens.widen]).toEqual([0, 0]);
  }
});
