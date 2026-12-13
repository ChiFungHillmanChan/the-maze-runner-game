import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CURTAIN_STAMPS, IVY_LEAF_BOX, MAZE_CARDS, curtainStamp, ivyLeafUV, work } from '../../../src/render/gfx/paint/mazeCards';
import { mulberry32 } from '../../../src/render/gfx/paint/noise';
import { setJob, setShape, standIns, type CardSet, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { SETS, setKey, setKeys } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';
import { fnv } from '../texturePins';

// The maze's plant cards and its dust puff, ported from the approved mockup (mockup-maze.html: ivyLeafTex, ivyClusterTex,
// ivyCurtainTex, fernTex, weedLeafTex) and the game's puffTexture. A card's row 0 is the canvas's top, as the stage 2
// cards' are (a material flips v); every card is painted at its High size unless a test says otherwise.

const CARDS = ['mazeivyleaf', 'mazeivymass', 'mazeivycurtain', 'mazefern', 'mazeweed'] as const;
type Card = (typeof CARDS)[number];

const SHAPES: Record<Card, { w: number; h: number; lowW: number; lowH: number }> = {
  mazeivyleaf: { w: 256, h: 256, lowW: 128, lowH: 128 },
  mazeivymass: { w: 512, h: 512, lowW: 256, lowH: 256 },
  mazeivycurtain: { w: 256, h: 768, lowW: 128, lowH: 384 },
  mazefern: { w: 128, h: 512, lowW: 64, lowH: 256 },
  mazeweed: { w: 64, h: 256, lowW: 32, lowH: 128 },
};

/** Each card painted at High, once. */
const painted = new Map<string, Uint8Array>();
const high = (name: string): Uint8Array => {
  let px = painted.get(name);
  if (!px) painted.set(name, (px = paintAll(setKey(name, 'high'))));
  return px;
};

/** The share of texels whose alpha is `a`. */
const alphaShare = (px: Uint8Array, a: number): number => {
  let n = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] === a) n++;
  return n / (px.length / 4);
};

/** The mean colour of the opaque texels. */
function meanOpaque(px: Uint8Array): [number, number, number] {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] !== 255) continue;
    r += px[i];
    g += px[i + 1];
    b += px[i + 2];
    n++;
  }
  return [r / n, g / n, b / n];
}

/** The share of a row's texels that are opaque, over the columns x0..x1. */
function rowShare(px: Uint8Array, w: number, y: number, x0 = 0, x1 = w): number {
  let n = 0;
  for (let x = x0; x < x1; x++) if (px[(y * w + x) * 4 + 3] === 255) n++;
  return n / (x1 - x0);
}

/** Texel (x, y) as [r, g, b, a]. */
const texel = (px: Uint8Array, w: number, x: number, y: number): number[] => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];

/** The bytes of each card at High. Moving one needs a PAINT_VERSION bump (painters.ts). */
const PINS: Record<Card | 'mazepuff', number> = {
  mazeivyleaf: 0x053d16b7,
  mazeivymass: 0xaa3ada76,
  mazeivycurtain: 0x3cfd042c,
  mazefern: 0xf97180b0,
  mazeweed: 0x2ee69b84,
  mazepuff: 0x8395a2c5,
};

test.each([
  ['mazeivyleaf', 0x17e5596f, 0x58f116d0],
  ['mazeivycurtain', 0xa2d2028d, 0x7cc512bf],
  ['mazefern', 0x2187e0cb, 0xc477a509],
] as const)('the folds and veins of %s keep every gap at both texture sizes', (name, hi, lo) => {
  const mask = (px: Uint8Array) => fnv(px.filter((_, i) => i % 4 === 3));
  expect(mask(high(name))).toBe(hi);
  expect(mask(paintAll(setKey(name, 'low')))).toBe(lo);
});

test('the terminal ivy lobe folds across the midrib and has a lighter secondary vein on each side', () => {
  const px = high('mazeivyleaf'), green = (x: number, y: number) => px[(y * 256 + x) * 4 + 1];
  expect(green(133, 56)).toBeGreaterThan(green(122, 56) + 12);
  for (const x of [122, 133]) {
    const blade = Math.max(green(x, 62), green(x, 74));
    expect(green(x, 68)).toBeGreaterThan(blade + 12);
    expect(green(128, 68)).toBeGreaterThan(green(x, 68) + 24);
  }
});

