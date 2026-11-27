import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { bakedFiles, bakedLandmarks, toRuns } from '../scripts/bakeTables';
import { SECTORS, expandRuns, scanZoneCandidates } from '../src/core/sectors';

// The tables the game ships as data (npm run bake:people writes them) are built from the geometry. These fail the day
// the base, the grid or the rules a table reads change without a re-bake.

const onDisk = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the baked files are what the geometry builds now: after a change to the layout or its rules, run npm run bake', () => {
  for (const { path, text } of bakedFiles()) {
    const stale = `${path} is stale: run npm run bake`;
    expect(JSON.parse(onDisk(path)), stale).toEqual(JSON.parse(text));
    expect(onDisk(path), `${stale} (the same tables, in another layout)`).toBe(text);
  }
});

test('baking the same geometry again gives the same bytes', () => {
  expect(bakedFiles()).toEqual(bakedFiles());
});

test('the baked files hold nothing of the machine that baked them', () => {
  for (const { path } of bakedFiles()) expect(onDisk(path)).not.toMatch(/\/Users\/|\/tmp\/|\\\\|file:/);
});

test('landmark candidates written as runs read back as the cells they were', () => {
  expect(expandRuns(toRuns([]))).toEqual([]);
  expect(toRuns([3, 4, 5, 9, 12, 13])).toEqual([3, 3, 9, 1, 12, 2]);
  expect(expandRuns([3, 3, 9, 1, 12, 2])).toEqual([3, 4, 5, 9, 12, 13]);
  const baked = bakedLandmarks();
  SECTORS.forEach((s, z) => expect(baked[z].map(expandRuns)).toEqual(scanZoneCandidates(s.id)));
});

test('toEqual tells 0 from -0, so a baked 0 that was built as -0 would show', () => {
  expect([-0]).not.toEqual([0]);
});
