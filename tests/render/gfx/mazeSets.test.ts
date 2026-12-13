import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { MAZE_SETS, WALL_COURSE, WALL_GRID, courses, detailPainter, flagPainter, rockPainter, wallPainter, type Block } from '../../../src/render/gfx/paint/mazeSets';
import { mulberry32 } from '../../../src/render/gfx/paint/noise';
import { setJob, standIns, type Texel, type TexelPainter, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { setKey, setKeys } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';
import { WORKER_PAINT_MS, paintWait } from '../../../src/render/gfx/textureBank';
import { fnv } from '../texturePins';

// The maze's texture sets: look C's wall stone, flagstones and rock, with their relief, and the shaders' noise, ported
// from the approved mockup's painters (mockup-maze.html: courses, wallPainter, flagPainter, rockPainter, detail, paint).

const NAMES = ['mazewall', 'mazeflags', 'mazerock', 'mazenoise'] as const;
type Name = (typeof NAMES)[number];
const RELIEF = ['mazewall', 'mazeflags', 'mazerock'] as const;

/** Each set painted at 128 (the tests' side), once. */
const painted = new Map<string, Uint8Array>();
const paint = (key: string): Uint8Array => {
  let px = painted.get(key);
  if (!px) painted.set(key, (px = paintAll(key as `${string}@${number}`)));
  return px;
};
const at128 = (name: Name): Uint8Array => paint(`${name}@128`);

/** The share of texels of map `map` (n bytes a map) whose channel k is `value`. */
function share(px: Uint8Array, n: number, map: number, k: number, value: number): number {
  let hit = 0;
  for (let i = map * n + k; i < (map + 1) * n; i += 4) if (px[i] === value) hit++;
  return hit / (n / 4);
}

/** Channel k's mean over map `map`. */
function mean(px: Uint8Array, n: number, map: number, k: number): number {
  let s = 0;
  for (let i = map * n + k; i < (map + 1) * n; i += 4) s += px[i];
  return s / (n / 4);
}

const avg = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** The relief's heights (the normal map's alpha) where the albedo's mask is 0 (a joint) or 255 (stone). */
function heightsWhere(px: Uint8Array, n: number, where: 'joint' | 'stone'): number[] {
  const out: number[] = [];
  for (let i = 3; i < n; i += 4) if (px[i] === (where === 'joint' ? 0 : 255)) out.push(px[n + i]);
  return out;
}

/** Mean luma (Rec. 709, of the bytes) of the albedo where its mask is 0. */
function jointLuma(px: Uint8Array, n: number): number {
  let s = 0, c = 0;
  for (let i = 0; i < n; i += 4) {
    if (px[i + 3] !== 0) continue;
    s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    c++;
  }
  return s / c;
}

/**
 * The mean |Δ| per channel (RGBA) between each pair of neighbouring lines of one w × h map, in order: along u, column
 * x against column x + 1; along v, row y against row y + 1. The last pair is the seam: the last line against the first.
 */
function lineSteps(px: Uint8Array, w: number, h: number, along: 'u' | 'v'): number[] {
  const lines = along === 'u' ? w : h, length = along === 'u' ? h : w, out: number[] = [];
  const at = (x: number, y: number, k: number): number => px[(y * w + x) * 4 + k];
  for (let i = 0; i < lines; i++) {
    const j = (i + 1) % lines;
    let s = 0;
    for (let t = 0; t < length; t++) {
      for (let k = 0; k < 4; k++) s += along === 'u' ? Math.abs(at(j, t, k) - at(i, t, k)) : Math.abs(at(t, j, k) - at(t, i, k));
    }
    out.push(s / (4 * length));
  }
  return out;
}

/**
 * The FNV-1a hash of each set's bytes painted at 128, from the first green run: any change to a painter or to the relief
 * job shows here. Moving a pin changes bytes players have cached, so it needs a PAINT_VERSION bump (painters.ts).
 */
