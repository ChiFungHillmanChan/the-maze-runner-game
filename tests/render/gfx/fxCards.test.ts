import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { FX_CARDS } from '../../../src/render/gfx/paint/fxCards';
import { clamp01, smooth } from '../../../src/render/gfx/paint/noise';
import { setShape, standIns, type TexelSet } from '../../../src/render/gfx/paint/pbr';
import { setKey, setSide, setSpec } from '../../../src/render/gfx/paint/sets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';

const flame = FX_CARDS.flame as TexelSet, softdot = FX_CARDS.softdot as TexelSet;

/** The alpha of texel (x, y) of a w-wide map of one map. */
const alpha = (px: Uint8Array, w: number, x: number, y: number): number => px[(y * w + x) * 4 + 3];

/** Every border texel's alpha of a w × h map. */
function border(px: Uint8Array, w: number, h: number): number[] {
  const out: number[] = [];
  for (let x = 0; x < w; x++) out.push(alpha(px, w, x, 0), alpha(px, w, x, h - 1));
  for (let y = 0; y < h; y++) out.push(alpha(px, w, 0, y), alpha(px, w, w - 1, y));
  return out;
}

test('the flame and the dot are two sprite sets of one map with alpha, clear until painted', () => {
  expect(Object.keys(FX_CARDS).sort()).toEqual(['flame', 'softdot']);
  expect(flame).toMatchObject({ kind: 'texels', maps: 1, size: 128, height: 256, clear: true });
  expect(softdot).toMatchObject({ kind: 'texels', maps: 1, size: 64, clear: true });
  expect(setSpec('flame')).toBe(flame);
  expect(setSpec('softdot')).toBe(softdot);
  expect(paintShape('flame@128')).toEqual({ w: 128, h: 256, maps: 1 });
  expect(paintShape('softdot@64')).toEqual({ w: 64, h: 64, maps: 1 });
  // At Low half a side, the shape kept.
  expect(setKey('flame', 'low')).toBe('flame@64');
  expect(paintShape('flame@64')).toEqual({ w: 64, h: 128, maps: 1 });
  expect(setSide(softdot, 'low')).toBe(32);
  expect(setShape(flame, 64)).toEqual({ w: 64, h: 128, maps: 1 });
  // P16b: a sprite stands in with alpha 0, never as an opaque square.
  expect(standIns(flame)).toEqual([[...flame.flat, 0]]);
  expect(standIns(softdot)).toEqual([[...softdot.flat, 0]]);
});

test('the flame and the dot fade to nothing at their edges', () => {
  const f = paintAll('flame@128'), d = paintAll('softdot@64');
  expect(Math.max(...border(f, 128, 256))).toBe(0);
  expect(Math.max(...border(d, 64, 64))).toBe(0);
  // At Low, half a side: a border texel is a texel nearer the middle, so a rim of 1 or 2 in 255 at most: nothing to see.
  expect(Math.max(...border(paintAll('flame@64'), 64, 128))).toBeLessThanOrEqual(2);
  expect(Math.max(...border(paintAll('softdot@32'), 32, 32))).toBeLessThanOrEqual(1);
  // The dot is solid in the middle; the flame is solid in its body, hot and yellow low down, red and thin at the tip.
  expect(alpha(d, 64, 32, 32)).toBeGreaterThan(200);
  expect(alpha(f, 128, 64, 70)).toBeGreaterThan(200);
  const green = (y: number): number => f[(y * 128 + 64) * 4 + 1];
  expect(green(30)).toBeGreaterThan(green(160));
  expect(alpha(f, 128, 64, 235)).toBeLessThan(alpha(f, 128, 64, 70));
  // The flame leans on no side: it is the same either side of its middle.
  for (let y = 0; y < 256; y += 17) expect(alpha(f, 128, 10, y)).toBe(alpha(f, 128, 117, y));
});

test("the cards are the mockup's flameTex and softDot, byte for byte, on the mockup's own grid (and at 128 the same shape)", () => {
  const html = readFileSync(new URL('../../../docs/superpowers/specs/2026-11-26-real-world-graphics/mockup-world.html', import.meta.url), 'utf8');
  const from = html.indexOf('function softDot'), to = html.indexOf('// ------', from);
  const m = new Function('clamp01', 'smooth', 'to8', 'dataTex', `${html.slice(from, to)}; return { softDot, flameTex };`)(
    clamp01, smooth, (x: number) => Math.round(clamp01(x) * 255), (d: Uint8Array, w: number, h: number) => ({ d, w, h }),
  ) as { softDot(size?: number): { d: Uint8Array; w: number; h: number }; flameTex(): { d: Uint8Array; w: number; h: number } };
  const dot = m.softDot(64), fl = m.flameTex();
  expect([fl.w, fl.h]).toEqual([64, 128]);
  expect(Buffer.from(paintAll('softdot@64')).equals(Buffer.from(dot.d))).toBe(true);
  expect(Buffer.from(paintAll('flame@64')).equals(Buffer.from(fl.d))).toBe(true);
  // At 128 × 256 each texel of the mockup's is four, and the sprite's silhouette agrees with it.
  const big = paintAll('flame@128');
  let differ = 0;
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) if (Math.abs(alpha(big, 128, x * 2, y * 2) - fl.d[(y * 64 + x) * 4 + 3]) > 40) differ++;
  expect(differ).toBeLessThan(60);
});

test("each set's flat colour is its painted mean, and its alpha is not in it", () => {
  for (const [name, spec, key] of [['flame', flame, 'flame@128'], ['softdot', softdot, 'softdot@64']] as const) {
    const px = paintAll(key), sum = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += px[i + k];
    expect([...spec.flat], name).toEqual(sum.map((s) => Math.round(s / (px.length / 4))));
  }
});
