import { autoCap, classifyRenderer, lostOnce, pickPreset, presetRank, type ChipClass, type Measured } from './auto';
import { isPhone, type AutoRecord, type Device, type ReadonlyAutoRecord } from './settings';

// What the game does about graphics as the page loads, and what it keeps of a test: decided here so it is tested in
// Node. Pure: no three.js, no DOM. main.ts carries it out.

/** What the load does, from what it found. */
export interface LoadPlan {
  /** A run's start crashed or hung last time: the settings go one preset lower, and the player is told. */
  lower: boolean;
  /** Auto saves Low without measuring for a phone, software graphics or a previous test crash. */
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
export function loadPlan(crash: string | null, chip: ChipClass, mustTest: boolean, device?: Device): LoadPlan {
  // The phone's Auto cap and floor are both Low. Leave the costly test available on request in Settings.
  const onlyLow = chip === 'software' || (device !== undefined && isPhone(device));
  return {
    lower: crash !== null && crash !== 'test',
    autoLow: crash === 'test' || (mustTest && onlyLow),
    test: mustTest && crash === null && !onlyLow,
  };
}

/**
 * The record's form of a measurement: its preset and time, and the graphics chip's flag (R22e) and the cut mark (R22s)
 * only when set.
 */
function kept({ preset, ms, gpu, cut }: Measured): AutoRecord['measured'][number] {
  const m: AutoRecord['measured'][number] = gpu ? { preset, ms, gpu: true } : { preset, ms };
  if (cut) m.cut = true;
  return m;
}

/** `r` saved again as it is: its marks, and a copy of what it measured. */
const asItWas = (r: ReadonlyAutoRecord): AutoRecord => ({ ...r, measured: r.measured.map((m) => ({ ...m })) });

/**
 * What a test saves for Auto (R18b): a software chip is Low without measuring; otherwise the preset picked from what was
 * measured. Null when the test was stopped before it measured anything: nothing is saved, the run uses the device's
 * cautious fallback (fallbackPreset), and the next load tests again.
 * - An answer two or more presets under the cap, or with a preset the deadline cut short, is in doubt: the record asks
 *   to be confirmed, and the next load tests again (R22d).
 * - `prior` is the record the test started from. When it asked to be confirmed (and is this chip's, and was measured
 *   under this same `look`), this test was the confirming one: the higher of the two answers is kept, with what that
 *   answer measured, and it asks no more. An answer from another look of the test is not kept: it measured other costs.
 * - `stopped`: the test was stopped part-way (R22s: Play, or the page hidden), and these are what it measured so far.
 *   It confirms nothing: its record always asks to be confirmed, and is marked `stopped`. Against a prior that asked,
 *   the lower of the two answers stands, and at a tie the prior: as it was saved, with what it measured, still asking.
 *   So does a first loss of the context's unmeasured Low (lostOnce), so that a loss in the next test is still the second
 *   in a row (R18j). Only a walk that finished clears a confirm.
 * - A prior a stop made (`stopped`) is never kept by the higher of the two: its walk never finished, so it is no first
 *   answer. The finished test's own answer stands, as if the prior had not asked, and asks to be confirmed by the rules
 *   above (two or more under the cap, or cut).
 * - Every record carries `look`, the stamp of the test scene that measured it (PROBE_LOOK), so Auto measures again when
 *   the test changes (needsTest).
 */
export function testRecord(
  renderer: string, d: Device, measured: readonly Measured[], prior: ReadonlyAutoRecord | null, look: number, stopped = false,
): AutoRecord | null {
  const chip = classifyRenderer(renderer);
  if (chip === 'software') return { renderer, preset: 'low', measured: [], look };
  if (measured.length === 0) return null;
  const preset = pickPreset(chip, d, measured);
  const record: AutoRecord = { renderer, preset, measured: measured.map(kept), look };
  const confirming = prior !== null && prior.confirm === true && prior.renderer === renderer && prior.look === look;
  if (stopped) {
    const asked = confirming || (prior !== null && lostOnce(prior, renderer));
    if (asked && presetRank(prior.preset) <= presetRank(preset)) return asItWas(prior);
    record.confirm = true;
    record.stopped = true;
    return record;
  }
  if (confirming && prior.stopped !== true) {
    return presetRank(prior.preset) > presetRank(preset) ? { renderer, preset: prior.preset, measured: prior.measured.map((m) => ({ ...m })), look } : record;
  }
  if (presetRank(autoCap(chip, d)) - presetRank(preset) >= 2 || measured.some((m) => m.cut)) record.confirm = true;
  return record;
}

/**
 * The graphics context was lost (R18j) while the load test is marked (`testMarked`). A loss alone says little of the
 * chip (a driver reset, Chrome restarting its GPU process), so the first is inconclusive (compilehole item 4): Auto is
 * saved as Low, unmeasured, for `renderer`, so this session draws Low, and asks to be confirmed, so the next load tests
 * again (needsTest). A loss in the test that confirms it, the second in a row (`prior`, the record the test started
 * from, is a first loss's for this chip: lostOnce), counts as the test failing, as a crash would: Low, unmeasured, and
 * asking nothing more, so the next load neither tests (and faults) again nor on any load after. Otherwise (Test again,
 * or no test) null: nothing is saved. Neither record measured anything, so it has no look and is never stale.
 */
export function lostDuringTest(testMarked: boolean, renderer: string, prior: ReadonlyAutoRecord | null = null): AutoRecord | null {
  if (!testMarked) return null;
  return prior !== null && lostOnce(prior, renderer) ? { renderer, preset: 'low', measured: [] } : { renderer, preset: 'low', measured: [], confirm: true };
}

/**
 * The load's own test (R22c, R22f). go() starts it once the page is quiet (the people loaded, or QUIET_TIMEOUT_MS on,
 * then an idle moment); not the first-start card. It only starts while the page is shown (`hidden`): a hidden page waits for shown(). A test the
 * hidden page stopped before it measured anything is not counted: it starts again at the next shown() (one that had
 * measured keeps what it measured, R22s, and has ended). cancel() (a run began) ends all of it, so a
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

/** The longest idleSlice waits for an idle slice: a page never idle still goes on. */
export const IDLE_SLICE_WAIT_MS = 200;

/**
 * Resolves in a task of its own for the next part of a staged warm-up: the page's next idle slice with
 * WARM_STEP_MIN_IDLE_MS left (one nearly spent waits for the next), at the latest IDLE_SLICE_WAIT_MS from the asking,
 * or the next task where the browser has no idle callbacks. The title paints between. The graphics test's steps are
 * given theirs the same way (gfx/probe).
 */
export function idleSlice(): Promise<void> {
  return new Promise<void>((go) => {
    if (typeof requestIdleCallback !== 'function') {
      setTimeout(go, 0);
      return;
    }
    const asked = performance.now();
    const wait = (): void => {
      const timeout = Math.max(1, IDLE_SLICE_WAIT_MS - (performance.now() - asked));
      requestIdleCallback((d) => (d.didTimeout || d.timeRemaining() >= WARM_STEP_MIN_IDLE_MS ? go() : wait()), { timeout });
    };
    wait();
  });
}

/**
 * A warm-up step: a build put off until first use, or the first part of one. A part that returns a function hands back
 * the rest of its work: that runs as a part of its own, at a later idle slice under the same rules, before the next
 * step (envLight's warmEnv: a bake's programs compiled in one slice, then each kind of its draws alone in one, so no
 * one slice waits on more than one first cost). One that returns nothing is the step's last.
 */
export type WarmStep = () => WarmStep | void;

/** The step lists already warming or warmed: a second call with one starts nothing, so no step runs twice. */
const warming = new WeakSet<readonly WarmStep[]>();

/**
 * Runs `steps` (the start-up builds put off until first use: WARM_STEPS) in order, one part per idle callback (`idle`),
 * so no one part holds the page for long:
 * - Never while the graphics test is measuring: a test running then (`testing`) is waited out, and the steps go on at
 *   the first idle after it settles, with no test running then either.
 * - A slice with under WARM_STEP_MIN_IDLE_MS left starts no part: it waits for the next one. With no slice (the
 *   setTimeout fallback) one part runs per callback.
 * - A step's part that hands back the rest of its work (WarmStep) has that run next, a part per callback, before the
 *   next step.
 * - A part that throws is warned of once, and the next step goes on (the rest of that one is dropped): the game builds
 *   what it skipped when first used.
 * - It ends after the last part, and a second call with the same steps does nothing, so no step runs twice.
 * `stepped` hears each part that finished, by its step's index, and its ms (the dev server logs them), outside the
 * part's try, once the next part is asked for.
 */
export function warmWhenIdle(
  idle: Idle,
  testing: () => Promise<unknown> | null,
  steps: readonly WarmStep[],
  stepped?: (index: number, ms: number) => void,
): void {
  if (warming.has(steps)) return;
  warming.add(steps);
  let next = 0;
  /** The rest of the step before `next`, handed back by its last part; null when that step is done. */
  let rest: WarmStep | null = null;
  const attempt = (slice?: IdleSlice): void => {
    const test = testing();
    if (test !== null) {
      const again = (): void => idle(attempt);
      void test.then(again, again);
      return;
    }
    if (slice && slice.timeRemaining() < WARM_STEP_MIN_IDLE_MS) return idle(attempt);
    const i = rest !== null ? next - 1 : next++;
    const part = rest ?? steps[i];
    rest = null;
    const start = performance.now();
    let ok = false;
    try {
      const more = part();
      if (typeof more === 'function') rest = more;
      ok = true;
    } catch (e) {
      console.warn(`[shiftwall] warm-up step ${i} failed; the game builds it when first used`, e);
    }
    const ms = performance.now() - start;
    if (rest !== null || next < steps.length) idle(attempt);
    // Outside the try (#21): a report that throws is its own bug, never called the step's failure.
    if (ok) stepped?.(i, ms);
  };
  if (steps.length > 0) idle(attempt);
}
