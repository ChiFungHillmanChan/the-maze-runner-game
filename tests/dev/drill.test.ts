import { expect, test } from 'vitest';
import { LOSE_AFTER_MS, RESTORE_AFTER_MS, drillRequested, loseContextSoon } from '../../src/dev/drill';

test('drillRequested: only ?drill=lose-context asks for the drill', () => {
  expect(drillRequested('?drill=lose-context')).toBe('lose-context');
  expect(drillRequested('?bench=1&drill=lose-context')).toBe('lose-context');
  expect(drillRequested('')).toBeNull();
  expect(drillRequested('?drill=')).toBeNull();
  expect(drillRequested('?drill=other')).toBeNull();
  expect(drillRequested('?drill=lose-context-not')).toBeNull();
});

/** Fake timers that run what is due when time is moved on. */
function fakeTimers() {
  let now = 0;
  const queue: { at: number; fn: () => void }[] = [];
  return {
    setTimeout(fn: () => void, ms: number) {
      queue.push({ at: now + ms, fn });
      return queue.length;
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        queue.sort((a, b) => a.at - b.at);
        const next = queue.find((q) => q.at <= end);
        if (!next) break;
        queue.splice(queue.indexOf(next), 1);
        now = next.at;
        next.fn();
      }
      now = end;
    },
  };
}

test('loseContextSoon: loses the context after 5 s and restores it 2 s later', () => {
  const calls: string[] = [];
  const gl = { getExtension: () => ({ loseContext: () => calls.push('lose'), restoreContext: () => calls.push('restore') }) };
  const t = fakeTimers();
  expect(LOSE_AFTER_MS).toBe(5000);
  expect(RESTORE_AFTER_MS).toBe(2000);
  expect(loseContextSoon(gl, t)).toBe(true);
  t.advance(LOSE_AFTER_MS - 1);
  expect(calls).toEqual([]);
  t.advance(1);
  expect(calls).toEqual(['lose']);
  t.advance(RESTORE_AFTER_MS - 1);
  expect(calls).toEqual(['lose']);
  t.advance(1);
  expect(calls).toEqual(['lose', 'restore']);
  t.advance(60_000);
  expect(calls).toEqual(['lose', 'restore']);
});

test('loseContextSoon: with no WEBGL_lose_context it schedules nothing', () => {
  const t = fakeTimers();
  expect(loseContextSoon({ getExtension: () => null }, t)).toBe(false);
  t.advance(60_000);
});
