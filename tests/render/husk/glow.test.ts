import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, onTestFinished, test } from 'vitest';
import { LOOK_TIMES } from '../../../src/dev/look';
import { FOG_TAIL } from '../../../src/render/gfx/fogFirst';
import { FINISH_LOOK, contrastCurve, vignetteFor } from '../../../src/render/gfx/finishPasses';
import { fogDensity } from '../../../src/render/gfx/skyLook';
import { acesFilmic, luma, srgbDecode, srgbEncode } from '../../../src/render/gfx/tone';
import { CORE_COLOR, CORE_R } from '../../../src/render/husk/pure/frame';
import {
  CORE_GONE, CORE_I, CRACK, DISC_N, HALO, ROOT, coreDisc, coreFade, coreOnScreen, fogLeft, glowPeak, glowShare, haloA, holeAt, pixelOnScreen,
  rootGlow, stoneGlow,
  type Rgb, type Route,
} from '../../../src/render/husk/pure/glow';
import { EXHIBIT_PULSE } from '../../../src/render/husk/pure/rig';
import { skyAt } from '../../../src/render/sky';
import { StoryPropsView } from '../../../src/render/storyProps';

// The live night (Task 8): the sky at the look page's night (skyAt(LOOK_TIMES.night)), its fog's density (fogDensity) and
// colour in linear light, and its exposure. A later change to the night's exposure or fog moves these numbers, and the
// rules below are judged on it.
const lin = (hex: number): Rgb => [srgbDecode(((hex >> 16) & 255) / 255), srgbDecode(((hex >> 8) & 255) / 255), srgbDecode((hex & 255) / 255)];
const n = skyAt(LOOK_TIMES.night), d = fogDensity(n.fogFar), fog = lin(n.fogColor), e = n.exposure;
const night = { exposure: e, fog, density: d };
const G = lin(CORE_COLOR);
const TAIL = FOG_TAIL;
const z = (): Rgb => [0, 0, 0];
/** The two ways to the screen (glow.ts's Route), and each one's halo: Low's Glow off on the direct route, High's Glow on composed. */
const ROUTES = ['composed', 'direct'] as const;
const haloAt = (route: Route): number => (route === 'direct' ? HALO.i * HALO.noGlow : HALO.i);
/** The green rule (C4) on a disc's average: G ≥ 1.1 R and G ≥ 1.2 B. */
const green = (c: Readonly<Rgb>): boolean => c[1] >= 1.1 * c[0] && c[1] >= 1.2 * c[2];
const ratios = (c: Readonly<Rgb>): string => `G/R ${(c[1] / c[0]).toFixed(3)} G/B ${(c[1] / c[2]).toFixed(3)}`;

/**
 * The night's grade on the composed route with Glow on (finishPasses' GRADE_FRAGMENT, its twin): the warm gain and the
 * saturation round the colour's luma, then the contrast above its pivot, in linear light before OutputPass's ACES. glow.ts's
 * model leaves it out (pixelOnScreen); the vignette is 0 at night (checked below), so it is left out here too.
 */
