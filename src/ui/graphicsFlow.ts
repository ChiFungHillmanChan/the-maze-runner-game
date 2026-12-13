import type { KV, QualitySetting } from '../core/save';
import type { Measured } from '../render/gfx/auto';
import type { GraphicsController, ReadonlyAutoRecord } from '../render/gfx/controller';
import { buildFailedNotice } from '../render/gfx/copy';
import { START_OK_MS, markStarted, markStarting } from '../render/gfx/crashGuard';
import { PROBE_LOOK } from '../render/gfx/probe';
import { isPhone, presetOf, type Device } from '../render/gfx/settings';
import { LoadTest, QUIET_TIMEOUT_MS, lostDuringTest, settleWithin, testRecord } from '../render/gfx/startup';
import { TESTING_LINE, cardLine, type CardFacts } from './graphicsCard';

// The graphics test's orchestration: Auto tests this computer once the title is quiet, the very first start shows what
// it picked, Test again in Settings measures again, a lost graphics context pauses everything under a cover until it
// returns, and a run's start is marked so the next load sees a crash. main.ts builds it and wires the page to it; the
// page reaches it only through FlowDeps, so it is tested in Node.

/** A run, as the flow stops, starts and re-sizes it (Game fits as is). */
export interface FlowRun {
  stop(): void;
  start(): void;
  readonly view: { resize(): void };
}

/** What the flow works with: the page's parts, handed in by main.ts. */
export interface FlowDeps {
  kv: KV | null;
  graphics: GraphicsController;
  /** The graphics chip as the browser names it, read once. */
  rendererName: string;
  /** The chip's name for the player (chipName). */
  chip: string;
  device: Device;
  /** The old Graphics row's choice (core/save), for "kept". */
  legacyQuality: QualitySetting;
  /** Measures this computer (runProbe on the page's renderer and device); `signal` stops it, with what it measured so far (R22s). */
  probe(signal: AbortSignal): Promise<Measured[]>;
  /** Settles once the people have loaded, or failed to (R22c). */
  quiet: Promise<void>;
  title: { setStatus(text: string): void; clearStatus(text: string): void };
  card: { readonly isOpen: boolean; show(text: string, play: () => void, settings: () => void): void; setText(text: string): void; hide(): void };
  overlay: { lost(): void; restored(): void; gaveUp(reload: () => void): void };
  settings: { readonly isOpen: boolean; open(tab: 'graphics'): void };
  /** Covers Settings' panel while Test again measures (the test's scene draws on the page's one canvas behind it); main: `<html>`'s gfx-testing class. */
  testCover(on: boolean): void;
  /** The run now open, if any. */
  run(): FlowRun | null;
  page: { hidden(): boolean; exitPointerLock(): void; reload(): void };
  /** The page's next idle moment, or at the latest after `timeout` ms. */
  idle(fn: () => void, timeout: number): void;
  /** `fn` after `ms`; returns a cancel. */
  later(fn: () => void, ms: number): () => void;
  /** What the title says for good once the test's line goes (PEOPLE_FAILED once the kit failed); null for nothing. */
  standingLine(): string | null;
  /** The dev server: what the test measured. */
  log?(line: string): void;
}

export interface GraphicsFlow {
  /** guardContext's handlers. */
  readonly context: { lost(): void; restored(): void; gaveUp(): void };
  /** The test running now (it settles true when the page being hidden stopped it); null when none is. */
  readonly testing: Promise<boolean> | null;
  /** The load's test, once quiet; `enabled` false (no test planned, or the benchmark's page) cancels it. */
  armLoadTest(enabled: boolean): void;
  /** The page's visibilitychange: a load test waiting for the page to be shown starts. */
  visibilityChanged(): void;
  /** The page's pagehide: a reload or a closed tab is no crash. */
  pageHiding(): void;
  /** The Settings panel closed. */
  settingsClosed(): void;
  /** Settings' Test again. */
  testAgain(): Promise<void>;
  /** New Game and Continue on the title: `go` starts the run. */
  firstStart(go: () => void): void;
  refreshCard(): void;
  /**
   * A run is about to start from a menu (main.ts enterRun's gesture, a painted frame before its build): a test still
   * measuring stops now, with a run's start as the reason, so what the load's test measured is saved, and its mark
   * cleared, by the test's own end before the run builds (R22s). Nothing else: stopTests, at the build, does the rest.
   */
  stopMeasuring(): void;
  /** A run is starting (startRun's first lines): a test still running stops, and none starts again by itself. */
  stopTests(): void;
  /** Just before the run builds: its start is marked. */
  runBuilding(): void;
  /** The run is built: its mark clears after START_OK_MS. */
  runBuilt(): void;
  /** The run closed: a built run's mark still pending is cleared. */
  runClosed(): void;
  /** The run's build threw: one preset lower and the mark cleared; returns what the title says (the run did not start: the player is told so, not "last time"). */
  runFailed(): string;
}

