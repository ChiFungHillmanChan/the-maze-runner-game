import { AudioEngine } from './audio/audio';
import { seedFromText } from './core/rng';
import {
  deathSave, exportText, hasLegacySave, importSave, loadSettings, loadSlot, saveSettings, saveSlot, slotSummaries, slotSummary, type KV, type SaveData,
} from './core/save';
import * as bench from './dev/bench'; // dev only: its uses sit behind import.meta.env.DEV, so a production build drops it
import * as drill from './dev/drill'; // dev only, the same way
import { Game } from './game/Game';
import { deathReload, type DeathReload } from './game/runFlow';
import { pressEndsTouch, touchModeAtLoad, touchModeWanted } from './game/touch';
import { BODY_IDS } from './people/bodies';
import { WARM_STEPS } from './people/warm';
import { KIT_URL } from './render/baked/kitUrl';
import { chipName, classifyRenderer, fallbackPreset, needsTest } from './render/gfx/auto';
import { guardContext } from './render/gfx/contextGuard';
import { GraphicsController, type ReadonlyAutoRecord } from './render/gfx/controller';
import { crashNotice } from './render/gfx/copy';
import { START_OK_MS, lastStartLabel, markStarted, markStarting } from './render/gfx/crashGuard';
import { rendererString, runProbe } from './render/gfx/probe';
import { loadGraphics, presetOf, type Device } from './render/gfx/settings';
import { LoadTest, loadPlan, lostDuringTest, testRecord, warmWhenIdle } from './render/gfx/startup';
import { PEOPLE_FAILED, loadKit, yieldToBrowser } from './render/kitLoad';
import { createRenderer } from './render/scene';
import { debugRequested } from './ui/controls';
import { FpsCounter } from './ui/fpsCounter';
import { goFullscreenLandscape } from './ui/fullscreen';
import { GraphicsCard, GraphicsOverlay, SOFTWARE_NOTICE, TESTING_LINE, cardLine, type CardFacts } from './ui/graphicsCard';
import { testedLine } from './ui/graphicsMenu';
import { EndScreen, IMPORT_NOT_STORED, IMPORT_REFUSED, PauseMenu, SettingsPanel, TitleScreen, downloadText, exportFileName } from './ui/menus';
import { RotateGate } from './ui/rotateGate';
import './ui/styles.css';

// The session: the title screen, then runs, each in one of the save slots, ending on the end screen or quitting to the
// title; a death starts the run again from its slot's last save. One renderer and one AudioEngine serve every run, as
// a page only gets so many WebGL contexts (ruling R19). Around them, graphics: a start that crashed last time comes back
// a preset lower, Auto tests this computer once the title is quiet, the very first start shows what it picked, and a
// lost graphics context pauses everything under a cover until it returns.

/** localStorage, or null where the browser blocks it: even reading the property can throw. */
function storage(): KV | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A random new-game seed: one of the two places randomness outside the seed is allowed. */
const randomSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0];

const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;
const kv = storage();
const settings = loadSettings(kv);
/**
 * Touch controls: on a finger-first device or with ?touch=1 for the session; otherwise from a first touch, until a
 * mouse press turns them off again (touch.ts pressEndsTouch).
 */
// The dev benchmark (?bench=1, dev server only) plays with touch mode's engagement, for want of a pointer lock in a headless
// browser; graphics still sees a desktop (device below). It overwrites this profile's graphics settings and save slot 3,
// never slots 1 and 2: run it only on a throwaway profile, as scripts/bench.sh does.
const benchPage = import.meta.env.DEV && /[?&]bench=1\b/.test(location.search);
let touchMode = touchModeAtLoad(
  touchModeWanted({ coarse: matchMedia('(pointer: coarse)').matches, search: benchPage ? '?touch=1' : location.search }),
);
const touchOn = (): boolean => touchMode !== 'off';
/**
 * The device as graphics sees it, decided once at load: touch mode then, and the screen's short side in CSS px whichever
 * way it is held (a tablet or a phone). Touch mode coming on or off later changes the controls only.
 */
const device: Device = benchPage
  ? bench.benchDevice(Math.min(screen.width, screen.height), Math.min(innerWidth, innerHeight)) // never touch, never a phone's size
  : { touch: touchOn(), shortSide: Math.min(screen.width, screen.height) };
/**
 * Auto's preset until the test has measured this computer: by the device alone until the renderer exists, then by the
 * graphics chip too (R18i).
 */
