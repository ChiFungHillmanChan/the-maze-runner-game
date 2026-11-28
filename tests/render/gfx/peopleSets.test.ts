import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ATTIRE_LAYERS, PEOPLE_SETS, attireStandIns, clothP, hairP, leatherP, skinP } from '../../../src/render/gfx/paint/peopleSets';
import { setShape, standIns, type Texel, type TexelPainter, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { SETS, setKey } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';
import { fnv } from '../texturePins';

// The people's texture set: skin, hair, a plain weave, a twill and leather, five 512² tiles of one painted set, ported
// from the people mockup's painters (mockup-people.html: skinP, hairP, clothP, leatherP) with the parameters and the
// normal strengths its peopleTextures() gives them (ruling F-9).

const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-people.html', import.meta.url), 'utf8');
const cut = (from: string, to: string): string => {
  const a = html.indexOf(from), b = html.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`the mockup has no ${from} .. ${to}`);
  return html.slice(a, b);
};

type Pbr = { map: Uint8Array; normalMap: Uint8Array; roughnessMap: Uint8Array };
type Mockup = {
  clothP: (p?: Record<string, unknown>) => TexelPainter; leatherP: TexelPainter; skinP: TexelPainter; hairP: TexelPainter;
  pbr: (size: number, painter: TexelPainter, strength: number) => Pbr;
};
/** The mockup's own painters and its pbr(), run from its source; its dataTex hands back the bytes, not a texture. */
const mockup = new Function(
  `${cut('function mulberry32', 'const to8')}
   const to8 = (x) => Math.round(clamp01(x) * 255);
   const dataTex = (data) => data;
   ${cut('function pbr(', 'function rotated(')}
   ${cut('function clothP', 'let peopleTex')}
   return { clothP, leatherP, skinP, hairP, pbr };`,
)() as Mockup;

type Layer = (typeof ATTIRE_LAYERS)[number];
const attire = SETS.attire as TexelSet;

/** Each layer as the mockup's peopleTextures() paints it: its painter, and the strength its pbr() is given (F-9). */
const THEIRS: Record<Layer, { paint: TexelPainter; strength: number }> = {
  skin: { paint: mockup.skinP, strength: 0.8 },
  hair: { paint: mockup.hairP, strength: 3 },
  weave: { paint: mockup.clothP({ threads: 44 }), strength: 2.4 },
  twill: { paint: mockup.clothP({ threads: 56, twill: true, seed: 205 }), strength: 2.4 },
  leather: { paint: mockup.leatherP, strength: 2 },
};

/** The FNV-1a hash of attire painted at 64, from the first green run: any change to a painter shows here. */
const PIN = 0x436ed244;

const fresh = (): Texel => ({ h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });
/** Layer `layer`'s painter, as attire's job calls it. */
const ours = (layer: number) => (u: number, v: number, o: Texel): void => attire.paint(u, v, o, layer);

const side = 64, px = paintAll('attire@64'), { w, h, maps } = paintShape('attire@64'), map = w * h * 4, tile = w * w * 4;
/** Map `m` of layer `layer` of attire painted at 64: a 64² tile's bytes. */
const tileOf = (m: number, layer: number): Uint8Array => px.subarray(m * map + layer * tile, m * map + (layer + 1) * tile);

test('attire is five 512 tiles at High and five 256 tiles at Low', () => {
  expect(setShape(SETS.attire, 512)).toEqual({ w: 512, h: 2560, maps: 3 });
  expect(setKey('attire', 'high')).toBe('attire@512');
  expect(setKey('attire', 'low')).toBe('attire@256');
  expect(setShape(SETS.attire, 256)).toEqual({ w: 256, h: 1280, maps: 3 });
  expect(ATTIRE_LAYERS).toEqual(['skin', 'hair', 'weave', 'twill', 'leather']);
  expect(Object.keys(PEOPLE_SETS)).toEqual(['attire']);
  expect(SETS.attire).toBe(PEOPLE_SETS.attire);
  expect(attire).toMatchObject({ kind: 'texels', maps: 3, size: 512, height: 2560, layers: 5, metres: 0.25, strength: 1, rough: 0.6924 });
  expect(attire.layerStandIns?.length).toBe(5);
  expect(attire.relief).toBeUndefined();
  expect(attire.fixed).toBeUndefined();
  expect(attire.data).toBeUndefined();
  expect(attire.clear).toBeUndefined();
  expect({ w, h, maps }).toEqual({ w: 64, h: 320, maps: 3 });
});

