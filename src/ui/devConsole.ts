import { S13 } from '../story/script/s13';
import type { ConsoleView } from '../story/terminal';
import { STEP_AWAY } from './boxKeypad';
import { button, el } from './menus';

// The console beside the terminal in `_cut/` (beta stage 07, spec §10.4, §17.7, script S13): the dev's layer, as the
// terminal. Locked by day (`INPUT: developer (except 03:00–05:00)`); from 03:00 to 05:00 the input is empty and the log
// scrolls `……`; on day 5 or later with Humanity 14 or less it offers [ TAKE OVER ] (Swap); once the dev knows, it is
// locked for good. It takes no typing. The panel knows nothing of the run: the view is the caller's.

/** The console's lines for `view` (S13), the button's left off. */
export function consoleLines(view: ConsoleView): readonly string[] {
  return view === 'console.open' ? S13['console.open'].slice(0, 3) : S13[view];
}

/** S13 console.open's button. */
export const TAKE_OVER = S13['console.open'][3];

export class DevConsole {
  private readonly root: HTMLElement;
  private readonly box: HTMLElement;
  private readonly doc: Document;
  private readonly lines: HTMLElement;
  private readonly take: HTMLButtonElement;
  private from: Element | null = null;
  private onDone: ((takeOver: boolean) => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    const doc = (this.doc = uiRoot.ownerDocument);
    this.root = uiRoot.appendChild(el(doc, 'div', 'dev-screen dev-console'));
    this.root.hidden = true;
    const box = (this.box = el(doc, 'div', 'dev-screen-box'));
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', S13['console.locked'][0]);
    box.tabIndex = -1;
    this.lines = el(doc, 'div', 'dev-out');
    this.take = button(doc, TAKE_OVER, () => this.close(true), 'dev-button dev-primary dev-take');
    const foot = el(doc, 'div', 'dev-foot');
    foot.append(this.take, button(doc, STEP_AWAY, () => this.close(false), 'dev-button'));
    box.append(this.lines, foot);
    this.root.append(box);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Shows `view`, with [ TAKE OVER ] when `takeOver`; `onDone` hears whether it was pressed, once, as it closes. */
  open(view: ConsoleView, takeOver: boolean, onDone: (takeOver: boolean) => void): void {
    if (!this.isOpen) this.from = this.doc.activeElement;
    this.onDone = onDone;
    const lines = consoleLines(view);
    this.lines.replaceChildren(...lines.map((t, i) => {
      const cls = i === 0 && t === S13['console.locked'][0] ? 'dev-screen-head' : t.startsWith('//') ? 'dev-out-line dev-said' : t === '……' ? 'dev-out-line dev-scroll' : 'dev-out-line';
      return el(this.doc, 'div', cls, t);
    }));
    this.take.hidden = !takeOver;
    this.root.hidden = false;
    this.guardKeys(true);
    (takeOver ? this.take : this.box).focus();
  }

  dispose(): void {
    this.guardKeys(false);
    this.onDone = null;
    this.root.remove();
  }

  private close(takeOver: boolean): void {
    const done = this.onDone, from = this.from;
    this.onDone = null;
    this.from = null;
    this.root.hidden = true;
    this.guardKeys(false);
    if (from !== null && from !== this.doc.body && 'focus' in from) (from as HTMLElement).focus();
    done?.(takeOver);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.type === 'keydown' && e.key === 'Escape') {
      e.preventDefault();
      this.close(false);
    }
  };

  private guardKeys(on: boolean): void {
    for (const type of ['keydown', 'keyup'] as const) {
      this.doc.removeEventListener(type, this.onKey, true);
      if (on) this.doc.addEventListener(type, this.onKey, true);
    }
  }
}
