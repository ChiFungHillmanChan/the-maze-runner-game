import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { GREY_WORLDS } from '../../src/story/grey';
import { CLIMB_UI } from '../../src/story/script/s18';
import { GREY_TEXT } from '../../src/story/script/s5grey';

const SCRIPT = readFileSync('docs/superpowers/specs/2026-12-01-beta-build-script.md', 'utf8');

test('S5.2: each world\'s label is its row, added by grey, name and last-modified line exactly', () => {
  for (const w of GREY_WORLDS) {
    const t = GREY_TEXT[w.id];
    const m = SCRIPT.match(new RegExp(`^\\| ${w.text.replace('.', '\\.')} \\| (.+) \\|$`, 'm'));
    expect(m, w.text).not.toBeNull();
    expect(m![1]).toBe(`\`${t.name}\` · \`${t.modified}\` (the label over its world in the grey zone; added by grey)`);
    expect(t.modified).toBe(`last modified ${w.year}`);
  }
});

test('the names are the spec\'s (§10.1), and MAZE!! is the first game\'s credits\' own', () => {
  expect(Object.values(GREY_TEXT).map((t) => t.name)).toEqual(['Jump Bun', 'Night Rally', 'Pocket Pal', 'Last Signal', 'untitled_project_5', 'MAZE!!']);
  expect(SCRIPT).toContain('| first.credits | `MAZE!!` · `Made by mzkid99`');
});

test('Sit is S18\'s climb.sit', () => {
  expect(CLIMB_UI.sit).toEqual({ prompt: 'Sit', verb: 'Sit' });
});
