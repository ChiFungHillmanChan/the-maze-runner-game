import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { SPOT_SCREAM, debugScream, screamPlan, spotScreams } from '../../src/game/scream';
import { SPOT_REMAP } from '../../src/render/husk/pure/motionDriver';

/** Where the player hears the scream from. */
const EAR = { x: 0, z: 0 };

/** A rand that returns `values` in turn, round and round. */
const cycling = (values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

test('one cue per Husk, staggered and varied', () => {
  const spots = [{ x: 10, z: -6 }, { x: -22, z: 4 }, { x: 2, z: 38 }];
  const cues = screamPlan(spots, cycling([0, 0.5, 0.999]), EAR);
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
  const order = screamPlan([{ x: 0, z: 0 }], cycling([0.2, 0.4, 0.6]), EAR)[0];
  expect(order.delay).toBeCloseTo(0.3);
  expect(order.pitch).toBeCloseTo(0.96);
  expect(order.length).toBeCloseTo(1.68);
  const lowest = screamPlan([{ x: 1, z: 2 }], () => 0, EAR)[0];
  expect(lowest).toEqual({ pos: { x: 1, z: 2 }, delay: 0, pitch: 0.8, length: 1.2 });
});

test('no Husks, no screams', () => {
  expect(screamPlan([], Math.random, EAR)).toEqual([]);
});

test('only the nearest maxVoices scream', () => {
  expect(CONFIG.SCREAM.maxVoices).toBe(8);
  const ear = { x: 3, z: -2 };
  // 20 spots on a line east of the listener, out of order: spot i stands rank(i) * 4 m away, 1 m north of the line.
  const rank = (i: number) => (i * 7) % 20;
  const spots = Array.from({ length: 20 }, (_, i) => ({ x: ear.x + 4 * rank(i), z: ear.z - 1 }));
  const cues = screamPlan(spots, Math.random, ear);
  expect(cues).toHaveLength(8);
  expect(cues.map((c) => c.pos)).toEqual(spots.filter((_, i) => rank(i) < 8)); // the 8 nearest, in their own order
  expect(screamPlan(spots.slice(0, 8), Math.random, ear)).toHaveLength(8);
  expect(screamPlan(spots.slice(0, 5), Math.random, ear)).toHaveLength(5);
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

test('a Husk that spots the player: one scream where it stands, at once on its rear, a little higher and shorter than nightfall\'s', () => {
  const spots = [{ x: 4, z: -3 }, { x: -9, z: 12 }];
  const cues = spotScreams(spots, cycling([0, 0.5, 0.999]), EAR);
  expect(cues.map((c) => c.pos)).toEqual(spots);
  expect(cues[0]).toEqual({ pos: { x: 4, z: -3 }, delay: SPOT_SCREAM.delay, pitch: SPOT_SCREAM.pitch - SPOT_SCREAM.pitchSpread, length: SPOT_SCREAM.length });
  expect(cues[1].pitch).toBeCloseTo(SPOT_SCREAM.pitch, 12);
  // It starts as the figure rears in its spot (the remap's third knot), and it is over within its hold and the chase's first stride.
  expect(SPOT_SCREAM.delay).toBe(SPOT_REMAP[2][0]);
  expect(SPOT_SCREAM.delay + SPOT_SCREAM.length).toBeLessThan(CONFIG.HUSK.spotHold + 0.5);
  expect(SPOT_SCREAM.pitch).toBeGreaterThan(1);
  expect(SPOT_SCREAM.length).toBeLessThan(CONFIG.SCREAM.minLength + 0.2);
  expect(spotScreams([], Math.random, EAR)).toEqual([]);
  // A crowd of them: only the nearest maxVoices, as at nightfall.
  const crowd = Array.from({ length: CONFIG.SCREAM.maxVoices + 3 }, (_, i) => ({ x: i * 5, z: 0 }));
  expect(spotScreams(crowd, Math.random, EAR).map((c) => c.pos)).toEqual(crowd.slice(0, CONFIG.SCREAM.maxVoices));
});