let fallback = fallbackPreset(classifyRenderer(''), device);
let game: Game | null = null;
/** Dev only: the context-loss drill (?drill=lose-context) runs once, in the first run of the page. */
let drillOnce = true;
/** The Graphics settings, and this session's steps to keep the game smooth. A first start carries the old Graphics row over. */
const graphics = new GraphicsController(kv, loadGraphics(kv, device, settings.quality, fallback), device, () => fallback, (text) => notify(text));
/** What the last start was, if it crashed or hung ('test', or the choice a run started at): read before anything marks this one. */
const crashLabel = lastStartLabel(kv);
const crashed = crashLabel !== null;
// Smoothing is fixed with the WebGL context (one renderer per session), so a change to it waits for a restart. After a
// crash this session draws without it: the context is the one part a lower preset cannot change until the next load.
const renderer = createRenderer(app, graphics.effective().smoothing && !crashed);
/** The graphics chip as the browser names it, read once: the browser does not change it within a session. */
const rendererName = rendererString(renderer);
const chipClass = classifyRenderer(rendererName);
const chip = chipName(rendererName);
fallback = fallbackPreset(chipClass, device);
graphics.refreshAuto(); // Auto with nothing measured follows the better guess (an integrated chip: Medium, not High)
const plan = loadPlan(crashLabel, chipClass, needsTest(graphics.settings.auto, rendererName));
/** What the title says first: why the graphics went down, or how to give the game the graphics card. */
let loadNotice = '';
if (plan.lower) loadNotice = crashNotice(graphics.lowerOne(rendererName)); // a run's start: that choice, once (R22n)
if (plan.autoLow) {
  graphics.setAuto({ renderer: rendererName, preset: 'low', measured: [] });
  if (crashLabel === 'test' && graphics.settings.choice === 'auto') loadNotice = crashNotice('low'); // otherwise nothing it draws changed
}
if (crashed) markStarted(kv); // dealt with: the next load does not lower again (R18a)
if (chipClass === 'software') {
  graphics.capSession('low'); // whatever the choice, for this session only: a real graphics card gets the choice back (R22k)
  loadNotice = SOFTWARE_NOTICE;
}
const audio = new AudioEngine();
audio.setMaster(settings.volume);
/**
 * The people's figures load from page start, once for every run, and never hold up the click that starts one (ruling
 * C8): a run shows them once they are in. They are the baked kit (render/kitLoad), one file. A failed load is said
 * here, once; the runs play on without them.
 */
const characters = loadKit(KIT_URL, BODY_IDS, yieldToBrowser, import.meta.env.DEV
  ? (t) => console.info(`[shiftwall] kit: ${t.steps} steps, longest ${t.longestMs.toFixed(1)} ms, ${Math.round(t.totalMs)} ms in all`)
  : undefined);
/** Whether the people could not be loaded: the title keeps saying so (PEOPLE_FAILED). */
let peopleFailed = false;
// A missing or broken kit is neither a crash the crash guard lowers the preset for nor a startFailed: it is no graphics
// crash, and a lower preset would not bring the file back. The console names the URL and the reason (a KitError).
characters.catch((e: unknown) => {
  console.error('[shiftwall] the people could not be loaded; runs go on without them', e);
  peopleFailed = true;
  notify(PEOPLE_FAILED);
});
/**
 * Settles once the people have loaded, or failed to, so nothing measures before (R22c). It waits for the kit's download,
 * which runs off the main thread, and its decode steps of 8 ms or less (on the M5), not the seconds the GLBs' parse took.
 */
const quiet = characters.then(
  () => {},
  () => {},
);
/** The slot the run plays in: its dawn saves go there, a death reloads from it, Export save downloads it. */
let slot = 1;

/** Stops the test running now: a run starting, the context lost, or Settings closing on its Test again. Each test makes a new one. */
let abort = new AbortController();
/** The test running now (it settles true when the page being hidden stopped it); null when none is. */
let testing: Promise<boolean> | null = null;
/** How long the load's test waits at most for an idle moment once the people have loaded (R22c). */
const LOAD_TEST_IDLE_MS = 2000;
/** While the graphics context is lost nothing is measured, and no run draws, until it comes back. */
let contextLost = false;
/** Whether the start mark is the load test's own, which the test clears when it ends; a run's start replaces it. */
let testMarked = false;
/** Whether Test again is waiting on the test now running: closing Settings stops it (R18d). */
let testFromSettings = false;
/** The timer that clears a run's start mark after START_OK_MS of it; 0 when none is pending. */
let startOk = 0;
/** The session's frames drawn when the run now open was built: a run that has drawn some is not hung (R22o). */
let runFrom = 0;
/** A run that has drawn this many frames and then sees the page hide (a reload, a closed tab) did not hang (R22o). */
const RUN_ALIVE_FRAMES = 30;
/** Whether the context loss now under way was charged to the load's test (R18j), so its restore lowers nothing more. */
let lossCharged = false;

