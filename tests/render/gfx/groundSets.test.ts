import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { GROUND_SETS } from '../../../src/render/gfx/paint/groundSets';
import { PLANT_CARDS } from '../../../src/render/gfx/paint/plantCards';
import { setJob, type CardSet, type Texel, type TexelPainter, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { SETS, setKey, setKeys } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';
import { fnv } from '../texturePins';

/** Channel k's mean over the first map's n bytes. */
const mean = (px: Uint8Array, n: number, k: number): number => {
  let s = 0;
  for (let i = k; i < n; i += 4) s += px[i];
  return s / (n / 4);
};

/** Mean |Δ| per channel (RGB) of map `map` between neighbours: across the seams, or inside. */
function steps(px: Uint8Array, w: number, h: number, map: number): { seam: number; inner: number } {
  const o = map * w * h * 4, at = (x: number, y: number, k: number) => px[o + (y * w + x) * 4 + k];
  let seam = 0, seams = 0, inner = 0, inners = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < 3; k++) {
        const right = Math.abs(at(x, y, k) - at((x + 1) % w, y, k)), down = Math.abs(at(x, y, k) - at(x, (y + 1) % h, k));
        if (x === w - 1) { seam += right; seams++; } else { inner += right; inners++; }
        if (y === h - 1) { seam += down; seams++; } else { inner += down; inners++; }
      }
    }
  }
  return { seam: seam / seams, inner: inner / inners };
}

/** The first clear texel's byte index. */
const firstClear = (px: Uint8Array): number => {
  for (let i = 3; i < px.length; i += 4) if (px[i] === 0) return i - 3;
  throw new Error('no clear texel');
};

/** The mockup's own painters (mockup-world.html), to hold the ports to them. */
type Mockup = Record<'dirtP' | 'barkP' | 'groundP', (p?: object) => TexelPainter>;
const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html', import.meta.url), 'utf8');
const mockup = new Function(
  `${html.slice(html.indexOf('function mulberry32'), html.indexOf('const to8'))};
   ${html.slice(html.indexOf('function dirtP'), html.indexOf('function thatchP'))};
   ${html.slice(html.indexOf('function groundP'), html.indexOf('function dirtP'))}; return { dirtP, barkP, groundP };`,
)() as Mockup;
const texel = (): Texel => ({ h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });

/**
 * The bytes of each surface painted at 64, from the first green run: a change to a painter changes these. A browser
 * keeps a set's bytes under its key and PAINT_VERSION (paintCache), so moving a pin needs a PAINT_VERSION bump, or the
 * old bytes are served from the cache.
 */
const PINS: Record<string, number> = { dirt: 2687715962, soil: 2257427301, bark: 2373882808, turf: 1139135443 };

describe.each(['dirt', 'soil', 'bark', 'turf'])('%s', (name) => {
  const { w, h, maps } = paintShape(`${name}@64`), px = paintAll(`${name}@64`), n = w * h * 4;

  test('is opaque and whole, an albedo and a normal', () => {
    expect(maps).toBe(2);
    expect(px.length).toBe(n * maps);
    for (let i = 3; i < n * maps; i += 4) expect(px[i]).toBe(255);
  });

  test('tiles: the seam differs no more than three times what neighbours inside do', () => {
    for (const map of [0, 1]) {
      const { seam, inner } = steps(px, w, h, map);
      expect(seam, `map ${map}`).toBeLessThanOrEqual(3 * inner + 2);
    }
  });

  test('its normals are unit and face out', () => {
    for (let i = n; i < 2 * n; i += 4) {
      const x = px[i] / 127.5 - 1, y = px[i + 1] / 127.5 - 1, z = px[i + 2] / 127.5 - 1;
      expect(Math.hypot(x, y, z)).toBeGreaterThan(0.95);
      expect(z).toBeGreaterThan(0.3);
    }
  });

  test('paints the same bytes every time', () => {
    expect(fnv(px)).toBe(fnv(paintAll(`${name}@64`)));
    expect(fnv(px)).toBe(PINS[name]);
  });

  test('is square, so its normal leans the same both ways (P19)', () => {
    expect(SETS[name].height).toBeUndefined();
    expect(w).toBe(h);
  });
});

