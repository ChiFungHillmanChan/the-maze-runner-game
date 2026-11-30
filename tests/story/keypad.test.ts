import { expect, test } from 'vitest';
import { boxPassword, knownPassword } from '../../src/story/box';
import { KEY_PROMPT, KEY_VERB, SELF_TALK, SHUT_TOAST, keyResult } from '../../src/story/keypad';

// What a keyed code means (stage 7, spec 8): the password the base knows is wrong, and only the true one is right.

test('the words', () => {
  expect(KEY_PROMPT).toBe('Key a password into the box');
  expect(KEY_VERB).toBe('Key');
  expect(SHUT_TOAST).toBe('The box stays shut.');
  expect(SELF_TALK).toBe("Wait, why isn't the password right? It should be.");
});

test('for Sam: SLICO is right, SMICO is known, and anything else is wrong, in any case and with spaces round it', () => {
  for (const code of ['SLICO', ' slico ', 'sLiCo']) expect(keyResult(code, 'Sam'), code).toBe('right');
  for (const code of ['SMICO', 'smico', ' Smico']) expect(keyResult(code, 'Sam'), code).toBe('known');
  for (const code of ['ABCDE', 'SLIC', '', 'SLICOO', 'ALICO', 'AMICO']) expect(keyResult(code, 'Sam'), code).toBe('wrong');
});

test('with no name yet your letter is A', () => {
  expect(keyResult('ALICO', null)).toBe('right');
  expect(keyResult('AMICO', null)).toBe('known');
  expect(keyResult('SLICO', null)).toBe('wrong');
});

test('for any name, the known password is known and never right, and the true one is right', () => {
  for (const name of ['Sam', 'wren', '  9lives', 'Mara', 'Lena', null]) {
    expect(keyResult(knownPassword(name), name), String(name)).toBe('known');
    expect(keyResult(boxPassword(name), name), String(name)).toBe('right');
    expect(knownPassword(name)).not.toBe(boxPassword(name));
  }
});