const settingsPanel = new SettingsPanel(
  ui,
  settings,
  (s) => {
    saveSettings(kv, s);
    audio.setMaster(s.volume);
  },
  graphics,
  // The screen's size in device pixels, read each time the tab is drawn: the window may have moved to another screen.
  () => ({
    name: `${chip} · ${Math.round(screen.width * devicePixelRatio)} × ${Math.round(screen.height * devicePixelRatio)}`,
    line: testedLine(graphics.settings.auto),
  }),
  testAgain,
  debugRequested(location.search),
  () => {
    if (testFromSettings) abort.abort(); // closing Settings stops its Test again (R18d)
    refreshCard(); // the first-start card under it names what the player chose there (R22g)
  },
);
const title = new TitleScreen(ui, {
  newGame: (s, text) => firstStart(() => startRun(s, seedFromText(text) ?? randomSeed())),
  continueGame: (s) =>
    firstStart(() => {
      const save = loadSlot(kv, s);
      if (save) startRun(s, save.seed, save);
      else title.show(hasLegacySave(kv)); // the save went bad since the title came up
    }),
  importFile: (s, text) => {
    const got = importSave(text); // a refused file never touches the slot (Review Focus 3)
    if (!got) return IMPORT_REFUSED;
    return saveSlot(kv, s, got.save, got.marks) ? null : IMPORT_NOT_STORED;
  },
  slots: () => slotSummaries(kv),
  settings: () => settingsPanel.open(),
});
const card = new GraphicsCard(ui);
const overlay = new GraphicsOverlay(ui);
const pause = new PauseMenu(ui, {
  resume: () => {
    audio.unlock(); // first: iOS can leave the sound 'interrupted' after an app switch, and full screen may use the tap up
    fullscreenOnTouch();
    game?.requestLock(); // engages in touch mode; a lock refusal (Chrome's re-lock cooldown) leaves the menu up
  },
  settings: () => {
    pause.hide();
    settingsPanel.open();
  },
  exportSave: () => {
    // The run's last save as it holds it, so Export works even where storage refused the save or is blocked.
    if (!game) return;
    const save = game.lastSave;
    downloadText(document, exportFileName(slotSummary(slot, save)), exportText(save, game.ui.journal.marks));
  },
  quit: () => toTitle(),
});
const end = new EndScreen(ui, {
  newGame: () => startRun(slot, seedFromText(title.seedText) ?? randomSeed()), // the slot the won run cleared
  title: () => toTitle(),
});

/** Touch mode is landscape only: held upright, the card is up and the run lets go of the player (so it pauses). */
const gate = new RotateGate(ui, touchOn, (up) => game?.setUpright(up));

/** Show frame rate: the frames the renderer draws, whatever draws them. */
const fps = new FpsCounter(ui, () => graphics.framesPlayed); // frames of play, not the renderer's (R22q)
const showFps = (): void => fps.setVisible(graphics.effective().showFps);
graphics.subscribe(showFps);
showFps();

/** A word to the player (R18e): a toast during a run, else the title's status line, which it replaces. */
function notify(text: string): void {
  if (import.meta.env.DEV) console.info(`[shiftwall] ${text}`);
  if (game) game.ui.notify(text);
  else title.setStatus(text);
}

