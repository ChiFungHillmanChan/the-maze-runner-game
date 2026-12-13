import { expect, test, vi } from 'vitest';
import { FRAME_FIT_MS, needsTest, type Measured } from '../../../src/render/gfx/auto';
import type { AutoRecord, Device } from '../../../src/render/gfx/settings';
import {
  IDLE_SLICE_WAIT_MS, LoadTest, QUIET_TIMEOUT_MS, WARM_STEP_MIN_IDLE_MS, idleSlice, loadPlan, lostDuringTest, settleWithin, testRecord, warmWhenIdle,
  type IdleSlice,
} from '../../../src/render/gfx/startup';

const desktop: Device = { touch: false, shortSide: 900 };
const phone: Device = { touch: true, shortSide: 390 };
const INTEL = 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)';
const NVIDIA = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)';
/** The test's look, as stamped on the records the cases below start from and expect. */
const LOOK = 1;
const SWIFT = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)';

test('a normal load tests only when Auto has to measure', () => {
  expect(loadPlan(null, 'integrated', true)).toEqual({ lower: false, autoLow: false, test: true });
  expect(loadPlan(null, 'integrated', false)).toEqual({ lower: false, autoLow: false, test: false });
});

test('a software chip is never tested: Auto is Low, saved once (R18b)', () => {
  expect(loadPlan(null, 'software', true)).toEqual({ lower: false, autoLow: true, test: false });
  expect(loadPlan(null, 'software', false)).toEqual({ lower: false, autoLow: false, test: false });
});

test('a phone starts at its only Auto preset without a stress test, leaving manual test measurements alone', () => {
  expect(loadPlan(null, 'apple', true, phone)).toEqual({ lower: false, autoLow: true, test: false });
  expect(loadPlan(null, 'integrated', false, phone)).toEqual({ lower: false, autoLow: false, test: false });
  expect(loadPlan(null, 'apple', true, { touch: true, shortSide: 768 }).test).toBe(true);
  expect(loadPlan(null, 'integrated', true, desktop).test).toBe(true);
});

test("R22n: a run's start that crashed lowers that choice once, whether or not Auto has measured; nothing is tested", () => {
  for (const label of ['high', 'auto', 'custom', 'low'])
    for (const mustTest of [true, false]) expect(loadPlan(label, 'discrete', mustTest)).toEqual({ lower: true, autoLow: false, test: false });
  expect(loadPlan('ultra', 'software', false)).toEqual({ lower: true, autoLow: false, test: false });
  expect(loadPlan('high', 'software', true)).toEqual({ lower: true, autoLow: true, test: false });
});

test("R22n: the test's own crash: Auto's record goes Low, and the test does not run by itself again (R18f)", () => {
  expect(loadPlan('test', 'integrated', true)).toEqual({ lower: false, autoLow: true, test: false });
  expect(loadPlan('test', 'unknown', true)).toEqual({ lower: false, autoLow: true, test: false });
  expect(loadPlan('test', 'discrete', false)).toEqual({ lower: false, autoLow: true, test: false });
});

test('what a test saves: the pick and what it measured, with which were the graphics chip\'s own time (R18b, R22e)', () => {
  const measured: Measured[] = [
    { preset: 'medium', ms: 9, gpu: true },
    { preset: 'low', ms: 5, gpu: true },
  ];
  expect(testRecord(INTEL, desktop, measured, null, LOOK)).toEqual({
    renderer: INTEL, preset: 'medium', measured: [{ preset: 'medium', ms: 9, gpu: true }, { preset: 'low', ms: 5, gpu: true }], look: LOOK,
  });
  const slow: Measured[] = [{ preset: 'high', ms: 30, gpu: false }, { preset: 'medium', ms: 25, gpu: false }, { preset: 'low', ms: 21, gpu: false }];
  const rec = testRecord('Apple M5', desktop, slow, null, LOOK);
  expect(rec?.preset).toBe('low');
  expect(rec?.measured).toEqual([{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 25 }, { preset: 'low', ms: 21 }]); // frame times: no flag
});

const at = (preset: Measured['preset'], ms: number, more: Partial<Measured> = {}): Measured => ({ preset, ms, gpu: false, ...more });

