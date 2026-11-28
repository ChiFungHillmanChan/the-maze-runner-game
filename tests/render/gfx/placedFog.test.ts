import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import type { TimePoint } from '../../../src/core/clock';
import { HAZE_LOW_FROM, HAZE_LOW_TO, placedFog } from '../../../src/render/gfx/placedFog';
import { PLACE_BLEND, corridorFog, placeShare, type Rgb } from '../../../src/render/maze/pure/shade';
import { skyAt, type Sky } from '../../../src/render/sky';

const AFTERNOON: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 };
const NOON: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY * 0.5 };
const DUSK: TimePoint = { day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 };
const NIGHT: TimePoint = { day: 1, phase: 'night', t: CONFIG.NIGHT / 2 };
const c = new THREE.Color();
const luma = (x: { r: number; g: number; b: number }): number => 0.2126 * x.r + 0.7152 * x.g + 0.0722 * x.b;
const lin = (hex: number): THREE.Color => new THREE.Color(hex);
/** A colour's channels in display levels (sRGB, 0..255): what a player sees step by. */
const levels = (x: THREE.Color): number[] => {
  const s = x.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  return [s.r * 255, s.g * 255, s.b * 255];
};
/** The largest channel difference between two colours, in display levels. */
const step = (a: THREE.Color, b: THREE.Color): number => {
  const la = levels(a), lb = levels(b);
  return Math.max(...la.map((v, i) => Math.abs(v - lb[i])));
};
/** Every moment with a low sun or a turn to or from the night: dusk, dawn and the morning's first minutes, each second or so. */
const lowSkies = (): Sky[] => {
  const out: Sky[] = [];
  for (let t = 0; t <= CONFIG.DUSK; t += 1) out.push(skyAt({ day: 1, phase: 'dusk', t }));
  for (let t = 0; t <= CONFIG.DAWN; t += 0.5) out.push(skyAt({ day: 1, phase: 'dawn', t }));
  for (let t = 0; t <= 90; t += 2) out.push(skyAt({ day: 2, phase: 'day', t }));
  for (const t of [0, 1, CONFIG.NIGHT - 1, CONFIG.NIGHT]) out.push(skyAt({ day: 1, phase: 'night', t }));
  return out;
};

