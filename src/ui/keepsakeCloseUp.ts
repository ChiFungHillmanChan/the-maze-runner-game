import { tr } from '../core/i18n';
import type { EndingId } from '../story/ids';
import { KEEPSAKES } from '../story/script/s12';
import { BOOK_UI } from '../story/script/s18book';
import { planLine, typedAt, type TypePlan } from '../story/typer';
import { button, el } from './menus';
import { scrub } from './scrub';

// A keepsake's close-up (beta spec §13, §17.13): Use a keepsake on your room's shelf and it turns before the camera
// over a dim room (render/roomView draws that), with its name in the serif here and its hint (S12) typed under it in the
// dev's mono, a character at a time as the dev's captions are. "Put it back" (or E, Escape or Enter) puts it back. While
// it is up it owns the keyboard (as the script terminal does) and the run's HUD steps aside (`keepsake-up` on it).

export class KeepsakeCloseUp {
  private readonly doc: Document;
  readonly root: HTMLElement;
  private readonly name: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly back: HTMLButtonElement;
  private plan: TypePlan | null = null;
  private ms = 0;
  private onDone: (() => void) | null = null;

  /** `hud`: the run's HUD, which steps aside while the close-up is up (none on a test's stand-in). */
  constructor(uiRoot: HTMLElement, private readonly hud: HTMLElement | null = null) {
    const doc = (this.doc = uiRoot.ownerDocument);
    this.root = uiRoot.appendChild(el(doc, 'div', 'keepsake-closeup'));
    this.root.hidden = true;
    const box = el(doc, 'div', 'keepsake-closeup-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    this.name = el(doc, 'h2', 'keepsake-closeup-name');
    this.hint = el(doc, 'p', 'keepsake-closeup-hint');
    this.hint.setAttribute('translate', 'no');
    this.hint.setAttribute('aria-live', 'off');
    this.back = button(doc, BOOK_UI.back.button, () => this.close(), 'menu-button keepsake-closeup-back');
    const foot = el(doc, 'div', 'keepsake-closeup-foot');
    foot.append(this.back, el(doc, 'span', 'keepsake-closeup-keys', BOOK_UI.back.keys));
    box.append(this.name, this.hint, foot);
    this.root.append(box);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** The hint typed so far: the whole line once it is done. */
  get typed(): string {
    return this.hint.textContent ?? '';
  }

  /** Up for keepsake `id`; `onDone` once it is put back. */
  open(id: EndingId, onDone: () => void): void {
    const k = KEEPSAKES[id];
    this.onDone = onDone;
    this.name.textContent = scrub(k.name);
    // The hint is typed letter by letter (translate="no" on it): it is put into the language here, whole, first.
    this.hint.setAttribute('aria-label', scrub(tr(k.hint)));
    this.plan = planLine(scrub(tr(k.hint)));
    this.ms = 0;
    this.hint.textContent = '';
    this.root.hidden = false;
    this.hud?.classList.add('keepsake-up');
    this.guardKeys(true);
    this.back.focus();
  }

  /** Each drawn frame while up: `ms` of real time more of the hint typed. */
  tick(ms: number): void {
    if (!this.isOpen || !this.plan) return;
    this.ms += ms;
    const t = typedAt(this.plan, this.ms);
    if (t.text !== this.hint.textContent) this.hint.textContent = t.text;
  }

  close(): void {
    if (!this.isOpen) return;
    const done = this.onDone;
    this.onDone = null;
    this.plan = null;
    this.root.hidden = true;
    this.hud?.classList.remove('keepsake-up');
    this.guardKeys(false);
    this.back.blur();
    done?.();
  }

  dispose(): void {
    this.guardKeys(false);
    this.hud?.classList.remove('keepsake-up');
    this.onDone = null;
    this.root.remove();
  }

  /** The keys go no further while it is up (the capture phase); E, Escape and Enter put the keepsake back. */
  private readonly onKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.type !== 'keydown' || e.repeat) return;
    if (e.code === 'KeyE' || e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      this.close();
    }
  };

  private guardKeys(on: boolean): void {
    for (const type of ['keydown', 'keyup'] as const) {
      this.doc.removeEventListener(type, this.onKey, true);
      if (on) this.doc.addEventListener(type, this.onKey, true);
    }
  }
}
