import { expect, test } from 'vitest';
import { BASE_PATHS, BASE_PROPS, footprint } from '../../../src/core/baseLayout';
import { mulberry32 } from '../../../src/core/rng';
import { LOOK_DEVICE } from '../../../src/dev/look';
import {
  BLADE, FLOWER, FORWARD, GRASS, MADE, MASK_CUT, NEAR, NEAR_WIDTH, SEED_HASH, TROD_CUT, TROD_HEIGHT, WORN_CUT, WORN_HEIGHT,
  WORN_THIN, bladeAt, bladeFade, bladeHeight, bladeSpot, flowerPatch, flowerShape, flowerShows, grassDraw, grassInReach,
  grownShare, hash12, maskShare, maskTexel, maskUv, pathDistance, seedHash, tileCentre, trodPress, troddenShare, wornShare,
  wornStands, type GrassTiers,
} from '../../../src/render/base/pure/grassField';
import { TROD_RADIUS, trodAt } from '../../../src/render/base/pure/trodden';
import { MASK_SPAN, YARD_HALF } from '../../../src/render/gfx/paint/baseMask';
import { paintAll } from '../../../src/render/gfx/painters';
import { presetValues } from '../../../src/render/gfx/settings';

// The grass's vertex-shader arithmetic, in JS (grass.ts says the same in GLSL, line for line).

test('a blade keeps its place in the world while the tile slides', () => {
  for (const [ex, ez] of [[0, 6], [3.7, -11.2], [-40, 22]]) for (const seed of [[0.1, 0.9], [0.5, 0.5], [0.99, 0.01]]) {
    const c = tileCentre(ex, ez, 0, -1, 20), p = bladeSpot(seed[0], seed[1], c.x, c.z, 20);
    expect(Math.abs(p.x - c.x)).toBeLessThanOrEqual(20); expect(Math.abs(p.z - c.z)).toBeLessThanOrEqual(20);
    const k = (p.x - seed[0] * 40) / 40; expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-9);   // seed × side, plus whole tiles
  }
});

test('a hard cut: the grass is round the new eye at once, from the eye alone (Review Focus 2)', () => {
  const far = tileCentre(500, -300, 1, 0, 20), p = bladeSpot(0.3, 0.7, far.x, far.z, 20);
  expect(Math.hypot(p.x - far.x, p.z - far.z)).toBeLessThanOrEqual(20 * Math.SQRT2);
  expect(bladeSpot(0.3, 0.7, far.x, far.z, 20)).toEqual(p);
  expect(far).toEqual({ x: 500 + 20 * FORWARD, z: -300 });
});

test('blades fade out before the edge', () => {
  expect(bladeFade(14, 20)).toBe(1); expect(bladeFade(20, 20)).toBe(0); expect(bladeFade(25, 20)).toBe(0); expect(bladeFade(18, 20)).toBeGreaterThan(0);
});

test('out in the maze the grass is out of reach', () => {
  expect(grassInReach(0, 6, 20)).toBe(true); expect(grassInReach(YARD_HALF + 23, 0, 20)).toBe(true); expect(grassInReach(YARD_HALF + 25, 0, 20)).toBe(false);
});

test('what each Grass density draws in its main tile, and each Detail distance in the near tier round the eye', () => {
  expect(GRASS).toEqual({ short: { blades: 9000, radius: 8, flowers: false }, normal: { blades: 41_520, radius: 20, flowers: true }, dense: { blades: 83_040, radius: 28, flowers: true } });
  expect(NEAR).toEqual({ near: { blades: 1_260, radius: 3 }, medium: { blades: 2_240, radius: 4 }, far: { blades: 6_480, radius: 6 } });
  // Blades to a square metre of the near tier's tile: about 35 (Low and Medium) and 45 (High and Ultra), 3.4 cm wide.
  const perM2 = (t: { blades: number; radius: number }): number => t.blades / (2 * t.radius) ** 2;
  expect(perM2(NEAR.near)).toBeCloseTo(35, 6); expect(perM2(NEAR.medium)).toBeCloseTo(35, 6); expect(perM2(NEAR.far)).toBeCloseTo(45, 6);
  expect(NEAR_WIDTH).toBe(0.034);
  // The main tile's ultra is High's twice over, as before; made once, enough for the most any setting draws.
  expect(GRASS.dense.blades).toBe(2 * GRASS.normal.blades);
  expect(MADE).toBe(GRASS.dense.blades + NEAR.far.blades);
});

