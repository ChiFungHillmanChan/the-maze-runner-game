import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { guardContext } from '../../../src/render/gfx/contextGuard';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(giveUpMs?: number) {
  const canvas = new EventTarget();
  const calls = { lost: 0, restored: 0, gaveUp: 0 };
  const stop = guardContext(
    canvas,
    { lost: () => calls.lost++, restored: () => calls.restored++, gaveUp: () => calls.gaveUp++ },
    giveUpMs,
  );
  const lose = (): Event => {
    const e = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(e);
    return e;
  };
  const restore = (): void => {
    canvas.dispatchEvent(new Event('webglcontextrestored'));
  };
  return { calls, stop, lose, restore };
}

test('a lost context is caught (default prevented) and restored in time', () => {
  const { calls, lose, restore } = setup();
  const e = lose();
  expect(e.defaultPrevented).toBe(true);
  expect(calls).toEqual({ lost: 1, restored: 0, gaveUp: 0 });
  vi.advanceTimersByTime(4999);
  restore();
  vi.advanceTimersByTime(60000);
  expect(calls).toEqual({ lost: 1, restored: 1, gaveUp: 0 });
});

test('no restore within 5 s gives up once', () => {
  const { calls, lose } = setup();
  lose();
  vi.advanceTimersByTime(4999);
  expect(calls.gaveUp).toBe(0);
  vi.advanceTimersByTime(1);
  expect(calls.gaveUp).toBe(1);
  vi.advanceTimersByTime(60000);
  expect(calls.gaveUp).toBe(1);
});

test('the returned stop removes everything', () => {
  const { calls, stop, lose, restore } = setup();
  lose();
  stop();
  vi.advanceTimersByTime(60000);
  expect(calls).toEqual({ lost: 1, restored: 0, gaveUp: 0 });
  const e = lose();
  restore();
  expect(e.defaultPrevented).toBe(false);
  expect(calls).toEqual({ lost: 1, restored: 0, gaveUp: 0 });
});

test('a second loss while already lost does not start a second timer', () => {
  const { calls, lose } = setup(1000);
  lose();
  vi.advanceTimersByTime(600);
  const again = lose();
  expect(again.defaultPrevented).toBe(true);
  expect(calls.lost).toBe(1);
  vi.advanceTimersByTime(400); // 1000 ms after the first loss
  expect(calls.gaveUp).toBe(1);
  vi.advanceTimersByTime(5000);
  expect(calls.gaveUp).toBe(1);
});

test('a restore after giving up still calls restored()', () => {
  const { calls, lose, restore } = setup(1000);
  lose();
  vi.advanceTimersByTime(1000);
  expect(calls).toEqual({ lost: 1, restored: 0, gaveUp: 1 });
  restore();
  expect(calls).toEqual({ lost: 1, restored: 1, gaveUp: 1 });
});

test('lose, restore, lose again starts a fresh timer', () => {
  const { calls, lose, restore } = setup(1000);
  lose();
  vi.advanceTimersByTime(900);
  restore();
  vi.advanceTimersByTime(5000); // the first timer is gone
  expect(calls).toEqual({ lost: 1, restored: 1, gaveUp: 0 });
  lose();
  expect(calls.lost).toBe(2);
  vi.advanceTimersByTime(999);
  expect(calls.gaveUp).toBe(0);
  vi.advanceTimersByTime(1);
  expect(calls).toEqual({ lost: 2, restored: 1, gaveUp: 1 });
});