test("the maze's cards: names, sizes at each Texture quality, and one map each", () => {
  expect(Object.keys(MAZE_CARDS)).toEqual([...CARDS, 'mazepuff']);
  for (const name of CARDS) {
    const s = SHAPES[name];
    expect(paintShape(setKey(name, 'high')), name).toEqual({ w: s.w, h: s.h, maps: 1 });
    expect(paintShape(setKey(name, 'low')), name).toEqual({ w: s.lowW, h: s.lowH, maps: 1 });
    expect(MAZE_CARDS[name].kind, name).toBe('card');
  }
  expect(setKeys('high')).toEqual(expect.arrayContaining(['mazeivyleaf@256', 'mazeivymass@512', 'mazeivycurtain@256', 'mazefern@128', 'mazeweed@64', 'mazepuff@64']));
  // The puff is the same size at every quality.
  expect(setKey('mazepuff', 'low')).toBe('mazepuff@64');
  expect(paintShape('mazepuff@64')).toEqual({ w: 64, h: 64, maps: 1 });
  for (const name of Object.keys(MAZE_CARDS)) expect(SETS[name], name).toBe(MAZE_CARDS[name]);
});

test("the cards are the mockup's: stamps and seeds (8, 21 and 4 for the mass, the curtain and the fern)", () => {
  const want: Record<Card, Partial<CardSet>> = {
    // A heavy unit is given stamps to itself (`paced`): a step paints eight stamps, so it holds 8 / stride of the units.
    mazeivyleaf: { size: 256, count: 256 + 8 * 5 + 1 }, // 256 rows, then one to a step the five veins and the stalk
    mazeivymass: { size: 512, count: 4 * (7 + 70), seed: 8 },
    mazeivycurtain: { size: 256, height: 768, count: 4 * (9 + 520), seed: 21 },
    mazefern: { size: 128, height: 512, count: 4 * (29 + 1), seed: 4 }, // 29 pairs of pinnae, the rachis
    mazeweed: { size: 64, height: 256, count: 256 + 1 }, // 256 rows, the midrib
  };
  for (const name of CARDS) expect(MAZE_CARDS[name], name).toMatchObject({ kind: 'card', ...want[name] });
  expect(CURTAIN_STAMPS).toBe(4 * 529);
});

// The shares are what the mockup's shapes cover, measured (the plan's first guesses were not): the mass 0.43 and the
// curtain of 520 leaves 0.83. The leaf is the one deviation: the mockup's rAt wraps its angle wrongly (see the mockup
// tests below), so its drawn leaf is a lopsided blob of 0.37 clipped by the card, where the five-lobed leaf its comment
// describes, and this card draws, fills 0.15.
test('each card covers its share and is green', () => {
  const share: Record<string, [number, number]> = {
    mazeivyleaf: [0.1, 0.22], mazeivymass: [0.35, 0.55], mazeivycurtain: [0.7, 0.92], mazefern: [0.2, 0.45], mazeweed: [0.25, 0.5],
  };
  for (const [name, [lo, hi]] of Object.entries(share)) {
    const b = paintAll(setKey(name, 'high')), s = alphaShare(b, 255);
    expect(s, name).toBeGreaterThan(lo);
    expect(s, name).toBeLessThan(hi);
    expect(s + alphaShare(b, 0), name).toBe(1); // cut out: every texel opaque or clear
    const [r, g, bl] = meanOpaque(b);
    expect(g, name).toBeGreaterThan(r);
    expect(g, name).toBeGreaterThan(bl);
  }
});

test('the curtain wraps top to bottom and is densest down its middle', () => {
  const px = high('mazeivycurtain'), w = 256, h = 768;
  // Each edge row is as full as the other: a leaf over the seam is drawn on both sides of it.
  const top = rowShare(px, w, 0), bottom = rowShare(px, w, h - 1);
  expect(Math.abs(top - bottom)).toBeLessThan(0.15 * Math.max(top, bottom));
  // And a leaf cut by the bottom edge carries on at the top: the rows either side of the seam agree.
  expect(Math.abs(rowShare(px, w, h - 2) - rowShare(px, w, 0))).toBeLessThan(0.15);
  // The middle third of the width holds more than either outer third.
  const cover = (x0: number, x1: number): number => {
    let n = 0;
    for (let y = 0; y < h; y++) n += rowShare(px, w, y, x0, x1) * (x1 - x0);
    return n / (h * (x1 - x0));
  };
  const third = Math.floor(w / 3), mid = cover(third, w - third);
  expect(mid).toBeGreaterThan(cover(0, third));
  expect(mid).toBeGreaterThan(cover(w - third, w));
});

