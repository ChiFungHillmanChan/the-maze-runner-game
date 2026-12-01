import { ALL_NOTES, AXED_FOLDER, CLEAR_NOTES, CUT_BAR, SHIP_NOTES, STRIKE_ERROR, UNINSTALL, UNINSTALL_STEP } from '../story/script/s5b';
import { BOARD_LINES, BOARD_TABS } from '../story/script/s18';
import { GAME_NAME } from './menus';
import { cutBar } from './cutBar';

// The special screens of the Stay and Dev endings (spec §17.10, beta stage 12): 2D pictures put over the world by a
// scene's `screen` cues (story/scene) and by the night itself (Release's `_cut/` bar across the sky at the last build).
// The dev's layer: the mono face, cream on near-black, pink only for what the dev made; Strike's error in red. They take
// no input and sit under the scene's bars, subtitles and fade (z 17, under the cutscene's 18), so a scene's fade to
// black covers them; a scene's end takes every one down (CutscenePlayer.screensOff). Times run on real seconds (step).

export const SCREEN_IDS = ['cutbar', 'slip', 'title', 'error', 'folder', 'uninstall', 'rows', 'flicker', 'dust', 'roster'] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];
export const isScreenId = (s: string): s is ScreenId => (SCREEN_IDS as readonly string[]).includes(s);

/** The `_cut/` bar fills in this many real seconds (§11.2: the last build's 10 s). */
export const CUTBAR_FOR = 10;
/** The rows of the black closing in (Too Soon), and the real seconds between two. */
export const ROWS = 12;
export const ROW_STEP = 0.35;
/** The uninstall bar never reaches this: the card comes first (§12.5 "a very slow bar"). */
export const UNINSTALL_MAX = 99;

/** What the screens fill in: the items `_cut/` empties, and your name (null before you have one). */
export interface ScreenFacts {
  cut: number;
  name: string | null;
}

/** The last notes' lines a `slip` state names. */
const SLIPS: Readonly<Record<string, (f: ScreenFacts) => string>> = {
  ship: (f) => SHIP_NOTES.replace('{n}', String(f.cut)),
  all: () => ALL_NOTES,
  clear: () => CLEAR_NOTES,
};

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

interface Shown {
  el: HTMLElement | null;
  state: string;
  t: number;
  /** The part step() keeps moving: a bar's fill, its label, the rows. */
  fill?: HTMLElement;
  label?: HTMLElement;
  rows?: HTMLElement[];
}

export class EndingScreens {
  /** The layer; null on a root with no document (a test's stand-in), where the states are kept and nothing is drawn. */
  private readonly layer: HTMLElement | null;
  private readonly shown = new Map<ScreenId, Shown>();

  constructor(root: HTMLElement, private readonly facts: () => ScreenFacts) {
    const doc = root.ownerDocument as Document | null | undefined;
    this.layer = doc ? div(doc, 'ending-screens') : null;
    if (!this.layer) return;
    this.layer.hidden = true;
    this.layer.setAttribute('aria-hidden', 'true');
    root.append(this.layer);
  }

  /** Whether screen `id` is up. */
  isOn(id: ScreenId): boolean {
    return this.shown.has(id);
  }

  /** The state screen `id` is in, or null when it is down. */
  stateOf(id: ScreenId): string | null {
    return this.shown.get(id)?.state ?? null;
  }

  /** Puts screen `id` up in `state` (`off` takes it down). An id this build does not know does nothing. */
  set(id: string, state: string): void {
    if (!isScreenId(id)) return;
    this.drop(id);
    if (state === 'off') return;
    const s = this.layer ? this.make(this.layer, id, state) : { el: null, state, t: 0 };
    this.shown.set(id, s);
    if (!this.layer || !s.el) return;
    this.layer.append(s.el);
    this.layer.hidden = false;
    this.step(0);
  }

  /** Every screen down. */
  clear(): void {
    for (const id of [...this.shown.keys()]) this.drop(id);
  }

  /** `realDt` real seconds on: the bars fill, the rows close in. */
  step(realDt: number): void {
    for (const [id, s] of this.shown) {
      s.t += Math.max(0, realDt);
      if (id === 'cutbar' && s.fill) s.fill.style.width = `${Math.min(100, (s.t / CUTBAR_FOR) * 100).toFixed(1)}%`;
      else if (id === 'uninstall' && s.fill && s.label) {
        const pct = Math.min(UNINSTALL_MAX, Math.floor(s.t / UNINSTALL_STEP));
        s.fill.style.width = `${pct}%`;
        s.label.textContent = UNINSTALL.bar.replace('{pct}', String(pct));
      } else if (id === 'rows' && s.rows) s.rows.forEach((r, i) => (r.hidden = s.t < i * ROW_STEP));
    }
  }

  dispose(): void {
    this.clear();
    this.layer?.remove();
  }

  private drop(id: ScreenId): void {
    this.shown.get(id)?.el?.remove();
    this.shown.delete(id);
    if (this.shown.size === 0 && this.layer) this.layer.hidden = true;
  }

  private make(layer: HTMLElement, id: ScreenId, state: string): Shown & { el: HTMLElement } {
    const doc = layer.ownerDocument, f = this.facts();
    const el = div(doc, id === 'slip' ? 'ending-screen es-slip dev-slip' : `ending-screen es-${id}`); // the slip: the run's patch slip's paper
    const s: Shown & { el: HTMLElement } = { el, state, t: 0 };
    switch (id) {
      case 'cutbar': {
        // The shared `_cut/` bar (ui/cutBar), filling this screen's box: the sky across the top (.es-cutbar).
        const bar = cutBar(doc);
        bar.label.textContent = CUT_BAR.replace('{n}', String(f.cut));
        el.append(bar.root);
        s.fill = bar.fill;
        break;
      }
      case 'slip':
        el.append(div(doc, 'es-slip-line', (SLIPS[state] ?? SLIPS.ship)(f)));
        break;
      case 'title':
        el.append(div(doc, 'es-title-logo', GAME_NAME));
        break;
      case 'error':
        el.append(div(doc, 'es-error-line', STRIKE_ERROR));
        break;
      case 'folder':
        el.append(div(doc, 'es-folder-icon'), div(doc, 'es-folder-name', AXED_FOLDER.name), div(doc, 'es-folder-modified', AXED_FOLDER.modified));
        break;
      case 'uninstall': {
        const win = el.appendChild(div(doc, 'es-window'));
        win.append(div(doc, 'es-window-title', UNINSTALL.title), div(doc, 'es-window-body', UNINSTALL.body));
        const bar = win.appendChild(div(doc, 'es-bar'));
        s.fill = bar.appendChild(div(doc, 'es-bar-fill'));
        s.label = win.appendChild(div(doc, 'es-window-pct'));
        break;
      }
      case 'rows':
        s.rows = Array.from({ length: ROWS }, () => el.appendChild(div(doc, 'es-row')));
        break;
      case 'flicker':
      case 'dust':
        break;
      case 'roster': {
        const card = el.appendChild(div(doc, 'es-roster-card'));
        card.append(div(doc, 'es-roster-head', BOARD_TABS.roster));
        card.append(div(doc, 'es-roster-slot you', f.name ?? BOARD_LINES.unnamed));
        for (let i = 1; i < 10; i++) card.append(div(doc, 'es-roster-slot empty'));
        break;
      }
    }
    return s;
  }
}