test('each preset\'s grass: instances and triangles, High\'s no more than before (240,000), Ultra\'s within 480,000', () => {
  const of = (p: 'low' | 'medium' | 'high' | 'ultra') => {
    const v = presetValues(p, LOOK_DEVICE), d = grassDraw(v.grass, v.detail);
    return { ...d, triangles: d.blades * (d.short ? 3 : 5) };
  };
  expect(of('low')).toEqual({ near: 1_260, nearRadius: 3, main: 9_000, radius: 8, blades: 10_260, flowers: false, short: true, triangles: 30_780 });
  expect(of('medium')).toEqual({ near: 2_240, nearRadius: 4, main: 41_520, radius: 20, blades: 43_760, flowers: true, short: false, triangles: 218_800 });
  expect(of('high')).toEqual({ near: 6_480, nearRadius: 6, main: 41_520, radius: 20, blades: 48_000, flowers: true, short: false, triangles: 240_000 });
  expect(of('ultra')).toEqual({ near: 6_480, nearRadius: 6, main: 83_040, radius: 28, blades: 89_520, flowers: true, short: false, triangles: 447_600 });
  // Every setting draws within what is made.
  for (const g of ['short', 'normal', 'dense'] as const) for (const d of ['near', 'medium', 'far'] as const) {
    expect(grassDraw(g, d).blades).toBeLessThanOrEqual(MADE);
  }
});

/** The tiers of a preset: High's, and Low's. */
const HIGH_TIERS: GrassTiers = { near: NEAR.far.blades, nearRadius: NEAR.far.radius, radius: GRASS.normal.radius };
const LOW_TIERS: GrassTiers = { near: NEAR.near.blades, nearRadius: NEAR.near.radius, radius: GRASS.short.radius };

/**
 * Where instance `index` of `seed` stands for an eye at (ex, ez) looking along (fx, fz) on the ground, and how far it is
 * grown: bladeAt, as the shader has it.
 */
function blade(index: number, tiers: GrassTiers, seed: readonly [number, number], ex: number, ez: number, fx: number, fz: number) {
  const b = bladeAt(index, seed[0], seed[1], ex, ez, fx, fz, tiers);
  return { x: b.x, z: b.z, grown: b.fade };
}

/** The same spot (bladeSpot is worked out afresh from a moved tile, so it agrees to rounding). */
const same = (a: { x: number; z: number }, b: { x: number; z: number }): boolean => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;

const seeds = (n: number): [number, number][] => {
  const rng = mulberry32(9);
  return Array.from({ length: n }, () => [rng(), rng()] as [number, number]);
};

test('P10: the fade is measured from the tile centre, so a blade is none at every edge of the tile, where it changes sides', () => {
  for (const r of [8, 20, 28]) {
    const c = tileCentre(3, 6, 0, -1, r);
    for (let k = 0; k <= 40; k++) {
      const t = -r + (2 * r * k) / 40;
      for (const [x, z] of [[c.x - r, c.z + t], [c.x + r, c.z + t], [c.x + t, c.z - r], [c.x + t, c.z + r]]) {
        expect(bladeFade(Math.hypot(x - c.x, z - c.z), r), `${x}, ${z}`).toBe(0);
      }
    }
    // The tile's trailing edge is only (1 - FORWARD) × r behind the eye: a fade from the eye would leave a blade there
    // standing as it jumps to the leading edge.
    expect((1 - FORWARD) * r).toBeLessThan(0.75 * r);
  }
});

/**
 * Follows `all` blades over the eyes `eyes` (x, z, forward x, forward z), frame by frame: the most any grew or shrank in a
 * frame at the same spot, the most any stood at as it changed sides, and how many times one did.
 */
function follow(
  all: readonly (readonly [number, number])[], eyes: readonly (readonly [number, number, number, number])[], index: number, tiers: GrassTiers,
) {
  let step = 0, atWrap = 0, wraps = 0;
  let was = all.map((s) => blade(index, tiers, s, ...eyes[0]));
  for (const eye of eyes.slice(1)) {
    const now = all.map((s) => blade(index, tiers, s, ...eye));
    for (let i = 0; i < now.length; i++) {
      const b = now[i], p = was[i];
      if (same(b, p)) step = Math.max(step, Math.abs(b.grown - p.grown));
      else {
        wraps++;
        atWrap = Math.max(atWrap, p.grown, b.grown);
      }
    }
    was = now;
  }
  return { step, atWrap, wraps };
}

