import { CONFIG } from '../config';
import type { QualitySetting, Settings } from '../core/save';
import {
  CONTROLS_LINE, DEBUG_CONTROLS, GAME_CONTROLS, PANEL_CONTROLS, PEN_CONTROLS, TOUCH_CONTROLS, TOUCH_LINE, TOUCH_PANEL_CONTROLS, TOUCH_PEN_CONTROLS,
  type Control,
} from './controls';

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

/** The pause menu's heading. Touch mode has no pointer lock to take back: a tap resumes. */
export const resumeHeading = (touch: boolean): string => `${touch ? 'Tap' : 'Click'} to resume`;

/** The one-line reminder under the title and pause menus: the keys, or in touch mode the thumbs and buttons. */
export const menuHint = (touch: boolean): string => (touch ? TOUCH_LINE : CONTROLS_LINE);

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
  private readonly hint: HTMLElement;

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
    this.hint = el(doc, 'p', 'menu-controls', menuHint(false));
    form.append(
      el(doc, 'h1', 'menu-logo', 'SHIFTWALL'),
      el(doc, 'p', 'menu-tag', 'Six pages hold the way out. The walls move at night.'),
      seedRow,
      row,
      ask.box,
      button(doc, 'Settings', () => a.settings()),
      this.hint,
    );
    this.root.append(form);
  }

  get seedText(): string {
    return this.seed.value;
  }

  /** Touch mode: the reminder line names the thumbs and buttons, not the keys. */
  setTouch(on: boolean): void {
    this.hint.textContent = menuHint(on);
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
 * "Click to resume": a click anywhere but the other buttons or the seed resumes, asking for the pointer lock again. In
 * touch mode it reads "Tap to resume", and a tap needs no lock: Game.requestLock engages the run. Quit to title asks
 * first, as everything since the dawn autosave goes with it (M8).
 */
export class PauseMenu extends Layer {
  private readonly heading: HTMLElement;
  private readonly hint: HTMLElement;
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
    this.heading = el(doc, 'h2', 'menu-heading', resumeHeading(false));
    this.hint = el(doc, 'p', 'menu-controls', menuHint(false));
    box.append(this.heading, row, ask.box, this.seedText, this.hint);
    this.root.append(box);
  }

  show(seed: number): void {
    this.seedText.textContent = `Seed ${seed}`;
    this.reveal();
  }

  /** Touch mode: the heading asks for a tap, and the reminder line names the thumbs and buttons, not the keys. */
  setTouch(on: boolean): void {
    this.heading.textContent = resumeHeading(on);
    this.hint.textContent = menuHint(on);
  }

  override hide(): void {
    this.confirm.no();
    super.hide();
  }
}

/** The Graphics row's buttons, as [setting, label]. */
export const GRAPHICS_CHOICES: readonly [QualitySetting, string][] = [['auto', 'Auto'], ['high', 'High'], ['low', 'Low']];
/** The line under the Graphics row: smoothing (MSAA) belongs to the WebGL context, made once at load. */
export const GRAPHICS_NOTE = 'Auto picks by device. Smoothing changes on reload.';

/** The look slider's name: a finger looks in touch mode. */
export const sensitivityLabel = (touch: boolean): string => (touch ? 'Look sensitivity' : 'Mouse sensitivity');

/**
 * The control lists the Settings panel shows, as [heading, controls]: the keys, or in touch mode the thumbs and the
 * buttons on the glass. The debug keys only with ?debug=1, on either.
 */
export function controlSections(debug: boolean, touch = false): [string, readonly Control[]][] {
  const sections: [string, readonly Control[]][] = touch
    ? [
        ['Touch controls', TOUCH_CONTROLS],
        ['Map pen', TOUCH_PEN_CONTROLS],
        ['At the exit panel', TOUCH_PANEL_CONTROLS],
      ]
    : [
        ['Controls', GAME_CONTROLS],
        ['Map pen', PEN_CONTROLS],
        ['At the exit panel', PANEL_CONTROLS],
      ];
  if (debug) {
    const keys = Object.entries(DEBUG_CONTROLS).map(([keys, action]) => ({ keys, action }));
    sections.push(['Debug keys (?debug=1)', keys]);
  }
  return sections;
}

/** A heading and a two-column list: the key on the left, what it does on the right. */
function controlsTable(doc: Document, heading: string, list: readonly Control[]): HTMLElement {
  const section = el(doc, 'section', 'menu-controls-section');
  section.append(el(doc, 'h3', 'menu-subheading', heading));
  const table = el(doc, 'dl', 'menu-keys');
  for (const c of list) table.append(el(doc, 'dt', 'menu-key', c.keys), el(doc, 'dd', 'menu-key-action', c.action));
  section.append(table);
  return section;
}

/**
 * Look sensitivity, invert Y, master volume and Graphics, then every control the game answers to: the keys, or in
 * touch mode the thumbs and buttons. Changes apply at once (smoothing only on reload).
 */
export class SettingsPanel extends Layer {
  private readonly sync: (() => void)[] = [];
  private readonly sensitivityName: HTMLElement;
  private readonly back: HTMLButtonElement;
  /** The control lists now shown, just above Back. */
  private sections: HTMLElement[] = [];
  private touch = false;

  constructor(uiRoot: HTMLElement, settings: Settings, onChange: (s: Settings) => void, private readonly debug = false) {
    super(uiRoot, 'menu-settings');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box menu-settings-box');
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
      const name = el(doc, 'span', '', label);
      const row = el(doc, 'label', 'menu-setting');
      row.append(name, input, value);
      box.append(row);
      return name;
    };
    this.sensitivityName = slider(sensitivityLabel(false), lo, hi, 0.05, () => settings.sensitivity, (v) => (settings.sensitivity = v), (v) => `${v.toFixed(2)}×`);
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
    // Graphics: three buttons, the one in use lit. Not a <label>, which would hand a click on its name to Auto.
    const choices = GRAPHICS_CHOICES.map(([q, text]) => {
      const b = button(doc, text, () => {
        settings.quality = q;
        lit();
        onChange(settings);
      }, 'menu-button menu-choice');
      return { q, b };
    });
    const lit = (): void => {
      for (const { q, b } of choices) b.setAttribute('aria-pressed', String(settings.quality === q));
    };
    this.sync.push(lit);
    const group = el(doc, 'div', 'menu-choices');
    group.append(...choices.map(({ b }) => b));
    const graphics = el(doc, 'div', 'menu-setting');
    graphics.append(el(doc, 'span', '', 'Graphics'), group);
    box.append(graphics, el(doc, 'p', 'menu-note', GRAPHICS_NOTE));
    this.back = button(doc, 'Back', () => this.hide(), 'menu-button menu-primary');
    box.append(this.back);
    this.root.append(box);
    this.showControls();
  }

  /** Touch mode: the slider is "Look sensitivity", and the lists name the thumbs and buttons, not the keys. */
  setTouch(on: boolean): void {
    this.touch = on;
    this.sensitivityName.textContent = sensitivityLabel(on);
    this.showControls();
  }

  private showControls(): void {
    for (const section of this.sections) section.remove();
    this.sections = controlSections(this.debug, this.touch).map(([heading, list]) => controlsTable(this.doc, heading, list));
    this.back.before(...this.sections);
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
