import { expect, test } from 'vitest';
import { rngFor } from '../../src/core/rng';

test('rngFor is deterministic per key', () => {
  const a = rngFor(42, 'maze'), b = rngFor(42, 'maze'), c = rngFor(42, 'other');
  const sa = [a.next(), a.next(), a.next()];
  expect([b.next(), b.next(), b.next()]).toEqual(sa);
  expect(c.next()).not.toBe(sa[0]);
});

test('int(n) covers 0..n-1 only', () => {
  const r = rngFor(1, 'x'); const seen = new Set<number>();
  for (let i = 0; i < 1000; i++) { const v = r.int(7); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(7); seen.add(v); }
  expect(seen.size).toBe(7);
});
