import { CONFIG } from '../config';
import { BACKGROUND_MAX } from '../story/lift';
import { S13 } from '../story/script/s13';
import { pageSeven } from '../story/script/s14';
import { PRINT } from '../story/script/s18lift';
import type { TerminalReply } from '../story/terminal';
import { STEP_AWAY } from './boxKeypad';
import { button, el } from './menus';

// The script terminal in `_cut/`'s heart room (beta stage 07, spec §10.3, §17.6, script S13): the only place the player
// types. The dev's layer: mono, cream on near-black, pink for what the dev says himself. Locked, it counts the pages
// found. Ready, a NAME field (1–16) and a BACKGROUND line (up to 80), each with its count, and [ PRINT ]; the reply comes
// out under them a line at a time; a name it takes prints page 7, and Step away then hands the typed words back. The
// panel knows nothing of the run: the reply is the caller's (story/terminal terminalReply).

/** The written name and line, as the terminal took them. */
export interface Typed {
  readonly name: string;
  readonly line: string;
}

/** What the terminal shows as it opens: locked (with the pages found), or ready, answering each print with `reply`. */
export type TerminalOpen = { locked: number } | { reply(name: string, line: string): TerminalReply };

/** The lines a reply prints (S13), with whether each is the dev's own (term.rude: his mono, not the terminal's). */
export function replyLines(r: TerminalReply): { text: string; dev: boolean }[] {
  switch (r.id) {
    case 'term.locked':
      return S13['term.locked'].map((t) => ({ text: t.replace('{n}', String(r.found)), dev: false }));
    case 'term.rude':
      return [...S13['term.rude'].map((text) => ({ text, dev: true })), ...S13['term.ok'].map((text) => ({ text, dev: false }))];
    default:
      return S13[r.id].map((text) => ({ text, dev: false }));
  }
}

/** A count under a field: `n/max`. */
export const countText = (n: number, max: number): string => `${n}/${max}`;