test('each layer is its own surface, grey enough to be tinted, the same at every paint', () => {
  // painted at 64 (64 × 320 × 3 maps): per layer, the albedo's mean grey is in [0.45, 1], no texel is NaN or saturated
  // colour (|r − g| and |g − b| under 0.12: the palette tints it); the five layers' mean heights or albedos all differ;
  // two paints are equal
  const heights: number[] = [], greys: number[] = [];
  ATTIRE_LAYERS.forEach((name, layer) => {
    const albedo = tileOf(0, layer);
    let grey = 0;
    for (let i = 0; i < tile; i += 4) {
      const [r, g, b] = [albedo[i] / 255, albedo[i + 1] / 255, albedo[i + 2] / 255];
      grey += (r + g + b) / 3;
      if (!(Math.abs(r - g) < 0.12 && Math.abs(g - b) < 0.12)) expect({ name, texel: i / 4, r, g, b }).toEqual('a grey texel');
    }
    greys.push(grey / (tile / 4));
    expect(greys[layer], name).toBeGreaterThanOrEqual(0.45);
    expect(greys[layer], name).toBeLessThanOrEqual(1);
    // The painter's own numbers, at each texel's centre: the bytes cannot hold a NaN (it would paint as 0).
    let sum = 0;
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const o = fresh();
        attire.paint((x + 0.5) / side, (y + 0.5) / side, o, layer);
        for (const k of ['h', 'r', 'g', 'b', 'ro', 'a'] as const) if (!Number.isFinite(o[k])) expect({ name, x, y, k, at: o[k] }).toEqual('a number');
        sum += o.h;
      }
    }
    heights.push(sum / (side * side));
  });
  for (let a = 0; a < 5; a++) {
    for (let b = a + 1; b < 5; b++) {
      const pair = `${ATTIRE_LAYERS[a]} and ${ATTIRE_LAYERS[b]}`;
      expect(Math.abs(heights[a] - heights[b]) > 0.03 || Math.abs(greys[a] - greys[b]) > 0.02, pair).toBe(true);
    }
  }
  expect(fnv(paintAll('attire@64'))).toBe(fnv(px));
  expect(fnv(px)).toBe(PIN);
});

