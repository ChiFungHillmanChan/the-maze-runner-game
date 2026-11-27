import { expect, test } from 'vitest';
import { floatOffRequested } from '../../src/dev/float';

test('floatOffRequested: only ?float=0 asks for a device without half-float targets', () => {
  expect(floatOffRequested('?float=0')).toBe(true);
  expect(floatOffRequested('?bench=1&float=0')).toBe(true);
  expect(floatOffRequested('')).toBe(false);
  expect(floatOffRequested('?float=1')).toBe(false);
  expect(floatOffRequested('?float=')).toBe(false);
  expect(floatOffRequested('?float=00')).toBe(false);
  expect(floatOffRequested('?floaty=0')).toBe(false);
});
