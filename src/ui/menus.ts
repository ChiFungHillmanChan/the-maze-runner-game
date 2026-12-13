import { replay } from '../game/replay';
import { TRACKER as ROUTE_TEXT } from '../story/script/routes';
import type { EndingId } from '../story/ids';
import { LANGS, LANG_NAMES, onLangChange, trIn } from '../core/i18n';
import { CONFIG } from '../config';
import { MAX_IMPORT_CHARS, type Settings, type SlotState, type SlotSummary } from '../core/save';
import type { GraphicsController } from '../render/gfx/controller';
import {
  CONTROLS_LINE, DEBUG_CONTROLS, GUN_CONTROLS, KEYPAD_CONTROLS, KEY_GROUPS, PANEL_CONTROLS, PEN_CONTROLS, TOUCH_GROUPS, TOUCH_GUN_CONTROLS,
  TOUCH_KEYPAD_CONTROLS, TOUCH_LINE, TOUCH_PANEL_CONTROLS, TOUCH_PEN_CONTROLS, TOUCH_TRUCK_CONTROLS, TRUCK_CONTROLS, capKind, groupOf, type KeyGroup,
} from './controls';
import { S18V } from '../story/script/s18v';
import { BUILD } from './build';
import { buildGraphicsTab, type ChipInfo, type GraphicsTab } from './graphicsMenu';
import { TitleReel, type ReelMotion } from './titleReel';
import type { TitleLook } from '../story/titleLook';
import { TitleMarks } from './titleMarks';

// The menus around a run: the title screen, the pause menu and settings. Each is a full-screen layer of #ui, hidden
// until shown. main.ts decides which is up; none of them knows about the others.

/** The game's name, as a reader meets it: the tab, the title, the README. */
export const GAME_NAME = 'UNSUPERVISED';
/**
 * The name on the title, in two lines: a small first line over the large one. The large line is GAME_NAME; the small
 * one is the test's number, as the opening types it ("Test #001 started."). The owner named the game on 2026-12-04.
 */
export const LOGO_LEAD = 'TEST #001';
export const LOGO_NAME = GAME_NAME;
/**
 * The line under the name. The owner's own words from the trailer's notes (2026-12-02), picked for the title that day:
 * it says what the beta is about, a test whose maze is patched whenever the bot finds a way.
 */
export const TITLE_TAG = 'Once it finds the way, the maze changes it.';

export const QUIT_CONFIRM = 'Quit to title? Progress since dawn is lost.';
/** New Game or Import on a slot that is not empty (a run, or one that can't be read) asks for a second tap, in the button itself. */
export const OVERWRITE_PROMPT = 'Tap again to overwrite';
/** On the title while the v1 save is still in the browser (spec §10: old saves don't carry over). */
export const LEGACY_NOTE = "A save from an older version of the game can't be continued.";
/** Under a slot's row when the file picked for Import is not an export of this version. */
export const IMPORT_REFUSED = `That file isn't a save from ${GAME_NAME}.`;
/** Under a slot's row when the file was a save but storage refused it (blocked, or full). */
export const IMPORT_NOT_STORED = "The save couldn't be stored in this browser.";

/** Whether the slot holds a run this version can resume, so its row offers Continue. */
export const resumable = (s: SlotState): s is SlotSummary => s !== null && !('unreadable' in s);

/**
 * Whether New Game and Import over the slot need the second tap (R9): it holds a run, or something that can't be read
 * (M4), which one tap must never replace either. Only an empty slot goes at once.
 */
export const overwriteNeedsConfirm = (s: SlotState): boolean => s !== null;

/** A title row's label: `Slot 2 · Day 14`, `Slot 2 · Day 14 · evening` for a dusk save, `Slot 1 · Can't be read`, or `Slot 3 · Empty`. */
export const slotLabel = (s: SlotState, slot: number): string =>
  `Slot ${slot} · ${s === null ? 'Empty' : resumable(s) ? (s.evening === true ? `Day ${s.day} · evening` : `Day ${s.day}`) : "Can't be read"}`;

/** The pause menu's Export save file: `unsupervised-slot2-day14.json`. */
export const exportFileName = (s: SlotSummary): string => `unsupervised-slot${s.slot}-day${s.day}.json`;

/**
 * Where Enter in the seed field starts a New Game: the first empty slot, or nowhere (null) when none is. A slot that
 * can't be read is not empty (M4).
 */
export function firstEmptySlot(slots: readonly SlotState[]): number | null {
  const i = slots.indexOf(null);
  return i < 0 ? null : i + 1;
}

/**
 * The title's recent row, whose Continue is the primary button: the resumable slot with the furthest run, an evening
 * save half a day past that day's dawn. A tie goes to the lower slot; null when no slot can be continued. (Saves carry
 * no saved-at time yet, so the furthest run stands in for the latest.)
 */
export function recentSlot(slots: readonly SlotState[]): number | null {
  let best: number | null = null;
  let furthest = -Infinity;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!resumable(s)) continue;
    const at = s.day + (s.evening === true ? 0.5 : 0);
    if (at > furthest) [best, furthest] = [i + 1, at];
  }
  return best;
}

/**
 * The overwrite confirm of New Game and Import (R9), never a browser dialog: over a filled slot a tap goes ahead only
 * as the second within CONFIG.SAVES.overwriteWindowMs, the first only arms it; over an empty slot every tap goes at
 * once. One per button. Times are ms on one clock. Pure, so it runs in Node.
 */
export class TapAgain {
  /** When the first tap came; -Infinity while not armed. */
  private armedAt = -Infinity;

  constructor(private readonly windowMs: number = CONFIG.SAVES.overwriteWindowMs) {}

