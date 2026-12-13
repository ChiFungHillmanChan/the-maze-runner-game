import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BUILDING_SETS, masonryP, plasterP, thatchP, tileP, timberP } from '../../../src/render/gfx/paint/buildingSets';
import type { Texel, TexelPainter, TexelSet } from '../../../src/render/gfx/paint/pbr';
import { SETS, setKey } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';
import { fnv } from '../texturePins';

// The buildings' texture sets: look C's masonry, plaster, timber, roof tile and thatch, ported from the approved mockup's
// painters (mockup-world.html, stoneP, plasterP, woodP, tileP, thatchP) with the parameters its materialsBC('c') gives.

const NAMES = ['masonry', 'plaster', 'timber', 'rooftile', 'thatch'] as const;
type Name = (typeof NAMES)[number];

/** The mockup's base colour, where the painter is given one: the painted albedo's mean is near it. */
const BASE: Record<Name, readonly number[] | null> = {
  masonry: [0.55, 0.52, 0.47], plaster: null, timber: [0.4, 0.29, 0.19], rooftile: null, thatch: null,
};

/** The FNV-1a hash of each set's bytes painted at 64, from the first green run: any change to a painter shows here. */
const PINS: Record<Name, number> = {
  masonry: 0x3fca5830,
  plaster: 0x4c8b9dd4,
  timber: 0x4b3a09be,
  rooftile: 0xc4e538a2,
  thatch: 0x63c47d0e,
};

/** The mean of channel k over the first n bytes (one RGBA map), 0..255. */
function mean(px: Uint8Array, n: number, k: number): number {
  let s = 0;
  for (let i = k; i < n; i += 4) s += px[i];
  return s / (n / 4);
}

/**
 * The mean |Δ| per colour channel between each pair of neighbouring lines of one w × h map, in order: along u, column x
 * against column x + 1; along v, row y against row y + 1. The last pair is the seam: the last line against the first.
 */
function lineSteps(px: Uint8Array, w: number, h: number, along: 'u' | 'v'): number[] {
  const lines = along === 'u' ? w : h, length = along === 'u' ? h : w, out: number[] = [];
  const at = (x: number, y: number, k: number): number => px[(y * w + x) * 4 + k];
  for (let i = 0; i < lines; i++) {
    const j = (i + 1) % lines;
    let s = 0;
    for (let t = 0; t < length; t++) {
      for (let k = 0; k < 3; k++) s += along === 'u' ? Math.abs(at(j, t, k) - at(i, t, k)) : Math.abs(at(t, j, k) - at(t, i, k));
    }
    out.push(s / (3 * length));
  }
  return out;
}

const paint64 = new Map<Name, Uint8Array>();
const painted = (name: Name): Uint8Array => {
  let px = paint64.get(name);
  if (!px) paint64.set(name, (px = paintAll(`${name}@64`)));
  return px;
};

describe.each(NAMES)('%s', (name) => {
  const { w, h, maps } = paintShape(`${name}@64`), n = w * h * 4;

  test('is opaque and whole', () => {
    const px = painted(name);
    expect(px.length).toBe(n * maps);
    for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) expect(px[i], `alpha at byte ${i}`).toBe(255);
  });

  test('tiles: across each seam neighbours differ no more than three times what they do inside, or than across the roughest line inside', () => {
    // A course of tiles or thatch starts at v = 0, so its seam is a course's edge, as the roughest rows inside are.
    const px = painted(name);
    for (let m = 0; m < maps; m++) {
      const map = px.subarray(m * n, (m + 1) * n);
      for (const along of ['u', 'v'] as const) {
        const steps = lineSteps(map, w, h, along), seam = steps.pop()!;
        const inner = steps.reduce((a, b) => a + b, 0) / steps.length, roughest = Math.max(...steps);
        expect(seam, `map ${m} along ${along}`).toBeLessThanOrEqual(Math.max(3 * inner, roughest) + 2);
      }
    }
  });

  test('its normals are unit and face out', () => {
    const px = painted(name);
    expect(maps).toBeGreaterThanOrEqual(2);
    for (let i = n; i < 2 * n; i += 4) {
      const x = px[i] / 127.5 - 1, y = px[i + 1] / 127.5 - 1, z = px[i + 2] / 127.5 - 1;
      const len = Math.hypot(x, y, z);
      if (!(len > 0.95 && z > 0.3)) expect({ i, len, z }).toEqual('a unit normal facing out');
    }
  });

  test('is the colour the mockup gives it', () => {
    const px = painted(name), base = BASE[name];
    if (base) base.forEach((c, k) => expect(Math.abs(mean(px, n, k) / 255 - c), `channel ${k}`).toBeLessThan(0.12));
  });

  test('its stand-in is within 12 of the painted mean, so the stand-in does not flash', () => {
    const px = painted(name), flat = SETS[name].flat;
    for (let k = 0; k < 3; k++) expect(Math.abs(mean(px, n, k) - flat[k]), `channel ${k}`).toBeLessThanOrEqual(12);
  });

  test('paints the same bytes every time', () => expect(fnv(painted(name))).toBe(PINS[name]));
});

