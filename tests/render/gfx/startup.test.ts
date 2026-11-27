import { expect, test } from 'vitest';
import type { Measured } from '../../../src/render/gfx/auto';
import type { Device } from '../../../src/render/gfx/settings';
import { StartOnce, loadPlan, lostDuringTest, testRecord, warmWhenIdle } from '../../../src/render/gfx/startup';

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

/** An idle queue run by hand, a graphics test that settles when told, and a log of what ran. */
function idleRig() {
  const queue: (() => void)[] = [];
  const log: string[] = [];
  let testing: Promise<void> | null = null;
  let settle = (): void => {};
  return {
    log,
    idle: (fn: () => void) => void queue.push(fn),
    testing: () => testing,
    warm: () => void log.push('warm'),
    /** The page goes idle once: the callbacks waiting then run. */
    goIdle: () => queue.splice(0).forEach((fn) => fn()),
    pending: () => queue.length,
    startTest: () => {
      testing = new Promise<void>((resolve) => (settle = resolve)).then(() => void (testing = null));
    },
    endTest: () => settle(),
  };
}

test('the start-up warm-up runs once, on idle, with no graphics test measuring', () => {
  const r = idleRig();
  warmWhenIdle(r.idle, r.testing, r.warm);
  expect(r.log).toEqual([]); // nothing before the page is idle
  r.goIdle();
  expect(r.log).toEqual(['warm']);
  r.goIdle();
  expect(r.log).toEqual(['warm']); // once
});

test('a graphics test measuring when the page goes idle is waited out; the warm-up comes on the idle after it', async () => {
  const r = idleRig();
  warmWhenIdle(r.idle, r.testing, r.warm);
  r.startTest();
  r.goIdle();
  expect(r.log).toEqual([]);
  expect(r.pending()).toBe(0); // it waits on the test, not on idle
  r.endTest();
  await Promise.resolve();
  await Promise.resolve();
  expect(r.log).toEqual([]); // not inside the test's settling either
  expect(r.pending()).toBe(1);
  r.startTest(); // another (Test again) began before the page was idle
  r.goIdle();
  expect(r.log).toEqual([]);
  r.endTest();
  await new Promise((resolve) => setTimeout(resolve, 0));
  r.goIdle();
  expect(r.log).toEqual(['warm']);
});

test('a context lost while the load test is marked counts as the test failing: Auto is Low, unmeasured (R18j)', () => {
  expect(lostDuringTest(true, INTEL)).toEqual({ renderer: INTEL, preset: 'low', measured: [] });
  expect(lostDuringTest(false, INTEL)).toBeNull(); // Test again, or no test: nothing is saved
  expect(testRecord(INTEL, desktop, [])).toBeNull(); // and the aborted test's own [] saves nothing after it
});
