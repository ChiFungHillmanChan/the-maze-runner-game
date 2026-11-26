import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// src/core and src/people are pure (the plan's Global Constraints): no three, no DOM, and randomness only through rngFor.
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

test('core and people stay pure', () => {
  const files = [...allFiles('src/core'), ...allFiles('src/people')];
  expect(files.length).toBeGreaterThan(20);
  expect(files.some((f) => f.includes(join('src', 'people')))).toBe(true);
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    const code = codeOnly(text, true), bare = codeOnly(text, false);
    expect(code, f).not.toMatch(/from ['"]three(['"\/])/);
    for (const bad of [/\bdocument\./, /\bwindow\./, /\blocalStorage\b/, /Math\.random/]) expect(bare, f).not.toMatch(bad);
  }
});