test.each(NAMES)('%s wraps: a texel and the same texel a copy over are the same', (name) => {
  // The painter contract (pbr.ts): it must wrap, so the set tiles. Every building painter is defined for any real u and
  // v, so a copy over in u or in v paints the same texel: a lattice that does not wrap, a count of rows, planks or tiles
  // that is not whole, a stagger that does not repeat across the seam, or a ramp shows here.
  const p = (BUILDING_SETS[name] as TexelSet).paint, fresh = (): Texel => ({ h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });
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

test('the five sets are square, 512 a side at High and 256 at Low, with the maps, metres and strength look C gives them (S3, P19)', () => {
  const want: Record<Name, Pick<TexelSet, 'maps' | 'metres' | 'strength'> & { rough?: number }> = {
    masonry: { maps: 3, metres: 2, strength: 6 },
    plaster: { maps: 2, metres: 2, strength: 1.6, rough: 0.9 },
    timber: { maps: 3, metres: 2, strength: 3 },
    // The roofs lie at the mockup's own scale, not the walls' 2 m: its roofSlabs project their UVs at 1 m a copy, where 2 m
    // made the tiles read as a grid of big bricks up close. Tile at 1.2 m (P21's 6 rows: 0.2 m courses, 0.3 m tiles, near
    // the mockup's 0.25 × 0.2); thatch at the mockup's 1 m (four courses of 0.25 m). Only the repeat changes: the painted
    // bytes, the pins above and PAINT_VERSION stay as they are.
    rooftile: { maps: 3, metres: 1.2, strength: 4 },
    thatch: { maps: 2, metres: 1, strength: 2.5, rough: 0.95 },
  };
  expect(Object.keys(BUILDING_SETS).sort()).toEqual([...NAMES].sort());
  for (const name of NAMES) {
    const spec = BUILDING_SETS[name] as TexelSet;
    expect(spec, name).toMatchObject({ kind: 'texels', size: 512, ...want[name] });
    expect(spec.height, name).toBeUndefined(); // square: pbr's normal strength comes from the width for both axes (P19)
    expect(spec.fixed, name).toBeUndefined();
    expect(spec.data, name).toBeUndefined();
    expect(spec.clear, name).toBeUndefined();
    expect(setKey(name, 'high')).toBe(`${name}@512`);
    expect(setKey(name, 'low')).toBe(`${name}@256`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// The port, texel for texel: each painter against the mockup's own, run from the mockup's source.

type Factory = (p?: Record<string, unknown>) => TexelPainter;
type Mockup = { stoneP: Factory; plasterP: Factory; woodP: Factory; tileP: Factory; tileP6: Factory; thatchP: Factory };
const mockup = ((): Mockup => {
  const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html', import.meta.url), 'utf8');
  const cut = (from: string, to: string): string => {
    const a = html.indexOf(from), b = html.indexOf(to, a);
    if (a < 0 || b < 0) throw new Error(`the mockup has no ${from} .. ${to}`);
    return html.slice(a, b);
  };
  const maths = cut('function mulberry32', 'const to8');
  const painters = cut('function stoneP', 'function groundP') + cut('function thatchP', '/** The alpha of a path');
  // P21: the mockup's tileP at 6 rows a copy, both of its 5s changed (the rows, and the row the id wraps by).
  const once = (src: string, a: string, b: string): string => {
    if (src.split(a).length !== 2) throw new Error(`the mockup's tileP has not exactly one ${a}`);
    return src.replace(a, b);
  };
  const tile6 = [['function tileP', 'function tileP6'], ['v * 5', 'v * 6'], ['wrap(r, 5)', 'wrap(r, 6)']]
    .reduce((src, [a, b]) => once(src, a, b), cut('function tileP', 'function groundP'));
  return new Function(`${maths}\n${painters}\n${tile6}\nreturn { stoneP, plasterP, woodP, tileP, tileP6, thatchP };`)() as Mockup;
})();

/** The parameters the mockup's materialsBC('c') paints each with (masonry: the plan's metres 2 and rows 5; roof tile: 6 rows, P21). */
const LOOK_C = {
  masonry: { metres: 2, rows: 5, k: 3, joint: 0.016, bevel: 0.06, chip: 0.05, base: [0.55, 0.52, 0.47], vary: 0.16, hue: 0.06, lichen: 0.38, streak: 0.28, seed: 2 } as const,
  timber: { planks: 5, base: [0.4, 0.29, 0.19], grey: 0.35, seed: 75 } as const,
};

const theirs: Record<Name, TexelPainter> = {
  masonry: mockup.stoneP(LOOK_C.masonry),
  plaster: mockup.plasterP({}),
  // The mockup's planks run along v; here the grain runs along u (the solid kit puts u along a beam and a log), so the
  // timber is the mockup's painted with u and v swapped.
  timber: ((wood) => (u: number, v: number, o: Texel) => wood(v, u, o))(mockup.woodP(LOOK_C.timber)),
  rooftile: mockup.tileP6(),
  thatch: mockup.thatchP(),
};

test.each(NAMES)('%s base painter matches the mockup texel for texel', (name) => {
  const base: Record<Name, TexelPainter> = {
    masonry: masonryP(LOOK_C.masonry), plaster: plasterP(),
    timber: timberP(LOOK_C.timber), thatch: thatchP(), rooftile: tileP({ rows: 6 }),
  };
  const ours = base[name];
  const a: Texel = { h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 }, b: Texel = { ...a };
  for (let i = 0; i < 400; i++) {
    const u = ((i * 37 + 0.5) % 401) / 401, v = ((i * 113 + 0.25) % 397) / 397;
    Object.assign(a, { h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });
    Object.assign(b, a);
    ours(u, v, a);
    theirs[name](u, v, b);
    expect(a, `${name} at ${u}, ${v}`).toEqual(b);
  }
});

const oak = (BUILDING_SETS.timber as TexelSet).paint;
const sawn = timberP({ ...LOOK_C.timber, knots: false });
function sample(p: TexelPainter, u: number, v: number): Texel {
  const texel = { h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 };
  p(u, v, texel);
  return texel;
}

test('the stone has narrow recessed beds of light mortar and a roughness range across the faces', () => {
  const stone = (BUILDING_SETS.masonry as TexelSet).paint;
  let joints = 0, lime = 0, depth = 0, rock = 0, peak = 0, smoothest = 1, roughest = 0;
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const { ro, r, h } = sample(stone, (x + 0.5) / 128, (y + 0.5) / 128);
    if (ro === 1) {
      joints++;
      depth += h;
      lime += r;
    } else {
      peak += h;
      rock += r;
      smoothest = Math.min(smoothest, ro);
      roughest = Math.max(roughest, ro);
    }
  }
  const faces = 128 ** 2 - joints;
  expect(joints / 128 ** 2).toBeGreaterThan(0.025);
  expect(joints / 128 ** 2).toBeLessThan(0.075);
  expect(lime / joints).toBeGreaterThan(0.55 * rock / faces);
  expect(peak / faces - depth / joints).toBeGreaterThan(0.24);
  expect(roughest - smoothest).toBeGreaterThan(0.2);
});

test('lime wash has fine aggregate in both the albedo and the surface relief', () => {
  const plaster = (BUILDING_SETS.plaster as TexelSet).paint;
  let tint = 0, height = 0;
  for (let i = 0; i < 512; i++) {
    const u = (i + 0.5) / 512, v = (i * 137 % 512 + 0.5) / 512;
    const a = sample(plaster, u, v), b = sample(plaster, u + 1 / 512, v);
    tint += Math.abs(a.r - b.r);
    height += Math.abs(a.h - b.h);
  }
  expect(tint / 512).toBeGreaterThan(0.006);
  expect(height / 512).toBeGreaterThan(0.012);
});

test('straw overlaps vary along the eave, with four visible courses and cooler weathered reeds', () => {
  const straw = (BUILDING_SETS.thatch as TexelSet).paint;
  for (let course = 0; course < 4; course++) {
    let below = 0, above = 0, head = 0, overlap = 0, pale = 0;
    for (let i = 0; i < 128; i++) {
      const u = (i + 0.5) / 128, v = course / 4, edge = sample(straw, u, v);
      if (edge.h < 0.4) below++;
      if (edge.h > 0.6) above++;
      const exposed = sample(straw, u, v + 0.06);
      head += exposed.r;
      overlap += sample(straw, u, v - 0.04).r;
      if (exposed.b / exposed.r > 0.48) pale++;
    }
    expect(Math.min(below, above)).toBeGreaterThan(12);
    expect(head).toBeGreaterThan(1.12 * overlap);
    expect(pale).toBeGreaterThan(18);
  }
});

test('roof tile faces wear unevenly and their lower edges retain a shadow across the course', () => {
  const fired = (BUILDING_SETS.rooftile as TexelSet).paint;
  const plain = tileP({ rows: 6 });
  let dull = 0, nick = 0, face = 0, edge = 0;
  for (let i = 0; i < 512; i++) {
    const u = (i + 0.5) / 512, v = (i % 6 + 0.05) / 6;
    const base = sample(plain, u, v), tile = sample(fired, u, v);
    if (tile.ro > base.ro + 0.015) dull++;
    if (tile.h < base.h - 0.06) nick++;
    // Compare across the whole course as a dark patch of moss can cross a single tile.
    face += sample(fired, u, v + 0.3 / 6).r;
    edge += sample(fired, u, v + 0.94 / 6).r;
  }
  expect(dull).toBeGreaterThan(20);
  expect(nick).toBeGreaterThan(10);
  expect(face).toBeGreaterThan(1.45 * edge);
});

test('each plank has a darker, denser knot, with a rough incised ring on the beam strip', () => {
  for (const [u, v] of [[0.32, 0.092], [0.76, 0.335], [0.99, 0.481], [0.49, 0.665], [0.14, 0.924]]) {
    const heart = sample(oak, u, v), plain = sample(sawn, u, v);
    expect(heart.r).toBeLessThan(plain.r * 0.8);
    expect(heart.ro).toBeLessThan(plain.ro - 0.1);
    expect(heart.h).toBeLessThan(plain.h);
  }
  const rim = sample(oak, 0.32, 0.1053), heart = sample(oak, 0.32, 0.092);
  expect(rim.h).toBeLessThan(heart.h);
  expect(rim.ro).toBeGreaterThan(heart.ro + 0.15);
});

test('the knot across the repeat is continuous and the gaps and bevels stay in place', () => {
  const left = sample(oak, 1 - 1e-8, 0.481), right = sample(oak, 1e-8, 0.481);
  for (const k of ['h', 'r', 'g', 'b', 'ro'] as const) expect(left[k]).toBeCloseTo(right[k], 5);
  for (let i = 0; i < 5; i++) for (const offset of [-0.06, -0.01, 0, 0.01, 0.06]) {
    const v = (i + offset) / 5;
    for (const u of [0, 0.14, 0.32, 0.49, 0.76, 0.99]) expect(sample(oak, u, v)).toEqual(sample(sawn, u, v));
  }
});

test('the painters are the mockup\'s factories, so a later set can take other parameters', () => {
  const u = 0.31, v = 0.77, a: Texel = { h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 }, b: Texel = { ...a };
  masonryP({ seed: 9, rows: 4, metres: 4 })(u, v, a);
  mockup.stoneP({ seed: 9, rows: 4, metres: 4 })(u, v, b);
  expect(a).toEqual(b);
  for (const [ours, mine] of [[plasterP, mockup.plasterP], [tileP, mockup.tileP], [thatchP, mockup.thatchP]] as const) {
    Object.assign(a, { h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });
    Object.assign(b, a);
    ours({ seed: 5 })(u, v, a);
    mine({ seed: 5 })(u, v, b);
    expect(a).toEqual(b);
  }
  Object.assign(a, { h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });
  Object.assign(b, a);
  timberP({ planks: 1, gaps: false, seed: 72 })(u, v, a);
  mockup.woodP({ planks: 1, gaps: false, seed: 72 })(v, u, b);
  expect(a).toEqual(b);
});

test('the timber\'s grain runs along u: its streaks change slowly along u and quickly across it, in v', () => {
  const px = painted('timber'), w = 64, h = 64, at = (x: number, y: number, k: number): number => px[(y * w + x) * 4 + k];
  let along = 0, across = 0;
  for (let k = 0; k < 3; k++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        along += Math.abs(at((x + 1) % w, y, k) - at(x, y, k));
        across += Math.abs(at(x, (y + 1) % h, k) - at(x, y, k));
      }
    }
  }
  expect(across).toBeGreaterThan(2 * along);
});