describe('the placed fog: the Sky\'s fog in the Yard, the corridor\'s in the maze, blended over metres', () => {
  test('in the Yard the fog is the Sky\'s at every time; in the maze by day and by night too', () => {
    for (const tp of [AFTERNOON, DUSK, NIGHT]) expect(placedFog(skyAt(tp), 0, 0, c).getHex()).toBe(skyAt(tp).fogColor);
    for (const tp of [NOON, NIGHT]) expect(placedFog(skyAt(tp), 0, 200, c).getHex()).toBe(skyAt(tp).fogColor);
  });

  test('in the maze at dusk it is cooler than the Sky\'s and no darker than 0.55 of it', () => {
    const s = skyAt(DUSK), f = placedFog(s, 0, 200, c);
    expect(f.b).toBeGreaterThan(f.r);
    expect(luma(f)).toBeGreaterThanOrEqual(0.55 * luma(lin(s.fogColor)) - 1e-6);
  });

  test('it is the Sky\'s fog and corridorFog mixed by placeShare, in linear light', () => {
    const s = skyAt(DUSK), sky = lin(s.fogColor), corridor = corridorFog(s, [0, 0, 0]);
    for (const [x, z] of [[0, -72], [0, -76], [-79, 10], [40, 81], [316, 0], [0, 200]]) {
      const u = placeShare(x, z), f = placedFog(s, x, z, c);
      const want = [sky.r + (corridor[0] - sky.r) * u, sky.g + (corridor[1] - sky.g) * u, sky.b + (corridor[2] - sky.b) * u];
      expect([f.r, f.g, f.b].map((v, i) => Math.abs(v - want[i])).every((d) => d < 1e-12), `${x}, ${z}`).toBe(true);
    }
  });

  test('it turns smoothly through the gate: no step over 12 m bigger than a twelfth of the whole', () => {
    expect(PLACE_BLEND).toBe(12);
    const s = skyAt(DUSK), yard = placedFog(s, 0, 0, new THREE.Color()), deep = placedFog(s, 0, -200, new THREE.Color());
    const whole = [Math.abs(deep.r - yard.r), Math.abs(deep.g - yard.g), Math.abs(deep.b - yard.b)];
    expect(Math.max(...whole)).toBeGreaterThan(0.05); // there is a change to make: the test is not of a constant
    const last = placedFog(s, 0, -60, new THREE.Color());
    for (let z = -61; z >= -95; z -= 1) {
      const f = placedFog(s, 0, z, c);
      const d = [Math.abs(f.r - last.r), Math.abs(f.g - last.g), Math.abs(f.b - last.b)];
      for (let i = 0; i < 3; i++) expect(d[i], `${z} m`).toBeLessThanOrEqual(whole[i] / 12 + 1e-12);
      last.copy(f);
    }
  });

  test('SR-1(a): two positions 0.1 m apart differ by less than a just-visible step (one display level), at every low sun', () => {
    const a = new THREE.Color(), b = new THREE.Color();
    let most = 0;
    for (const s of lowSkies()) {
      // through the north gate and on to the outer wall, through a corner of the Yard, and along the Yard's east edge
      for (let m = 55; m <= 330; m += 0.1) {
        most = Math.max(most, step(placedFog(s, 0, -m, a), placedFog(s, 0, -(m + 0.1), b)));
        most = Math.max(most, step(placedFog(s, m, m, a), placedFog(s, m + 0.1, m + 0.1, b)));
      }
      for (let z = -90; z <= 90; z += 0.1) most = Math.max(most, step(placedFog(s, 76, z, a), placedFog(s, 76, z + 0.1, b)));
    }
    expect(most).toBeGreaterThan(0); // it does change along the way
    expect(most).toBeLessThan(1);
  });

  test('ledger 43: the dusk\'s end and the night\'s start at one place give one colour, though isMoon flips there; so do the night\'s end and the dawn', () => {
    const a = new THREE.Color(), b = new THREE.Color();
    for (const [x, z] of [[0, 0], [0, -76], [0, 200], [150, -150]]) {
      const end = skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK }), start = skyAt({ day: 1, phase: 'night', t: 0 });
      expect(end.isMoon).not.toBe(start.isMoon);
      expect(step(placedFog(end, x, z, a), placedFog(start, x, z, b)), `dusk to night at ${x}, ${z}`).toBeLessThan(1);
      const late = skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT }), dawn = skyAt({ day: 1, phase: 'dawn', t: 0 });
      expect(step(placedFog(late, x, z, a), placedFog(dawn, x, z, b)), `night to dawn at ${x}, ${z}`).toBeLessThan(1);
    }
  });

  test('it writes the colour given and returns it, and makes nothing: the corridor\'s colour goes through an array made once', () => {
    const out = new THREE.Color();
    expect(placedFog(skyAt(DUSK), 0, 200, out)).toBe(out);
    const src = readFileSync('src/render/gfx/placedFog.ts', 'utf8');
    const at = src.indexOf('export function placedFog(');
    const body = src.slice(at, src.indexOf('\n}', at) + 2);
    expect(body).not.toMatch(/new |=>|[=(,]\s*\[|[=(,]\s*\{/); // no object, array literal or closure on the way
    const scratch: Rgb = [0, 0, 0];
    expect(corridorFog(skyAt(DUSK), scratch)).toBe(scratch); // corridorFog writes its out: nothing made per call
  });

  test('the dome\'s low haze reaches up to about 30°, as high as a wall\'s top stands at the far plane: 24° to 34°', () => {
    expect(HAZE_LOW_FROM).toBeCloseTo(Math.sin((24 * Math.PI) / 180), 15);
    expect(HAZE_LOW_TO).toBeCloseTo(Math.sin((34 * Math.PI) / 180), 15);
  });
});