test('R22d: an answer two or more presets under the cap asks to be confirmed on the next load', () => {
  // A discrete desktop (cap High) that measured Low: two under.
  expect(testRecord(NVIDIA, desktop, [at('high', 30), at('medium', 25), at('low', 15)], null, LOOK)?.confirm).toBe(true);
  // One under, or at the cap: no.
  expect(testRecord(NVIDIA, desktop, [at('high', 30), at('medium', 15)], null, LOOK)).not.toHaveProperty('confirm');
  expect(testRecord(NVIDIA, desktop, [at('high', 15)], null, LOOK)).not.toHaveProperty('confirm');
  // An integrated chip (cap Medium) at Low is only one under.
  expect(testRecord(INTEL, desktop, [at('medium', 25), at('low', 15)], null, LOOK)).not.toHaveProperty('confirm');
  // A phone is capped at Low, so it is never under.
  expect(testRecord(NVIDIA, phone, [at('low', 30)], null, LOOK)).not.toHaveProperty('confirm');
});

test('R22d: a preset the deadline cut short asks to be confirmed on the next load', () => {
  const cut = at('medium', 2 * FRAME_FIT_MS, { cut: true });
  const rec = testRecord(NVIDIA, desktop, [at('high', 30), cut], null, LOOK);
  expect(rec?.preset).toBe('low');
  expect(rec?.confirm).toBe(true);
  expect(rec?.measured).toEqual([{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 2 * FRAME_FIT_MS, cut: true }]); // the mark saved (R22s)
  expect(testRecord(INTEL, desktop, [at('medium', 2 * FRAME_FIT_MS, { cut: true })], null, LOOK)?.confirm).toBe(true);
});

test('R22d: a record that asks to be confirmed is tested again on the next load, through the load\'s own test', () => {
  const rec: AutoRecord = { renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }], confirm: true, look: LOOK };
  expect(needsTest(rec, NVIDIA, 'auto', LOOK)).toBe(true);
  expect(needsTest({ ...rec, confirm: undefined }, NVIDIA, 'auto', LOOK)).toBe(false);
  expect(loadPlan(null, 'discrete', needsTest(rec, NVIDIA, 'auto', LOOK)).test).toBe(true);
});

test('R22d: the confirming test keeps the higher of the two answers, and clears confirm', () => {
  const low: AutoRecord = { renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 25 }, { preset: 'low', ms: 15 }], confirm: true, look: LOOK };
  // Higher this time: the new answer, and no confirm (even had it been cut short or far under the cap).
  expect(testRecord(NVIDIA, desktop, [at('high', 15)], low, LOOK)).toEqual({ renderer: NVIDIA, preset: 'high', measured: [{ preset: 'high', ms: 15 }], look: LOOK });
  // Lower or the same this time: the earlier answer, and no confirm.
  const medium: AutoRecord = { ...low, preset: 'medium' };
  expect(testRecord(NVIDIA, desktop, [at('high', 40), at('medium', 30), at('low', 15)], medium, LOOK)).toEqual({
    renderer: NVIDIA, preset: 'medium', measured: low.measured, look: LOOK,
  });
  const again = testRecord(NVIDIA, desktop, [at('high', 40), at('medium', 30, { cut: true })], low, LOOK);
  expect(again?.preset).toBe('low');
  expect(again).not.toHaveProperty('confirm'); // re-tested once only
  // A stopped confirming test saves nothing: it is tried again on the next load.
  expect(testRecord(NVIDIA, desktop, [], low, LOOK)).toBeNull();
  // A record that did not ask (or was another chip's) is replaced as before.
  expect(testRecord(NVIDIA, desktop, [at('high', 40), at('medium', 15)], { ...medium, confirm: undefined }, LOOK)?.preset).toBe('medium');
  expect(testRecord(INTEL, desktop, [at('medium', 30), at('low', 15)], { ...medium, renderer: 'other' }, LOOK)?.preset).toBe('low');
});

/** A test stopped part-way (Play, or the page hidden), as graphicsFlow tells testRecord. */
const STOPPED = true;