test('turning round on the spot, no blade pops in either tier: each grows or shrinks a little a step, and changes sides only when it is none', () => {
  const all = seeds(1500), eyes: [number, number, number, number][] = [];
  for (let deg = 0; deg <= 360; deg += 0.5) eyes.push([0, 6, Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)]);
  const cases: [string, number, GrassTiers][] = [];
  for (const [g, d] of [['short', 'near'], ['normal', 'medium'], ['normal', 'far'], ['dense', 'far']] as const) {
    const t = grassDraw(g, d), tiers = { near: t.near, nearRadius: t.nearRadius, radius: t.radius };
    cases.push([`${g}/${d} near`, 0, tiers], [`${g}/${d} main`, t.near, tiers]);
  }
  for (const [name, index, tiers] of cases) {
    const f = follow(all, eyes, index, tiers);
    expect(f.step, name).toBeLessThan(0.03);
    expect(f.atWrap, name).toBeLessThan(0.01);
    expect(f.wraps, name).toBeGreaterThan(0);
  }
});

test('walking out across the yard, no blade pops either, in either tier', () => {
  const eyes: [number, number, number, number][] = [];
  for (let k = 0; k <= 600; k++) eyes.push([0.06 * k, 6 - 0.08 * k, 0.6, -0.8]);
  for (const index of [0, HIGH_TIERS.near]) {
    const f = follow(seeds(1500), eyes, index, HIGH_TIERS), r = index === 0 ? HIGH_TIERS.nearRadius : HIGH_TIERS.radius;
    // A step of 0.1 m (a run, at 60 frames a second) grows or shrinks a blade at most as smoothstep's steepest slope, 1.5
    // over the fade band's width, (1 - FADE_FROM) r, allows: 0.1 of its height in the near tier, 0.03 in the main.
    expect(f.step).toBeLessThan((1.5 * 0.1) / (0.25 * r) + 0.001);
    expect(f.atWrap).toBeLessThan(0.01);
    expect(f.wraps).toBeGreaterThan(index === 0 ? 2000 : 500);
  }
});

test('P10 in each tier: the first `near` instances stand in the near tile, the rest in the main one, each none at its own edges', () => {
  for (const tiers of [HIGH_TIERS, LOW_TIERS]) for (const [index, r] of [[0, tiers.nearRadius], [tiers.near - 1, tiers.nearRadius], [tiers.near, tiers.radius], [MADE - 1, tiers.radius]]) {
    const eye = [3, 6, 0.6, -0.8] as const, c = tileCentre(eye[0], eye[1], eye[2], eye[3], r);
    for (const sd of seeds(400)) {
      const b = bladeAt(index, sd[0], sd[1], ...eye, tiers);
      expect(b.near).toBe(index < tiers.near);
      // In its own tile, round its own centre, and faded by its distance from that centre.
      expect(Math.abs(b.x - c.x)).toBeLessThanOrEqual(r + 1e-9); expect(Math.abs(b.z - c.z)).toBeLessThanOrEqual(r + 1e-9);
      expect(b.fade).toBe(bladeFade(Math.hypot(b.x - c.x, b.z - c.z), r));
      if (Math.max(Math.abs(b.x - c.x), Math.abs(b.z - c.z)) > r - 1e-6) expect(b.fade).toBe(0);
    }
  }
});

test('a fade measured from the eye, not the tile centre, would pop blades at the trailing edge', () => {
  // follow()'s atWrap, with the fade measured from the eye: blades jump from the trailing edge, (1 - FORWARD) r behind the
  // eye, while still partly grown. The real bladeAt (tested above) keeps them none there.
  const r = GRASS.normal.radius, all = seeds(1500);
  let atWrap = 0;
  const fromEye = (sd: readonly [number, number], ex: number, ez: number, fx: number, fz: number) => {
    const c = tileCentre(ex, ez, fx, fz, r), p = bladeSpot(sd[0], sd[1], c.x, c.z, r);
    return { x: p.x, z: p.z, grown: bladeFade(Math.hypot(p.x - ex, p.z - ez), r) };
  };
  let was = all.map((sd) => fromEye(sd, 0, 6, 0, -1));
  for (let k = 1; k <= 200; k++) {
    const now = all.map((sd) => fromEye(sd, 0, 6 - 0.1 * k, 0, -1));
    for (let i = 0; i < now.length; i++) if (!same(now[i], was[i])) atWrap = Math.max(atWrap, was[i].grown, now[i].grown);
    was = now;
  }
  expect(atWrap).toBeGreaterThan(0.5);
});

