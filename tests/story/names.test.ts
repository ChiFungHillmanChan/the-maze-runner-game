import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { cleanName, NAME_PATTERN, withName } from '../../src/story/names';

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

test('withName says newcomer before a name', () => {
  expect(withName('Welcome, {name}.', null)).toBe('Welcome, newcomer.');
  expect(withName('Welcome, {name}.', 'Ash')).toBe('Welcome, Ash.');
  expect(withName('{name}, {name}!', 'Ash')).toBe('Ash, Ash!');
  expect(withName('No slot here.', 'Ash')).toBe('No slot here.');
});
