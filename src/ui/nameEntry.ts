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
  private onDone: ((name: string) => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    const doc = uiRoot.ownerDocument;
    this.root = uiRoot.appendChild(el(doc, 'div', 'menu name-entry'));
    this.root.hidden = true;
    const box = el(doc, 'div', 'menu-box name-entry-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Your name');
    this.input = Object.assign(el(doc, 'input', 'menu-seed name-entry-field'), { type: 'text' });
    this.input.setAttribute('aria-label', 'Your name');
    // The browser guesses nothing: no autofill, no corrections, no capital letter put in for you.
    for (const [k, v] of [['autocomplete', 'off'], ['autocorrect', 'off'], ['autocapitalize', 'off'], ['spellcheck', 'false']]) this.input.setAttribute(k, v);
    this.input.addEventListener('input', () => this.showReason(null));
    this.reason = el(doc, 'p', 'name-entry-reason');
    this.reason.setAttribute('role', 'alert');
    const row = el(doc, 'div', 'name-entry-row');
    row.append(this.input, button(doc, "That's me", () => this.attempt(this.input.value), 'menu-button menu-primary name-entry-ok'));
    box.append(el(doc, 'h2', 'menu-heading name-entry-title', 'Your name'), el(doc, 'p', 'name-entry-hint', 'Keep this one, or type your own.'), row, this.reason);
    this.root.append(box);
    // The panel owns the keyboard: nothing typed in it goes on to the game (WASD, E, Space, C).
    this.root.addEventListener('keydown', (e) => {
      const k = nameKey(e.key, this.input.value);
      if (k.consumed) e.stopPropagation();
      if (k.submit !== null && e.target === this.input) {
        e.preventDefault();
        this.attempt(k.submit);
      }
    });
    this.root.addEventListener('keyup', (e) => {
      if (nameKey(e.key, '').consumed) e.stopPropagation();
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
    this.root.hidden = false;
    this.input.focus();
    this.input.select();
  }

  dispose(): void {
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
    this.input.blur();
    done?.(result.name);
  }

  private showReason(text: string | null): void {
    this.reason.textContent = text ?? '';
    this.input.setAttribute('aria-invalid', String(text !== null));
  }
}