test('R22s: a test stopped part-way picks from what it kept: the highest that fits at or under the cap, else Low, and always asks to be confirmed', () => {
  // High measured as too slow, then Play with Medium only part measured but fitting: Medium, confirmed next load.
  const kept = testRecord(NVIDIA, desktop, [at('high', 30), at('medium', 16, { cut: true })], null, LOOK, STOPPED);
  expect(kept).toEqual({
    renderer: NVIDIA, preset: 'medium', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 16, cut: true }], confirm: true, stopped: true, look: LOOK,
  });
  // The same with Medium not yet measurable: High alone, too slow. Low, confirmed next load.
  expect(testRecord(NVIDIA, desktop, [at('high', 30)], null, LOOK, STOPPED)).toEqual({
    renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }], confirm: true, stopped: true, look: LOOK,
  });
  // A part-measured High that fits is the pick, still to be confirmed.
  expect(testRecord(NVIDIA, desktop, [at('high', 11, { gpu: true, cut: true })], null, LOOK, STOPPED)).toMatchObject({ preset: 'high', confirm: true });
  // One under the cap with nothing cut (an integrated chip stopped after Medium measured too slow): still in doubt, as
  // Low was never measured. A walk that finished the same way asks nothing.
  expect(testRecord(INTEL, desktop, [at('medium', 30)], null, LOOK, STOPPED)).toMatchObject({ preset: 'low', confirm: true });
  expect(testRecord(INTEL, desktop, [at('medium', 30), at('low', 15)], null, LOOK)).not.toHaveProperty('confirm');
});

test('R22s: a finished test never keeps a part-measured answer over its own by R22d\'s "higher of the two"', () => {
  // Last load's Play stopped the test in High, which fitted so far: High, asking to be confirmed.
  const partHigh: AutoRecord = { renderer: NVIDIA, preset: 'high', measured: [{ preset: 'high', ms: 11, gpu: true, cut: true }], confirm: true, stopped: true, look: LOOK };
  // The test in full finds High too slow and Medium fits: Medium stands, not the part-measured High.
  expect(testRecord(NVIDIA, desktop, [at('high', 13, { gpu: true }), at('medium', 9, { gpu: true })], partHigh, LOOK)).toEqual({
    renderer: NVIDIA, preset: 'medium', measured: [{ preset: 'high', ms: 13, gpu: true }, { preset: 'medium', ms: 9, gpu: true }], look: LOOK,
  });
  // As a first answer would: two under the cap asks again.
  expect(testRecord(NVIDIA, desktop, [at('high', 30), at('medium', 25), at('low', 15)], partHigh, LOOK)?.confirm).toBe(true);
  // A Low the deadline cut is Low by default, not resting on its cut: a computer too slow to finish is confirmed once,
  // not tested on every load (R15h).
  const low: AutoRecord = { renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 25 }, { preset: 'low', ms: 15 }], confirm: true, look: LOOK };
  const slowest = testRecord(NVIDIA, desktop, [at('high', 40), at('medium', 30), at('low', 2 * FRAME_FIT_MS, { cut: true })], low, LOOK);
  expect(slowest?.preset).toBe('low');
  expect(slowest).not.toHaveProperty('confirm');
});

test('R22s: a stopped test confirms nothing: against an answer asking to be confirmed, the lower of the two stands, still asking', () => {
  // Load 1: Play (or a tab switch) after High measured too slow, before Medium had enough: Low, asking.
  const first = testRecord(NVIDIA, desktop, [at('high', 30)], null, LOOK, STOPPED)!;
  expect(first).toEqual({ renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }], confirm: true, stopped: true, look: LOOK });
  // Load 2, the confirming test, stopped in the same window: it still asks, so load 3 tests again (Medium never measured).
  const second = testRecord(NVIDIA, desktop, [at('high', 30)], first, LOOK, STOPPED)!;
  expect(second).toEqual(first);
  expect(needsTest(second, NVIDIA, 'auto', LOOK)).toBe(true);
  // A walk that finishes then confirms as R22d does: the higher of the two, asking no more.
  expect(testRecord(NVIDIA, desktop, [at('high', 30), at('medium', 15)], second, LOOK)).toEqual({
    renderer: NVIDIA, preset: 'medium', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 15 }], look: LOOK,
  });

  // Load 1 had Medium part measured and fitting: Medium, asking. Load 2 stopped at High too slow: the lower, Low, with
  // what it measured, still asking; and load 3 the same.
  const medium = testRecord(NVIDIA, desktop, [at('high', 30), at('medium', 16, { cut: true })], null, LOOK, STOPPED)!;
  const lower = testRecord(NVIDIA, desktop, [at('high', 30)], medium, LOOK, STOPPED)!;
  expect(lower).toEqual({ renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }], confirm: true, stopped: true, look: LOOK });
  expect(testRecord(NVIDIA, desktop, [at('high', 30)], lower, LOOK, STOPPED)).toMatchObject({ preset: 'low', confirm: true });

  // Stopped higher than a full answer that asked: that answer, with what it measured, still asking.
  const full: AutoRecord = { renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 25 }, { preset: 'low', ms: 15 }], confirm: true, look: LOOK };
  expect(testRecord(NVIDIA, desktop, [at('high', 16, { cut: true })], full, LOOK, STOPPED)).toEqual({ ...full, measured: full.measured.map((m) => ({ ...m })) });

  // A finished confirming test still clears as before (R22d).
  expect(testRecord(NVIDIA, desktop, [at('high', 40), at('medium', 30), at('low', 15)], full, LOOK)).toEqual({
    renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 40 }, { preset: 'medium', ms: 30 }, { preset: 'low', ms: 15 }], look: LOOK,
  });
});