export class ScriptTerminal {
  private readonly root: HTMLElement;
  private readonly box: HTMLElement;
  private readonly doc: Document;
  private readonly head: HTMLElement;
  private readonly form: HTMLElement;
  private readonly name: HTMLInputElement;
  private readonly line: HTMLInputElement;
  private readonly nameCount: HTMLElement;
  private readonly lineCount: HTMLElement;
  private readonly print: HTMLButtonElement;
  private readonly out: HTMLElement;
  private readonly sheet: HTMLElement;
  private from: Element | null = null;
  private view: TerminalOpen | null = null;
  private typed: Typed | null = null;
  private onDone: ((typed: Typed | null) => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    const doc = (this.doc = uiRoot.ownerDocument);
    this.root = uiRoot.appendChild(el(doc, 'div', 'dev-screen script-terminal'));
    this.root.hidden = true;
    const box = (this.box = el(doc, 'div', 'dev-screen-box'));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', S13['term.ready'][0]);
    box.tabIndex = -1;
    this.head = el(doc, 'div', 'dev-screen-head', S13['term.ready'][0]);
    const field = (label: string, max: number, cls: string): [HTMLElement, HTMLInputElement, HTMLElement] => {
      const row = el(doc, 'label', `dev-field ${cls}`);
      const input = Object.assign(el(doc, 'input', 'dev-input'), { type: 'text', maxLength: max });
      for (const [k, v] of [['autocomplete', 'off'], ['autocorrect', 'off'], ['autocapitalize', 'off'], ['spellcheck', 'false']]) input.setAttribute(k, v);
      const count = el(doc, 'span', 'dev-count', countText(0, max));
      row.append(el(doc, 'span', 'dev-label', label), input, count);
      input.addEventListener('input', () => this.counts());
      return [row, input, count];
    };
    const [nameRow, name, nameCount] = field(S13['term.ready'][1], CONFIG.NAME.max, 'dev-field-name');
    const [lineRow, line, lineCount] = field(S13['term.ready'][2], BACKGROUND_MAX, 'dev-field-line');
    this.name = name;
    this.line = line;
    this.nameCount = nameCount;
    this.lineCount = lineCount;
    this.print = button(doc, PRINT, () => this.attempt(), 'dev-button dev-primary');
    this.form = el(doc, 'div', 'dev-form');
    this.form.append(nameRow, lineRow);
    this.out = el(doc, 'div', 'dev-out');
    this.out.setAttribute('aria-live', 'polite');
    this.sheet = el(doc, 'div', 'dev-page7');
    this.sheet.hidden = true;
    const foot = el(doc, 'div', 'dev-foot');
    foot.append(this.print, button(doc, STEP_AWAY, () => this.close(), 'dev-button'));
    box.append(this.head, this.form, this.out, this.sheet, foot);
    this.root.append(box);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Opens on `view`; `onDone` hears the typed words once page 7 is printed and the player steps away, else null. */
  open(view: TerminalOpen, onDone: (typed: Typed | null) => void): void {
    if (!this.isOpen) this.from = this.doc.activeElement;
    this.view = view;
    this.typed = null;
    this.onDone = onDone;
    this.name.value = this.line.value = '';
    this.out.replaceChildren();
    this.sheet.hidden = true;
    const locked = 'locked' in view;
    this.form.hidden = locked;
    this.print.hidden = locked;
    if (locked) this.say(replyLines({ id: 'term.locked', found: view.locked }).slice(1));
    this.counts();
    this.root.hidden = false;
    this.guardKeys(true);
    if (locked) this.box.focus();
    else this.name.focus();
  }

  dispose(): void {
    this.guardKeys(false);
    this.onDone = null;
    this.root.remove();
  }

  /** [ PRINT ]: the reply, a line at a time; a name taken prints page 7 and locks the fields. */
  private attempt(): void {
    const v = this.view;
    if (!v || 'locked' in v || this.typed) return;
    const r = v.reply(this.name.value, this.line.value);
    this.say(replyLines(r));
    if (r.id !== 'term.ok' && r.id !== 'term.rude') return;
    this.typed = { name: r.name, line: r.line };
    this.name.disabled = this.line.disabled = true;
    this.print.hidden = true;
    const [n, l, footer] = pageSeven(r.name, r.line);
    this.sheet.replaceChildren(el(this.doc, 'div', 'dev-page7-title', 'Page 7'), el(this.doc, 'div', 'dev-page7-line', n),
      el(this.doc, 'div', 'dev-page7-line', l), el(this.doc, 'div', 'dev-page7-foot', footer));
    this.sheet.hidden = false;
    this.box.focus();
  }

  /** The reply's lines printed under the fields, each after the last (the CSS's --i delay). */
  private say(lines: readonly { text: string; dev: boolean }[]): void {
    this.out.replaceChildren(...lines.map((l, i) => {
      const row = el(this.doc, 'div', l.dev ? 'dev-out-line dev-said' : 'dev-out-line', l.text);
      row.style.setProperty('--i', String(i));
      return row;
    }));
  }

  private counts(): void {
    this.nameCount.textContent = countText(this.name.value.length, CONFIG.NAME.max);
    this.lineCount.textContent = countText(this.line.value.length, BACKGROUND_MAX);
    this.print.disabled = this.name.value.trim().length === 0;
  }

  private close(): void {
    const done = this.onDone, typed = this.typed, from = this.from;
    this.onDone = null;
    this.from = null;
    this.root.hidden = true;
    this.name.disabled = this.line.disabled = false;
    this.guardKeys(false);
    if (from !== null && from !== this.doc.body && 'focus' in from) (from as HTMLElement).focus();
    done?.(typed);
  }

  /**
   * The panel owns the keyboard while open (as the name entry does): keys go no further than the document's capture
   * phase, so typing never walks the player. Enter prints from a field; Escape steps away.
   */
  private readonly onKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.type !== 'keydown') return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
    } else if (e.key === 'Enter' && (e.target === this.name || e.target === this.line)) {
      e.preventDefault();
      if (e.target === this.name && this.line.value === '') this.line.focus();
      else this.attempt();
    }
  };

  private guardKeys(on: boolean): void {
    for (const type of ['keydown', 'keyup'] as const) {
      this.doc.removeEventListener(type, this.onKey, true);
      if (on) this.doc.addEventListener(type, this.onKey, true);
    }
  }
}
