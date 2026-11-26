import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { viewFar } from '../../src/render/scene';
import { skyAt } from '../../src/render/sky';

describe('the camera\'s far plane follows the fog', () => {
  test('130 m by day as before, and about 10 m past the 25 m night fog', () => {
    expect(viewFar(CONFIG.FOG_DAY)).toBeCloseTo(130);
    expect(viewFar(CONFIG.FOG_NIGHT)).toBeCloseTo(CONFIG.FOG_NIGHT + 10);
  });

  test('at every moment it stands at least the margin past where the fog hides everything, and grows with the fog', () => {
    const lengths: Record<Phase, number> = { day: CONFIG.DAY, dusk: CONFIG.DUSK, night: CONFIG.NIGHT, dawn: CONFIG.DAWN };
    for (const phase of ['dawn', 'day', 'dusk', 'night'] as const) {
      for (let i = 0; i <= 40; i++) {
        const tp: TimePoint = { day: 3, phase, t: (lengths[phase] * i) / 40 };
        const fog = skyAt(tp).fogFar;
        expect(viewFar(fog)).toBeGreaterThanOrEqual(fog + CONFIG.FAR_PLANE.minMargin - 1e-9);
        expect(viewFar(fog)).toBeLessThanOrEqual(viewFar(CONFIG.FOG_DAY) + 1e-9);
      }
    }
    for (let f = CONFIG.FOG_NIGHT; f < CONFIG.FOG_DAY; f += 5) expect(viewFar(f + 5)).toBeGreaterThan(viewFar(f));
  });
});