test('R22s: a stopped answer is no first answer for R22d: the walk that finishes after it goes through the two-under check (review 2, N1)', () => {
  // Load 1 (first start): Play after High measured too slow, before Medium had enough. Low, asking, marked as a stop's.
  const stop: AutoRecord = { renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }], confirm: true, stopped: true, look: LOOK };
  expect(testRecord(NVIDIA, desktop, [at('high', 30)], null, LOOK, STOPPED)).toEqual(stop);
  // Load 2 finishes its walk with Medium measured once, just over: Low, two under the cap, so it still asks (as main's
  // first answer did), and it is a walk's answer now, unmarked.
  const walk = testRecord(NVIDIA, desktop, [at('high', 30), at('medium', 19), at('low', 9)], stop, LOOK)!;
  expect(walk).toEqual({
    renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 19 }, { preset: 'low', ms: 9 }], confirm: true, look: LOOK,
  });
  expect(needsTest(walk, NVIDIA, 'auto', LOOK)).toBe(true);
  // Load 3, the second walk, confirms as R22d does: the higher of the two walks, asking no more.
  expect(testRecord(NVIDIA, desktop, [at('high', 30), at('medium', 17)], walk, LOOK)).toEqual({
    renderer: NVIDIA, preset: 'medium', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 17 }], look: LOOK,
  });
});

test("R22s: a stop that ties a prior asking to be confirmed keeps the prior's fuller list (review 2, nit)", () => {
  const full: AutoRecord = { renderer: NVIDIA, preset: 'low', measured: [{ preset: 'high', ms: 30 }, { preset: 'medium', ms: 25 }, { preset: 'low', ms: 15 }], confirm: true, look: LOOK };
  expect(testRecord(NVIDIA, desktop, [at('high', 30)], full, LOOK, STOPPED)).toEqual(full);
});

test('R22s: a stop after a first lost context leaves the loss as it was, so a loss after that is the second in a row (R18j; review 2, N3)', () => {
  // Load 1's test loses the context: Low, unmeasured, asking.
  const loss = lostDuringTest(true, NVIDIA)!;
  // Load 2's test is stopped: after High too slow, or with Medium part measured and fitting. The loss's Low stands, as
  // it did on main, where a stop saved nothing: no Medium right after a loss.
  for (const kept of [[at('high', 30)], [at('high', 30), at('medium', 16, { cut: true })]]) {
    expect(testRecord(NVIDIA, desktop, kept, loss, LOOK, STOPPED)).toEqual(loss);
  }
  const stop = testRecord(NVIDIA, desktop, [at('high', 30)], loss, LOOK, STOPPED)!;
  expect(needsTest(stop, NVIDIA, 'auto', LOOK)).toBe(true); // load 3 tests again
  // Load 3's test loses it again: the second in a row, the test failing. Low, asking no more.
  const second = lostDuringTest(true, NVIDIA, stop);
  expect(second).toEqual({ renderer: NVIDIA, preset: 'low', measured: [] });
  expect(needsTest(second, NVIDIA, 'auto', LOOK)).toBe(false);
  // Another chip's loss is no prior for this one: the stop's own answer, as a first.
  expect(testRecord(INTEL, desktop, [at('medium', 30)], loss, LOOK, STOPPED)).toMatchObject({ renderer: INTEL, preset: 'low', measured: [{ preset: 'medium', ms: 30 }], look: LOOK });
});

