import { AudioEngine } from './audio/audio';
import { MusicDirector } from './audio/musicDirector';
import { BASE_PIECES } from './audio/musicFiles';
import { PieceLoader, armWhenReady } from './audio/musicLoader';
import { ROAR_FILES } from './audio/sfxFiles';
import { SampleLoader } from './audio/sampleLoader';
import { DevSpeech } from './audio/devSpeech';
import { scrub } from './ui/scrub';
import { STEP_FILES } from './audio/stepFiles';
import { musicPlays, titleSoundAct, type TitleEvent } from './audio/titleAudio';
import { seedFromText } from './core/rng';
import {
  clearHeard, deathSave, exportText, hasLegacySave, importSave, loadHeard, loadSettings, loadSlot, saveBody, saveHeard, saveSettings, saveSlot, slotSummaries, slotSummary, type KV, type PlayerBody,
  type SaveData,
} from './core/save';
import { markNoticeSeen, noticeFirst, noticeSeen } from './core/notice';
import * as bench from './dev/bench'; // dev only: its uses sit behind import.meta.env.DEV, so a production build drops it
import * as drill from './dev/drill'; // dev only, the same way
import { floatOffRequested } from './dev/float'; // dev only, the same way
import { musicReader } from './dev/musicHook'; // dev only, the same way
import * as shots from './dev/shots'; // dev only, the same way
import { replay } from './game/replay';
import { followStorage, sessionBook } from './game/endingsSession';
import { beginTest, keepEveryoneCredits, loadKeep, loadNames, loadTest, mergeKeep, noteEnding, savePlayed, saveTest } from './core/keep';
import { day1Save, reinstallSave, rollbackSave } from './game/carry';
import { heardFromLog } from './story/devLines';
import { Heard, type HeardSave } from './story/heard';
import { S2, spoken } from './story/script/s2';
import { installGamepad } from './ui/padNavigation';
import { Game } from './game/Game';
import { ViewWatch } from './game/betaMeta';
import { countsCatch, deathReload, type DeathReload } from './game/runFlow';
import { pressEndsTouch, touchModeAtLoad, touchModeWanted } from './game/touch';
import { BODY_IDS } from './people/bodies';
import { WARM_STEPS } from './people/warm';
import { KIT_URL } from './render/baked/kitUrl';
import type { Surface } from './render/base/pure/surface';
import { chipName, classifyRenderer, fallbackPreset, needsTest } from './render/gfx/auto';
import { guardContext } from './render/gfx/contextGuard';
import { GraphicsController } from './render/gfx/controller';
import { crashNotice } from './render/gfx/copy';
import { lastStartLabel, markStarted } from './render/gfx/crashGuard';
import { brokenStart, type Broken } from './game/buildGuard';
import { warmEnv } from './render/gfx/envLight';
import { denyFloatTargets, floatTargets } from './render/gfx/finish';
import { PAINT_NAMES } from './render/gfx/painters';
import { PROBE_LOOK, rendererString, runProbe } from './render/gfx/probe';
import { loadGraphics, type Device } from './render/gfx/settings';
import { loadPlan, warmWhenIdle, type WarmStep } from './render/gfx/startup';
import { followTextureQuality, sessionSurfaces } from './render/gfx/surfaces';
import { pageBankDeps, startSessionBank } from './render/gfx/textureBank';
import { PEOPLE_FAILED, loadKit, yieldToBrowser } from './render/kitLoad';
import { PROPS_URL } from './render/baked/propsUrl';
import { startProps } from './render/propsLoad';
import { createRenderer, setChosenSource } from './render/scene';
import { BUILD } from './ui/build';
import { debugRequested } from './ui/controls';
import { FpsCounter } from './ui/fpsCounter';
import { goFullscreenLandscape } from './ui/fullscreen';
import { GraphicsCard, GraphicsOverlay, SOFTWARE_NOTICE } from './ui/graphicsCard';
import { createGraphicsFlow } from './ui/graphicsFlow';
import { presetButtonLabel, testedLine } from './ui/graphicsMenu';
import { EndingsBookLayer } from './ui/endingsTab';
import { ContentNotice } from './ui/contentNotice';
import { IMPORT_NOT_STORED, IMPORT_REFUSED, PauseMenu, SettingsPanel, TitleScreen, downloadText, exportFileName, recentSlot, resumable } from './ui/menus';
import { ReportPanel } from './ui/reportPanel';
import { RotateGate } from './ui/rotateGate';
import { EnteringCover, RunEntry, afterPaint } from './ui/runEntry';
import { menuStarts } from './ui/menuStarts';
import { StartPick, type PickDeps } from './ui/startPick';
import { runCredits } from './story/runCredits';
import { titleLookOf } from './story/titleLook';
import { setLang } from './core/i18n';
import { installDomTranslator } from './i18n/dom';
import './ui/styles.css';

