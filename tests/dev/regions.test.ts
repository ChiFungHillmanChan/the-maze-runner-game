import { expect, test } from 'vitest';
import { boxCorners, discStats, erode, maskStats, readRegion, rectOf, regionStats } from '../../src/dev/regions';
import { lumaOf } from '../../src/dev/shots';

test('a box straight ahead is a box round the frame\'s middle', () => {
  expect(rectOf([[-0.1, -0.1, 0.5], [0.1, 0.1, 0.5]], 200, 100)).toEqual({ x0: 90, y0: 45, x1: 110, y1: 55 });
});

test('corners behind the eye are left out; a box all behind is null', () => {
  // the corner behind the eye (z > 1) would stretch the box over the whole frame were it kept
  expect(rectOf([[-0.1, -0.1, 0.5], [0.1, 0.1, 0.5], [-1, -1, 1.5]], 200, 100)).toEqual({ x0: 90, y0: 45, x1: 110, y1: 55 });
  expect(rectOf([[-0.1, -0.1, 1.5], [0.1, 0.1, 2]], 200, 100)).toBeNull();
  expect(rectOf([], 200, 100)).toBeNull();
});

test('a box partly off the frame is clamped to it; one wholly off is null', () => {
  expect(rectOf([[0.5, -2, 0], [3, 0, 0]], 200, 100)).toEqual({ x0: 150, y0: 50, x1: 200, y1: 100 });
  expect(rectOf([[1.5, 0, 0], [2, 0.5, 0]], 200, 100)).toBeNull();
  expect(rectOf([[-0.5, 1.5, 0], [0.5, 2, 0]], 200, 100)).toBeNull();
});

test('boxCorners is the box\'s eight corners', () => {
  const c = boxCorners([0, 1, 2], [3, 4, 5]);
  expect(c).toHaveLength(8);
  expect(new Set(c.map((p) => p.join())).size).toBe(8);
  expect(c).toContainEqual([0, 1, 2]);
  expect(c).toContainEqual([3, 4, 5]);
});

function frame44(): Uint8ClampedArray {
  const f = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i++) f[4 * i + 3] = 255;
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) f.fill(255, 4 * (y * 4 + x), 4 * (y * 4 + x) + 3);
  return f;
}

test('regionStats reads a known patch exactly: mean, p10, colour and pixel count', () => {
  const f = frame44();
  expect(regionStats(f, 4, 4, { x0: 0, y0: 0, x1: 2, y1: 2 })).toEqual({ mean: 1, p10: 1, rgb: [1, 1, 1], px: 4 });
  expect(regionStats(f, 4, 4, { x0: 2, y0: 2, x1: 4, y1: 4 })).toEqual({ mean: 0, p10: 0, rgb: [0, 0, 0], px: 4 });
  // the whole frame: a quarter white; the 10th percentile is the dark
  expect(regionStats(f, 4, 4, { x0: 0, y0: 0, x1: 4, y1: 4 })).toEqual({ mean: 0.25, p10: 0, rgb: [0.25, 0.25, 0.25], px: 16 });
});

test('regionStats clamps the rect to the frame; an empty one reads zero pixels', () => {
  const f = frame44();
  expect(regionStats(f, 4, 4, { x0: -3, y0: -3, x1: 2, y1: 2 }).px).toBe(4);
  expect(regionStats(f, 4, 4, { x0: 2, y0: 2, x1: 2, y1: 3 })).toEqual({ mean: 0, p10: 0, rgb: [0, 0, 0], px: 0 });
});

test('over a whole frame regionStats and shots\' lumaOf agree on mean and 10th percentile', () => {
  const w = 5, h = 3;
  const f = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    f[4 * i] = (i * 53) % 256;
    f[4 * i + 1] = (i * 97 + 11) % 256;
    f[4 * i + 2] = (i * 29 + 200) % 256;
    f[4 * i + 3] = 255;
  }
  const a = regionStats(f, w, h, { x0: 0, y0: 0, x1: w, y1: h });
  const b = lumaOf(f);
  expect(a.mean).toBe(b.mean);
  expect(a.p10).toBe(b.p10);
});

// ---- Task 4's carried cases, and the core's disc (stage 5 Task 7, C4)