test('a test stopped before it measured anything saves nothing: it tests again next load (R18b)', () => {
  expect(testRecord(INTEL, desktop, [], null, LOOK)).toBeNull();
  expect(testRecord('Apple M5', phone, [], null, LOOK)).toBeNull();
});

test('a software chip is saved as Low without measuring, even from Test again', () => {
  expect(testRecord(SWIFT, desktop, [], null, LOOK)).toEqual({ renderer: SWIFT, preset: 'low', measured: [], look: LOOK });
});

/** A LoadTest on a page whose shown state the test sets, counting the tests it starts. */
function loadRig() {
  let hidden = false;
  let starts = 0;
  const t = new LoadTest(() => starts++, () => hidden);
  return { t, starts: () => starts, hide: (h: boolean) => (hidden = h) };
}

test('the load test starts once the page is quiet, once (R22c)', () => {
  const r = loadRig();
  expect(r.t.pending).toBe(true); // the card says Testing… until the answer comes
  expect(r.starts()).toBe(0); // nothing starts it but go(): not the card
  r.t.go(); // the people loaded, and the page went idle
  r.t.go();
  expect(r.starts()).toBe(1);
  expect(r.t.pending).toBe(true); // running
  r.t.ended(false);
  expect(r.t.pending).toBe(false);
  r.t.go();
  r.t.shown();
  expect(r.starts()).toBe(1);
});

test('a run begun first means no load test this session (R22c)', () => {
  const r = loadRig();
  r.t.cancel(); // Play before the page was quiet: the run starts on the current guess
  r.t.go();
  r.t.shown();
  expect(r.starts()).toBe(0);
  expect(r.t.pending).toBe(false);
});

test('R22f: a page hidden when it is time to test waits until it is shown', () => {
  const r = loadRig();
  r.hide(true);
  r.t.go();
  expect(r.starts()).toBe(0);
  expect(r.t.pending).toBe(true);
  r.t.shown(); // a visibilitychange that leaves it hidden (the guard reads the page, not the event)
  expect(r.starts()).toBe(0);
  r.hide(false);
  r.t.shown();
  expect(r.starts()).toBe(1);
  r.t.shown();
  expect(r.starts()).toBe(1);
});

test('R22f: a test the hidden page stopped is not counted: it runs again once the page is shown, unless a run began', () => {
  const r = loadRig();
  r.t.go();
  r.hide(true);
  r.t.ended(true); // stopped by the hidden page
  expect(r.t.pending).toBe(true);
  r.hide(false);
  r.t.shown();
  expect(r.starts()).toBe(2);
  r.t.ended(false);
  expect(r.t.pending).toBe(false);

  const run = loadRig();
  run.t.go();
  run.hide(true);
  run.t.ended(true);
  run.t.cancel(); // a run began (from the hidden page's notice, say) before it was shown again
  run.hide(false);
  run.t.shown();
  expect(run.starts()).toBe(1);
  expect(run.t.pending).toBe(false);
});