// The session: the title screen, then runs, each in one of the save slots, quitting to the title; a death or an ending
// starts the run again from its slot's last save. One renderer and one AudioEngine serve every run, as
// a page only gets so many WebGL contexts (ruling R19). Around them, graphics: a start that crashed last time comes back
// a preset lower, Auto tests this computer once the title is quiet, the very first start shows what it picked, and a
// lost graphics context pauses everything under a cover until it returns.

/** localStorage, or null where the browser blocks it: even reading the property can throw. */
function storage(): KV | null {
  try {
    return (window as Window & { unsupervisedStorage?: KV }).unsupervisedStorage ?? window.localStorage;
  } catch {
    return null;
  }
}

/** A random new-game seed: one of the two places randomness outside the seed is allowed. */
const randomSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0];

const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;
const kv = storage();
const settings = loadSettings(kv, navigator.languages ?? [navigator.language], window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
// The language: the page's text is translated as it lands (i18n/dom), and the catalog comes in its own chunk; anything
// shown before it arrives is put into the language the moment it does.
installDomTranslator(document);
void setLang(settings.language);
/**
 * Touch controls: on a finger-first device or with ?touch=1 for the session; otherwise from a first touch, until a
 * mouse press turns them off again (touch.ts pressEndsTouch).
 */
// The dev harness pages, the benchmark (?bench=1) and the screenshot tool (?shots=1), dev server only, play with touch
// mode's engagement, for want of a pointer lock in a headless browser; graphics still sees a desktop (device below). They
// overwrite this profile's graphics settings and save slot 3, never slots 1 and 2: run them only on a throwaway profile,
// as scripts/bench.sh and scripts/shots.mjs do.
const harnessPage = import.meta.env.DEV && (bench.benchRequested(location.search) || shots.shotsRequested(location.search));
let touchMode = touchModeAtLoad(
  touchModeWanted({ coarse: matchMedia('(pointer: coarse)').matches, search: harnessPage ? '?touch=1' : location.search }),
);
const touchOn = (): boolean => touchMode !== 'off';
/**
 * The device as graphics sees it, decided once at load: touch mode then, and the screen's short side in CSS px whichever
 * way it is held (a tablet or a phone). Touch mode coming on or off later changes the controls only.
 */
const device: Device = harnessPage
  ? bench.benchDevice(Math.min(screen.width, screen.height), Math.min(innerWidth, innerHeight)) // never touch, never a phone's size
  : { touch: touchOn(), shortSide: Math.min(screen.width, screen.height) };
/**
 * Auto's preset until the test has measured this computer: by the device alone until the renderer exists, then by the
 * graphics chip too (R18i); one under the cap either way (R22s), so nothing unmeasured draws at what the test may find
 * too heavy.
 */
let fallback = fallbackPreset(classifyRenderer(''), device);
let game: Game | null = null;
installGamepad(ui);
/** Dev only: the context-loss drill (?drill=lose-context) runs once, in the first run of the page. */
let drillOnce = true;
/** The Graphics settings, and this session's steps to keep the game smooth. A first start carries the old Graphics row over. */
const graphics = new GraphicsController(kv, loadGraphics(kv, device, settings.quality, fallback), device, () => fallback, (text) => notify(text));
// A run's scene starts on the chosen values' draw route, not the stepped ones', so attaching recompiles nothing (R3-7).
// The controller lives as long as the page, so this is never unregistered.
setChosenSource(() => graphics.chosen());
graphics.computeSky = new URLSearchParams(location.search).get('webgpu') === '1';
/** What the last start was, if it crashed or hung ('test', or the choice a run started at): read before anything marks this one. */
const crashLabel = lastStartLabel(kv);
const crashed = crashLabel !== null;
const renderer = createRenderer(app);
if (import.meta.env.DEV && floatOffRequested(location.search)) denyFloatTargets(renderer); // dev: ?float=0 acts as a device without half-float targets
graphics.setFloatTargets(floatTargets(renderer)); // read once: the Graphics menu greys out what such a device cannot draw (R4-A15)
// The painted textures, got ready from here for every run: from this browser's cache, else painted in a worker, else in
// short slices in the page's idle moments (gfx/textureBank). A run that starts before they are in shows stand-in colours.
const textureBank = startSessionBank(pageBankDeps(
  () => new Promise<void>((done) => onIdle(done, 100)), // at the latest 100 ms on: a page never idle still paints its slices
  () => renderer.info.render.frame, // the draws so far: one per kit.draw(), however many passes the Finish makes, and a compile's warm draw counts one too; uploads are paced by them
  import.meta.env.DEV ? location.search : '',
));
void textureBank.prepare(PAINT_NAMES).then(() => {
  if (import.meta.env.DEV) console.info(`[shiftwall] textures: ${textureBank.summary()}`);
});
/** The graphics chip as the browser names it, read once: the browser does not change it within a session. */
const rendererName = rendererString(renderer);
const chipClass = classifyRenderer(rendererName);
const chip = chipName(rendererName);
fallback = fallbackPreset(chipClass, device);
graphics.chipRead(rendererName); // Auto follows the better guess (an integrated chip: Low, not Medium), and a record from another chip stands no higher
const plan = loadPlan(crashLabel, chipClass, needsTest(graphics.settings.auto, rendererName, graphics.settings.choice, PROBE_LOOK), device);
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
// The sets the game draws at the Texture quality chosen, once the chip and the crash guard have had their say: Surfaces
// takes it before anything asks, and the sets queue behind the painted textures in this same task, so they paint from the
// page's start and Low never paints High's first. A later change of the chosen quality (the load test, the first-start
// card, the title's menu, a harness's preset) is followed the same way.
followTextureQuality(graphics, sessionSurfaces(), textureBank);
const audio = new AudioEngine();
audio.setMaster(settings.volume);
audio.setMusic(settings.musicOn, settings.music);
audio.setDevVoice(settings.devVoice);
/** The dev's spoken lines (a test): one for the page, so a clip decoded in one run is kept for the next. */
const devSpeech = new DevSpeech(audio, `${import.meta.env.BASE_URL}voice/dev/`, (v) => scrub(v) !== v);
if (import.meta.env.DEV) (window as { __devVoice?: DevSpeech }).__devVoice = devSpeech; // the smoke's read: what was said
/** The Husk's recorded roars: loaded once the sound is ready (armMusic), whatever the Music setting, as they are effects. */
const roars = new SampleLoader(ROAR_FILES, (bytes) => audio.decode(bytes), (buffers) => audio.setRoars(buffers));
/** The recorded footsteps, a loader for each ground: loaded as the roars are, each ground's takes handed over as they land. */
const steps = (Object.keys(STEP_FILES) as Surface[]).map(
  (ground) => new SampleLoader(STEP_FILES[ground], (bytes) => audio.decode(bytes), (buffers) => audio.setSteps(ground, buffers)),
);
/**
 * The music, one for the page: the base pieces, fetched and decoded one at a time once armed (armMusic), and the
 * director that the runs and the title drive (audio/musicDirector). With Music off it asks for nothing.
 */
const pieces = new PieceLoader(BASE_PIECES, (bytes) => audio.decode(bytes));
const music = new MusicDirector(audio, pieces);
music.setEnabled(musicPlays(settings)); // at volume 0 it loads nothing, as with Music off
// Dev only (W-MU's base-music bench scene, ruling R43): while a bench page holds the run's own arm, armMusic says "keep
// asking" and the scene lifts it inside its timed window. Folded away in a production build, where it is never set.
let benchArmHeld = false;
/**
 * Lets the base pieces load once the sound's graph is built (AudioEngine.ready), never in the tap's own tick (ruling
 * R24), and lifts the hold a run's start puts on them (R33); says whether to stop asking (armWhenReady). The title asks
 * at each of its ticks, a run from a few seconds after its first frame drawn. It arms the sound effects too (the Husk's
 * roars and the footsteps), first, outside the bench's hold and whatever the Music setting, as the title and every run
 * ask with Music off.
 */
const armMusic = (): boolean => {
  armWhenReady(roars, audio);
  for (const s of steps) armWhenReady(s, audio);
  return !(import.meta.env.DEV && benchArmHeld) && armWhenReady(pieces, audio);
};
if (import.meta.env.DEV) window.__music = musicReader(audio, music, pieces); // the music's dev read (W-MU: its timing on Low)
/**
 * The people's figures load from page start, once for every run, and never hold up the click that starts one (ruling
 * C8): a run shows them once they are in. They are the baked kit (render/kitLoad), one file. A failed load is said
 * here, once; the runs play on without them.
 */
const characters = loadKit(KIT_URL, BODY_IDS, yieldToBrowser, import.meta.env.DEV
  ? (t) => console.info(`[shiftwall] kit: ${t.steps} steps, longest ${t.longestMs.toFixed(1)} ms, ${Math.round(t.totalMs)} ms in all`)
  : undefined);
/** Whether the people could not be loaded: the title shows PEOPLE_FAILED when the load fails, and a run's start clears that status line. */
let peopleFailed = false;
// A missing or broken kit is neither a crash the crash guard lowers the preset for nor a startFailed: it is no graphics
// crash, and a lower preset would not bring the file back. The console names the URL and the reason (a KitError).
characters.catch((e: unknown) => {
  console.error('[shiftwall] the people could not be loaded; runs go on without them', e);
  peopleFailed = true;
  notify(PEOPLE_FAILED);
});
/**
 * Settles once the people have loaded, or failed to, so nothing measures before (R22c), or QUIET_TIMEOUT_MS on (the flow's bound). It waits for the kit's download,
 * which runs off the main thread, and its decode steps of 8 ms or less (on the M5), not the seconds the GLBs' parse took.
 */
const quiet = characters.then(
  () => {},
  () => {},
);
/** The slot the run plays in: its dawn saves go there, a death reloads from it, Export save downloads it. */
let slot = 1;
/** What was heard in the run's game (story/heard): held here, so a reload keeps it even where storage refused it. */
let heard = new Heard();

/** The View setting as last saved: a switch is a meta event of the run's dev log (beta S16). */
const viewWatch = new ViewWatch(settings.view);
const settingsPanel = new SettingsPanel(
  ui,
  settings,
  (s) => {
    saveSettings(kv, s);
    void setLang(s.language);
    viewWatch.saw(s.view, game?.betaLog ?? null);
    audio.setMaster(s.volume);
    audio.setMusic(s.musicOn, s.music);
    audio.setDevVoice(s.devVoice);
    music.setEnabled(musicPlays(s));
  },
  graphics,
  // The screen's size in device pixels, read each time the tab is drawn: the window may have moved to another screen.
  () => ({
    name: `${chip} · ${Math.round(screen.width * devicePixelRatio)} × ${Math.round(screen.height * devicePixelRatio)}`,
    line: testedLine(graphics.settings.auto),
  }),
  () => flow.testAgain(),
  debugRequested(location.search),
  () => flow.settingsClosed(),
);
replay.load(kv);
const endingsBook = new EndingsBookLayer(ui);
/** The browser's endings book for the page (spec 10.2): in memory, written through, so it outlives blocked storage. */
const book = sessionBook(kv);
followStorage(book, window); // a run reads the book from memory (GM-4): another tab's ending comes in by its storage event
const title = new TitleScreen(ui, {
  // The start pick comes after the card's Play (firstStart's callback) and before enterRun, whose gesture it keeps: Start's
  // click is the one that enters, so the pick's go runs inside it.
  newGame: (s, text) => starts.newGame(s, text),
  replayAvailable: () => Object.values(book.refresh()).some((entry) => entry && 'times' in entry),
  continueGame: (s) => starts.continueGame(s),
  importFile: (s, text) => {
    const got = importSave(text); // a refused file never touches the slot (Review Focus 3)
    if (!got) return IMPORT_REFUSED;
    if (got.book) book.merge(got.book); // an older file has none; the browser's book never loses an ending (Review Focus 3)
    if (got.keep) mergeKeep(kv, got.keep); // nor a learned name or a keepsake (core/keep)
    if (!saveSlot(kv, s, got.save, got.marks)) return IMPORT_NOT_STORED;
    clearHeard(kv, s); // the slot's last game's; an older file has none of its own: its log says what was heard, once it is continued
    if (got.heard) saveHeard(kv, s, got.heard);
    return null;
  },
  slots: () => slotSummaries(kv),
  settings: () => settingsPanel.open(),
  endings: () => endingsBook.show(book.refresh(), loadNames(kv).learned),
  notice: () => contentNotice.again(),
  report: () => report.open(),
});
/**
 * Report a Problem, from the title: what a report says of this page, read as the panel opens. The link opens in a new
 * tab that cannot reach back into this one, and tells the site it lands on nothing of where it came from.
 */
const report = new ReportPanel(ui, {
  facts: () => {
    const slots = slotSummaries(kv);
    const recent = recentSlot(slots);
    const run = recent === null ? null : slots[recent - 1];
    return {
      build: BUILD,
      graphics: `${chip} · ${presetButtonLabel(graphics.settings.choice, graphics.autoPreset(), graphics.loweredThisSession())}`,
      screen: `${innerWidth} × ${innerHeight} at ${Math.round(devicePixelRatio * 100) / 100}×`,
      controls: touchOn() ? 'Touch' : 'Keyboard and mouse',
      run: resumable(run) ? `Slot ${run.slot} · Day ${run.day} · seed ${run.seed}` : 'None',
      browser: navigator.userAgent,
    };
  },
  openLink: (url) => void window.open(url, '_blank', 'noopener,noreferrer'),
  copy: (text) => navigator.clipboard.writeText(text),
});
/** The content notice (spec 10.6): before the first title once per browser, and again from the title's foot. */
const contentNotice = new ContentNotice(ui);

const card = new GraphicsCard(ui);
/** Who you are (man or woman) and the view: asked before a new run, and before a Continue on a save with no body yet. */
const pick = new StartPick(ui);
const pickDeps: PickDeps = { pick, settings, keepSettings: () => saveSettings(kv, settings), stopMeasuring: () => flow.stopMeasuring() };
/** The title's starts: the card where due, the pick, then enterRun's startRun with the body (ui/menuStarts). */
const starts = menuStarts({
  pick: pickDeps,
  firstStart: (go) => flow.firstStart(go),
  enterRun,
  startRun,
  seed: (text) => seedFromText(text) ?? randomSeed(),
  load: (s) => loadSlot(kv, s),
  keepBody: (s, save, body) => saveBody(kv, s, save, body),
  lost: () => title.show(hasLegacySave(kv)), // the save went bad since the title came up
});
const overlay = new GraphicsOverlay(ui);
/** "Entering the maze…" over the menu while a run started from it builds: see RunEntry. */
const entry = new RunEntry(new EnteringCover(ui), afterPaint(window));
/**
 * A run started by a menu's click or tap: the sound and full screen in the gesture, then `build` (a startRun) a painted
 * frame later, well inside the click's user activation for the pointer lock. A second start meanwhile is dropped.
 * The graphics test still measuring stops in the gesture (R22s): it answers at once, and its end saves what it measured
 * in this same task, so the build reads it: the run is built at what the test measured, not at the guess. The music's
 * loading holds from here, as startRun's would, so the test's end does not arm it again for that frame (R33, R49), and
 * the title's music tick stops here too, so a tick in that frame (no test running now) does not arm it either. The
 * build always follows; if it fails, toTitle turns the tick back on.
 */
function enterRun(build: () => void): void {
  entry.enter(() => {
    pieces.hold();
    titleMusic(false);
    flow.stopMeasuring();
    audio.unlock(); // before full screen, whose request can use up the tap's user activation on iPad
    fullscreenOnTouch();
  }, build);
}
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
    downloadText(document, exportFileName(slotSummary(slot, save)), exportText(save, game.ui.journal.marks, book.refresh(), loadKeep(kv), heard.toJSON()));
  },
  quit: () => toTitle(),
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

