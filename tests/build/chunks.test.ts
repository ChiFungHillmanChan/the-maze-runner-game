import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { expect, test } from 'vitest';
import config from '../../vite.config';

// vite.config.ts's manualChunks keeps the built game's chunks under the 900 kB line the graphics work holds index to (the
// build itself is not run by vitest). three.js is a chunk of its own, the people's words and routines another, the story
// (its scenes, beats and endings) a third, and the rest is index.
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
  // What src/people imports (src/core/grid.ts too) is not named: rolldown places it in the people chunk itself.
  expect(manualChunks('/repo/src/core/grid.ts')).toBeNull();
  expect(manualChunks('/repo/src/main.ts')).toBeNull();
  expect(manualChunks('/repo/node_modules/other/index.js')).toBeNull();
});

// The story chunk (the redesign took index from about 640 kB to 989 kB, past its 900 kB line): src/story is pure, so
// the chunk imports the people chunk and nothing of index. What src/people itself imports from src/story is left
// unnamed, for rolldown to place with the people: named 'story', the two chunks would import each other.

/** The source files under `dir`, by path from the repo's root with forward slashes. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const at = join(dir, name);
    return statSync(at).isDirectory() ? sources(at) : name.endsWith('.ts') ? [at.split(sep).join('/')] : [];
  });
}

/** The source files `file` imports by a relative path (a folder is its index.ts). */
function imported(file: string): string[] {
  const out: string[] = [];
  for (const m of readFileSync(file, 'utf8').matchAll(/(?:from|import)\s+['"](\.[^'"]+)['"]/g)) {
    const to = normalize(join(dirname(file), m[1]!)).split(sep).join('/');
    const hit = [`${to}.ts`, `${to}/index.ts`].find((c) => existsSync(c));
    if (hit) out.push(hit);
  }
  return out;
}

/** Every source file reached from `roots` by imports, the roots included. */
function reached(roots: string[]): Set<string> {
  const seen = new Set<string>(), todo = [...roots];
  for (let f = todo.pop(); f !== undefined; f = todo.pop()) {
    if (seen.has(f)) continue;
    seen.add(f);
    todo.push(...imported(f));
  }
  return seen;
}

test('src/story is the story chunk, its scenes, beats and endings\' movies above all, on either kind of slash', () => {
  expect(manualChunks('/repo/src/story/scenes/endingCards.ts')).toBe('story');
  expect(manualChunks('/repo/src/story/endings.ts')).toBe('story'); // beta stage 01: it reads the script, and src/people no longer reaches it
  expect(manualChunks('/repo/src/story/beats/exit.ts')).toBe('story');
  expect(manualChunks('C:\\repo\\src\\story\\missions.ts')).toBe('story');
});

test('what src/people imports from src/story is not named, so the people chunk never imports the story chunk', () => {
  const fromPeople = [...reached(sources('src/people'))].filter((f) => f.startsWith('src/story/'));
  expect(fromPeople.length).toBeGreaterThan(0);
  for (const f of fromPeople) expect(manualChunks(`/repo/${f}`), f).toBeNull();
  expect(manualChunks('/repo/src/story/names.ts')).toBeNull();
});

test('the story chunk imports nothing of index: src/story imports only itself, the people, the core and the config', () => {
  for (const f of sources('src/story')) {
    for (const to of imported(f)) expect(/^src\/(story|people|core)\/|^src\/config\.ts$/.test(to), `${f} imports ${to}`).toBe(true);
  }
});
