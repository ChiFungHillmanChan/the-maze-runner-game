import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { TOKENS, codeOnly, isComment } from './codeOnly';

// src/core, src/people and src/story are pure (the plan's Global Constraints): no three, no DOM, randomness only through rngFor,
// no clock of the machine's (time comes in as data), and nothing of the game, render, ui or audio layers above them.
// A guard: it passed when it was written, and fails the day any of them reaches for the browser.

function allFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...allFiles(p));
    else if (/\.ts$/.test(name)) out.push(p);
  }
  return out;
}

test('the stripping reads comments and strings for what they are', () => {
  const src = [
    "// import * as THREE from 'three';",
    "/* from 'three' */ const a = 'it is by the window.';",
    'const b = "a // not a comment"; const c = document.title;',
    'const d = `left by the window. ${window.name}`;',
  ].join('\n');
  expect(codeOnly(src, true)).not.toMatch(/from ['"]three/);
  expect(codeOnly(src, true)).toContain('a // not a comment');
  const bare = codeOnly(src, false);
  expect(bare).not.toContain('by the window.');
  expect(bare).toMatch(/\bdocument\./);
  expect(bare).toMatch(/\bwindow\.name/);
});

/**
 * The modules a file imports or re-exports, as written. Comments go, and each string literal is read as one whole
 * token ("#<n>", its text set aside), so nothing inside a string (a `;`, a line break, `import '…'`) can pass for a
 * statement. A statement is an import or export at a statement's start, `from` a module or bare (a side-effect
 * import), or an import() anywhere.
 */
function importsOf(text: string): string[] {
  const strings: string[] = [];
  const skeleton = text.replace(TOKENS, (t) => {
    if (isComment(t)) return ' ';
    strings.push(t.startsWith('`') ? '' : t.slice(1, -1)); // a template literal names no module
    return `"#${strings.length - 1}"`;
  });
  const named = [
    ...skeleton.matchAll(/(?:^|[;}\n])\s*(?:import|export)\b(?:[^;"]*?\bfrom)?\s*"#(\d+)"/g),
    ...skeleton.matchAll(/(?<![\w$.])import\s*\(\s*"#(\d+)"/g),
  ];
  return named.map((m) => strings[Number(m[1])]);
}

/** What a pure file may not hold, as a list of what it holds: read in its code only. */
function impurities(text: string): string[] {
  const modules = importsOf(text), bare = codeOnly(text, false);
  const out: string[] = [];
  if (modules.some((m) => /^three(\/|$)/.test(m))) out.push('three');
  // A layer above, at any depth of ../.
  const layer = modules.map((m) => /^(?:\.\.\/)+(game|render|ui|audio)(\/|$)/.exec(m)).find((m) => m !== null);
  if (layer) out.push(layer[1]);
  for (const [name, bad] of [
    ['document', /\bdocument\./], ['window', /\bwindow\./], ['localStorage', /\blocalStorage\b/], ['Math.random', /Math\.random/],
    ['performance.now', /\bperformance\.now\b/], ['Date.now', /\bDate\.now\b/],
  ] as const) if (bad.test(bare)) out.push(name);
  return out;
}

test('the guard knows each impurity, in code and not in comments or strings', () => {
  expect(impurities("import * as THREE from 'three';")).toEqual(['three']);
  expect(impurities("import { Hud } from '../ui/hud';")).toEqual(['ui']);
  expect(impurities("import type { Game } from '../../game/Game';")).toEqual(['game']);
  expect(impurities("export { buildBase } from '../render/base';")).toEqual(['render']);
  expect(impurities("const a = await import('../../../audio/audio');")).toEqual(['audio']);
  expect(impurities("import {\n  Hud,\n  type HudState,\n} from '../ui/hud';")).toEqual(['ui']);
  expect(impurities("import { CONFIG } from '../config';\nimport { rngFor } from '../core/rng';\nimport { npcDef } from './cast';")).toEqual([]);
  expect(impurities("import { a } from '../gamey/x';\nimport { b } from './render';")).toEqual([]);
  expect(impurities('const t = performance.now() / 1000;')).toEqual(['performance.now']);
  expect(impurities('const t = Date.now();')).toEqual(['Date.now']);
  expect(impurities('// performance.now(), Date.now() and window.x\nconst s = "from \'../ui/hud\'";')).toEqual([]);
  expect(impurities('const r = Math.random(); document.title = `${window.name}`;')).toEqual(['document', 'window', 'Math.random']);
});

test('a bare (side-effect) import counts; an import written inside a string does not', () => {
  expect(impurities("import '../ui/x';")).toEqual(['ui']);
  expect(impurities('const a = 1;\nimport "../../render/fx"\nconst b = 2;')).toEqual(['render']);
  expect(impurities("import 'three';")).toEqual(['three']);
  expect(impurities("import './cast';\nimport '../config';")).toEqual([]);
  // Inside a string, a `;` or a line break before the text is the string's, not the start of a statement.
  expect(impurities('const s = "x; import \'../ui/x\';";')).toEqual([]);
  expect(impurities('const s = "x; import { a } from \'../ui/hud\'";')).toEqual([]);
  expect(impurities("const t = `\nimport '../audio/audio';\nimport { G } from '../game/Game';\n`;")).toEqual([]);
  expect(impurities("const t = `${n}\nimport * as THREE from 'three';`;")).toEqual([]);
  // A string beside a real import does not hide it.
  expect(impurities("const s = 'import';\nimport '../ui/x';")).toEqual(['ui']);
});

test('core and people stay pure', () => {
  const files = [...allFiles('src/core'), ...allFiles('src/people')];
  expect(files.length).toBeGreaterThan(20);
  expect(files.some((f) => f.includes(join('src', 'people')))).toBe(true);
  expect(files.some((f) => f.includes(join('src', 'people', 'lines')))).toBe(true);
  for (const f of files) expect(impurities(readFileSync(f, 'utf8')), f).toEqual([]);
});

test('src/story is pure', () => {
  const files = allFiles('src/story');
  expect(files.length).toBeGreaterThan(10);
  expect(files.some((f) => f.includes(join('src', 'story', 'beats')))).toBe(true);
  expect(files.some((f) => f.includes(join('src', 'story', 'scenes')))).toBe(true);
  for (const f of files) expect(impurities(readFileSync(f, 'utf8')), f).toEqual([]);
});

test('the texture painters, their slices and the texture sets are pure, so a worker can run them', () => {
  const files = ['src/render/gfx/painters.ts', 'src/render/gfx/paintSlices.ts', ...allFiles('src/render/gfx/paint')];
  expect(files.some((f) => f.endsWith(join('src', 'render', 'gfx', 'paint', 'pbr.ts')))).toBe(true);
  for (const f of files) expect(impurities(readFileSync(f, 'utf8')), f).toEqual([]);
});

test('the paint kit, the base builders\' pure modules and the look page\'s helpers are pure', () => {
  // Later tasks put pure modules in these two directories and never edit this test; a directory not yet made has none.
  const dirs = ['src/render/gfx/paint', 'src/render/base/pure'].filter((d) => existsSync(d));
  const files = [...dirs.flatMap(allFiles), 'src/dev/look.ts'];
  expect(files).toContain('src/dev/look.ts');
  for (const f of files) expect(impurities(readFileSync(f, 'utf8')), f).toEqual([]);
});

test('the maze look page\'s pure helpers and the maze\'s pure modules are pure', () => {
  // Later stage 3 tasks put pure modules in these places and never edit this test; a place not yet made has none.
  const paint = existsSync('src/render/gfx/paint') ? readdirSync('src/render/gfx/paint').filter((n) => /^maze.*\.ts$/.test(n)).map((n) => join('src/render/gfx/paint', n)) : [];
  const dirs = ['src/render/maze/pure'].filter((d) => existsSync(d));
  const files = ['src/dev/mazeViews.ts', ...paint, ...dirs.flatMap(allFiles)];
  expect(files).toContain('src/dev/mazeViews.ts');
  for (const f of files) expect(impurities(readFileSync(f, 'utf8')), f).toEqual([]);
});