test('a cancel while the test runs: its end changes nothing, and nothing starts it again', () => {
  const r = loadRig();
  r.t.go();
  r.t.cancel(); // a run began, which stops the test
  r.t.ended(true);
  r.t.shown();
  expect(r.starts()).toBe(1);
  expect(r.t.pending).toBe(false);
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

test("#21: the report of a step's time is outside the step's try: a report that throws is not called the step's failure", () => {
  const r = idleRig(3);
  const warned: unknown[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void warned.push(a);
  const reported: number[] = [];
  try {
    warmWhenIdle(r.idle, r.testing, r.steps, (i) => {
      reported.push(i);
      if (i === 0) throw new Error('the logger broke');
    });
    expect(() => r.goIdle(50)).toThrow('the logger broke'); // it reaches the idle callback, as any bug would
    expect(warned).toEqual([]); // not "warm-up step 0 failed": the step ran
    expect(r.pending()).toBe(1); // and the next step was already asked for
    r.goIdle(50);
    r.goIdle(50);
    expect(r.ran).toEqual([0, 1, 2]);
    expect(reported).toEqual([0, 1, 2]);
  } finally {
    console.warn = warn;
  }
});

test('a step that throws is warned of, its time is not reported, and the rest go on', () => {
  const r = idleRig(3, 1);
  const warn = console.warn;
  const warned: unknown[] = [];
  console.warn = (...a: unknown[]) => void warned.push(a);
  const reported: number[] = [];
  try {
    warmWhenIdle(r.idle, r.testing, r.steps, (i) => reported.push(i));
    for (let i = 0; i < 3; i++) r.goIdle(50);
  } finally {
    console.warn = warn;
  }
  expect(r.ran).toEqual([0, 1, 2]);
  expect(reported).toEqual([0, 2]);
  expect(warned).toHaveLength(1);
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

test('a step that hands back the rest of its work runs that next, each part in an idle slice of its own, before the next step', () => {
  const ran: string[] = [];
  const queue: ((slice?: IdleSlice) => void)[] = [];
  const idle = (fn: (slice?: IdleSlice) => void): void => void queue.push(fn);
  const goIdle = (ms?: number): void => queue.splice(0).forEach((fn) => fn(ms === undefined ? undefined : { timeRemaining: () => ms }));
  const steps = [
    () => void ran.push('a'),
    // The bake's two halves (envLight's warmEnv): its programs compiled, then its draw; the second waits a slice more.
    () => {
      ran.push('b1');
      let asked = 0;
      const draw = () => (++asked < 2 ? (ran.push('b2 waits'), draw) : void ran.push('b2'));
      return draw;
    },
    () => void ran.push('c'),
  ];
  const reported: [number, number][] = [];
  warmWhenIdle(idle, () => null, steps, (i, ms) => void reported.push([i, ms >= 0 ? i : -1]));
  const order: string[][] = [];
  for (let i = 0; i < 8; i++) {
    goIdle(50);
    order.push([...ran]);
  }
  // One part per slice, in order: a, b's first half, its second (asked twice), then c.
  expect(order.slice(0, 5)).toEqual([['a'], ['a', 'b1'], ['a', 'b1', 'b2 waits'], ['a', 'b1', 'b2 waits', 'b2'], ['a', 'b1', 'b2 waits', 'b2', 'c']]);
  expect(queue).toHaveLength(0);
  expect(reported.map(([i]) => i)).toEqual([0, 1, 1, 1, 2]); // each part reported under its step's index
});

test('the rest of a step waits out a graphics test and a short slice, as a step does; one that throws is warned of and the next step goes on', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const r = idleRig(0);
    const ran: string[] = [];
    const steps = [
      () => (ran.push('a1'), () => (ran.push('a2'), () => { ran.push('a3'); throw new Error('a3 broke'); })),
      () => void ran.push('b'),
    ];
    warmWhenIdle(r.idle, r.testing, steps);
    r.goIdle(50);
    expect(ran).toEqual(['a1']);
    r.startTest();
    r.goIdle(50);
    expect(ran).toEqual(['a1']); // the rest waits for the test
    r.endTest();
    await settled();
    r.goIdle(3);
    expect(ran).toEqual(['a1']); // and for a slice with room
    r.goIdle(50);
    expect(ran).toEqual(['a1', 'a2']);
    r.goIdle(50);
    expect(ran).toEqual(['a1', 'a2', 'a3']);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0][0])).toContain('warm-up step 0');
    r.goIdle(50);
    expect(ran).toEqual(['a1', 'a2', 'a3', 'b']);
    expect(r.pending()).toBe(0);
  } finally {
    warn.mockRestore();
  }
});

