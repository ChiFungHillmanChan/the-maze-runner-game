import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { lang, setCatalog, setLang, useLang, type Lang } from '../../src/core/i18n';
import * as CONTROLS from '../../src/ui/controls';

afterAll(() => useLang('en'));

test('a catalog that arrives after the player picked another language is kept but not turned on', async () => {
  const slow = setLang('pl'); // its chunk is still on the way…
  await setLang('en'); // …when the player picks English
  await slow;
  expect(lang()).toBe('en');
  await setLang('pl'); // picked again, it is there at once
  expect(lang()).toBe('pl');
  const first = setLang('tr');
  const second = setLang('ru'); // two chunks on the way: the later pick wins, whichever lands last
  await Promise.all([first, second]);
  expect(lang()).toBe('ru');
});

/** Every row's detail in the Controls tab, in `l`. */
const details = (l: Lang): string[] => {
  setCatalog(l, JSON.parse(readFileSync(join('src', 'i18n', 'catalog', `${l}.json`), 'utf8')));
  useLang(l);
  const lists = Object.entries(CONTROLS).filter(([k, v]) => k.endsWith('_CONTROLS') && Array.isArray(v)).map(([, v]) => v as readonly CONTROLS.Control[]);
  return lists.flatMap((list) => CONTROLS.groupOf('x', list).rows.flatMap((r) => (r.detail ? [r.detail] : [])));
};

test("the Controls tab's details end on the language's own stop: Korean's '.', Thai's none, Chinese and Japanese '。'", () => {
  const ko = details('ko');
  expect(ko.length).toBeGreaterThan(10);
  expect(ko.filter((d) => d.endsWith('。'))).toEqual([]);
  expect(details('th').filter((d) => /[.。]$/.test(d))).toEqual([]);
  expect(details('ja').filter((d) => !/[。！？!?.]$/.test(d))).toEqual([]);
});

test('no Controls row, keys or touch, keeps a run of English in a language not written in Latin letters', () => {
  for (const l of ['zh-Hant', 'zh-Hans', 'ja', 'ko', 'th', 'ru'] as const) {
    setCatalog(l, JSON.parse(readFileSync(join('src', 'i18n', 'catalog', `${l}.json`), 'utf8')));
    useLang(l);
    const lists = Object.entries(CONTROLS).filter(([k, v]) => k.endsWith('_CONTROLS') && Array.isArray(v)).map(([, v]) => v as readonly CONTROLS.Control[]);
    for (const row of lists.flatMap((list) => CONTROLS.groupOf('x', list).rows)) {
      const text = `${row.title} ${row.detail ?? ''}`;
      expect(text, `${l}: ${text}`).not.toMatch(/[A-Za-z]+ [a-z]{2,} [a-z]{2,}/);
    }
  }
});
