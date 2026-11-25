import { CONFIG } from '../config';
import type { Settings } from '../core/save';

// The menus around a run: the title screen, the pause menu, settings and the end screen. Each is a full-screen layer
// of #ui, hidden until shown. main.ts decides which is up; none of them knows about the others.

/** How a run ended, for the end screen. */
export interface RunSummary {
  won: boolean;
  /** The day as the HUD showed it at the end. */
  day: number;
  pages: number;
  nightsOutside: number;
  caught: number;
  seed: number;
}

export function endTitle(s: Pick<RunSummary, 'won' | 'day'>): string {
  return s.won ? `Escaped on day ${s.day}` : 'The maze kept you.';
}

/** The run in three lines, as [label, value]. */
export function endStats(s: RunSummary): [string, string][] {
  return [
    ['Pages found', `${s.pages} / ${CONFIG.PAGES}`],
    ['Nights survived outside', String(s.nightsOutside)],
    ['Times caught', String(s.caught)],
  ];
}

export const QUIT_CONFIRM = 'Quit to title? Progress since dawn is lost.';
export const NEW_GAME_CONFIRM = 'Start over? Your saved run will be replaced.';

/**
 * An in-page "are you sure" (M8), never a browser dialog: ask() holds an action until yes() runs it or no() drops
 * it. `onChange` hears when the question goes up or down. Pure, so it runs in Node.
 */
export class ConfirmGate {
  private pending: (() => void) | null = null;

  constructor(private readonly onChange: (asking: boolean) => void) {}

  get asking(): boolean {
    return this.pending !== null;
  }

  /** Holds `act` for an answer; with `needed` false (nothing would be lost) it runs at once. */
  ask(act: () => void, needed = true): void {
    if (!needed) return act();
    this.pending = act;
    this.onChange(true);
  }

  yes(): void {
    const act = this.pending;
    if (!act) return;
    this.pending = null;
    this.onChange(false);
    act();
  }

  no(): void {
    if (!this.pending) return;
    this.pending = null;
    this.onChange(false);
  }
}

const CONTROLS = 'WASD move · Shift sprint · E use · F lantern · Tab journal · Space hold breath · Esc pause';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  return Object.assign(doc.createElement(tag), { className, textContent: text });
}

/** A button that does `onClick` and nothing else: the click stops here, so a layer's own click never sees it. */
function button(doc: Document, text: string, onClick: () => void, className = 'menu-button'): HTMLButtonElement {
  const b = el(doc, 'button', className, text);
  b.type = 'button';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/**
 * The question box of a ConfirmGate, standing in for `replaces` while it asks: the text, then Yes and Cancel. Cancel
 * takes the focus, so a stray Enter backs out. Clicks inside it go no further (the pause layer resumes on a click).
 */
function confirmBox(doc: Document, text: string, yes: string, replaces: HTMLElement): { box: HTMLElement; gate: ConfirmGate } {
  const box = el(doc, 'div', 'menu-confirm');
  box.hidden = true;
  box.addEventListener('click', (e) => e.stopPropagation());
  const cancel = button(doc, 'Cancel', () => gate.no());
  const gate = new ConfirmGate((asking) => {
    box.hidden = !asking;
    replaces.hidden = asking;
    if (asking) cancel.focus();
  });
  const row = el(doc, 'div', 'menu-row');
  row.append(button(doc, yes, () => gate.yes(), 'menu-button menu-primary'), cancel);
  box.append(el(doc, 'p', 'menu-confirm-text', text), row);
  return { box, gate };
}

/** A full-screen menu layer. Hiding it drops keyboard focus from inside it, so Space or Enter never presses a hidden button. */
class Layer {
  readonly root: HTMLElement;
  protected readonly doc: Document;

  constructor(uiRoot: HTMLElement, className: string) {
    this.doc = uiRoot.ownerDocument;
    this.root = uiRoot.appendChild(el(this.doc, 'div', `menu ${className}`));
    this.root.hidden = true;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  hide(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    const active = this.doc.activeElement;
    if (active instanceof HTMLElement && this.root.contains(active)) active.blur();
  }

  protected reveal(): void {
    this.root.hidden = false;
  }
}

export interface TitleActions {
  /** The seed field's text, as typed: empty means a random seed. */
  newGame(seedText: string): void;
  continueGame(): void;
  settings(): void;
}

/**
 * SHIFTWALL, a seed field, New Game, Continue (only with a save to resume) and Settings. Enter in the field starts.
 * With a save to resume, New Game first asks whether to replace it (M8).
 */
export class TitleScreen extends Layer {
  private readonly seed: HTMLInputElement;
  private readonly resume: HTMLButtonElement;
  private readonly confirm: ConfirmGate;

  constructor(uiRoot: HTMLElement, a: TitleActions) {
    super(uiRoot, 'menu-title');
    const doc = this.doc;
    const form = el(doc, 'form', 'menu-box');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.confirm.ask(() => a.newGame(this.seed.value), !this.resume.disabled);
    });
    this.seed = Object.assign(el(doc, 'input', 'menu-seed'), { type: 'text', placeholder: 'random', autocomplete: 'off', spellcheck: false });
    const seedRow = el(doc, 'label', 'menu-seed-row', 'Seed');
    seedRow.append(this.seed);
    const start = el(doc, 'button', 'menu-button menu-primary', 'New Game');
    start.type = 'submit';
    this.resume = button(doc, 'Continue', () => a.continueGame());
    const row = el(doc, 'div', 'menu-row');
    row.append(start, this.resume);
    const ask = confirmBox(doc, NEW_GAME_CONFIRM, 'Start over', row);
    this.confirm = ask.gate;
    form.append(
      el(doc, 'h1', 'menu-logo', 'SHIFTWALL'),
      el(doc, 'p', 'menu-tag', 'Six pages hold the way out. The walls move at night.'),
      seedRow,
      row,
      ask.box,
      button(doc, 'Settings', () => a.settings()),
      el(doc, 'p', 'menu-controls', CONTROLS),
    );
    this.root.append(form);
  }

  get seedText(): string {
    return this.seed.value;
  }

  show(canContinue: boolean): void {
    this.resume.disabled = !canContinue;
    this.confirm.no();
    this.reveal();
  }

  override hide(): void {
    this.confirm.no();
    super.hide();
  }
}