  /** Whether a tap at `now` would go ahead. */
  armed(now: number): boolean {
    return now - this.armedAt < this.windowMs;
  }

  /**
   * True when this tap goes ahead: at once when `needed` is false (nothing to overwrite), else only as the second tap
   * in time. Otherwise it arms, and returns false.
   */
  tap(now: number, needed = true): boolean {
    if (!needed) return true;
    if (this.armed(now)) {
      this.armedAt = -Infinity;
      return true;
    }
    this.armedAt = now;
    return false;
  }

  reset(): void {
    this.armedAt = -Infinity;
  }
}

/** Hands the viewer `text` as a JSON file named `name`, through an object URL. */
export function downloadText(doc: Document, name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(doc.createElement('a'), { href: url, download: name });
  doc.body.append(a);
  a.click();
  a.remove();
  // Some browsers read the URL only after the click returns; it is let go once the download has surely begun.
  doc.defaultView?.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The pause menu's heading. Touch mode has no pointer lock to take back: a tap resumes. */
export const resumeHeading = (touch: boolean): string => (touch ? 'Tap to resume' : 'Click to resume');

/**
 * The one-line reminder under the title and pause menus: the keys, or in touch mode the thumbs and buttons. Where the
 * menu is too narrow for one line it wraps only after a dot: every other space is a no-break one, so each control stays
 * whole (`M map pen`) with its dot after it, and no line starts with the separator.
 */
export const menuHint = (touch: boolean): string =>
  (touch ? TOUCH_LINE : CONTROLS_LINE).split(' · ').map((control) => control.replace(/ /g, '\u00A0')).join('\u00A0· ');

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

/** A `tag` element with a class and its text. */
export function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  return Object.assign(doc.createElement(tag), { className, textContent: text });
}

/** A button that does `onClick` and nothing else: the click stops here, so a layer's own click never sees it. */
export function button(doc: Document, text: string, onClick: () => void, className = 'menu-button'): HTMLButtonElement {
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
export class Layer {
  readonly root: HTMLElement;
  protected readonly doc: Document;
  /**
   * What Escape does while the layer is up (its Back or its Close), for a layer that sets one before it reveals
   * itself. Null, as on most menus, leaves the key alone and listens for nothing.
   */
  protected onEscape: (() => void) | null = null;
  private escapeHeard = false;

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
    this.hearEscape(false);
    const active = this.doc.activeElement;
    if (active instanceof HTMLElement && this.root.contains(active)) active.blur();
  }

  protected reveal(): void {
    this.root.hidden = false;
    this.hearEscape(this.onEscape !== null);
  }

  /** Escape is heard on the document, wherever the focus is, and only while the layer is up with an onEscape. */
  private hearEscape(on: boolean): void {
    if (on === this.escapeHeard) return;
    this.escapeHeard = on;
    if (on) this.doc.addEventListener('keydown', this.escapeKey);
    else this.doc.removeEventListener('keydown', this.escapeKey);
  }

  /** A press of Escape; a key still held from before (its repeats) is none. */
  private readonly escapeKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !e.repeat) this.onEscape?.();
  };
}

function gamepadHint(doc: Document): HTMLElement {
  return el(doc, 'p', 'menu-controls pad-controls', 'D-pad to move through menus · A to select · B to go back · Start to pause');
}

export interface TitleActions {
  /** A new run in `slot`, from the seed field's text as typed: empty means a random seed. */
  newGame(slot: number, seedText: string): void;
  /** The first ending unlocks route and replay preferences. */
  replayAvailable?(): boolean;
  continueGame(slot: number): void;
  /** Stores an exported file's text in `slot`: null when it went in, else the line to show under the slot's row. */
  importFile(slot: number, text: string): string | null;
  /** The slots as stored now, 1..SLOTS in order. */
  slots(): SlotState[];
  settings(): void;
  /** The browser's endings book, over the title (endingsTab EndingsBookLayer). */
  endings(): void;
  /** The content notice again, over the title (contentNotice ContentNotice). */
  notice(): void;
  /** The Report a Problem panel, over the title (ui/reportPanel). */
  report(): void;
}

/** The title's panes: the main menu, and the two that hold the save slots. One shows at a time. */
export type TitlePane = 'main' | 'new' | 'load';

/** The main menu's entries, top to bottom. Continue is there only with a run to continue, and the first entry is the primary one. */
export function titleEntries(recent: number | null): string[] {
  return [...(recent === null ? [] : ['Continue']), 'New Game', 'Load Game', 'Settings', 'Endings', 'Content notice', 'Report a Problem'];
}

/** A row's button in the New Game pane. Over a slot that is not empty the first tap arms it (OVERWRITE_PROMPT). */
export const START_HERE = 'Start here';
/** Under the New Game pane's heading. */
export const NEW_GAME_LINE = 'Pick a slot to start in.';
/** Under the seed field. */
export const SEED_LINE = 'The same seed always builds the same maze. Leave it empty for a random one.';
/** Under the Load Game pane's heading. */
export const LOAD_GAME_LINE = 'Continue a run, or import a save file exported from the pause menu.';

/** The build the page is, under the title's reminder line: the commit it was built from, so a report can name it. */
export const buildLine = (build: string): string => `Build ${build}`;

/** One slot's row in a pane: its label, its buttons and the line under them. */
interface SlotRow {
  root: HTMLElement;
  note: HTMLElement;
  /** The button a keyboard lands on when the pane opens, if this row has the pane's first choice. */
  lead: HTMLButtonElement | null;
  /** Takes back an armed overwrite. */
  disarm(): void;
}

