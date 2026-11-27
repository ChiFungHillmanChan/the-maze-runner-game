import * as THREE from 'three';
import { expect, test } from 'vitest';
import { makeTextures } from '../../src/render/textures';
import { PINNED, fnv } from './texturePins';

test('every painted texture keeps its bytes, to the last one', () => {
  const tex = makeTextures();
  const sizes = Object.fromEntries(Object.entries(tex).map(([name, t]) => [name, `${t.image.width}x${t.image.height}`]));
  expect(sizes).toEqual({ stone: '512x512', floor: '512x512', grass: '256x256', groove: '128x128', burrow: '256x256', vine: '256x512', paper: '256x256' });
  const hashes = Object.fromEntries(Object.entries(tex).map(([name, t]) => [name, fnv((t.image as { data: Uint8Array }).data)]));
  expect(hashes).toEqual(PINNED);
});

test('textures fall back to procedural DataTextures without a DOM', () => {
  expect(typeof document).toBe('undefined');
  const tex = makeTextures();
  expect(Object.keys(tex).sort()).toEqual(['burrow', 'floor', 'grass', 'groove', 'paper', 'stone', 'vine']);
  for (const t of Object.values(tex)) {
    expect(t).toBeInstanceOf(THREE.DataTexture);
    expect(t.colorSpace).toBe(THREE.SRGBColorSpace);
    const { data } = t.image as { data: Uint8Array };
    // Procedural, not a flat fill.
    expect(new Set(Array.from(data.subarray(0, 4096), (v, i) => (i % 4 === 0 ? v : -1))).size).toBeGreaterThan(4);
  }
  // Vines are cut out: some pixels transparent, some opaque.
  const vine = (tex.vine.image as { data: Uint8Array }).data;
  const alphas = vine.filter((_, i) => i % 4 === 3);
  expect(alphas.some((a) => a === 0)).toBe(true);
  expect(alphas.some((a) => a === 255)).toBe(true);
  // The burrow mark is a ragged patch on a clear ground: transparent at the corners, solid in the middle (M10).
  const burrow = tex.burrow.image as { data: Uint8Array; width: number; height: number };
  const alphaAt = (x: number, y: number) => burrow.data[(y * burrow.width + x) * 4 + 3];
  expect(alphaAt(0, 0)).toBe(0);
  expect(alphaAt(burrow.width - 1, burrow.height - 1)).toBe(0);
  expect(alphaAt(burrow.width / 2, burrow.height / 2)).toBe(255);
});
