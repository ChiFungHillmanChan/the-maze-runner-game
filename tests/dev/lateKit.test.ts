import { expect, test } from 'vitest';
import { LATE_KIT_MS, lateKitMs } from '../../src/dev/lateKit';

test('?latekit holds the people\'s kit back: ?latekit=<ms> that long, ?latekit alone LATE_KIT_MS; without it, or not a time, no hold (jtidy)', () => {
  expect(LATE_KIT_MS).toBe(3000);
  expect(lateKitMs('')).toBeNull();
  expect(lateKitMs('?shots=1&preset=low')).toBeNull();
  expect(lateKitMs('?latekit')).toBe(LATE_KIT_MS);
  expect(lateKitMs('?latekit=')).toBe(LATE_KIT_MS);
  expect(lateKitMs('?preset=low&latekit=8000')).toBe(8000);
  expect(lateKitMs('?latekit=0')).toBe(0);
  for (const bad of ['?latekit=soon', '?latekit=-5', '?latekit=Infinity']) expect(lateKitMs(bad)).toBeNull();
});
