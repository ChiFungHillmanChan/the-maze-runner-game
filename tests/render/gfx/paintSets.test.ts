import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { mulberry32 as coreMulberry32 } from '../../../src/core/rng';
import { BUILDING_SETS } from '../../../src/render/gfx/paint/buildingSets';
import { FX_CARDS } from '../../../src/render/gfx/paint/fxCards';
import { GROUND_SETS } from '../../../src/render/gfx/paint/groundSets';
import { fbm, hash2, mulberry32, noise3, vnoise } from '../../../src/render/gfx/paint/noise';
import { PLANT_CARDS } from '../../../src/render/gfx/paint/plantCards';
import { setJob, setShape, standIns, type CardSet, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { SETS, setKey, setKeys, setSide } from '../../../src/render/gfx/paint/sets';
import { PAINT_NAMES, PAINT_SIZE, PAINT_VERSION, paintAll, paintJob, paintShape } from '../../../src/render/gfx/painters';
import { fnv } from '../texturePins';

const step: TexelSet = {
  kind: 'texels', maps: 3, size: 64, metres: 1, strength: 4, rough: 0.5, flat: [128, 128, 128],
  paint: (u, _v, o) => {
    o.h = u < 0.5 ? 0 : 1;
    o.r = o.g = o.b = 0.5;
    o.ro = 0.25;
    o.a = 1;
  },
};

/** Texel (x, y) of map `map` of a w-wide set's bytes, as RGBA. */
const texel = (out: Uint8Array, w: number, h: number, map: number, x: number, y: number): number[] => {
  const i = map * w * h * 4 + (y * w + x) * 4;
  return [...out.subarray(i, i + 4)];
};

test('a set is its maps back to back, one row of one map a step', () => {
  expect(paintShape('check@64')).toEqual({ w: 64, h: 64, maps: 3 });
  const job = paintJob('check@64');
  let steps = 1;
  while (job.step()) steps++;
  expect(job.out.length).toBe(64 * 64 * 4 * 3);
  expect(steps).toBe(64 * 3);
  // Done is done: another step paints nothing, and the bytes are the whole buffer, for the worker to hand over.
  const before = fnv(job.out);
  expect(job.step()).toBe(false);
  expect(fnv(job.out)).toBe(before);
  expect(job.out.byteOffset).toBe(0);
  expect(job.out.byteLength).toBe(job.out.buffer.byteLength);
  expect(fnv(paintAll('check@64'))).toBe(before);
});

test('the normal leans away from a rise, is flat where the height is, and roughness is grey', () => {
  const job = setJob(step, 64, 64);
  while (job.step());
  const at = (map: number, x: number, y: number) => texel(job.out, 64, 64, map, x, y);
  expect(at(1, 32, 8)[0]).toBeLessThan(100); // the height rises with u here: the normal leans back
  expect(at(1, 0, 8)[0]).toBeGreaterThan(156); // and falls across the seam: the neighbours wrap
  expect(at(1, 16, 8)).toEqual([128, 128, 255, 255]); // flat
  expect(at(2, 5, 5)).toEqual([64, 64, 64, 255]); // roughness 0.25
  expect(at(0, 5, 5)).toEqual([128, 128, 128, 255]);
});

test('the normal reads v the way the rows run: row 0 is v = 0, and its neighbours above and below wrap', () => {
  const rise: TexelSet = { ...step, paint: (_u, v, o) => void (o.h = v < 0.5 ? 0 : 1) };
  const job = setJob(rise, 64, 64);
  while (job.step());
  const at = (x: number, y: number) => texel(job.out, 64, 64, 1, x, y);
  expect(at(8, 32)[1]).toBeLessThan(100); // the height rises as the rows go down
  expect(at(8, 0)[1]).toBeGreaterThan(156); // and falls across the seam
  expect(at(8, 16)).toEqual([128, 128, 255, 255]);
  // The slope is scaled by strength · (w / 512), so a smooth rise leans the same at any size; this step, as sharp at
  // every size, leans further painted twice as wide.
  const wide = setJob(rise, 128, 64);
  while (wide.step());
  expect(texel(wide.out, 128, 64, 1, 8, 32)[1]).toBeLessThan(at(8, 32)[1]);
});

test('the same height leans the same at any side: a ramp up and back down, painted at 64 and at 32, gives equal normals', () => {
  const tri = (t: number) => (t < 0.5 ? 2 * t : 2 - 2 * t);
  const ramp: TexelSet = { ...step, strength: 128, paint: (u, v, o) => void (o.h = 0.5 * tri(u) + 0.25 * tri(v)) };
  const normals = (side: number) => {
    const job = setJob(ramp, side, side);
    while (job.step());
    return (x: number, y: number) => texel(job.out, side, side, 1, x, y);
  };
  const at64 = normals(64), at32 = normals(32);
  // The lean strength · (w / 512) gives a slope of 1 in u and 0.5 in v: normalize(−0.5, −0.25, 1) on the rising halves.
  expect(at32(5, 5)).toEqual([72, 100, 239, 255]);
  expect(at64(10, 10)).toEqual([72, 100, 239, 255]);
  expect(at32(20, 20)).toEqual([183, 155, 239, 255]); // and leaning the other way on the falling halves
  // Every texel at 32 against the four at 64 it covers, but where a neighbour lies over the ramp's top or its foot.
  const kinks = new Set([0, 15, 16, 31]);
  let compared = 0;
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      if (kinks.has(x) || kinks.has(y)) continue;
      const low = at32(x, y);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const high = at64(2 * x + dx, 2 * y + dy);
        for (let k = 0; k < 4; k++) expect(Math.abs(low[k] - high[k]), `${x}, ${y}`).toBeLessThanOrEqual(1);
      }
      compared++;
    }
  }
  expect(compared).toBe(28 * 28);
});

