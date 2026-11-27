import { autoCap, classifyRenderer, pickPreset, presetRank, type ChipClass, type Measured } from './auto';
import type { AutoRecord, Device, ReadonlyAutoRecord } from './settings';

// What the game does about graphics as the page loads, and what it keeps of a test: decided here so it is tested in
// Node. Pure: no three.js, no DOM. main.ts carries it out.

/** What the load does, from what it found. */
export interface LoadPlan {
  /** A run's start crashed or hung last time: the settings go one preset lower, and the player is told. */
  lower: boolean;
  /** Auto is saved as Low without measuring: the chip draws in software, or the load's test crashed last time. */
  autoLow: boolean;
  /** Auto measures this computer (once the title is quiet). */
  test: boolean;
}

/**
 * `crash`: what the last start's mark names when it was left (lastStartLabel), null when none (R22n). The test's own
 * crash ('test') takes Auto's record to Low, and the test does not run by itself, so a test that brings the browser
 * down cannot do it again on every load (R18f); Test again stays. Any other is a run's start, at the choice it names:
 * that lowers the settings once, whether Auto had measured or not, so an explicit preset never crashes twice. A crash
 * load tests nothing. `mustTest`: Auto has to measure (needsTest). A software chip is never tested (R18b).
 */
export function loadPlan(crash: string | null, chip: ChipClass, mustTest: boolean): LoadPlan {
  return {
    lower: crash !== null && crash !== 'test',
    autoLow: crash === 'test' || (mustTest && chip === 'software'),
    test: mustTest && crash === null && chip !== 'software',
  };
}

/** The record's form of a measurement: its preset and time, and the graphics chip's flag only when set (R22e). */
const kept = ({ preset, ms, gpu }: Measured): AutoRecord['measured'][number] => (gpu ? { preset, ms, gpu: true } : { preset, ms });

/**
 * What a finished test saves for Auto (R18b): a software chip is Low without measuring; otherwise the preset picked from
 * what was measured. Null when the test was stopped before it measured anything: nothing is saved, the run uses the
 * device's own preset, and the next load tests again.
 * - An answer two or more presets under the cap, or with a preset the deadline cut short, is in doubt: the record asks to
 *   be confirmed, and the next load tests again (R22d).
 * - `prior` is the record the test started from. When it asked to be confirmed (and is this chip's), this test was the
 *   confirming one: the higher of the two answers is kept, with what that answer measured, and it asks no more.
 */
export function testRecord(renderer: string, d: Device, measured: readonly Measured[], prior: ReadonlyAutoRecord | null): AutoRecord | null {
  const chip = classifyRenderer(renderer);
  if (chip === 'software') return { renderer, preset: 'low', measured: [] };
  if (measured.length === 0) return null;
  const preset = pickPreset(chip, d, measured);
  const record: AutoRecord = { renderer, preset, measured: measured.map(kept) };
  if (prior?.confirm && prior.renderer === renderer) {
    return presetRank(prior.preset) > presetRank(preset) ? { renderer, preset: prior.preset, measured: prior.measured.map((m) => ({ ...m })) } : record;
  }
  if (presetRank(autoCap(chip, d)) - presetRank(preset) >= 2 || measured.some((m) => m.cut)) record.confirm = true;
  return record;
}

/**
 * The graphics context was lost (R18j). While the load test is marked (`testMarked`), that counts as the test failing,
 * as a crash would: Auto is saved as Low, unmeasured, for `renderer`, so the next load does not test (and fault)
 * again. Otherwise (Test again, or no test) null: nothing is saved.
 */
export function lostDuringTest(testMarked: boolean, renderer: string): AutoRecord | null {
  return testMarked ? { renderer, preset: 'low', measured: [] } : null;
}

/**
 * The load's own test (R22c, R22f). go() starts it once the page is quiet (the people loaded, or QUIET_TIMEOUT_MS on,
 * then an idle moment); not the first-start card. It only starts while the page is shown (`hidden`): a hidden page waits for shown(). A test the
 * hidden page stopped is not counted: it starts again at the next shown(). cancel() (a run began) ends all of it, so a
 * run never waits on it and no test starts under a run. `pending` until it has ended or been cancelled: the card says
 * it is testing until then.
 */
export class LoadTest {
  private state: 'armed' | 'waitingShown' | 'running' | 'done' = 'armed';

