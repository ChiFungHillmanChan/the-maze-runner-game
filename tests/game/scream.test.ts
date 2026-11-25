import { expect, test } from 'vitest';
import { debugScream, screamPlan } from '../../src/game/scream';

/** A rand that returns `values` in turn, round and round. */
const cycling = (values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

test('one cue per Husk, staggered and varied', () => {
  const spots = [{ x: 10, z: -6 }, { x: -22, z: 4 }, { x: 2, z: 38 }];
  const cues = screamPlan(spots, cycling([0, 0.5, 0.999]));
  expect(cues).toHaveLength(3);
  cues.forEach((c, i) => expect(c.pos).toEqual(spots[i]));
  for (const c of cues) {
    expect(c.delay).toBeGreaterThanOrEqual(0);
    expect(c.delay).toBeLessThanOrEqual(1.5);
    expect(c.pitch).toBeGreaterThanOrEqual(0.8);
    expect(c.pitch).toBeLessThanOrEqual(1.2);
    expect(c.length).toBeGreaterThanOrEqual(1.2);
    expect(c.length).toBeLessThanOrEqual(2);
  }
  // One rand per field, in the order delay, pitch, length: each cue draws 0, 0.5, 0.999.
  expect(cues[0].delay).toBe(0);
  expect(cues[0].pitch).toBeCloseTo(1);
  expect(cues[0].length).toBeCloseTo(1.2 + 0.8 * 0.999);
  const order = screamPlan([{ x: 0, z: 0 }], cycling([0.2, 0.4, 0.6]))[0];
  expect(order.delay).toBeCloseTo(0.3);
  expect(order.pitch).toBeCloseTo(0.96);
  expect(order.length).toBeCloseTo(1.68);
  const lowest = screamPlan([{ x: 1, z: 2 }], () => 0)[0];
  expect(lowest).toEqual({ pos: { x: 1, z: 2 }, delay: 0, pitch: 0.8, length: 1.2 });
});

test('no Husks, no screams', () => {
  expect(screamPlan([], Math.random)).toEqual([]);
});

test('debug K: one scream 6 m straight ahead, at once, at plain pitch and 1.6 s long', () => {
  const cases: [number, number, number][] = [[0, 0, -6], [Math.PI / 2, 6, 0], [Math.PI, 0, 6], [-Math.PI / 2, -6, 0]];
  for (const [yaw, dx, dz] of cases) {
    const c = debugScream({ x: 3, z: -4, yaw });
    expect(c.pos.x).toBeCloseTo(3 + dx);
    expect(c.pos.z).toBeCloseTo(-4 + dz);
    expect({ delay: c.delay, pitch: c.pitch, length: c.length }).toEqual({ delay: 0, pitch: 1, length: 1.6 });
  }
});
