import { readFileSync, readdirSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';

// Look A's fonts and the dev's mono ship with the game (no font service at play time) and stay small: the Latin set,
// which every player loads, is at most 250 KB. The Latin Extended and Cyrillic subsets (Polish, Turkish, Russian…) are
// fetched only when a page shows one of their letters: their unicode-range holds no ASCII, so English never loads them.

const FONTS = new URL('../../src/ui/fonts/', import.meta.url);
const CSS = readFileSync(new URL('../../src/ui/styles/fonts.css', import.meta.url), 'utf8');

test('the Latin font files exist and total at most 250 KB; each other subset is small', () => {
  const files = readdirSync(FONTS).filter((f) => f.endsWith('.woff2'));
  const latin = files.filter((f) => f.endsWith('-latin.woff2'));
  expect(latin.length).toBe(4);
  const total = latin.reduce((n, f) => n + statSync(new URL(f, FONTS)).size, 0);
  expect(total).toBeLessThanOrEqual(250 * 1024);
  for (const f of files.filter((f) => !latin.includes(f))) {
    expect(f).toMatch(/-(latin-ext|cyrillic)\.woff2$/);
    expect(statSync(new URL(f, FONTS)).size, f).toBeLessThanOrEqual(120 * 1024);
  }
});

test('every @font-face points at a file that exists and swaps', () => {
  const faces = CSS.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  expect(faces.length).toBe(readdirSync(FONTS).filter((f) => f.endsWith('.woff2')).length);
  for (const f of faces) {
    expect(f).toContain('font-display: swap');
    const url = /url\('\.\.\/fonts\/([^']+)'\)/.exec(f)?.[1];
    expect(url).toBeTruthy();
    expect(statSync(new URL(url!, FONTS)).isFile()).toBe(true);
    if (url!.endsWith('-latin.woff2')) continue;
    // An extra subset starts above ASCII, so English text never fetches it.
    const ranges = /unicode-range: ([^;]+);/.exec(f)![1]!.split(',').map((r) => parseInt(r.trim().slice(2).split('-')[0]!, 16));
    expect(Math.min(...ranges), url).toBeGreaterThan(0x7f);
  }
});

test("a family's faces of one style share their weight range, so the browser joins them by unicode-range", () => {
  // Chrome joins a family's faces into one only where weight, style and stretch match exactly; a Latin Extended face
  // with a wider weight range than the Latin one is a face of its own, and plain English then gets no Figtree at all.
  const faces = (CSS.match(/@font-face\s*\{[^}]*\}/g) ?? []).map((f) => ({
    key: `${/font-family: '([^']+)'/.exec(f)?.[1]} ${/font-style: (\w+)/.exec(f)?.[1]}`,
    weight: /font-weight: ([^;]+);/.exec(f)?.[1],
    stretch: /font-stretch: ([^;]+);/.exec(f)?.[1] ?? 'normal',
  }));
  const seen = new Map<string, string>();
  for (const f of faces) {
    expect(f.weight, f.key).toBeTruthy();
    const both = `${f.weight} / ${f.stretch}`;
    expect(seen.get(f.key) ?? both, f.key).toBe(both);
    seen.set(f.key, both);
  }
  expect(seen.size).toBe(4); // EB Garamond normal and italic, Figtree, JetBrains Mono
});

test('a global [hidden] rule wins over any display', () => {
  const css = readFileSync(new URL('../../src/ui/styles/00-hidden.css', import.meta.url), 'utf8');
  expect(css).toMatch(/^\[hidden\] \{\n {2}display: none !important;\n\}/m);
});