test('the curtain carries older bronze leaves among cool shaded and pale exposed growth at both sizes', () => {
  for (const quality of ['low', 'high'] as const) {
    const px = paintAll(setKey('mazeivycurtain', quality));
    let leaves = 0, bronze = 0, cool = 0, pale = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] === 0) continue;
      leaves++;
      if (px[i] > px[i + 1] && px[i + 1] > px[i + 2]) bronze++;
      if (px[i + 2] > px[i]) cool++;
      if (px[i + 1] > 118) pale++;
    }
    expect(bronze / leaves).toBeGreaterThan(0.01);
    expect(bronze / leaves).toBeLessThan(0.08);
    expect(cool / leaves).toBeGreaterThan(0.1);
    expect(pale / leaves).toBeGreaterThan(0.05);
  }
});

test("the ivy leaf's stalk meets the bottom centre; the fern and the weed stand on theirs", () => {
  const leaf = high('mazeivyleaf'), fern = high('mazefern'), weed = high('mazeweed');
  // The stalk, #4a5a2a, the leaf's last row at its centre; and the leaf's top is cut by no edge.
  expect(texel(leaf, 256, 128, 255)).toEqual([74, 90, 42, 255]);
  expect(rowShare(leaf, 256, 255, 100, 156)).toBeGreaterThan(0.05);
  expect(rowShare(leaf, 256, 255, 0, 100)).toBe(0);
  expect(rowShare(leaf, 256, 255, 156, 256)).toBe(0);
  expect(rowShare(leaf, 256, 0)).toBe(0);
  // The rachis, #4c5a2c, from the bottom centre up to row 12; the weed's midrib, #a7b07a, from row 255 to row 20.
  expect(texel(fern, 128, 64, 511)).toEqual([76, 90, 44, 255]);
  expect(texel(fern, 128, 64, 300)).toEqual([76, 90, 44, 255]);
  expect(texel(fern, 128, 64, 12)).toEqual([76, 90, 44, 255]);
  expect(texel(fern, 128, 63, 511)[3] + texel(fern, 128, 64, 511)[3]).toBe(510); // the 3-wide rachis, 63 and 64, to the card's last row
  expect(texel(weed, 64, 32, 255)).toEqual([167, 176, 122, 255]);
  expect(texel(weed, 64, 32, 100)).toEqual([167, 176, 122, 255]);
  expect(texel(weed, 64, 32, 20)).toEqual([167, 176, 122, 255]);
  // The weed's base is narrow and its widest part is further up; the fern's frond is widest low and thin at the tip.
  const width = (px: Uint8Array, w: number, y: number): number => rowShare(px, w, y) * w;
  expect(width(weed, 64, 250)).toBeLessThan(10);
  expect(Math.max(...[...Array(200).keys()].map((i) => width(weed, 64, 40 + i)))).toBeGreaterThan(35);
  expect(width(fern, 128, 450)).toBeGreaterThan(width(fern, 128, 40) + 20);
  // A blade or a frond, not a block: the weed's corners are clear.
  for (const [x, y] of [[0, 0], [63, 0], [0, 255], [63, 255], [0, 128], [63, 128]]) expect(weed[(y * 64 + x) * 4 + 3], `${x},${y}`).toBe(0);
});

test('the ivy leaf has five lobes: its edge is a star about its centre, with veins drawn on it', () => {
  const px = high('mazeivyleaf'), w = 256;
  // The reach from (128, 128) along each lobe's angle (th, clockwise from up), in texels of opaque run.
  const reach = (th: number): number => {
    let r = 0;
    for (let d = 0; d < 140; d += 0.5) {
      const x = Math.floor(128 + Math.sin(th) * d), y = Math.floor(128 - Math.cos(th) * d);
      if (px[(y * w + x) * 4 + 3] === 255) r = d;
    }
    return r;
  };
  expect(reach(0)).toBeGreaterThan(105); // the terminal lobe, 116 long
  expect(reach(1.08)).toBeGreaterThan(82);
  expect(reach(-1.08)).toBeGreaterThan(82);
  expect(reach(2.05)).toBeGreaterThan(58);
  expect(reach(-2.05)).toBeGreaterThan(58);
  // Between the lobes it is cut in: the sinus between the terminal and the next lobe is shorter than both.
  expect(reach(0.54)).toBeLessThan(reach(0) - 20);
  // The cordate base is notched: the leaf's body ends at row 144 at its centre, and the petiole begins below the veins' start.
  expect(px[(138 * w + 128) * 4 + 3]).toBe(255);
  for (const x of [124, 132]) expect(px[(152 * w + x) * 4 + 3], `x ${x}`).toBe(0); // either side of the terminal vein
  // Veins pale over the dark leaf: along the terminal lobe, lighter than the blade beside it.
  const luma = (x: number, y: number): number => px[(y * w + x) * 4] + px[(y * w + x) * 4 + 1] + px[(y * w + x) * 4 + 2];
  expect(luma(128, 60)).toBeGreaterThan(luma(150, 60) + 60);
});

