import { classifyRenderer, pickPreset, type ChipClass, type Measured } from './auto';
import type { AutoRecord, Device } from './settings';

// What the game does about graphics as the page loads, and what it keeps of a test: decided here so it is tested in
// Node. Pure: no three.js, no DOM. main.ts carries it out.

/** What the load does, from what it found. */
export interface LoadPlan {
  /** A run's start crashed or hung last time: the settings go one preset lower, and the player is told. */
  lower: boolean;
  /** Auto is saved as Low without measuring: the chip draws in software, or the last start crashed before Auto measured. */
  autoLow: boolean;
  /** Auto measures this computer (once the title is quiet). */
  test: boolean;
}

/**
 * `crashed`: the last start left its mark (crashedLastStart). `mustTest`: Auto has to measure (needsTest). A crash while
 * Auto still has to measure was the test's own, or a run's that began before the test had measured: Auto takes Low and
 * the test does not run by itself, so a test that brings the browser down cannot do it again on every load (R18f).
 * Test again stays. A software chip is never tested (R18b).
 */
export function loadPlan(crashed: boolean, chip: ChipClass, mustTest: boolean): LoadPlan {
  return {
    lower: crashed && !mustTest,
    autoLow: mustTest && (crashed || chip === 'software'),
    test: mustTest && !crashed && chip !== 'software',
  };
}

/**
 * What a finished test saves for Auto (R18b): a software chip is Low without measuring; otherwise the preset picked from
 * what was measured. Null when the test was stopped before it measured anything: nothing is saved, the run uses the
 * device's own preset, and the next load tests again.
 */
export function testRecord(renderer: string, d: Device, measured: readonly Measured[]): AutoRecord | null {
  const chip = classifyRenderer(renderer);
  if (chip === 'software') return { renderer, preset: 'low', measured: [] };
  if (measured.length === 0) return null;
  return { renderer, preset: pickPreset(chip, d, measured), measured: measured.map(({ preset, ms }) => ({ preset, ms })) };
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
 * Runs `start` once, at the first go(), unless cancel() came first. The load's test starts when the people have loaded
 * or the first-start card opens, whichever comes first, and never once a run has begun (R18h).
 */
export class StartOnce {
  private done = false;

  constructor(private readonly start: () => void) {}

  /** Neither started nor cancelled yet. */
  get waiting(): boolean {
    return !this.done;
  }

  go(): void {
    if (this.done) return;
    this.done = true;
    this.start();
  }

  cancel(): void {
    this.done = true;
  }
}

/**
 * Runs `warm` (the start-up builds put off until first use) once, when the page is next idle (`idle`), but never while
 * the graphics test is measuring: a test running then (`testing`) is waited out, and the warm-up comes at the first idle
 * after it settles, with no test running then either. So the test never times a frame that holds the warm-up.
 */
export function warmWhenIdle(idle: (fn: () => void) => void, testing: () => Promise<unknown> | null, warm: () => void): void {
  const attempt = (): void => {
    const test = testing();
    if (test === null) return warm();
    const again = (): void => idle(attempt);
    void test.then(again, again);
  };
  idle(attempt);
}
