import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// src/core and src/people are pure (the plan's Global Constraints): no three, no DOM, randomness only through rngFor,
// no clock of the machine's (time comes in as data), and nothing of the game, render, ui or audio layers above them.
// A guard: it passed when it was written, and fails the day either folder reaches for the browser.

function allFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...allFiles(p));
    else if (/\.ts$/.test(name)) out.push(p);
  }
  return out;
}

/**
 * Comments, then string literals, in one left-to-right pass, so a quote inside a comment or `//` inside a string is
 * read for what it is. A template literal keeps only its `${…}` parts, which are code. Regex literals are read as code,
 * so one holding a quote (none in these folders) would need this pass taught about them.
 */
const TOKENS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g;
const isComment = (t: string) => t.startsWith('/*') || t.startsWith('//');
const codeOnly = (text: string, keepStrings: boolean) =>
  text.replace(TOKENS, (t) => {
    if (isComment(t)) return ' ';
    if (keepStrings) return t;
    return t.startsWith('`') ? ` ${(t.match(/\$\{[^}]*\}/g) ?? []).join(' ')} ` : '""';
  });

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

/** What a pure file may not hold, as a list of what it holds: read in its code only (strings kept for the imports). */
function impurities(text: string): string[] {
  const code = codeOnly(text, true), bare = codeOnly(text, false);
  const out: string[] = [];
  if (/from ['"]three(['"\/])/.test(code)) out.push('three');
  // An import or re-export statement (or an import()) of a layer above, at any depth of ../; not a string saying so.
  const layer = code.match(/(?:^|[;}\n])\s*(?:import|export)\b[^;'"`]*?from\s*['"](?:\.\.\/)+(game|render|ui|audio)['"/]/)
    ?? code.match(/\bimport\s*\(\s*['"](?:\.\.\/)+(game|render|ui|audio)['"/]/);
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

test('core and people stay pure', () => {
  const files = [...allFiles('src/core'), ...allFiles('src/people')];
  expect(files.length).toBeGreaterThan(20);
  expect(files.some((f) => f.includes(join('src', 'people')))).toBe(true);
  expect(files.some((f) => f.includes(join('src', 'people', 'lines')))).toBe(true);
  for (const f of files) expect(impurities(readFileSync(f, 'utf8')), f).toEqual([]);
});