/**
 * The title: the game's name and the main menu down the left, over a reel of the game (ui/titleReel) with a tile per scene at
 * the bottom right. The menu is Continue (the furthest run: recentSlot), New Game, Load Game, Settings, Endings (the
 * browser's endings book), Content notice and Report a Problem; the first of them is the primary entry. New Game and
 * Load Game each open a pane in the menu's place, with a row per save slot and Back:
 * - New Game: Start here on each slot, and the seed. Enter in the seed field starts in the first empty slot.
 * - Load Game: Continue on a slot with a run (the recent one first), and Import on every slot, which reads a file from a
 *   hidden file input; one that is refused leaves the slot as it was and says so under its row.
 * Start here and Import over any slot that is not empty (a run, or a save that can't be read: M4) need a second tap
 * within CONFIG.SAVES.overwriteWindowMs (R9). Escape goes back from a pane, and the arrow keys walk the buttons.
 */
export class TitleScreen extends Layer {
  private readonly reel: TitleReel;
  /** The marks an ending leaves on the title (beta stage 13: ui/titleMarks). */
  private readonly marks: TitleMarks;
  private readonly seed: HTMLInputElement;
  private readonly replayPanel: HTMLElement;
  private replayChoice: (() => void) | null = null;
  private readonly hint: HTMLElement;
  private readonly legacy: HTMLElement;
  private readonly status: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly newPane: HTMLElement;
  private readonly loadPane: HTMLElement;
  private readonly newSlots: HTMLElement;
  private readonly loadSlots: HTMLElement;
  private readonly file: HTMLInputElement;
  private summaries: SlotState[] = [];
  /** The rows of each pane, in slot order. */
  private newRows: SlotRow[] = [];
  private loadRows: SlotRow[] = [];
  /** The main menu's buttons by their text, for Back to return the focus to the one that opened the pane. */
  private entries = new Map<string, HTMLButtonElement>();
  private pane: TitlePane = 'main';
  /** The slot the file input is choosing a file for; 0 for none. */
  private importing = 0;