test.each(['dirt', 'soil', 'bark', 'turf', 'pathedge'])('%s wraps exactly: a copy over is the same texel', (name) => {
  // The painter contract (pbr.ts): it must wrap, so the set tiles. A lattice that stops wrapping, or a count of furrows or
  // ridges that is not whole, shows here; the seam bound above lets a painter stretched by a fifth through. The path's
  // edge wraps along u only: across it, v runs from one edge to the other.
  const paint = (GROUND_SETS[name] as TexelSet).paint, across = name !== 'pathedge';
  for (let i = 0; i < 50; i++) {
    const u = ((i * 37 + 0.5) % 51) / 51, v = ((i * 113 + 0.25) % 53) / 53, a = texel(), du = texel(), dv = texel();
    paint(u, v, a);
    paint(u + 1, v, du);
    if (across) paint(u, v + 1, dv);
    for (const k of ['r', 'g', 'b', 'h'] as const) {
      expect(Math.abs(du[k] - a[k]), `${k} a copy over in u, at ${u}, ${v}`).toBeLessThan(1e-9);
      if (across) expect(Math.abs(dv[k] - a[k]), `${k} a copy over in v, at ${u}, ${v}`).toBeLessThan(1e-9);
    }
  }
});

test('the surfaces as the table gives them: size, maps, metres, strength and roughness', () => {
  // Dirt is 2 m a copy, as the mockup lays it on its paths (its pbr's third argument, 3, is the normal's strength, not metres).
  expect(GROUND_SETS.dirt).toMatchObject({ kind: 'texels', size: 512, maps: 2, metres: 2, strength: 3, rough: 0.95 });
  expect(GROUND_SETS.soil).toMatchObject({ kind: 'texels', size: 512, maps: 2, metres: 4, strength: 3, rough: 1 });
  expect(GROUND_SETS.bark).toMatchObject({ kind: 'texels', size: 512, maps: 2, metres: 1.5, strength: 4, rough: 0.9 });
  expect(setKey('dirt', 'high')).toBe('dirt@512');
  expect(setKey('dirt', 'low')).toBe('dirt@256');
  for (const name of ['dirt', 'soil', 'bark', 'pathedge', 'basemask', 'leaf', 'needle']) {
    expect(setKeys('high')).toContain(setKey(name, 'high'));
    expect(setKeys('low')).toContain(setKey(name, 'low'));
  }
});

test("dirt, soil and bark are the mockup's painters: dirt as it is, soil darker and furrowed, bark turned so its grain runs along u", () => {
  const dirt = mockup.dirtP(), bark = mockup.barkP({ base: [0.42, 0.35, 0.28] });
  const ours = (name: string) => (GROUND_SETS[name] as TexelSet).paint;
  for (let i = 0; i < 60; i++) {
    const u = ((i * 37) % 101 + 0.5) / 101, v = ((i * 53) % 97 + 0.5) / 97;
    const a = texel(), b = texel();
    ours('dirt')(u, v, a);
    dirt(u, v, b);
    expect([a.r, a.g, a.b, a.h]).toEqual([b.r, b.g, b.b, b.h]);
    const s = texel();
    ours('soil')(u, v, s);
    expect(s.r).toBeCloseTo(b.r * 0.72, 12);
    expect(s.g).toBeCloseTo(b.g * 0.72, 12);
    expect(s.b).toBeCloseTo(b.b * 0.72, 12);
    expect(s.h).toBeCloseTo(b.h + 0.35 * Math.sin(2 * Math.PI * 8 * u), 12);
    const k = texel(), m = texel();
    ours('bark')(u, v, k);
    bark(v, u, m); // the mockup's grain runs along v; a trunk's u runs up it (the solid kit's cyl)
    expect([k.r, k.g, k.b, k.h]).toEqual([m.r, m.g, m.b, m.h]);
  }
});

test("turf is the mockup's look C ground: groundP at its defaults, 512, 3 m a copy, strength 2", () => {
  expect(GROUND_SETS.turf).toMatchObject({ kind: 'texels', size: 512, maps: 2, metres: 3, strength: 2, rough: 0.95 });
  const ours = (GROUND_SETS.turf as TexelSet).paint, theirs = mockup.groundP();
  for (let i = 0; i < 60; i++) {
    const u = ((i * 37) % 101 + 0.5) / 101, v = ((i * 53) % 97 + 0.5) / 97, a = texel(), b = texel();
    ours(u, v, a);
    theirs(u, v, b);
    expect([a.r, a.g, a.b, a.h]).toEqual([b.r, b.g, b.b, b.h]);
  }
  expect(setKey('turf', 'high')).toBe('turf@512');
  expect(setKey('turf', 'low')).toBe('turf@256'); // Low pays half a side (Review Focus 2)
});

