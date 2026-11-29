import { describe, expect, test } from 'vitest';
import { ENTERING_LINE, RunEntry, afterPaint, type AfterPaint } from '../../src/ui/runEntry';
import { STYLES } from './css';

/** A RunEntry whose paint is held until `painted()`, recording what happened in order. */
function rig() {
  const log: string[] = [];
  let held: (() => void) | null = null;
  const paint: AfterPaint = (go) => {
    log.push('paint asked');
    held = go;
  };
  const entry = new RunEntry({ show: () => log.push('show'), hide: () => log.push('hide') }, paint);
  const painted = (): void => {
    const go = held;
    held = null;
    go?.();
  };
  return { log, entry, painted };
}

test('the line', () => expect(ENTERING_LINE).toBe('Entering the maze…'));

describe('a run started from a menu', () => {
  test('the gesture runs in the click, the cover goes up, and the build waits for the cover to be painted', () => {
    const r = rig();
    r.entry.enter(() => r.log.push('gesture'), () => r.log.push('build'));
    expect(r.log).toEqual(['gesture', 'show', 'paint asked']);
    expect(r.entry.pending).toBe(true);
    r.painted();
    expect(r.log).toEqual(['gesture', 'show', 'paint asked', 'build', 'hide']);
    expect(r.entry.pending).toBe(false);
  });

  test('a second start while one waits is dropped: no gesture, no build, one cover', () => {
    const r = rig();
    const built: string[] = [];
    r.entry.enter(() => r.log.push('gesture 1'), () => built.push('first'));
    r.entry.enter(() => r.log.push('gesture 2'), () => built.push('second'));
    r.painted();
    r.painted(); // nothing else was held
    expect(built).toEqual(['first']);
    expect(r.log).toEqual(['gesture 1', 'show', 'paint asked', 'hide']);
    // Once built, the next start goes through.
    r.entry.enter(() => {}, () => built.push('third'));
    r.painted();
    expect(built).toEqual(['first', 'third']);
  });

  test('a build that throws still takes the cover down and leaves the entry free', () => {
    const r = rig();
    r.entry.enter(() => {}, () => {
      throw new Error('no context');
    });
    expect(() => r.painted()).toThrow('no context');
    expect(r.log.at(-1)).toBe('hide');
    expect(r.entry.pending).toBe(false);
    let built = false;
    r.entry.enter(() => {}, () => (built = true));
    r.painted();
    expect(built).toBe(true);
  });

  test('a gesture that throws puts up no cover and leaves the entry free', () => {
    const r = rig();
    expect(() =>
      r.entry.enter(() => {
        throw new Error('refused');
      }, () => {}),
    ).toThrow('refused');
    expect(r.log).toEqual([]);
    expect(r.entry.pending).toBe(false);
  });
});

test("the browser's paint: the build runs in a task after the next frame's callbacks, not in them", () => {
  const order: string[] = [];
  const frames: FrameRequestCallback[] = [];
  const tasks: (() => void)[] = [];
  const win = {
    requestAnimationFrame: (cb: FrameRequestCallback) => (frames.push(cb), frames.length),
    setTimeout: (fn: () => void, ms?: number) => {
      order.push(`task ${ms}`);
      tasks.push(fn);
      return tasks.length;
    },
  } as unknown as Pick<Window, 'requestAnimationFrame' | 'setTimeout'>;
  afterPaint(win)(() => order.push('go'));
  expect(frames).toHaveLength(1);
  expect(order).toEqual([]);
  frames[0](0); // the frame: its paint comes after this callback
  expect(order).toEqual(['task 0']);
  tasks[0]();
  expect(order).toEqual(['task 0', 'go']);
});

test('the cover sits over every menu, under the lost-context cover and the rotate card', () => {
  // A layer's z-index as a number, or as a layer token (`var(--z-menu)`) read from where :root sets it.
  const z = (rule: string): number => {
    const m = new RegExp(`^\\.${rule} \\{[^}]*?z-index: (\\d+|var\\(--z-[a-z-]+\\));`, 'm').exec(STYLES);
    if (!m) throw new Error(`no z-index for .${rule}`);
    const token = /^var\((--z-[a-z-]+)\)$/.exec(m[1]);
    if (!token) return Number(m[1]);
    const set = new RegExp(`^\\s*${token[1]}: (\\d+);`, 'm').exec(STYLES);
    if (!set) throw new Error(`no value for ${token[1]}`);
    return Number(set[1]);
  };
  const entering = z('menu-entering');
  for (const under of ['menu', 'menu-title', 'menu-card', 'menu-settings']) expect(entering).toBeGreaterThan(z(under));
  for (const over of ['menu-lost', 'rotate-gate']) expect(entering).toBeLessThan(z(over));
});