  /** `motion`: 'still' keeps the backdrop a picture (the UI gallery); 'auto' plays the reel where a video may play. */
  constructor(uiRoot: HTMLElement, private readonly a: TitleActions, motion: ReelMotion = 'auto') {
    super(uiRoot, 'menu-title');
    const doc = this.doc;
    this.reel = new TitleReel(doc, motion);
    const form = el(doc, 'form', 'menu-box title-column');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const slot = firstEmptySlot(this.summaries);
      if (slot !== null) this.startNew(slot);
    });
    // The seed is the form's one text field, so Enter in it submits the form: a New Game in the first empty slot. It
    // keeps what was typed while its pane is closed.
    this.seed = Object.assign(el(doc, 'input', 'menu-seed-field'), { type: 'text', placeholder: 'random', autocomplete: 'off', spellcheck: false });
    const seedRow = el(doc, 'label', 'menu-seed-row', 'Seed');
    seedRow.append(this.seed);
    this.legacy = el(doc, 'p', 'menu-legacy', LEGACY_NOTE);
    this.legacy.hidden = true;
    this.status = el(doc, 'p', 'menu-status');
    this.status.setAttribute('role', 'status');
    this.menu = el(doc, 'nav', 'title-pane title-menu');
    this.menu.setAttribute('aria-label', 'Main menu');
    this.newSlots = el(doc, 'div', 'menu-slots');
    this.loadSlots = el(doc, 'div', 'menu-slots');
    this.replayPanel = el(doc, 'div', 'replay-panel');
    this.replayPanel.hidden = true;
    this.newPane = this.slotPane('title-new', 'New Game', NEW_GAME_LINE, this.replayPanel, this.newSlots, seedRow, el(doc, 'p', 'title-pane-note', SEED_LINE));
    this.loadPane = this.slotPane('title-load', 'Load Game', LOAD_GAME_LINE, this.loadSlots);
    // The name in two lines; read aloud, it is the name as written.
    const logo = el(doc, 'h1', 'menu-logo');
    logo.setAttribute('aria-label', GAME_NAME);
    logo.append(el(doc, 'span', 'menu-logo-lead', LOGO_LEAD), el(doc, 'span', 'menu-logo-name', LOGO_NAME));
    this.marks = new TitleMarks(doc);
    logo.append(this.marks.folder, this.marks.sticker);
    this.reel.root.append(this.marks.grass);
    form.append(
      logo,
      this.marks.reinstalled,
      el(doc, 'p', 'menu-tag', TITLE_TAG),
      this.status,
      this.legacy,
      this.menu,
      this.newPane,
      this.loadPane,
    );
    this.hint = el(doc, 'p', 'menu-controls', menuHint(false));
    const foot = el(doc, 'div', 'title-foot');
    foot.append(this.hint, gamepadHint(doc), el(doc, 'p', 'title-build', buildLine(BUILD)));
    // Out of sight but not display:none, which some mobile browsers will not open a picker for. Outside the form, so
    // it never counts towards Enter in the seed field.
    this.file = Object.assign(el(doc, 'input', 'menu-file'), { type: 'file', accept: '.json,application/json', tabIndex: -1 });
    this.file.setAttribute('aria-hidden', 'true');
    this.file.addEventListener('change', () => this.onFile());
    this.root.append(this.reel.root, form, this.reel.picker, foot, this.file, this.marks.test);
    // A click or tap on the picture itself, the layer's own ground where the reel shows through and nothing else is,
    // pauses the reel on its frame, or plays it on (TitleReel.toggle). The menu, the tiles and the foot take their own.
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.reel.toggle();
    });
    this.root.setAttribute('data-pane', this.pane);
    doc.addEventListener('keydown', (e) => this.onKey(e as KeyboardEvent));
  }

  get seedText(): string {
    return this.seed.value;
  }

  /** The marks the last ending leaves (story/titleLook), and the test's number at the bottom right; none: the title as it is. */
  setLook(look: TitleLook | null, test: number): void {
    this.marks.set(look, test);
    this.reel.setEmpty(look === 'empty');
  }

  /** Touch mode: the reminder line names the thumbs and buttons, not the keys. */
  setTouch(on: boolean): void {
    this.hint.textContent = menuHint(on);
  }

  /** The line under the tag: the graphics test, or a notice. It replaces what was there; '' clears it. */
  setStatus(text: string): void {
    this.status.textContent = text;
  }

  /** Clears the line if it still says `text`, so a later notice stays. */
  clearStatus(text: string): void {
    if (this.status.textContent === text) this.setStatus('');
  }

  /** Up on the main menu, with the slots as stored now; `legacy` adds the line about a v1 save. */
  show(legacy: boolean): void {
    this.legacy.hidden = !legacy;
    this.showSlots();
    this.showPane('main');
    this.reveal();
    this.reel.setShown(true);
  }

  override hide(): void {
    this.disarm();
    this.importing = 0;
    this.reel.setShown(false);
    super.hide();
  }

  /** The reel holds still while `run` is under way (the graphics test's timed frames): TitleReel.heldDuring. */
  reelHeldDuring<T>(run: () => Promise<T>): Promise<T> {
    return this.reel.heldDuring(run);
  }

  /** A pane with a row per slot: its heading, a line on what it is for, the rows, whatever else it holds, then Back. */
  private slotPane(className: string, heading: string, line: string, ...rest: HTMLElement[]): HTMLElement {
    const pane = el(this.doc, 'section', `title-pane ${className}`);
    pane.hidden = true;
    pane.append(
      el(this.doc, 'h2', 'title-pane-heading', heading),
      el(this.doc, 'p', 'title-pane-line', line),
      ...rest,
      button(this.doc, 'Back', () => this.showPane('main', true), 'menu-button menu-ghost title-back'),
    );
    return pane;
  }

  /**
   * Shows `pane` in the menu's place, taking back any armed overwrite. With `focus` (a press or a key brought it up) the
   * keyboard lands on the pane's first choice, or back on the entry that opened the pane it leaves.
   */
  private showPane(pane: TitlePane, focus = false): void {
    this.disarm();
    const from = this.pane;
    this.pane = pane;
    this.root.setAttribute('data-pane', pane);
    this.menu.hidden = pane !== 'main';
    this.newPane.hidden = pane !== 'new';
    this.loadPane.hidden = pane !== 'load';
    if (!focus) return;
    const rows = pane === 'new' ? this.newRows : this.loadRows;
    const lead = pane === 'main' ? this.entries.get(from === 'new' ? 'New Game' : 'Load Game') : rows.find((r) => r.lead)?.lead;
    if (pane === 'new' && this.replayChoice) {
      // A pin could have changed in the title's book since the slots were drawn.
      this.setupReplay(recentSlot(this.summaries));
      this.replayPanel.querySelector?.<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
    }
    else lead?.focus();
  }

  private disarm(): void {
    for (const r of [...this.newRows, ...this.loadRows]) r.disarm();
  }

  private setupReplay(recent: number | null): void {
    this.replayChoice = null;
    this.replayPanel.hidden = true;
    if (!this.a.replayAvailable?.()) return;
    const doc = this.doc, t = ROUTE_TEXT;
    const routes = el(doc, 'div', 'route-controls');
    const options: [EndingId | null, string][] = [
      [null, t.free], ['write', t.lift], ['out', t.wall], ['all', t.rescue], ['scare', t.dev],
    ];
    let chosen = replay.pin;
    if (chosen && !options.some(([id]) => id === chosen)) options.push([chosen, 'Pinned']);
    const sync = (): void => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === chosen)));
    const buttons = options.map(([id, label]) => button(doc, label, () => { chosen = id; sync(); }, 'route-pick'));
    routes.append(...buttons);
    sync();
    const quick = el(doc, 'label', 'replay-toggle');
    const check = Object.assign(el(doc, 'input', 'replay-check'), { type: 'checkbox', checked: replay.quick });
    quick.append(check, el(doc, 'span', '', t.quick));
    const seeds = el(doc, 'div', 'route-controls');
    const last = recent === null ? null : this.summaries[recent - 1];
    const previous = replay.previous ?? (resumable(last) ? last.seed : null);
    const useSeed = (value: string): void => {
      this.seed.value = value;
      this.seed.focus();
    };
    if (previous !== null) seeds.append(button(doc, t.same, () => useSeed(String(previous)), 'route-pick'));
    seeds.append(button(doc, t.fresh, () => useSeed(''), 'route-pick'));
    const heading = this.newPane.querySelector?.('.title-pane-heading');
    if (heading) heading.textContent = t.replay;
    this.replayPanel.replaceChildren(el(doc, 'p', 'title-pane-note', t.kept), routes, quick, seeds);
    this.replayPanel.hidden = false;
    // Commit only after Start here passes the existing overwrite confirmation.
    this.replayChoice = () => replay.start({ pin: chosen, quick: check.checked });
  }

  private startNew(slot: number): void {
    this.replayChoice?.();
    this.a.newGame(slot, this.seed.value);
  }

  private showSlots(): void {
    this.disarm();
    this.summaries = this.a.slots();
    const recent = recentSlot(this.summaries);
    this.setupReplay(recent);
    const acts: Record<string, () => void> = {
      Continue: () => recent !== null && this.a.continueGame(recent),
      'New Game': () => this.showPane('new', true),
      'Load Game': () => this.showPane('load', true),
      Settings: () => this.a.settings(),
      Endings: () => this.a.endings(),
      'Content notice': () => this.a.notice(),
      'Report a Problem': () => this.a.report(),
    };
    this.entries = new Map(titleEntries(recent).map((text, i) => [text, button(this.doc, text, acts[text], i === 0 ? 'title-item title-primary' : 'title-item')]));
    if (this.replayChoice) this.entries.get('New Game')!.textContent = ROUTE_TEXT.replay;
    // Continue names the run it continues, in the button itself.
    if (recent !== null) this.entries.get('Continue')?.append(el(this.doc, 'span', 'title-item-note', slotLabel(this.summaries[recent - 1], recent)));
    this.menu.replaceChildren(...this.entries.values());
    const firstEmpty = firstEmptySlot(this.summaries);
    this.newRows = this.summaries.map((s, i) => this.newRow(s, i + 1, firstEmpty));
    this.loadRows = this.summaries.map((s, i) => this.loadRow(s, i + 1, recent));
    this.newSlots.replaceChildren(...this.newRows.map((r) => r.root));
    // The recent row is listed first, the rest in slot order; `loadRows` stays in slot order for note().
    const listed = recent === null ? this.loadRows : [this.loadRows[recent - 1], ...this.loadRows.filter((_, i) => i !== recent - 1)];
    this.loadSlots.replaceChildren(...listed.map((r) => r.root));
  }

  /** A slot's row: its label on the left, `buttons` on the right, and a line under them that stays hidden until it has something to say. */
  private slotRow(s: SlotState, slot: number, className: string, buttons: HTMLButtonElement[]): { root: HTMLElement; note: HTMLElement } {
    const root = el(this.doc, 'div', className);
    const note = el(this.doc, 'p', 'menu-slot-note');
    note.hidden = true;
    const group = el(this.doc, 'div', 'menu-slot-buttons');
    group.append(...buttons);
    root.append(el(this.doc, 'span', 'menu-slot-label', slotLabel(s, slot)), group, note);
    return { root, note };
  }

  /**
   * New Game's row: Start here. The first empty slot's is the pane's one primary button (`firstEmpty`, where Enter in
   * the seed field starts too); with every slot full there is none, as each would overwrite something.
   */
  private newRow(s: SlotState, slot: number, firstEmpty: number | null): SlotRow {
    const lead = slot === (firstEmpty ?? 1);
    const start = this.overwriteButton(START_HERE, overwriteNeedsConfirm(s), () => this.startNew(slot), slot === firstEmpty ? 'menu-button menu-primary' : 'menu-button');
    return { ...this.slotRow(s, slot, s === null ? 'menu-slot empty' : 'menu-slot', [start.b]), lead: lead ? start.b : null, disarm: start.disarm };
  }

  /** Load Game's row: Continue where the slot holds a run (the recent one's is the pane's primary button), and Import. */
  private loadRow(s: SlotState, slot: number, recent: number | null): SlotRow {
    const load = this.overwriteButton('Import', overwriteNeedsConfirm(s), () => this.chooseFile(slot), 'menu-button');
    const go = resumable(s) ? button(this.doc, 'Continue', () => this.a.continueGame(slot), slot === recent ? 'menu-button menu-primary' : 'menu-button') : null;
    const className = slot === recent ? 'menu-slot recent' : s === null ? 'menu-slot empty' : 'menu-slot';
    const lead = slot === (recent ?? 1) ? (go ?? load.b) : null;
    return { ...this.slotRow(s, slot, className, go ? [go, load.b] : [load.b]), lead, disarm: load.disarm };
  }

  /**
   * A button that would replace what the slot holds: over a slot that is not empty (`filled`) the first tap only arms
   * it, reading OVERWRITE_PROMPT until the window runs out, and a second in time does `act` (TapAgain decides). Over an
   * empty slot it does `act` at once.
   */
  private overwriteButton(label: string, filled: boolean, act: () => void, className: string): { b: HTMLButtonElement; disarm(): void } {
    const win = this.doc.defaultView;
    const gate = new TapAgain();
    let timer = 0;
    const disarm = (): void => {
      win?.clearTimeout(timer);
      gate.reset();
      b.textContent = label;
      b.classList.remove('armed');
    };
    const b = button(this.doc, label, () => {
      if (!gate.tap(performance.now(), filled)) {
        b.textContent = OVERWRITE_PROMPT;
        b.classList.add('armed');
        win?.clearTimeout(timer);
        timer = win?.setTimeout(disarm, CONFIG.SAVES.overwriteWindowMs) ?? 0;
        return;
      }
      disarm();
      act();
    }, className);
    return { b, disarm };
  }

  /**
   * The keyboard on the title, while nothing is up over it: Escape goes back from a pane, and the up and down arrows
   * walk the buttons of the pane showing (from none focused, to its first or last). Typing in the seed field is left alone.
   */
  private onKey(e: KeyboardEvent): void {
    if (!this.isOpen || e.defaultPrevented || this.covered()) return;
    if (e.key === 'Escape') {
      if (this.pane === 'main') return;
      e.preventDefault();
      return this.showPane('main', true);
    }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 || this.doc.activeElement === this.seed) return;
    const within = this.pane === 'main' ? this.menu : this.pane === 'new' ? this.newPane : this.loadPane;
    const stops = [...within.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (stops.length === 0) return;
    e.preventDefault();
    const at = stops.indexOf(this.doc.activeElement as HTMLButtonElement);
    stops[at < 0 ? (step > 0 ? 0 : stops.length - 1) : (at + step + stops.length) % stops.length].focus();
  }

  /** Whether another menu layer is up over the title (Settings, the report, a start's card): the keys are theirs then. */
  private covered(): boolean {
    return [...(this.root.parentElement?.children ?? [])].some((layer) => layer !== this.root && layer.classList.contains('menu') && !(layer as HTMLElement).hidden);
  }

  /** Import: the picker opens for `slot`, inside the tap's gesture. */
  private chooseFile(slot: number): void {
    this.importing = slot;
    this.file.value = ''; // so picking the same file again still fires a change
    this.file.click();
  }

  /** The file is read and handed over; a refusal shows under the slot's row and leaves the slot as it was. */
  private onFile(): void {
    const file = this.file.files?.[0];
    const slot = this.importing;
    if (!file || slot === 0) return;
    if (file.size > MAX_IMPORT_CHARS) return this.note(slot, IMPORT_REFUSED);
    file.text().then(
      (text) => {
        if (!this.isOpen || this.importing !== slot) return; // the title went, or another Import began, while it read
        this.importing = 0;
        const refused = this.a.importFile(slot, text);
        if (refused) return this.note(slot, refused);
        // The slot holds the imported run now: the rows are drawn again, still on Load Game, with its Continue to press.
        this.showSlots();
        this.showPane('load', true);
      },
      () => this.note(slot, IMPORT_REFUSED),
    );
  }

  private note(slot: number, text: string): void {
    const row = this.loadRows[slot - 1];
    if (!row) return;
    row.note.textContent = text;
    row.note.hidden = false;
  }
}