test('a coloured frame read through {1, 0, 4, 2}: each channel its own mean, in r, g, b order, over 6 pixels', () => {
  const w = 5, h = 3, f = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f.set([10 * x, 100 + 10 * y, 200, 255], 4 * (y * w + x));
  }
  const r = regionStats(f, w, h, { x0: 1, y0: 0, x1: 4, y1: 2 });
  expect(r.px).toBe(6);
  // x 1..3 and y 0..1: red 10·2 = 20, green 100 + 10·0.5 = 105, blue 200
  expect(r.rgb).toEqual([20 / 255, 105 / 255, 200 / 255].map((v) => Math.round(v * 1e4) / 1e4));
});

test('rectOf takes a fractional edge out to the whole pixel: floor of the low edge, ceil of the high, not their round', () => {
  const ndc = (px: number, py: number, w: number, h: number): [number, number, number] => [(2 * px) / w - 1, 1 - (2 * py) / h, 0.5];
  // edges at 10.6..20.4 across and 30.6..40.4 down: rounding would give 11..20 and 31..40
  expect(rectOf([ndc(10.6, 30.6, 100, 100), ndc(20.4, 40.4, 100, 100)], 100, 100)).toEqual({ x0: 10, y0: 30, x1: 21, y1: 41 });
});

test('the 10th percentile of 10 pixels is the darkest: rank ceil(10 · 10 / 100) − 1 = 0', () => {
  const f = new Uint8ClampedArray(10 * 4);
  for (let i = 0; i < 10; i++) f.set([20 * (10 - i), 20 * (10 - i), 20 * (10 - i), 255], 4 * i); // the darkest last
  expect(regionStats(f, 10, 1, { x0: 0, y0: 0, x1: 10, y1: 1 }).p10).toBe(Math.round((20 / 255) * 1e4) / 1e4);
});

/** A w × h frame, black, with white wherever a pixel's centre is inside the ellipse inscribed in `r`. */
function discFrame(w: number, h: number, r: { x0: number; y0: number; x1: number; y1: number }): { frame: Uint8ClampedArray; white: number } {
  const f = new Uint8ClampedArray(w * h * 4);
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2, rx = (r.x1 - r.x0) / 2, ry = (r.y1 - r.y0) / 2;
  let white = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5 - cx) / rx, v = (y + 0.5 - cy) / ry, i = 4 * (y * w + x);
      f[i + 3] = 255;
      if (u * u + v * v <= 1) {
        f.fill(255, i, i + 3);
        white++;
      }
    }
  }
  return { frame: f, white };
}

test('discStats reads a known disc: a white disc on black, read through its bounding rect, is all white; the corners are left out', () => {
  for (const [w, h, r] of [
    [8, 8, { x0: 1, y0: 1, x1: 7, y1: 7 }],
    [9, 5, { x0: 1, y0: 1, x1: 8, y1: 4 }], // an ellipse, wider than tall
    [5, 5, { x0: 0, y0: 0, x1: 5, y1: 5 }], // the frame's own edges
  ] as const) {
    const { frame, white } = discFrame(w, h, r);
    const disc = discStats(frame, w, h, r);
    expect(disc).toEqual({ mean: 1, p10: 1, rgb: [1, 1, 1], px: white });
    expect(disc.px).toBeLessThan((r.x1 - r.x0) * (r.y1 - r.y0)); // the rect's corners are not in it
    expect(regionStats(frame, w, h, r).mean).toBeLessThan(1); // the whole rect takes in the black corners
  }
  // a 4 × 4 rect: every pixel but the four corners, whose centres are 1.06 radii out
  const { frame } = discFrame(4, 4, { x0: 0, y0: 0, x1: 4, y1: 4 });
  expect(discStats(frame, 4, 4, { x0: 0, y0: 0, x1: 4, y1: 4 }).px).toBe(12);
});

