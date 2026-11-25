import { CONFIG } from '../config';
import { codeMatches } from '../core/rules';
import { glyphCanvas } from './glyphs';

export type SubmitResult = 'win' | 'wrong' | 'incomplete';

/** The glyphs entered on the exit panel. Pure, so it runs in Node. */
export class ExitPanelModel {
  entered: number[] = [];

  constructor(readonly code: readonly number[]) {}

  /** Adds a glyph; presses past a full entry are ignored. */
  press(glyph: number): void {
    if (this.entered.length < this.code.length) this.entered.push(glyph);
  }

  clear(): void {
    this.entered = [];
  }

  /** 'incomplete' keeps the entry; 'wrong' clears it for a retry with no penalty. */
  submit(): SubmitResult {
    if (this.entered.length < this.code.length) return 'incomplete';
    if (codeMatches(this.code, this.entered)) return 'win';
    this.clear();
    return 'wrong';
  }
}

/**
 * The code as the player holds it, for the strip on the panel: page n's glyph in place n, null for a page not held.
 * The panel only lights with every page held, so it shows nothing the journal does not (M7).
 */
export function codeStrip(code: readonly number[], pages: readonly boolean[]): (number | null)[] {
  return code.map((g, i) => (pages[i] ? g : null));
}

/** How long a wrong code shows red and shakes before the slots clear. */
const BUZZ_MS = 550;
/** How long a right code glows before the panel closes. The escape has already begun under it. */
const WIN_MS = 450;
const SLOT_PX = 96;
const KEY_PX = 72;
const STRIP_PX = 64;
const INK = '#f0e2b8';
const PAPER_INK = '#2a1d12';

/**
 * The exit panel overlay: the code strip from the player's pages, 6 slots, 12 glyph buttons, Clear and Close. It
 * needs the mouse, so opening it releases pointer lock; the next canvas click takes it again. The DOM is built on
 * first open. The entry is submitted as soon as it is full.
 */
export class ExitPanel {
  isOpen = false;
  private root: HTMLElement | null = null;
  private slots: HTMLElement[] = [];
  /** The code strip: one cell per page, showing its glyph when held. */
  private strip: HTMLElement[] = [];
  private busy = false;
  /** Set once the right code is in: nothing may close the panel during the win glow. */
  private winning = false;
  private timer = 0;

  constructor(
    private readonly uiRoot: HTMLElement,
    private readonly model: ExitPanelModel,
    private readonly onWin: () => void,
    private readonly onWrong: () => void,
  ) {}

  /** Opens on a fresh entry, with the strip showing the glyphs of the `pages` held. */
  open(pages: readonly boolean[]): void {
    const root = (this.root ??= this.build());
    this.model.clear();
    this.busy = false;
    root.classList.remove('buzz', 'won');
    codeStrip(this.model.code, pages).forEach((g, i) => {
      const cell = this.strip[i];
      cell.querySelector('canvas')?.remove();
      if (g !== null) cell.prepend(glyphCanvas(g, STRIP_PX, PAPER_INK)!);
    });
    this.renderSlots();
    root.hidden = false;
    this.isOpen = true;
    this.uiRoot.ownerDocument.exitPointerLock?.();
  }

  close(): void {
    if (!this.root || !this.isOpen || this.winning) return;
    clearTimeout(this.timer);
    this.root.hidden = true;
    this.isOpen = false;
    // The last button clicked keeps focus, so a later Space or Enter would press it again.
    const active = this.uiRoot.ownerDocument.activeElement as HTMLElement | null;
    if (active && this.root.contains(active)) active.blur();
  }

  /** Stops a pending buzz or win timer; the panel goes with the layer it was built into. */
  dispose(): void {
    clearTimeout(this.timer);
  }

  private press(glyph: number): void {
    if (this.busy || !this.isOpen) return;
    this.model.press(glyph);
    this.renderSlots();
    const result = this.model.submit();
    if (result === 'incomplete') return;
    this.busy = true;
    const root = this.root!;
    if (result === 'wrong') {
      this.onWrong();
      // Restart the shake even when the previous one has only just finished.
      root.classList.remove('buzz');
      void root.offsetWidth;
      root.classList.add('buzz');
      this.timer = window.setTimeout(() => {
        root.classList.remove('buzz');
        this.busy = false;
        this.renderSlots(); // the model has already cleared
      }, BUZZ_MS);
    } else {
      root.classList.add('won');
      this.winning = true;
      // onWin at once, not after the glow: the escape stops the clock, so nothing can end the run under the glow.
      this.onWin();
      this.timer = window.setTimeout(() => {
        this.winning = false;
        this.close();
      }, WIN_MS);
    }
  }

  private renderSlots(): void {
    this.slots.forEach((slot, i) => {
      const g = this.model.entered[i];
      slot.replaceChildren(...(g === undefined ? [] : [glyphCanvas(g, SLOT_PX, INK)!]));
    });
  }

  private build(): HTMLElement {
    const doc = this.uiRoot.ownerDocument;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] =>
      Object.assign(doc.createElement(tag), { className, textContent: text });

    const root = el('div', 'exit-panel');
    root.hidden = true;
    const box = el('div', 'exit-panel-box');
    const strip = el('div', 'exit-strip');
    strip.setAttribute('aria-label', 'Your pages, in order');
    this.strip = Array.from({ length: CONFIG.PAGES }, (_, i) => {
      const cell = strip.appendChild(el('div', 'exit-strip-cell'));
      cell.append(el('div', 'exit-strip-n', String(i + 1)));
      return cell;
    });
    const slots = el('div', 'exit-slots');
    this.slots = Array.from({ length: CONFIG.PAGES }, () => slots.appendChild(el('div', 'exit-slot')));

    const keys = el('div', 'exit-keys');
    for (let g = 0; g < CONFIG.GLYPHS; g++) {
      const key = el('button', 'exit-key');
      key.type = 'button';
      key.dataset.glyph = String(g);
      key.setAttribute('aria-label', `Glyph ${g + 1}`);
      key.append(glyphCanvas(g, KEY_PX, INK)!);
      key.addEventListener('click', () => this.press(g));
      keys.append(key);
    }

    const actions = el('div', 'exit-actions');
    const clear = el('button', 'exit-action', 'Clear');
    clear.type = 'button';
    clear.addEventListener('click', () => {
      if (this.busy) return;
      this.model.clear();
      this.renderSlots();
    });
    const close = el('button', 'exit-action', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => this.close());
    actions.append(clear, close);

    box.append(el('div', 'exit-title', 'Six glyphs, in the order of the pages'), strip, slots, keys, actions);
    root.append(box);
    this.uiRoot.append(root);
    return root;
  }
}
