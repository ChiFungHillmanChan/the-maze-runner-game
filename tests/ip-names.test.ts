import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// Spec §2's anti-goal: nothing of the Maze Runner books or films in the game. Every file under src is scanned, the
// written conversations (src/people/lines) among them.

function allFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...allFiles(p));
    else out.push(p);
  }
  return out;
}

/** The names, places, slang and job titles, and the books' and films' cast: whole words, in any case. */
const WORDS = new RegExp(
  '\\b(' + [
    'glade', 'gladers?', 'grievers?', 'wicked', 'wckd', 'greenie', 'greenbean', 'shuck(face)?', 'klunk', 'slinthead',
    'shanks?', 'med-?jacks?', 'homestead', 'keepers?', 'cranks?', 'bloodhouse', 'sloppers?', 'baggers?', 'track-?hoes?',
    'beetle ?blades?', 'thomas', 'minho', 'newt', 'alby', 'gally', 'chuck', 'teresa', 'frypan', 'winston', 'zart', 'ben',
    'clint', 'jeff', 'brenda', 'jorge', 'aris', 'janson', 'harriet', 'sonya', 'siggy', 'paige',
  ].join('|') + ')\\b',
  'i',
);
/** Its places and its event, as written there: case-sensitive phrases. */
const PHRASES = /the Box|the Changing|Map Room|the Scorch/;

test('no franchise names in src', () => {
  // The patterns catch what they name, and leave ordinary words that merely start the same alone.
  for (const hit of ['the Glade', 'a Med-jack', 'medjacks', 'Keepers', 'track-hoe', 'beetle blade', 'Chuck']) expect(hit).toMatch(WORDS);
  for (const miss of ['bench', 'chucked', 'keeping', 'cranky', 'shanty', 'arise']) expect(miss).not.toMatch(WORDS);
  for (const hit of ['up in the Box', 'the Changing', 'the Map Room', 'out in the Scorch']) expect(hit).toMatch(PHRASES);
  expect('the box of seeds').not.toMatch(PHRASES);

  const files = allFiles('src');
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    expect(text, f).not.toMatch(WORDS);
    expect(text, f).not.toMatch(PHRASES);
  }
});

test('the dialogue files are in the scan', () => {
  const files = allFiles('src');
  const dir = join('src', 'people', 'lines');
  const lines = readdirSync(dir).filter((n) => n.endsWith('.ts'));
  expect(lines).toEqual(expect.arrayContaining([
    'index.ts', 'rook.ts', 'sol.ts', 'ivo.ts', 'cass.ts', 'oren.ts', 'dace.ts', 'lio.ts', 'wren.ts', 'tove.ts', 'arlo.ts',
  ]));
  for (const n of lines) expect(files, n).toContain(join(dir, n));
});
