import { expect, test, vi } from 'vitest';
import type { Measured } from '../../../src/render/gfx/auto';
import type { Device } from '../../../src/render/gfx/settings';
import { StartOnce, WARM_STEP_MIN_IDLE_MS, loadPlan, lostDuringTest, testRecord, warmWhenIdle, type IdleSlice } from '../../../src/render/gfx/startup';

const desktop: Device = { touch: false, shortSide: 900 };
const phone: Device = { touch: true, shortSide: 390 };
const INTEL = 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)';
const SWIFT = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)';

test('a normal load tests only when Auto has to measure', () => {
  expect(loadPlan(false, 'integrated', true)).toEqual({ lower: false, autoLow: false, test: true });
  expect(loadPlan(false, 'integrated', false)).toEqual({ lower: false, autoLow: false, test: false });
});

test('a software chip is never tested: Auto is Low, saved once (R18b)', () => {
  expect(loadPlan(false, 'software', true)).toEqual({ lower: false, autoLow: true, test: false });
  expect(loadPlan(false, 'software', false)).toEqual({ lower: false, autoLow: false, test: false });
});

test('a run that crashed lowers the preset one step; nothing is tested', () => {
  expect(loadPlan(true, 'discrete', false)).toEqual({ lower: true, autoLow: false, test: false });
  expect(loadPlan(true, 'software', false)).toEqual({ lower: true, autoLow: false, test: false });
});

test('a crash while Auto still has to measure: Low, no lowering and no test, so a test that crashes never loops (R18f)', () => {
  expect(loadPlan(true, 'integrated', true)).toEqual({ lower: false, autoLow: true, test: false });
  expect(loadPlan(true, 'unknown', true)).toEqual({ lower: false, autoLow: true, test: false });
  expect(loadPlan(true, 'software', true)).toEqual({ lower: false, autoLow: true, test: false });
});

test('what a test saves: the pick and what it measured (R18b)', () => {
  const measured: Measured[] = [
    { preset: 'medium', ms: 9, gpu: true },
    { preset: 'low', ms: 5, gpu: true },
  ];
  expect(testRecord(INTEL, desktop, measured)).toEqual({ renderer: INTEL, preset: 'medium', measured: [{ preset: 'medium', ms: 9 }, { preset: 'low', ms: 5 }] });
  const slow: Measured[] = [{ preset: 'high', ms: 30, gpu: false }, { preset: 'medium', ms: 25, gpu: false }, { preset: 'low', ms: 21, gpu: false }];
  expect(testRecord('Apple M5', desktop, slow)?.preset).toBe('low');
});

test('a test stopped before it measured anything saves nothing: it tests again next load (R18b)', () => {
  expect(testRecord(INTEL, desktop, [])).toBeNull();
  expect(testRecord('Apple M5', phone, [])).toBeNull();
});

test('a software chip is saved as Low without measuring, even from Test again', () => {
  expect(testRecord(SWIFT, desktop, [])).toEqual({ renderer: SWIFT, preset: 'low', measured: [] });
});

test('the load test starts once, at the first of its triggers (R18h)', () => {
  let runs = 0;
  const once = new StartOnce(() => runs++);
  expect(once.waiting).toBe(true);
  once.go(); // the people loaded
  once.go(); // then the card opened
  expect(runs).toBe(1);
  expect(once.waiting).toBe(false);
});

test('a run begun before the trigger means no load test this session', () => {
  let runs = 0;
  const once = new StartOnce(() => runs++);
  once.cancel(); // New Game before the people loaded
  once.go();
  expect(runs).toBe(0);
  expect(once.waiting).toBe(false);
});

/**
 * An idle queue run by hand, a graphics test that settles when told, and `count` warm-up steps that log their index
 * (`fail` names one that throws).
 */
function idleRig(count = 20, fail = -1) {
  const queue: ((slice?: IdleSlice) => void)[] = [];
  const ran: number[] = [];
  let testing: Promise<void> | null = null;
  let settle = (): void => {};
  const steps = Array.from({ length: count }, (_, i) => () => {
    ran.push(i);
    if (i === fail) throw new Error(`step ${i} broke`);
  });
  return {
    ran,
    steps,
    idle: (fn: (slice?: IdleSlice) => void) => void queue.push(fn),
    testing: () => testing,
    /** The page goes idle once, with `msLeft` of the slice (none: the setTimeout fallback): the callbacks waiting then run. */
    goIdle: (msLeft?: number) => queue.splice(0).forEach((fn) => fn(msLeft === undefined ? undefined : { timeRemaining: () => msLeft })),
    pending: () => queue.length,
    startTest: () => {
      testing = new Promise<void>((resolve) => (settle = resolve)).then(() => void (testing = null));
    },
    endTest: () => settle(),
  };
}