// A lost graphics context (a driver reset, the GPU out of memory, Chrome restarting its GPU process) pauses everything
// under a cover. three.js rebuilds what it draws with once the context is back, one preset lower: for this session the
// first time, saved from the second (R22j).
guardContext(renderer.domElement, {
  lost: () => {
    contextLost = true;
    // Lost during the load test: the test failed, as a crash would count it (R18j). Auto is Low, unmeasured, and the
    // mark is cleared with it, so the next load neither tests (and faults) again nor lowers again for a crash.
    const failed = lostDuringTest(testMarked, rendererName);
    if (failed) {
      graphics.setAuto(failed);
      markStarted(kv);
      testMarked = false;
      lossCharged = true;
    }
    abort.abort(); // a test measuring a lost context could find a preset fits that does not (R18c); it saves nothing
    game?.stop();
    document.exitPointerLock(); // the mouse comes back, for Reload; the run sees it go and pauses
    overlay.lost();
  },
  restored: () => {
    contextLost = false;
    graphics.contextRestored(rendererName, lossCharged); // lowers, and says where it restarted
    lossCharged = false;
    overlay.restored();
    game?.start();
  },
  gaveUp: () => overlay.gaveUp(() => location.reload()),
});

/** What the first-start card says now (R22c, R22f, R22g). */
function cardFacts(): CardFacts {
  const s = graphics.settings;
  const auto = s.auto;
  return {
    testing: loadTest.pending || testing !== null,
    measured: auto !== null && auto.renderer === rendererName && auto.measured.length > 0,
    chip,
    preset: s.choice === 'custom' ? 'custom' : presetOf(s, graphics.autoPreset()),
    source: s.choice === 'auto' ? 'auto' : s.choice === settings.quality ? 'kept' : 'yours', // the old row's High or Low, as it was
  };
}

/** The first-start card, if it is up, says what is so now. */
function refreshCard(): void {
  if (card.isOpen) card.setText(cardLine(cardFacts()));
}

/**
 * Runs Auto's test, or joins the one running, and saves what it found (R18b); the card, if it is up, then names the
 * pick. `prior`: the record the load's test starts from, which may ask to be confirmed (R22d). It never starts while
 * the context is lost. Settles true when the page being hidden stopped it before it measured anything (R22f).
 */
