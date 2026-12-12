import { expect, test } from 'vitest';
import { motionReplay } from '../../src/dev/motionReplay';

test('the reference run with a corner, hop, glancing slide and stop is repeatable at four frame rates', () => {
  const first = motionReplay(60, 'corner');
  expect(first).toEqual(motionReplay(60, 'corner'));
  expect(first.filter(f => f.launch)).toHaveLength(1);
  expect(first.filter(f => f.land)).toHaveLength(1);
  expect(first.some(f => f.nz !== 0 || f.nx !== 0)).toBe(true);
  expect(first.at(-1)!.speed).toBe(0);
  for (const hz of [30, 120, 144]) {
    const last = motionReplay(hz, 'corner').at(-1)!;
    expect(Math.hypot(last.x - first.at(-1)!.x, last.z - first.at(-1)!.z)).toBeLessThan(0.02);
    expect(Math.abs(last.stamina - first.at(-1)!.stamina)).toBeLessThan(0.005);
    expect(last.tick).toBe(first.at(-1)!.tick);
  }
});

test('the drill reproduces sprint hops, a blocked wall and a real seed’s complete slide', () => {
  const blocked = motionReplay(60, 'blocked').at(-1)!;
  expect(blocked.x).toBe(0);
  expect(blocked.z).toBe(0);
  expect(blocked.stamina).toBeGreaterThan(0.97);
  const hops = motionReplay(60, 'hops');
  expect(hops.at(-1)!.stamina).toBe(0);
  expect(hops.filter(f => f.land)).toHaveLength(5);
  const slide = motionReplay(60, 'slide');
  expect(slide[0].wallZ).toBeCloseTo(200, 4);
  expect(slide.at(-1)!.wallZ).toBe(204);
  expect(slide.at(-1)!.wave).toBe(-1);
  expect(slide.every(f => f.speed === 0 && !f.impact)).toBe(true);
});