const PINS: Record<Name, number> = {
  mazewall: 0xd39de661,
  mazeflags: 0x0d7dfad2,
  mazerock: 0x34a1728e,
  mazenoise: 0x34f6d0ba,
};

/** mazerock painted at its High side, 512, where its blurs' radii are 3 and 13: a pin like the others. */
const ROCK_512_PIN = 0xa96d0e86;

test("the maze's sets and their keys", () => {
  expect(setKeys('high')).toEqual(expect.arrayContaining(['mazewall@1024', 'mazeflags@1024', 'mazerock@512', 'mazenoise@512']));
  expect(setKeys('low')).toEqual(expect.arrayContaining(['mazewall@512', 'mazeflags@512', 'mazerock@256', 'mazenoise@512']));
  expect(paintShape('mazewall@1024')).toEqual({ w: 1024, h: 1024, maps: 3 });
  expect(paintShape('mazeflags@1024')).toEqual({ w: 1024, h: 1024, maps: 3 });
  expect(paintShape('mazerock@512')).toEqual({ w: 512, h: 512, maps: 3 });
  expect(paintShape('mazenoise@512')).toEqual({ w: 512, h: 512, maps: 1 });
  expect(paintWait('mazewall@1024')).toBe(WORKER_PAINT_MS * 12);
  expect(Object.keys(MAZE_SETS)).toEqual([...NAMES]);
});

test('the sets are what look C gives them: sizes, metres and relief (the mockup\'s worker), square (P19)', () => {
  const want: Record<Name, Partial<TexelSet>> = {
    mazewall: { maps: 3, size: 1024, metres: 4, relief: { depth: 0.026, cavity: [1.8, 0.9] } },
    mazeflags: { maps: 3, size: 1024, metres: 4, relief: { depth: 0.05, cavity: [1.4, 1.0] } },
    mazerock: { maps: 3, size: 512, metres: 1.5, relief: { depth: 0.022, cavity: [1.2, 1.0] } },
    mazenoise: { maps: 1, size: 512, metres: 1, fixed: true, data: true },
  };
  for (const name of NAMES) {
    const spec = MAZE_SETS[name] as TexelSet;
    expect(spec, name).toMatchObject({ kind: 'texels', ...want[name] });
    expect(spec.height, name).toBeUndefined(); // square: a normal leans the same both ways (P19)
    expect(spec.clear, name).toBeUndefined(); // every one stands in opaque
  }
  for (const name of RELIEF) expect(MAZE_SETS[name].data, name).toBeUndefined();
  expect((MAZE_SETS.mazenoise as TexelSet).relief).toBeUndefined();
  // The noise stands in at its painted mean in every channel, alpha too: its macro channel reads 0.5, not 1.
  expect(standIns(MAZE_SETS.mazenoise)).toEqual([[119, 109, 125, 128]]);
  for (const name of RELIEF) expect(standIns(MAZE_SETS[name])[0][3], name).toBe(255); // opaque, no joint (F-19)
  expect(setKey('mazenoise', 'low')).toBe('mazenoise@512');
});

test('the wall has recessed joints and flat faces', () => {
  const b = paint('mazewall@256'), n = 256 * 256 * 4;
  const joints = share(b, n, 0, 3, 0);
  expect(joints).toBeGreaterThan(0.02); // texels in a joint
  expect(joints).toBeLessThan(0.15);
  expect(avg(heightsWhere(b, n, 'joint'))).toBeLessThan(avg(heightsWhere(b, n, 'stone')) - 100); // of 255
  // The faces are flat-dressed: most of the stone stands in the top fifth of the relief.
  const stone = heightsWhere(b, n, 'stone');
  expect(stone.filter((h) => h > 0.8 * 255).length / stone.length).toBeGreaterThan(0.9);
});

