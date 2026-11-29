import { expect, test } from 'vitest';
import type { Texel, TexelSet } from '../../../src/render/gfx/paint/pbr';
import { SETS, setKey, setKeys } from '../../../src/render/gfx/paint/sets';
import { STORY_SETS } from '../../../src/render/gfx/paint/storySets';
import { paintAll, paintShape } from '../../../src/render/gfx/painters';
import { fnv } from '../texturePins';

// The story's sets: the shaft's riveted steel plate, a detail albedo over the shaft's vertex colours (the shaft stays
// unlit and held, C4 step 1(a)).

/**
 * shaftplate@64's bytes, from the first green run. A browser keeps a set's bytes under its key and PAINT_VERSION
 * (paintCache), so moving the pin once the set has shipped needs a PAINT_VERSION bump, or the old bytes are served.
 */
const PIN = 1972537854;

/**
 * C4 step 1(b)'s ruling: the plate's mean is matched to today's shaft (its walls a flat mid-grey from their vertex
 * colours alone), so every channel's linear mean is in the brief's range, and vertex colour × plate lands near today's
 * level with no gain (setLamp writes the colour, so no gain can ride there: PC3).
 */
const LINEAR_RANGE = [0.8, 0.95] as const;

const { w, h, maps } = paintShape('shaftplate@64'), px = paintAll('shaftplate@64'), n = w * h * 4;
const plate = STORY_SETS.shaftplate as TexelSet;
const texel = (): Texel => ({ h: 0, r: 0, g: 0, b: 0, ro: 1, a: 1 });

/** sRGB byte to linear light. */
const lin = (b: number): number => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

/** Mean |Δ| per channel (RGB) between neighbours: across the seams, or inside (groundSets.test.ts's steps, map 0). */
function steps(bytes: Uint8Array, side: number): { seam: number; inner: number } {
  const at = (x: number, y: number, k: number) => bytes[(y * side + x) * 4 + k];
  let seam = 0, seams = 0, inner = 0, inners = 0;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      for (let k = 0; k < 3; k++) {
        const right = Math.abs(at(x, y, k) - at((x + 1) % side, y, k)), down = Math.abs(at(x, y, k) - at(x, (y + 1) % side, k));
        if (x === side - 1) { seam += right; seams++; } else { inner += right; inners++; }
        if (y === side - 1) { seam += down; seams++; } else { inner += down; inners++; }
      }
    }
  }
  return { seam: seam / seams, inner: inner / inners };
}

test('the plate as the table gives it: one albedo, 512, 2 m a copy, no normal, in SETS and asked by the game', () => {
  expect(plate).toMatchObject({ kind: 'texels', maps: 1, size: 512, metres: 2, strength: 0, rough: 1 });
  expect(plate.data).toBeUndefined(); // colour, decoded as sRGB
  expect(plate.clear).toBeUndefined(); // it stands in opaque
  expect(SETS.shaftplate).toBe(plate);
  expect(setKey('shaftplate', 'high')).toBe('shaftplate@512');
  expect(setKey('shaftplate', 'low')).toBe('shaftplate@256');
  expect(setKeys('low')).toContain('shaftplate@256');
});

test('is opaque and whole: one map', () => {
  expect(maps).toBe(1);
  expect([w, h]).toEqual([64, 64]);
  expect(px.length).toBe(n);
  for (let i = 3; i < n; i += 4) expect(px[i]).toBe(255);
});

test('tiles: the seam differs no more than three times what neighbours inside do', () => {
  const { seam, inner } = steps(px, w);
  expect(seam).toBeLessThanOrEqual(3 * inner + 2);
});

test('wraps exactly: a copy over in u and in v is the same texel', () => {
  for (let i = 0; i < 50; i++) {
    const u = ((i * 37 + 0.5) % 51) / 51, v = ((i * 113 + 0.25) % 53) / 53, a = texel(), du = texel(), dv = texel();
    plate.paint(u, v, a);
    plate.paint(u + 1, v, du);
    plate.paint(u, v + 1, dv);
    for (const k of ['r', 'g', 'b'] as const) {
      expect(Math.abs(du[k] - a[k]), `${k} a copy over in u, at ${u}, ${v}`).toBeLessThan(1e-9);
      expect(Math.abs(dv[k] - a[k]), `${k} a copy over in v, at ${u}, ${v}`).toBeLessThan(1e-9);
    }
  }
});

test('paints the same bytes every time', () => {
  expect(fnv(px)).toBe(fnv(paintAll('shaftplate@64')));
  expect(fnv(px)).toBe(PIN);
});

test('stands in as its painted mean: flat within 2 of each channel', () => {
  for (let k = 0; k < 3; k++) {
    let s = 0;
    for (let i = k; i < n; i += 4) s += px[i];
    expect(Math.abs(plate.flat[k] - s / (n / 4)), `channel ${k}`).toBeLessThanOrEqual(2);
  }
});

test("a detail albedo at the shaft's level: every channel's linear mean in C4 step 1(b)'s range, at 64 and at every side the game paints", () => {
  for (const side of [64, 256, 512]) {
    const bytes = side === 64 ? px : paintAll(`shaftplate@${side}`), m = side * side * 4;
    for (let k = 0; k < 3; k++) {
      let s = 0;
      for (let i = k; i < m; i += 4) s += lin(bytes[i]);
      const mean = s / (m / 4);
      expect(mean, `@${side} channel ${k}`).toBeGreaterThanOrEqual(LINEAR_RANGE[0]);
      expect(mean, `@${side} channel ${k}`).toBeLessThanOrEqual(LINEAR_RANGE[1]);
    }
  }
});