function graded(c: readonly number[], out: number[]): number[] {
  const { saturation, contrast, gain } = FINISH_LOOK.grade, l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  for (let i = 0; i < 3; i++) out[i] = contrastCurve(Math.max(0, (l + (Math.max(0, c[i]) - l) * saturation) * gain[i]), contrast);
  return out;
}
/** A pixel of the core and `halo` over it on the composed route (both in units of `colour`), through the grade when `grade`. */
function composedPixel(radiance: number, halo: number, left: number, colour: Readonly<Rgb>, grade: boolean): Rgb {
  const s = [0, 0, 0], g = [0, 0, 0], m = [0, 0, 0];
  for (let c = 0; c < 3; c++) s[c] = colour[c] * (radiance + halo) * left + fog[c] * (1 - left);
  acesFilmic(grade ? graded(s, g) : s, e, m);
  return [srgbEncode(m[0]), srgbEncode(m[1]), srgbEncode(m[2])];
}
/** coreDisc's rings (the shading 0.5 + 0.5 f², the halo's weight at each ring's card radius) through composedPixel. */
function composedDisc(radiance: number, halo: number, metres: number, left: number, grade: boolean): Rgb {
  const acc: Rgb = [0, 0, 0], hole = holeAt(metres);
  for (let i = 0; i < DISC_N; i++) {
    const f2 = (i + 0.5) / DISC_N, rho = Math.sqrt(1 - f2);
    const p = composedPixel(radiance * (0.5 + 0.5 * f2), halo * haloA(rho * hole, hole), left, G, grade);
    for (let c = 0; c < 3; c++) acc[c] += p[c] / DISC_N;
  }
  return acc;
}
/** GLSL's smoothstep. */
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
/**
 * Today's core's emissive, where the walk to CORE_I starts (H5): 1.3, as Task 8 read it from render/husk.ts's
 * buildHuskMesh. After the swap (Task 9) that figure draws nothing, so the value is kept here, and husk.ts's own core
 * material, while it has one, must say the same (todayFrom).
 */
const TODAY_EMISSIVE = 1.3;
/** TODAY_EMISSIVE, once `src` (husk.ts's text) holds no emissiveIntensity other than it; throws naming one that differs. */
function todayFrom(src: string): number {
  for (const m of src.matchAll(/emissiveIntensity:\s*(-?[\d.]+)/g)) {
    if (Number(m[1]) !== TODAY_EMISSIVE) throw new Error(`husk.ts's core emissive is ${m[1]}, not today's ${TODAY_EMISSIVE}`);
  }
  return TODAY_EMISSIVE;
}
const todayEmissive = (): number => todayFrom(readFileSync(new URL('../../../src/render/husk.ts', import.meta.url), 'utf8'));
/** A StoryPropsView of its own (storyProps.ts's, imported, never edited) and its core material; the caller disposes the view. */
function storyCore(): { view: StoryPropsView; core: THREE.MeshStandardMaterial } {
  const view = new StoryPropsView(new THREE.Scene());
  return { view, core: (view as unknown as { coreMaterial: THREE.MeshStandardMaterial }).coreMaterial };
}

test('the night\'s numbers are what the tests say: the live night is lane/gfx-t8\'s (exposure 0.97, fog 0x1e2a48, density 0.0582), with no vignette', () => {
  expect(n.exposure).toBe(0.97);
  expect(n.fogColor).toBe(0x1e2a48);
  expect(night.density).toBeCloseTo(0.0582, 4);
  expect(night.density).toBeCloseTo(Math.sqrt(-Math.log(0.12)) / 25, 12);
  expect(G[1]).toBe(1);
  // The grade's vignette at night is none (vignetteFor), so the grade's model above leaves it out.
  expect(vignetteFor({ night: n.night, dim: 1, sun: n.sunDir.y })).toBe(0);
});

test('the summed glow is a share of the core\'s own (H4): crack + floor + wrap ≤ 1 at every hd ≥ CORE_R', () => {
  let max = 0;
  for (let hd = CORE_R; hd <= 1.3; hd += 0.001) {
    max = Math.max(max, CRACK.near * Math.exp(-hd / CRACK.fall) + CRACK.floor + CRACK.wrap * Math.exp(-hd / 0.1)); // mask 1, facing 1
  }
  expect(max).toBeLessThanOrEqual(1);
  expect(glowPeak(CRACK)).toBeCloseTo(max, 9); // 0.992: the peak is at hd = CORE_R
  expect(glowPeak(CRACK)).toBeCloseTo(0.992, 3);
  expect(glowPeak({ ...CRACK, floor: 0.1 })).toBeGreaterThan(1); // why Task 8's lever 1 is capped by it
  expect(rootGlow(false, [])[0]).toBe(0);
  expect(ROOT.wrap).toBeLessThanOrEqual(1);
  expect(glowPeak({ near: 0, fall: ROOT.fall, wrap: ROOT.wrap, floor: 0 })).toBeLessThanOrEqual(1);
});