export interface PauseActions {
  resume(): void;
  settings(): void;
  /** Downloads the run's last save (its last dawn's, or its start's) and its marks as a file. */
  exportSave(): void;
  quit(): void;
}

/**
 * "Click to resume": a click anywhere but the other buttons or the seed resumes, asking for the pointer lock again. In
 * touch mode it reads "Tap to resume", and a tap needs no lock: Game.requestLock engages the run. Export save downloads
 * the run's last save as the run holds it (spec §10: a browser clearing its storage must not wipe a long game). Quit
 * to title asks first, as everything since the dawn autosave goes with it (M8).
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
      button(doc, 'Export save', () => a.exportSave()),
      button(doc, 'Quit to title', () => this.confirm.ask(() => a.quit())),
    );
    this.seedText = el(doc, 'p', 'menu-seed-text');
    this.seedText.addEventListener('click', (e) => e.stopPropagation()); // so it can be selected and shared
    this.heading = el(doc, 'h2', 'menu-heading', resumeHeading(false));
    this.hint = el(doc, 'p', 'menu-controls', menuHint(false));
    box.append(this.heading, row, ask.box, this.seedText, this.hint, gamepadHint(doc));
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

/** The look slider's name: a finger looks in touch mode. */
export const sensitivityLabel = (touch: boolean): string => (touch ? 'Look sensitivity' : 'Mouse sensitivity');