test('idleSlice: the next idle slice with WARM_STEP_MIN_IDLE_MS left, or the one that timed out, its waits within IDLE_SLICE_WAIT_MS of the asking; the next task with no idle callbacks', async () => {
  const asked: { fn: (d: { didTimeout: boolean; timeRemaining: () => number }) => void; timeout: number }[] = [];
  vi.stubGlobal('requestIdleCallback', (fn: (typeof asked)[number]['fn'], o: { timeout: number }) => void asked.push({ fn, timeout: o.timeout }));
  let ahead = 0;
  const now = performance.now.bind(performance);
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + ahead);
  try {
    let went = false;
    void idleSlice().then(() => (went = true));
    expect(asked).toHaveLength(1);
    expect(asked[0].timeout).toBeGreaterThan(IDLE_SLICE_WAIT_MS - 5);
    ahead += 60;
    asked[0].fn({ didTimeout: false, timeRemaining: () => WARM_STEP_MIN_IDLE_MS - 1 }); // nearly spent: the next
    await Promise.resolve();
    expect(went).toBe(false);
    expect(asked).toHaveLength(2);
    expect(asked[1].timeout).toBeLessThanOrEqual(IDLE_SLICE_WAIT_MS - 60); // the 60 ms waited are off it
    asked[1].fn({ didTimeout: true, timeRemaining: () => 0 }); // timed out: it goes, spent or not
    await Promise.resolve();
    expect(went).toBe(true);
    void idleSlice().then(() => (went = false));
    asked[2].fn({ didTimeout: false, timeRemaining: () => WARM_STEP_MIN_IDLE_MS });
    await Promise.resolve();
    expect(went).toBe(false);
  } finally {
    clock.mockRestore();
    vi.unstubAllGlobals();
  }
  vi.stubGlobal('requestIdleCallback', undefined);
  vi.useFakeTimers();
  try {
    let went = false;
    void idleSlice().then(() => (went = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(went).toBe(true);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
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

test('a context lost while the load test is marked: Auto is Low, unmeasured (R18j); a first loss in doubt, tested again, and only a second in a row the test failing (compilehole item 4)', () => {
  const first = lostDuringTest(true, INTEL);
  expect(first).toEqual({ renderer: INTEL, preset: 'low', measured: [], confirm: true });
  expect(lostDuringTest(true, INTEL, null)).toEqual(first); // no record yet: a first start's
  expect(lostDuringTest(true, INTEL, first)).toEqual({ renderer: INTEL, preset: 'low', measured: [] }); // in the test confirming it
  expect(lostDuringTest(true, NVIDIA, first)).toEqual({ renderer: NVIDIA, preset: 'low', measured: [], confirm: true }); // another chip's: a first
  // A test's own answer in doubt is no loss: a loss in the test confirming it is a first.
  const doubtful: AutoRecord = { renderer: INTEL, preset: 'low', measured: [{ preset: 'high', ms: 40 }], confirm: true, look: LOOK };
  expect(lostDuringTest(true, INTEL, doubtful)).toEqual(first);
  const measured: AutoRecord = { renderer: INTEL, preset: 'high', measured: [{ preset: 'high', ms: 9 }], look: LOOK };
  expect(lostDuringTest(true, INTEL, measured)).toEqual(first);
  expect(lostDuringTest(false, INTEL)).toBeNull(); // Test again, or no test: nothing is saved
  expect(lostDuringTest(false, INTEL, first)).toBeNull();
  expect(testRecord(INTEL, desktop, [], null, LOOK)).toBeNull(); // and the aborted test's own [] saves nothing after it
});

test('settleWithin settles with the promise, or at the timeout, whichever is first, and clears its timer', async () => {
  expect(QUIET_TIMEOUT_MS).toBe(10_000);
  const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  const later = (fn: () => void, ms: number): (() => void) => {
    const t = { fn, ms, cancelled: false };
    timers.push(t);
    return () => {
      t.cancelled = true;
    };
  };
  const state = (p: Promise<void>) => {
    const s = { done: false };
    void p.then(() => (s.done = true));
    return s;
  };

  // The promise first: the timer is cleared.
  let settle!: () => void;
  const first = state(settleWithin(new Promise<void>((done) => (settle = done)), 500, later));
  await Promise.resolve();
  expect(first.done).toBe(false);
  expect(timers.map((t) => t.ms)).toEqual([500]);
  settle();
  await Promise.resolve();
  await Promise.resolve();
  expect(first.done).toBe(true);
  expect(timers[0].cancelled).toBe(true);

  // The timeout first: a promise that never settles does not hold it.
  const second = state(settleWithin(new Promise<void>(() => {}), 500, later));
  await Promise.resolve();
  expect(second.done).toBe(false);
  timers[1].fn();
  await Promise.resolve();
  await Promise.resolve();
  expect(second.done).toBe(true);

  // A promise that rejects has settled too: nothing throws, the timer is cleared.
  const third = state(settleWithin(Promise.reject(new Error('no')), 500, later));
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(third.done).toBe(true);
  expect(timers[2].cancelled).toBe(true);
});

test('autostamp: a test saves the look it measured, on every record it writes', () => {
  expect(testRecord(INTEL, desktop, [at('medium', 9, { gpu: true })], null, 4)).toEqual({
    renderer: INTEL, preset: 'medium', measured: [{ preset: 'medium', ms: 9, gpu: true }], look: 4,
  });
  expect(testRecord(INTEL, desktop, [at('medium', 2 * FRAME_FIT_MS, { cut: true })], null, 4)).toMatchObject({ confirm: true, look: 4 });
  expect(testRecord(SWIFT, desktop, [], null, 4)).toEqual({ renderer: SWIFT, preset: 'low', measured: [], look: 4 });
});

test('autostamp: a confirming test keeps an earlier answer only if it was measured under this look', () => {
  const prior: AutoRecord = { renderer: NVIDIA, preset: 'high', measured: [{ preset: 'high', ms: 15 }], confirm: true, look: 1 };
  const lower = [at('high', 40), at('medium', 15)];
  expect(testRecord(NVIDIA, desktop, lower, prior, 1)).toEqual({ renderer: NVIDIA, preset: 'high', measured: prior.measured, look: 1 });
  expect(testRecord(NVIDIA, desktop, lower, prior, 2)).toEqual({ renderer: NVIDIA, preset: 'medium', measured: [at('high', 40), at('medium', 15)].map(({ preset, ms }) => ({ preset, ms })), look: 2 });
  expect(testRecord(NVIDIA, desktop, lower, { ...prior, look: undefined }, 2)?.preset).toBe('medium');
});

test('autostamp: a test that crashes, loses its context or is stopped does not bring itself back on every start', () => {
  const look = 2;
  const stale: AutoRecord = { renderer: NVIDIA, preset: 'high', measured: [{ preset: 'high', ms: 9 }], look: 1 };
  expect(needsTest(stale, NVIDIA, 'auto', look)).toBe(true);
  expect(loadPlan(null, 'discrete', true).test).toBe(true);
  // It crashed: the next load saves Low, unmeasured, and tests nothing; the load after that finds nothing to measure.
  expect(loadPlan('test', 'discrete', true)).toEqual({ lower: false, autoLow: true, test: false });
  const crashed: AutoRecord = { renderer: NVIDIA, preset: 'low', measured: [] };
  expect(needsTest(crashed, NVIDIA, 'auto', look)).toBe(false);
  // Its context was lost: in doubt, the next load tests once more (compilehole item 4); lost again in that test, the
  // same record as the crash's, and nothing is tested after.
  const lost = lostDuringTest(true, NVIDIA);
  expect(needsTest(lost, NVIDIA, 'auto', look)).toBe(true);
  expect(loadPlan(null, 'discrete', needsTest(lost, NVIDIA, 'auto', look)).test).toBe(true);
  const lostAgain = lostDuringTest(true, NVIDIA, lost);
  expect(lostAgain).toEqual(crashed);
  expect(needsTest(lostAgain, NVIDIA, 'auto', look)).toBe(false);
  // The confirming test measures instead: a fresh answer, the loss's record no confirming prior (it has no look).
  const confirmed = testRecord(NVIDIA, desktop, [at('high', 9, { gpu: true })], lost, look);
  expect(confirmed).toEqual({ renderer: NVIDIA, preset: 'high', measured: [{ preset: 'high', ms: 9, gpu: true }], look });
  expect(needsTest(confirmed, NVIDIA, 'auto', look)).toBe(false);
  // Stopped (a run began, the page was hidden): nothing is saved and the stale record stands, as for a new chip: it is tried again next load.
  expect(testRecord(NVIDIA, desktop, [], stale, look)).toBeNull();
  // Finished: stamped, and done.
  const done = testRecord(NVIDIA, desktop, [at('high', 9, { gpu: true })], stale, look);
  expect(needsTest(done, NVIDIA, 'auto', look)).toBe(false);
});

test('autostamp: a load runs the test for a stale stamp only while the choice is Auto; a hand-picked choice and its record are left alone', () => {
  const stale: AutoRecord = { renderer: NVIDIA, preset: 'high', measured: [{ preset: 'high', ms: 9 }], look: 1 };
  const plan = (choice: Parameters<typeof needsTest>[2]): boolean => loadPlan(null, 'discrete', needsTest(stale, NVIDIA, choice, 2)).test;
  expect(plan('auto')).toBe(true);
  for (const choice of ['low', 'medium', 'high', 'ultra', 'custom'] as const) expect(plan(choice)).toBe(false);
  // Nothing is tested under a crash or on a software chip, stale or not.
  expect(loadPlan('high', 'discrete', needsTest(stale, NVIDIA, 'auto', 2)).test).toBe(false);
  expect(loadPlan(null, 'software', needsTest(stale, NVIDIA, 'auto', 2)).test).toBe(false);
});
