import { expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../../src/core/baseLayout';
import { mulberry32 } from '../../../src/core/rng';
import {
  BLADE, FORWARD, GRASS, MASK_CUT, bladeFade, bladeHeight, bladeSpot, grassInReach, grownShare, maskShare, maskTexel, maskUv,
  tileCentre,
} from '../../../src/render/base/pure/grassField';
import { MASK_SPAN, YARD_HALF } from '../../../src/render/gfx/paint/baseMask';
import { paintAll } from '../../../src/render/gfx/painters';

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

test('what each density draws', () => expect(GRASS).toEqual({ short: { blades: 9000, radius: 8, flowers: false }, normal: { blades: 48000, radius: 20, flowers: true }, dense: { blades: 96000, radius: 28, flowers: true } }));

/** Where a blade of `seed` stands for an eye at (ex, ez) looking along (fx, fz) on the ground, and how far it is grown. */
function blade(seed: readonly [number, number], ex: number, ez: number, fx: number, fz: number, r: number) {
  const c = tileCentre(ex, ez, fx, fz, r), p = bladeSpot(seed[0], seed[1], c.x, c.z, r);
  return { x: p.x, z: p.z, grown: bladeFade(Math.hypot(p.x - c.x, p.z - c.z), r) };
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
function follow(all: readonly (readonly [number, number])[], eyes: readonly (readonly [number, number, number, number])[], r: number) {
  let step = 0, atWrap = 0, wraps = 0;
  let was = all.map((s) => blade(s, ...eyes[0], r));
  for (const eye of eyes.slice(1)) {
    const now = all.map((s) => blade(s, ...eye, r));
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

test('turning round on the spot, no blade pops: each grows or shrinks a little a step, and changes sides only when it is none', () => {
  const all = seeds(1500), eyes: [number, number, number, number][] = [];
  for (let deg = 0; deg <= 360; deg += 0.5) eyes.push([0, 6, Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)]);
  for (const r of [GRASS.short.radius, GRASS.normal.radius, GRASS.dense.radius]) {
    const f = follow(all, eyes, r);
    expect(f.step, `radius ${r}`).toBeLessThan(0.03);
    expect(f.atWrap, `radius ${r}`).toBeLessThan(0.01);
    expect(f.wraps, `radius ${r}`).toBeGreaterThan(0);
  }
});

test('walking out across the yard, no blade pops either', () => {
  const eyes: [number, number, number, number][] = [];
  for (let k = 0; k <= 600; k++) eyes.push([0.06 * k, 6 - 0.08 * k, 0.6, -0.8]);
  const f = follow(seeds(1500), eyes, GRASS.normal.radius);
  expect(f.step).toBeLessThan(0.03);
  expect(f.atWrap).toBeLessThan(0.01);
  expect(f.wraps).toBeGreaterThan(500);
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