test('the tile leads the eye by the forward on the ground, shrinking smoothly to the eye as the view turns straight down', () => {
  expect(tileCentre(2, 3, 0, -1, 20)).toEqual({ x: 2, z: 3 - 20 * FORWARD });
  // Looking 80° down, the forward's ground part is cos 80°: the centre comes in, it does not jump.
  const down = tileCentre(2, 3, 0, -Math.cos((80 * Math.PI) / 180), 20);
  expect(down.z).toBeCloseTo(3 - 20 * FORWARD * Math.cos((80 * Math.PI) / 180), 12);
  expect(tileCentre(2, 3, 0, 0, 20)).toEqual({ x: 2, z: 3 });
});

test('the mask: a blade stands as tall as the share where it is, none below MASK_CUT[0], rising to the whole share by MASK_CUT[1]', () => {
  expect(MASK_CUT).toEqual([0.45, 0.5]);
  expect(maskShare(0)).toBe(0);
  expect(maskShare(0.3)).toBe(0);
  expect(maskShare(0.45)).toBe(0);
  expect(maskShare(0.475)).toBeGreaterThan(0);
  expect(maskShare(0.475)).toBeLessThan(0.475);
  for (const s of [0.5, 0.55, 0.8, 1]) expect(maskShare(s)).toBe(s);
  let last = 0;
  for (let s = 0; s <= 1; s += 0.01) {
    expect(maskShare(s)).toBeGreaterThanOrEqual(last);
    last = maskShare(s);
  }
  expect(maskUv(0, 0)).toEqual({ u: 0.5, v: 0.5 });
  expect(maskUv(MASK_SPAN / 2, -MASK_SPAN / 2)).toEqual({ u: 1, v: 0 });
});

/** The painted mask read as the vertex shader reads it: filtered (bilinear, at LOD 0, between texel centres), and the texel itself. */
const MASK = paintAll('basemask@256'), N = 256;
const texel = (i: number, j: number): number => MASK[(((j % N) + N) % N * N + (((i % N) + N) % N)) * 4] / 255;
function sampled(x: number, z: number): number {
  const { u, v } = maskUv(x, z), su = u * N - 0.5, sv = v * N - 0.5, i = Math.floor(su), j = Math.floor(sv), fu = su - i, fv = sv - j;
  const top = texel(i, j) * (1 - fu) + texel(i + 1, j) * fu, bottom = texel(i, j + 1) * (1 - fu) + texel(i + 1, j + 1) * fu;
  return top * (1 - fv) + bottom * fv;
}
const own = (x: number, z: number): number => {
  const t = maskTexel(x, z, N);
  return texel(t.i, t.j);
};
/** The share a blade at (x, z) grows at, as the shader has it. */
const grows = (x: number, z: number): number => grownShare(own(x, z), sampled(x, z));

test('the texel a spot stands in', () => {
  expect(maskTexel(0, 0, 256)).toEqual({ i: 128, j: 128 });
  expect(maskTexel(-MASK_SPAN / 2, -MASK_SPAN / 2, 256)).toEqual({ i: 0, j: 0 });
  expect(maskTexel(MASK_SPAN / 2 - 1e-6, MASK_SPAN / 2 - 1e-6, 256)).toEqual({ i: 255, j: 255 });
  expect(maskTexel(MASK_SPAN / 2, 0, 256).i).toBe(255); // the far edge is the last texel's
  expect(maskTexel(1, 1, 1)).toEqual({ i: 0, j: 0 }); // the stand-in's one texel
  expect(grownShare(0, 0.9)).toBe(0);
  expect(grownShare(0.6, 0.9)).toBe(0.9);
  expect(grownShare(0.6, 0.4)).toBe(0);
});

/** From `a` to `b` every `step`, both ends included. */
const steps = (a: number, b: number, step: number): number[] => {
  const n = Math.ceil((b - a) / step), out: number[] = [];
  for (let k = 0; k <= n; k++) out.push(Math.min(b, a + k * step));
  return out;
};