test('a set of one map keeps its painted alpha; a set of two is opaque, with no roughness image', () => {
  const cut: TexelSet = {
    kind: 'texels', maps: 1, size: 32, metres: 1, strength: 1, rough: 0.9, flat: [10, 20, 30],
    paint: (u, _v, o) => {
      o.r = 0.2;
      o.g = 0.4;
      o.b = 0.6;
      o.a = u < 0.5 ? 0 : 1;
    },
  };
  const one = setJob(cut, 32, 32);
  let steps = 1;
  while (one.step()) steps++;
  expect(steps).toBe(32);
  expect(one.out.length).toBe(32 * 32 * 4);
  expect(texel(one.out, 32, 32, 0, 3, 3)).toEqual([51, 102, 153, 0]);
  expect(texel(one.out, 32, 32, 0, 20, 3)).toEqual([51, 102, 153, 255]);
  const two = setJob({ ...cut, maps: 2 }, 32, 32);
  steps = 1;
  while (two.step()) steps++;
  expect(steps).toBe(32 * 2);
  expect(two.out.length).toBe(32 * 32 * 4 * 2);
  expect(texel(two.out, 32, 32, 0, 3, 3)).toEqual([51, 102, 153, 255]); // a surface: its albedo is opaque
  expect(texel(two.out, 32, 32, 1, 3, 3)).toEqual([128, 128, 255, 255]); // no height painted: flat
});

test("a painter that writes no height or roughness gets the flat ground and the set's roughness", () => {
  const plain: TexelSet = { ...step, rough: 0.6, paint: (_u, _v, o) => void (o.r = o.g = o.b = 1) };
  const job = setJob(plain, 32, 32);
  while (job.step());
  expect(texel(job.out, 32, 32, 1, 9, 9)).toEqual([128, 128, 255, 255]);
  expect(texel(job.out, 32, 32, 2, 9, 9)).toEqual([153, 153, 153, 255]);
});

test('keys carry the side: half at Low, never under 32, the same when fixed', () => {
  expect(setKey('check', 'high')).toBe('check@64');
  expect(setKey('check', 'low')).toBe('check@32');
  const at = (size: number, fixed?: true) => ({ ...step, size, fixed });
  expect([setSide(at(512), 'high'), setSide(at(512), 'low')]).toEqual([512, 256]);
  expect([setSide(at(48), 'high'), setSide(at(48), 'low')]).toEqual([48, 32]); // never under 32
  expect([setSide(at(16), 'high'), setSide(at(16), 'low')]).toEqual([16, 16]); // nor over the High side
  expect([setSide(at(256, true), 'high'), setSide(at(256, true), 'low')]).toEqual([256, 256]);
  expect(() => setKey('nosuch', 'high')).toThrow();
});