test('the puff is round and soft: opaque at the centre, clear at the corners', () => {
  const spec = SETS.mazepuff as TexelSet;
  expect(spec).toMatchObject({ kind: 'texels', maps: 1, size: 64, fixed: true, clear: true });
  const px = paintAll('mazepuff@64'), a = (x: number, y: number): number => px[(y * 64 + x) * 4 + 3];
  expect(a(31, 31)).toBeGreaterThan(240);
  expect(a(32, 32)).toBeGreaterThan(240);
  for (const [x, y] of [[0, 0], [63, 0], [0, 63], [63, 63]]) expect(a(x, y)).toBe(0);
  // Falling away with the radius, evenly round: the same a quarter turn round, and a coverage that only falls.
  let last = 256;
  for (let x = 32; x < 64; x++) {
    expect(a(x, 32)).toBeLessThanOrEqual(last);
    last = a(x, 32);
  }
  expect(a(63, 32)).toBeLessThan(4);
  for (const r of [6, 12, 20, 28]) expect(Math.abs(a(32 + r, 32) - a(32, 32 + r))).toBeLessThanOrEqual(1);
  expect(a(32 + 16, 32)).toBeGreaterThan(40); // graded, not a dithered ring: the middle of the fall is neither 0 nor 255
  expect(a(32 + 16, 32)).toBeLessThan(215);
  // White, and every texel's colour is the same, so a smoke puff takes the points' colour whole.
  for (let i = 0; i < px.length; i += 4) expect([px[i], px[i + 1], px[i + 2]]).toEqual([255, 255, 255]);
  // It stands in clear, white: nothing shows before it is painted, and no square does.
  expect(standIns(spec)).toEqual([[255, 255, 255, 0]]);
});

test('the puff is the game\'s puffTexture: (1 - d)^2 of the radius, at 64', () => {
  const px = paintAll('mazepuff@64');
  for (let y = 0; y < 64; y += 3) {
    for (let x = 0; x < 64; x += 3) {
      const d = Math.hypot(x + 0.5 - 32, y + 0.5 - 32) / 32;
      expect(px[(y * 64 + x) * 4 + 3], `${x},${y}`).toBe(Math.round(255 * Math.max(0, 1 - d) ** 2));
    }
  }
});

test("every clear texel carries the leaves' mean colour, so mipmaps never fringe; the stand-in is that mean", () => {
  for (const name of CARDS) {
    const px = high(name), spec = MAZE_CARDS[name] as CardSet;
    const [r, g, b] = meanOpaque(px);
    let first = -1;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] !== 0) continue;
      if (first < 0) first = i;
      expect([px[i], px[i + 1], px[i + 2]], `${name} texel ${i / 4}`).toEqual([px[first], px[first + 1], px[first + 2]]);
    }
    expect(first, name).toBeGreaterThanOrEqual(0);
    expect(Math.abs(px[first] - r), name).toBeLessThanOrEqual(1);
    expect(Math.abs(px[first + 1] - g), name).toBeLessThanOrEqual(1);
    expect(Math.abs(px[first + 2] - b), name).toBeLessThanOrEqual(1);
    // The set stands in as that colour, clear.
    expect([...spec.flat], name).toEqual([px[first], px[first + 1], px[first + 2]]);
    expect(standIns(spec), name).toEqual([[px[first], px[first + 1], px[first + 2], 0]]);
  }
});

test('each paints the same twice, however its stamps are stepped, and its bytes are pinned', () => {
  for (const name of [...CARDS, 'mazepuff'] as const) {
    const key = setKey(name, 'high'), a = paintAll(key);
    expect(fnv(paintAll(key)), name).toBe(fnv(a));
    expect(fnv(a), name).toBe(PINS[name]);
  }
});

test('at Low each card is the same picture at half the side (put lands each stamp on its texel there)', () => {
  for (const name of CARDS) {
    const hi = high(name), lo = paintAll(setKey(name, 'low')), { w, h, lowW, lowH } = SHAPES[name];
    let agree = 0;
    for (let y = 0; y < lowH; y++) {
      for (let x = 0; x < lowW; x++) {
        let shown = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (hi[((2 * y + dy) * w + 2 * x + dx) * 4 + 3] === 255) shown++;
        if ((lo[(y * lowW + x) * 4 + 3] === 255) === shown >= 2) agree++;
      }
    }
    expect(agree / (lowW * lowH), name).toBeGreaterThan(0.85);
    expect(lo.length, name).toBe(lowW * lowH * 4);
    expect(h, name).toBe(2 * lowH);
  }
});

