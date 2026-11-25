import { AudioEngine } from './audio/audio';
import { seedFromText } from './core/rng';
import { loadGame, loadSettings, saveSettings, type KV, type SaveData } from './core/save';
import { Game } from './game/Game';
import { touchModeWanted } from './game/touch';
import { createRenderer } from './render/scene';
import { debugRequested } from './ui/controls';
import { EndScreen, PauseMenu, SettingsPanel, TitleScreen } from './ui/menus';
import './ui/styles.css';

// The session: the title screen, then runs, each ending on the end screen or quitting to the title. One renderer and
// one AudioEngine serve every run, as a page only gets so many WebGL contexts (ruling R19).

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
const renderer = createRenderer(app);
const audio = new AudioEngine();
audio.setMaster(settings.volume);
let game: Game | null = null;
/** Touch controls: on a finger-first device or with ?touch=1, and from the first touch on for the rest of the session. */
let touch = touchModeWanted({ coarse: matchMedia('(pointer: coarse)').matches, search: location.search });

const settingsPanel = new SettingsPanel(
  ui,
  settings,
  (s) => {
    saveSettings(kv, s);
    audio.setMaster(s.volume);
  },
  debugRequested(location.search),
);
const title = new TitleScreen(ui, {
  newGame: (text) => startRun(seedFromText(text) ?? randomSeed()),
  continueGame: () => {
    const save = loadGame(kv);
    if (save) startRun(save.seed, save);
    else title.show(false); // the save went bad since the title came up
  },
  settings: () => settingsPanel.open(),
});
const pause = new PauseMenu(ui, {
  resume: () => game?.requestLock(), // engages in touch mode; a lock refusal (Chrome's re-lock cooldown) leaves the menu up
  settings: () => {
    pause.hide();
    settingsPanel.open();
  },
  quit: () => toTitle(),
});
const end = new EndScreen(ui, {
  newGame: () => startRun(seedFromText(title.seedText) ?? randomSeed()),
  title: () => toTitle(),
});

pause.setTouch(touch);
/** The first touch turns touch mode on for the session: an iPad with a keyboard still gets the touch controls. */
function onFirstTouch(): void {
  document.removeEventListener('touchstart', onFirstTouch, true);
  touch = true;
  pause.setTouch(true);
  game?.setTouch(true);
}
if (!touch) document.addEventListener('touchstart', onFirstTouch, { capture: true, passive: true });

/** Call from a click or tap: sound and the pointer lock both need the user gesture. In touch mode the run engages. */
function startRun(seed: number, save: SaveData | null = null): void {
  audio.unlock();
  closeRun();
  title.hide();
  end.hide();
  settingsPanel.hide();
  game = new Game({
    uiRoot: ui, renderer, audio, seed, save, kv, settings, touch,
    hooks: {
      menuOpen: () => settingsPanel.isOpen || title.isOpen,
      onPause: (reason) => (reason === 'focus' ? pause.show(seed) : pause.hide()),
      onEnd: (summary) => end.show(summary),
    },
  });
  game.start();
  game.requestLock();
  if (import.meta.env.DEV) {
    console.log(`[shiftwall] seed ${seed}`);
    (window as unknown as { game: Game | null }).game = game;
  }
}

function closeRun(): void {
  game?.dispose();
  game = null;
  pause.hide();
  if (import.meta.env.DEV) (window as unknown as { game: Game | null }).game = null;
}

function toTitle(): void {
  closeRun();
  end.hide();
  settingsPanel.hide();
  title.show(loadGame(kv) !== null);
}

toTitle();