test('the flags have fewer, wider joints than the wall, soil-dark', () => {
  const flags = at128('mazeflags'), wall = at128('mazewall'), n = 128 * 128 * 4;
  const joints = (px: Uint8Array) => share(px, n, 0, 3, 0);
  expect(joints(flags)).toBeGreaterThan(0.03);
  expect(joints(flags)).toBeLessThan(0.2);
  expect(joints(flags)).toBeGreaterThan(joints(wall)); // 5 courses and 1.6 cm joints, against 7 and 0.7 cm
  expect(jointLuma(flags, n)).toBeLessThan(60);
  expect(jointLuma(flags, n)).toBeLessThan(jointLuma(wall, n)); // soil and grit, not the wall's lime
});

test.each(['mazewall', 'mazeflags'] as const)('%s has mineral veins and narrow fissures across its faces, with deeper wear at the corners', (name) => {
  const wall = name === 'mazewall', plain = wall ? wallPainter(2) : flagPainter(9);
  const finish = (MAZE_SETS[name] as TexelSet).paint;
  const find = wall ? WALL_GRID : courses(mulberry32(9), 4, 5, 0.6, 0.45, 0.75, 0.8);
  const c: Block = { dx0: 0, dx1: 0, dy0: 0, dy1: 0, ids: [], r: 0, j: 0 };
  const size = 192, a: Texel = { h: 0, r: 0, g: 0, b: 0, ro: 0, a: 1 }, b: Texel = { ...a };
  let faces = 0, veins = 0, splits = 0, corners = 0, spalls = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    find(4 * u, 4 * v, c);
    plain(u, v, a);
    finish(u, v, b);
    if (b.a < 0.95) continue;
    const dx = Math.min(c.dx0, c.dx1), dy = Math.min(c.dy0, c.dy1);
    // Broken stone is lower, darker and rougher. The veins are smoother and paler.
    const broken = b.h < a.h - 0.075 && b.g < a.g - 0.05 && b.ro > a.ro + 0.02;
    if (Math.min(dx, dy) > 0.13) {
      faces++;
      if (b.g > a.g + 0.055 && b.ro < a.ro - 0.08) veins++;
      if (broken) splits++;
    } else if (dx + dy < 0.1) {
      corners++;
      if (broken) spalls++;
    }
  }
  expect(veins / faces).toBeGreaterThan(0.005);
  expect(splits / faces).toBeGreaterThan(0.002);
  expect(splits / faces).toBeLessThan(0.02);
  expect(spalls / corners).toBeGreaterThan(0.1);
});

test('the noise spreads each channel over at least 180 of 255', () => {
  const px = paint('mazenoise@512');
  for (let k = 0; k < 4; k++) {
    let lo = 255, hi = 0;
    for (let i = k; i < px.length; i += 4) {
      lo = Math.min(lo, px[i]);
      hi = Math.max(hi, px[i]);
    }
    expect(hi - lo, `channel ${k}`).toBeGreaterThanOrEqual(180);
  }
});

