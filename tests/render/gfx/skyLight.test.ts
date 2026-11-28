import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import type { Phase, TimePoint } from '../../../src/core/clock';
import { SkyDome } from '../../../src/render/gfx/skyDome';
import { SKY_JS_CLOUDS, SKY_LIGHT_SAMPLES, skyLight } from '../../../src/render/gfx/skyLight';
import { CLOUD_COVERAGE, CLOUD_DENSITY } from '../../../src/render/gfx/skyLook';
import { skyAt } from '../../../src/render/sky';

const LENGTH: Record<Phase, number> = { dawn: CONFIG.DAWN, day: CONFIG.DAY, dusk: CONFIG.DUSK, night: CONFIG.NIGHT };
const ORDER = ['dawn', 'day', 'dusk', 'night'] as const;
const light = (tp: TimePoint): number => skyLight(skyAt(tp));
/**
 * How far skyLight moves from `a` to `b`, the Sky's fog colour aside: the Sky's colours are 8-bit (sky.ts mixes them
 * to whole hex values), so its fog steps a level at a time, and the dome's haze, which is that colour, with it (some
 * 5 % of the sky's light at dusk's dark end, where it is a few thousandths). skyLight takes the step as the dome and
 * a live bake do; everything else in it must be continuous.
 */
const step = (a: TimePoint, b: TimePoint): number => {
  const skyB = skyAt(b);
  return Math.abs(skyLight(skyB) / skyLight({ ...skyAt(a), fogColor: skyB.fogColor }) - 1);
};

/** Every keyframe seam inside a phase (sky.ts's TRACKS), in seconds of it. */
const SEAMS: [Phase, number][] = [
  ['dawn', CONFIG.DAWN / 2],
  ['day', CONFIG.DAY / 2],
  ['dusk', CONFIG.DUSK / 3],
  ['dusk', CONFIG.DUSK - CONFIG.GATE_CLOSE],
  ['dusk', CONFIG.DUSK * 0.92],
  ['night', CONFIG.NIGHT * 0.04],
  ['night', CONFIG.NIGHT * 0.96],
];

