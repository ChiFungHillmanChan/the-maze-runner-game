import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import type { Phase } from '../../../src/core/clock';
import { LOW_SUN, windowGlow } from '../../../src/render/base/pure/glow';
import { skyAt } from '../../../src/render/sky';

const at = (phase: Phase, t: number): number => windowGlow(skyAt({ day: 1, phase, t }));

test('windows are dark by day, lit through dusk, full at night', () => {
  expect(at('day', CONFIG.DAY / 2)).toBe(0);
  expect(at('day', 0)).toBeLessThan(2.5); // lit, not glowing
  expect(at('dusk', CONFIG.DUSK / 2)).toBeGreaterThan(8);
  expect(at('dusk', CONFIG.DUSK / 2)).toBeLessThanOrEqual(12);
  expect(at('night', CONFIG.NIGHT / 2)).toBeGreaterThan(11);
  expect(windowGlow({ night: 0, isMoon: false, sunDir: { x: 1, y: 0.1, z: 0 } })).toBe(9);
  expect(windowGlow({ night: 1, isMoon: true, sunDir: { x: 0, y: 0.9, z: 0 } })).toBe(12);
  expect(at('dusk', 20)).toBe(at('dusk', 20)); // a function of the sky alone
});

test("the low sun's band, and the glow as the sun sinks through it", () => {
  expect(LOW_SUN).toEqual([0.22, 0.34]);
  const glow = (y: number): number => windowGlow({ night: 0, isMoon: false, sunDir: { x: 0, y, z: 0 } });
  expect(glow(LOW_SUN[1])).toBe(0);
  expect(glow(LOW_SUN[0])).toBe(9);
  let last = -1;
  for (let y = LOW_SUN[1]; y >= LOW_SUN[0]; y -= 0.01) {
    expect(glow(y)).toBeGreaterThanOrEqual(last); // never dims as the sun goes down
    last = glow(y);
  }
  // A moonlit sky is dark whatever the moon's height; night's share raises the glow from 9 to 12.
  expect(windowGlow({ night: 0.5, isMoon: true, sunDir: { x: 0, y: 1, z: 0 } })).toBe(10.5);
  expect(windowGlow({ night: 0.5, isMoon: false, sunDir: { x: 0, y: 1, z: 0 } })).toBe(0.5 * 10.5);
});

test("every moment of every phase: never below 0, never above 12, and 0 through the day's middle", () => {
  for (const phase of ['dawn', 'day', 'dusk', 'night'] as const) {
    const length = { dawn: CONFIG.DAWN, day: CONFIG.DAY, dusk: CONFIG.DUSK, night: CONFIG.NIGHT }[phase];
    for (let i = 0; i <= 40; i++) {
      const g = at(phase, (length * i) / 40);
      expect(g, `${phase} ${i}`).toBeGreaterThanOrEqual(0);
      expect(g, `${phase} ${i}`).toBeLessThanOrEqual(12);
      if (phase === 'day' && i >= 4 && i <= 36) expect(g, `${phase} ${i}`).toBe(0);
    }
  }
});