test('no step of any card puts more than 32,000 texels (the page thread paints a set in short slices)', () => {
  for (const name of CARDS) {
    const spec = MAZE_CARDS[name] as CardSet;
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
    expect(fnv(job.out), name).toBe(PINS[name]);
  }
});

/** The most candidate texels any step of the card looks at (the stamps' loops, written or not), painted at its High size. */
function worstStepTicks(spec: CardSet): number {
  const { w, h } = setShape(spec, spec.size), job = setJob(spec, w, h);
  let worst = 0;
  for (;;) {
    work.ticks = 0;
    const more = job.step();
    worst = Math.max(worst, work.ticks);
    if (!more) break;
  }
  return worst;
}

test('no step of any card scans more than 15,000 candidate texels: the work a step does, not the texels it writes', () => {
  // On a page with no worker a step must stay well under the 2 ms slice (paintSlices), and a weak machine is about five
  // times slower than the one this was measured on. A diagonal line's bounding box is mostly empty, and is what a count
  // of texels written misses. Before the leaf, the mass and the curtain were paced and the lines scanned by row, the
  // worst step scanned 50,452 (the mass); it is now under a quarter of that, and the leaf's veins are one to a step.
  for (const name of CARDS) expect(worstStepTicks(MAZE_CARDS[name] as CardSet), name).toBeLessThanOrEqual(15_000);
  const veins = MAZE_CARDS.mazeivyleaf as CardSet;
  const { w, h } = setShape(veins, 256), job = setJob(veins, w, h);
  for (let k = 0; k < 32; k++) job.step(); // the 256 rows, eight a step
  work.ticks = 0;
  job.step(); // the first vein, alone in its step
  const veinStep = work.ticks;
  expect(veinStep).toBeGreaterThan(0);
  expect(veinStep).toBeLessThan(800); // one vein (564 measured): its row spans, not its box
});

test('the curtain stamp is exported for the legacy vine, drawn at the height it is given', () => {
  const tall = curtainStamp(768), short = curtainStamp(512);
  const spec = MAZE_CARDS.mazeivycurtain as CardSet;
  const trace = (stamp: CardSet['stamp']): number[] => {
    const rand = mulberry32(21), out: number[] = [];
    for (let i = 0; i < CURTAIN_STAMPS; i++) stamp(i, rand, (x, y, r, g, b) => out.push(x, y, r, g, b));
    return out;
  };
  expect(trace(spec.stamp)).toEqual(trace(tall)); // the card's own stamp is the 768 one
  // Leaf 100 at 512 puts in the first 512 rows and a leaf's reach over the edge, where the 768 one reaches past.
  const rows = (stamp: CardSet['stamp']): number => {
    const rand = mulberry32(21);
    let max = 0;
    for (let i = 0; i < CURTAIN_STAMPS; i++) stamp(i, rand, (_x, y) => { if (y >= 0) max = Math.max(max, y); });
    return max;
  };
  expect(rows(tall)).toBeGreaterThan(700);
  expect(rows(short)).toBeLessThan(600);
});

describe('the cards are the mockup\'s, stamp by stamp', () => {
  test('the stamps of each card paint nothing outside its size, and every stamp paints something but the stems it wraps', () => {
    for (const name of CARDS) {
      const spec = MAZE_CARDS[name] as CardSet, rand = mulberry32(spec.seed), h = spec.height ?? spec.size;
      let inside = 0;
      for (let i = 0; i < spec.count; i++) spec.stamp(i, rand, (x, y) => { if (x >= 0 && x < spec.size && y >= 0 && y < h) inside++; });
      expect(inside, name).toBeGreaterThan(spec.size);
    }
  });

  test('the fern\'s pinnae shorten toward the tip and its pairs are mirrored about the rachis', () => {
    const px = high('mazefern'), w = 128;
    const reach = (y: number): [number, number] => {
      let lo = 64, hi = 64;
      for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] === 255) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
      return [64 - lo, hi - 64];
    };
    // Around each pinna's own row both sides reach about as far (the two draw from one sequence, so within a texel or three of each other's size).
    const [l, r] = reach(430);
    expect(l).toBeGreaterThan(20);
    expect(r).toBeGreaterThan(20);
    expect(Math.abs(l - r)).toBeLessThan(12);
    expect(reach(60)[0]).toBeLessThan(reach(430)[0]);
  });
});