test('the game is never given the debug checker: setKeys is every other set, at the quality asked (P16)', () => {
  for (const q of ['high', 'low'] as const) {
    const keys = setKeys(q);
    expect(keys.some((k) => k.startsWith('check@'))).toBe(false);
    expect(keys).toEqual(Object.keys(SETS).filter((n) => n !== 'check').map((n) => setKey(n, q)));
  }
});

test('a set with a height keeps its shape at any side; a card is one map', () => {
  const tall: TexelSet = { ...step, size: 256, height: 512 };
  expect(setShape(tall, 256)).toEqual({ w: 256, h: 512, maps: 3 });
  expect(setShape(tall, 128)).toEqual({ w: 128, h: 256, maps: 3 });
  expect(setShape({ ...step, size: 256, height: 64, maps: 1 }, 64)).toEqual({ w: 64, h: 16, maps: 1 });
  expect(setShape({ ...step, size: 64 }, 64)).toEqual({ w: 64, h: 64, maps: 3 });
  const card: CardSet = { kind: 'card', size: 256, height: 512, count: 1, seed: 1, flat: [0, 0, 0], stamp: () => {} };
  expect(setShape(card, 256)).toEqual({ w: 256, h: 512, maps: 1 });
  // Any side of a known set is a key (tests paint at 64).
  expect(paintShape('check@48')).toEqual({ w: 48, h: 48, maps: 3 });
});

test('a key no set knows, or a side that is not a whole number above 0, is refused', () => {
  for (const key of ['nosuch@64', 'check@0', 'check@-64', 'check@1.5', 'check@', 'bogus', 'toString@64', '@64']) {
    expect(() => paintShape(key as never), key).toThrow();
    expect(() => paintJob(key as never), key).toThrow();
  }
});

test('a card stamps 8 a step, then gives its see-through texels the mean colour of the rest', () => {
  const card: CardSet = { kind: 'card', size: 32, count: 20, seed: 1, flat: [0, 0, 0], stamp: (i, _r, put) => put(i, i, 200, 100, 50) };
  const job = setJob(card, 32, 32);
  let steps = 1;
  while (job.step()) steps++;
  expect(steps).toBe(3 + 32); // 3 steps of stamps, then a row a step
  expect([...job.out.subarray(0, 4)]).toEqual([200, 100, 50, 255]);
  expect([...job.out.subarray(4, 8)]).toEqual([200, 100, 50, 0]);
});

test("a card's put ignores texels outside, floors its spot, and the mean counts each texel once, as last painted", () => {
  const card: CardSet = {
    kind: 'card', size: 8, count: 4, seed: 1, flat: [0, 0, 0],
    stamp: (i, _r, put) => {
      if (i === 0) {
        put(-1, 0, 255, 255, 255); // outside: ignored
        put(8, 0, 255, 255, 255);
        put(0, 8, 255, 255, 255);
        put(2.7, 1.2, 100, 0, 0); // texel (2, 1)
      }
      if (i === 1) put(2, 1, 0, 0, 100); // painted over: only this colour counts
      if (i === 2) put(5, 5, 0, 300, -20); // clamped to 0..255
      if (i === 3) put(6, 6, 0, 0, 0);
    },
  };
  const job = setJob(card, 8, 8);
  while (job.step());
  const at = (x: number, y: number) => texel(job.out, 8, 8, 0, x, y);
  expect(at(2, 1)).toEqual([0, 0, 100, 255]);
  expect(at(5, 5)).toEqual([0, 255, 0, 255]);
  expect(at(0, 0)).toEqual([0, 85, 33, 0]); // the mean of the three painted: (0 + 0 + 0) / 3, (0 + 255 + 0) / 3, 100 / 3
  let open = 0;
  for (let i = 3; i < job.out.length; i += 4) if (job.out[i] === 255) open++;
  expect(open).toBe(3);
});

