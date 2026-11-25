import { expect, test } from 'vitest';
import { hashKey, seedFromText } from '../../src/core/rng';

test('seedFromText (Review Focus 4)', () => {
  expect(seedFromText('')).toBeNull(); expect(seedFromText('   ')).toBeNull();
  expect(seedFromText('007')).toBe(seedFromText('7')); expect(seedFromText('7')).toBe(7);
  expect(seedFromText('🌙 maze')).toBe(seedFromText('🌙 maze'));
  const big = seedFromText('9'.repeat(400))!; expect(big).toBeGreaterThanOrEqual(0); expect(big).toBeLessThan(2 ** 32);
  expect(seedFromText('x'.repeat(10000))).toBeTypeOf('number');
});

test('digits wrap modulo 2^32; anything else hashes, ignoring spaces at the ends', () => {
  expect(seedFromText(String(2 ** 32))).toBe(0);
  expect(seedFromText(String(2 ** 32 + 5))).toBe(5);
  expect(seedFromText('4294967295')).toBe(4294967295);
  expect(seedFromText('  4417 ')).toBe(4417);
  expect(seedFromText('maze')).toBe(hashKey('seed', 'maze'));
  expect(seedFromText('  maze  ')).toBe(seedFromText('maze'));
  expect(seedFromText('-7')).toBe(hashKey('seed', '-7')); // not all digits
  expect(seedFromText('٣')).toBe(hashKey('seed', '٣')); // only ASCII digits count as a number
  for (const t of ['maze', '🌙 maze', 'x'.repeat(10000), '1e9', '0x10']) {
    const s = seedFromText(t)!;
    expect(Number.isInteger(s) && s >= 0 && s < 2 ** 32).toBe(true);
  }
});
