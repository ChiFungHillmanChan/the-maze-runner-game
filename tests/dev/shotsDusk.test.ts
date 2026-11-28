import { expect, test } from 'vitest';
import { duskRequested } from '../../src/dev/shots';

test('duskRequested: ?dusk=1 only', () => {
  expect(duskRequested('?shots=1&preset=high&dusk=1')).toBe(true);
  expect(duskRequested('?dusk=1&env=held')).toBe(true);
  expect(duskRequested('?shots=1&dusk=0')).toBe(false);
  expect(duskRequested('?shots=1')).toBe(false);
});
