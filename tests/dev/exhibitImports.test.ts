import { expect, test, vi } from 'vitest';
import type { Exhibit } from '../../src/dev/exhibit';
import { source } from './mainPages';

// A page's set-up starts the session's bank and tells the session's surfaces its Texture quality (main.ts,
// mazelook.ts, baselook.ts), so nothing should make the session's surfaces before it: not anything main.ts imports, and
// not an exhibit's import (the look pages import every exhibit eagerly, before their set-up). Surfaces takes a bank
// started after it (sessionSurfaces), but an exhibit's import builds nothing either. Each call of sessionSurfaces is
// counted here. main.ts's imports go first, so they load into a module graph nothing else has loaded yet.

const calls = vi.hoisted(() => ({ n: 0 }));
vi.mock('../../src/render/gfx/surfaces', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/render/gfx/surfaces')>();
  return { ...real, sessionSurfaces: () => (calls.n++, real.sessionSurfaces()) };
});

const mazeExhibits = import.meta.glob('../../src/dev/mazeExhibits/*.ts');
const baseExhibits = import.meta.glob('../../src/dev/exhibits/*.ts');

test("main.ts's eager imports make no session surfaces as they load: its first is its own set-up's, after the bank", async () => {
  const main = source('main.ts');
  const paths = [...main.matchAll(/^import (?:[^;]*? from )?'(\.\/[^']+)';/gm)].map((m) => m[1]);
  for (const p of ['./render/gfx/surfaces', './game/Game', './dev/bench', './dev/shots', './render/gfx/probe']) expect(paths).toContain(p);
  const modules = import.meta.glob(['../../src/**/*.ts', '../../src/**/*.css', '!../../src/main.ts']);
  for (const p of paths) {
    const key = `../../src/${p.slice(2)}${p.endsWith('.css') ? '' : '.ts'}`;
    expect(modules[key], key).toBeDefined();
    await modules[key]();
    expect(calls.n, p).toBe(0);
  }
  // In main.ts itself, the first call is the follower's, after the bank is started (mainSurfaces.test.ts pins the rest).
  expect(main.indexOf('sessionSurfaces()')).toBeGreaterThan(main.indexOf('startSessionBank('));
});

test("importing the look pages' exhibits makes no session surfaces: the story's cores read their crystal's place at first use, and keep it", async () => {
  expect(Object.keys(mazeExhibits).filter((p) => /\/story\w+\.ts$/.test(p))).toHaveLength(5);
  const at = calls.n;
  for (const [path, load] of [...Object.entries(mazeExhibits), ...Object.entries(baseExhibits)]) {
    await load();
    expect(calls.n - at, path).toBe(0);
  }
  // At first use (the page reads a view's target and regions once it has set up), from a throwaway view of storyProps'
  // own; read again, the same, and nothing more is built. How many calls a view's construction makes is storyProps'
  // business, so it is not counted.
  type Loaded = { default: Exhibit };
  const story = await Promise.all(['storycore', 'storydoor3', 'storyhand'].map(async (n) => (
    (await mazeExhibits[`../../src/dev/mazeExhibits/${n}.ts`]()) as Loaded).default));
  const read = (): string => JSON.stringify(story.map((e) => [e.target, e.regions]));
  const once = read(), built = calls.n;
  expect(read()).toBe(once);
  expect(calls.n).toBe(built);
});