test("the bark's grain runs along u: its albedo changes less along u than across it", () => {
  const px = paintAll('bark@64'), at = (x: number, y: number) => px[(y * 64 + x) * 4];
  let along = 0, across = 0;
  for (let y = 0; y < 63; y++) {
    for (let x = 0; x < 63; x++) {
      along += Math.abs(at(x + 1, y) - at(x, y));
      across += Math.abs(at(x, y + 1) - at(x, y));
    }
  }
  expect(across).toBeGreaterThan(2 * along);
});

test("the soil's furrows run along v, eight across a copy: the normal leans with them", () => {
  const furrows = (name: string) => {
    const px = paintAll(`${name}@64`), n = 64 * 64 * 4;
    let lean = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) lean += (px[n + (y * 64 + x) * 4] - 128) * Math.cos(2 * Math.PI * 8 * ((x + 0.5) / 64));
    }
    return lean / (64 * 64);
  };
  expect(furrows('soil')).toBeLessThan(-8); // the normal leans away from each rise: x falls where cos is high
  expect(Math.abs(furrows('dirt'))).toBeLessThan(2);
});

test('the colours: dirt is brown, soil darker, bark a grey-brown, and each stands in as its painted mean', () => {
  const want: Record<string, readonly [number, number, number]> = {
    dirt: [0.459, 0.382, 0.293], soil: [0.33, 0.275, 0.211], bark: [0.324, 0.27, 0.216],
  };
  for (const name of ['dirt', 'soil', 'bark', 'turf', 'pathedge']) {
    const spec = SETS[name], { w, h } = paintShape(`${name}@${spec.size}`), px = paintAll(`${name}@${spec.size}`), n = w * h * 4;
    spec.flat.forEach((c, k) => expect(Math.abs(c - mean(px, n, k)), `${name} ${k}`).toBeLessThan(1));
    if (want[name]) want[name].forEach((c, k) => expect(Math.abs(mean(px, n, k) / 255 - c), `${name} ${k}`).toBeLessThan(0.03));
  }
});

/** pathedge@256's bytes, from the first green run. */
const PATHEDGE_PIN = 1165340253;

test('a path edge is solid in the middle, clear at both edges, and tiles along the path', () => {
  expect(GROUND_SETS.pathedge).toMatchObject({ kind: 'texels', maps: 1, size: 256, height: 64, metres: 1, data: true });
  expect(paintShape('pathedge@256')).toEqual({ w: 256, h: 64, maps: 1 });
  const px = paintAll('pathedge@256'), a = (x: number, y: number) => px[(y * 256 + x) * 4 + 1]; // green
  for (let x = 0; x < 256; x += 16) {
    expect(a(x, 32)).toBe(255);
    expect(a(x, 0)).toBe(0);
    expect(a(x, 63)).toBe(0);
  }
  // The value in every colour channel, opaque, so three's alphaMap (green) or any channel reads it.
  for (let i = 0; i < px.length; i += 4) {
    expect(px[i]).toBe(px[i + 1]);
    expect(px[i + 2]).toBe(px[i + 1]);
    expect(px[i + 3]).toBe(255);
  }
  // Tiles along u: the seam between the last column and the first is no bigger a step than columns inside.
  let seam = 0, inner = 0;
  for (let y = 0; y < 64; y++) {
    seam += Math.abs(a(255, y) - a(0, y));
    for (let x = 0; x < 255; x++) inner += Math.abs(a(x + 1, y) - a(x, y));
  }
  expect(seam / 64).toBeLessThanOrEqual(3 * (inner / (64 * 255)) + 2);
  // Ragged, not ruled: how far in from the edge it is half solid wanders along the path, on both sides.
  for (const side of [1, -1]) {
    const reach: number[] = [];
    for (let x = 0; x < 256; x++) {
      let y = 0;
      while (a(x, side > 0 ? y : 63 - y) < 128) y++;
      reach.push(y);
    }
    expect(Math.max(...reach) - Math.min(...reach)).toBeGreaterThanOrEqual(6);
  }
  // Its bytes, pinned (moving the pin needs a PAINT_VERSION bump: a browser's cache holds them under the version).
  expect(fnv(px)).toBe(PATHEDGE_PIN);
  // At Low, half the side: still clear at both edges and solid in the middle.
  const low = paintAll(setKey('pathedge', 'low')), b = (x: number, y: number) => low[(y * 128 + x) * 4 + 1];
  expect(paintShape(setKey('pathedge', 'low'))).toEqual({ w: 128, h: 32, maps: 1 });
  for (let x = 0; x < 128; x += 8) {
    expect(b(x, 0)).toBe(0);
    expect(b(x, 31)).toBe(0);
    expect(b(x, 16)).toBe(255);
  }
});