/**
 * The graphics test and the start marks (ui/graphicsFlow): the load's test once the people are in and the page idle, the
 * first-start card, Test again, the cover over a lost context, and each run's start marked for the crash guard.
 */
const flow = createGraphicsFlow({
  kv, graphics, rendererName, chip, device, legacyQuality: settings.quality,
  // The base music's loading holds while the test times frames, however it ends (ruling R49), as the uploads do below;
  // so does the title's reel, whose decoding would otherwise be timed as the game's own cost.
  probe: (signal) => title.reelHeldDuring(() => pieces.holdDuring(() => runProbe(renderer, device, signal))),
  quiet, title, card, overlay, settings: settingsPanel,
  testCover: (on) => document.documentElement.classList.toggle('gfx-testing', on),
  run: () => game,
  page: { hidden: () => document.hidden, exitPointerLock: () => document.exitPointerLock(), reload: () => location.reload() },
  idle: onIdle,
  later: (fn, ms) => {
    const timer = window.setTimeout(fn, ms);
    return () => window.clearTimeout(timer);
  },
  standingLine: () => (peopleFailed ? PEOPLE_FAILED : null),
  log: import.meta.env.DEV ? (line) => console.info(`[shiftwall] ${line}`) : undefined,
});
guardContext(renderer.domElement, flow.context);
/** The title's music tick (ms), and the interval running it while the title shows (0 while it doesn't). */
const TITLE_TICK_MS = 1000;
let titleTick = 0;
/**
 * The title's music, on as the title comes up and off as a run starts: a tick a second that arms the loading and plays
 * the base pieces at the title's level once the sound's graph is built, so from the title's first press or key (which
 * unlocks it, below), or at once when the title comes back after a run (which resumes the sound a pause left
 * suspended: titleSound). Never while the graphics test measures, and never without WebAudio, where no graph ever comes.
 */
