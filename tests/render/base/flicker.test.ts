import { expect, test } from 'vitest';
import { FLICKER_TERMS, fireFlicker } from '../../../src/render/base/pure/flicker';

test('the flicker is steady on average, lively, and the same for the same second', () => {
  let sum = 0, lo = 9, hi = 0;
  for (let t = 0; t < 60; t += 1 / 60) {
    const f = fireFlicker(t);
    sum += f;
    lo = Math.min(lo, f);
    hi = Math.max(hi, f);
  }
  expect(sum / 3600).toBeCloseTo(1, 1);
  expect(lo).toBeGreaterThan(0.78);
  expect(hi).toBeLessThan(1.22);
  expect(hi - lo).toBeGreaterThan(0.2);
  expect(fireFlicker(12.34)).toBe(fireFlicker(12.34));
});

test('it is four sines, at 2.3, 5.9, 11 and 17.3 Hz, and nothing else', () => {
  expect(FLICKER_TERMS.map((t) => t.hz)).toEqual([2.3, 5.9, 11, 17.3]);
  expect(FLICKER_TERMS.reduce((s, t) => s + t.amp, 0)).toBeLessThan(0.2); // within 0.8..1.2 for certain
  for (const t of [0, 0.37, 5, 100.123]) {
    const by = 1 + FLICKER_TERMS.reduce((s, k) => s + k.amp * Math.sin(2 * Math.PI * k.hz * t + k.phase), 0);
    expect(fireFlicker(t)).toBeCloseTo(by, 12);
  }
  // Each term is a pure sine: the fire does not freeze, jump or run away over an hour.
  for (const t of [3600, 3600.5, 86400]) {
    expect(fireFlicker(t)).toBeGreaterThan(0.78);
    expect(fireFlicker(t)).toBeLessThan(1.22);
  }
});

test('no chance in it: the module names no random and no clock', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../../src/render/base/pure/flicker.ts', import.meta.url), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  expect(code).not.toMatch(/Math\.random|performance\.now|Date\.now|from 'three'/);
});
