import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import type { TimePoint } from '../../../src/core/clock';
import {
  DAY_FOG_FROM, FOG_LEFT_AT_FAR, HAZE_FULL, HAZE_GONE, LOW_BAND, fogDensity, fogLeftAt, hazeMask, hazeOf, skyParams, type SkyParams,
} from '../../../src/render/gfx/skyLook';
import { skyView } from '../../../src/render/scene';
import { skyAt } from '../../../src/render/sky';

const blank = (): SkyParams => ({
  turbidity: 0, rayleigh: 0, mieCoefficient: 0, mieDirectionalG: 0, scale: 0, cloudTime: 0, nightDriftX: 0, nightDriftY: 0, stars: 0,
});

const leftAt = (far: number): number => Math.exp(-((fogDensity(far) * far) ** 2));

test("the fog leaves the day's share at fogFar from gloam's 28 m out, and the night's at the night's 25 m (R8-3)", () => {
  for (const far of [CONFIG.FOG_DAY, 48, 40, 36, DAY_FOG_FROM]) expect(leftAt(far)).toBeCloseTo(FOG_LEFT_AT_FAR.day, 6);
  expect(leftAt(CONFIG.FOG_NIGHT)).toBeCloseTo(FOG_LEFT_AT_FAR.night, 6);
  expect(FOG_LEFT_AT_FAR.night).toBeGreaterThan(FOG_LEFT_AT_FAR.day); // the night's fog is thinner for its distance
  expect(fogDensity(CONFIG.FOG_NIGHT)).toBeGreaterThan(fogDensity(CONFIG.FOG_DAY)); // and still thicker than the day's
});

test("the night's share blends into the day's from 25 m to 28 m with no step, and is the night's below", () => {
  expect([25, 26, 27, 28].map((far) => fogLeftAt(far))).toEqual([0.12, 0.12 - 0.07 / 3, 0.12 - 0.14 / 3, 0.05].map((x) => expect.closeTo(x, 10)));
  expect(fogLeftAt(0)).toBe(FOG_LEFT_AT_FAR.night);
  for (let far = 24; far < 29; far += 0.01) expect(Math.abs(fogLeftAt(far + 0.01) - fogLeftAt(far))).toBeLessThan(0.0003);
});

test("only the night's own keyframes take the night's share: the ending's morning, the day, dusk, ember, gloam and dawn keep the day's", () => {
  const phases = [['day', CONFIG.DAY], ['dusk', CONFIG.DUSK * 0.92], ['dawn', 0]] as const;
  for (const [phase, end] of phases) {
    for (let t = phase === 'dawn' ? CONFIG.DAWN / 2 : 0; t < (phase === 'dawn' ? CONFIG.DAWN : end); t += 1) {
      const s = skyAt({ day: 1, phase, t });
      expect(fogLeftAt(s.fogFar), `${phase} ${t}`).toBe(FOG_LEFT_AT_FAR.day);
    }
  }
  for (const t of [CONFIG.NIGHT * 0.04, CONFIG.NIGHT / 2, CONFIG.NIGHT * 0.96]) {
    expect(fogLeftAt(skyAt({ day: 1, phase: 'night', t }).fogFar)).toBe(FOG_LEFT_AT_FAR.night);
  }
});

test('the haze follows skyView: none by day, full at night, and the same blend between', () => {
  expect(hazeOf(CONFIG.FOG_DAY)).toBe(0);
  expect(hazeOf(CONFIG.FOG_NIGHT)).toBe(1);
  for (const phase of ['dusk', 'dawn'] as const) {
    for (let t = 0; t <= 60; t += 2.5) {
      const sky = skyAt({ day: 1, phase, t });
      const u = hazeOf(sky.fogFar);
      // skyView's background is the background blended u of the way to the fog colour: the same u.
      if (sky.background !== sky.fogColor && u > 0 && u < 1) expect(skyView(sky).background).not.toBe(sky.background);
      if (u === 1) expect(skyView(sky).background).toBe(sky.fogColor);
      if (u === 0) expect(skyView(sky).background).toBe(sky.background);
    }
  }
});

test('the haze mask: the fog colour at and below the horizon always; with full haze up to 45°, none by 70°', () => {
  const sin = (deg: number): number => Math.sin((deg * Math.PI) / 180);
  for (const haze of [0, 0.5, 1]) {
    for (const y of [0, -0.01, -0.5, -1]) expect(hazeMask(y, haze)).toBe(1);
  }
  expect(LOW_BAND).toBeCloseTo(sin(4), 12);
  for (const y of [LOW_BAND, sin(10), sin(45), 1]) expect(hazeMask(y, 0)).toBe(0);
  expect(hazeMask(sin(2), 0)).toBeGreaterThan(0);
  expect(hazeMask(sin(2), 0)).toBeLessThan(1);
  expect(hazeMask(HAZE_FULL, 1)).toBe(1);
  expect(hazeMask(sin(45), 1)).toBe(1);
  expect(hazeMask(HAZE_GONE, 1)).toBe(0);
  expect(hazeMask(sin(70), 1)).toBeCloseTo(0, 12);
  expect(hazeMask(sin(57), 0.5)).toBeGreaterThan(0);
  expect(hazeMask(sin(57), 0.5)).toBeLessThan(hazeMask(sin(57), 1));
});

