import { readFileSync, readdirSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';

// Look A's fonts and the dev's mono ship with the game (no font service at play time) and stay small: the whole set is at most 250 KB.

const FONTS = new URL('../../src/ui/fonts/', import.meta.url);
const CSS = readFileSync(new URL('../../src/ui/styles/fonts.css', import.meta.url), 'utf8');

test('font files exist and total at most 250 KB', () => {
  const files = readdirSync(FONTS).filter((f) => f.endsWith('.woff2'));
  expect(files.length).toBe(4);
  const total = files.reduce((n, f) => n + statSync(new URL(f, FONTS)).size, 0);
  expect(total).toBeLessThanOrEqual(250 * 1024);
});

test('every @font-face points at a file that exists and swaps', () => {
  const faces = CSS.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  expect(faces.length).toBe(4);
  for (const f of faces) {
    expect(f).toContain('font-display: swap');
    const url = /url\('\.\.\/fonts\/([^']+)'\)/.exec(f)?.[1];
    expect(url).toBeTruthy();
    expect(statSync(new URL(url!, FONTS)).isFile()).toBe(true);
  }
});

test('a global [hidden] rule wins over any display', () => {
  const css = readFileSync(new URL('../../src/ui/styles/00-hidden.css', import.meta.url), 'utf8');
  expect(css).toMatch(/^\[hidden\] \{\n {2}display: none !important;\n\}/m);
});
