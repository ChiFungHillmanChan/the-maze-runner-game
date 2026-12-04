import { onLangChange, trIn } from '../core/i18n';
import { CODE_LENGTH } from '../story/deleteTool';
import { TOOL_UI } from '../story/script/s18tools';
import { button, el } from './menus';

// The box's keypad (stage 7; beta stage 10: the delete tool's box, four letters, LICO): the one panel where the player
// keys a password into the box. Four cells, the letters A to Z as buttons, and three buttons under them, so it is
// typed, or clicked or tapped letter by letter. The panel owns the keyboard while it is open, as the name entry does.
// Whoever opens it (the story, through game/keypadPrompt) decides when, and gets the four letters back; the panel knows
// nothing of the game, or of which password is right.

export const KEYPAD_LENGTH = CODE_LENGTH;
/** Lower-case b: the name scan's phrase is the capital one (S18 box.pad). */
export const KEYPAD_TITLE = TOOL_UI.padTitle;
export const KEYPAD_HINT = TOOL_UI.padHint;
export const KEY_IT = 'Key it';
export const STEP_AWAY = 'Step away';
export const BACK = 'Back';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** The named keys the pad keeps from the browser, beside every one-character key. */
const OWN_KEYS: ReadonlySet<string> = new Set(['Backspace', 'Enter', 'Escape', 'Tab']);

/**
 * One key on the open keypad, pure. A letter A–Z (either case) adds itself, upper case, while fewer than four are in.
 * Backspace drops the last. Enter submits a full code and does nothing on fewer. Escape cancels. Anything else
 * changes nothing. The panel consumes every key while open.
 */
export function keypadKey(key: string, code: string): { code: string; submit: string | null; cancel: boolean } {
  if (/^[a-z]$/i.test(key)) return { code: code.length < KEYPAD_LENGTH ? code + key.toUpperCase() : code, submit: null, cancel: false };
  if (key === 'Backspace') return { code: code.slice(0, -1), submit: null, cancel: false };
  if (key === 'Enter') return { code, submit: code.length === KEYPAD_LENGTH ? code : null, cancel: false };
  return { code, submit: null, cancel: key === 'Escape' };
}

/**
 * The box's keypad: a menu layer (z 50) with four cells, an A–Z grid of buttons, Back, 'Key it' (enabled at four
 * letters) and 'Step away'. It owns the keyboard in the capture phase while open, as NameEntry does (its guardKeys).
 * It is a modal dialog, so it takes the focus as it opens (on the dialog itself: a screen reader is then inside it,
 * and no button is under a key) and gives it back as it closes.
 */
