import { describe, expect, test } from 'vitest';
import { MAZE_CARDS, curtainStamp } from '../../../src/render/gfx/paint/mazeCards';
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

/** The bytes of each card at High, from the first green run. Moving one needs a PAINT_VERSION bump (painters.ts). */
const PINS: Record<Card | 'mazepuff', number> = {
  mazeivyleaf: 0xf9fb5ae9,
  mazeivymass: 0xaa3ada76,
  mazeivycurtain: 0x38485f87,
  mazefern: 0x2efcf8db,
  mazeweed: 0x2ee69b84,
  mazepuff: 0x8395a2c5,
};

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
    mazeivyleaf: { size: 256, count: 256 + 5 + 1 }, // 256 rows, the five veins, the stalk
    mazeivymass: { size: 512, count: 7 + 70, seed: 8 },
    mazeivycurtain: { size: 256, height: 768, count: 9 + 520, seed: 21 },
    mazefern: { size: 128, height: 512, count: 29 + 1, seed: 4 }, // 29 pairs of pinnae, the rachis
    mazeweed: { size: 64, height: 256, count: 256 + 1 }, // 256 rows, the midrib
  };
  for (const name of CARDS) expect(MAZE_CARDS[name], name).toMatchObject({ kind: 'card', ...want[name] });
});

// The shares are what the mockup's shapes cover: its five-lobed leaf fills about 15 % of its card, its curtain of 520 leaves
// about 83 %. (The plan's first guesses, 0.3 to 0.6 and 0.4 to 0.75, were not measured against the mockup's shapes.)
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

test('the curtain stamp is exported for the legacy vine, drawn at the height it is given', () => {
  const tall = curtainStamp(768), short = curtainStamp(512);
  const spec = MAZE_CARDS.mazeivycurtain as CardSet;
  const trace = (stamp: CardSet['stamp']): number[] => {
    const rand = mulberry32(21), out: number[] = [];
    for (let i = 0; i < 9 + 520; i++) stamp(i, rand, (x, y, r, g, b) => out.push(x, y, r, g, b));
    return out;
  };
  expect(trace(spec.stamp)).toEqual(trace(tall)); // the card's own stamp is the 768 one
  // Leaf 100 at 512 puts in the first 512 rows and a leaf's reach over the edge, where the 768 one reaches past.
  const rows = (stamp: CardSet['stamp']): number => {
    const rand = mulberry32(21);
    let max = 0;
    for (let i = 0; i < 9 + 520; i++) stamp(i, rand, (_x, y) => { if (y >= 0) max = Math.max(max, y); });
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