test('the weave reads as threads and the twill as diagonals', () => {
  // On the painter itself, at exact thread offsets (F-10). The correlation of the height with itself `lag` threads over,
  // over points spread evenly through the tile.
  const corr = (layer: number, threads: number, [dx, dy]: readonly [number, number]): number => {
    const p = ours(layer), n = 3000, a: number[] = [], b: number[] = [];
    for (let i = 0; i < n; i++) {
      const u = (i * 0.6180339887498949) % 1, v = (i * 0.7548776662466927) % 1, o = fresh(), q = fresh();
      p(u, v, o);
      p(u + dx / threads, v + dy / threads, q);
      a.push(o.h);
      b.push(q.h);
    }
    const ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
    let c = 0, va = 0, vb = 0;
    for (let i = 0; i < n; i++) {
      c += (a[i] - ma) * (b[i] - mb);
      va += (a[i] - ma) ** 2;
      vb += (b[i] - mb) ** 2;
    }
    return c / Math.sqrt(va * vb);
  };
  const WEAVE = ATTIRE_LAYERS.indexOf('weave'), TWILL = ATTIRE_LAYERS.indexOf('twill');
  // The weave, 44 threads a tile: one thread across in u and in v (either diagonal), and two across in u or in v, it is
  // the same crossing, over where it was over; one thread across in u alone, or in v alone, the other crossing.
  const weave = (lag: readonly [number, number]) => corr(WEAVE, 44, lag);
  const same = [weave([1, 1]), weave([1, -1]), weave([2, 0]), weave([0, 2])], other = [weave([1, 0]), weave([0, 1])];
  for (const s of same) expect(s).toBeGreaterThan(0.85);
  for (const s of same) for (const o of other) expect(s).toBeGreaterThan(o + 0.2);
  expect(Math.abs(weave([1, 1]) - weave([1, -1]))).toBeLessThan(0.05); // a plain weave has no diagonal
  // The twill, 56 threads a tile: along its diagonal (+1, −1) the crossing repeats; across it (+1, +1) it does not.
  const twill = (lag: readonly [number, number]) => corr(TWILL, 56, lag);
  expect(twill([1, -1])).toBeGreaterThan(0.95);
  expect(twill([1, -1])).toBeGreaterThan(twill([1, 1]) + 0.2);
  expect(twill([1, -1])).toBeGreaterThan(twill([1, 0]) + 0.1);
  expect(twill([1, -1])).toBeGreaterThan(twill([0, 1]) + 0.1);
});

test("each layer is what the mockup's pbr() paints for it at its strength: the albedo and roughness byte for byte, the normal within 1", () => {
  // Here each layer's height is multiplied by its strength and the set's is 1; the mockup paints each at its own strength.
  // Both scale the slope by w / 512, so the normals agree but for float rounding.
  ATTIRE_LAYERS.forEach((name, layer) => {
    const theirs = mockup.pbr(side, THEIRS[name].paint, THEIRS[name].strength);
    expect([...tileOf(0, layer)], `${name} albedo`).toEqual([...theirs.map]);
    expect([...tileOf(2, layer)], `${name} roughness`).toEqual([...theirs.roughnessMap]);
    const normal = tileOf(1, layer);
    let off = 0;
    for (let i = 0; i < tile; i++) {
      const d = Math.abs(normal[i] - theirs.normalMap[i]);
      if (d > 1) expect({ name, byte: i, ours: normal[i], theirs: theirs.normalMap[i] }).toEqual('within 1');
      off += d;
    }
    expect(off, name).toBeLessThan(tile * 0.01);
  });
});

test("the painters are the mockup's, texel for texel, and each layer is its painter at its strength", () => {
  const factories: [TexelPainter, TexelPainter][] = [
    [clothP({ threads: 44 }), mockup.clothP({ threads: 44 })],
    [clothP({ threads: 56, twill: true, seed: 205 }), mockup.clothP({ threads: 56, twill: true, seed: 205 })],
    [clothP(), mockup.clothP()],
    [clothP({ threads: 30, twill: true, seed: 9 }), mockup.clothP({ threads: 30, twill: true, seed: 9 })],
    [leatherP, mockup.leatherP],
    [skinP, mockup.skinP],
    [hairP, mockup.hairP],
  ];
  for (let i = 0; i < 400; i++) {
    const u = ((i * 37 + 0.5) % 401) / 401, v = ((i * 113 + 0.25) % 397) / 397;
    for (const [mine, theirs] of factories) {
      const a = fresh(), b = fresh();
      mine(u, v, a);
      theirs(u, v, b);
      expect(a, `at ${u}, ${v}`).toEqual(b);
    }
    ATTIRE_LAYERS.forEach((name, layer) => {
      const a = fresh(), b = fresh();
      attire.paint(u, v, a, layer);
      THEIRS[name].paint(u, v, b);
      b.h *= THEIRS[name].strength;
      expect(a, `${name} at ${u}, ${v}`).toEqual(b);
    });
  }
});

