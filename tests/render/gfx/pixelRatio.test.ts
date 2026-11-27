import { describe, expect, test } from 'vitest';
import { watchPixelRatio, type RatioWindow } from '../../../src/render/gfx/pixelRatio';

// M11: moving the window to a screen of another pixel ratio fires no 'resize' in some browsers. A media query for the
// current ratio fires once when it stops matching, and the watch then re-arms itself for the new ratio.

interface Entry {
  query: string;
  fn: () => void;
  removed: boolean;
  once: boolean | undefined;
}

/** A window whose matchMedia records each query and handler; `fire` runs the live handler of the newest query. */
function fakeWindow(dpr: number) {
  const entries: Entry[] = [];
  const win = {
    devicePixelRatio: dpr,
    matchMedia(query: string) {
      return {
        addEventListener(_t: 'change', fn: () => void, o: { once: true }) {
          entries.push({ query, fn, removed: false, once: o.once });
        },
        removeEventListener(_t: 'change', fn: () => void) {
          for (const e of entries) if (e.fn === fn) e.removed = true;
        },
      };
    },
  };
  /** Fire the newest query's handler as the browser would: once, so it is spent after. */
  const fire = (): void => {
    const e = entries[entries.length - 1]!;
    if (e.removed) return;
    e.removed = true;
    e.fn();
  };
  return { win: win as RatioWindow & { devicePixelRatio: number }, entries, fire };
}

describe('watchPixelRatio', () => {
  test('a change of ratio calls back once, then watches the new ratio', () => {
    const { win, entries, fire } = fakeWindow(2);
    let calls = 0;
    watchPixelRatio(win, () => { calls++; });
    expect(entries.map((e) => e.query)).toEqual(['(resolution: 2dppx)']);
    expect(entries[0]!.once).toBe(true);

    (win as { devicePixelRatio: number }).devicePixelRatio = 1;
    fire();
    expect(calls).toBe(1);
    expect(entries.map((e) => e.query)).toEqual(['(resolution: 2dppx)', '(resolution: 1dppx)']);

    (win as { devicePixelRatio: number }).devicePixelRatio = 1.5;
    fire();
    expect(calls).toBe(2);
    expect(entries[2]!.query).toBe('(resolution: 1.5dppx)');
  });

  test('the callback runs after the new ratio is read, so it sees the new devicePixelRatio', () => {
    const { win, fire } = fakeWindow(2);
    const seen: number[] = [];
    watchPixelRatio(win, () => { seen.push(win.devicePixelRatio); });
    (win as { devicePixelRatio: number }).devicePixelRatio = 3;
    fire();
    expect(seen).toEqual([3]);
  });

  test('stop removes the handler, and no call follows', () => {
    const { win, entries, fire } = fakeWindow(2);
    let calls = 0;
    const stop = watchPixelRatio(win, () => { calls++; });
    stop();
    expect(entries[0]!.removed).toBe(true);
    fire();
    expect(calls).toBe(0);
    expect(entries).toHaveLength(1);
  });

  test('stop after a re-arm removes the newest handler', () => {
    const { win, entries, fire } = fakeWindow(2);
    let calls = 0;
    const stop = watchPixelRatio(win, () => { calls++; });
    (win as { devicePixelRatio: number }).devicePixelRatio = 1;
    fire();
    stop();
    expect(entries[1]!.removed).toBe(true);
    fire();
    expect(calls).toBe(1);
    expect(entries).toHaveLength(2);
  });

  test('stop twice, or a change that fires after stop, does nothing', () => {
    const { win, entries } = fakeWindow(2);
    let calls = 0;
    const stop = watchPixelRatio(win, () => { calls++; });
    const handler = entries[0]!.fn;
    stop();
    stop();
    handler(); // a browser that had already queued the event
    expect(calls).toBe(0);
    expect(entries).toHaveLength(1);
  });

  test('a window with no matchMedia gets a stop that does nothing', () => {
    const stop = watchPixelRatio({ devicePixelRatio: 2 }, () => { throw new Error('never'); });
    expect(() => stop()).not.toThrow();
  });

  test('a matchMedia that throws gets a stop that does nothing', () => {
    const win: RatioWindow = {
      devicePixelRatio: 2,
      matchMedia() { throw new Error('no media'); },
    };
    const stop = watchPixelRatio(win, () => { throw new Error('never'); });
    expect(() => stop()).not.toThrow();
  });

  test('a matchMedia that throws on a re-arm still calls back for the change, and stop is safe', () => {
    let first = true;
    let fn: (() => void) | undefined;
    const win: RatioWindow = {
      devicePixelRatio: 2,
      matchMedia() {
        if (!first) throw new Error('gone');
        first = false;
        return {
          addEventListener(_t, f) { fn = f; },
          removeEventListener() {},
        };
      },
    };
    let calls = 0;
    const stop = watchPixelRatio(win, () => { calls++; });
    fn!();
    expect(calls).toBe(1);
    expect(() => stop()).not.toThrow();
  });
});