describe('the ivy leaf', () => {
  const px = (): Uint8Array => high('mazeivyleaf');
  const opaque = (x: number, y: number): boolean => px()[(y * 256 + x) * 4 + 3] === 255;

  test('has five lobes, and is the same either side of its midrib', () => {
    // Round the centre at radius 50 (the lobes between 66 and 116 long, the sinuses 40 deep), clear of the petiole: five arcs.
    for (const r of [50, 58]) {
      let arcs = 0, prev = false;
      for (let k = 0; k <= 4000; k++) {
        const th = -Math.PI + 0.15 + ((2 * Math.PI - 0.3) * k) / 4000;
        const on = opaque(Math.floor(128 + Math.sin(th) * r), Math.floor(128 - Math.cos(th) * r));
        if (on && !prev) arcs++;
        prev = on;
      }
      expect(arcs, `radius ${r}`).toBe(5);
    }
    // Mirrored about the midrib, x = 128.0 (texel x against texel 255 - x), blade and veins agree but for a rounding at an edge.
    let differ = 0, open = 0;
    for (let y = 0; y < 162; y++) {
      for (let x = 0; x < 128; x++) {
        if (opaque(x, y)) open++;
        if (opaque(x, y) !== opaque(255 - x, y)) differ++;
      }
    }
    expect(open).toBeGreaterThan(4000);
    expect(differ).toBeLessThanOrEqual(open * 0.002);
  });

  test('IVY_LEAF_BOX holds the blade and its veins exactly; below it only the petiole', () => {
    const { x0, y0, x1, y1 } = IVY_LEAF_BOX;
    let lx = 999, ly = 999, hx = -1, hy = -1;
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        if (!opaque(x, y)) continue;
        const petiole = Math.abs(x - 127.5) <= 6 && y >= 163;
        if (petiole) continue;
        lx = Math.min(lx, x);
        ly = Math.min(ly, y);
        hx = Math.max(hx, x);
        hy = Math.max(hy, y);
      }
    }
    expect([lx, ly, hx + 1, hy + 1]).toEqual([x0, y0, x1, y1]);
    // The petiole reaches the card's last row, down the middle, from just under the box.
    expect(opaque(128, 255)).toBe(true);
    expect(opaque(128, y1 + 5)).toBe(true);
    expect((x1 - x0) * (y1 - y0) / (256 * 256)).toBeLessThan(0.4);
  });

  test("the box's v, for the DataTexture the game gets (row 0 at v = 0): the tip at v 0.0508, the base at 0.629", () => {
    // Surfaces hands every set out as a DataTexture with flipY false; a quad whose v runs up the leaf shows it upside down
    // unless it maps v to 1 - v. No maze card is a CanvasTexture (flipY true, y0 at v 0.949).
    const { u0, v0, u1, v1 } = ivyLeafUV();
    expect(v0).toBeCloseTo(0.0508, 4);
    expect(v1).toBeCloseTo(0.629, 3);
    expect(u0).toBeCloseTo(0.1836, 4);
    expect(u1).toBeCloseTo(0.8164, 4);
    expect(1 - v0).toBeCloseTo(0.9492, 4);
    // And the texel rows agree: row 13 is the tip's (the first with any leaf), the row at v1 is the first below it.
    const rows = (y: number): number => {
      let n = 0;
      for (let x = 0; x < 256; x++) if (high('mazeivyleaf')[(y * 256 + x) * 4 + 3] === 255) n++;
      return n;
    };
    expect(rows(Math.round(v0 * 256) - 1)).toBe(0);
    expect(rows(Math.round(v0 * 256))).toBeGreaterThan(0);
    expect(rows(Math.round(v1 * 256) - 1)).toBeGreaterThan(0);
    expect(rows(Math.round(v1 * 256))).toBeLessThan(rows(Math.round(v1 * 256) - 1)); // below the box, only the petiole
  });
});

// The mockup's own functions (mockup-maze.html: ivyLeafTex, ivyClusterTex, ivyCurtainTex, fernTex, weedLeafTex), run
// unchanged against a recording canvas that rasterises what they draw (paths filled by the non-zero rule, strokes as
// capsules; colour and gradients ignored), and the cards held to what they cover.
const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-maze.html', import.meta.url), 'utf8');
const mockupSource = (): string => {
  const from = html.indexOf('function ivyLeafTex'), tail = html.indexOf('function fernTex');
  return `${html.match(/function mulberry32\(a\)[^\n]*/)![0]}\n${html.match(/const rgb = [^\n]*/)![0]}\n${html.slice(from, html.indexOf('\n// ---', tail))}`;
};

