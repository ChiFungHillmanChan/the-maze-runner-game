#!/usr/bin/env node
// Writes the people's kit, src/render/baked/kit.bin: every body and every motion's clip, built from public/characters/
// as the page used to build them at load (scripts/bakeKit.ts says how):
//
//   npm run bake:kit
//
// Run it after a change to a GLB, to BODY_IDS or CLIP_NAMES, or to the code a body or a clip is built by
// (render/characters, render/clips); a test (tests/render/kitBake.test.ts) is red until it has been run. It builds the
// kit with the game's own code, in Vite's module runner, so no dependency is added.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { module } = await runnerImport(resolve(root, 'scripts/bakeKit.ts'), { configFile: false, root });

const { path, bytes } = await module.bakedKit();
const file = resolve(root, path);
let same = false;
try { same = Buffer.compare(readFileSync(file), bytes) === 0; } catch { /* not written yet */ }
if (!same) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}
console.log(`${same ? 'unchanged' : 'wrote    '} ${path} (${bytes.length} bytes)`);
