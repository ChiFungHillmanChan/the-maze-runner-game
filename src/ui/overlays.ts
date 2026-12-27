import { tr } from '../core/i18n';
import { CONFIG } from '../config';
import type { ScriptPage } from '../story/script/s14';
import { glyphCanvas } from './glyphs';
import { scrub } from './scrub';

// The page overlay and the fade to black (sleeping, being caught).

const div = (doc: Document, className: string, text = ''): HTMLDivElement =>
  Object.assign(doc.createElement('div'), { className, textContent: text });

/** The line under a page on how to put it away. In touch mode the sheet takes taps (see .touch-mode .page-overlay). */
export const pageCloseHint = (touch: boolean): string => (touch ? 'Tap or move to put it away' : 'E or move to put it away');

/** A collected page, read in full: its glyph, its place in the code and its hint. In touch mode a tap closes it. */
export class PageOverlay {
  isOpen = false;
  private root: HTMLElement | null = null;

  constructor(private readonly uiRoot: HTMLElement) {}

  /** `script`: the build's words on this page (beta stage 07, S14), under its number in the dev's type. */
  open(page: number, glyph: number, hint: string, closeHint: string, script?: ScriptPage): void {
    const doc = this.uiRoot.ownerDocument;
    const root = (this.root ??= this.build(doc));
    const sheet = div(doc, 'page-sheet');
    const mark = div(doc, 'page-glyph');
    mark.append(glyphCanvas(glyph, 192)!);
    sheet.append(
      div(doc, 'page-title', `Page ${page}`),
      ...(script ? [div(doc, 'page-script-title', `"${script.title}"`), div(doc, 'page-script', script.text)] : []),
      mark,
      div(doc, 'page-code', `In your own hand. Glyph ${page} of ${CONFIG.PAGES} for the way out.`),
      div(doc, 'page-hint', scrub(tr(hint))), // beta stage 10: a deleted name is blank squares on a page too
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

/** How a blackout may differ from the usual fade out, work, hold and fade back (stage 7: the last bullet). */
export interface BlackoutOpts {
  /** Black from the first frame: a cut, not a fade. */
  cut?: boolean;
  /** The black never lifts: the blackout stays active until its layer is disposed (the end screen sits over it). */
  stay?: boolean;
  /** A second piece of work, `after` seconds after the first; the hold and the fade back, when there is one, follow it. */
  then?: { after: number; work: () => void };
  /**
   * The hold waits while this answers true, and then gives what it waited for WAIT_SHOWN s more, at most WAIT_MAX s
   * from the start (a New Game's opening line, typed over the black: the beta's play-test, 2026-12-02, found the black
   * lifting one character short when frames were slow, since the typing counts only frames drawn). `waitMax`: another
   * longest wait, for a longer line (the bedroll's, game/devVoice goToSleep).
   */
  waitWhile?: () => boolean;
  waitMax?: number;
}

/** Real seconds a blackout's waitWhile keeps it black once it answers false, and the longest it may wait. */
export const WAIT_SHOWN = 1;
export const WAIT_MAX = 8;

/**
 * Fade to black over a given time with an optional caption, run some work once under the black, hold, then fade
 * back in; the caption stays through the hold and goes as the fade back in starts. Time is real seconds passed to
 * step(). Only one runs at a time. Its options (BlackoutOpts) make it a cut, give it a second piece of work, or keep
 * it black for good; clear() ends it at once.
 */
export class Blackout {
  /** Seconds since start; -1 when idle. */
  private t = -1;
  private fadeOut = 0;
  private work: (() => void) | null = null;
  /** The caption is still up; it holds through the black and goes when the fade back in starts. */
  private captioned = false;
  /** Black from the first frame, with `fadeOut` then only the wait before the work. */
  private cut = false;
  private stay = false;
  /** The second piece of work, still to run. */
  private next: (() => void) | null = null;
  /** Seconds from the start to the last piece of work: the hold counts from here. */
  private last = 0;
  private waitWhile: (() => boolean) | null = null;
  private waitMax = WAIT_MAX;

  constructor(private readonly veil: Veil, private readonly hold = BLACK_HOLD, private readonly fadeIn = FADE_BACK) {}

  get active(): boolean {
    return this.t >= 0;
  }

  /** Its caption's time lasts: from the start through the hold (an empty caption keeps the time for a typed line). */
  get captioning(): boolean {
    return this.t >= 0 && this.captioned;
  }

  /** False, and nothing changes, while another blackout is still running. */
  start(fadeOut: number, work: () => void, caption: string | null = null, opts: BlackoutOpts = {}): boolean {
    if (this.active) return false;
    this.t = 0;
    this.fadeOut = fadeOut;
    this.work = work;
    this.cut = opts.cut ?? false;
    this.stay = opts.stay ?? false;
    this.next = opts.then?.work ?? null;
    this.last = fadeOut + (opts.then?.after ?? 0);
    this.waitWhile = opts.waitWhile ?? null;
    this.waitMax = opts.waitMax ?? WAIT_MAX;
    this.captioned = caption !== null;
    this.veil.caption(caption);
    // With no fade out, or a cut, it starts black: a reloaded run wakes under it, and the last bullet shows nothing.
    this.veil.set(fadeOut > 0 && !this.cut ? 0 : 1);
    return true;
  }

  /**
   * Ends the blackout at once (stage 10): the veil is gone and `active` is false, and no work, `then` or fade back runs.
   * For a black handed to a scene that starts black (ending 6's movie, after its shot): called from the blackout's own
   * work too, whose step then draws nothing more. Nothing on an idle blackout.
   */
  clear(): void {
    if (!this.active) return;
    this.t = -1;
    this.work = this.next = this.waitWhile = null;
    this.cut = this.stay = false;
    this.captioned = false;
    this.veil.caption(null);
    this.veil.set(0);
  }

  step(dt: number): void {
    if (!this.active) return;
    const t = (this.t += dt);
    // A piece of work may clear this blackout (clear), and then start another: this step is then over, and the veil
    // stays as that left it.
    if (this.work && t >= this.fadeOut) {
      const work = this.work;
      this.work = null;
      work();
      if (this.t !== t) return;
    }
    if (this.next && t >= this.last) {
      const next = this.next;
      this.next = null;
      next();
      if (this.t !== t) return;
    }
    const rising = t < this.fadeOut && !this.cut ? t / this.fadeOut : 1;
    if (this.stay) {
      this.veil.set(rising); // it never lifts, and never ends
      return;
    }
    if (this.waitWhile && t < this.waitMax) {
      if (this.waitWhile()) this.last = Math.max(this.last, t + WAIT_SHOWN);
    } else this.waitWhile = null;
    const back = t - this.last - this.hold;
    if (back > 0 && this.captioned) {
      this.captioned = false;
      this.veil.caption(null);
    }
    this.veil.set(t < this.fadeOut ? rising : 1 - Math.min(1, Math.max(0, back) / this.fadeIn));
    if (back >= this.fadeIn) this.t = -1;
  }
}
