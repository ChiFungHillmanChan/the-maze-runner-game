import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseAst } from 'vite';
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

/**
 * In a catalog's translations a whole word is whole in Latin letters ("Rüben" holds no "ben", which the ASCII \\b would
 * split at the ü), while a name written flush against Chinese, Japanese, Korean or Thai ("Thomasは", "Newt說") is still a
 * word of its own; and a common word of the language that is spelled like a cast name is the language's own: Turkish
 * "ben" is "I".
 */
const LETTER = '[\\p{Script=Latin}\\p{N}_]';
const CATALOG_WORDS = new RegExp(`(?<!${LETTER})${WORDS.source.slice(2, -2)}(?!${LETTER})`, 'iu');
const OWN_WORDS: Readonly<Record<string, RegExp>> = { 'tr.json': new RegExp(`(?<!${LETTER})ben(?!${LETTER})`, 'giu') };
const CATALOG = /src[\\/]i18n[\\/]catalog[\\/]([^\\/]+\.json)$/;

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
  // In a translation: the names still caught, a word with a non-ASCII letter whole, and Turkish "ben" (I) its own.
  for (const hit of ['die Lichtung, Glade', 'Ben kam', 'Минхо и Newt', 'Thomas’ın', 'Thomasは', 'Newt說', 'Glade에서', 'ข้ามGladeไป']) {
    expect(hit, hit).toMatch(CATALOG_WORDS);
  }
  for (const miss of ['Rüben', 'Bohnenbeet', 'Ebene']) expect(miss, miss).not.toMatch(CATALOG_WORDS);
  expect('Ben Arlo. Neden ben?'.replace(OWN_WORDS['tr.json']!, '')).not.toMatch(CATALOG_WORDS);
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
    const cat = CATALOG.exec(f)?.[1];
    if (cat !== undefined) {
      const own = OWN_WORDS[cat];
      expect(own ? text.replace(own, '') : text, f).not.toMatch(CATALOG_WORDS);
    } else expect(text, f).not.toMatch(WORDS);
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
  // One file for each of the cast, the first talks of those brought home, and the index.
  expect(lines.sort()).toEqual(['index.ts', 'home.ts', ...CAST.map((d) => `${d.id}.ts`)].sort());
  for (const n of lines) expect(files, n).toContain(join(dir, n));
});

/** What the player read before the redesign: the old jobs, the old way in, the old rules and the old name. */
const RETIRED = /(?<![-./_\w$])(runners?|cages?|shiftwall)(?![-/_\w]|\.\w)|three rules/i;

interface AstNode { type: string; [key: string]: unknown }
const isNode = (v: unknown): v is AstNode => typeof v === 'object' && v !== null && typeof (v as AstNode).type === 'string';

/** Each string a .ts file shows a reader: literals and template text with a space or a leading capital, outside console calls. */
function playerText(file: string): string[] {
  const source = file.endsWith('.ts') && existsSync(file) ? readFileSync(file, 'utf8') : file;
  const out: string[] = [];
  const walk = (n: AstNode): void => {
    if (n.type === 'CallExpression') {
      const callee = n.callee as AstNode;
      const obj = callee.type === 'MemberExpression' ? (callee.object as AstNode) : null;
      if (obj?.type === 'Identifier' && obj.name === 'console') return;
    }
    if (n.type === 'Literal' && typeof n.value === 'string') out.push(n.value);
    else if (n.type === 'TemplateLiteral') {
      out.push((n.quasis as { value: { cooked: string | null } }[]).map((q) => q.value.cooked ?? '').join(' '));
    }
    for (const v of Object.values(n)) {
      if (Array.isArray(v)) for (const c of v) { if (isNode(c)) walk(c); }
      else if (isNode(v)) walk(v);
    }
  };
  walk(parseAst(source, { lang: 'ts' }) as unknown as AstNode);
  return out.filter((t) => /\s/.test(t) || /^[A-Z]/.test(t));
}

test('the retired words: the old jobs, the old way in, the old rules and the old name, and not ids or the new words', () => {
  for (const hit of ['Lead runner', 'Runners today', 'The cage came up', "Old runners' hole", "Then you're a runner.", 'Shiftwall', 'hear the three rules']) {
    expect(hit, hit).toMatch(RETIRED);
  }
  for (const miss of ['runner.passedOn', 'people/runner', 'shiftwall.save.v2.slot1', 'runnerTest', 'cageLift', 'the wayfinder trial']) {
    expect(miss, miss).not.toMatch(RETIRED);
  }
});

test('playerText takes the strings a reader sees, and leaves ids and console calls', () => {
  const got = playerText("const a = 'Lead runner'; const b = 'cageLift'; console.warn('[shiftwall] the cage'); const c = `Hi ${x} there`;");
  expect(got).toHaveLength(2);
  expect(got[0]).toBe('Lead runner');
  expect(got[1].startsWith('Hi')).toBe(true);
  expect(got[1].endsWith('there')).toBe(true);
});

