import { CONFIG } from '../config';
import { glyphCanvas } from './glyphs';

// The page overlay, the fade to black (sleeping, being caught) and a stub end screen (Task 14's menus replace it).

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** A collected page, read in full: its glyph, its place in the code and its hint. */
export class PageOverlay {
  isOpen = false;
  private root: HTMLElement | null = null;

  constructor(private readonly uiRoot: HTMLElement) {}

  open(page: number, glyph: number, hint: string): void {
    const doc = this.uiRoot.ownerDocument;
    const root = (this.root ??= this.uiRoot.appendChild(div(doc, 'page-overlay')));
    const sheet = div(doc, 'page-sheet');
    const mark = div(doc, 'page-glyph');
    mark.append(glyphCanvas(glyph, 192)!);
    sheet.append(
      div(doc, 'page-title', `Page ${page}`),
      mark,
      div(doc, 'page-code', `Glyph ${page} of ${CONFIG.PAGES} for the way out`),
      div(doc, 'page-hint', hint),
      div(doc, 'page-close', 'E or move to put it away'),
    );
    root.replaceChildren(sheet);
    root.hidden = false;
    this.isOpen = true;
  }

  close(): void {
    if (this.root) this.root.hidden = true;
    this.isOpen = false;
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
 * Fade to black over a given time with an optional caption, run some work once under the black (the caption goes
 * with it), hold, then fade back in. Time is real seconds passed to step(). Only one runs at a time.
 */
export class Blackout {
  /** Seconds since start; -1 when idle. */
  private t = -1;
  private fadeOut = 0;
  private work: (() => void) | null = null;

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
    this.veil.caption(caption);
    this.veil.set(0);
    return true;
  }

  step(dt: number): void {
    if (!this.active) return;
    const t = (this.t += dt);
    if (this.work && t >= this.fadeOut) {
      const work = this.work;
      this.work = null;
      this.veil.caption(null);
      work();
    }
    const back = t - this.fadeOut - this.hold;
    this.veil.set(t < this.fadeOut ? t / this.fadeOut : 1 - Math.min(1, Math.max(0, back) / this.fadeIn));
    if (back >= this.fadeIn) this.t = -1;
  }
}

/** Stub end screen until Task 14: a title and nothing else. */
export function showEndStub(uiRoot: HTMLElement, title: string): HTMLElement {
  const doc = uiRoot.ownerDocument;
  const root = div(doc, 'end-stub');
  root.append(div(doc, 'end-title', title));
  return uiRoot.appendChild(root);
}