/** The cards' bytes at High, from the first green run. Moving one needs a PAINT_VERSION bump, as for the surfaces. */
const CARD_PINS: Record<string, number> = { leaf: 3476812927, needle: 3879451757 };

test.each([
  ['leaf', 512, 512, 0.35, 0.8],
  ['needle', 256, 512, 0.2, 0.7],
] as const)('the %s card is cut out, with no fringe', (name, w, h, lo, hi) => {
  expect(paintShape(`${name}@${w}`)).toEqual({ w, h, maps: 1 });
  const px = paintAll(`${name}@${w}`);
  let open = 0, r = 0, g = 0, b = 0;
  for (let i = 0; i < w * h * 4; i += 4) {
    if (px[i + 3] === 255) {
      open++;
      r += px[i];
      g += px[i + 1];
      b += px[i + 2];
    } else expect(px[i + 3]).toBe(0);
  }
  expect(open / (w * h)).toBeGreaterThan(lo);
  expect(open / (w * h)).toBeLessThan(hi);
  const clear = firstClear(px);
  expect(Math.abs(px[clear] - r / open)).toBeLessThanOrEqual(1);
  expect(Math.abs(px[clear + 1] - g / open)).toBeLessThanOrEqual(1);
  expect(Math.abs(px[clear + 2] - b / open)).toBeLessThanOrEqual(1);
  expect(g / open).toBeGreaterThan(r / open); // green
  // It stands in clear, in the colour its clear texels take, and paints the same bytes every time.
  const spec = PLANT_CARDS[name];
  expect(spec.kind).toBe('card');
  expect([...spec.flat]).toEqual([px[clear], px[clear + 1], px[clear + 2]]);
  expect(fnv(px)).toBe(CARD_PINS[name]);
});

test('a card at Low is the same picture at half the side', () => {
  for (const name of ['leaf', 'needle']) {
    const hi = paintAll(setKey(name, 'high')), lo = paintAll(setKey(name, 'low'));
    const { w, h } = paintShape(setKey(name, 'high'));
    expect(paintShape(setKey(name, 'low'))).toEqual({ w: w / 2, h: h / 2, maps: 1 });
    // Each Low texel is open where most of the High texels it covers are, give or take the edges.
    let agree = 0;
    for (let y = 0; y < h / 2; y++) {
      for (let x = 0; x < w / 2; x++) {
        let shown = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (hi[((2 * y + dy) * w + 2 * x + dx) * 4 + 3] === 255) shown++;
        if ((lo[(y * (w / 2) + x) * 4 + 3] === 255) === shown >= 2) agree++;
      }
    }
    expect(agree / ((w / 2) * (h / 2)), name).toBeGreaterThan(0.85);
  }
});

test('a card paints in short steps: no step of either card puts more than 32,000 texels', () => {
  // A step is eight stamps; the page's own thread paints a set in 8 ms slices when there is no worker, so no stamp may be
  // a whole bough's worth of work.
  for (const name of ['leaf', 'needle']) {
    const spec = PLANT_CARDS[name] as CardSet;
    let puts = 0;
    const counted: CardSet = { ...spec, stamp: (i, rand, put) => spec.stamp(i, rand, (x, y, r, g, b) => { puts++; put(x, y, r, g, b); }) };
    const { w, h } = paintShape(setKey(name, 'high')), job = setJob(counted, w, h);
    let worst = 0;
    for (;;) {
      puts = 0;
      const more = job.step();
      worst = Math.max(worst, puts);
      if (!more) break;
    }
    expect(worst, name).toBeLessThanOrEqual(32_000);
    expect(fnv(job.out), name).toBe(CARD_PINS[name]); // the same bytes however its stamps are split
  }
});