/** Lets a settled test's callbacks run. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

test('the warm-up runs its steps one per idle callback, in order, and then ends', () => {
  const r = idleRig();
  const times: number[] = [];
  warmWhenIdle(r.idle, r.testing, r.steps, (i, ms) => {
    times.push(i);
    expect(ms).toBeGreaterThanOrEqual(0);
  });
  expect(r.ran).toEqual([]); // nothing before the page is idle
  r.goIdle(50);
  expect(r.ran).toEqual([0]); // one step, however much of the slice is left
  for (let i = 1; i < 20; i++) {
    expect(r.pending()).toBe(1);
    r.goIdle(i % 2 ? 50 : undefined); // the setTimeout fallback has no slice: one step a tick
    expect(r.ran).toEqual(Array.from({ length: i + 1 }, (_, k) => k));
  }
  expect(r.pending()).toBe(0); // done: it asks for no more idle
  expect(times).toEqual(r.ran); // each step's time is reported once
});

test('a slice with under WARM_STEP_MIN_IDLE_MS left starts no step; the next slice does', () => {
  expect(WARM_STEP_MIN_IDLE_MS).toBe(4);
  const r = idleRig(3);
  warmWhenIdle(r.idle, r.testing, r.steps);
  r.goIdle(3.9);
  expect(r.ran).toEqual([]);
  expect(r.pending()).toBe(1); // it asks again
  r.goIdle(4);
  expect(r.ran).toEqual([0]);
  r.goIdle(1);
  r.goIdle(0);
  expect(r.ran).toEqual([0]);
  r.goIdle(12);
  expect(r.ran).toEqual([0, 1]);
});

test('no step runs while the graphics test measures; the steps go on at the idle after it settles', async () => {
  const r = idleRig(5);
  warmWhenIdle(r.idle, r.testing, r.steps);
  r.goIdle(50);
  r.goIdle(50);
  expect(r.ran).toEqual([0, 1]);
  r.startTest();
  r.goIdle(50);
  expect(r.ran).toEqual([0, 1]);
  expect(r.pending()).toBe(0); // it waits on the test, not on idle
  r.endTest();
  await settled();
  expect(r.ran).toEqual([0, 1]); // not inside the test's settling either
  expect(r.pending()).toBe(1);
  r.startTest(); // another (Test again) began before the page was idle
  r.goIdle(50);
  expect(r.ran).toEqual([0, 1]);
  r.endTest();
  await settled();
  for (let i = 0; i < 3; i++) r.goIdle(50);
  expect(r.ran).toEqual([0, 1, 2, 3, 4]);
  expect(r.pending()).toBe(0);
});

test('a step that throws is warned of once, and the rest still run', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const r = idleRig(6, 2);
    warmWhenIdle(r.idle, r.testing, r.steps);
    for (let i = 0; i < 10; i++) r.goIdle(50);
    expect(r.ran).toEqual([0, 1, 2, 3, 4, 5]); // step 2 ran once, threw, and the rest went on
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).toContain('warm-up step 2');
    expect(r.pending()).toBe(0);
  } finally {
    warn.mockRestore();
  }
});

test('never twice: a second call with the same steps, during the warm-up or after it, runs nothing more', () => {
  // (A run starting calls nothing here: its build reads what it needs and finishes that at once, and the steps left
  // find their work done.)
  const r = idleRig(4);
  warmWhenIdle(r.idle, r.testing, r.steps);
  r.goIdle(50);
  warmWhenIdle(r.idle, r.testing, r.steps); // mid-way: no second chain
  expect(r.pending()).toBe(1);
  for (let i = 0; i < 5; i++) r.goIdle(50);
  warmWhenIdle(r.idle, r.testing, r.steps); // after the last step
  for (let i = 0; i < 5; i++) r.goIdle(50);
  expect(r.ran).toEqual([0, 1, 2, 3]);
  expect(r.pending()).toBe(0);
});

test('a context lost while the load test is marked counts as the test failing: Auto is Low, unmeasured (R18j)', () => {
  expect(lostDuringTest(true, INTEL)).toEqual({ renderer: INTEL, preset: 'low', measured: [] });
  expect(lostDuringTest(false, INTEL)).toBeNull(); // Test again, or no test: nothing is saved
  expect(testRecord(INTEL, desktop, [])).toBeNull(); // and the aborted test's own [] saves nothing after it
});