test('the cracks glow down the limbs, as the mockup\'s do (ruling 2): a crack 1 m from the core (hands, knees) ≥ 0.2 of it, at the feet (1.65 m) ≥ 0.08, inside H4', () => {
  const crack = (hd: number): number => CRACK.near * Math.exp(-hd / CRACK.fall) + CRACK.floor; // mask 1
  console.log(`a crack's share of the core: ${[0.42, 0.7, 1, 1.15, 1.65].map((hd) => `${hd} m ${crack(hd).toFixed(3)}`).join(', ')}; glowPeak ${glowPeak(CRACK).toFixed(4)}`);
  expect(crack(1)).toBeGreaterThanOrEqual(0.2);
  expect(crack(1.65)).toBeGreaterThanOrEqual(0.08);
  expect(glowPeak(CRACK)).toBeLessThanOrEqual(1);
});

test('glowShare is min(1, the sum), and never below 0 for terms ≥ 0', () => {
  expect(glowShare(0.6, 0.3, 0.01)).toBeCloseTo(0.91, 12);
  expect(glowShare(0.9, 0.5, 0.1)).toBe(1);
  expect(glowShare(0, 0, 0)).toBe(0);
});

test('look C\'s proportions: over a core of 2.8 the shares give the mockup\'s wrap 2.0, floor 0.01 and the root\'s 0.8; the crack Task 8\'s (ruling 2)', () => {
  const s = stoneGlow(false, []);
  // The mockup's crack, 2.4 falling over 0.26 m, lit the chest only; Task 8 carries it down the limbs, its near lowered to stay in H4.
  expect(s[0] * 2.8).toBeCloseTo(2.0, 2);
  expect(s[1]).toBe(0.8);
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
  const left = fogLeft(10, night.density, null), halo = HALO.i * HALO.noGlow, SCAN_I = 1.1; // C3's scan was at a radiance of 1.1
  const d = pixelOnScreen('direct', SCAN_I, halo, left, G, night.fog, night.exposure, z());
  const c = pixelOnScreen('composed', SCAN_I, HALO.i, left, G, night.fog, night.exposure, z());
  expect(d[1] / d[0]).toBeLessThan(1.02);
  expect(c[1] / c[0]).toBeGreaterThan(1.1); // the scan's 1.00 and 1.11
  // At Task 8's CORE_I (1.3) the halo over the centre would whiten it on both routes: the hole is what keeps it green.
  const dd = pixelOnScreen('direct', CORE_I, halo, left, G, night.fog, night.exposure, z());
  expect(dd[1] / dd[0]).toBeLessThan(1.02);
  const cc = pixelOnScreen('composed', CORE_I, HALO.i, left, G, night.fog, night.exposure, z());
  expect(cc[1] / cc[0]).toBeLessThan(1.1);
  const bare = coreOnScreen('composed', CORE_I, HALO.i, left, G, night.fog, night.exposure, z());
  expect(bare[1] / bare[0]).toBeGreaterThan(cc[1] / cc[0]);
});