test('P7: no blade stands on any footprint, though a 0.625 m texel is wider than the 0.25 m grow round it', () => {
  let cutAlone = 0, worst = 0;
  for (const p of BASE_PROPS) {
    const b = footprint(p);
    const at = (x: number, z: number): void => {
      if (maskShare(sampled(x, z)) > 0) cutAlone++;
      worst = Math.max(worst, grows(x, z));
    };
    // Every 2 cm over the footprint, its edges just inside, out to the deepest a texel reaches in.
    const xs = steps(b.minX + 1e-6, b.maxX - 1e-6, 0.02), zs = steps(b.minZ + 1e-6, b.maxZ - 1e-6, 0.02);
    for (const x of xs) for (const z of zs) if (Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z) <= 0.7) at(x, z);
  }
  expect(worst).toBe(0);
  // The cut of the filtered share alone would stand blades a little in from some footprints' edges and corners: its own
  // texel's being bare is what keeps them off.
  expect(cutAlone).toBeGreaterThan(0);
});

test('and grass grows where the mask says it does, a little in from where it is bare', () => {
  let grown = 0, all = 0;
  for (let x = -YARD_HALF + 1; x < YARD_HALF; x += 2.3) for (let z = -YARD_HALF + 1; z < YARD_HALF; z += 2.3) {
    all++;
    if (grows(x, z) >= 0.5) grown++;
  }
  expect(grown / all).toBeGreaterThan(0.5);
  // Out beside a building, the grass begins within a metre of its wall.
  const cook = BASE_PROPS.find((p) => p.id === 'cookhouse')!, b = footprint(cook);
  let d = 0;
  while (grows(cook.x + 1.3, b.maxZ + d) === 0 && d < 3) d += 0.02;
  expect(d).toBeLessThan(1);
});

test('a blade is (0.24 + 0.4 × patch) m tall at the whole share and fade, and none at either none', () => {
  expect(BLADE).toEqual({ width: 0.05, bend: 0.16, lean: 0.2, least: 0.24, more: 0.4, normal: [0, 0.94, 0.34] });
  expect(bladeHeight(0, 1, 1)).toBeCloseTo(0.24, 12);
  expect(bladeHeight(1, 1, 1)).toBeCloseTo(0.64, 12);
  expect(bladeHeight(0.5, 0.8, 0.5)).toBeCloseTo(0.44 * 0.8 * 0.5, 12);
  expect(bladeHeight(1, 0, 1)).toBe(0);
  expect(bladeHeight(1, 1, 0)).toBe(0);
});

test('the trodden mask\'s share is cut: none below 0.4, whole from 0.6, a half at the stamp\'s half (its disc\'s radius)', () => {
  expect(TROD_CUT).toEqual([0.4, 0.6]);
  expect(troddenShare(0)).toBe(0);
  expect(troddenShare(0.4)).toBe(0);
  expect(troddenShare(0.6)).toBe(1);
  expect(troddenShare(1)).toBe(1);
  expect(troddenShare(trodAt(TROD_RADIUS))).toBeCloseTo(0.5, 12); // the worn path's edge is the disc's radius
  for (let s = 0; s < 1; s += 0.01) expect(troddenShare(s + 0.01)).toBeGreaterThanOrEqual(troddenShare(s));
});

test('a trodden texel shortens the blade: pressed to TROD_HEIGHT (25 %) of its height where trodden, the share between, none where not', () => {
  expect(TROD_HEIGHT).toBe(0.25);
  expect([trodPress(0), trodPress(1), trodPress(0.5)]).toEqual([1, 0.25, 0.625]);
  for (const patch of [0, 0.3, 1]) {
    // Untrodden: as before. A trodden texel (the stamp whole there): a quarter.
    expect(bladeHeight(patch, 1, 1, troddenShare(0))).toBe(bladeHeight(patch, 1, 1));
    expect(bladeHeight(patch, 1, 1, troddenShare(1))).toBeCloseTo(0.25 * bladeHeight(patch, 1, 1), 12);
    expect(bladeHeight(patch, 0.8, 0.5, troddenShare(1))).toBeCloseTo(0.25 * (0.24 + 0.4 * patch) * 0.8 * 0.5, 12);
  }
  expect(bladeHeight(1, 1, 1, 1)).toBeCloseTo(0.16, 12); // the tallest blade, trodden: 0.16 m, its bend (0.16 m) kept, so it lies over
  expect(bladeHeight(0, 1, 1, 1)).toBeCloseTo(0.06, 12);
  expect(BLADE.bend).toBe(0.16);
});

