import { CHAPTERS, chapterLabel } from '../story/chapters';
import type { ChapterNo } from '../story/ids';
import { Layer, button, el } from './menus';

// New Game's chapter pick (spec 10.1): once the endings book holds a final ending, New Game asks where to start. It
// sits over the screen it came from (the title or the end screen), by tap or click, and Back puts it away.

/** "Start from", a button for each of the four chapters with its line under it, then Back. */
export class ChapterPick extends Layer {
  private onPick: ((ch: ChapterNo) => void) | null = null;
  private onBack: (() => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-chapters');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box chapters-box');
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
    this.reveal();
  }

  private pick(ch: ChapterNo): void {
    const go = this.onPick;
    this.close();
    go?.(ch);
  }

  private back(): void {
    const go = this.onBack;
    this.close();
    go?.();
  }

  /** Hidden, and the callbacks let go of, so a second press before the layer is gone does nothing. */
  private close(): void {
    this.onPick = null;
    this.onBack = null;
    this.hide();
  }
}
