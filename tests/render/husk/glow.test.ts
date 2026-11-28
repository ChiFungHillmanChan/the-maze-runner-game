import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { acesFilmic, srgbDecode, srgbEncode } from '../../../src/render/gfx/tone';
import { CORE_COLOR, CORE_R } from '../../../src/render/husk/pure/frame';
import {
  CORE_I, CRACK, DISC_N, HALO, ROOT, coreDisc, coreOnScreen, fogLeft, glowPeak, glowShare, haloA, pixelOnScreen, rootGlow, stoneGlow,
  type Rgb,
} from '../../../src/render/husk/pure/glow';

// `night` is lane/gfx-t8's: exposure 0.97, fog 0x1e2a48 in linear light, density √(−ln 0.12) / 25 (0.0582).
// Task 8 runs the same tests on the live night once 1b Task 8 merges.
const lin = (hex: number): Rgb => [srgbDecode(((hex >> 16) & 255) / 255), srgbDecode(((hex >> 8) & 255) / 255), srgbDecode((hex & 255) / 255)];
const night = { exposure: 0.97, fog: lin(0x1e2a48), density: Math.sqrt(-Math.log(0.12)) / 25 };
const G = lin(CORE_COLOR);
const TAIL = { from: 1.85, to: 2.03 };
const z = (): Rgb => [0, 0, 0];

test('the night\'s numbers are what the tests say', () => {
  expect(night.density).toBeCloseTo(0.0582, 4);
  expect(G[1]).toBe(1);
});

test('the summed glow is a share of the core\'s own (H4): crack + floor + wrap ≤ 1 at every hd ≥ CORE_R', () => {
  let max = 0;
  for (let hd = CORE_R; hd <= 1.3; hd += 0.001) {
    max = Math.max(max, CRACK.near * Math.exp(-hd / CRACK.fall) + CRACK.floor + CRACK.wrap * Math.exp(-hd / 0.1)); // mask 1, facing 1
  }
  expect(max).toBeLessThanOrEqual(1);
  expect(glowPeak(CRACK)).toBeCloseTo(max, 9); // 0.983: the peak is at hd = CORE_R
  expect(glowPeak(CRACK)).toBeCloseTo(0.983, 3);
  expect(glowPeak({ ...CRACK, floor: 0.1 })).toBeGreaterThan(1); // why Task 8's lever 1 is capped by it
  expect(rootGlow(false, [])[0]).toBe(0);
  expect(ROOT.wrap).toBeLessThanOrEqual(1);
  expect(glowPeak({ near: 0, fall: ROOT.fall, wrap: ROOT.wrap, floor: 0 })).toBeLessThanOrEqual(1);
});

test('glowShare is min(1, the sum), and never below 0 for terms ≥ 0', () => {
  expect(glowShare(0.6, 0.3, 0.01)).toBeCloseTo(0.91, 12);
  expect(glowShare(0.9, 0.5, 0.1)).toBe(1);
  expect(glowShare(0, 0, 0)).toBe(0);
});

test('look C\'s proportions: over a core of 2.8 the shares give the mockup\'s 2.4, 2.0, 0.01 and the root\'s 0.8', () => {
  const s = stoneGlow(false, []);
  expect(s[0] * 2.8).toBeCloseTo(2.4, 2);
  expect(s[1]).toBe(0.26);
  expect(s[2] * 2.8).toBeCloseTo(2.0, 2);
  expect(s[3] * 2.8).toBeCloseTo(0.01, 3);
  const r = rootGlow(false, []);
  expect(r[1]).toBe(0.1);
  expect(r[2] * 2.8).toBeCloseTo(0.8, 2);
});

test('simple (Detail distance near) drops the wrap and nothing else', () => {
  const full = stoneGlow(false, []), simple = stoneGlow(true, []);
  expect(simple).toEqual([full[0], full[1], 0, full[3]]);
  expect(full[2]).toBeGreaterThan(0);
  const rf = rootGlow(false, []), rs = rootGlow(true, []);
  expect(rs).toEqual([rf[0], rf[1], 0, rf[3]]);
  const o: number[] = [];
  expect(stoneGlow(true, o)).toBe(o);
  expect(rootGlow(true, o)).toBe(o);
});