test("the player never reads 'runner', 'cage', 'three rules' or the old name", () => {
  const files = allFiles('src').filter((f) => f.endsWith('.ts') && !f.startsWith(join('src', 'dev')));
  expect(files.length).toBeGreaterThan(0);
  const hits: string[] = [];
  for (const f of files) for (const t of playerText(f)) if (RETIRED.test(t)) hits.push(`${f}: ${t}`);
  // The pages a player or a reader meets; the README's non-affiliation line names the books, and its line on the old
  // name says once what the game was called, so both are left out.
  const DISCLAIMER = /^.*not affiliated with, or endorsed by, the \*Maze Runner\* books or films\..*$/m;
  const WAS_CALLED = /^The game was first called Shiftwall\..*$/m;
  for (const f of ['README.md', 'index.html', join('public', 'manifest.webmanifest')]) {
    const text = readFileSync(f, 'utf8').replace(DISCLAIMER, '').replace(WAS_CALLED, '');
    for (const line of text.split('\n')) if (RETIRED.test(line)) hits.push(`${f}: ${line.trim()}`);
  }
  expect(hits).toEqual([]);
});

test("the old name is on no page a reader opens: the credits, every page's title, and the dev pages' own headings (SP-10)", () => {
  const OLD = /(?<![-./_\w$[])shiftwall(?![-/_\w\]]|\.\w)/i;
  const pages = ['CREDITS.md', ...readdirSync('.').filter((n) => n.endsWith('.html')).sort()];
  expect(pages).toEqual(['CREDITS.md', 'baselook.html', 'index.html', 'lineup.html', 'mazelook.html', 'musicgallery.html', 'uigallery.html']);
  const hits: string[] = [];
  for (const f of pages) for (const line of readFileSync(f, 'utf8').split('\n')) if (OLD.test(line)) hits.push(`${f}: ${line.trim()}`);
  // The dev pages build their headings in code. A console call's [shiftwall] tag is on no page, and playerText leaves it out.
  const dev = allFiles(join('src', 'dev')).filter((f) => f.endsWith('.ts'));
  expect(dev.length).toBeGreaterThan(0);
  for (const f of dev) for (const t of playerText(f)) if (OLD.test(t)) hits.push(`${f}: ${t}`);
  expect(hits).toEqual([]);
  for (const f of pages.slice(1)) expect(readFileSync(f, 'utf8'), f).toMatch(/<title>UNSUPERVISED(?: · [^<]+)?<\/title>/);
});

// The game's name is UNSUPERVISED (2026-12-04; The Maze of Forgotten Names before that). It was Shiftwall first, and the player meets the old word nowhere:
// not in a string the game shows, not in the README or the credits, not on a page's tab.

/** The old name as a word a reader would meet: not inside an id, a key, a file name or a console call's [tag]. */
const OLD_NAME = /(?<![-./_\w$[])shiftwall(?![-/_\w\]]|\.\w)/i;

test('the old name is caught as a word, and left alone in ids, keys, file names and console tags', () => {
  for (const hit of ['Shiftwall', 'SHIFTWALL', "Shiftwall didn't start properly last time.", 'a Shiftwall save', '<title>Shiftwall · lineup</title>']) expect(hit, hit).toMatch(OLD_NAME);
  for (const miss of ['shiftwall.save.v2.slot1', 'shiftwall-save', 'shiftwall-slot2-day14.json', '[shiftwall] kit: 29 steps', 'pickShiftWalls', './shiftWalls']) {
    expect(miss, miss).not.toMatch(OLD_NAME);
  }
});

test('the player never reads the old name: no string the game or a dev page shows, and no page a reader opens', () => {
  const hits: string[] = [];
  const files = allFiles('src').filter((f) => f.endsWith('.ts'));
  expect(files.length).toBeGreaterThan(100);
  for (const f of files) for (const t of playerText(f)) if (OLD_NAME.test(t)) hits.push(`${f}: ${t}`);
  // The README says once what the game was called, where it explains the keys that still carry the word.
  const WAS_CALLED = /^The game was first called Shiftwall\..*$/m;
  const pages = ['README.md', 'CREDITS.md', join('public', 'manifest.webmanifest'), ...readdirSync('.').filter((n) => n.endsWith('.html')).sort()];
  expect(pages.slice(3)).toEqual(['baselook.html', 'index.html', 'lineup.html', 'mazelook.html', 'musicgallery.html', 'uigallery.html']);
  for (const f of pages) {
    const text = readFileSync(f, 'utf8');
    if (f === 'README.md') expect(text).toMatch(WAS_CALLED);
    for (const line of text.replace(WAS_CALLED, '').split('\n')) if (OLD_NAME.test(line)) hits.push(`${f}: ${line.trim()}`);
  }
  expect(hits).toEqual([]);
  // Every page's tab carries the name, and the README and the manifest open with it.
  for (const f of pages.slice(3)) expect(readFileSync(f, 'utf8'), f).toMatch(/<title>UNSUPERVISED(?: · [^<]+)?<\/title>/);
  expect(readFileSync('README.md', 'utf8')).toMatch(/^# UNSUPERVISED\n/);
  expect(JSON.parse(readFileSync(join('public', 'manifest.webmanifest'), 'utf8'))).toMatchObject({ name: 'UNSUPERVISED', short_name: 'UNSUPERVISED' });
});