test('the yard\'s own wear is cut lower, in the same mask: none below 0.12, a well-worn way\'s from 0.34, which is under the trail\'s cut', () => {
  expect(WORN_CUT).toEqual([0.12, 0.34]);
  expect(WORN_CUT[1]).toBeLessThan(TROD_CUT[0]); // worn through before trodden at all: the two never fight over a blade
  expect(wornShare(0)).toBe(0);
  expect(wornShare(0.12)).toBe(0);
  expect(wornShare(0.34)).toBe(1);
  expect(wornShare(0.23)).toBeCloseTo(0.5, 12);
  for (let s = 0; s < 1; s += 0.01) {
    expect(wornShare(s + 0.01)).toBeGreaterThanOrEqual(wornShare(s));
    if (troddenShare(s) > 0) expect(wornShare(s), `${s}`).toBe(1); // ground the trail treads is worn ground
  }
  // The trail's stamp is worn a pace out from where it is trodden: its path has a shoulder (pure/trodden's trodAt).
  let trodTo = 0, wornTo = 0;
  for (let d = 0; d < 2; d += 0.01) {
    if (troddenShare(trodAt(d)) > 0) trodTo = d;
    if (wornShare(trodAt(d)) > 0) wornTo = d;
  }
  expect(wornTo - trodTo).toBeGreaterThan(0.25);
  expect(wornTo - trodTo).toBeLessThan(0.5);
});

test('a worn blade stands at WORN_HEIGHT (a half) of its height, the share between; under the trail it is pressed to TROD_HEIGHT whatever the wear', () => {
  expect(WORN_HEIGHT).toBe(0.5);
  expect([trodPress(0, 0), trodPress(0, 1), trodPress(0, 0.5)]).toEqual([1, 0.5, 0.75]);
  for (const worn of [0, 0.3, 1]) expect(trodPress(1, worn)).toBeCloseTo(0.25, 12); // the trail reads the same over worn ground
  expect(trodPress(0.5, 1)).toBeCloseTo(0.375, 12);
  expect(TROD_HEIGHT).toBeLessThan(WORN_HEIGHT); // worn grass still stands over the trail's
  for (const patch of [0, 0.3, 1]) {
    expect(bladeHeight(patch, 1, 1, 0, 0)).toBe(bladeHeight(patch, 1, 1));
    expect(bladeHeight(patch, 1, 1, 0, wornShare(0.36))).toBeCloseTo(0.5 * bladeHeight(patch, 1, 1), 12);
    expect(bladeHeight(patch, 0.8, 0.5, troddenShare(1), wornShare(1))).toBeCloseTo(0.25 * (0.24 + 0.4 * patch) * 0.8 * 0.5, 12);
  }
});

test('...and is one of fewer: WORN_THIN (55 %) of the blades are gone from a well-worn way, the darkest first, none from under the trail', () => {
  expect(WORN_THIN).toBe(0.55);
  let stand = 0, half = 0;
  for (let k = 0; k < 1000; k++) {
    const shade = (k + 0.5) / 1000; // the fraction of aSeed.w, even in [0, 1)
    expect(wornStands(0, 0, shade)).toBe(true); // fresh ground: every blade
    expect(wornStands(1, 1, shade)).toBe(true); // under the trail's press: every blade, lying down
    expect(wornStands(0.3, 1, shade)).toBe(true);
    if (wornStands(1, 0, shade)) stand++;
    if (wornStands(0.5, 0, shade)) half++;
    if (!wornStands(1, 0, shade)) expect(shade).toBeLessThan(WORN_THIN); // the darkest go: what is left is paler
  }
  expect(stand).toBe(450);
  expect(half).toBe(725);
});

test('no flower stands on ground worn at all (so none where the path is trodden), though it would elsewhere', () => {
  let tried = 0;
  for (let x = -70; x < 70 && tried < 50; x += 0.37) for (let z = -70; z < 70 && tried < 50; z += 0.41) {
    if (!flowerShows(true, false, true, 0.8, x, z)) continue;
    tried++;
    expect(flowerShows(true, false, true, 0.8, x, z, 0)).toBe(true);
    expect(flowerShows(true, false, true, 0.8, x, z, wornShare(0.12))).toBe(true); // under the worn cut: fresh ground
    expect(flowerShows(true, false, true, 0.8, x, z, wornShare(0.13))).toBe(false);
    expect(flowerShows(true, false, true, 0.8, x, z, wornShare(0.41))).toBe(false); // the trail's
    expect(flowerShows(true, false, true, 0.8, x, z, 1)).toBe(false);
  }
  expect(tried).toBe(50);
});

