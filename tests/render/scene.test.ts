import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { skyView, viewFar } from '../../src/render/scene';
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

describe('no seam where the far plane cuts (R17)', () => {
  const DAY_FAR = viewFar(CONFIG.FOG_DAY);

  test('no seam at dusk or dawn: whenever the far plane is shorter than the day\'s, the background is the fog colour', () => {
    let shortened = 0, blended = 0;
    for (const [phase, length] of [['dusk', CONFIG.DUSK], ['dawn', CONFIG.DAWN]] as const) {
      for (let t = 0; t <= length + 1e-9; t += 0.25) {
        const sky = skyAt({ day: 1, phase, t });
        const view = skyView(sky);
        // Nothing the fog leaves visible is ever cut.
        expect(view.far).toBeGreaterThanOrEqual(sky.fogFar + CONFIG.FAR_PLANE.minMargin - 1e-9);
        expect(view.far).toBeLessThanOrEqual(DAY_FAR + 1e-9);
        if (view.far < DAY_FAR - 1e-9) {
          shortened++;
          expect(view.background).toBe(sky.fogColor);
        } else if (view.background !== sky.background) blended++;
      }
    }
    expect(shortened).toBeGreaterThan(100); // most of dusk and dawn draws short: the check is not empty
    expect(blended).toBeGreaterThan(0); // the background blends toward the fog before the plane comes in
  });

  test('the night still draws only fog + 10 m', () => {
    const sky = skyAt({ day: 1, phase: 'night', t: 50 });
    expect(sky.fogFar).toBe(CONFIG.FOG_NIGHT);
    expect(skyView(sky).far).toBeCloseTo(CONFIG.FOG_NIGHT + 10);
    expect(skyView(sky).background).toBe(sky.fogColor);
  });

  test('by day nothing changes', () => {
    expect(CONFIG.FAR_PLANE.blend).toBe(20);
    const sky = skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
    expect(skyView(sky)).toEqual({ far: DAY_FAR, background: sky.background });
    expect(DAY_FAR).toBeCloseTo(130);
  });
});