test('discStats clamps to the frame as regionStats does, and reads no pixels as zeros', () => {
  const { frame } = discFrame(4, 4, { x0: 0, y0: 0, x1: 4, y1: 4 });
  expect(discStats(frame, 4, 4, { x0: 2, y0: 2, x1: 2, y1: 3 })).toEqual({ mean: 0, p10: 0, rgb: [0, 0, 0], px: 0 });
  // a disc whose rect runs off the frame: only its pixels inside the frame are read, all of them in the disc
  const clipped = discStats(frame, 4, 4, { x0: 2, y0: 0, x1: 6, y1: 4 });
  expect(clipped.px).toBe(6); // of the frame's 2 × 4 in the rect, the two corners at (2, 0) and (2, 3) are outside the ellipse
});

test('a region with disc is read by discStats, one without by regionStats, as before', () => {
  const r = { x0: 1, y0: 1, x1: 7, y1: 7 }, { frame } = discFrame(8, 8, r);
  expect(readRegion({ disc: true }, frame, 8, 8, r)).toEqual(discStats(frame, 8, 8, r));
  expect(readRegion({}, frame, 8, 8, r)).toEqual(regionStats(frame, 8, 8, r));
  expect(readRegion({ disc: true }, frame, 8, 8, r)).not.toEqual(readRegion({}, frame, 8, 8, r));
});

// ---- the mask regions (stage 5 Task 8, fix round 1: the story's core read on its own silhouette) ----

/** A w × h mask, 1 inside the rect x0..x1, y0..y1 (exclusive). */
function maskRect(w: number, h: number, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const m = new Uint8Array(w * h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 1;
  return m;
}

test('erode takes a mask\'s 1 px rim off: a pixel stays when it and its eight neighbours are all in; the frame\'s edge is out', () => {
  const m = maskRect(8, 6, 1, 1, 6, 5); // 5 × 4
  const e = erode(m, 8, 6);
  const kept = [...e.keys()].filter((i) => e[i]).map((i) => [i % 8, Math.floor(i / 8)]);
  expect(kept).toEqual([[2, 2], [3, 2], [4, 2], [2, 3], [3, 3], [4, 3]]); // 3 × 2
  // a mask touching the frame's edge loses its edge row too
  expect([...erode(maskRect(4, 4, 0, 0, 4, 4), 4, 4)].reduce((a, b) => a + b, 0)).toBe(4);
  // a diagonal neighbour out is enough to drop a pixel
  const d = maskRect(5, 5, 0, 0, 5, 5);
  d[0] = 0;
  expect(erode(d, 5, 5)[6]).toBe(0);
  expect(erode(d, 5, 5)[12]).toBe(1);
});

test('maskStats reads the eroded mask inside the rect, with the raw mask\'s count and bounds and the centre pixel', () => {
  const w = 8, h = 6, f = new Uint8ClampedArray(4 * w * h);
  for (let i = 0; i < w * h; i++) f.set([0, 0, 255, 255], 4 * i); // blue all over
  for (let y = 2; y < 4; y++) for (let x = 2; x < 5; x++) f.set([0, 255, 0, 255], 4 * (y * w + x)); // green on the eroded core
  const m = maskRect(w, h, 1, 1, 6, 5);
  const r = maskStats(f, w, h, { x0: 0, y0: 0, x1: w, y1: h }, m, [3, 2]);
  expect(r).toEqual({ mean: 0.7152, p10: 0.7152, rgb: [0, 1, 0], px: 6, all: 20, bounds: { x0: 1, y0: 1, x1: 6, y1: 5 }, centre: [0, 1, 0] });
  // the rect clips both counts; the centre out of the frame is null
  const c = maskStats(f, w, h, { x0: 0, y0: 0, x1: 3, y1: h }, m, null);
  expect(c.px).toBe(2);
  expect(c.all).toBe(8);
  expect(c.bounds).toEqual({ x0: 1, y0: 1, x1: 3, y1: 5 });
  expect(c.centre).toBeNull();
  expect(maskStats(f, w, h, { x0: 0, y0: 0, x1: w, y1: h }, m, [9, 2]).centre).toBeNull();
  // nothing held: zeros, as regionStats with no pixels
  expect(maskStats(f, w, h, { x0: 0, y0: 0, x1: w, y1: h }, new Uint8Array(w * h), [3, 2]))
    .toEqual({ mean: 0, p10: 0, rgb: [0, 0, 0], px: 0, all: 0, bounds: null, centre: [0, 1, 0] });
});