test("a card's stamps draw on one seeded sequence, so its bytes are the same however it is stepped", () => {
  const seen: number[] = [];
  const card: CardSet = {
    kind: 'card', size: 32, count: 30, seed: 7, flat: [0, 0, 0],
    stamp: (_i, rand, put) => {
      const r = rand();
      seen.push(r);
      put(Math.floor(r * 32), Math.floor(rand() * 32), 255 * r, 90, 40);
    },
  };
  const a = setJob(card, 32, 32);
  while (a.step());
  const expected = mulberry32(7);
  for (const r of seen) {
    expect(r).toBe(expected());
    expected();
  }
  seen.length = 0;
  const b = setJob(card, 32, 32);
  for (let k = 0; k < 3; k++) b.step(); // three steps now, the rest later
  while (b.step());
  expect(fnv(b.out)).toBe(fnv(a.out));
  // No stamp lands: every texel is clear, in the stand-in colour.
  const bare = setJob({ ...card, count: 0, flat: [9, 8, 7], stamp: () => {} }, 4, 4);
  while (bare.step());
  expect(texel(bare.out, 4, 4, 0, 1, 1)).toEqual([9, 8, 7, 0]);
});

test("a card's stamps are drawn at its size: painted at half the side (Low), the same picture, half as big", () => {
  // A square from (8, 4) to (16, 12) of a 32 × 64 card, and one texel at its far corner.
  const card: CardSet = {
    kind: 'card', size: 32, height: 64, count: 2, seed: 1, flat: [0, 0, 0],
    stamp: (i, _r, put) => {
      if (i === 0) for (let y = 4; y < 12; y++) for (let x = 8; x < 16; x++) put(x, y, 40, 160, 60);
      else put(31.9, 63.9, 200, 10, 10);
    },
  };
  const shown = (side: number) => {
    const { w, h } = setShape(card, side), job = setJob(card, w, h);
    while (job.step());
    const open: string[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (texel(job.out, w, h, 0, x, y)[3] === 255) open.push(`${x},${y}`);
    return { open, at: (x: number, y: number) => texel(job.out, w, h, 0, x, y) };
  };
  const full = shown(32), half = shown(16);
  expect(full.open.length).toBe(8 * 8 + 1);
  expect(full.at(8, 4)).toEqual([40, 160, 60, 255]);
  expect(full.at(31, 63)).toEqual([200, 10, 10, 255]);
  const square: string[] = [];
  for (let y = 2; y < 6; y++) for (let x = 4; x < 8; x++) square.push(`${x},${y}`);
  expect(half.open).toEqual([...square, '15,31']);
  expect(half.at(4, 2)).toEqual([40, 160, 60, 255]);
  expect(half.at(15, 31)).toEqual([200, 10, 10, 255]);
});

test("stand-ins: a card's is clear, a surface's opaque; then a flat normal and the set's roughness (P16)", () => {
  expect(standIns(step)).toEqual([[128, 128, 128, 255], [128, 128, 255, 255], [128, 128, 128, 255]]);
  expect(standIns({ ...step, maps: 2, flat: [1, 2, 3] })).toEqual([[1, 2, 3, 255], [128, 128, 255, 255]]);
  expect(standIns({ ...step, maps: 1, flat: [1, 2, 3] })).toEqual([[1, 2, 3, 255]]);
  const card: CardSet = { kind: 'card', size: 32, count: 1, seed: 1, flat: [60, 90, 40], stamp: () => {} };
  expect(standIns(card)).toEqual([[60, 90, 40, 0]]); // an opaque one would draw trees as solid green squares
  expect(standIns(SETS.check).length).toBe(paintShape('check@64').maps);
});

test('a set marked clear stands in clear, as every card does, marked or not; any other set stands in opaque (P16b)', () => {
  const sprite: TexelSet = { ...step, maps: 1, flat: [250, 120, 40], clear: true };
  expect(standIns(sprite)).toEqual([[250, 120, 40, 0]]); // a flame or a soft dot: nothing shows until it is painted
  expect(standIns({ ...sprite, clear: undefined })).toEqual([[250, 120, 40, 255]]);
  const card: CardSet = { kind: 'card', size: 32, count: 1, seed: 1, flat: [60, 90, 40], stamp: () => {} };
  expect(standIns(card)).toEqual([[60, 90, 40, 0]]);
  expect(standIns({ ...card, clear: true })).toEqual([[60, 90, 40, 0]]);
});

test('the checker: four squares a side, the light ones raised and smoother; its stand-in is its painted mean', () => {
  const check = SETS.check as TexelSet;
  expect(check).toMatchObject({ kind: 'texels', maps: 3, size: 64, metres: 1, strength: 3, rough: 0.8 });
  const px = paintAll('check@64'), n = 64 * 64;
  const albedo = (x: number, y: number) => texel(px, 64, 64, 0, x, y);
  const rough = (x: number, y: number) => texel(px, 64, 64, 2, x, y)[0];
  const light = albedo(8, 8), dark = albedo(24, 8);
  expect(light[0]).toBeGreaterThan(dark[0] + 60);
  expect(albedo(24, 24)).toEqual(light); // four squares a side: 16 texels each at 64
  expect(albedo(8, 24)).toEqual(dark);
  expect(rough(8, 8)).toBeLessThan(rough(24, 8));
  expect(texel(px, 64, 64, 1, 16, 8)[0]).toBeGreaterThan(156); // the edge where a light square drops to a dark one
  const sum = [0, 0, 0];
  for (let i = 0; i < n * 4; i += 4) for (let k = 0; k < 3; k++) sum[k] += px[i + k];
  expect([...check.flat]).toEqual(sum.map((s) => Math.round(s / n)));
});

test('every set has a plain name, in one family only, and SETS is the checker and the four families', () => {
  const families = [BUILDING_SETS, GROUND_SETS, PLANT_CARDS, FX_CARDS];
  const names = ['check', ...families.flatMap((f) => Object.keys(f))];
  expect(new Set(names).size).toBe(names.length);
  for (const n of names) expect(n, n).toMatch(/^[a-z][a-z0-9]*$/); // no '@': the side follows the last one
  expect(Object.keys(SETS).sort()).toEqual([...names].sort());
  for (const f of families) for (const [n, spec] of Object.entries(f)) expect(SETS[n]).toBe(spec);
});

test('the seven legacy textures are untouched by the new keys', () => {
  expect(PAINT_VERSION).toBeGreaterThanOrEqual(2);
  expect(paintShape('stone')).toEqual({ ...PAINT_SIZE.stone, maps: 1 });
  for (const n of PAINT_NAMES) {
    expect(paintShape(n), n).toEqual({ ...PAINT_SIZE[n], maps: 1 });
    expect(paintJob(n).out.length, n).toBe(PAINT_SIZE[n].w * PAINT_SIZE[n].h * 4);
  }
});

test("the noise is the mockup's, function for function (its fbm offsets octaves by o * 17)", () => {
  const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html', import.meta.url), 'utf8');
  const maths = html.slice(html.indexOf('function mulberry32'), html.indexOf('const to8'));
  type Mockup = { mulberry32: typeof mulberry32; hash2: typeof hash2; vnoise: typeof vnoise; fbm: typeof fbm; noise3: typeof noise3 };
  const m = new Function(`${maths}; return { mulberry32, hash2, vnoise, fbm, noise3 };`)() as Mockup;
  for (const seed of [0, 1, 7, 123456, -5]) {
    const a = mulberry32(seed), b = m.mulberry32(seed), c = coreMulberry32(seed);
    for (let k = 0; k < 20; k++) {
      const r = a();
      expect(r).toBe(b());
      expect(r).toBe(c()); // the game's own: the same sequence
    }
  }
  for (let i = 0; i < 40; i++) {
    const u = ((i * 37) % 101) / 101, v = ((i * 53) % 97) / 97, s = i % 9;
    expect(hash2(i * 3.7, -i * 11.2, s)).toBe(m.hash2(i * 3.7, -i * 11.2, s));
    expect(vnoise(u, v, 8, 4, s)).toBe(m.vnoise(u, v, 8, 4, s));
    expect(fbm(u, v, 6, 6, 4, s)).toBe(m.fbm(u, v, 6, 6, 4, s));
    expect(noise3(u * 9 - 3, v * 7, i * 0.37, s + 1)).toBe(m.noise3(u * 9 - 3, v * 7, i * 0.37, s + 1));
    expect(noise3(u, v, i)).toBe(m.noise3(u, v, i));
  }
  expect(fbm(0.3, 0.6, 4, 4, 2, 5)).toBeCloseTo((0.5 * vnoise(0.3, 0.6, 4, 4, 5) + 0.25 * vnoise(0.3, 0.6, 8, 8, 22)) / 0.75, 12);
  expect(vnoise(0, 0.37, 8, 4, 3)).toBeCloseTo(vnoise(1, 0.37, 8, 4, 3), 12); // it tiles
});
