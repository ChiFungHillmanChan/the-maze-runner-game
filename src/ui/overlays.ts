import { CONFIG } from '../config';
import { glyphCanvas } from './glyphs';

// The page overlay and the fade to black (sleeping, being caught).

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** The line under a page on how to put it away. In touch mode the sheet takes taps (see .touch-mode .page-overlay). */
export const pageCloseHint = (touch: boolean): string => `${touch ? 'Tap' : 'E'} or move to put it away`;

/** A collected page, read in full: its glyph, its place in the code and its hint. In touch mode a tap closes it. */
export class PageOverlay {
  isOpen = false;
  private root: HTMLElement | null = null;

  constructor(private readonly uiRoot: HTMLElement) {}

  open(page: number, glyph: number, hint: string, closeHint: string): void {
    const doc = this.uiRoot.ownerDocument;
    const root = (this.root ??= this.build(doc));
    const sheet = div(doc, 'page-sheet');
    const mark = div(doc, 'page-glyph');
    mark.append(glyphCanvas(glyph, 192)!);
    sheet.append(
      div(doc, 'page-title', `Page ${page}`),
      mark,
      div(doc, 'page-code', `In your own hand. Glyph ${page} of ${CONFIG.PAGES} for the way out.`),
      div(doc, 'page-hint', hint),
      div(doc, 'page-close', closeHint),
    );
    root.replaceChildren(sheet);
    root.hidden = false;
    this.isOpen = true;
  }

  close(): void {
    if (this.root) this.root.hidden = true;
    this.isOpen = false;
  }

  /** Only touch mode lets the overlay take the pointer, so off it this never hears a press. */
  private build(doc: Document): HTMLElement {
    const root = this.uiRoot.appendChild(div(doc, 'page-overlay'));
    root.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.close();
    });
    return root;
  }
}

/** What a Blackout draws on: a level from 0 (clear) to 1 (black), and a line of text in the middle. */
export interface Veil {
  set(level: number): void;
  caption(text: string | null): void;
}

/** A full-screen black veil; 0 is clear, 1 is black. Its caption fades with it. */
export class Fade implements Veil {
  private readonly el: HTMLElement;
  private readonly text: HTMLElement;
  private level = -1;

  constructor(uiRoot: HTMLElement) {
    this.el = uiRoot.appendChild(div(uiRoot.ownerDocument, 'fade'));
    this.text = this.el.appendChild(div(uiRoot.ownerDocument, 'fade-caption'));
    this.set(0);
  }

  set(level: number): void {
    const v = Math.min(1, Math.max(0, level));
    if (v === this.level) return;
    this.level = v;
    this.el.style.opacity = String(v);
    this.el.hidden = v === 0;
  }

  caption(text: string | null): void {
    this.text.textContent = text ?? '';
  }
}

/** Real seconds a blackout stays black after its work, then takes to clear. */
const BLACK_HOLD = 0.6;
const FADE_BACK = 1.2;

/**
 * Fade to black over a given time with an optional caption, run some work once under the black, hold, then fade
 * back in; the caption stays through the hold and goes as the fade back in starts. Time is real seconds passed to
 * step(). Only one runs at a time.
 */
export class Blackout {
  /** Seconds since start; -1 when idle. */
  private t = -1;
  private fadeOut = 0;
  private work: (() => void) | null = null;
  /** The caption is still up; it holds through the black and goes when the fade back in starts. */
  private captioned = false;

  constructor(private readonly veil: Veil, private readonly hold = BLACK_HOLD, private readonly fadeIn = FADE_BACK) {}

  get active(): boolean {
    return this.t >= 0;
  }

  /** False, and nothing changes, while another blackout is still running. */
  start(fadeOut: number, work: () => void, caption: string | null = null): boolean {
    if (this.active) return false;
    this.t = 0;
    this.fadeOut = fadeOut;
    this.work = work;
    this.captioned = caption !== null;
    this.veil.caption(caption);
    this.veil.set(fadeOut > 0 ? 0 : 1); // with no fade out it starts black: a reloaded run wakes under it
    return true;
  }

  step(dt: number): void {
    if (!this.active) return;
    const t = (this.t += dt);
    if (this.work && t >= this.fadeOut) {
      const work = this.work;
      this.work = null;
      work();
    }
    const back = t - this.fadeOut - this.hold;
    if (back > 0 && this.captioned) {
      this.captioned = false;
      this.veil.caption(null);
    }
    this.veil.set(t < this.fadeOut ? t / this.fadeOut : 1 - Math.min(1, Math.max(0, back) / this.fadeIn));
    if (back >= this.fadeIn) this.t = -1;
  }
}
