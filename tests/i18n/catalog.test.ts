import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
// @ts-expect-error: a plain .mjs script, no types
import { extra, extract, marks, notText } from '../../scripts/i18n-extract.mjs';
import { LANGS } from '../../src/core/i18n';
import { planLine } from '../../src/story/typer';

// The catalogs hold every player-facing string of src (scripts/i18n-extract.mjs's inventory) in every language,
// and nothing else: a string added to the game without a translation fails here, and so does a translation left behind
// when its English changed. Each translation keeps its English's slots, and a dev line's backspacing never takes back
// more than was typed.

type Entry = { key: string; file: string; line: number };
const inventory = extract() as Entry[];
const catalog = (lang: string): Record<string, string> => JSON.parse(readFileSync(join('src', 'i18n', 'catalog', `${lang}.json`), 'utf8'));
/** The slots code fills (not the typed captions' pauses and deletions). */
const slots = (s: string): string[] => (marks(s) as string[]).filter((m) => m !== '{p}' && m !== '{p2}');
const where = (e: Entry): string => `${e.file}:${e.line} ${JSON.stringify(e.key).slice(0, 100)}`;

test('the inventory is the game\'s text: thousands of strings, the dialogue and the dev\'s lines among them', () => {
  expect(inventory.length).toBeGreaterThan(3000);
  expect(inventory.some((e) => e.file.startsWith('src/people/lines/'))).toBe(true);
  expect(inventory.some((e) => e.file.startsWith('src/story/script/'))).toBe(true);
  expect(inventory.some((e) => e.file.startsWith('src/dev/'))).toBe(false);
  const keys = inventory.map((e) => e.key);
  expect(new Set(keys).size).toBe(keys.length);
  // Nothing the not-text list names is in it.
  for (const k of notText() as Set<string>) expect(keys, k).not.toContain(k);
});

for (const lang of LANGS.filter((l) => l !== 'en')) {
  test(`${lang}: every string has a translation, and none is left over`, () => {
    const cat = catalog(lang);
    const missing = inventory.filter((e) => !Object.hasOwn(cat, e.key)).map(where);
    expect(missing.slice(0, 40), `${missing.length} missing`).toEqual([]);
    const keys = new Set(inventory.map((e) => e.key));
    const stale = Object.keys(cat).filter((k) => !keys.has(k));
    expect(stale.slice(0, 40), `${stale.length} stale`).toEqual([]);
  });

  test(`${lang}: each translation is there, keeps its slots, and types out cleanly`, () => {
    const cat = catalog(lang);
    const bad: string[] = [];
    for (const e of inventory) {
      const t = cat[e.key];
      if (t === undefined) continue;
      if (typeof t !== 'string' || t.trim() === '') {
        bad.push(`empty: ${where(e)}`);
        continue;
      }
      if (slots(t).join() !== slots(e.key).join()) bad.push(`slots ${slots(e.key).join()} → ${slots(t).join()}: ${where(e)}`);
      if (/\{del:\d+\}/.test(e.key) && !/\{del:\d+\}/.test(t)) bad.push(`no {del} edit: ${where(e)}`);
      // Each {del:N} takes back at most what is on show: the plan's text never shrinks below what N leaves.
      let shown = 0;
      for (const part of t.split(/(\{del:\d+\})/)) {
        const m = /^\{del:(\d+)\}$/.exec(part);
        if (m) {
          if (Number(m[1]) > shown) bad.push(`{del:${m[1]}} past ${shown} typed: ${where(e)}`);
          shown = Math.max(0, shown - Number(m[1]));
        } else shown += [...part.replace(/\{p2?\}|\{[A-Za-z0-9]+\}/g, (s) => (s.startsWith('{p') ? '' : 'X'))].length;
      }
      planLine(t); // plans without throwing
    }
    expect(bad.slice(0, 40), `${bad.length} problems`).toEqual([]);
  });
}

/**
 * In a language not written in Latin letters, a phrase of English words left as its own translation is English a
 * player would see. Only these stay as written: an old game's screen text shown as it is, and its titles in Russian.
 */
const KEPT_ENGLISH = new Set(['`MAZE!!` · `Made by mzkid99` · `Thanks for playing!` · `(c) 2009`', 'Jump Bun', 'Night Rally', 'Pocket Pal', 'Last Signal']);
for (const lang of ['zh-Hant', 'zh-Hans', 'ja', 'ko', 'th', 'ru'] as const) {
  test(`${lang}: no English phrase is left as its own translation`, () => {
    const cat = catalog(lang);
    const words = (s: string): number => (s.replace(/\{[^}]*\}/g, '').match(/[A-Za-z]{2,}/g) ?? []).length;
    const copied = inventory.filter((e) => cat[e.key] === e.key && words(e.key) >= 2 && !KEPT_ENGLISH.has(e.key)).map(where);
    expect(copied.slice(0, 40), `${copied.length} left in English`).toEqual([]);
  });
}

test('the not-text list names strings the extractor would otherwise take, each once', () => {
  const list = JSON.parse(readFileSync(join('src', 'i18n', 'not-text.json'), 'utf8')) as string[];
  expect(Array.isArray(list)).toBe(true);
  expect(new Set(list).size).toBe(list.length);
});

test("the title's and pause menu's key reminder, one whole line, is in the extra keys (so it has a translation)", async () => {
  const { menuHint } = await import('../../src/ui/menus');
  const keys: string[] = extra();
  expect(keys).toContain(menuHint(false));
  expect(keys).toContain(menuHint(true));
});
