import { expect, test } from 'vitest';
import config from '../../vite.config';

// vite.config.ts's manualChunks keeps the built game's chunks under the 900 kB line the graphics work holds index to (the
// build itself is not run by vitest). three.js is a chunk of its own, the people's words and routines another, the rest is index.
const output = config.build?.rollupOptions?.output;
const manualChunks = (Array.isArray(output) ? output[0] : output)?.manualChunks as (id: string) => string | null | undefined;

test('three.js is its own chunk', () => {
  expect(manualChunks('/repo/node_modules/three/build/three.module.js')).toBe('three');
  expect(manualChunks('C:\\repo\\node_modules\\three\\src\\core\\Object3D.js')).toBe('three');
});

test('src/people (its dialogue lines above all) is the people chunk, on either kind of slash', () => {
  expect(manualChunks('/repo/src/people/lines/index.ts')).toBe('people');
  expect(manualChunks('C:\\repo\\src\\people\\sim.ts')).toBe('people');
});

test('everything else stays in index, src/render/gfx too (a chunk of it would pull three in)', () => {
  expect(manualChunks('/repo/src/render/gfx/preset.ts')).toBeNull();
  expect(manualChunks('/repo/src/story/names.ts')).toBeNull();
  // What src/people imports (src/core/grid.ts too) is not named: rolldown places it in the people chunk itself.
  expect(manualChunks('/repo/src/core/grid.ts')).toBeNull();
  expect(manualChunks('/repo/src/main.ts')).toBeNull();
  expect(manualChunks('/repo/node_modules/other/index.js')).toBeNull();
});