  constructor(
    private readonly start: () => void,
    private readonly hidden: () => boolean,
  ) {}

  /** Not yet ended nor cancelled: waiting for quiet, for the page to be shown, or running. */
  get pending(): boolean {
    return this.state !== 'done';
  }

  /** The page is quiet: start, or wait for the page to be shown. Only the first call does anything. */
  go(): void {
    if (this.state === 'armed') this.startIfShown();
  }

  /** The page's visibility changed: a test waiting for it starts if the page is shown now. */
  shown(): void {
    if (this.state === 'waitingShown') this.startIfShown();
  }

  /** The test ended; `byHiding` when the page being hidden stopped it, which does not count: it waits to be shown again. */
  ended(byHiding: boolean): void {
    if (this.state !== 'running') return;
    this.state = byHiding ? 'waitingShown' : 'done';
  }

  cancel(): void {
    this.state = 'done';
  }

  private startIfShown(): void {
    if (this.hidden()) {
      this.state = 'waitingShown';
      return;
    }
    this.state = 'running';
    this.start();
  }
}

/** The longest the load's test, and Test again, wait for the people to load: a kit that never arrives must not hold them (R22c). */
export const QUIET_TIMEOUT_MS = 10_000;

/**
 * Settles when `p` settles (kept or broken) or after `ms`, whichever comes first, and then clears its timer. `later` is
 * the page's timer: it runs `fn` after `ms` and returns a cancel.
 */
export function settleWithin(p: Promise<unknown>, ms: number, later: (fn: () => void, ms: number) => () => void): Promise<void> {
  return new Promise<void>((done) => {
    const cancel = later(done, ms);
    const settled = (): void => {
      cancel();
      done();
    };
    p.then(settled, settled);
  });
}

/** A warm-up step starts only with at least this many ms of the idle slice left; with less it waits for the next slice. */
export const WARM_STEP_MIN_IDLE_MS = 4;

/** What an idle callback is handed: how many ms of the browser's idle slice are left (requestIdleCallback's deadline). */
export interface IdleSlice {
  timeRemaining(): number;
}

/** Calls `fn` when the page is next idle, with the slice where the browser has one (a setTimeout fallback has none). */
export type Idle = (fn: (slice?: IdleSlice) => void) => void;

/** The step lists already warming or warmed: a second call with one starts nothing, so no step runs twice. */
const warming = new WeakSet<readonly (() => void)[]>();

/**
 * Runs `steps` (the start-up builds put off until first use: WARM_STEPS) in order, one per idle callback (`idle`), so
 * no one step holds the page for long:
 * - Never while the graphics test is measuring: a test running then (`testing`) is waited out, and the steps go on at
 *   the first idle after it settles, with no test running then either.
 * - A slice with under WARM_STEP_MIN_IDLE_MS left starts no step: it waits for the next one. With no slice (the
 *   setTimeout fallback) one step runs per callback.
 * - A step that throws is warned of once, and the rest go on: the game builds what it skipped when first used.
 * - It ends after the last step, and a second call with the same steps does nothing, so no step runs twice.
 * `stepped` hears each step that finished and its ms (the dev server logs them), outside the step's try, once the next
 * step is asked for.
 */
export function warmWhenIdle(
  idle: Idle,
  testing: () => Promise<unknown> | null,
  steps: readonly (() => void)[],
  stepped?: (index: number, ms: number) => void,
): void {
  if (warming.has(steps)) return;
  warming.add(steps);
  let next = 0;
  const attempt = (slice?: IdleSlice): void => {
    const test = testing();
    if (test !== null) {
      const again = (): void => idle(attempt);
      void test.then(again, again);
      return;
    }
    if (slice && slice.timeRemaining() < WARM_STEP_MIN_IDLE_MS) return idle(attempt);
    const i = next++;
    const start = performance.now();
    let ok = false;
    try {
      steps[i]();
      ok = true;
    } catch (e) {
      console.warn(`[shiftwall] warm-up step ${i} failed; the game builds it when first used`, e);
    }
    const ms = performance.now() - start;
    if (next < steps.length) idle(attempt);
    // Outside the try (#21): a report that throws is its own bug, never called the step's failure.
    if (ok) stepped?.(i, ms);
  };
  if (steps.length > 0) idle(attempt);
}