test('hash12: Dave Hoskins\' hash, no sine, evenly in [0, 1)', () => {
  const buckets = new Array(10).fill(0);
  for (let i = 0; i < 200; i++) for (let j = 0; j < 100; j++) {
    const h = hash12(i * 1.37 - 80, j * 2.11 + 3);
    expect(h >= 0 && h < 1).toBe(true);
    buckets[Math.floor(h * 10)]++;
  }
  for (const b of buckets) expect(Math.abs(b / 20_000 - 0.1)).toBeLessThan(0.01);
  // GLSL: vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z);
  const fr = (x: number): number => x - Math.floor(x);
  const p3 = [fr(0.4 * 0.1031), fr(0.7 * 0.1031), fr(0.4 * 0.1031)];
  const d = p3[0] * (p3[1] + 33.33) + p3[1] * (p3[2] + 33.33) + p3[2] * (p3[0] + 33.33);
  expect(hash12(0.4, 0.7)).toBeCloseTo(fr((p3[0] + d + p3[1] + d) * (p3[2] + d)), 12);
});

test('(Minor d) a blade\'s turn, tilt and dry tone are its own draws from its seed\'s x and z, not from its height\'s hash', () => {
  // seedHash takes the seed's x and z alone: a tall blade and a short one at the same spot would turn alike, and blades of
  // a height do not.
  expect(Object.keys(SEED_HASH).sort()).toEqual(['dry', 'size', 'tiltX', 'tiltZ', 'tone', 'yaw']);
  const rng = mulberry32(4), n = 20_000, draws: Record<string, number[]> = {};
  const height: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = rng(), z = rng(), h = rng();
    height.push(h);
    for (const k of Object.keys(SEED_HASH) as (keyof typeof SEED_HASH)[]) (draws[k] ??= []).push(seedHash(x, z, k));
  }
  const corr = (a: number[], b: number[]): number => {
    const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
    return ab / Math.sqrt(aa * bb);
  };
  const keys = Object.keys(draws);
  for (const k of keys) {
    const mean = draws[k].reduce((s, v) => s + v, 0) / n;
    expect(Math.abs(mean - 0.5), k).toBeLessThan(0.01);
    expect(Math.abs(corr(draws[k], height)), k).toBeLessThan(0.03);
    for (const k2 of keys) if (k2 > k) expect(Math.abs(corr(draws[k], draws[k2])), `${k} ${k2}`).toBeLessThan(0.03);
  }
});

test('the flowers: a stem and a small diamond head, in patches, one candidate blade in FLOWER.every, clear of the paths', () => {
  expect(FLOWER).toEqual({ every: 12, patch: 0.55, noise: 0.2, clear: 1.6, head: 0.06, stem: 0.005, least: 0.3, more: 0.2 });
});

test('pathDistance: how far a spot is from the nearest of BASE_PATHS, 0 on one', () => {
  expect(pathDistance(0, 20)).toBe(0);                    // on the cross path
  expect(pathDistance(-20, 2)).toBe(0);
  expect(pathDistance(-6, 30)).toBeCloseTo(2, 12);         // 2 m west of the cross path's edge
  const cross = BASE_PATHS[0];
  expect(pathDistance(cross.maxX + 1.25, -60)).toBeCloseTo(1.25, 12);
  // Its distance is the nearest box's, corners included.
  for (let k = 0; k < 500; k++) {
    const x = -70 + (k * 37) % 140, z = -70 + (k * 53) % 140;
    const want = Math.min(...BASE_PATHS.map((b) => Math.hypot(Math.max(0, b.minX - x, x - b.maxX), Math.max(0, b.minZ - z, z - b.maxZ))));
    expect(pathDistance(x, z)).toBeCloseTo(want, 9);
  }
});

