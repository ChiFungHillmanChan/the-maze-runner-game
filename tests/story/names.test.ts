import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CAST } from '../../src/people/cast';
import { cleanName, NAME_PATTERN, NAME_SUGGESTIONS, suggestName, withName } from '../../src/story/names';

test("cleanName keeps 'Ash', \"O'Neil\" and 'Jo-Ann' and refuses '', '1ash' and 17 letters", () => {
  expect(cleanName('Ash')).toBe('Ash');
  expect(cleanName("O'Neil")).toBe("O'Neil");
  expect(cleanName('Jo-Ann')).toBe('Jo-Ann');
  expect(cleanName('')).toBeNull();
  expect(cleanName('   ')).toBeNull();
  expect(cleanName('1ash')).toBeNull();
  expect(cleanName('a'.repeat(CONFIG.NAME.max))).not.toBeNull();
  expect(cleanName('a'.repeat(CONFIG.NAME.max + 1))).toBeNull();
});

test('cleanName trims and collapses spaces', () => {
  expect(cleanName('  Mary   Jane ')).toBe('Mary Jane');
  expect(NAME_PATTERN.test('Ash')).toBe(true);
});

test("cleanName turns a curly apostrophe into a straight one, and still refuses letters outside ASCII", () => {
  expect(cleanName('O\u2019Neil')).toBe("O'Neil");
  expect(cleanName('O\u2018Neil')).toBe("O'Neil");
  expect(cleanName('Zo\u00eb')).toBeNull();
});

test('withName says newcomer before a name', () => {
  expect(withName('Welcome, {name}.', null)).toBe('Welcome, newcomer.');
  expect(withName('Welcome, {name}.', 'Ash')).toBe('Welcome, Ash.');
  expect(withName('{name}, {name}!', 'Ash')).toBe('Ash, Ash!');
  expect(withName('No slot here.', 'Ash')).toBe('No slot here.');
});

test('NAME_PATTERN is built from CONFIG.NAME.max, so the pattern and cleanName agree at the edge', () => {
  expect(NAME_PATTERN.test('a'.repeat(CONFIG.NAME.max))).toBe(true);
  expect(NAME_PATTERN.test('a'.repeat(CONFIG.NAME.max + 1))).toBe(false);
  expect(NAME_PATTERN.test('')).toBe(false);
});

/** The books' and films' names that ip-names refuses, as that test spells them (a copy of its cast list). */
const REFUSED = /\b(thomas|minho|newt|alby|gally|chuck|teresa|frypan|winston|zart|ben|clint|jeff|brenda|jorge|aris|janson|harriet|sonya|siggy|paige)\b/i;

test('there are 24 suggestions, all different, and no suggestion is a cast name or a name ip-names refuses', () => {
  expect(NAME_SUGGESTIONS).toHaveLength(24);
  expect(new Set(NAME_SUGGESTIONS.map((n) => n.toLowerCase())).size).toBe(24);
  const cast = new Set(CAST.map((d) => d.name.toLowerCase()));
  for (const n of NAME_SUGGESTIONS) {
    expect(cleanName(n), n).toBe(n);
    expect(cast.has(n.toLowerCase()), `${n} is in the cast`).toBe(false);
    expect(n, n).not.toMatch(REFUSED);
  }
});

test('suggestName is the same for a seed, always one of the list, and the seeds spread over it', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 200; seed++) {
    const n = suggestName(seed);
    expect(NAME_SUGGESTIONS).toContain(n);
    expect(suggestName(seed)).toBe(n);
    seen.add(n);
  }
  expect(seen.size).toBeGreaterThan(12);
});