test.each([...ATTIRE_LAYERS])('%s wraps: a texel and the same texel a copy over are the same', (name) => {
  // Each layer is painted and wrapped on its own, so each painter must tile in its own (u, v): the weave's 44 threads
  // and the twill's 56 are whole repeats of their crossing, and every lattice wraps.
  const p = ours(ATTIRE_LAYERS.indexOf(name));
  for (let i = 0; i < 400; i++) {
    const u = ((i * 37 + 0.5) % 401) / 401, v = ((i * 113 + 0.25) % 397) / 397, a = fresh(), du = fresh(), dv = fresh();
    p(u, v, a);
    p(u + 1, v, du);
    p(u, v + 1, dv);
    for (const k of ['h', 'r', 'g', 'b', 'ro'] as const) {
      expect(du[k], `${k} a copy over in u, at ${u}, ${v}`).toBeCloseTo(a[k], 8);
      expect(dv[k], `${k} a copy over in v, at ${u}, ${v}`).toBeCloseTo(a[k], 8);
    }
  }
});

test('attire is opaque, and its normals unit and facing out', () => {
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) expect(px[i], `alpha at byte ${i}`).toBe(255);
  for (let i = map; i < 2 * map; i += 4) {
    const x = px[i] / 127.5 - 1, y = px[i + 1] / 127.5 - 1, z = px[i + 2] / 127.5 - 1;
    const len = Math.hypot(x, y, z);
    if (!(len > 0.95 && z > 0.3)) expect({ i, len, z }).toEqual('a unit normal facing out');
  }
});

test("attireStandIns() is the set's own stand-ins: one frozen table, the same every call, at the values measured at 512", () => {
  const table = attireStandIns();
  expect(table).toBe(attire.layerStandIns);
  expect(attireStandIns()).toBe(table); // nothing made per call
  expect(Object.isFrozen(table)).toBe(true);
  expect(table.map((s) => [...s.flat, s.rough])).toEqual([
    [241, 238, 236, 0.5548], [244, 244, 244, 0.5012], [223, 223, 223, 0.8889], [234, 234, 234, 0.8887], [240, 240, 240, 0.6282],
  ]);
});

test("each tile stands in at its painted mean at 512, and the set at the mean of all five: colour within 12, roughness within 0.03", () => {
  // At 512, where the stand-ins were measured (a paint of about a quarter of a second).
  const big = paintAll('attire@512'), n = 512 * 2560, t = 512 * 512;
  const all = [0, 0, 0, 0];
  attire.layerStandIns!.forEach((standIn, layer) => {
    const name = ATTIRE_LAYERS[layer], sum = [0, 0, 0, 0];
    for (let i = 0; i < t; i++) {
      const j = (layer * t + i) * 4;
      for (let k = 0; k < 3; k++) sum[k] += big[j + k];
      sum[3] += big[(2 * n + layer * t + i) * 4];
    }
    for (let k = 0; k < 4; k++) all[k] += sum[k];
    for (let k = 0; k < 3; k++) expect(Math.abs(sum[k] / t - standIn.flat[k]), `${name} channel ${k}`).toBeLessThanOrEqual(12);
    expect(Math.abs(sum[3] / t / 255 - standIn.rough), `${name} roughness`).toBeLessThanOrEqual(0.03);
  });
  for (let k = 0; k < 3; k++) expect(Math.abs(all[k] / n - attire.flat[k]), `channel ${k}`).toBeLessThanOrEqual(12);
  expect(Math.abs(all[3] / n / 255 - attire.rough)).toBeLessThanOrEqual(0.03);
  // The set's roughness stands in at the byte its painted mean rounds to (0.69 would stand in a byte under it).
  expect(standIns(attire)[2]).toEqual([Math.round(all[3] / n), Math.round(all[3] / n), Math.round(all[3] / n), 255]);
});

test("the people mockup's small maths is the world mockup's, so noise.ts paints for both", () => {
  const world = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html', import.meta.url), 'utf8');
  expect(cut('function mulberry32', 'const to8')).toBe(world.slice(world.indexOf('function mulberry32'), world.indexOf('const to8')));
});
