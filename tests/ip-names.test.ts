import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { CAST } from '../src/people/cast';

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
    'glade', 'gladers?', 'grievers?', 'wicked', 'wckd', 'greenies?', 'greenbean', 'shuck(face|ing|ed)?', 'klunks?',
    'slintheads?', 'shanks?', 'med[- ]?jacks?', 'homestead', 'keepers?', 'cranks?', 'bloodhouse', 'sloppers?', 'baggers?',
    'track[- ]?hoes?', 'beetle[- ]?blades?', 'thomas', 'minho', 'newt', 'alby', 'gally', 'chuck', 'teresa', 'frypan',
    'winston', 'zart', 'ben',
    'clint', 'jeff', 'brenda', 'jorge', 'aris', 'janson', 'harriet', 'sonya', 'siggy', 'paige',
  ].join('|') + ')\\b',
  'i',
);
/** Its places and its event, as written there: case-sensitive phrases, at the start of a sentence too (ruling P2-R36). */
const PHRASES = /\b[Tt]he (Box|Changing|Scorch)|\bMap [Rr]oom/;

test('no franchise names in src', () => {
  // The patterns catch what they name, and leave ordinary words that merely start the same alone.
  for (const hit of [
    'the Glade', 'a Med-jack', 'medjacks', 'Keepers', 'track-hoe', 'beetle blade', 'Chuck',
    // Ruling P2-R36: plurals, verb forms, and the hyphen or space spellings.
    'greenies', 'klunks', 'slintheads', 'shucking', 'shucked', 'beetle-blade', 'med jack', 'track hoe',
  ]) expect(hit, hit).toMatch(WORDS);
  for (const miss of ['bench', 'chucked', 'keeping', 'cranky', 'shanty', 'arise', 'greenery', 'tracking', 'medical']) expect(miss, miss).not.toMatch(WORDS);
  for (const hit of [
    'up in the Box', 'the Changing', 'the Map Room', 'out in the Scorch',
    'The Box', 'The Changing', 'The Scorch', 'Map room', // a sentence's first word, or a lower-case room
  ]) expect(hit, hit).toMatch(PHRASES);
  for (const miss of ['the box of seeds', 'The boxes are stacked.', 'the changing light', 'a scorched pot', 'mapping the room', 'theBox']) {
    expect(miss, miss).not.toMatch(PHRASES);
  }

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
  // One file for each of the eighteen, and the index.
  expect(lines.sort()).toEqual(['index.ts', ...CAST.map((d) => `${d.id}.ts`)].sort());
  for (const n of lines) expect(files, n).toContain(join(dir, n));
});