function titleMusic(on: boolean): void {
  window.clearInterval(titleTick);
  titleTick = on && audio.state !== 'unavailable' ? window.setInterval(tickTitleMusic, TITLE_TICK_MS) : 0;
}
function tickTitleMusic(): void {
  if (flow.testing === null && audio.ready && armMusic()) music.updateTitle(audio.now());
}
/**
 * The sound needs a gesture: a press, a key or a tap on the title unlocks it, so its music can start before any run; a
 * later one resumes a context an app switch interrupted, as Resume does. A touch's gesture is its pointerup (and the
 * click after it), not its pointerdown, which counts only for a mouse; unlock() is cheap once running, so every one of
 * them calls it. Only with the music on (titleSound). Not while the graphics test measures: the graph's build, tens of
 * milliseconds, would land in a frame it times.
 */
function unlockOnTitle(): void {
  if (flow.testing === null) titleSound('gesture');
}
for (const type of ['pointerdown', 'pointerup', 'click', 'keydown'] as const) document.addEventListener(type, unlockOnTitle, true);
document.addEventListener('visibilitychange', () => titleSound('visibility'));
/**
 * The title's sound rules (audio/titleAudio), while it is up and no run exists: a hidden page suspends the sound and a
 * shown one resumes it, the title coming back resumes what a run's pause left suspended, and a gesture unlocks it; with
 * the music off, or at volume 0, nothing wakes it.
 */