function runTest(prior: ReadonlyAutoRecord | null = null): Promise<boolean> {
  if (testing) return testing;
  if (contextLost) return Promise.resolve(false);
  abort = new AbortController();
  const signal = abort.signal;
  testing = runProbe(renderer, device, signal)
    .then((measured) => {
      if (import.meta.env.DEV) {
        const each = measured.map((m) => `${m.preset} ${m.ms.toFixed(2)} ms${m.gpu ? ' (graphics chip)' : ''}${m.cut ? ' (cut short)' : ''}`);
        console.info(`[shiftwall] graphics test measured: ${each.join(', ') || 'nothing (stopped)'}`);
      }
      const record = testRecord(rendererName, device, measured, prior);
      if (record) graphics.setAuto(record);
      return measured.length === 0 && !signal.aborted && document.hidden;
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
 * The load's test (R22c, R22f): once the people have loaded and the page has had an idle moment; never once a run has
 * begun, and only while the page is shown. A test the hidden page stopped runs again once it is shown. Its start is
 * marked like a run's, so a test that brings the browser down is not run again by itself (R18f). A record asking to be
 * confirmed is the prior it confirms (R22d).
 */
const loadTest = new LoadTest(() => {
  markStarting(kv, 'test');
  testMarked = true;
  title.setStatus(TESTING_LINE);
  void runTest(graphics.settings.auto).then((byHiding) => {
    if (testMarked) markStarted(kv);
    testMarked = false;
    loadTest.ended(byHiding);
    if (!loadTest.pending) {
      if (peopleFailed) title.setStatus(PEOPLE_FAILED); // the test's line had replaced it, and it still holds
      else title.clearStatus(TESTING_LINE);
    }
    refreshCard();
  });
}, () => document.hidden);
if (!plan.test || benchPage) loadTest.cancel(); // the benchmark starts its own run, and times nothing the test would load
void quiet.then(() => onIdle(() => loadTest.go(), LOAD_TEST_IDLE_MS));
document.addEventListener('visibilitychange', () => loadTest.shown());
// A reload or a closed tab while the load test runs is no crash (R18k), nor one under a run that has drawn frames
// (R22o): a page that reaches pagehide was not hung. A hang or a crashed tab never gets here.
addEventListener('pagehide', () => {
  if (testMarked) {
    markStarted(kv);
    testMarked = false;
  }
  if (startOk && graphics.framesDrawn - runFrom >= RUN_ALIVE_FRAMES) {
    window.clearTimeout(startOk);
    startOk = 0;
    markStarted(kv);
  }
});

/**
 * Test again in Settings (R18d): once the page is quiet, runs the test, or joins the one running. A run stops drawing
 * while it measures, as both draw with the one renderer; after, the same run if still open takes its size afresh (the
 * test puts back the size it found, undoing a resize meanwhile) and draws again.
 */
async function testAgain(): Promise<void> {
  testFromSettings = true;
  try {
    await quiet;
    if (!settingsPanel.isOpen) return; // closed while the people loaded
    const run = game;
    run?.stop();
    try {
      await runTest();
    } finally {
      if (run && run === game) {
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
      go(); // a test still running stops there: the run takes the device's preset
    },
    () => settingsPanel.open('graphics'),
  );
}

/**
 * Everything follows touch mode: the menus, the run and <html>'s touch-input class (text selection and the long-press
 * callout are off only then, so desktop text selects as before), and the rotate card.
 */
function showTouch(on: boolean): void {
  document.documentElement.classList.toggle('touch-input', on);
  pause.setTouch(on);
  title.setTouch(on);
  settingsPanel.setTouch(on);
  game?.setTouch(on);
  gate.check(); // touch mode held upright puts the card up; desktop play takes it down
}
showTouch(touchOn());

/**
 * A first touch turns touch mode on, until a mouse press: an iPad with a keyboard still gets the touch controls, and a
 * touchscreen laptop tapped once gets its mouse back.
 */
function onFirstTouch(): void {
  document.removeEventListener('touchstart', onFirstTouch, true);
  touchMode = 'late';
  showTouch(true);
  document.addEventListener('pointerdown', onPress, true);
}
/** In a late touch mode, a mouse press goes back to desktop play, and the next touch turns touch mode on again. */
function onPress(e: PointerEvent): void {
  if (!pressEndsTouch(touchMode, e.pointerType)) return;
  document.removeEventListener('pointerdown', onPress, true);
  touchMode = 'off';
  showTouch(false);
  armFirstTouch();
}
function armFirstTouch(): void {
  document.addEventListener('touchstart', onFirstTouch, { capture: true, passive: true });
}
if (touchMode === 'off') armFirstTouch();
// iOS Safari pinch-zooms past the viewport's user-scalable=no; its own gesture events can be refused.
document.addEventListener('gesturestart', (e) => e.preventDefault());

/** Start and Resume in touch mode: full screen and a landscape lock where the browser allows, in the tap's gesture. */
function fullscreenOnTouch(): void {
  if (touchOn()) void goFullscreenLandscape(document);
}

/**
 * A run in `runSlot`: Continue's `save`, or with none a New Game on `seed`, which writes its own start save there.
 * `reload`: a death's reload, which fades in from the death's black with the map's marks as drawn, and carries whether
 * the run has warned of a refused save and whether storage refused the death's own save (R18). Call from a click or
 * tap: sound, the pointer lock and full screen all need the user gesture. In touch mode the run engages, unless the
 * rotate card is up.
 */
function startRun(runSlot: number, seed: number, save: SaveData | null = null, reload: DeathReload | null = null): void {
  // First, a test still running stops and gives the renderer back as it found it (Review Focus 3); this session tests
  // no more by itself, and Auto stays on the device's preset until the next load.
  abort.abort();
  loadTest.cancel();
  testMarked = false; // the run's start mark replaces the test's
  audio.unlock(); // before full screen, whose request can use up the tap's user activation on iPad
  fullscreenOnTouch();
  closeRun();
  title.hide();
  title.setStatus('');
  card.hide();
  end.hide();
  settingsPanel.hide();
  slot = runSlot;
  // The start is marked before the run builds its scene, and cleared once it is built and START_OK_MS have passed: a
  // mark still there on the next load means it crashed or hung. A build that throws is that crash, now (R22m).
  markStarting(kv, graphics.settings.choice);
  try {
    buildRun(runSlot, seed, save, reload);
  } catch (e) {
    startFailed(e);
    return;
  }
  const run = game!;
  runFrom = graphics.framesDrawn;
  startOk = window.setTimeout(() => {
    startOk = 0;
    markStarted(kv);
  }, START_OK_MS);
  run.setUpright(gate.isOpen);
  run.start();
  run.requestLock();
  if (import.meta.env.DEV) {
    console.log(`[shiftwall] seed ${seed}`);
    (window as unknown as { game: Game | null }).game = run;
    // ?drill=lose-context: the first run's context is lost 5 s in and given back 2 s later (once per page load).
    if (drillOnce && drill.drillRequested(location.search) === 'lose-context') {
      drillOnce = false;
      drill.loseContextSoon(renderer.getContext());
    }
  }
}

/** Builds the run startRun describes, as `game`, with graphics applied to it; throws as its build does. */
function buildRun(runSlot: number, seed: number, save: SaveData | null, reload: DeathReload | null): void {
  game = new Game({
    uiRoot: ui, renderer, audio, seed, save, slot: runSlot, reload, kv, settings, touch: touchOn(), graphics, characters,
    hooks: {
      menuOpen: () => settingsPanel.isOpen || title.isOpen,
      onPause: (reason) => (reason === 'focus' ? pause.show(seed) : pause.hide()),
      onEnd: (summary) => end.show(summary),
      // Death (spec §9): the run's own last save, held in memory, with one more catch; storage is only written to.
      // The reload is the same run, so whether it has warned of a refused save goes with it: it warns once (M5), and
      // a refused write of the death's own save warns as a dawn's would (R18).
      onDeath: (last, marks) => {
        const { save: next, stored } = deathSave(kv, runSlot, last, marks);
        startRun(runSlot, next.seed, next, deathReload(stored, marks, game?.saveWarned ?? false));
      },
    },
  });
  graphics.attach(game.view); // Graphics changes apply to the run at once
}

/**
 * A run's build threw (R22m): as a crash would count it, but now, and never a blank page. What was built goes, the
 * settings go one preset lower (never heavier in any setting), the mark is cleared as dealt with, and the title says so.
 */
function startFailed(e: unknown): void {
  console.error('[shiftwall] the run could not be built; graphics go one preset lower', e);
  try {
    closeRun();
  } catch (err) {
    console.warn('[shiftwall] what was built of the run could not be freed', err);
    game = null;
  }
  const notice = crashNotice(graphics.lowerOne(rendererName));
  markStarted(kv); // dealt with: the next load does not lower again
  toTitle();
  notify(notice);
}

function closeRun(): void {
  // A run closed before its START_OK_MS ended as it should, which is no crash.
  if (startOk) {
    window.clearTimeout(startOk);
    startOk = 0;
    markStarted(kv);
  }
  graphics.attach(null);
  game?.dispose();
  game = null;
  fps.clear(); // the next reading is of the next run's play
  pause.hide();
  if (import.meta.env.DEV) (window as unknown as { game: Game | null }).game = null;
}

function toTitle(): void {
  closeRun();
  end.hide();
  settingsPanel.hide();
  title.show(hasLegacySave(kv));
}

toTitle();
if (loadNotice) notify(loadNotice);

/**
 * The page's next idle moment, or the next task where the browser has no idle callback (Safari). `timeout`: at the
 * latest after that many ms, idle or not.
 */
function onIdle(fn: () => void, timeout?: number): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), timeout === undefined ? undefined : { timeout });
  else setTimeout(fn, 0);
}
// Once the title has painted, the builds a run's first click would pay for are done while it sits idle, one step per
// idle slice (WARM_STEPS), never while the graphics test measures. The dev server logs each step's time.
requestAnimationFrame(() =>
  warmWhenIdle(
    (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn) : setTimeout(fn, 0)),
    () => testing,
    WARM_STEPS,
    import.meta.env.DEV ? (i, ms) => console.debug('[shiftwall] warm step', i, ms) : undefined,
  ),
);

/**
 * ?bench=1&preset=<p> (dev server only): once the people are in view and the page idle, a New Game in slot 3 on the
 * benchmark's seed at that preset, with no first-start card and no load test, then dev/bench times it and logs a BENCH
 * line. It overwrites this profile's graphics settings and save slot 3 (never slots 1 and 2): scripts/bench.sh runs it
 * on a throwaway profile, and so should anything else. Never in a production build.
 */
async function runBenchPage(): Promise<void> {
  const preset = bench.benchPreset(location.search);
  if (!preset) return console.error('[shiftwall] bench: preset must be low, medium, high or ultra');
  await quiet;
  await new Promise<void>((done) => onIdle(done));
  bench.fixPreset(graphics, preset);
  const watch = bench.beginStart(); // before the run is built: its build and compile are part of the start
  startRun(bench.BENCH_SLOT, bench.BENCH_SEED);
  if (game) await bench.runBench(game, { preset, watch, effective: () => graphics.effective() });
}
if (import.meta.env.DEV && benchPage) void runBenchPage();
