import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { CAST } from '../src/people/cast';

// Spec §2's anti-goal: nothing of the Maze Runner books or films in the game. Every file under src is scanned, the
// written conversations (src/people/lines) among them, and so are the pages a player or a reader meets: the README,
// index.html, lineup.html and CREDITS.md.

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
    'slintheads?', 'slicers?', 'bricknicks?', 'shanks?', 'med[- ]?jacks?', 'homestead', 'keepers?', 'cranks?', 'bloodhouse', 'sloppers?', 'baggers?',
    'track[- ]?hoes?', 'beetle[- ]?blades?', 'thomas', 'minho', 'newt', 'alby', 'gally', 'chuck', 'teresa', 'frypan',
    'winston', 'zart', 'ben',
    'clint', 'jeff', 'brenda', 'jorge', 'aris', 'janson', 'harriet', 'sonya', 'siggy', 'paige',
  ].join('|') + ')\\b',
  'i',
);
/** Its places and its event, as written there: case-sensitive phrases, at the start of a sentence too (ruling P2-R36). */
const PHRASES = /\b[Tt]he (Box|Changing|Scorch|Gathering|Slammer|Deadheads|Creators)|\bMap [Rr]oom|\bGood that\b|\bslim it\b/;

/** The binary files in src (the recorded music, the baked kit, the fonts, the title's reel and stills): not text, so random bytes could spell a word. Their credits are in CREDITS.md, scanned below. */
const BINARY = /\.(m4a|bin|woff2|mp4|webp)$/;

test('no franchise names in src', () => {
  // The patterns catch what they name, and leave ordinary words that merely start the same alone.
  for (const hit of [
    'the Glade', 'a Med-jack', 'medjacks', 'Keepers', 'track-hoe', 'beetle blade', 'Chuck',
    // Ruling P2-R36: plurals, verb forms, and the hyphen or space spellings.
    'greenies', 'klunks', 'slintheads', 'shucking', 'shucked', 'beetle-blade', 'med jack', 'track hoe',
    'slicer', 'Slicers', 'a bricknick', 'bricknicks',
  ]) expect(hit, hit).toMatch(WORDS);
  // Every name and word the plan's list names (Task 36), so a pattern lost from the scan is noticed.
  for (const hit of [
    'Alby', 'Chuck', 'Frypan', 'Winston', 'Zart', 'Jeff', 'Clint', 'Brenda', 'Jorge', 'Aris', 'Harriet', 'Sonya', 'Siggy', 'Janson',
    'greenie', 'Greenbean', 'med-jack', 'keepers', 'Homestead', 'shank', 'Slinthead',
  ]) expect(hit, hit).toMatch(WORDS);
  for (const miss of ['bench', 'chucked', 'keeping', 'cranky', 'shanty', 'arise', 'greenery', 'tracking', 'medical', 'sliced', 'slicing', 'bricks']) expect(miss, miss).not.toMatch(WORDS);
  for (const hit of [
    'up in the Box', 'the Changing', 'the Map Room', 'out in the Scorch',
    'The Box', 'The Changing', 'The Scorch', 'Map room', // a sentence's first word, or a lower-case room
    'the Gathering', 'The Gathering', 'the Slammer', 'the Deadheads', 'the Creators', 'Good that', 'slim it',
  ]) expect(hit, hit).toMatch(PHRASES);
  for (const miss of [
    'the box of seeds', 'The boxes are stacked.', 'the changing light', 'a scorched pot', 'mapping the room', 'theBox',
    // Ordinary words stay legal: the task panel says "Gathering herbs".
    'Gathering herbs', 'a gathering of friends', 'the gatherings', 'the creators of the game', 'good that you came', 'slimmed it down',
    // Ruling P4-PF13: `Good that` and `slim it` stay case-sensitive. Made case-insensitive they would flag the ordinary
    // lines "good that you came" and "Slim it down" (a person asked to cut something short); as written, the capitalised
    // "Slim it down" and the lower-case "good that you came" pass, and the franchise's own spellings are still caught.
    'Slim it down',
  ]) {
    expect(miss, miss).not.toMatch(PHRASES);
  }

  const files = allFiles('src');
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) {
    if (BINARY.test(f)) continue;
    const text = readFileSync(f, 'utf8');
    expect(text, f).not.toMatch(WORDS);
    expect(text, f).not.toMatch(PHRASES);
  }
});

test('no franchise names in the README, CREDITS or the pages', () => {
  // The README keeps its one non-affiliation line (ruling P2-R39); it is a disclaimer, not franchise content.
  const DISCLAIMER = /^.*not affiliated with, or endorsed by, the \*Maze Runner\* books or films\..*$/m;
  const FRANCHISE = /maze[- ]?runner/i;
  expect(DISCLAIMER.test('It is not affiliated with, or endorsed by, the *Maze Runner* books or films.')).toBe(true);
  expect(FRANCHISE.test('A game like the Maze Runner')).toBe(true);
  const pages = ['README.md', 'CREDITS.md', 'index.html', 'lineup.html'].filter((f) => existsSync(f));
  expect(pages).toContain('README.md');
  expect(pages).toContain('CREDITS.md');
  for (const f of pages) {
    const text = readFileSync(f, 'utf8').replace(DISCLAIMER, '');
    expect(text, f).not.toMatch(WORDS);
    expect(text, f).not.toMatch(PHRASES);
    expect(text, f).not.toMatch(FRANCHISE);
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