test('the hole is the core\'s own disc on the card (holeAt), its soft edge just inside it (HALO.edge): no halo inside, all of it at the rim, 1 m to 35 m (ruling 3)', () => {
  const whole = (r: number): number => Math.exp(-r * r * 6) * (1 - smooth(0.55, 1, r * r));
  expect(HALO.edge).toBe(0.85);
  for (let m = 1; m <= 35; m += 0.5) {
    const pull = Math.min(0.4, m / 2), hole = holeAt(m);
    // The core's silhouette (a cone of half-angle asin(R / m)) where the card stands, m − pull out, over the card's half-size.
    expect(hole, `${m} m`).toBeCloseTo((m - pull) * Math.tan(Math.asin(CORE_R / m)) / HALO.size, 12);
    for (const rho of [0, 0.3, 0.6, HALO.edge]) expect(haloA(rho * hole, hole), `${m} m, ρ ${rho}`).toBe(0);
    expect(haloA(hole, hole), `${m} m, the rim`).toBeCloseTo(whole(hole), 12); // the halo's whole weight at the rim: no gap
    expect(haloA(1.2 * hole, hole)).toBeCloseTo(whole(1.2 * hole), 12);
    const mid = haloA(0.925 * hole, hole);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(whole(0.925 * hole));
    // Task 5's hole, nothing inside CORE_R / size (0.125) and whole only from 1.3 times it, was wider than the disc: the Low ring.
    expect(CORE_R / HALO.size, `${m} m`).toBeGreaterThan(hole);
  }
  expect(haloA(1, holeAt(10))).toBe(0); // the card's edge
  // The card's weight beyond the hole is the mockup's exp(−r² · 6) · (1 − smoothstep(0.55, 1, r²)).
  expect(haloA(0.4, holeAt(10))).toBeCloseTo(whole(0.4), 12);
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
  // The hole keeps the halo off all but the disc's rim (its soft edge), so the two routes show nearly the same disc.
  const dd = coreDisc('direct', CORE_I, HALO.i * HALO.noGlow, 10, left, G, night.fog, night.exposure, z());
  expect(Math.abs(dd[1] / dd[0] - d[1] / d[0])).toBeLessThan(0.01);
  // Inside the soft edge the disc is the core's alone: with no halo the rings there are the same.
  const bare = coreDisc('direct', CORE_I, 0, 10, left, G, night.fog, night.exposure, z());
  for (let c = 0; c < 3; c++) expect(dd[c]).toBeGreaterThanOrEqual(bare[c]);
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
  // Printed to 0.01 and bracketed on the live night (Task 3's minor): 1.88. Not CORE_I's ceiling now: today's emissive is (H5).
  console.log(`disc rule ceiling at the night, 10 m: ${ceiling.toFixed(3)} (to 0.01: ${ceiling.toFixed(2)})`);
  expect(ceiling).toBeGreaterThanOrEqual(1.87);
  expect(ceiling).toBeLessThanOrEqual(1.89);
});

// ---- Task 8: the night, tuned (C4, H5, H13, H16) --------------------------------------------------------------------------

test('the green rule (C4): the core disc\'s average at 10 m and 20 m, at its pulse\'s peak and mean, on both routes: G ≥ 1.10 R and G ≥ 1.20 B', () => {
  for (const route of ROUTES) for (const m of [10, 20]) for (const p of [1, EXHIBIT_PULSE]) {
    const c = coreDisc(route, CORE_I * p, haloAt(route) * p, m, fogLeft(m, d, FOG_TAIL), G, fog, e, [0, 0, 0]);
    expect(c[1], `${route} ${m} m`).toBeGreaterThanOrEqual(1.1 * c[0]); expect(c[1]).toBeGreaterThanOrEqual(1.2 * c[2]);
  }
});

test('High\'s route has the night\'s grade too (finishPasses, not in glow.ts\'s model): the disc rule holds through it at 10 m and 20 m', () => {
  for (const m of [10, 20]) for (const p of [1, EXHIBIT_PULSE]) {
    const left = fogLeft(m, d, FOG_TAIL);
    // The helper without the grade is coreDisc's composed disc, so it is the model's.
    const plain = composedDisc(CORE_I * p, HALO.i * p, m, left, false), model = coreDisc('composed', CORE_I * p, HALO.i * p, m, left, G, fog, e, z());
    plain.forEach((v, i) => expect(v).toBeCloseTo(model[i], 12));
    const c = composedDisc(CORE_I * p, HALO.i * p, m, left, true);
    console.log(`the Husk's disc, composed and graded, ${m} m, pulse ${p}: ${ratios(c)} (ungraded ${ratios(model)})`);
    expect(green(c), `${m} m, pulse ${p}: ${ratios(c)}`).toBe(true);
  }
});

test('the walk starts from today\'s emissive, 1.3, whether or not husk.ts still holds today\'s core: its literal, while there, must say 1.3', () => {
  expect(TODAY_EMISSIVE).toBe(1.3);
  expect(todayFrom("glow: new THREE.MeshStandardMaterial({ color: 0x1a2a18, emissive: CORE_COLOR, emissiveIntensity: 1.3, roughness: 0.4 }),")).toBe(1.3);
  expect(todayFrom('')).toBe(1.3); // after the swap's clean-up: no core material of its own
  expect(() => todayFrom('emissiveIntensity: 1.6,')).toThrow(/1\.6/);
  expect(todayFrom(readFileSync(new URL('../../../src/render/husk.ts', import.meta.url), 'utf8'))).toBe(1.3);
});

