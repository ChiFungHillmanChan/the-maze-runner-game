import { CONFIG } from '../config';
import { CAST } from '../people/cast';
import { cleanName, tidyName } from '../story/names';
import { button, el } from './menus';

// The name entry: the one panel where the player types the name they are given. A text field starts on the suggestion;
// "That's me" (or Enter) keeps it, and a name that is refused stays in the field with the reason beside it. The panel
// owns the keyboard while it is open: no key typed in it reaches the game. Whoever opens it (the story system) decides
// when, and gets the clean name back; the panel knows nothing of the game.

/** The refusal lines, each one plain sentence. */
export const NAME_REASONS = {
  empty: 'Type a name first.',
  tooLong: `That's too long: ${CONFIG.NAME.max} letters at most.`,
  notAscii: 'Only the letters A to Z, please.',
  shape: 'Start with a letter, then use only letters, spaces, hyphens and apostrophes.',
  taken: 'Someone here already goes by that.',
} as const;

/** The names nobody may take: each of the cast's, and what they call a stranger. Lower case. */
const TAKEN: ReadonlySet<string> = new Set([...CAST.map((d) => d.name.toLowerCase()), 'newcomer']);

/** What to do with the text as typed: the clean name, or why it is refused. */
export function checkName(raw: string): { name: string } | { reason: string } {
  const text = tidyName(raw);
  if (text.length < CONFIG.NAME.min) return { reason: NAME_REASONS.empty };
  if (text.length > CONFIG.NAME.max) return { reason: NAME_REASONS.tooLong };
  if (/[^\x00-\x7f]/.test(text) && /\p{L}/u.test(text.replace(/[\x00-\x7f]/g, ''))) return { reason: NAME_REASONS.notAscii };
  const name = cleanName(text);
  if (name === null) return { reason: NAME_REASONS.shape };
  return TAKEN.has(name.toLowerCase()) ? { reason: NAME_REASONS.taken } : { name };
}

/**
 * What a key does in the field. Enter submits what is typed (the entry then checks it); every key, Enter and Tab and
 * Escape included, is the panel's while it is open, so none goes on to the game.
 */
export function nameKey(key: string, value: string): { submit: string | null; consumed: boolean } {
  return { submit: key === 'Enter' ? value : null, consumed: true };
}

/** The name entry panel, one layer of #ui, hidden until opened. */
export class NameEntry {
  private readonly root: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly reason: HTMLElement;
  private readonly ok: HTMLButtonElement;
  private readonly doc: Document;
  private onDone: ((name: string) => void) | null = null;
  /** The keys pressed down since the panel opened, by `code` (or `key` with none): only their auto-repeats count. */
  private readonly pressed = new Set<string>();

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;
    this.doc = doc;
    this.root = uiRoot.appendChild(el(doc, 'div', 'menu name-entry'));
    this.root.hidden = true;
    const box = el(doc, 'div', 'menu-box name-entry-box');
    // A modal dialog, named by its own heading; the hint and the reason describe the field.
    const title = Object.assign(el(doc, 'h2', 'menu-heading name-entry-title', 'Your name'), { id: 'name-entry-title' });
    const hint = Object.assign(el(doc, 'p', 'name-entry-hint', 'Keep this one, or type your own.'), { id: 'name-entry-hint' });
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', title.id);
    this.input = Object.assign(el(doc, 'input', 'menu-seed name-entry-field'), { type: 'text' });
    this.input.setAttribute('aria-label', 'Your name');
    // The browser guesses nothing: no autofill, no corrections, no capital letter put in for you.
    for (const [k, v] of [['autocomplete', 'off'], ['autocorrect', 'off'], ['autocapitalize', 'off'], ['spellcheck', 'false']]) this.input.setAttribute(k, v);
    this.input.addEventListener('input', () => this.showReason(null));
    this.reason = Object.assign(el(doc, 'p', 'name-entry-reason'), { id: 'name-entry-reason' });
    this.reason.setAttribute('role', 'alert');
    this.input.setAttribute('aria-describedby', `${hint.id} ${this.reason.id}`);
    const row = el(doc, 'div', 'name-entry-row');
    this.ok = button(doc, "That's me", () => this.attempt(this.input.value), 'menu-button menu-primary name-entry-ok');
    row.append(this.input, this.ok);
    box.append(title, hint, row, this.reason);
    this.root.append(box);
    // A press on the dim backdrop must not take focus out of the field (a button or the field itself keeps its own).
    this.root.addEventListener('mousedown', (e) => {
      if (e.target === this.root || e.target === box) e.preventDefault();
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Shows the panel with `suggestion` in the field. `onDone` gets the clean name, once, after the panel has closed. */
  open(suggestion: string, onDone: (name: string) => void): void {
    this.onDone = onDone;
    this.input.value = suggestion;
    this.showReason(null);
    this.pressed.clear();
    this.root.hidden = false;
    this.guardKeys(true);
    this.input.focus();
    this.input.select();
  }

  dispose(): void {
    this.guardKeys(false);
    this.onDone = null;
    this.root.remove();
  }

  /** Checks the text: a good name closes the panel and goes to the caller; a refused one stays, with the reason. */
  private attempt(raw: string): void {
    if (!this.isOpen) return;
    const result = checkName(raw);
    if ('reason' in result) {
      this.showReason(result.reason);
      this.input.focus();
      return;
    }
    const done = this.onDone;
    this.onDone = null;
    this.root.hidden = true;
    this.guardKeys(false);
    this.input.blur();
    done?.(result.name);
  }

  /**
   * The panel owns the keyboard while it is open, wherever focus is (a tap on the backdrop can still move it to the
   * page): the keys are taken on the document in the capture phase, before the game's own listeners, and go no further.
   * Enter submits unless it is the button's own press, which the browser turns into the button's click.
   * A key still held down from before the panel opened (the Space or Esc held to skip the scene before it) auto-repeats
   * into it: those repeats type nothing and submit nothing, until the key has been let go of and pressed here.
   * Tab (or Shift+Tab: there are two stops) moves focus between the field and the button, never out to the page.
   */
  private readonly onKey = (e: KeyboardEvent): void => {
    const k = nameKey(e.key, this.input.value);
    if (k.consumed) e.stopPropagation();
    const id = e.code || e.key;
    if (e.type === 'keyup') {
      this.pressed.delete(id);
      return;
    }
    if (e.type !== 'keydown') return;
    if (e.repeat && !this.pressed.has(id)) {
      e.preventDefault();
      return;
    }
    this.pressed.add(id);
    if (e.key === 'Tab') {
      e.preventDefault();
      (this.doc.activeElement === this.input ? this.ok : this.input).focus();
      return;
    }
    if (k.submit !== null && e.target !== this.ok) {
      e.preventDefault();
      this.attempt(k.submit);
    }
  };

  private guardKeys(on: boolean): void {
    for (const type of ['keydown', 'keyup'] as const) {
      this.doc.removeEventListener(type, this.onKey, true);
      if (on) this.doc.addEventListener(type, this.onKey, true);
    }
  }

  private showReason(text: string | null): void {
    this.reason.textContent = text ?? '';
    this.input.setAttribute('aria-invalid', String(text !== null));
  }
}
