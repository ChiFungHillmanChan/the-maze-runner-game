import { expect, test } from 'vitest';
import { NOTICE_KEY, markNoticeSeen, noticeFirst, noticeSeen } from '../../src/core/notice';
import type { KV } from '../../src/core/save';

// The content notice's one flag (spec 10.6): once per browser, its own key, and blocked storage never throws.

function mapKV(): { kv: KV; m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, kv: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) } };
}

const boom = (): never => {
  throw new Error('blocked');
};

test('a fresh browser has not seen it; marking it writes "1" at its own key, and then it has', () => {
  const { kv, m } = mapKV();
  expect(NOTICE_KEY).toBe('shiftwall.notice.v1');
  expect(noticeSeen(kv)).toBe(false);
  markNoticeSeen(kv);
  expect(m.get('shiftwall.notice.v1')).toBe('1');
  expect([...m.keys()]).toEqual(['shiftwall.notice.v1']);
  expect(noticeSeen(kv)).toBe(true);
});

test('blocked storage: reading gives false, marking never throws, and no storage at all is the same', () => {
  const reads: KV = { getItem: boom, setItem: () => {}, removeItem: () => {} };
  expect(noticeSeen(reads)).toBe(false);
  const writes: KV = { getItem: () => null, setItem: boom, removeItem: () => {} };
  expect(() => markNoticeSeen(writes)).not.toThrow();
  expect(noticeSeen(writes)).toBe(false);
  expect(noticeSeen(null)).toBe(false);
  expect(() => markNoticeSeen(null)).not.toThrow();
});

test('the notice comes first only when not yet seen, and never on a harness page', () => {
  expect(noticeFirst(false, false)).toBe(true);
  expect(noticeFirst(true, false)).toBe(false);
  expect(noticeFirst(false, true)).toBe(false);
  expect(noticeFirst(true, true)).toBe(false);
});