test('fogLeft is three\'s FogExp2 share, cut to 0 across the tail', () => {
  expect(fogLeft(10, 0.06, null)).toBeCloseTo(Math.exp(-0.36), 12);
  expect(fogLeft(1.84 / 0.06, 0.06, TAIL)).toBeCloseTo(Math.exp(-(1.84 ** 2)), 12);
  expect(fogLeft(2.03 / 0.06, 0.06, TAIL)).toBe(0);
  // Across the tail: exp(-x²) · (1 − smoothstep), the shader's mix(fogFactor, 1, smoothstep(...)).
  const x = 1.94, t = (x - 1.85) / 0.18, sm = t * t * (3 - 2 * t);
  expect(fogLeft(x / 0.06, 0.06, TAIL)).toBeCloseTo(Math.exp(-x * x) * (1 - sm), 12);
});

test('pixelOnScreen\'s two routes: composed adds the halo before ACES; direct tone-maps each alone, adds on screen and clips at 1', () => {
  const core = 1.1, halo = 0.2, left = 0.4, e = night.exposure;
  const lit = (k: number): number[] => G.map((g, c) => g * k * left + night.fog[c] * (1 - left));
  const comp = acesFilmic(G.map((g, c) => g * (core + halo) * left + night.fog[c] * (1 - left)), e, []).map(srgbEncode);
  const cOut = pixelOnScreen('composed', core, halo, left, G, night.fog, e, z());
  cOut.forEach((v, c) => expect(v).toBeCloseTo(comp[c], 12));
  const a = acesFilmic(lit(core), e, []).map(srgbEncode), h = acesFilmic(G.map((g) => g * halo * left), e, []).map(srgbEncode);
  const dOut = pixelOnScreen('direct', core, halo, left, G, night.fog, e, z());
  dOut.forEach((v, c) => expect(v).toBeCloseTo(Math.min(1, a[c] + h[c]), 12));
  expect(cOut[1]).not.toBeCloseTo(dOut[1], 3);
  // Clipped at 1: a halo bright enough to pass it.
  const hot = pixelOnScreen('direct', 4, 4, 1, G, night.fog, e, z());
  for (const v of hot) expect(v).toBeLessThanOrEqual(1);
  expect(hot[1]).toBe(1);
  const o = z();
  expect(pixelOnScreen('direct', 1, 0, 1, G, night.fog, e, o)).toBe(o);
  expect(pixelOnScreen('composed', 1, 0, 1, G, night.fog, e, o)).toBe(o);
});

test('with no halo the routes agree, and at left 0 both show the fog\'s own colour', () => {
  for (const [core, left] of [[1.1, 0.7], [3, 0.2], [0.4, 1]]) {
    const c = pixelOnScreen('composed', core, 0, left, G, night.fog, night.exposure, z());
    const d = pixelOnScreen('direct', core, 0, left, G, night.fog, night.exposure, z());
    d.forEach((v, i) => expect(v).toBeCloseTo(c[i], 12));
  }
  const fogOnly = acesFilmic(night.fog, night.exposure, []).map(srgbEncode);
  for (const route of ['composed', 'direct'] as const) {
    const o = pixelOnScreen(route, 1.1, 0, 0, G, night.fog, night.exposure, z());
    o.forEach((v, i) => expect(v).toBeCloseTo(fogOnly[i], 12));
  }
  // The direct route's halo, at left 0, is nothing.
  expect(pixelOnScreen('direct', 1.1, 0.24, 0, G, night.fog, night.exposure, z())[1]).toBeCloseTo(fogOnly[1], 12);
});

test('the hole is why Low\'s core stays green (H6, C3): with the halo\'s full weight over it at 10 m on the night, direct clips the centre to near white', () => {
  const left = fogLeft(10, night.density, null), halo = HALO.i * HALO.noGlow;
  const d = pixelOnScreen('direct', CORE_I, halo, left, G, night.fog, night.exposure, z());
  const c = pixelOnScreen('composed', CORE_I, HALO.i, left, G, night.fog, night.exposure, z());
  expect(d[1] / d[0]).toBeLessThan(1.02);
  expect(c[1] / c[0]).toBeGreaterThan(1.1); // the scan's 1.00 and 1.11
});

test('the hole covers the core\'s disc from 1 m to 35 m: haloA is 0 at every ring\'s card radius, and HALO.hole is CORE_R / HALO.size', () => {
  expect(HALO.hole).toBeCloseTo(CORE_R / HALO.size, 12);
  for (let m = 1; m <= 35; m += 0.5) expect(haloA(CORE_R * (m - Math.min(0.4, m / 2)) / (m * HALO.size))).toBe(0);
  expect(haloA(1.3 * HALO.hole)).toBeCloseTo(Math.exp(-(0.1625 ** 2) * 6), 12); // the hole's outer edge: the mockup's whole weight at r 0.1625
  expect(haloA(1)).toBe(0);
  // The card's weight in between is the mockup's exp(−r² · 6) · (1 − smoothstep(0.55, 1, r²)) times the hole.
  const r = 0.4, r2 = r * r, t = (r2 - 0.55) / 0.45;
  expect(haloA(r)).toBeCloseTo(Math.exp(-r2 * 6) * (t <= 0 ? 1 : 1 - t * t * (3 - 2 * t)), 12);
});