function titleSound(event: TitleEvent): void {
  const act = titleSoundAct(event, {
    title: title.isOpen && game === null, visible: !document.hidden, music: musicPlays(settings), unlocked: audio.ready,
  });
  if (act === 'suspend') audio.suspend();
  else if (act === 'resume') audio.resume();
  else if (act === 'unlock') audio.unlock();
}
// The session's sets upload through the pacer, a few a frame, on screen or not, and again after a run's end frees
// them (gfx/surfaces: useRenderer) — never while the graphics test measures, so no upload is timed as a frame.
sessionSurfaces().useRenderer(renderer);
textureBank.holdUploadsWhile(() => flow.testing !== null);
flow.armLoadTest(plan.test && !harnessPage); // a harness page starts its own run: no test loads under it
document.addEventListener('visibilitychange', () => flow.visibilityChanged());
addEventListener('pagehide', () => {
  flow.pageHiding();
  if (game) savePlayed(kv, Date.now()); // put away mid-run: the last time played
});

/**
 * Everything follows touch mode: the menus, the run and <html>'s touch-input class (text selection and the long-press
 * callout are off only then, so desktop text selects as before), and the rotate card.
 */
function showTouch(on: boolean): void {
  document.documentElement.classList.toggle('touch-input', on);
  pause.setTouch(on);
  title.setTouch(on);
  endingsBook.setTouch(on);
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
 * tap, or from enterRun's build a painted frame after one: sound, the pointer lock and full screen all need the user
 * gesture (its sound and full screen calls are then the second, and change nothing). In touch mode the run engages,
 * unless the rotate card is up.
 */
function startRun(runSlot: number, seed: number, save: SaveData | null = null, reload: DeathReload | null = null, body?: PlayerBody): void {
  // First, a test still running stops and gives the renderer back as it found it (Review Focus 3); this session tests
  // no more by itself. What the load's test measured so far is kept (R22s): a run from a menu stopped its measuring at
  // the click (enterRun), so that is saved already. With nothing measured, Auto stays on the device's cautious fallback
  // until the next load.
  flow.stopTests();
  audio.unlock(); // before full screen, whose request can use up the tap's user activation on iPad
  fullscreenOnTouch();
  // No fetch starts through the run's build and first frames (spec §5.7), whatever the title armed: the loading holds
  // until the run's own arm, MUSIC_ARM_AFTER s after its first frame drawn (ruling R33). Before closeRun, whose stop()
  // lets the old run's piece go and makes room.
  pieces.hold();
  closeRun();
  title.hide();
  titleMusic(false);
  title.setStatus('');
  card.hide();
  pick.hide(); // a run started another way while the pick was up (a death's reload, a dev page): it goes, never left over the run
  settingsPanel.hide();
  report.hide();
  slot = runSlot;
  // A New Game is a new test (core/keep beginTest: "the test number counts runs"); a Continue or a reload is the same one.
  if (save === null && reload === null) saveTest(kv, beginTest(loadTest(kv)));
  // What was heard is the game's: only a New Game forgets it, and a reload goes on with it as held.
  if (reload === null) heard = heardIn(runSlot, save);
  // Beta stage 10: a Continue closed mid-build (Disconnected), or a week since the last play (A Week Late), read first.
  const broken = brokenStart(kv, runSlot, seed, save !== null && reload === null, Date.now());
  savePlayed(kv, Date.now()); // the last time played (the egg, A Week Late, reads the gap)
  // The start is marked before the run builds its scene, and cleared once it is built and START_OK_MS have passed: a
  // mark still there on the next load means it crashed or hung. A build that throws is that crash, now (R22m).
  flow.runBuilding();
  try {
    buildRun(runSlot, seed, save, reload, body, broken);
  } catch (e) {
    startFailed(e);
    return;
  }
  const run = game!;
  flow.runBuilt();
  run.setUpright(gate.isOpen);
  run.start();
  // Under an ending's card (Game puts it up over a death's reload) the run asks for no lock: the card's one button
  // needs the cursor, and its close asks for the lock itself, or in touch mode engages.
  if (!reload?.ending) run.requestLock();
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

/** What was heard in the game `runSlot` starts or goes on with: nothing on a New Game; a save from before it was kept, by its log. */
function heardIn(runSlot: number, save: SaveData | null): Heard {
  if (save === null) clearHeard(kv, runSlot);
  const was: HeardSave | null = save === null ? null : loadHeard(kv, runSlot) ?? (save.dev ? heardFromLog(save.dev) : null);
  return new Heard(was, (h) => void saveHeard(kv, runSlot, h));
}

/** Builds the run startRun describes, as `game`, with graphics applied to it; throws as its build does. */
function buildRun(runSlot: number, seed: number, save: SaveData | null, reload: DeathReload | null, body?: PlayerBody, broken: Broken | null = null): void {
  book.refresh(); // once a run, from storage: in play the book is read from memory, every step (GM-4)
  const test = save?.story?.test || loadTest(kv).n; // Continue can resume an earlier test, even after a new run.
  game = new Game({
    uiRoot: ui, renderer, audio, seed, save, slot: runSlot, reload, body, test, kv, heard, settings, broken,
    // A New Game opens on black: `Test #{n} started.` (S2 open.black). Day 1 waits for the first input (No Response) in
    // every run but a Continue, which carries on as saved (the owner, 2026-12-05: "should be continue").
    opening: save === null && reload === null ? spoken(S2['open.black'], test) : null, testStart: save === null || reload !== null, touch: touchOn(), graphics, characters, music, armMusic, speech: devSpeech,
    hooks: {
      menuOpen: () => settingsPanel.isOpen || title.isOpen,
      onPause: (reason) => (reason === 'focus' ? pause.show(seed) : pause.hide()),
      // Death (spec §9): the run's own last save, held in memory, with one more catch (none after an ending the story
      // reached, which was no catch: countsCatch); storage is only written to.
      // The reload is the same run, so whether it has warned of a refused save goes with it: it warns once (M5), and
      // a refused write of the death's own save warns as a dawn's would (R18).
      // A rollback (a catch, or an ending whose after is Rollback): this morning's save, with what the dev remembers.
      onDeath: (last, marks, ending, live) => {
        const { save: next, stored } = deathSave(kv, runSlot, rollbackSave(last, live, ending?.id ?? null), marks, countsCatch(ending));
        startRun(runSlot, next.seed, next, deathReload(stored, marks, game?.saveWarned ?? false, ending));
      },
      // Back to day 1 (the same test, its marks kept) or a Reinstall (a new test on a new seed, no marks), written to the
      // slot and started under the ending's card as a reload is (game/carry).
      onRestart: (after, live, marks, ending) => {
        const id = ending?.id ?? 'ship';
        let next: SaveData;
        const roll = after === 'reinstall' ? runCredits(live, id) : null; // the special credits, from the run as it ended
        if (id === 'all' && roll) keepEveryoneCredits(kv, roll); // beta 15a: the Everyone keepsake's credits, on the room
        if (after === 'day1') next = day1Save(live, id);
        else {
          const test = beginTest(loadTest(kv));
          saveTest(kv, test);
          next = reinstallSave(randomSeed(), live.body, test.n, id);
          marks = [];
        }
        const stored = saveSlot(kv, runSlot, next, marks);
        heard.again(); // day 1 begins again in the same game
        startRun(runSlot, next.seed, next, deathReload(stored, marks, game?.saveWarned ?? false, ending, roll));
      },
      // In the book with the test it was first seen in; the test record's last ending, and a first one's keepsake on the
      // room's shelf (core/keep noteEnding).
      onEnding: (id, day) => {
        const first = book.record(id, day, test);
        replay.reached(seed, id);
        noteEnding(kv, id, first);
        return first;
      },
      onMovieSeen: (id) => book.movieSeen(id),
      book: () => book.get(),
      onFreed: (who) => book.freed(who),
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
  const notice = flow.runFailed();
  toTitle();
  notify(notice);
}

function closeRun(): void {
  flow.runClosed();
  graphics.attach(null);
  game?.dispose();
  game = null;
  fps.clear(); // the next reading is of the next run's play
  pause.hide();
  if (import.meta.env.DEV) (window as unknown as { game: Game | null }).game = null;
}

function toTitle(): void {
  closeRun();
  pick.hide(); // the title comes up bare: a pick still up from a start that failed goes with the run
  settingsPanel.hide();
  report.hide();
  const rec = loadTest(kv);
  title.setLook(titleLookOf(rec.last), rec.n); // beta 13: the last ending's mark, until the next, and the test's number
  title.show(hasLegacySave(kv));
  titleSound('title');
  titleMusic(true);
}

function firstScreen(): void {
  toTitle();
  if (loadNotice) notify(loadNotice);
}
// The notice comes first, once per browser (blocked storage: every load), and never on a harness page. Continue is a
// press, so the title's music starts only after it, and that press is the title's first gesture (unlockOnTitle).
if (noticeFirst(noticeSeen(kv), harnessPage)) {
  contentNotice.show(() => {
    markNoticeSeen(kv);
    firstScreen();
    unlockOnTitle();
  });
} else firstScreen();

/**
 * The page's next idle moment, or the next task where the browser has no idle callback (Safari). `timeout`: at the
 * latest after that many ms, idle or not.
 */
function onIdle(fn: () => void, timeout?: number): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), timeout === undefined ? undefined : { timeout });
  else setTimeout(fn, 0);
}
// Once the title has painted, the builds a run's first click would pay for are done while it sits idle, one step per
// idle slice (the sound's context, left suspended for the tap to resume; WARM_STEPS; then one throwaway bake of the
// light from the sky, so the first run does not pay its shaders' compile), never while the graphics test measures. The
// dev server logs each step's time.
const WARM_ALL: readonly WarmStep[] = [() => audio.prewarm(), ...WARM_STEPS, () => warmEnv(renderer)];
requestAnimationFrame(() =>
  warmWhenIdle(
    (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn) : setTimeout(fn, 0)),
    () => flow.testing,
    WARM_ALL,
    import.meta.env.DEV ? (i, ms) => console.debug('[shiftwall] warm step', i, ms) : undefined,
  ),
);
// The hand tools (render/propsLoad) load only after the title has painted, at the first idle moment after it (the kit's
// load starts with the page; this one is not needed for the first frame and never holds it). Nothing here waits on it.
requestAnimationFrame(() => onIdle(() => void startProps(PROPS_URL, () => graphics.effective().textures), 2000));

/**
 * ?bench=1&preset=<p> (dev server only): once the people are in view and the page idle, a New Game in slot 3 on the
 * benchmark's seed at that preset, with no first-start card and no load test, then dev/bench times it and logs a BENCH
 * line. It overwrites this profile's graphics settings and save slot 3 (never slots 1 and 2): scripts/bench.sh runs it
 * on a throwaway profile, and so should anything else. Never in a production build.
 */
async function runBenchPage(): Promise<void> {
  const preset = bench.benchPreset(location.search);
  if (!preset) return console.error('[shiftwall] bench: preset must be low, medium, high or ultra');
  bench.asPlayed(renderer); // what a player gets: no shader-error check (R3-16)
  await quiet;
  await new Promise<void>((done) => onIdle(done));
  bench.fixPreset(graphics, preset);
  settings.view = 'first'; // the harness numbers are first person's, and the page never saves it
  const watch = bench.beginStart(); // before the run is built: its build and compile are part of the start
  benchArmHeld = bench.benchHoldsMusicArm(location.search); // before startRun: a scene that times the base music's arm lifts it itself
  try {
    startRun(bench.BENCH_SLOT, bench.BENCH_SEED);
  } finally {
    if (!game) benchArmHeld = false; // a build that failed (startFailed) or a throw: no runBench to lift it, and the page's music is not left dead
  }
  if (game) {
    // The base-music scene's hooks (ruling R43): the director's live "music on" path for "due at once", the loader's stamps.
    const hooks: bench.BenchMusic = {
      arm: () => void (benchArmHeld = false),
      dueNow: () => {
        music.setEnabled(false);
        music.setEnabled(true);
      },
      playing: () => music.playingPiece,
      stamps: (i) => pieces.stamps(i),
      count: pieces.count,
    };
    await bench.runBench(game, { preset, watch, effective: () => graphics.effective(), music: hooks });
  }
}

/**
 * ?shots=1&preset=<p> (dev server only): the benchmark page's New Game (slot 3, its seed, that preset, once the people are
 * in and the page idle), put by dev/shots in each of its views in turn (?only=<a,b> for some of them), logging a SHOT line
 * as each settles for scripts/shots.mjs to take the picture; ?bare=1 draws it without the finishing passes, ?step=1
 * runs dev/shots' step drill instead, and ?view=third draws the run in third person (first person otherwise, as the
 * bench; never saved). The same throwaway-profile rule holds. Never in a production build.
 */
async function runShotsPage(): Promise<void> {
  const preset = shots.shotPreset(location.search), views = shots.shotsWanted(location.search);
  if (!preset) return shots.fail('preset must be low, medium, high or ultra');
  if (!views) return shots.fail(`?only= must name views from ${shots.SHOTS.join(', ')}`);
  if (!new URLSearchParams(location.search).has('verifyShaders')) bench.asPlayed(renderer);
  await quiet;
  await new Promise<void>((done) => onIdle(done));
  bench.fixPreset(graphics, preset);
  settings.view = shots.viewRequested(location.search); // first person as the bench's unless ?view=third; never saved
  startRun(bench.BENCH_SLOT, bench.BENCH_SEED);
  if (!game) return shots.fail('the run could not be built');
  // ?bare=1: the preset's route with no finishing pass on it (R3-11); ?step=1: the step drill instead of the views.
  if (shots.bareRequested(location.search)) graphics.attach(shots.bareView(game.view));
  if (shots.stepRequested(location.search)) return shots.stepDrill(game, graphics);
  await shots.runShots(game, renderer.domElement, views);
}
if (import.meta.env.DEV && harnessPage) void (bench.benchRequested(location.search) ? runBenchPage() : runShotsPage());