test('CORE_I is the walk\'s (H5, C4): from today\'s core emissive (render/husk.ts), down in steps of 0.05 to the first that passes the green rule on both routes', () => {
  const today = todayEmissive(), passes = (I: number): boolean => ROUTES.every((route) => [10, 20].every((m) => [1, EXHIBIT_PULSE].every((p) =>
    green(coreDisc(route, I * p, haloAt(route) * p, m, fogLeft(m, d, FOG_TAIL), G, fog, e, z())))));
  expect(today).toBeGreaterThan(0);
  let I = today;
  const walk: string[] = [];
  for (; I > 0.05 && !passes(I); I = Math.round((I - 0.05) * 100) / 100) walk.push(`${I.toFixed(2)} fails`);
  walk.push(`${I.toFixed(2)} passes`);
  console.log(`the CORE_I walk from today's emissive ${today}: ${walk.join(', ')}`);
  expect(CORE_I).toBeCloseTo(I, 9);
  expect(CORE_I).toBeLessThanOrEqual(today); // never above today's emissive
});

test('closer than 10 m the disc stays green-dominant on both routes: G > R and G > B at 2, 3 and 5 m (C4); the centre pixel is printed beside it, not bound', () => {
  for (const route of ROUTES) for (const m of [2, 3, 5]) for (const p of [1, EXHIBIT_PULSE]) {
    const left = fogLeft(m, d, FOG_TAIL);
    const c = coreDisc(route, CORE_I * p, haloAt(route) * p, m, left, G, fog, e, z());
    const centre = coreOnScreen(route, CORE_I * p, haloAt(route) * p, left, G, fog, e, z());
    console.log(`${route} ${m} m, pulse ${p}: disc ${ratios(c)}; centre ${ratios(centre)}`);
    expect(c[1], `${route} ${m} m`).toBeGreaterThan(c[0]);
    expect(c[1], `${route} ${m} m`).toBeGreaterThan(c[2]);
  }
});

test('the rule\'s reach, for the report: per route, the last whole metre out to 32 m at which the disc still passes (H16)', () => {
  for (const route of ROUTES) {
    const reach = [1, EXHIBIT_PULSE].map((p) => {
      let last = 0;
      for (let m = 10; m <= 32; m++) {
        const k = coreFade(m, d, FOG_TAIL); // the core and its halo fade by it (1 to 31.8 m)
        if (!green(coreDisc(route, CORE_I * p * k, haloAt(route) * p * k, m, fogLeft(m, d, FOG_TAIL), G, fog, e, z()))) break;
        last = m;
      }
      return last;
    });
    console.log(`the disc rule's reach, ${route}: ${reach[0]} m at the pulse's peak, ${reach[1]} m at its mean`);
    for (const r of reach) expect(r).toBeGreaterThanOrEqual(20); // H16 pins 10 m and 20 m
  }
});

