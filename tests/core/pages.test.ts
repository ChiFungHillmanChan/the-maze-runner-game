import { expect, test } from 'vitest';
import { createWorld } from '../../src/core/world';

const hints = createWorld(7).pages.map((p) => p.hint);

test('page 4 says the first vault opens every night once the gates fail', () => {
  expect(hints[3]).toContain('After the seventh night, when the gates fail, it opens every night.');
  expect(hints[3]).toContain('nights 2, 4 and 6');
});

test('page 5 says the second vault opens every night once the gates fail, not "not a night more"', () => {
  expect(hints[4]).toContain(', then every night once the gates have failed.');
  expect(hints[4]).not.toContain('not a night more');
  expect(hints[4]).toContain('nights 3, 5 and 6');
});
