import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { LANGS, setCatalog, tr, useLang } from '../../src/core/i18n';
import { buildLayout, planThrough } from '../../src/core/layout';
import { lockLabels } from '../../src/core/schedule';
import { createWorld } from '../../src/core/world';

/**
 * The words code fills into a page's hint and a lock's name (north-east of, every second night, second from the west)
 * are each language's own, in the form its sentence needs: none is left in English inside a translated line.
 */
const ENGLISH = /\b(north|south|east|west|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|every|from the|right by)\b/;

const catalog = (l: string): Record<string, string> =>
  JSON.parse(readFileSync(join('src', 'i18n', 'catalog', `${l}.json`), 'utf8'));

/** Every page hint of seeds 1..12, and every lock name of whole-maze sets, where alike names are told apart and counted. */
const lines = (() => {
  const out = new Set<string>();
  for (let seed = 1; seed <= 12; seed++) {
    for (const p of createWorld(seed).pages) out.add(p.hint);
    const W = buildLayout(seed);
    planThrough(W, 4);
    const edges = W.passages.map((p) => p.edge);
    for (const name of lockLabels(W, edges).values()) out.add(name);
  }
  return [...out];
})();

afterAll(() => useLang('en'));

test('the lines carry the words this test is about', () => {
  const all = lines.join('\n');
  for (const w of ['north', 'every', 'from the west', 'second']) expect(all).toContain(w);
  expect(all).toMatch(/\b(north|south|east|west)(-(east|west))? of\b/);
});

for (const l of LANGS.filter((x) => x !== 'en')) {
  test(`${l}: page hints and lock names keep no English compass or count word`, () => {
    setCatalog(l, catalog(l));
    useLang(l);
    for (const en of lines) {
      const out = tr(en);
      expect(out, en).not.toBe(en);
      expect(out, `${en}\n→ ${out}`).not.toMatch(ENGLISH);
      // A counted name is read whole: its count never lands inside the landmark's quoted name („Statue, der zweite…“).
      expect(out, `${en}\n→ ${out}`).not.toMatch(/„[^“”]*,|«[^»]*,/);
    }
  });
}
