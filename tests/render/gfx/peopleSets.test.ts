import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ATTIRE_LAYERS, PEOPLE_SETS, attireStandIns, clothP, hairP, leatherP, skinP } from '../../../src/render/gfx/paint/peopleSets';
import { setShape, standIns, type Texel, type TexelPainter, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { SETS, setKey } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';
import { fnv } from '../texturePins';

// Keep the mockup as an independent reference for the PBR packing, palette, thread crossings and facial details.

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

const PAINTERS: Record<Layer, TexelPainter> = {
  skin: skinP, hair: hairP, weave: clothP(), twill: clothP({ threads: 56, twill: true, seed: 205 }), leather: leatherP,
};

/** FNV-1a hash of the five finished layers at 64. */
const PIN = 0xd3b0eb70;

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
  expect(attire).toMatchObject({ kind: 'texels', maps: 3, size: 512, height: 2560, layers: 5, metres: 0.25, strength: 1, rough: 0.6928 });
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

test("the mockup's pbr() packs the new surfaces identically at their original strengths", () => {
  // Here each layer's height is multiplied by its strength and the set's is 1; the mockup paints each at its own strength.
  // Both scale the slope by w / 512, so the normals agree but for float rounding.
  ATTIRE_LAYERS.forEach((name, layer) => {
    const theirs = mockup.pbr(side, PAINTERS[name], THEIRS[name].strength);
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

test('thread crossings, skin colours and hair tints still match the original palette', () => {
  const extra = clothP({ threads: 32, twill: true, seed: 9 }), original = mockup.clothP({ threads: 32, twill: true, seed: 9 });
  for (let i = 0; i < 400; i++) {
    const u = ((i * 37 + 0.5) % 401) / 401, v = ((i * 113 + 0.25) % 397) / 397;
    const custom = fresh(), old = fresh();
    extra(u, v, custom);
    original(u, v, old);
    expect(custom.h).toBe(old.h);
    ATTIRE_LAYERS.forEach((name) => {
      const a = fresh(), b = fresh();
      PAINTERS[name](u, v, a);
      THEIRS[name].paint(u, v, b);
      if (name === 'skin' || name === 'hair') expect([a.r, a.g, a.b]).toEqual([b.r, b.g, b.b]);
      if (name === 'weave' || name === 'twill' || name === 'skin') expect(a.h).toBe(b.h);
    });
  }
});

test('hair highlights run along each lock and separate from its neighbours without mirror-like strands', () => {
  const reflect = (u: number, v: number): number => {
    const o = fresh();
    hairP(u, v, o);
    return o.ro;
  };
  // Sample one centimetre apart. Fine individual strands alone should not dominate the highlight.
  let across = 0, along = 0, min = 1, max = 0;
  for (let i = 0; i < 4096; i++) {
    const u = (i % 64 + 0.5) / 64, v = (Math.floor(i / 64) + 0.5) / 64;
    const rough = reflect(u, v);
    min = Math.min(min, rough);
    max = Math.max(max, rough);
    along += Math.abs(rough - reflect(u, v + 0.04));
    across += Math.abs(rough - reflect(u + 0.04, v));
  }
  expect(min).toBeGreaterThan(0.28);
  expect(max).toBeLessThan(0.73);
  expect(max - min).toBeGreaterThan(0.28);
  expect(across).toBeGreaterThan(4 * along);
});

test('cloth and leather wear darkens sheltered creases and splits their highlights from the exposed surface', () => {
  for (const name of ['weave', 'twill', 'leather'] as const) {
    let dim = 0, polished = 0;
    for (let i = 0; i < 4096; i++) {
      const u = (i % 64 + 0.5) / 64, v = (Math.floor(i / 64) + 0.5) / 64;
      const now = fresh(), before = fresh();
      PAINTERS[name](u, v, now);
      THEIRS[name].paint(u, v, before);
      if (now.r < before.r - 0.035 && now.ro > before.ro + 0.02) dim++;
      if (now.r > before.r + 0.005 && now.ro < before.ro - 0.005) polished++;
    }
    expect(dim, name).toBeGreaterThan(200);
    expect(polished, name).toBeGreaterThan(600);
  }
});

test('cloth folds still shade the fabric when the individual threads have been averaged out', () => {
  // A tile reduced to sixteen texels across. The troughs stay darker and rougher than the crests.
  for (const name of ['weave', 'twill'] as const) {
    const patches: { dye: number; rough: number }[] = [];
    for (let i = 0; i < 256; i++) {
      let dye = 0, rough = 0;
      for (let j = 0; j < 64; j++) {
        const u = (i % 16 * 8 + j % 8 + 0.5) / 128, v = (Math.floor(i / 16) * 8 + Math.floor(j / 8) + 0.5) / 128;
        const o = fresh();
        PAINTERS[name](u, v, o);
        dye += o.r;
        rough += o.ro;
      }
      patches.push({ dye: dye / 64, rough: rough / 64 });
    }
    patches.sort((a, b) => a.dye - b.dye);
    const dark = patches.slice(0, 64), light = patches.slice(-64);
    const mean = (p: typeof patches, key: 'dye' | 'rough') => p.reduce((sum, point) => sum + point[key], 0) / p.length;
    expect(mean(light, 'dye') - mean(dark, 'dye'), name).toBeGreaterThan(0.07);
    expect(mean(dark, 'rough') - mean(light, 'rough'), name).toBeGreaterThan(0.045);
  }
});

test('skin breaks up the highlight over both larger regions and pores without tinting the face', () => {
  // A quarter of the tile is a 6.25 cm square, much wider than the pore spacing.
  const averages: number[] = [];
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    let sum = 0, min = 1, max = 0;
    for (let k = 0; k < 256; k++) {
      const o = fresh();
      skinP((x * 16 + k % 16 + 0.5) / 64, (y * 16 + Math.floor(k / 16) + 0.5) / 64, o);
      sum += o.ro;
      min = Math.min(min, o.ro);
      max = Math.max(max, o.ro);
    }
    averages.push(sum / 256);
    expect(min).toBeGreaterThan(0.35);
    expect(max).toBeLessThan(0.76);
    expect(max - min).toBeGreaterThan(0.1);
  }
  expect(Math.max(...averages) - Math.min(...averages)).toBeGreaterThan(0.03);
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
    [241, 238, 236, 0.5548], [244, 244, 244, 0.5012], [222, 222, 222, 0.8924], [235, 235, 235, 0.8848], [238, 238, 238, 0.6307],
  ]);
});

test("the layer and set stand-ins are the painted means at 512", () => {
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
    for (let k = 0; k < 3; k++) expect(Math.round(sum[k] / t), `${name} channel ${k}`).toBe(standIn.flat[k]);
    expect(sum[3] / t / 255, `${name} roughness`).toBeCloseTo(standIn.rough, 4);
  });
  for (let k = 0; k < 3; k++) expect(Math.round(all[k] / n), `channel ${k}`).toBe(attire.flat[k]);
  expect(all[3] / n / 255).toBeCloseTo(attire.rough, 4);
  // The set's roughness stands in at the byte its painted mean rounds to (0.69 would stand in a byte under it).
  expect(standIns(attire)[2]).toEqual([Math.round(all[3] / n), Math.round(all[3] / n), Math.round(all[3] / n), 255]);
});

test("the people mockup's small maths is the world mockup's, so noise.ts paints for both", () => {
  const world = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html', import.meta.url), 'utf8');
  expect(cut('function mulberry32', 'const to8')).toBe(world.slice(world.indexOf('function mulberry32'), world.indexOf('const to8')));
});
