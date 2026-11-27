import { describe, expect, test } from 'vitest';
import * as passes from '../../../src/render/gfx/finishPasses';
import { COMBINE_FRAGMENT, CONTRAST_PIVOT, FINISH_LOOK, FULL_LIGHT, GRADE_FRAGMENT, VIGNETTE_SUN, aoFor, contrastCurve, lightShare, vignetteFor } from '../../../src/render/gfx/finishPasses';

describe('the finishing passes', () => {
  test('the look is the mockup\'s (look C), the bloom threshold at 2.5 (R3-3); AO at half size with 8 + 8 samples (R3-14)', () => {
    expect(FINISH_LOOK.ao).toEqual({ radius: 0.7, distanceExponent: 1, thickness: 1, scale: 1, samples: 8, distanceFallOff: 1 });
    expect(FINISH_LOOK.denoise).toEqual({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 8 });
    expect([FINISH_LOOK.aoBlend, FINISH_LOOK.aoScale]).toEqual([1, 0.5]);
    expect(FINISH_LOOK.bloom).toEqual({ strength: 0.3, radius: 0.5, threshold: 2.5 });
    expect(FINISH_LOOK.grade).toMatchObject({ saturation: 1.12, contrast: 1.1, gain: [1.04, 1.0, 0.95] });
  });

  test('the combine pass guards NaN and huge values; the grade clamps before pow (§5.2)', () => {
    expect(COMBINE_FRAGMENT).toMatch(/isnan/);
    expect(COMBINE_FRAGMENT).toMatch(/min\(\s*c\.rgb\s*,\s*vec3\(\s*64\.0\s*\)\s*\)/);
    const pow = GRADE_FRAGMENT.indexOf('pow(');
    expect(pow).toBeGreaterThan(0);
    expect(GRADE_FRAGMENT.slice(0, pow)).toMatch(/max\([^;]*0\.0\s*\)/);
  });

  test('the combine pass leaves what glows alone: the AO fades out between luminance 3 and 8', () => {
    expect(COMBINE_FRAGMENT).toMatch(/smoothstep\(\s*3\.0\s*,\s*8\.0\s*,/);
  });

  test('R3-4: the contrast lifts only above the pivot, and is continuous there', () => {
    expect(CONTRAST_PIVOT).toBe(0.18);
    for (const c of [0, 0.001, 0.05, 0.1, 0.179, 0.18]) expect(contrastCurve(c, 1.1)).toBe(c); // the dark is left as it is
    for (const c of [0.2, 0.5, 1, 4]) expect(contrastCurve(c, 1.1)).toBeCloseTo(0.18 * Math.pow(c / 0.18, 1.1), 12);
    expect(contrastCurve(0.5, 1.1)).toBeGreaterThan(0.5); // above it, lifted
    const e = 1e-9;
    expect(Math.abs(contrastCurve(0.18 + e, 1.1) - contrastCurve(0.18 - e, 1.1))).toBeLessThan(1e-8);
    expect(contrastCurve(0.7, 1)).toBeCloseTo(0.7, 12); // contrast 1 is the identity everywhere
  });

  test('R3-4: GRADE_FRAGMENT branches on the pivot, as contrastCurve does', () => {
    expect(GRADE_FRAGMENT).toMatch(/PIVOT\s*=\s*0\.18/);
    expect(GRADE_FRAGMENT).toMatch(/greaterThan\(\s*col\s*,\s*vec3\(\s*PIVOT\s*\)\s*\)/);
    expect(GRADE_FRAGMENT).toMatch(/PIVOT\s*\*\s*pow\(\s*col\s*\/\s*PIVOT\s*,\s*vec3\(\s*contrast\s*\)\s*\)/);
  });

  test('R3-4: saturation keeps luma, a mix with the colour\'s own; the warm gain and the vignette are there', () => {
    expect(GRADE_FRAGMENT).toMatch(/mix\(\s*vec3\(\s*l\s*\)\s*,\s*col\s*,\s*saturation\s*\)/);
    expect(GRADE_FRAGMENT).toMatch(/\*\s*gain/);
    expect(GRADE_FRAGMENT).toMatch(/vignette/);
  });

  test('R3-17: the vignette follows the light share (1 − night) × dim, squared: whole by day, none by night or in the story\'s dark', () => {
    const whole = FINISH_LOOK.grade.vignette;
    const day = { night: 0, dim: 1, sun: 0.9 }; // noon's sun
    expect(whole).toBe(0.32);
    expect(vignetteFor(day)).toBe(whole); // by day, no scene
    expect(vignetteFor(FULL_LIGHT)).toBe(whole);
    expect(vignetteFor({ ...day, night: 1 })).toBe(0); // night
    expect(vignetteFor({ ...day, dim: 0 })).toBe(0); // a story scene at level 0
    expect(vignetteFor({ ...day, night: 0.5 })).toBeCloseTo(whole / 4, 12); // the square of the share: it fades faster than the light
    expect(vignetteFor({ ...day, dim: 0.5 })).toBeCloseTo(whole / 4, 12);
    expect(lightShare({ ...day, night: 0.5, dim: 0.5 })).toBeCloseTo(0.25, 12);
    expect([vignetteFor({ ...day, night: -1, dim: 2 }), vignetteFor({ ...day, night: 2 }), vignetteFor({ ...day, dim: -1 })]).toEqual([whole, 0, 0]); // clamped
    const byNight = [0, 0.2, 0.35, 0.5, 0.8, 1].map((night) => vignetteFor({ ...day, night }));
    expect(byNight).toEqual([...byNight].sort((a, b) => b - a)); // never more vignette in a darker sky
    const byDim = [0, 0.2, 0.5, 0.8, 1].map((dim) => vignetteFor({ ...day, dim }));
    expect(byDim).toEqual([...byDim].sort((a, b) => a - b));
    expect('VIGNETTE_LIGHT' in passes).toBe(false); // the lights' intensities are no longer read (Task 5 re-balances them)
  });

  test('R3-20: the vignette goes as the sun sinks below 18° up, and is none at 15° and under: dusk is gameplay', () => {
    const at = (deg: number): number => vignetteFor({ night: 0, dim: 1, sun: Math.sin((deg * Math.PI) / 180) });
    expect(VIGNETTE_SUN.none).toBeCloseTo(Math.sin((15 * Math.PI) / 180), 12);
    expect(VIGNETTE_SUN.whole).toBeCloseTo(Math.sin((18 * Math.PI) / 180), 12);
    expect([at(90), at(18), at(18.5)]).toEqual([0.32, 0.32, 0.32]);
    expect([at(15), at(14), at(0), at(-10)]).toEqual([0, 0, 0, 0]);
    const between = [15, 15.5, 16, 16.5, 17, 17.5, 18].map(at);
    expect(between).toEqual([...between].sort((a, b) => a - b)); // it comes in smoothly with the sun
    expect(at(16.5)).toBeGreaterThan(0);
    expect(at(16.5)).toBeLessThan(0.32);
  });

  test('R3-19: the AO follows the same light share, squared: the whole of it by day, none at night, at dusk or in the story\'s dark', () => {
    const day = { night: 0, dim: 1, sun: 0.9 };
    expect(aoFor(day)).toBe(FINISH_LOOK.aoBlend);
    expect(aoFor({ ...day, night: 1 })).toBe(0);
    expect(aoFor({ ...day, dim: 0 })).toBe(0);
    expect(aoFor({ ...day, sun: Math.sin((14 * Math.PI) / 180) })).toBe(0); // the dusk keyframe's sun
    expect(aoFor({ ...day, night: 0.5 })).toBeCloseTo(FINISH_LOOK.aoBlend / 4, 12);
    for (const l of [day, { ...day, night: 0.35 }, { ...day, dim: 0.3 }, { ...day, sun: 0.28 }]) {
      expect(aoFor(l) / FINISH_LOOK.aoBlend).toBeCloseTo(vignetteFor(l) / FINISH_LOOK.grade.vignette, 12); // as the vignette
    }
  });

  test('nothing carries a frame into the next (story rule 1): no history texture in either pass', () => {
    for (const glsl of [COMBINE_FRAGMENT, GRADE_FRAGMENT]) expect(glsl).not.toMatch(/history|previous|tLast/i);
  });
});