export class BoxKeypad {
  private readonly root: HTMLElement;
  private readonly box: HTMLElement;
  /** What had the focus when the pad opened; it has it again as the pad closes. */
  private from: Element | null = null;
  private readonly cells: HTMLElement[] = [];
  private readonly keyIt: HTMLButtonElement;
  private readonly offLang: () => void;
  private readonly doc: Document;
  private code = '';
  private onDone: ((code: string | null) => void) | null = null;
  /** The keys pressed down since the pad opened, by `code` (or `key` with none): only their auto-repeats count. */
  private readonly pressed = new Set<string>();

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;
    this.doc = doc;
    this.root = uiRoot.appendChild(el(doc, 'div', 'menu box-keypad'));
    this.root.hidden = true;
    const box = el(doc, 'div', 'menu-box box-keypad-box');
    // A modal dialog, named by its own heading.
    const title = Object.assign(el(doc, 'h2', 'menu-heading box-keypad-title', KEYPAD_TITLE), { id: 'box-keypad-title' });
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', title.id);
    box.tabIndex = -1; // focused by script only: Tab is the pad's own key while it is open
    this.box = box;
    const cells = el(doc, 'div', 'box-keypad-cells');
    for (let i = 0; i < KEYPAD_LENGTH; i++) this.cells.push(cells.appendChild(el(doc, 'div', 'box-keypad-cell')));
    const letters = el(doc, 'div', 'box-keypad-letters');
    for (const letter of LETTERS) letters.append(button(doc, letter, () => this.press(letter), 'menu-button box-keypad-letter'));
    const foot = el(doc, 'div', 'box-keypad-foot');
    this.keyIt = button(doc, KEY_IT, () => this.press('Enter'), 'menu-button menu-primary');
    // "Back" here is the key that takes the last letter away, not the way out: its own word, kept by hand.
    const back = Object.assign(button(doc, trIn('keypad', BACK), () => this.press('Backspace')), { translate: false });
    this.offLang = onLangChange(() => { back.textContent = trIn('keypad', BACK); });
    foot.append(back, this.keyIt, button(doc, STEP_AWAY, () => this.press('Escape')));
    box.append(title, el(doc, 'p', 'box-keypad-hint', KEYPAD_HINT), cells, letters, foot);
    this.root.append(box);
    this.show();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Shows the pad empty; `onDone` gets the four letters (Key it, Enter) or null (Step away, Escape), once, as it closes. */
  open(onDone: (code: string | null) => void): void {
    this.onDone = onDone;
    this.code = '';
    this.pressed.clear();
    this.show();
    if (!this.isOpen) this.from = this.doc.activeElement;
    this.root.hidden = false;
    this.box.focus();
    this.guardKeys(true);
  }

  dispose(): void {
    this.offLang();
    this.guardKeys(false);
    this.onDone = null;
    this.from = null;
    this.root.remove();
  }

  /** One key, typed or from a button of the pad's own: the code changes, or the pad closes with it, or with nothing. */
  private press(key: string): void {
    if (!this.isOpen) return;
    const k = keypadKey(key, this.code);
    this.code = k.code;
    this.show();
    if (k.submit !== null) this.close(k.submit);
    else if (k.cancel) this.close(null);
  }

  /**
   * Shut first, then the caller hears: it may open the pad again from inside its answer. The focus goes back where it
   * was before the caller hears, or is let go when nothing had it (mid-run, the page's body): never left on the
   * hidden pad.
   */
  private close(code: string | null): void {
    const done = this.onDone, from = this.from;
    this.onDone = null;
    this.from = null;
    this.root.hidden = true;
    this.guardKeys(false);
    this.box.blur();
    if (from !== null && from !== this.doc.body && 'focus' in from) (from as HTMLElement).focus();
    done?.(code);
  }

  private show(): void {
    this.cells.forEach((cell, i) => (cell.textContent = this.code[i] ?? ''));
    this.keyIt.disabled = this.code.length < KEYPAD_LENGTH;
  }

  /**
   * The pad owns the keyboard while it is open, wherever focus is: the keys are taken on the document in the capture
   * phase, before the game's own listeners, and go no further. A typing key is the pad's alone (a letter, Space,
   * Enter, Tab and the rest), so a focused button never also clicks on Enter or Space, and Tab never walks focus out
   * to the page. A key still held down from before the pad opened (the E that used the box) auto-repeats into it:
   * those repeats key nothing, until the key has been let go of and pressed here. A key with Ctrl, Alt or the command
   * key is the browser's, and keys nothing; so is a function key.
   */
  private readonly onKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1 || OWN_KEYS.has(e.key)) e.preventDefault();
    const id = e.code || e.key;
    if (e.type === 'keyup') {
      this.pressed.delete(id);
      return;
    }
    if (e.type !== 'keydown') return;
    if (e.repeat && !this.pressed.has(id)) return;
    this.pressed.add(id);
    this.press(e.key);
  };

  private guardKeys(on: boolean): void {
    for (const type of ['keydown', 'keyup'] as const) {
      this.doc.removeEventListener(type, this.onKey, true);
      if (on) this.doc.addEventListener(type, this.onKey, true);
    }
  }
}