/**
 * The tables the Settings panel shows, in order: the keys grouped as a player looks for them (moving, talking, working,
 * the journal, the missions, the night, the game), then the map pen and the exit panel. In touch mode the thumbs and the
 * buttons on the glass instead. The debug keys only with ?debug=1, on either.
 */
export function keyGroups(debug: boolean, touch = false): KeyGroup[] {
  const groups: KeyGroup[] = touch
    ? [...TOUCH_GROUPS, groupOf('Map pen', TOUCH_PEN_CONTROLS), groupOf('At the exit panel', TOUCH_PANEL_CONTROLS)]
    : [...KEY_GROUPS, groupOf('Map pen', PEN_CONTROLS), groupOf('At the exit panel', PANEL_CONTROLS)];
  // What a player meets late, each in a table of its own as the exit panel is: the truck, the box's keypad and the gun.
  groups.push(
    groupOf('In the truck', touch ? TOUCH_TRUCK_CONTROLS : TRUCK_CONTROLS),
    groupOf("At the box's keypad", touch ? TOUCH_KEYPAD_CONTROLS : KEYPAD_CONTROLS),
    groupOf('With the gun', touch ? TOUCH_GUN_CONTROLS : GUN_CONTROLS),
  );
  if (debug) groups.push(groupOf('Debug keys (?debug=1)', Object.entries(DEBUG_CONTROLS).map(([keys, action]) => ({ keys, action }))));
  return groups;
}

/**
 * A group as a table under its heading. Each row: the caps (a key raised, a button on the glass as a pill, a hand's
 * movement outlined) with how or where in italics under them, then what it does in bold and the rest in a soft line.
 */
export function keyTable(doc: Document, group: KeyGroup): HTMLElement {
  const section = el(doc, 'section', 'menu-keygroup');
  const table = el(doc, 'table', 'menu-keytable');
  const body = el(doc, 'tbody', '');
  for (const row of group.rows) {
    const keys = el(doc, 'th', 'menu-keytable-keys');
    keys.setAttribute('scope', 'row');
    const caps = el(doc, 'span', 'menu-caps');
    row.caps.forEach((cap, i) => {
      // A cap reads as its button does: the keypad's Back is the key that takes a letter away (trIn 'keypad').
      const kbd = el(doc, 'kbd', `menu-cap menu-cap-${capKind(cap)}`, cap === 'Back' ? trIn('keypad', cap) : cap);
      if (cap === 'Back') kbd.translate = false;
      if (i === 0 || !row.join) return void caps.append(kbd);
      // The join word goes with the cap after it, so a row that wraps never ends on a bare `or`.
      const next = el(doc, 'span', 'menu-cap-next');
      next.append(el(doc, 'span', 'menu-cap-join', row.join), kbd);
      caps.append(next);
    });
    keys.append(caps);
    if (row.how) keys.append(el(doc, 'span', 'menu-cap-how', row.how));
    const what = el(doc, 'td', 'menu-keytable-what');
    what.append(el(doc, 'span', 'menu-key-title', row.title));
    if (row.detail) what.append(el(doc, 'span', 'menu-key-detail', row.detail));
    const tr = el(doc, 'tr', '');
    tr.append(keys, what);
    body.append(tr);
  }
  table.append(body);
  section.append(el(doc, 'h3', 'menu-subheading', group.title), table);
  return section;
}