/** How long the load's test waits at most for an idle moment once the people have loaded (R22c). */
const LOAD_TEST_IDLE_MS = 2000;
/** The reason a run's start aborts the test with (stopMeasuring, stopTests): the one abort whose measurements are kept (R22s). */
const RUN_STARTED = 'a run started';
/** A run that has drawn this many frames and then sees the page hide (a reload, a closed tab) did not hang (R22o). */
const RUN_ALIVE_FRAMES = 30;

export function createGraphicsFlow(deps: FlowDeps): GraphicsFlow {
  const { kv, graphics, rendererName, chip, device, title, card, overlay, settings, page } = deps;

  /**
   * Settles once the people have loaded or failed to, or QUIET_TIMEOUT_MS after the flow was built: a kit that never
   * arrives holds no test. One deadline for the load's test and every Test again, so a Test again does not wait a
   * fresh 10 s of its own, nor run beside the load's test.
   */
  const quietOrLate = settleWithin(deps.quiet, QUIET_TIMEOUT_MS, deps.later);

  /** Stops the test running now: a run starting, the context lost, or Settings closing on its Test again. Each test makes a new one. */
  let abort = new AbortController();
  /** The test running now (it settles true when the page being hidden stopped it); null when none is. */
  let testing: Promise<boolean> | null = null;
  /** While the graphics context is lost nothing is measured, and no run draws, until it comes back. */
  let contextLost = false;
  /** Whether the start mark is the load test's own, which the test clears when it ends; a run's start replaces it. */
  let testMarked = false;
  /** Whether Test again is waiting on the test now running: closing Settings stops it (R18d). */
  let testFromSettings = false;
  /** Cancels the timer that clears a run's start mark after START_OK_MS of it; null when none is pending. */
  let startOk: (() => void) | null = null;
  /** The session's frames drawn when the run now open was built: a run that has drawn some is not hung (R22o). */
  let runFrom = 0;
  /** Whether the context loss now under way was charged to the load's test (R18j), so its restore lowers nothing more. */
  let lossCharged = false;

  // A lost graphics context (a driver reset, the GPU out of memory, Chrome restarting its GPU process) pauses everything
  // under a cover. three.js rebuilds what it draws with once the context is back, one preset lower: for this session the
  // first time, saved from the second (R22j).
  const context = {
    lost: (): void => {
      contextLost = true;
      // Lost during the load test (R18j): Auto is Low, unmeasured, and the mark is cleared with it, so the next load
      // lowers nothing for a crash. A first loss is inconclusive: the next load tests again. A second in a row is the
      // test failing, as a crash would count it: the next load does not test (and fault) again (lostDuringTest).
      const failed = lostDuringTest(testMarked, rendererName, graphics.settings.auto);
      if (failed) {
        graphics.setAuto(failed);
        markStarted(kv);
        testMarked = false;
        lossCharged = true;
      }
      abort.abort(); // a test measuring a lost context could find a preset fits that does not (R18c); it saves nothing
      deps.run()?.stop();
      page.exitPointerLock(); // the mouse comes back, for Reload; the run sees it go and pauses
      overlay.lost();
    },
    restored: (): void => {
      contextLost = false;
      graphics.contextRestored(rendererName, lossCharged); // lowers, and says where it restarted
      lossCharged = false;
      overlay.restored();
      deps.run()?.start();
      refreshCard(); // a restore that lowered the preset: the first-start card, if up, names what it runs at now
    },
    gaveUp: (): void => overlay.gaveUp(() => page.reload()),
  };

  /** What the first-start card says now (R22c, R22f, R22g). */
  function cardFacts(): CardFacts {
    const s = graphics.settings;
    const auto = s.auto;
    const chosen = presetOf(s, graphics.autoPreset());
    const drawn = graphics.presetInForce();
    return {
      testing: loadTest.pending || testing !== null,
      phone: isPhone(device),
      measured: auto !== null && auto.renderer === rendererName && auto.measured.length > 0,
      stopped: auto !== null && auto.renderer === rendererName && auto.stopped === true,
      chip,
      preset: s.choice === 'custom' ? 'custom' : chosen,
      inForce: drawn === chosen ? null : drawn,
      source: s.choice === 'auto' ? 'auto' : s.choice === deps.legacyQuality ? 'kept' : 'yours', // the old row's High or Low, as it was
    };
  }

  /** The first-start card, if it is up, says what is so now. */
  function refreshCard(): void {
    if (card.isOpen) card.setText(cardLine(cardFacts()));
  }

  /**
   * Runs Auto's test, or joins the one running, and saves what it found (R18b); the card, if it is up, then names the
   * pick. `prior`: the record the load's test starts from, which may ask to be confirmed (R22d). `load`: it is the load's
   * own test, whose measurements a run's start (Play) or the page being hidden keeps when it stops it part-way (R22s), so
   * the run is never heavier than what it showed. Any other stop keeps nothing, as before: Test again's (Settings closed,
   * R18d, or the page hidden), and a lost context's (R18c: what it measured then may be wrong). It never starts while the
   * context is lost. Settles true when the page being hidden stopped it before it measured anything (R22f).
   */
  function runTest(prior: ReadonlyAutoRecord | null = null, load = false): Promise<boolean> {
    if (testing) return testing;
    if (contextLost) return Promise.resolve(false);
    abort = new AbortController();
    const signal = abort.signal;
    testing = deps
      .probe(signal)
      .then((found) => {
        // A microtask of the task the test ended in, so the signal and the page say whether a stop ended it.
        const stopped = signal.aborted || page.hidden();
        const keep = !stopped || (load && (!signal.aborted || signal.reason === RUN_STARTED));
        const measured = keep ? found : [];
        if (import.meta.env.DEV && deps.log) {
          // k: the draws a frame a chip time was measured at (gfx/probe's busyDraws), when the result says.
          const each = found.map((m) => `${m.preset} ${m.ms.toFixed(2)} ms${m.gpu ? ' (graphics chip)' : ''}${m.k !== undefined ? ` (k ${m.k})` : ''}${m.cut ? ' (cut short)' : ''}`);
          deps.log(`graphics test measured: ${each.join(', ') || 'nothing (stopped)'}${keep ? '' : ' (stopped: not kept)'}`);
        }
        const record = testRecord(rendererName, device, measured, prior, PROBE_LOOK, stopped); // a stop confirms nothing (R22s)
        if (record) graphics.setAuto(record);
        return measured.length === 0 && !signal.aborted && page.hidden();
      })
      .catch((e: unknown) => {
        console.warn('[shiftwall] the graphics test failed; Auto keeps what it had', e);
        return false;
      })
      .finally(() => {
        testing = null;
        refreshCard();
      });
    return testing;
  }

  /**
   * The load's test (R22c, R22f): once the people have loaded (or QUIET_TIMEOUT_MS on) and the page has had an idle moment; never once a run has
   * begun, and only while the page is shown. A test the hidden page stopped before it measured anything runs again once
   * it is shown; one that had measured keeps what it measured (R22s) and has ended. Its start is
   * marked like a run's, so a test that brings the browser down is not run again by itself (R18f). A record asking to be
   * confirmed is the prior it confirms (R22d).
   */
  const loadTest = new LoadTest(() => {
    markStarting(kv, 'test');
    testMarked = true;
    title.setStatus(TESTING_LINE);
    void runTest(graphics.settings.auto, true).then((byHiding) => {
      if (testMarked) markStarted(kv);
      testMarked = false;
      loadTest.ended(byHiding);
      if (!loadTest.pending) {
        const standing = deps.standingLine(); // the test's line had replaced it, and it still holds
        if (standing !== null) title.setStatus(standing);
        else title.clearStatus(TESTING_LINE);
      }
      refreshCard();
    });
  }, () => page.hidden());

  /**
   * Test again in Settings (R18d): once the page is quiet, runs the test, or joins the one running. A run stops drawing
   * while it measures, as both draw with the one renderer; after, the same run if still open takes its size afresh (the
   * test puts back the size it found, undoing a resize meanwhile) and draws again.
   */
  async function testAgain(): Promise<void> {
    testFromSettings = true;
    try {
      await quietOrLate;
      if (!settings.isOpen) return; // closed while the people loaded
      const run = deps.run();
      deps.testCover(true); // the test's scene must not show through the panel (M18)
      try {
        run?.stop();
        await runTest();
      } finally {
        deps.testCover(false);
        if (run && run === deps.run()) {
          run.view.resize();
          if (!contextLost) run.start(); // else it draws again once the context is back
        }
      }
    } finally {
      testFromSettings = false;
    }
  }

  /**
   * New Game and Continue on the title: on the very first start the Graphics card comes first (design §6.3). It does not
   * start the test (R22c): it says "Testing your graphics…" until the load's test answers.
   */
  function firstStart(go: () => void): void {
    if (graphics.settings.firstRunDone) return go();
    card.show(
      cardLine(cardFacts()),
      () => {
        graphics.markFirstRunDone();
        card.hide();
        go(); // a test still running stops there: the run takes what it measured (R22s), or with nothing the cautious fallback
      },
      () => settings.open('graphics'),
    );
  }

  return {
    context,
    get testing() {
      return testing;
    },
    armLoadTest(enabled: boolean): void {
      if (!enabled) return loadTest.cancel();
      void quietOrLate.then(() => deps.idle(() => loadTest.go(), LOAD_TEST_IDLE_MS));
    },
    visibilityChanged: () => loadTest.shown(),
    // A reload or a closed tab while the load test runs is no crash (R18k), nor one under a run that has drawn frames
    // (R22o): a page that reaches pagehide was not hung. A hang or a crashed tab never gets here.
    pageHiding(): void {
      if (testMarked) {
        markStarted(kv);
        testMarked = false;
      }
      if (startOk && graphics.framesDrawn - runFrom >= RUN_ALIVE_FRAMES) {
        startOk();
        startOk = null;
        markStarted(kv);
      }
    },
    settingsClosed(): void {
      if (testFromSettings) abort.abort(); // closing Settings stops its Test again (R18d)
      refreshCard(); // the first-start card under it names what the player chose there (R22g)
    },
    testAgain,
    firstStart,
    refreshCard,
    stopMeasuring(): void {
      abort.abort(RUN_STARTED);
    },
    stopTests(): void {
      abort.abort(RUN_STARTED); // what the load's test measured so far is kept (R22s)
      loadTest.cancel();
      testMarked = false; // the run's start mark replaces the test's
    },
    runBuilding: () => markStarting(kv, graphics.settings.choice),
    runBuilt(): void {
      runFrom = graphics.framesDrawn;
      startOk = deps.later(() => {
        startOk = null;
        markStarted(kv);
      }, START_OK_MS);
    },
    // A run closed before its START_OK_MS ended as it should, which is no crash.
    runClosed(): void {
      if (startOk) {
        startOk();
        startOk = null;
        markStarted(kv);
      }
    },
    // A run's build threw (R22m): the settings go one preset lower (never heavier in any setting), and the mark is
    // cleared as dealt with.
    runFailed(): string {
      const notice = buildFailedNotice(graphics.lowerOne(rendererName));
      markStarted(kv); // dealt with: the next load does not lower again
      return notice;
    },
  };
}
