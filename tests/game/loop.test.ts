import { expect, test } from 'vitest';
import { clampDt } from '../../src/game/Game';

test('clampDt (Review Focus 1)', () => {
  expect(clampDt(5)).toBe(0.1);
  expect(clampDt(0.016)).toBe(0.016);
});