test('the core is seen to about 32 m and gone by 34 m: at 32 m its centre\'s luma over the fog\'s ≥ 0.05; at 34 m and on, within 1/255 (Task 9 round 2)', () => {
  const fogOnly = acesFilmic(fog, e, [0, 0, 0]).map(srgbEncode), bare = luma(fogOnly);
  /** The core's centre `m` out over the fog's luma: the core and its halo by coreFade, then the fog's share left. */
  const over = (route: Route, p: number, m: number): number => {
    const k = coreFade(m, d, FOG_TAIL);
    return luma(coreOnScreen(route, CORE_I * p * k, haloAt(route) * p * k, fogLeft(m, d, FOG_TAIL), G, fog, e, z())) - bare;
  };
  for (const route of ROUTES) {
    for (const p of [1, EXHIBIT_PULSE]) {
      const at32 = over(route, p, 32);
      console.log(`${route}, pulse ${p}: the core's centre at 32 m is ${at32.toFixed(4)} over the fog's luma; at 33 m ${over(route, p, 33).toFixed(4)}; at 34 m ${(over(route, p, 34) * 255).toFixed(2)} /255`);
      expect(at32).toBeGreaterThanOrEqual(0.05);
      // Gone by 34 m, and on through the tail to the far plane: what the shot at 36 m shows, within 1/255.
      for (const m of [34, 34.4, 34.85, 35]) expect(Math.abs(over(route, p, m)), `${route} ${p} at ${m} m`).toBeLessThanOrEqual(1 / 255);
      // Without the core's own fade, fog first's tail alone leaves it showing at 34 m: the reason for the fade.
      const tailOnly = luma(coreOnScreen(route, CORE_I * p, haloAt(route) * p, fogLeft(34, d, FOG_TAIL), G, fog, e, z())) - bare;
      expect(tailOnly).toBeGreaterThan(1 / 255);
    }
  }
  expect(FOG_TAIL.to / d).toBeLessThan(35);
});

test('the cracks go with the core (H4, Task 9 fix round 1): at 32 to 34.5 m a crack pixel at its brightest is no brighter over the fog than the core\'s centre; from 34 m within 1/255 of the fog', () => {
  const fogOnly = acesFilmic(fog, e, [0, 0, 0]).map(srgbEncode), bare = luma(fogOnly);
  const peak = glowPeak(CRACK); // the brightest crack pixel, at the core's rim, as a share of the core's light
  /** Over the fog's luma, `m` out: the core's centre and a crack pixel at its peak share, each × `k` (the shaders' fade). */
  const over = (route: Route, p: number, m: number, crackFade: boolean): { core: number; crack: number } => {
    const k = coreFade(m, d, FOG_TAIL), left = fogLeft(m, d, FOG_TAIL);
    const core = luma(coreOnScreen(route, CORE_I * p * k, haloAt(route) * p * k, left, G, fog, e, z())) - bare;
    const crack = luma(pixelOnScreen(route, CORE_I * p * peak * (crackFade ? k : 1), 0, left, G, fog, e, z())) - bare;
    return { core, crack };
  };
  for (const route of ROUTES) for (const p of [1, EXHIBIT_PULSE]) {
    for (const m of [32, 33, 34, 34.5]) {
      const { core, crack } = over(route, p, m, true);
      expect(crack, `${route} ${p} at ${m} m`).toBeLessThanOrEqual(core + 1e-12);
      if (m >= 34) expect(Math.abs(crack), `${route} ${p} at ${m} m`).toBeLessThanOrEqual(1 / 255);
    }
    // The finding: with fog first's tail alone on the cracks (as e720924 left them), a crack outlasts the core at 34 m.
    const was = over(route, p, 34, false), was345 = over(route, p, 34.5, false);
    console.log(`${route}, pulse ${p}: a crack at its peak over the fog at 34 m, tail alone ${(was.crack * 255).toFixed(2)} /255, faded ${(over(route, p, 34, true).crack * 255).toFixed(2)} /255; at 34.5 m tail alone ${(was345.crack * 255).toFixed(2)} /255; the core's ${(was.core * 255).toFixed(2)} /255`);
    expect(was.crack).toBeGreaterThan(was.core);
  }
});

test('coreFade: 1 up to FOG_TAIL.from (31.8 m on the night, so 30 m is as it was), 0 from CORE_GONE (34 m or nearer), smooth between; 1 with no tail', () => {
  expect(CORE_GONE).toBeGreaterThan(FOG_TAIL.from);
  expect(CORE_GONE).toBeLessThan(FOG_TAIL.to); // ahead of the stone's own tail
  expect(CORE_GONE / d).toBeLessThanOrEqual(34);
  expect(CORE_GONE / d).toBeGreaterThan(33.5);
  for (const m of [0, 10, 20, 30, 31.7]) expect(coreFade(m, d, FOG_TAIL), `${m} m`).toBe(1);
  for (const m of [CORE_GONE / d, 34, 35, 60]) expect(coreFade(m, d, FOG_TAIL), `${m} m`).toBe(0);
  let last = 1;
  for (let m = 31.7; m <= 34.1; m += 0.1) {
    const k = coreFade(m, d, FOG_TAIL);
    expect(k).toBeLessThanOrEqual(last);
    last = k;
  }
  const mid = (FOG_TAIL.from + CORE_GONE) / 2 / d;
  expect(coreFade(mid, d, FOG_TAIL)).toBeCloseTo(0.5, 9);
  expect(coreFade(40, d, null)).toBe(1);
});

