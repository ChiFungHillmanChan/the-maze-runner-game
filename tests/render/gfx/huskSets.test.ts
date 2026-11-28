import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { HUSK_SETS, STONE_C, huskStonePainter, rootPainter } from '../../../src/render/gfx/paint/huskSets';
import { standIns, type Texel, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { SETS, setKey, setKeys } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';

// The Husk's texture sets: option C's ("Cracked monolith") stone and root, ported from the approved mockup's painters
// script (mockup-husks.html: vor, huskStonePainter, rootPainter, HUSK_STONE, paint), run here from its source.

type Painter = (u: number, v: number, o: Record<string, number>) => void;
interface Stone { M: number; big: number; bigW: number; fine: number; fineW: number; strata: number; lichen: number; pal: number[] }
interface Mockup {
  paint(size: number, painter: Painter, depthM: number, tileM: number, aoK: readonly number[]): { albedo: Uint8Array; normal: Uint8Array; orm: Uint8Array };
  huskStonePainter(seed: number, P: Stone): Painter;
  rootPainter(seed: number): Painter;
  HUSK_STONE: Record<string, Stone>;
}
// From its `function mulberry32` to its `self.onmessage`: the mockup's noise, paint and painters, byte for byte.
const mockup = ((): Mockup => {
  const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-husks.html', import.meta.url), 'utf8');
  const a = html.indexOf('function mulberry32'), b = html.indexOf('self.onmessage', a);
  if (a < 0 || b < 0) throw new Error('the mockup has no painters script');
  return new Function(`'use strict';\n${html.slice(a, b)}\nreturn { paint, huskStonePainter, rootPainter, HUSK_STONE };`)() as Mockup;
})();

/** The mockup's worker messages (self.onmessage): each set's painter, seed, relief and tile. */
const WORKER = {
  huskstone: { painter: (s: number) => mockup.huskStonePainter(s, mockup.HUSK_STONE.stoneC), seed: 37, depth: 0.03, tile: 0.8, aoK: [1.6, 1.0] },
  huskroot: { painter: (s: number) => mockup.rootPainter(s), seed: 43, depth: 0.012, tile: 0.3, aoK: [1.4, 0.8] },
};
const NAMES = ['huskstone', 'huskroot'] as const;

const painted = new Map<string, Uint8Array>();
const paint = (key: string): Uint8Array => {
  let px = painted.get(key);
  if (!px) painted.set(key, (px = paintAll(key as `${string}@${number}`)));
  return px;
};

/** The bytes that differ between two buffers of one length. */
function differing(a: Uint8Array, b: Uint8Array): number {
  expect(a.length).toBe(b.length);
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

/** Channel k's mean over map `map` (n bytes a map). */
function mean(px: Uint8Array, n: number, map: number, k: number): number {
  let s = 0;
  for (let i = map * n + k; i < (map + 1) * n; i += 4) s += px[i];
  return s / (n / 4);
}

test.each(NAMES)('%s paints what the Husk mockup (option C) paints, byte for byte, at 128 and at 512', (name) => {
  for (const side of [128, 512]) {
    const m = WORKER[name], theirs = mockup.paint(side, m.painter(m.seed), m.depth, m.tile, m.aoK), ours = paint(`${name}@${side}`), n = side * side * 4;
    expect(differing(ours.subarray(0, n), theirs.albedo)).toBe(0);
    expect(differing(ours.subarray(n, 2 * n), theirs.normal)).toBe(0);
    expect(differing(ours.subarray(2 * n, 3 * n), theirs.orm)).toBe(0);
  }
});

test("the sets are look C's: 3 maps, 512 px square, 0.8 m and 0.3 m a copy, their relief and cavity", () => {
  expect(HUSK_SETS.huskstone).toMatchObject({ kind: 'texels', maps: 3, size: 512, metres: 0.8, relief: { depth: 0.03, cavity: [1.6, 1.0] } });
  expect(HUSK_SETS.huskroot).toMatchObject({ kind: 'texels', maps: 3, size: 512, metres: 0.3, relief: { depth: 0.012, cavity: [1.4, 0.8] } });
  expect(Object.keys(HUSK_SETS)).toEqual([...NAMES]);
  expect(SETS.huskstone).toBe(HUSK_SETS.huskstone);
  expect(SETS.huskroot).toBe(HUSK_SETS.huskroot);
  expect(setKey('huskroot', 'low')).toBe('huskroot@256');
  expect(setKey('huskstone', 'high')).toBe('huskstone@512');
  expect(setKeys('low')).toEqual(expect.arrayContaining(['huskstone@256', 'huskroot@256']));
  expect(paintShape('huskstone@512')).toEqual({ w: 512, h: 512, maps: 3 });
  for (const name of NAMES) {
    const spec = HUSK_SETS[name];
    expect(spec.height, name).toBeUndefined(); // square (P19)
    expect(spec.clear, name).toBeUndefined(); // stands in opaque
    expect(spec.data, name).toBeUndefined();
  }
  expect(STONE_C).toEqual(mockup.HUSK_STONE.stoneC);
  expect(STONE_C).toEqual({ M: 0.8, big: 4, bigW: 0.011, fine: 11, fineW: 0.003, strata: 0, lichen: 0.25, pal: [0.36, 0.34, 0.31] });
});

test('the stand-ins are the painted means: flat within 3 levels a channel, rough within 0.02', () => {
  const n = 512 * 512 * 4;
  for (const name of NAMES) {
    const px = paint(`${name}@512`), spec = HUSK_SETS[name] as TexelSet;
    for (let k = 0; k < 3; k++) expect(Math.abs(mean(px, n, 0, k) - spec.flat[k]), `${name} channel ${k}`).toBeLessThanOrEqual(3);
    expect(Math.abs(mean(px, n, 2, 1) / 255 - spec.rough), name).toBeLessThan(0.02);
    expect(standIns(spec)[0][3], name).toBe(255); // opaque, no crack
  }
});

test('the stone is cracked: texels of no mask, dark and low; the root has its splits', () => {
  const n = 512 * 512 * 4;
  for (const [name, lo, hi] of [['huskstone', 0.02, 0.4], ['huskroot', 0.005, 0.4]] as const) {
    const px = paint(`${name}@512`);
    let cracks = 0, crackH = 0, solidH = 0, solid = 0;
    for (let i = 3; i < n; i += 4) {
      if (px[i] === 0) {
        cracks++;
        crackH += px[n + i];
      } else if (px[i] === 255) {
        solid++;
        solidH += px[n + i];
      }
    }
    const share = cracks / (n / 4);
    expect(share, name).toBeGreaterThan(lo);
    expect(share, name).toBeLessThan(hi);
    expect(crackH / cracks, name).toBeLessThan(solidH / solid - 40); // recessed
  }
});

test("the painters are the mockup's factories: another seed paints another stone, and the same seed the same", () => {
  const fresh = (): Texel => ({ h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });
  // The mockup's stoneA (slate: bedded, sparse cracks), so the strata branch is held to the mockup too.
  const stoneA = { M: 0.8, big: 4, bigW: 0.008, fine: 9, fineW: 0.0028, strata: 3, lichen: 0.55, pal: [0.32, 0.33, 0.34] as const };
  const pairs: [string, (seed: number) => ReturnType<typeof rootPainter>, (seed: number) => Painter][] = [
    ['huskStonePainter', (s) => huskStonePainter(s, STONE_C), (s) => mockup.huskStonePainter(s, mockup.HUSK_STONE.stoneC)],
    ['huskStonePainter strata', (s) => huskStonePainter(s, stoneA), (s) => mockup.huskStonePainter(s, mockup.HUSK_STONE.stoneA)],
    ['rootPainter', (s) => rootPainter(s), (s) => mockup.rootPainter(s)],
  ];
  const first: Record<string, number[]> = {};
  for (const [k, make, theirs] of pairs) {
    for (const seed of [3, 41]) {
      const a = make(seed), b = theirs(seed), at: number[] = [];
      for (let i = 0; i < 200; i++) {
        const u = ((i * 37 + 0.5) % 401) / 401, v = ((i * 113 + 0.25) % 397) / 397;
        const x = fresh(), y = { h: 0, r: 0, g: 0, b: 0, ro: 0.9, m: 1 };
        a(u, v, x);
        b(u, v, y);
        expect({ ...x }, `${k}(${seed}) at ${u}, ${v}`).toEqual({ h: y.h, r: y.r, g: y.g, b: y.b, ro: y.ro, a: y.m });
        at.push(x.h);
      }
      if (seed === 3) first[k] = at;
      else expect(at, `${k}: seed 41 against seed 3`).not.toEqual(first[k]);
    }
  }
});

test.each(NAMES)('%s wraps: a texel and the same texel a copy over are the same', (name) => {
  const p = HUSK_SETS[name].paint, fresh = (): Texel => ({ h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });
  for (let i = 0; i < 200; i++) {
    const u = ((i * 37 + 0.5) % 401) / 401, v = ((i * 113 + 0.25) % 397) / 397, a = fresh(), du = fresh(), dv = fresh();
    p(u, v, a);
    p(u + 1, v, du);
    p(u, v + 1, dv);
    for (const k of ['h', 'r', 'g', 'b', 'ro', 'a'] as const) {
      expect(du[k], `${k} a copy over in u, at ${u}, ${v}`).toBeCloseTo(a[k], 8);
      expect(dv[k], `${k} a copy over in v, at ${u}, ${v}`).toBeCloseTo(a[k], 8);
    }
  }
});
