import { expect, test } from 'vitest';
import type { KV } from '../../../src/core/save';
import { START_KEY, lastStartLabel, markStarted, markStarting } from '../../../src/render/gfx/crashGuard';

/** An in-memory KV that records its data, so a test can compare the whole store. */
function mem(initial: Record<string, string> = {}): KV & { data: Record<string, string> } {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
    removeItem: (k) => {
      delete data[k];
    },
  };
}

test('a start that never reached 10 s of play is reported once on the next load', () => {
  const kv = mem();
  markStarting(kv, 'high');
  expect(lastStartLabel(kv) !== null).toBe(true);
  markStarted(kv);
  expect(lastStartLabel(kv) !== null).toBe(false);
});

test('R22n: the mark says what was starting, and a cleared one says nothing', () => {
  const kv = mem();
  expect(lastStartLabel(kv)).toBeNull();
  markStarting(kv, 'test');
  expect(lastStartLabel(kv)).toBe('test');
  markStarting(kv, 'custom');
  expect(lastStartLabel(kv)).toBe('custom');
  markStarted(kv);
  expect(lastStartLabel(kv)).toBeNull();
  expect(lastStartLabel(null)).toBeNull();
  const blocked: KV = { getItem: () => { throw new Error('blocked'); }, setItem: () => {}, removeItem: () => {} };
  expect(lastStartLabel(blocked)).toBeNull();
});

test('only its own key is touched', () => {
  const kv = mem({ 'shiftwall.save.v2.slot1': 'A', 'shiftwall.save.v2.slot2': 'B' });
  markStarting(kv, 'low');
  markStarted(kv);
  expect(kv.data).toEqual({ 'shiftwall.save.v2.slot1': 'A', 'shiftwall.save.v2.slot2': 'B' });
});

test('markStarting writes its label under START_KEY only', () => {
  const kv = mem();
  markStarting(kv, 'ultra');
  expect(kv.data).toEqual({ [START_KEY]: 'ultra' });
});

test('blocked storage: no throw, never reports a crash', () => {
  expect(lastStartLabel(null) !== null).toBe(false);
  expect(() => markStarting(null, 'high')).not.toThrow();
  expect(() => markStarted(null)).not.toThrow();
});

test('a getItem that throws reads as no crash', () => {
  const kv: KV = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {},
    removeItem: () => {},
  };
  expect(lastStartLabel(kv) !== null).toBe(false);
});

test('a kv whose setItem and removeItem throw does not make markStarting or markStarted throw', () => {
  const kv: KV = {
    getItem: () => null,
    setItem: () => {
      throw new Error('quota');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  expect(() => markStarting(kv, 'high')).not.toThrow();
  expect(() => markStarted(kv)).not.toThrow();
});
