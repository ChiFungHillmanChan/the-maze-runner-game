import { expect, test } from 'vitest';
import { WIND_GLSL, gustAt, windAt } from '../../../src/render/gfx/wind';

// The wind's GLSL and its JS twin: the mockup's gust (mockup-world.html, windGrass), which swells and slackens but never
// turns the wind round.

test('the GLSL says what its JS twin does, line for line: the mockup\'s gust, sin · 0.5 + 0.5', () => {
  expect(WIND_GLSL).toContain('float gust = sin(uTime * 0.6 + p.x * 0.05 + p.z * 0.03) * 0.5 + 0.5;');
  expect(WIND_GLSL).toContain('(sin(uTime * 1.7 + p.x * 0.23 + p.z * 0.15) * 0.6 + sin(uTime * 3.3 + p.x * 0.9 - p.z * 0.7) * 0.25 + 0.35) * (0.5 + gust)');
  expect(gustAt(0, 0, 0)).toBeCloseTo(0.5, 12);
  expect(windAt(0, 0, 0)).toBeCloseTo(0.35 * 1, 12);
  expect(windAt(3, -2, 1.25)).toBeCloseTo(
    (Math.sin(1.25 * 1.7 + 3 * 0.23 - 2 * 0.15) * 0.6 + Math.sin(1.25 * 3.3 + 3 * 0.9 + 2 * 0.7) * 0.25 + 0.35)
      * (0.5 + Math.sin(1.25 * 0.6 + 3 * 0.05 - 2 * 0.03) * 0.5 + 0.5),
    12,
  );
});

test('the gust swells and slackens between a half and one and a half, so the wind never turns round', () => {
  let least = Infinity, most = -Infinity;
  for (let x = -80; x <= 80; x += 7.3) for (let z = -80; z <= 80; z += 9.1) for (let t = 0; t < 40; t += 0.37) {
    const g = 0.5 + gustAt(x, z, t);
    least = Math.min(least, g);
    most = Math.max(most, g);
  }
  expect(least).toBeGreaterThanOrEqual(0.5 - 1e-9);
  expect(most).toBeLessThanOrEqual(1.5 + 1e-9);
  expect(most - least).toBeGreaterThan(0.95); // it does swell and slacken
  // Over any few seconds (a flutter's swing, 2π / 1.7 s) the lean is downwind, toward +x: the flutter swings past upright
  // for a moment, as the mockup's does, but the gust never carries the whole of it the other way.
  const swing = (2 * Math.PI) / 1.7;
  for (const [x, z] of [[0, 0], [12, -30], [-55, 41]]) for (let t0 = 0; t0 < 2 * (2 * Math.PI) / 0.6; t0 += 0.25) {
    let sum = 0;
    const n = 200;
    for (let k = 0; k < n; k++) sum += windAt(x, z, t0 + (swing * k) / n);
    expect(sum / n, `at ${x}, ${z} from ${t0.toFixed(2)} s`).toBeGreaterThan(0.1);
  }
});
