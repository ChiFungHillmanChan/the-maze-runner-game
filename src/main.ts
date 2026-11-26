import { AudioEngine } from './audio/audio';
import { seedFromText } from './core/rng';
import {
  deathSave, exportText, hasLegacySave, importSave, loadSettings, loadSlot, saveSettings, saveSlot, slotSummaries, slotSummary, type KV, type SaveData,
} from './core/save';
import { Game } from './game/Game';
import { deathReload, type DeathReload } from './game/runFlow';
import { pressEndsTouch, touchModeAtLoad, touchModeWanted } from './game/touch';
import { BODY_IDS } from './people/bodies';
import { loadCharacters } from './render/characters';
import { chipName, classifyRenderer, fallbackPreset } from './render/gfx/auto';
import { GraphicsController } from './render/gfx/controller';
import { rendererString } from './render/gfx/probe';
import { loadGraphics, type Device } from './render/gfx/settings';
import { tierFor } from './render/quality';
import { createRenderer } from './render/scene';
import { debugRequested } from './ui/controls';
import { goFullscreenLandscape } from './ui/fullscreen';
import { testedLine } from './ui/graphicsMenu';
import { EndScreen, IMPORT_NOT_STORED, IMPORT_REFUSED, PauseMenu, SettingsPanel, TitleScreen, downloadText, exportFileName } from './ui/menus';
import { RotateGate } from './ui/rotateGate';
import './ui/styles.css';

// The session: the title screen, then runs, each in one of the save slots, ending on the end screen or quitting to the
// title; a death starts the run again from its slot's last save. One renderer and one AudioEngine serve every run, as
// a page only gets so many WebGL contexts (ruling R19).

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
let touchMode = touchModeAtLoad(touchModeWanted({ coarse: matchMedia('(pointer: coarse)').matches, search: location.search }));
const touchOn = (): boolean => touchMode !== 'off';
/**
 * The device as graphics sees it, decided once at load: touch mode then, and the screen's short side in CSS px whichever
 * way it is held (a tablet or a phone). Touch mode coming on or off later changes the controls only.
 */
const device: Device = { touch: touchOn(), shortSide: Math.min(screen.width, screen.height) };
/** Auto's preset until the test has measured this computer: by the device alone, as the chip is not read yet. */
const fallback = fallbackPreset(classifyRenderer(''), device);
/** The Graphics settings, and this session's steps to keep the game smooth. A first start carries the old Graphics row over. */
const graphics = new GraphicsController(kv, loadGraphics(kv, device, settings.quality, fallback), device, () => fallback, (text) => console.info(text));
/** The old tier the run still asks for until Game moves to the GraphicsController; the controller overrides what it draws. */
const autoTier = tierFor(device, 'auto');
// Smoothing is fixed with the WebGL context (one renderer per session), so a change to it waits for a restart.
const renderer = createRenderer(app, graphics.effective().smoothing);
/** The graphics chip's name, read once: the browser does not change it within a session. */
const chip = chipName(rendererString(renderer));
const audio = new AudioEngine();
audio.setMaster(settings.volume);
/**
 * The people's figures load from page start, once for every run, and never hold up the click that starts one (ruling
 * C8): a run shows them once they are in. A failed load is said here, once; the runs play on without them.
 */
const characters = loadCharacters(`${import.meta.env.BASE_URL}characters/`, BODY_IDS);
characters.catch((e: unknown) => console.warn('[shiftwall] the people could not be loaded; runs go on without them', e));
let game: Game | null = null;
/** The slot the run plays in: its dawn saves go there, a death reloads from it, Export save downloads it. */
let slot = 1;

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
  null, // Test again comes with the test on load
  debugRequested(location.search),
);
const title = new TitleScreen(ui, {
  newGame: (s, text) => startRun(s, seedFromText(text) ?? randomSeed()),
  continueGame: (s) => {
    const save = loadSlot(kv, s);
    if (save) startRun(s, save.seed, save);
    else title.show(hasLegacySave(kv)); // the save went bad since the title came up
  },
  importFile: (s, text) => {
    const got = importSave(text); // a refused file never touches the slot (Review Focus 3)
    if (!got) return IMPORT_REFUSED;
    return saveSlot(kv, s, got.save, got.marks) ? null : IMPORT_NOT_STORED;
  },
  slots: () => slotSummaries(kv),
  settings: () => settingsPanel.open(),
});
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
  audio.unlock(); // before full screen, whose request can use up the tap's user activation on iPad
  fullscreenOnTouch();
  closeRun();
  title.hide();
  end.hide();
  settingsPanel.hide();
  slot = runSlot;
  game = new Game({
    uiRoot: ui, renderer, audio, seed, save, slot: runSlot, reload, kv, settings, touch: touchOn(), autoTier, characters,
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
  game.setUpright(gate.isOpen);
  game.start();
  game.requestLock();
  if (import.meta.env.DEV) {
    console.log(`[shiftwall] seed ${seed}`);
    (window as unknown as { game: Game | null }).game = game;
  }
}

function closeRun(): void {
  graphics.attach(null);
  game?.dispose();
  game = null;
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
