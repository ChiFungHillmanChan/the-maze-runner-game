import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { mulberry32 as coreMulberry32 } from '../../../src/core/rng';
import { BUILDING_SETS } from '../../../src/render/gfx/paint/buildingSets';
import { FX_CARDS } from '../../../src/render/gfx/paint/fxCards';
import { GROUND_SETS } from '../../../src/render/gfx/paint/groundSets';
import { MAZE_CARDS } from '../../../src/render/gfx/paint/mazeCards';
import { MAZE_SETS } from '../../../src/render/gfx/paint/mazeSets';
import { fbm, hash2, mulberry32, noise3, vnoise } from '../../../src/render/gfx/paint/noise';
import { HUSK_SETS } from '../../../src/render/gfx/paint/huskSets';
import { PEOPLE_SETS } from '../../../src/render/gfx/paint/peopleSets';
import { PLANT_CARDS } from '../../../src/render/gfx/paint/plantCards';
import { STORY_SETS } from '../../../src/render/gfx/paint/storySets';
import { setJob, setShape, standIns, type CardSet, type TexelPainter, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { BASE_SETS, DRAWN_SETS, MAZE_DRAWN_SETS, SETS, STORY_DRAWN_SETS, setKey, setKeys, setSide, setSpec } from '../../../src/render/gfx/paint/sets';
import { PAINT_SIZE, PAINT_VERSION, paintAll, paintJob, paintShape } from '../../../src/render/gfx/painters';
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

test('a texel set paints its albedo in spans of at most 256 texels a step, so a step stays short at any width (paintSlices)', () => {
  // The relief job's rule, for every texel set: at 512 a row of masonry is two spans, then the normal and roughness a row.
  for (const maps of [1, 2, 3] as const) {
    let calls = 0, most = 0, steps = 0, more = true;
    const counted: TexelSet = { ...step, maps, size: 512, paint: (u, v, o) => { calls++; step.paint(u, v, o); } };
    const job = setJob(counted, 512, 512);
    while (more) {
      calls = 0;
      more = job.step();
      steps++;
      most = Math.max(most, calls);
    }
    expect(most, `maps ${maps}`).toBe(256);
    expect(steps, `maps ${maps}`).toBe(512 * 2 + 512 * (maps - 1));
  }
  // A side that is not a whole number of spans: 300 is a span of 256 and one of 44.
  const odd = setJob(step, 300, 300);
  let steps = 0;
  while (odd.step()) steps++;
  expect(steps + 1).toBe(300 * 2 + 300 * 2);
});

test('the spans change no byte: wide sets hash as they did painted a row a step', () => {
  // From the row-a-step job, before the spans. At 64 (every family's pins) a row is one span, so these sides hold it.
  const before: Record<string, number> = {
    'masonry@512': 0x9062487f, 'plaster@512': 0x1221bc35, 'mazenoise@512': 0x7e974e5d, 'masonry@300': 0xda0b0ac8,
  };
  for (const [key, pin] of Object.entries(before)) expect(fnv(paintAll(key as `${string}@${number}`)), key).toBe(pin);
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

/** A set painted at w × h, at once, with its shape. */
const painted = (spec: TexelSet, w: number, h: number): { out: Uint8Array; w: number; h: number } => {
  const job = setJob(spec, w, h);
  while (job.step());
  return { out: job.out, w, h };
};

/** Rows y0 .. y0 + rows − 1 of map `map` of a painted set, as its bytes. */
const rowsOf = (p: { out: Uint8Array; w: number; h: number }, map: number, y0: number, rows: number): number[] => {
  const at = (map * p.h + y0) * p.w * 4;
  return [...p.out.subarray(at, at + rows * p.w * 4)];
};

test('a layered set paints each layer as a set of its own would: its own v, its normals wrapped within it', () => {
  // layer 0 is level at 0.5; layer 1 is raised on its top half. Wrapped across the whole height instead, layer 0's last row
  // would lean toward layer 1's raised first row, and layer 1's first row would lean against layer 0's 0.5.
  const paint: TexelPainter = (_u, v, o, layer) => { o.h = layer === 0 ? 0.5 : v < 0.5 ? 1 : 0; o.r = o.g = o.b = 0.5; };
  const common = { kind: 'texels', maps: 2, size: 8, metres: 1, strength: 4, rough: 0.5, flat: [128, 128, 128] } as const;
  const both = painted({ ...common, height: 16, layers: 2, paint }, 8, 16);
  const alone = (layer: number) => painted({ ...common, paint: (u, v, o) => paint(u, v, o, layer) }, 8, 8);
  // each map of `both` is the two lone sets' same map, one above the other, byte for byte
  for (const map of [0, 1]) for (const layer of [0, 1]) expect(rowsOf(both, map, layer * 8, 8)).toEqual(rowsOf(alone(layer), map, 0, 8));
  // The painter is told each texel's layer and its v within the layer; a set without layers says layer 0.
  const seen = new Set<string>();
  const spy: TexelPainter = (_u, v, _o, layer) => void seen.add(`${layer} ${v}`);
  painted({ ...common, maps: 3, height: 12, layers: 3, paint: spy }, 4, 12);
  expect([...seen].sort()).toEqual(['0 0.125', '0 0.375', '0 0.625', '0 0.875', '1 0.125', '1 0.375', '1 0.625', '1 0.875', '2 0.125', '2 0.375', '2 0.625', '2 0.875']);
  seen.clear();
  painted({ ...common, paint: spy }, 4, 2);
  expect([...seen].sort()).toEqual(['0 0.25', '0 0.75']);
});

test('a set without layers paints the bytes it painted before', () => {
  // Pinned before layers were added: the checker, and a tall set whose height, colour and roughness all change with v.
  expect(fnv(paintAll('check@64'))).toBe(0xaa94fe45);
  const tall: TexelSet = {
    kind: 'texels', maps: 3, size: 64, height: 128, metres: 1, strength: 4, rough: 0.5, flat: [128, 128, 128],
    paint: (u, v, o) => {
      o.h = fbm(u, v, 4, 8, 3, 9);
      o.r = u;
      o.g = v;
      o.b = 0.5;
      o.ro = v;
    },
  };
  expect(fnv(painted(tall, 64, 128).out)).toBe(0x84e8c928);
  // One layer of a square set is the whole set: the same bytes.
  expect(fnv(painted({ ...(SETS.check as TexelSet), layers: 1 }, 64, 64).out)).toBe(0xaa94fe45);
});

test('a layered set is whole square tiles (P19): a height the layers do not divide, a tile that is not square, or a count of layers that is not a whole number above 0, is refused', () => {
  const flat: TexelSet = { kind: 'texels', maps: 3, size: 8, height: 16, metres: 1, strength: 1, rough: 0.5, flat: [0, 0, 0], paint: () => {} };
  // 3 does not divide 16; 4 and 1 make tiles of 8 × 4 and 8 × 16, not square.
  for (const layers of [3, 4, 1, 0, -2, 1.5, Number.NaN]) expect(() => setJob({ ...flat, layers }, 8, 16), String(layers)).toThrow();
  expect(() => setJob({ ...flat, layers: 2 }, 8, 16)).not.toThrow();
  expect(() => setJob({ ...flat, layers: 2 }, 16, 32)).not.toThrow();
  expect(() => setJob({ ...flat, layers: 2 }, 16, 16)).toThrow(); // painted at the wrong side for its shape: 16 × 8 tiles
  expect(() => setJob(flat, 8, 16)).not.toThrow(); // without layers a set may be tall, as it was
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

// A relief set (the maze's stone): a tent of height across u, 0.1 m deep over its metre, with a joint at its foot.
const tent: TexelSet = {
  kind: 'texels', maps: 3, size: 64, metres: 1, strength: 0, rough: 0.5, flat: [128, 128, 128], relief: { depth: 0.1, cavity: [1, 1] },
  paint: (u, _v, o) => {
    o.h = u < 0.5 ? 2 * u : 2 - 2 * u;
    o.r = o.g = o.b = 0.5;
    o.ro = 0.25;
    o.a = u < 0.1 ? 0 : 1;
  },
};

test('a relief set keeps its mask, leans by the real slope, and carries its height', () => {
  const job = setJob(tent, 64, 64);
  let steps = 1;
  while (job.step()) steps++;
  expect(steps).toBe(64 * 4); // albedo, the blurs, the normal, the third map: a row a step
  expect(job.out.length).toBe(64 * 64 * 4 * 3);
  const at = (map: number, x: number) => texel(job.out, 64, 64, map, x, 8);
  expect(at(0, 2)[3]).toBe(0); // the painter's mask
  expect(at(0, 40)[3]).toBe(255);
  // Rising 0.1 m over half a metre: a slope of 0.2, whatever strength says, so the normal leans back, then forward.
  expect(Math.abs(at(1, 16)[0] - 102)).toBeLessThanOrEqual(1);
  expect(Math.abs(at(1, 48)[0] - 153)).toBeLessThanOrEqual(1);
  expect(at(1, 31)[3]).toBeGreaterThan(245); // the height, 0..1 over the painted range
  expect(at(1, 0)[3]).toBeLessThan(10);
  expect(at(2, 16)[1]).toBe(64); // roughness 0.25 in G
  expect(at(2, 16)[2]).toBe(0);
  expect(at(2, 16)[3]).toBe(255);
  expect(at(2, 0)[0]).toBeLessThan(at(2, 31)[0]); // the valley is shaded, the ridge is not
  expect(at(2, 31)[0]).toBe(255);
});

test('a relief set leans the same at any side: the slope is in metres, not in texels', () => {
  const lean = (side: number) => {
    const job = setJob(tent, side, side);
    while (job.step());
    return texel(job.out, side, side, 1, side / 4, 0)[0];
  };
  expect(Math.abs(lean(32) - lean(128))).toBeLessThanOrEqual(1);
  // Twice as deep leans further.
  const deep = setJob({ ...tent, relief: { depth: 0.2, cavity: [1, 1] } }, 64, 64);
  while (deep.step());
  expect(texel(deep.out, 64, 64, 1, 16, 0)[0]).toBeLessThan(lean(64) - 15);
});

test('a relief set with no rise anywhere is flat, at full height, with no cavity', () => {
  const level = setJob({ ...tent, paint: (_u, _v, o) => void (o.h = 0.3) }, 32, 32);
  while (level.step());
  expect(texel(level.out, 32, 32, 1, 7, 7)).toEqual([128, 128, 255, 255]);
  expect(texel(level.out, 32, 32, 2, 7, 7)).toEqual([255, 128, 0, 255]); // the set's roughness, 0.5
});

test('the bytes are the same however the job is stepped', () => {
  const ridges: TexelSet = {
    ...tent, size: 48, paint: (u, v, o) => {
      o.h = fbm(u, v, 4, 4, 3, 2) + (Math.floor(v * 3) % 2) * 0.4;
      o.r = u;
      o.g = v;
      o.b = o.h;
      o.ro = fbm(u, v, 8, 8, 2, 3);
      o.a = vnoise(u, v, 6, 6, 4) < 0.3 ? 0 : 1;
    },
  };
  const all = setJob(ridges, 48, 48);
  while (all.step());
  // Stepped a few at a time, turn about with another job of the same set (the page's slices, or two sides at once).
  const a = setJob(ridges, 48, 48), b = setJob(ridges, 32, 32);
  let more = true;
  while (more) {
    for (let k = 0; k < 5 && more; k++) more = a.step();
    b.step();
    b.step();
  }
  expect(fnv(a.out)).toBe(fnv(all.out));
});

test('a relief set has three maps, and is square (P19)', () => {
  expect(() => setJob({ ...tent, maps: 2 }, 32, 32)).toThrow();
  expect(() => setJob({ ...tent, maps: 1 }, 32, 32)).toThrow();
  expect(() => setJob(tent, 64, 32)).toThrow();
  expect(() => setJob(tent, 32, 64)).toThrow();
});

test('a relief set with layers is refused before its job is chosen: the relief job would paint it whole (F2)', () => {
  expect(() => setJob({ ...tent, layers: 1 }, 64, 64)).toThrow(/layered/);
  expect(() => setJob({ ...tent, layers: 2 }, 64, 128)).toThrow(/layered/);
  expect(() => setJob(tent, 64, 64)).not.toThrow();
});

test("a relief's albedo is painted in spans of at most 256 texels a step, so a step stays short at any width (paintSlices)", () => {
  // At 1024 a wall's row took 0.4–0.9 ms; a slower machine would pass the 2 ms a unit may take on the page's thread.
  let calls = 0, most = 0;
  const counted: TexelSet = { ...tent, size: 1024, paint: (u, v, o) => { calls++; tent.paint(u, v, o); } };
  const job = setJob(counted, 1024, 1024);
  let steps = 0, more = true;
  while (more) {
    calls = 0;
    more = job.step();
    steps++;
    most = Math.max(most, calls);
  }
  expect(most).toBe(256);
  expect(steps).toBe(1024 * 4 + 1024 * 3); // four spans a row, then the blurs, the normal and the third map, a row each
  // Painted in spans, it is the same picture as painted a row a step: at 64 a row is one span (the tent test's 64 · 4).
  const row = setJob(tent, 64, 64), wide = setJob(counted, 64, 64);
  while (row.step());
  while (wide.step());
  expect(fnv(wide.out)).toBe(fnv(row.out));
});

test('a relief set stands in opaque, flat, at full height and with no cavity (F-19)', () => {
  expect(standIns(tent)).toEqual([[128, 128, 128, 255], [128, 128, 255, 255], [255, 128, 0, 255]]);
  expect(standIns({ ...tent, flat: [1, 2, 3], rough: 0.25 })).toEqual([[1, 2, 3, 255], [128, 128, 255, 255], [255, 64, 0, 255]]);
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

test("the sets the game draws, which page start paints: the shaft's plate, the people's attire, then the base's, then the Husk's, each a real set (ruling R12-1)", () => {
  expect(DRAWN_SETS).toContain('attire');
  // Stage 2 Task 13 adds the base's (BASE_SETS, which composeBase and the fields' BedsView wear: tests/render/base/compose.test.ts).
  // Stage 3 Task 14 the maze's (MAZE_DRAWN_SETS, which buildMazeMeshes and the grinding dust wear: tests/render/maze.test.ts).
  // Stage 5 Task 9 the Husk's stone and root, which every run's herd wears (huskMaterials), so the first night never paints.
  // Stage 5 Part C the shaft's plate (STORY_DRAWN_SETS), first: the trailer's shaft is a new player's first view (PC10).
  expect(STORY_DRAWN_SETS).toEqual(['shaftplate']);
  expect(Object.isFrozen(STORY_DRAWN_SETS)).toBe(true);
  expect(DRAWN_SETS).toEqual(['shaftplate', ...Object.keys(PEOPLE_SETS), ...BASE_SETS, ...MAZE_DRAWN_SETS, 'huskstone', 'huskroot']); // the trailer's plate painted first (PC10)
  expect(DRAWN_SETS).not.toContain('meadow'); // asked at the run's build, long before the ending (PC10)
  expect(MAZE_DRAWN_SETS).toEqual(['mazewall', 'mazeflags', 'mazerock', 'mazenoise', 'mazeivycurtain', 'mazeivyleaf', 'mazefern', 'mazepuff']);
  expect(Object.isFrozen(MAZE_DRAWN_SETS)).toBe(true);
  expect(Object.keys(HUSK_SETS)).toEqual(['huskstone', 'huskroot']);
  expect(BASE_SETS).toEqual(['plaster', 'timber', 'rooftile', 'thatch', 'masonry', 'basemask', 'dirt', 'pathedge', 'bark', 'needle', 'leaf', 'flame', 'softdot', 'soil']);
  for (const name of DRAWN_SETS) expect(setSpec(name), name).not.toBeNull();
  expect(DRAWN_SETS).not.toContain('check');
  expect(new Set(DRAWN_SETS).size).toBe(DRAWN_SETS.length);
  expect(Object.isFrozen(DRAWN_SETS)).toBe(true);
  expect(Object.isFrozen(BASE_SETS)).toBe(true);
  expect(DRAWN_SETS.map((n) => setKey(n, 'high')).slice(0, 2)).toEqual(['shaftplate@512', 'attire@512']);
  expect(DRAWN_SETS.map((n) => setKey(n, 'low')).slice(0, 2)).toEqual(['shaftplate@256', 'attire@256']);
  // The fields' soil (render/crops' BedsView), painted at page start at either quality, as the others are.
  expect(DRAWN_SETS.map((n) => setKey(n, 'high'))).toContain('soil@512');
  expect(DRAWN_SETS.map((n) => setKey(n, 'low'))).toContain('soil@256');
  expect(DRAWN_SETS.map((n) => setKey(n, 'high')).slice(-2)).toEqual(['huskstone@512', 'huskroot@512']);
  expect(DRAWN_SETS.map((n) => setKey(n, 'low')).slice(-2)).toEqual(['huskstone@256', 'huskroot@256']);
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

test("a texel set's flat may carry its stand-in's alpha, where its alpha is data; every other set's is as before", () => {
  const noise: TexelSet = { ...step, maps: 1, data: true, flat: [1, 2, 3, 77] };
  expect(standIns(noise)).toEqual([[1, 2, 3, 77]]); // a channel of noise stands in at its mean, not at 1
  expect(standIns({ ...noise, clear: true })).toEqual([[1, 2, 3, 77]]);
  expect(standIns({ ...step, flat: [1, 2, 3, 0] })[0]).toEqual([1, 2, 3, 0]);
  const card: CardSet = { kind: 'card', size: 32, count: 1, seed: 1, flat: [60, 90, 40, 255], stamp: () => {} };
  expect(standIns(card)).toEqual([[60, 90, 40, 0]]); // a card always stands in clear (P16)
  // No set of the game's but the maze's noise carries one: each other stands in clear or opaque, as it did.
  for (const [name, spec] of Object.entries(SETS)) {
    const alpha = standIns(spec)[0][3];
    if (name === 'mazenoise') expect(alpha).toBe(128);
    else expect(alpha, name).toBe(spec.kind === 'card' || spec.clear ? 0 : 255);
  }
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

test('every set has a plain name, in one family only, and SETS is the checker and the nine families', () => {
  const families = [BUILDING_SETS, GROUND_SETS, PLANT_CARDS, FX_CARDS, MAZE_SETS, MAZE_CARDS, PEOPLE_SETS, HUSK_SETS, STORY_SETS];
  const names = ['check', ...families.flatMap((f) => Object.keys(f))];
  expect(new Set(names).size).toBe(names.length);
  for (const n of names) expect(n, n).toMatch(/^[a-z][a-z0-9]*$/); // no '@': the side follows the last one
  expect(Object.keys(SETS).sort()).toEqual([...names].sort());
  for (const f of families) for (const [n, spec] of Object.entries(f)) expect(SETS[n]).toBe(spec);
});

test('no set is both layered and in relief: a layered set is flat tiles, painted and wrapped one by one (F2)', () => {
  // Stage 3's relief and the five-layer split must never combine on one set, whichever lands second.
  for (const [n, spec] of Object.entries(SETS)) if ('layers' in spec && spec.layers !== undefined) expect('relief' in spec, n).toBe(false);
  expect(Object.entries(SETS).filter(([, spec]) => 'layers' in spec && spec.layers !== undefined).map(([n]) => n)).toEqual(['attire']);
});

test('every layered or multi-map texel set is square tiles (P19); only a one-map strip with no layers may be otherwise', () => {
  const strips: string[] = [];
  for (const [n, spec] of Object.entries(SETS)) {
    if (spec.kind !== 'texels') continue;
    const { w, h } = setShape(spec, spec.size);
    if (h / (spec.layers ?? 1) === w) continue;
    strips.push(n);
    expect(spec.maps, n).toBe(1); // a strip has no normal to lean two ways
    expect(spec.layers, n).toBeUndefined();
  }
  expect(strips).toContain('pathedge'); // the loop has met a strip, so its rule has run
});

test("a layered set's stand-ins are one a layer: a colour of three bytes and a roughness in 0..1", () => {
  for (const [n, spec] of Object.entries(SETS)) {
    if (spec.kind !== 'texels' || spec.layerStandIns === undefined) continue;
    expect(spec.layerStandIns.length, n).toBe(spec.layers);
    for (const { flat, rough } of spec.layerStandIns) {
      expect(flat.length, n).toBe(3);
      for (const c of flat) expect(Number.isInteger(c) && c >= 0 && c <= 255, n).toBe(true);
      expect(rough >= 0 && rough <= 1, n).toBe(true);
    }
  }
  for (const spec of Object.values(SETS)) if (spec.kind === 'texels' && spec.layers !== undefined) expect(spec.layerStandIns).toBeDefined();
});

test('the seven legacy textures are untouched by the new keys', () => {
  expect(PAINT_VERSION).toBeGreaterThanOrEqual(2);
  expect(paintShape('stone')).toEqual({ ...PAINT_SIZE.stone, maps: 1 });
  for (const n of Object.keys(PAINT_SIZE) as (keyof typeof PAINT_SIZE)[]) { // all seven painters (the warm list, PAINT_NAMES, leaves stone and floor out)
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

test('noise3 builds no closure per call and gives, bit for bit, what its closure form gave: negative and fractional points, the default seed and others', () => {
  // The reference: noise3 as it was written, its corner a closure over the lattice cell and the seed.
  const was = (x: number, y: number, z: number, s = 1): number => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    const h = (a: number, b: number, c: number): number => hash2(xi + a + Math.imul(zi + c, 1619), yi + b + Math.imul(zi + c, 31337), s);
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    const x00 = mix(h(0, 0, 0), h(1, 0, 0), u), x10 = mix(h(0, 1, 0), h(1, 1, 0), u);
    const x01 = mix(h(0, 0, 1), h(1, 0, 1), u), x11 = mix(h(0, 1, 1), h(1, 1, 1), u);
    return mix(mix(x00, x10, v), mix(x01, x11, v), w);
  };
  let n = 0;
  for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) for (const z of [-7.5, -1, -0.25, 0, 0.4, 3, 19.75]) {
    const x = i * 0.73, y = j * 1.31;
    expect(noise3(x, y, z)).toBe(was(x, y, z));
    expect(noise3(x, y, z, 11)).toBe(was(x, y, z, 11));
    expect(noise3(x, y, z, -3)).toBe(was(x, y, z, -3));
    n++;
  }
  expect(n).toBe(25 * 25 * 7);
});
