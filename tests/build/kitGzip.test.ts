import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import config from '../../vite.config';

// vite.config.ts's kit-gzip plugin stores the people's kit gzipped in the build (the loader inflates it, render/kitLoad), so it
// travels at about 1.7 MB whatever the host's compression settings. The build itself is not run by vitest: the plugin's
// generateBundle runs against a fake bundle.
type Asset = { type: 'asset'; fileName: string; originalFileNames: string[]; source: string | Uint8Array };
const plugin = (config.plugins ?? []).flat().find((p) => p && typeof p === 'object' && 'name' in p && p.name === 'kit-gzip') as
  { apply?: string; generateBundle?: unknown } | undefined;
const run = (bundle: Record<string, unknown>): void => {
  const hook = plugin!.generateBundle as { handler?: (...a: unknown[]) => void } | ((...a: unknown[]) => void);
  (typeof hook === 'function' ? hook : hook.handler!).call({}, {}, bundle, true);
};

const kitBytes = readFileSync('src/render/baked/kit.bin');
const kit = (): Asset => ({ type: 'asset', fileName: 'assets/kit-Abc123.bin', originalFileNames: ['src/render/baked/kit.bin'], source: new Uint8Array(kitBytes) });
const other = (): Asset => ({ type: 'asset', fileName: 'assets/other-Def456.bin', originalFileNames: ['src/render/baked/other.bin'], source: new Uint8Array([1, 2, 3]) });

test('the kit-gzip plugin is in the build only', () => {
  expect(plugin).toBeDefined();
  expect(plugin!.apply).toBe('build');
});

test('the kit asset becomes gzip bytes that gunzip back to the input, under the same file name', () => {
  const bundle = { 'assets/kit-Abc123.bin': kit(), 'assets/other-Def456.bin': other() };
  run(bundle);
  const out = bundle['assets/kit-Abc123.bin'];
  expect(out.fileName).toBe('assets/kit-Abc123.bin');
  const src = out.source as Uint8Array;
  expect([src[0], src[1]]).toEqual([0x1f, 0x8b]);
  expect(src.length).toBeLessThan(kitBytes.length * 0.6);
  expect(Buffer.compare(gunzipSync(src), kitBytes)).toBe(0);
});

test('another asset is untouched, even one whose name looks like the kit\'s', () => {
  const lookalike: Asset = { ...other(), fileName: 'assets/kit-Zzz999.bin' };
  const bundle = { 'assets/kit-Abc123.bin': kit(), 'assets/other-Def456.bin': other(), 'assets/kit-Zzz999.bin': lookalike };
  run(bundle);
  expect(Array.from(bundle['assets/other-Def456.bin'].source as Uint8Array)).toEqual([1, 2, 3]);
  expect(Array.from(bundle['assets/kit-Zzz999.bin'].source as Uint8Array)).toEqual([1, 2, 3]);
});

test('a bundle without the kit is a no-op', () => {
  const bundle = { 'assets/other-Def456.bin': other(), 'assets/index-1.js': { type: 'chunk', fileName: 'assets/index-1.js', code: 'x' } };
  const before = JSON.stringify(bundle);
  run(bundle);
  expect(JSON.stringify(bundle)).toBe(before);
});

// The loader's fflate fallback (render/kitLoad) is imported dynamically, so it is a chunk of its own that only browsers
// without DecompressionStream fetch. It lives under node_modules/three, which manualChunks sends to the three chunk
// (loaded at start by everyone), so it needs its own rule ahead of that one.
const output = config.build?.rollupOptions?.output;
const manualChunks = (Array.isArray(output) ? output[0] : output)?.manualChunks as (id: string) => string | null | undefined;

test('three\'s bundled fflate is a chunk of its own, not part of the three chunk, on either kind of slash', () => {
  expect(manualChunks('/repo/node_modules/three/examples/jsm/libs/fflate.module.js')).toBe('fflate');
  expect(manualChunks('C:\\repo\\node_modules\\three\\examples\\jsm\\libs\\fflate.module.js')).toBe('fflate');
  expect(manualChunks('/repo/node_modules/three/build/three.module.js')).toBe('three');
});
