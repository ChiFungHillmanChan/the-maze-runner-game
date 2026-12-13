import { expect, test } from 'vitest';
import { PAINT_FLAT, PAINT_NAMES, PAINT_SIZE, PAINT_VERSION, paintAll, paintJob, type PaintName } from '../../../src/render/gfx/painters';
import { PINNED, fnv } from '../texturePins';

const NAMES = Object.keys(PINNED) as PaintName[];

test('every painter is named once; the warm list is what makeTextures builds, in its order; the version is a whole number, from 2 (the sets) on', () => {
  // The painters know all seven legacy names (each still paints its pinned bytes); the legacy stone and floor are worn by
  // nothing since look C, so the page's warm list leaves them out (s3 ledger 204).
  expect(PAINT_NAMES).toEqual(NAMES.filter((n) => n !== 'stone' && n !== 'floor'));
  expect(Object.keys(PAINT_SIZE).sort()).toEqual([...NAMES].sort());
  expect(Object.keys(PAINT_FLAT).sort()).toEqual([...NAMES].sort());
  expect(Number.isInteger(PAINT_VERSION)).toBe(true);
  expect(PAINT_VERSION).toBeGreaterThanOrEqual(2);
});

test('each job paints the pinned bytes, however it is stepped', () => {
  for (const n of NAMES) {
    expect(fnv(paintAll(n)), n).toBe(PINNED[n]);
    const j = paintJob(n);
    let steps = 0;
    while (j.step()) steps++;
    expect(fnv(j.out), n).toBe(PINNED[n]);
    expect(steps, n).toBeGreaterThan(8);
  }
});

test('the grass bed varies from cool roots to warm dry tips without a single direction of combing', () => {
  const px = paintAll('grass'), { w, h } = PAINT_SIZE.grass;
  let dry = 0, green = 0, along = 0, across = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x), r = px[i], g = px[i + 1];
    if (r / g > 0.78) dry++;
    if (r / g < 0.53) green++;
    along += Math.abs(g - px[4 * (((y + 1) % h) * w + x) + 1]);
    across += Math.abs(g - px[4 * (y * w + ((x + 1) % w)) + 1]);
  }
  expect(dry / (w * h)).toBeGreaterThan(0.02);
  expect(green / (w * h)).toBeGreaterThan(0.05);
  expect(across / along).toBeGreaterThan(0.9);
  expect(across / along).toBeLessThan(1.1);
});

test('hide vines have warm and cool leaves without obscuring the existing gaps in the player view', () => {
  const px = paintAll('vine');
  expect(fnv(px.filter((_, i) => i % 4 === 3))).toBe(0x8c4afc85);
  let cool = 0, warm = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    if (px[i + 2] > px[i]) cool++;
    if (px[i] > 1.25 * px[i + 2]) warm++;
  }
  expect(cool).toBeGreaterThan(5_000);
  expect(warm).toBeGreaterThan(5_000);
});

test('a texel painter steps one row at a time; the ivy, its crown and then each of its 11 strands', () => {
  for (const n of NAMES) {
    const { w, h } = PAINT_SIZE[n];
    const j = paintJob(n);
    expect(j.out.length, n).toBe(w * h * 4);
    expect(j.out.byteOffset).toBe(0);
    expect(j.out.byteLength).toBe(j.out.buffer.byteLength); // the whole buffer: a worker can hand it over as it is
    let units = 1;
    while (j.step()) units++;
    expect(units, n).toBe(n === 'vine' ? 12 : h);
    // Done is done: another step paints nothing.
    const before = fnv(j.out);
    expect(j.step()).toBe(false);
    expect(fnv(j.out)).toBe(before);
  }
  // A texel job's first step fills its first row and nothing below it.
  const { w } = PAINT_SIZE.stone;
  const j = paintJob('stone');
  j.step();
  expect(j.out.subarray(0, w * 4).some((b) => b !== 0)).toBe(true);
  expect(j.out.subarray(w * 4).every((b) => b === 0)).toBe(true);
});

test("each stand-in colour is its texture's mean colour; the cut-outs stand in as clear", () => {
  for (const n of NAMES) {
    const data = paintAll(n);
    const sum = [0, 0, 0];
    let shown = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      for (let k = 0; k < 3; k++) sum[k] += data[i + k];
      shown++;
    }
    const [r, g, b, a] = PAINT_FLAT[n];
    expect([r, g, b], n).toEqual(sum.map((s) => Math.round(s / shown)));
    expect(a, n).toBe(n === 'vine' || n === 'burrow' ? 0 : 255);
  }
});