test('skyLight stays pure: no three, no DOM, and its sum allocates nothing', () => {
  const src = readFileSync('src/render/gfx/skyLight.ts', 'utf8');
  expect(src).not.toMatch(/from 'three'/);
  expect(src).not.toMatch(/\b(document|window|performance)\b/);
  // The per-call code (the noise, and skyLight itself) makes no object, array or closure: its tables are made once.
  const noise = src.slice(src.indexOf('const fract'), src.indexOf('const params'));
  const sum = src.slice(src.indexOf('export function skyLight'));
  for (const body of [noise, sum]) {
    expect(body.length).toBeGreaterThan(500);
    expect(body).not.toMatch(/\bnew\b|=>\s*\{|\.(map|filter|slice|concat|push)\(|\.\.\.|=\s*\[|\(\[|=\s*\{/);
  }
  expect(SKY_LIGHT_SAMPLES).toBeGreaterThanOrEqual(256); // fewer and the clouds alias by some 6 % (128 directions)
});

test('pure: a TimePoint gives one value, whatever was asked before; the Sky is not touched', () => {
  const tp: TimePoint = { day: 3, phase: 'dusk', t: 41.25 };
  const sky = skyAt(tp), before = JSON.stringify(sky);
  const a = skyLight(sky);
  for (const other of [{ day: 1, phase: 'day', t: 200 }, { day: 9, phase: 'night', t: 3 }] as TimePoint[]) light(other);
  expect(skyLight(sky)).toBe(a);
  expect(skyLight(skyAt({ ...tp }))).toBe(a);
  expect(JSON.stringify(sky)).toBe(before);
  expect(Number.isFinite(a) && a > 0).toBe(true);
});

test('continuous over a whole cycle: each second, a millisecond on moves it under 0.2 % (the fog\'s 8-bit steps aside), and no second\'s step jumps', () => {
  let prev: number | null = null, fogSteps = 0;
  for (const phase of ORDER) {
    for (let t = 0; t < LENGTH[phase]; t++) {
      const day = phase === 'dawn' ? 2 : 1;
      const v = light({ day, phase, t });
      expect(step({ day, phase, t }, { day, phase, t: t + 0.001 }), `${phase} ${t}`).toBeLessThan(0.002);
      if (skyAt({ day, phase, t }).fogColor !== skyAt({ day, phase, t: t + 0.001 }).fogColor) fogSteps++;
      // The steepest second is dawn's first, as the night lifts (ln 0.85): continuous, if quick.
      if (prev !== null) expect(Math.abs(Math.log(v / prev)), `${phase} ${t}, the second before`).toBeLessThan(1);
      prev = v;
    }
  }
  expect(fogSteps).toBeLessThan(20); // the fog's own steps are rare: the probe tests the rest nearly everywhere
});

test('continuous across every keyframe seam and both hand-overs, and from each phase into the next', () => {
  for (const [phase, at] of SEAMS) {
    expect(step({ day: 1, phase, t: at - 0.001 }, { day: 1, phase, t: at + 0.001 }), `${phase} ${at}`).toBeLessThan(0.002);
  }
  for (let i = 0; i < ORDER.length; i++) {
    const from = ORDER[i], to = ORDER[(i + 1) % ORDER.length];
    const a: TimePoint = { day: 1, phase: from, t: LENGTH[from] - 0.001 }, b: TimePoint = { day: to === 'dawn' ? 2 : 1, phase: to, t: 0.001 };
    expect(step(a, b), `${from} into ${to}`).toBeLessThan(0.002); // dusk into night, night into dawn: the hand-overs
    expect(Math.abs(light(b) / light(a) - 1), `${from} into ${to}, all of it`).toBeLessThan(0.005);
  }
});

test('it reads as the sky does: noon brightest, dusk falling to gloam\'s and easing up into the night\'s, the night flat (its dome has no sun in it)', () => {
  const noon = light({ day: 1, phase: 'day', t: CONFIG.DAY / 2 }), mid = light({ day: 1, phase: 'night', t: CONFIG.NIGHT / 2 });
  // At night the dome's light is mostly its haze, in the fog's colour, so the ratio is set by the fog, not the moon:
  // some 50.8 x since Task 8 lightened the night's fog (0x0c1424 to 0x1e2a48, the brief's lever; R8-1 ruling (a)).
  expect(noon / mid).toBeGreaterThan(40);
  // Dusk falls all the way to GLOAM's key, at 2 s apart.
  const gloamAt = CONFIG.DUSK * 0.92, gloam = light({ day: 1, phase: 'dusk', t: gloamAt });
  let last = Infinity;
  for (let t = CONFIG.DUSK / 3; t < gloamAt; t += 2) {
    const v = light({ day: 1, phase: 'dusk', t });
    expect(v).toBeLessThanOrEqual(last * 1.001);
    last = v;
  }
  expect(gloam).toBeLessThanOrEqual(last * 1.001);
  // From GLOAM through MOONSET into the night the dome may rise, as the night's lighter fog comes in: by at most 20 %
  // over GLOAM's, and smoothly, no step of the same 2 s more than 1.5 x the even rate from GLOAM's light to MOONSET's.
  const moonset = light({ day: 1, phase: 'dusk', t: CONFIG.DUSK });
  const even = (2 * Math.max(0, moonset - gloam)) / (CONFIG.DUSK - gloamAt);
  const after: TimePoint[] = [];
  for (let t = gloamAt + 2; t < CONFIG.DUSK; t += 2) after.push({ day: 1, phase: 'dusk', t });
  after.push({ day: 1, phase: 'dusk', t: CONFIG.DUSK }, ...[2, 4, 6].map((t): TimePoint => ({ day: 1, phase: 'night', t })));
  let prev = gloam;
  for (const tp of after) {
    const v = light(tp);
    expect(v, `${tp.phase} ${tp.t}`).toBeLessThanOrEqual(1.2 * gloam);
    expect(v - prev, `${tp.phase} ${tp.t}`).toBeLessThanOrEqual(1.5 * even + 1e-9);
    prev = v;
  }
  for (const t of [3, 30, 75, 120, 147]) expect(light({ day: 1, phase: 'night', t })).toBeCloseTo(mid, 12);
});

test('its clouds are the dome\'s: Sky.js\'s uniforms the dome leaves at their defaults, and its cover and density', () => {
  const dome = new SkyDome();
  const u = dome.dayMaterial.uniforms;
  expect([u.cloudScale.value, u.cloudSpeed.value, u.cloudElevation.value]).toEqual([SKY_JS_CLOUDS.scale, SKY_JS_CLOUDS.speed, SKY_JS_CLOUDS.elevation]);
  expect([u.cloudCoverage.value, u.cloudDensity.value]).toEqual([CLOUD_COVERAGE, CLOUD_DENSITY]);
  dome.dispose();
});