export interface PauseActions {
  resume(): void;
  settings(): void;
  quit(): void;
}

/**
 * "Click to resume": a click anywhere but the other buttons or the seed asks for the pointer lock again. Quit to
 * title asks first, as everything since the dawn autosave goes with it (M8).
 */
export class PauseMenu extends Layer {
  private readonly seedText: HTMLElement;
  private readonly confirm: ConfirmGate;

  constructor(uiRoot: HTMLElement, a: PauseActions) {
    super(uiRoot, 'menu-pause');
    const doc = this.doc;
    this.root.addEventListener('click', () => a.resume());
    const box = el(doc, 'div', 'menu-box');
    const row = el(doc, 'div', 'menu-row');
    const ask = confirmBox(doc, QUIT_CONFIRM, 'Quit', row);
    this.confirm = ask.gate;
    row.append(
      button(doc, 'Resume', () => a.resume(), 'menu-button menu-primary'),
      button(doc, 'Settings', () => a.settings()),
      button(doc, 'Quit to title', () => this.confirm.ask(() => a.quit())),
    );
    this.seedText = el(doc, 'p', 'menu-seed-text');
    this.seedText.addEventListener('click', (e) => e.stopPropagation()); // so it can be selected and shared
    box.append(el(doc, 'h2', 'menu-heading', 'Click to resume'), row, ask.box, this.seedText, el(doc, 'p', 'menu-controls', CONTROLS));
    this.root.append(box);
  }

  show(seed: number): void {
    this.seedText.textContent = `Seed ${seed}`;
    this.reveal();
  }

  override hide(): void {
    this.confirm.no();
    super.hide();
  }
}

/** Mouse sensitivity, invert Y and master volume. Every change applies at once and goes to `onChange`. */
export class SettingsPanel extends Layer {
  private readonly sync: (() => void)[] = [];

  constructor(uiRoot: HTMLElement, settings: Settings, onChange: (s: Settings) => void) {
    super(uiRoot, 'menu-settings');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box');
    box.append(el(doc, 'h2', 'menu-heading', 'Settings'));
    const [lo, hi] = CONFIG.SETTINGS.sensitivityRange;
    const slider = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, show: (v: number) => string) => {
      const input = Object.assign(el(doc, 'input', 'menu-slider'), { type: 'range', min: String(min), max: String(max), step: String(step) });
      const value = el(doc, 'span', 'menu-value');
      this.sync.push(() => {
        input.value = String(get());
        value.textContent = show(get());
      });
      input.addEventListener('input', () => {
        set(Number(input.value));
        value.textContent = show(get());
        onChange(settings);
      });
      const row = el(doc, 'label', 'menu-setting', label);
      row.append(input, value);
      box.append(row);
    };
    slider('Mouse sensitivity', lo, hi, 0.05, () => settings.sensitivity, (v) => (settings.sensitivity = v), (v) => `${v.toFixed(2)}×`);
    const invert = Object.assign(el(doc, 'input', 'menu-check'), { type: 'checkbox' });
    this.sync.push(() => (invert.checked = settings.invertY));
    invert.addEventListener('change', () => {
      settings.invertY = invert.checked;
      onChange(settings);
    });
    const invertRow = el(doc, 'label', 'menu-setting', 'Invert Y');
    invertRow.append(invert);
    box.append(invertRow);
    slider('Master volume', 0, 1, 0.05, () => settings.volume, (v) => (settings.volume = v), (v) => `${Math.round(v * 100)}%`);
    box.append(button(doc, 'Back', () => this.hide(), 'menu-button menu-primary'));
    this.root.append(box);
  }

  open(): void {
    for (const f of this.sync) f();
    this.reveal();
  }
}

export interface EndActions {
  newGame(): void;
  title(): void;
}

/** "Escaped on day N" or "The maze kept you.", the run's stats and seed, then New Game or Title. */
export class EndScreen extends Layer {
  private readonly heading: HTMLElement;
  private readonly stats: HTMLElement;
  private readonly seedText: HTMLElement;

  constructor(uiRoot: HTMLElement, a: EndActions) {
    super(uiRoot, 'menu-end');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box');
    this.heading = el(doc, 'h2', 'menu-heading menu-end-title');
    this.stats = el(doc, 'dl', 'menu-stats');
    this.seedText = el(doc, 'p', 'menu-seed-text');
    const row = el(doc, 'div', 'menu-row');
    row.append(button(doc, 'New Game', () => a.newGame(), 'menu-button menu-primary'), button(doc, 'Title', () => a.title()));
    box.append(this.heading, this.stats, this.seedText, row);
    this.root.append(box);
  }

  show(s: RunSummary): void {
    this.root.classList.toggle('won', s.won);
    this.heading.textContent = endTitle(s);
    this.stats.replaceChildren(...endStats(s).flatMap(([k, v]) => [el(this.doc, 'dt', '', k), el(this.doc, 'dd', '', v)]));
    this.seedText.textContent = `Seed ${s.seed}`;
    this.reveal();
  }
}