/** A canvas 2D context that remembers the texels covered (alpha at least one half) and nothing else. */
class Coverage {
  readonly alpha: Uint8Array;
  fillStyle: unknown = '';
  strokeStyle: unknown = '';
  lineWidth = 1;
  lineCap = 'butt';
  private m = [1, 0, 0, 1, 0, 0];
  private stack: number[][] = [];
  private path: number[][] = [];
  constructor(readonly w: number, readonly h: number) { this.alpha = new Uint8Array(w * h); }
  save(): void { this.stack.push([...this.m]); }
  restore(): void { this.m = this.stack.pop()!; }
  translate(x: number, y: number): void { this.m[4] += this.m[0] * x + this.m[2] * y; this.m[5] += this.m[1] * x + this.m[3] * y; }
  rotate(a: number): void {
    const [a0, b0, c0, d0] = this.m, c = Math.cos(a), s = Math.sin(a);
    this.m[0] = a0 * c + c0 * s; this.m[1] = b0 * c + d0 * s; this.m[2] = -a0 * s + c0 * c; this.m[3] = -b0 * s + d0 * c;
  }
  private pt(x: number, y: number): number[] { return [this.m[0] * x + this.m[2] * y + this.m[4], this.m[1] * x + this.m[3] * y + this.m[5]]; }
  beginPath(): void { this.path = []; }
  closePath(): void { /* a fill closes its subpaths */ }
  moveTo(x: number, y: number): void { this.path.push([...this.pt(x, y)]); }
  private last(): number[] { return this.path[this.path.length - 1].slice(-2); }
  lineTo(x: number, y: number): void { this.path[this.path.length - 1].push(...this.pt(x, y)); }
  bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): void {
    const [x0, y0] = this.last(), [p1x, p1y] = this.pt(ax, ay), [p2x, p2y] = this.pt(bx, by), [p3x, p3y] = this.pt(x, y), sub = this.path[this.path.length - 1];
    for (let k = 1; k <= 16; k++) {
      const t = k / 16, u = 1 - t;
      sub.push(u * u * u * x0 + 3 * u * u * t * p1x + 3 * u * t * t * p2x + t * t * t * p3x, u * u * u * y0 + 3 * u * u * t * p1y + 3 * u * t * t * p2y + t * t * t * p3y);
    }
  }
  quadraticCurveTo(ax: number, ay: number, x: number, y: number): void {
    const [x0, y0] = this.last(), [qx, qy] = this.pt(ax, ay), [x1, y1] = this.pt(x, y), sub = this.path[this.path.length - 1];
    for (let k = 1; k <= 16; k++) {
      const t = k / 16, u = 1 - t;
      sub.push(u * u * x0 + 2 * u * t * qx + t * t * x1, u * u * y0 + 2 * u * t * qy + t * t * y1);
    }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, rot: number): void {
    const sub: number[] = [];
    for (let k = 0; k < 64; k++) {
      const t = (k / 64) * Math.PI * 2, x = Math.cos(t) * rx, y = Math.sin(t) * ry;
      sub.push(...this.pt(cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)));
    }
    this.path.push(sub);
  }
  createLinearGradient(): { addColorStop(): void } { return { addColorStop() {} }; }
  createRadialGradient(): { addColorStop(): void } { return { addColorStop() {} }; }
  /** The non-zero rule, by the centre of each texel. */
  fill(): void {
    for (let y = 0; y < this.h; y++) {
      const yc = y + 0.5, hits: [number, number][] = [];
      for (const sub of this.path) {
        const n = sub.length / 2;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const x0 = sub[2 * j], y0 = sub[2 * j + 1], x1 = sub[2 * i], y1 = sub[2 * i + 1];
          if (y0 <= yc !== y1 <= yc) hits.push([x0 + ((yc - y0) / (y1 - y0)) * (x1 - x0), y1 > y0 ? 1 : -1]);
        }
      }
      hits.sort((a, b) => a[0] - b[0]);
      let wind = 0;
      for (let k = 0; k + 1 < hits.length; k++) {
        wind += hits[k][1];
        if (wind === 0) continue;
        for (let x = Math.max(0, Math.ceil(hits[k][0] - 0.5)); x + 0.5 < hits[k + 1][0] && x < this.w; x++) this.alpha[y * this.w + x] = 1;
      }
    }
  }
  /** Each segment a capsule of the line's width. */
  stroke(): void {
    const r = this.lineWidth / 2;
    for (const sub of this.path) {
      for (let i = 0; i + 3 < sub.length; i += 2) {
        const x0 = sub[i], y0 = sub[i + 1], dx = sub[i + 2] - x0, dy = sub[i + 3] - y0, len2 = dx * dx + dy * dy;
        for (let y = Math.max(0, Math.floor(Math.min(y0, y0 + dy) - r)); y <= Math.min(this.h - 1, Math.max(y0, y0 + dy) + r); y++) {
          for (let x = Math.max(0, Math.floor(Math.min(x0, x0 + dx) - r)); x <= Math.min(this.w - 1, Math.max(x0, x0 + dx) + r); x++) {
            const px = x + 0.5 - x0, py = y + 0.5 - y0, t = len2 > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
            if (Math.hypot(px - t * dx, py - t * dy) <= r) this.alpha[y * this.w + x] = 1;
          }
        }
      }
    }
  }
}