describe('the tallest course', () => {
  // The wall's courses, as wallPainter lays them (mockup-maze.html: courses(R, 4, 7, 0.42, 0.34, 0.7, 0.85), seed 2).
  const find = courses(mulberry32(2), 4, 7, 0.42, 0.34, 0.7, 0.85);
  const heights = find.ys.slice(1).map((y, r) => y - find.ys[r]);
  const tallest = heights.indexOf(Math.max(...heights));

  test('WALL_COURSE is the tallest course, less 1 cm of joint at either side', () => {
    expect(WALL_COURSE.hi - WALL_COURSE.lo).toBeGreaterThan(0.46);
    expect(WALL_COURSE.lo).toBeCloseTo(find.ys[tallest] + 0.01, 10);
    expect(WALL_COURSE.hi).toBeCloseTo(find.ys[tallest + 1] - 0.01, 10);
  });

  test('is whole: no joint texel between WALL_COURSE.lo and hi', () => {
    const side = 256, px = paint(`mazewall@${side}`), c: Block = { dx0: 0, dx1: 0, dy0: 0, dy1: 0, ids: [0, 0, 0], r: 0, j: 0 };
    let checked = 0, inJoint = 0;
    for (let y = 0; y < side; y++) {
      const Y = ((y + 0.5) / side) * 4;
      if (Y < WALL_COURSE.lo || Y > WALL_COURSE.hi) continue;
      for (let x = 0; x < side; x++) {
        find(((x + 0.5) / side) * 4, Y, c);
        expect(c.r).toBe(tallest);
        if (Math.min(c.dx0, c.dx1) <= 0.02) continue; // beside a head joint
        checked++;
        if (px[(y * side + x) * 4 + 3] === 0) inJoint++;
      }
    }
    expect(checked).toBeGreaterThan(0.8 * side * Math.floor((WALL_COURSE.hi - WALL_COURSE.lo) * (side / 4)));
    expect(inJoint).toBe(0);
    // And it is tight: each row of texels just past it holds the bed joint, the length of the wall.
    const row = (Y: number) => (Math.floor((Y / 4) * side) + side) % side;
    for (const y of [row(WALL_COURSE.lo - 0.01), row(WALL_COURSE.hi + 0.01)]) {
      let open = 0;
      for (let x = 0; x < side; x++) if (px[(y * side + x) * 4 + 3] < 255) open++;
      expect(open, `row ${y}`).toBeGreaterThan(0.9 * side);
    }
  });
});

describe('the wall grid', () => {
  test('WALL_GRID is the wall painter\'s own courses, rows and all', () => {
    const find = courses(mulberry32(2), 4, 7, 0.42, 0.34, 0.7, 0.85);
    expect(WALL_GRID.ys).toEqual(find.ys);
    expect(WALL_GRID.rows).toEqual(find.rows);
    expect(WALL_GRID.rows).toHaveLength(7);
    for (const { xs, off } of WALL_GRID.rows) {
      expect(xs[0]).toBe(0);
      for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1]);
      expect(Math.abs(xs[xs.length - 1] - 4)).toBeLessThan(1e-12);
      expect(off).toBeGreaterThanOrEqual(0);
      expect(off).toBeLessThan(4);
    }
    let seed = 11;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const a: Block = { dx0: 0, dx1: 0, dy0: 0, dy1: 0, ids: [0, 0, 0], r: 0, j: 0 }, b: Block = { ...a };
    for (let i = 0; i < 2000; i++) {
      const X = -8 + 16 * rand(), Y = -8 + 16 * rand();
      WALL_GRID(X, Y, a); find(X, Y, b);
      expect([a.r, a.j]).toEqual([b.r, b.j]);
    }
  });
});

describe.each(NAMES)('%s', (name) => {
  const { w, h, maps } = paintShape(`${name}@128`), n = w * h * 4;

  test('tiles: no step across the seam bigger than across the roughest line inside', () => {
    const px = at128(name);
    expect(px.length).toBe(n * maps);
    for (let m = 0; m < maps; m++) {
      const map = px.subarray(m * n, (m + 1) * n);
      for (const along of ['u', 'v'] as const) {
        const steps = lineSteps(map, w, h, along), seam = steps.pop()!;
        expect(seam, `map ${m} along ${along}`).toBeLessThanOrEqual(Math.max(...steps) + 2);
      }
    }
  });

  test("its flat colour is its painted mean within 6, and a relief set's roughness its painted roughness", () => {
    const px = at128(name), spec = MAZE_SETS[name] as TexelSet;
    for (let k = 0; k < spec.flat.length; k++) expect(Math.abs(mean(px, n, 0, k) - spec.flat[k]), `channel ${k}`).toBeLessThanOrEqual(6);
    if (spec.relief) expect(Math.abs(mean(px, n, 2, 1) / 255 - spec.rough)).toBeLessThan(0.03);
  });

  test('paints the same bytes every time', () => expect(fnv(at128(name))).toBe(PINS[name]));
});