export type SettingsTab = 'game' | 'controls' | 'graphics' | 'sound';
/** Settings' tabs, as [tab, label], in order. */
export const SETTINGS_TABS: readonly [SettingsTab, string][] = [['game', 'Game'], ['controls', 'Controls'], ['graphics', 'Graphics'], ['sound', 'Sound']];

/**
 * Settings, in tabs: Game (language, view, camera motion, guide trail and captions), Controls (every control the game answers to: the keys, or in
 * touch mode the thumbs and buttons), Graphics (graphicsMenu.ts) and Sound (master volume). Changes apply at once.
 * The tabs stay in sight while a long tab scrolls.
 */
export class SettingsPanel extends Layer {
  private readonly sync: (() => void)[] = [];
  private readonly box: HTMLElement;
  private readonly sensitivityName: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly graphicsTab: GraphicsTab;
  private readonly tabs: { tab: SettingsTab; button: HTMLButtonElement; pane: HTMLElement }[];
  private touch = false;

  /**
   * `graphics` drives the Graphics tab; `chipInfo` fills its "This computer" box, read afresh each time it is drawn;
   * `onTest` runs Test again, settling when the test has (null hides the button). `onClose` hears the panel close.
   */
  constructor(
    uiRoot: HTMLElement,
    settings: Settings,
    onChange: (s: Settings) => void,
    graphics: GraphicsController,
    chipInfo: () => ChipInfo,
    onTest: (() => Promise<void>) | null,
    private readonly debug = false,
    private readonly onClose: () => void = () => {},
  ) {
    super(uiRoot, 'menu-settings');
    const doc = this.doc;
    this.box = el(doc, 'div', 'menu-box menu-settings-box');
    const tabPanel = (tab: SettingsTab): HTMLElement => {
      const p = el(doc, 'div', '');
      p.id = `settings-${tab}`;
      p.setAttribute('role', 'tabpanel');
      return p;
    };
    const panes: Record<SettingsTab, HTMLElement> = { game: tabPanel('game'), controls: tabPanel('controls'), graphics: tabPanel('graphics'), sound: tabPanel('sound') };
    const [lo, hi] = CONFIG.SETTINGS.sensitivityRange;
    const slider = (pane: HTMLElement, label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, show: (v: number) => string) => {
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
      pane.append(row);
      return { name, input };
    };
    this.sensitivityName = slider(panes.game, sensitivityLabel(false), lo, hi, 0.05, () => settings.sensitivity, (v) => (settings.sensitivity = v), (v) => `${v.toFixed(2)}×`).name;
    const invert = Object.assign(el(doc, 'input', 'menu-check'), { type: 'checkbox' });
    this.sync.push(() => (invert.checked = settings.invertY));
    invert.addEventListener('change', () => {
      settings.invertY = invert.checked;
      onChange(settings);
    });
    const invertRow = el(doc, 'label', 'menu-setting', 'Invert Y');
    invertRow.append(invert);
    panes.game.append(invertRow);
    // The guide's footprint trail, on by default; off hides only the prints, and the Today card stays.
    const trail = Object.assign(el(doc, 'input', 'menu-check'), { type: 'checkbox' });
    this.sync.push(() => (trail.checked = settings.guideTrail));
    trail.addEventListener('change', () => {
      settings.guideTrail = trail.checked;
      onChange(settings);
    });
    const trailRow = el(doc, 'label', 'menu-setting', 'Guide trail');
    trailRow.append(trail);
    panes.game.append(trailRow);
    // Third person (the default view); off is the first-person camera.
    const third = Object.assign(el(doc, 'input', 'menu-check'), { type: 'checkbox' });
    this.sync.push(() => (third.checked = settings.view === 'third'));
    third.addEventListener('change', () => {
      settings.view = third.checked ? 'third' : 'first';
      onChange(settings);
    });
    const thirdRow = el(doc, 'label', 'menu-setting', 'Third person');
    thirdRow.append(third);
    panes.game.append(thirdRow);
    const motion = Object.assign(el(doc, 'input', 'menu-check'), { type: 'checkbox' });
    this.sync.push(() => (motion.checked = settings.reducedMotion));
    motion.addEventListener('change', () => {
      settings.reducedMotion = motion.checked;
      onChange(settings);
    });
    const motionRow = el(doc, 'label', 'menu-setting', 'Reduce camera motion');
    motionRow.append(motion);
    panes.game.append(motionRow);
    // The dev's captions whole at once instead of typed (beta §17.1), off by default.
    const instant = Object.assign(el(doc, 'input', 'menu-check'), { type: 'checkbox' });
    this.sync.push(() => (instant.checked = settings.instantText));
    instant.addEventListener('change', () => {
      settings.instantText = instant.checked;
      onChange(settings);
    });
    const instantRow = el(doc, 'label', 'menu-setting', S18V['settings.instant']);
    instantRow.append(instant);
    panes.game.append(instantRow);
    // The language, first in the Game tab: each choice in its own words (translate="no"), the one on lit.
    const langs = el(doc, 'div', 'gfx-seg menu-lang');
    langs.setAttribute('role', 'group');
    langs.setAttribute('aria-label', 'Language');
    const langButtons = LANGS.map((l) => {
      const b = button(doc, LANG_NAMES[l], () => {
        settings.language = l;
        for (const o of langButtons) o.b.setAttribute('aria-pressed', String(o.l === l));
        langPick.value = l;
        onChange(settings);
      }, '');
      b.setAttribute('translate', 'no');
      b.lang = l;
      langs.append(b);
      return { l, b };
    });
    // On a phone the thirteen buttons would fill the pane: the same choice as the system's own picker (the CSS shows
    // one or the other). Each name stays in its own words; the picker's own label is read in the language on.
    const langPick = el(doc, 'select', 'menu-lang-pick');
    langPick.setAttribute('aria-label', 'Language');
    for (const l of LANGS) langPick.append(Object.assign(el(doc, 'option', '', LANG_NAMES[l]), { value: l, lang: l, translate: false }));
    langPick.addEventListener('change', () => {
      const l = LANGS.find((x) => x === langPick.value);
      if (!l) return;
      settings.language = l;
      for (const o of langButtons) o.b.setAttribute('aria-pressed', String(o.l === l));
      onChange(settings);
    });
    this.sync.push(() => {
      for (const o of langButtons) o.b.setAttribute('aria-pressed', String(o.l === settings.language));
      langPick.value = settings.language;
    });
    const langRow = el(doc, 'div', 'menu-setting menu-setting-lang');
    langRow.append(el(doc, 'span', '', 'Language'), langs, langPick);
    panes.game.prepend(langRow);
    slider(panes.sound, 'Master volume', 0, 1, 0.05, () => settings.volume, (v) => (settings.volume = v), (v) => `${Math.round(v * 100)}%`);
    // The music: a checkbox like Invert Y, then its own volume, which is disabled while the music is off.
    const music = Object.assign(el(doc, 'input', 'menu-check'), { type: 'checkbox' });
    const musicRow = el(doc, 'label', 'menu-setting', 'Music');
    musicRow.append(music);
    panes.sound.append(musicRow);
    const musicVolume = slider(panes.sound, 'Music volume', 0, 1, 0.05, () => settings.music, (v) => (settings.music = v), (v) => `${Math.round(v * 100)}%`).input;
    const musicSync = () => {
      musicVolume.disabled = !settings.musicOn;
    };
    this.sync.push(() => {
      music.checked = settings.musicOn;
      musicSync();
    });
    music.addEventListener('change', () => {
      settings.musicOn = music.checked;
      musicSync();
      onChange(settings);
    });
    // The dev's spoken lines (a test): their own volume; 0 leaves the captions typed only.
    slider(panes.sound, 'Dev voice', 0, 1, 0.05, () => settings.devVoice, (v) => (settings.devVoice = v), (v) => `${Math.round(v * 100)}%`);
    this.controls = panes.controls;
    this.graphicsTab = buildGraphicsTab(doc, graphics, chipInfo, onTest);
    panes.graphics.append(this.graphicsTab.root);

    const bar = el(doc, 'div', 'menu-tabs');
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'Settings');
    this.tabs = SETTINGS_TABS.map(([tab, text]) => {
      const b = button(doc, text, () => this.select(tab), '');
      b.id = `settings-tab-${tab}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', panes[tab].id);
      panes[tab].setAttribute('aria-labelledby', b.id);
      bar.append(b);
      return { tab, button: b, pane: panes[tab] };
    });
    // The arrow keys move between the tabs; Tab goes from the one shown into its settings.
    bar.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const at = this.tabs.findIndex((t) => t.button === doc.activeElement);
      if (step === 0 || at < 0) return;
      e.preventDefault();
      const next = this.tabs[(at + step + this.tabs.length) % this.tabs.length];
      this.select(next.tab);
      next.button.focus();
    });
    this.box.append(el(doc, 'h2', 'menu-heading', 'Settings'), bar, ...this.tabs.map((t) => t.pane), button(doc, 'Back', () => this.hide(), 'menu-button menu-primary'));
    this.root.append(this.box);
    this.showControls();
    this.select('game');
    // The key tables cut each control's words into a title and the rest: they are drawn again in a new language.
    onLangChange(() => this.showControls());
  }

  /** Touch mode: the slider is "Look sensitivity", and the lists name the thumbs and buttons, not the keys. */
  setTouch(on: boolean): void {
    this.touch = on;
    this.sensitivityName.textContent = sensitivityLabel(on);
    this.showControls();
  }

  private showControls(): void {
    const map = el(this.doc, 'div', 'menu-keymap');
    map.append(...keyGroups(this.debug, this.touch).map((g) => keyTable(this.doc, g)));
    this.controls.replaceChildren(map);
  }

  /** Shows `tab` from its top, the others hidden. */
  private select(tab: SettingsTab): void {
    for (const t of this.tabs) {
      const on = t.tab === tab;
      t.button.setAttribute('aria-selected', String(on));
      t.button.tabIndex = on ? 0 : -1;
      t.pane.hidden = !on;
    }
    this.box.scrollTop = 0;
  }

  open(tab: SettingsTab = 'game'): void {
    for (const f of this.sync) f();
    this.graphicsTab.render();
    this.select(tab);
    this.reveal();
  }

  override hide(): void {
    if (!this.isOpen) return;
    super.hide();
    this.onClose();
  }
}