test('coreOnScreen is the core\'s alone at its centre, on either route: the same pixel with the halo or without', () => {
  for (const route of ['composed', 'direct'] as const) {
    for (const m of [3, 10, 25]) {
      const left = fogLeft(m, night.density, TAIL);
      const withHalo = coreOnScreen(route, CORE_I, 0.24, left, G, night.fog, night.exposure, z());
      const without = pixelOnScreen(route, CORE_I, 0, left, G, night.fog, night.exposure, z());
      withHalo.forEach((v, i) => expect(v).toBe(without[i]));
    }
  }
  const o = z();
  expect(coreOnScreen('direct', 1, 0.2, 1, G, night.fog, 0.97, o)).toBe(o);
});

test('coreDisc is the shading averaged: between coreOnScreen at half the radiance and at the whole, greener than the centre', () => {
  // At the night, 10 m, CORE_I 1.1: the disc's G/R is above the centre's (the scan's 1.18 against 1.13).
  const left = fogLeft(10, night.density, null);
  for (const route of ['composed', 'direct'] as const) {
    const centre = coreOnScreen(route, CORE_I, HALO.i, left, G, night.fog, night.exposure, z());
    const half = coreOnScreen(route, CORE_I / 2, HALO.i, left, G, night.fog, night.exposure, z());
    const disc = coreDisc(route, CORE_I, HALO.i, 10, left, G, night.fog, night.exposure, z());
    for (let c = 0; c < 3; c++) {
      expect(disc[c]).toBeGreaterThanOrEqual(half[c]);
      expect(disc[c]).toBeLessThanOrEqual(centre[c]);
    }
    expect(disc[1] / disc[0]).toBeGreaterThan(centre[1] / centre[0]);
    expect(centre[1] / centre[0]).toBeGreaterThan(1.1);
    expect(disc[1] / disc[0]).toBeGreaterThan(1.1);
  }
  const d = coreDisc('composed', CORE_I, HALO.i, 10, left, G, night.fog, night.exposure, z());
  expect(d[1] / d[0]).toBeCloseTo(1.18, 1);
  // The hole keeps the halo off the disc, so the two routes show the same disc.
  const dd = coreDisc('direct', CORE_I, HALO.i * HALO.noGlow, 10, left, G, night.fog, night.exposure, z());
  dd.forEach((v, i) => expect(v).toBeCloseTo(d[i], 12));
  const o = z();
  expect(coreDisc('composed', 1, 0, 10, 1, G, night.fog, 0.97, o)).toBe(o);
  expect(DISC_N).toBe(16);
});

test('the disc rule\'s ceiling, for the hand-off: at the night, 10 m, the disc keeps G ≥ 1.1 R up to a radiance of about 1.85 (H5)', () => {
  const left = fogLeft(10, night.density, null), o = z();
  let ceiling = 0;
  for (let i = 100; i <= 400; i++) {
    const radiance = i * 0.005;
    coreDisc('composed', radiance, 0, 10, left, G, night.fog, night.exposure, o);
    if (o[1] / o[0] >= 1.1) ceiling = radiance; else break;
  }
  const rounded = Math.round(ceiling / 0.05) * 0.05;
  console.log(`disc rule ceiling at the night, 10 m: ${ceiling.toFixed(3)} (to 0.05: ${rounded.toFixed(2)})`);
  expect(ceiling).toBeGreaterThanOrEqual(1.8);
  expect(ceiling).toBeLessThanOrEqual(1.9);
});

test('glow.ts\'s per-call functions allocate nothing: no array, object or closure between `// ---- per call` and `// ---- end of per call`', () => {
  const src = readFileSync('src/render/husk/pure/glow.ts', 'utf8');
  const from = src.indexOf('// ---- per call'), to = src.indexOf('// ---- end of per call');
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  const code = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const name of ['stoneGlow(', 'rootGlow(', 'glowShare(', 'glowPeak(', 'fogLeft(', 'pixelOnScreen(', 'haloA(', 'holeStretch(', 'coreOnScreen(', 'coreDisc(']) expect(code, name).toContain(name);
  expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
  expect(code).not.toMatch(/\breturn\s*[[{]/);
  expect(code).not.toMatch(/[=(,:?]\s*\[/);
  expect(code).not.toMatch(/[=(,:?]\s*\{/);
});