/** The texels the mockup's function `fn` covers on its `w` × `h` card, its source first passed through `patch`. */
function mockupCoverage(fn: string, w: number, h: number, patch: (src: string) => string = (src) => src): Uint8Array {
  const cov = new Function('THREE', 'Coverage', `${patch(mockupSource())}\nlet cov;\nfunction canvasTex(w, h, draw) { cov = new Coverage(w, h); draw(cov, w, h); return {}; }\n${fn}();\nreturn cov;`)({ RepeatWrapping: 1 }, Coverage) as Coverage;
  expect([cov.w, cov.h]).toEqual([w, h]);
  return cov.alpha;
}

/** Of the texels either covers, the share only one does, and each coverage. */
function compare(card: Uint8Array, ref: Uint8Array): { mine: number; mockup: number; differ: number } {
  let mine = 0, mockup = 0, differ = 0;
  for (let i = 0; i < ref.length; i++) {
    const a = card[i * 4 + 3] === 255, b = ref[i] === 1;
    if (a) mine++;
    if (b) mockup++;
    if (a !== b) differ++;
  }
  return { mine: mine / ref.length, mockup: mockup / ref.length, differ: differ / ref.length };
}

describe("the cards are held to the mockup's own functions, run on a recording canvas", () => {
  test.each([
    ['ivyClusterTex', 'mazeivymass', 512, 512],
    ['ivyCurtainTex', 'mazeivycurtain', 256, 768],
    ['fernTex', 'mazefern', 128, 512],
    ['weedLeafTex', 'mazeweed', 64, 256],
  ] as const)('%s: the same texels, but at the edges', (fn, card, w, h) => {
    const { mine, mockup, differ } = compare(high(card), mockupCoverage(fn, w, h));
    expect(Math.abs(mine - mockup), `${card} ${mine} against ${mockup}`).toBeLessThan(0.003);
    expect(differ, card).toBeLessThan(0.005); // texels one covers and the other does not: edges, and round caps against butt
  });

  test("the ivy leaf: the mockup's rAt wraps the angle as min(d, 2π − d) while th sweeps 0..2π, so for the lobes at −1.08 and −2.05 it goes negative past th = 5.2 and the lobe term overshoots", () => {
    const fix = (src: string): string => {
      const wrapped = src.split('d = Math.min(d, Math.PI * 2 - d);');
      expect(wrapped.length - 1, 'the two wraps in rAt').toBe(2);
      // d is the angle between th and a, wrapped to [0, π]: atan2 of the difference's sine and cosine.
      return src
        .replace('let d = Math.abs(th - a); d = Math.min(d, Math.PI * 2 - d);', 'let d = Math.abs(Math.atan2(Math.sin(th - a), Math.cos(th - a)));')
        .replace('let d = Math.abs(th - Math.PI); d = Math.min(d, Math.PI * 2 - d);', 'let d = Math.abs(Math.atan2(Math.sin(th - Math.PI), Math.cos(th - Math.PI)));');
    };
    // As drawn, the mockup's leaf is a lopsided blob, 0.37 of its card, that spikes off the top left and is clipped.
    const drawn = compare(high('mazeivyleaf'), mockupCoverage('ivyLeafTex', 256, 256));
    expect(drawn.mockup).toBeGreaterThan(0.34);
    expect(drawn.mockup).toBeLessThan(0.4);
    // With the wrap fixed it is the five-lobed leaf its comment describes, and this card's.
    const fixed = compare(high('mazeivyleaf'), mockupCoverage('ivyLeafTex', 256, 256, fix));
    expect(fixed.mockup).toBeGreaterThan(0.12);
    expect(fixed.mockup).toBeLessThan(0.2);
    expect(Math.abs(fixed.mine - fixed.mockup)).toBeLessThan(0.003);
    expect(fixed.differ).toBeLessThan(0.002);
    expect(fixed.mine).toBeLessThan(drawn.mockup / 2);
  });
});