test('the story\'s core passes the same disc rule (C4, H13): a plain emissive sphere, its disc uniform (coreOnScreen), at 10 m and 20 m on both routes', () => {
  // Read from storyProps.ts's own core material: a change to the story's core, or to the night, fails here. A failure is
  // never answered by widening this test: it is H13's patch, offered to the story session.
  // A lower check only. The model is the core's emissive alone, a uniform disc; the game draws more, and this leaves it
  // out: the crystal is lit and faceted (MeshStandardMaterial on face normals, so the night's light and the lantern add
  // to it facet by facet), its vertex colour is its emissive green at 0.3 (CORE_CRYSTAL), and an additive glow card with no
  // hole stands over it (props.ts's glowMaterial, 0.5 to 0.8 of CORE_COLOR, 1.1 to 1.6 m). The rendered core is judged on
  // the maze look page: the story exhibits (src/dev/mazeExhibits/story*.ts), read on the crystal's own silhouette.
  const { view, core } = storyCore(), I = core.emissiveIntensity, SC: Rgb = [core.emissive.r, core.emissive.g, core.emissive.b];
  onTestFinished(() => view.dispose());
  expect(core.emissive.getHex()).toBe(CORE_COLOR);
  for (const m of [10, 20]) {
    const left = fogLeft(m, d, FOG_TAIL);
    for (const route of ROUTES) {
      const c = coreOnScreen(route, I, 0, left, SC, fog, e, z());
      console.log(`the story's core (emissive ${I}), ${route}, ${m} m: ${ratios(c)}`);
      expect(green(c), `${route} ${m} m: ${ratios(c)}`).toBe(true);
    }
    // High's: the grade (not in glow.ts's model) before OutputPass's ACES.
    const g = composedPixel(I, 0, left, SC, true);
    console.log(`the story's core (emissive ${I}), composed and graded, ${m} m: ${ratios(g)}`);
    expect(green(g), `composed and graded ${m} m: ${ratios(g)}`).toBe(true);
  }
});

test('the summed glow still holds at the tuned values: glowPeak(CRACK) ≤ 1 (H4)', () => {
  expect(glowPeak(CRACK)).toBeLessThanOrEqual(1);
  expect(glowPeak({ ...CRACK, wrap: 0 })).toBeLessThanOrEqual(1); // Low's (simple): the wrap dropped
  const s = stoneGlow(false, []);
  expect(glowPeak({ near: s[0], fall: s[1], wrap: s[2], floor: s[3] })).toBe(glowPeak(CRACK));
});

test('glow.ts\'s per-call functions allocate nothing: no array, object or closure between `// ---- per call` and `// ---- end of per call`', () => {
  const src = readFileSync('src/render/husk/pure/glow.ts', 'utf8');
  const from = src.indexOf('// ---- per call'), to = src.indexOf('// ---- end of per call');
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  const code = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const name of ['stoneGlow(', 'rootGlow(', 'glowShare(', 'glowPeak(', 'fogLeft(', 'coreFade(', 'pixelOnScreen(', 'haloA(', 'holeAt(', 'holeStretch(', 'coreOnScreen(', 'coreDisc(']) expect(code, name).toContain(name);
  expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
  expect(code).not.toMatch(/\breturn\s*[[{]/);
  expect(code).not.toMatch(/[=(,:?]\s*\[/);
  expect(code).not.toMatch(/[=(,:?]\s*\{/);
});