describe.each(RELIEF)('%s', (name) => {
  const n = 128 * 128 * 4;

  test('its normals are unit and face out, its third map cavity, roughness and no blue', () => {
    const px = at128(name);
    for (let i = n; i < 2 * n; i += 4) {
      const x = px[i] / 127.5 - 1, y = px[i + 1] / 127.5 - 1, z = px[i + 2] / 127.5 - 1;
      const len = Math.hypot(x, y, z);
      if (!(len > 0.95 && z > 0.3)) expect({ i, len, z }).toEqual('a unit normal facing out');
    }
    for (let i = 2 * n; i < 3 * n; i += 4) {
      if (px[i] < 51 || px[i + 2] !== 0 || px[i + 3] !== 255) expect({ i, cavity: px[i], b: px[i + 2], a: px[i + 3] }).toEqual('cavity at most 0.8, blue 0');
    }
    expect(share(px, n, 1, 3, 255)).toBeGreaterThan(0); // the height spans 0..1
    expect(share(px, n, 1, 3, 0)).toBeGreaterThan(0);
  });
});

test.each(NAMES)('%s wraps: a texel and the same texel a copy over are the same', (name) => {
  // The painter contract (pbr.ts): it must wrap, so the set tiles. Each maze painter is defined for any u and v above 0,
  // so a copy over in u or in v paints the same texel: a lattice that does not wrap, courses that do not, a stagger that
  // does not repeat across the seam, or a ramp shows here.
  const p = (MAZE_SETS[name] as TexelSet).paint, fresh = (): Texel => ({ h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 });
  for (let i = 0; i < 400; i++) {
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

// ---------------------------------------------------------------------------------------------------------------------
// The port, byte for byte: each set against the mockup's own worker (its paint, blur and painters), run from its source.

type Painter = (u: number, v: number, o: Record<string, number>) => void;
interface Mockup {
  paint(size: number, painter: Painter, depthM: number, tileM: number, aoK: readonly number[]): { albedo: Uint8Array; normal: Uint8Array; orm: Uint8Array };
  detail(size: number, seed: number): { data: Uint8Array };
  wallPainter(seed: number): Painter;
  flagPainter(seed: number): Painter;
  rockPainter(seed: number): Painter;
}
const mockup = ((): Mockup => {
  const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-maze.html', import.meta.url), 'utf8');
  const a = html.indexOf('function mulberry32'), b = html.indexOf('self.onmessage', a);
  if (a < 0 || b < 0) throw new Error('the mockup has no painters script');
  return new Function(`'use strict';\n${html.slice(a, b)}\nreturn { paint, detail, wallPainter, flagPainter, rockPainter };`)() as Mockup;
})();

/** The mockup's worker messages (paintInWorkers and self.onmessage): each set's painter, seed, relief and tile. */
const WORKER: Record<(typeof RELIEF)[number], { painter: (seed: number) => Painter; seed: number; depth: number; tile: number; aoK: number[] }> = {
  mazewall: { painter: (s) => mockup.wallPainter(s), seed: 2, depth: 0.026, tile: 4, aoK: [1.8, 0.9] },
  mazeflags: { painter: (s) => mockup.flagPainter(s), seed: 9, depth: 0.05, tile: 4, aoK: [1.4, 1.0] },
  mazerock: { painter: (s) => mockup.rockPainter(s), seed: 5, depth: 0.022, tile: 1.5, aoK: [1.2, 1.0] },
};

/** The bytes that differ between two buffers of one length. */
function differing(a: Uint8Array, b: Uint8Array): number {
  expect(a.length).toBe(b.length);
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

test.each(RELIEF)('%s base layer matches the mockup before weathering, with unchanged joint masks after it', (name) => {
  const m = WORKER[name], theirs = mockup.paint(128, m.painter(m.seed), m.depth, m.tile, m.aoK);
  const spec = MAZE_SETS[name] as TexelSet;
  const plain = { mazewall: wallPainter, mazeflags: flagPainter, mazerock: rockPainter }[name];
  const job = setJob({ ...spec, paint: plain(m.seed) }, 128, 128);
  while (job.step()) { /* finish all maps */ }
  const ours = job.out, n = 128 * 128 * 4;
  expect(differing(ours.subarray(0, n), theirs.albedo)).toBe(0);
  expect(differing(ours.subarray(n, 2 * n), theirs.normal)).toBe(0);
  expect(differing(ours.subarray(2 * n, 3 * n), theirs.orm)).toBe(0);
  const finished = at128(name);
  let rougher = 0, polished = 0, reliefChanges = 0;
  for (let i = 0; i < n; i += 4) {
    if (finished[i + 3] !== ours[i + 3]) throw new Error(`joint mask changed at texel ${i / 4}`);
    if (ours[i + 3] === 0) {
      expect(finished.subarray(i, i + 3)).toEqual(ours.subarray(i, i + 3));
      expect(finished[2 * n + i + 1]).toBe(ours[2 * n + i + 1]);
    }
    const delta = finished[2 * n + i + 1] - ours[2 * n + i + 1];
    if (delta > 6) rougher++;
    if (delta < -12) polished++;
    if (Math.abs(finished[n + i + 3] - ours[n + i + 3]) > 4) reliefChanges++;
  }
  if (name === 'mazerock') expect(differing(ours, finished)).toBe(0);
  else {
    expect(reliefChanges).toBeGreaterThan(300);
    if (name === 'mazewall') expect(rougher).toBeGreaterThan(300);
    else expect(polished).toBeGreaterThan(300);
  }
});

test('mazerock at 512 paints what the mockup paints, byte for byte: its blurs at radii 3 and 13, as w / 200 and w / 40 give', () => {
  // At 128 both radii are held at their least (2 and 4), so this side is where the radii's scaling shows.
  const m = WORKER.mazerock, theirs = mockup.paint(512, m.painter(m.seed), m.depth, m.tile, m.aoK), ours = paint('mazerock@512');
  const n = 512 * 512 * 4;
  expect(differing(ours.subarray(0, n), theirs.albedo)).toBe(0);
  expect(differing(ours.subarray(n, 2 * n), theirs.normal)).toBe(0);
  expect(differing(ours.subarray(2 * n, 3 * n), theirs.orm)).toBe(0);
  expect(fnv(ours)).toBe(ROCK_512_PIN);
});

test('mazenoise paints what the mockup\'s detail paints, byte for byte', () => {
  expect(differing(paint('mazenoise@512'), mockup.detail(512, 13).data)).toBe(0);
});

test('the painters are the mockup\'s factories, so a later set can take another seed', () => {
  const ours: Record<string, (seed: number) => TexelPainter> = { wallPainter, flagPainter, rockPainter };
  for (const [k, make] of Object.entries(ours)) {
    for (const seed of [3, 41]) {
      const a = make(seed), b = (mockup[k as 'wallPainter'] as (s: number) => Painter)(seed);
      for (let i = 0; i < 200; i++) {
        const u = ((i * 37 + 0.5) % 401) / 401, v = ((i * 113 + 0.25) % 397) / 397;
        const x: Texel = { h: 0, r: 0, g: 0, b: 0, ro: 0.9, a: 1 }, y = { h: 0, r: 0, g: 0, b: 0, ro: 0.9, m: 1 };
        a(u, v, x);
        b(u, v, y);
        expect({ ...x }, `${k}(${seed}) at ${u}, ${v}`).toEqual({ h: y.h, r: y.r, g: y.g, b: y.b, ro: y.ro, a: y.m });
      }
    }
  }
  const o: Texel = { h: 0, r: 0, g: 0, b: 0, ro: 1, a: 1 }, theirs = mockup.detail(10, 7).data, j = (6 * 10 + 3) * 4;
  detailPainter(7)(0.35, 0.65, o); // texel (3, 6) of 10
  expect([o.r, o.g, o.b, o.a].map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255))).toEqual([...theirs.subarray(j, j + 4)]);
});