test('a high sun is a clear sky, a low sun a dusk sky; the night sky has no day in it', () => {
  const noon = skyParams(skyAt({ day: 1, phase: 'day', t: CONFIG.DAY / 2 }), blank());
  expect(noon).toMatchObject({ turbidity: 4, rayleigh: 1.3, mieCoefficient: 0.004, mieDirectionalG: 0.8, scale: 0.5, stars: 0 });
  const low = skyParams(skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 }), blank());
  expect(low.turbidity).toBeGreaterThan(noon.turbidity);
  expect(low.rayleigh).toBeGreaterThan(noon.rayleigh);
  expect(low.mieCoefficient).toBeGreaterThan(noon.mieCoefficient);
  const night = skyParams(skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT / 2 }), blank());
  expect(night.scale).toBe(0);
  expect(night.stars).toBe(1);
  const gloam = skyParams(skyAt({ day: 1, phase: 'dusk', t: 0.92 * CONFIG.DUSK }), blank());
  expect(gloam.scale).toBeCloseTo(0.5 * (1 - 0.8), 10); // GLOAM's night is 0.8
  expect(gloam.stars).toBeCloseTo(0.8, 10);
});

test('skyParams writes into the object it is given, and returns it', () => {
  const out = blank();
  expect(skyParams(skyAt({ day: 1, phase: 'day', t: 100 }), out)).toBe(out);
});

test('Review Focus 3: clouds drift with the light, so a fixed TimePoint is a still sky, and the sun never jumps them', () => {
  const at = (t: number): number => skyParams(skyAt({ day: 1, phase: 'day', t }), blank()).cloudTime;
  expect(at(100)).toBe(at(100));
  expect(skyParams(skyAt({ day: 4, phase: 'day', t: 100 }), blank()).cloudTime).toBe(at(100)); // whatever the day
  expect(at(101)).toBeGreaterThan(at(100));
  expect(at(101) - at(100)).toBeCloseTo(1, 1); // about a second a second, by day
  const duskStart = skyParams(skyAt({ day: 1, phase: 'dusk', t: 0 }), blank()).cloudTime;
  expect(duskStart).toBeCloseTo(at(CONFIG.DAY), 6);
  const dawnEnd = skyParams(skyAt({ day: 1, phase: 'dawn', t: CONFIG.DAWN }), blank()).cloudTime;
  expect(dawnEnd).toBeCloseTo(at(0), 6);
});

test('fix 1: the night clouds drift on without a jump where the sun hands over to the moon and back; a fixed TimePoint is a still sky', () => {
  const drift = (tp: TimePoint): [number, number] => {
    const p = skyParams(skyAt(tp), blank());
    return [p.nightDriftX, p.nightDriftY];
  };
  const gap = (a: TimePoint, b: TimePoint): number => {
    const [x0, y0] = drift(a), [x1, y1] = drift(b);
    return Math.hypot(x1 - x0, y1 - y0);
  };
  // The two hand-overs, where the light's arc restarts (dusk 174° to night 12°, night 168° to dawn 6°) with night = 1.
  expect(skyAt({ day: 1, phase: 'night', t: 0 }).night).toBe(1);
  expect(skyAt({ day: 2, phase: 'dawn', t: 0 }).night).toBe(1);
  expect(gap({ day: 1, phase: 'dusk', t: CONFIG.DUSK }, { day: 1, phase: 'night', t: 0 })).toBeLessThan(1e-9);
  expect(gap({ day: 1, phase: 'night', t: CONFIG.NIGHT }, { day: 2, phase: 'dawn', t: 0 })).toBeLessThan(1e-9);
  // And the sun's own seams, as before.
  expect(gap({ day: 1, phase: 'dawn', t: CONFIG.DAWN }, { day: 1, phase: 'day', t: 0 })).toBeLessThan(1e-9);
  expect(gap({ day: 1, phase: 'day', t: CONFIG.DAY }, { day: 1, phase: 'dusk', t: 0 })).toBeLessThan(1e-9);
  // A fixed TimePoint is a still sky, whatever the day.
  expect(drift({ day: 3, phase: 'night', t: 70 })).toEqual(drift({ day: 3, phase: 'night', t: 70 }));
  expect(drift({ day: 5, phase: 'night', t: 70 })).toEqual(drift({ day: 3, phase: 'night', t: 70 }));
  // A second at a time round a whole cycle: never a step bigger than a twentieth of a noise unit (the jump was about 7),
  // and through the night the clouds keep moving, at the pace the night dome had.
  const PHASES = [['dawn', CONFIG.DAWN], ['day', CONFIG.DAY], ['dusk', CONFIG.DUSK], ['night', CONFIG.NIGHT]] as const;
  let last: TimePoint | null = null, worst = 0;
  for (const [phase, length] of PHASES) {
    for (let t = 0; t <= length; t++) {
      const tp: TimePoint = { day: 1, phase, t };
      if (last) worst = Math.max(worst, gap(last, tp));
      last = tp;
    }
  }
  worst = Math.max(worst, gap(last!, { day: 2, phase: 'dawn', t: 0 }));
  expect(worst).toBeLessThan(0.05);
  const step = gap({ day: 1, phase: 'night', t: 74 }, { day: 1, phase: 'night', t: 75 });
  expect(step).toBeGreaterThan(0.03);
  expect(step).toBeLessThan(0.05);
});

test('a Sky with a zero sun vector or no fog distance gives finite numbers', () => {
  const odd = { ...skyAt({ day: 1, phase: 'day', t: 0 }), sunDir: { x: 0, y: 0, z: 0 }, fogFar: 0 };
  for (const x of Object.values(skyParams(odd, blank()))) expect(Number.isFinite(x)).toBe(true);
  expect(Number.isFinite(fogDensity(0))).toBe(true);
  expect(Number.isFinite(hazeOf(0))).toBe(true);
});

test('skyLook stays pure: no three, no DOM', () => {
  const src = readFileSync('src/render/gfx/skyLook.ts', 'utf8');
  expect(src).not.toMatch(/from 'three'/);
  expect(src).not.toMatch(/\b(document|window)\b/);
});
