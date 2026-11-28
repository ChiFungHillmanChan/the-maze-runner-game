import { expect, test } from 'vitest';
import { boxCorners, rectOf, regionStats } from '../../src/dev/regions';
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
