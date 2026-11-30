import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { STYLE_IMPORTS, cssDepth } from './css';

// The stylesheet is one entry that imports a file per screen group (Vite inlines the imports, in order). Each file must
// stand on its own: a brace left open in one would swallow the next file's rules.

const DIR = new URL('../../src/ui/styles/', import.meta.url);
const read = (f: string) => readFileSync(new URL(f, DIR), 'utf8');

test('the entry imports every file under styles/, tokens first, each once', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.css'));
  const imported = STYLE_IMPORTS.map((p) => p.replace('./styles/', ''));
  expect(imported[0]).toBe('tokens.css');
  expect(new Set(imported).size).toBe(imported.length);
  expect([...imported].sort()).toEqual([...files].sort());
});

test('every stylesheet file balances its braces on its own', () => {
  for (const p of STYLE_IMPORTS) {
    const f = p.replace('./styles/', '');
    const { unclosed, stray } = cssDepth(read(f));
    expect({ f, unclosed, stray }).toEqual({ f, unclosed: 0, stray: 0 });
  }
});

test("tokens.css defines look A's tokens on :root", () => {
  const t = read('tokens.css');
  for (const name of ['--c-text', '--c-panel', '--c-accent', '--c-warn', '--c-chip', '--c-paper', '--c-ink', '--font-serif',
    '--font-ui', '--s-1', '--r-1', '--touch-use', '--touch-small', '--z-hud', '--z-fps', '--z-rotate']) {
    expect(t, name).toContain(`${name}:`);
  }
});
