#!/usr/bin/env node
// Writes the baked tables of the base and the maze that depend on the layout alone (scripts/bakeTables.ts says which):
//
//   npm run bake:people
//
// Run it after a change to the base's layout, to CONFIG's grid, or to the rules those tables are built by; a test
// (tests/bake.test.ts) is red until it has been run. It builds each table from the geometry with the game's own code, in
// Vite's module runner, so no dependency is added.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { module } = await runnerImport(resolve(root, 'scripts/bakeTables.ts'), { configFile: false, root });

for (const { path, text } of module.bakedFiles()) {
  const file = resolve(root, path);
  let same = false;
  try { same = readFileSync(file, 'utf8') === text; } catch { /* not written yet */ }
  if (!same) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  console.log(`${same ? 'unchanged' : 'wrote    '} ${path} (${Buffer.byteLength(text)} bytes)`);
}
