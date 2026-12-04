#!/usr/bin/env node
// Writes the hand tools' file, src/render/baked/props.bin: each object's geometry, its block of the atlas and its colour
// image as JPEG, built from the cleaned models in assets/props/clean/ (scripts/bakeProps.ts says how):
//
//   npm run bake:props
//
// Run it after a change to a cleaned model, to scripts/props/prompts.json or PROP_IDS, or to render/propsFile; a test
// (tests/render/propsBake.test.ts) is red until it has been run. It builds the file with the game's own code, in Vite's
// module runner, so no dependency is added.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { module } = await runnerImport(resolve(root, 'scripts/bakeProps.ts'), { configFile: false, root });

const { path, bytes } = await module.bakedProps();
const file = resolve(root, path);
let same = false;
try { same = Buffer.compare(readFileSync(file), bytes) === 0; } catch { /* not written yet */ }
if (!same) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}
console.log(`${same ? 'unchanged' : 'wrote    '} ${path} (${bytes.length} bytes)`);
