import { CHAPTERS, chapterLabel } from '../story/chapters';
import type { ChapterNo } from '../story/ids';
import { Layer, button, el } from './menus';

// New Game's chapter pick (spec 10.1): once the endings book holds a final ending, New Game asks where to start. It
// sits over the screen it came from (the title or the end screen), by tap or click, and Back or Escape puts it away.
// It takes the keyboard's focus as it opens, so Tab walks its buttons and Enter no longer reaches the seed field
// behind it (which opened it again), and Back gives the focus back.

/** "Start from", a button for each of the four chapters with its line under it, then Back. */
export class ChapterPick extends Layer {
  private readonly box: HTMLElement;
  private onPick: ((ch: ChapterNo) => void) | null = null;
  private onBack: (() => void) | null = null;
  /** What had the focus when the pick opened: the seed field, or the New Game button pressed. */
  private from: Element | null = null;

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-chapters');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box chapters-box');
    // The sheet itself takes the focus, not a chapter's button: an Enter still held from the seed field picks nothing.
    box.tabIndex = -1;
    this.box = box;
    this.onEscape = () => this.back();
    const list = el(doc, 'div', 'chapters-list');
    for (const c of CHAPTERS) {
      const item = el(doc, 'div', 'chapter-item');
      item.append(button(doc, chapterLabel(c.n), () => this.pick(c.n), 'menu-button chapter-button'), el(doc, 'p', 'chapter-line', c.line));
      list.append(item);
    }
    box.append(el(doc, 'h2', 'menu-heading chapters-title', 'Start from'), list, button(doc, 'Back', () => this.back()));
    this.root.append(box);
  }

  /** Opens the pick: a chapter's button calls `onPick` with it, Back calls `onBack`, and either puts the pick away first. */
  show(onPick: (ch: ChapterNo) => void, onBack: () => void): void {
    this.onPick = onPick;
    this.onBack = onBack;
    if (!this.isOpen) this.from = this.doc.activeElement;
    this.reveal();
    this.box.focus();
  }

  private pick(ch: ChapterNo): void {
    const go = this.onPick;
    this.close();
    go?.(ch);
  }

  /** Back, or Escape: put away, and the focus is back where it was. A chapter picked lets it go (the run starts). */
  private back(): void {
    const go = this.onBack, from = this.from;
    this.close();
    if (from instanceof HTMLElement) from.focus();
    go?.();
  }

  /** Hidden, and the callbacks let go of, so a second press before the layer is gone does nothing. */
  private close(): void {
    this.onPick = null;
    this.onBack = null;
    this.from = null;
    this.hide();
  }
}