test('flowerPatch: smooth value noise, about 5 m patches, a third or so of the yard over FLOWER.patch', () => {
  let over = 0, all = 0, jump = 0;
  for (let x = -70; x < 70; x += 0.9) for (let z = -70; z < 70; z += 1.1) {
    const n = flowerPatch(x, z);
    expect(n >= 0 && n <= 1).toBe(true);
    all++;
    if (n >= FLOWER.patch) over++;
    jump = Math.max(jump, Math.abs(flowerPatch(x + 0.1, z) - n), Math.abs(flowerPatch(x, z + 0.1) - n));
  }
  expect(over / all).toBeGreaterThan(0.2); expect(over / all).toBeLessThan(0.5);
  expect(jump).toBeLessThan(0.05); // no edges: a patch fades in and out
  // Its lattice is 1 / FLOWER.noise = 5 m: spots 25 m apart are as good as unrelated, spots 1 m apart near alike.
  let near = 0, far = 0;
  for (let k = 0; k < 2000; k++) {
    const x = -60 + (k * 7.31) % 120, z = -60 + (k * 3.17) % 120, n = flowerPatch(x, z);
    near += Math.abs(flowerPatch(x + 1, z) - n); far += Math.abs(flowerPatch(x + 25, z + 25) - n);
  }
  expect(near / 2000).toBeLessThan(0.08); expect(far / 2000).toBeGreaterThan(0.15);
});

test('flowerShows: only a candidate of the main tier with flowers on, where grass grows, in a patch, 1.6 m or more from a path', () => {
  const on = { candidate: true, near: false, flowersOn: true, share: 0.8 };
  let shown = 0, all = 0;
  for (let x = -70; x < 70; x += 0.37) for (let z = -70; z < 70; z += 0.41) {
    const yes = flowerShows(on.candidate, on.near, on.flowersOn, grows(x, z), x, z);
    all++;
    if (!yes) continue;
    shown++;
    expect(pathDistance(x, z), `${x}, ${z}`).toBeGreaterThanOrEqual(FLOWER.clear);
    expect(flowerPatch(x, z)).toBeGreaterThanOrEqual(FLOWER.patch);
    expect(grows(x, z)).toBeGreaterThan(0);
    expect(flowerShows(false, false, true, grows(x, z), x, z)).toBe(false);
    expect(flowerShows(true, true, true, grows(x, z), x, z)).toBe(false);
    expect(flowerShows(true, false, false, grows(x, z), x, z)).toBe(false);
  }
  // In patches: some fifth or so of the yard's spots could flower, not all and not none.
  expect(shown / all).toBeGreaterThan(0.1); expect(shown / all).toBeLessThan(0.35);
});

test('a flower\'s shape in the blade\'s seven vertices: a thin stem from the foot, then a diamond head, FLOWER.head across', () => {
  const head = 0.4, size = FLOWER.head, v = [0, 1, 2, 3, 4, 5, 6].map((i) => flowerShape(i, head, size));
  const stem = FLOWER.stem;
  expect(v[0]).toEqual([-stem / 2, 0]); expect(v[1]).toEqual([stem / 2, 0]);     // the stem's foot
  expect(v[2]).toEqual([0, head - size / 2]); expect(v[3]).toEqual([0, head - size / 2]); // the head's foot: the stem's top
  expect(v[4]).toEqual([-size / 2, head]); expect(v[5]).toEqual([size / 2, head]);   // its sides
  expect(v[6]).toEqual([0, head + size / 2]);                                        // its top
  expect(v[5][0] - v[4][0]).toBeCloseTo(0.06, 12);
  // Smaller, the stem thins with the head, so a flower fading at the tile's edge is none at none.
  expect(flowerShape(1, 0, 0)).toEqual([0, 0]);
  expect(flowerShape(1, head, size / 2)[0]).toBeCloseTo(stem / 4, 12);
});

test('High\'s flowers round the spawn: hundreds, in patches, none near the paths', () => {
  const t = grassDraw('normal', 'far'), rng = mulberry32(21);
  let shown = 0;
  const eye = [0, 6, 0, -1] as const;
  for (let i = 0; i < t.blades; i++) {
    const x = rng(), z = rng(), b = bladeAt(i, x, z, ...eye, { near: t.near, nearRadius: t.nearRadius, radius: t.radius });
    if (i % FLOWER.every !== 0 || b.fade === 0) continue;
    if (flowerShows(true, b.near, t.flowers, grows(b.x, b.z), b.x, b.z)) shown++;
  }
  expect(shown).toBeGreaterThan(150); expect(shown).toBeLessThan(1200);
});
