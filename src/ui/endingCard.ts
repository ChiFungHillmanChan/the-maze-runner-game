import { Layer, button, el } from './menus';
import type { EndingCardView } from './endingView';

// The ending card (beta spec §17.10): a full-screen layer over the run when an ending is reached. The group's colour
// bar and label, the ending's name, its card line, what comes after, the first time its keepsake, the count of endings
// found, and one button. The run is held while it is up.

export { endingCardView, type EndingCardView } from './endingView';

export class EndingCard extends Layer {
  private readonly bar: HTMLElement;
  private readonly kind: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly revealLine: HTMLElement;
  private readonly after: HTMLElement;
  private readonly note: HTMLElement;
  private readonly count: HTMLElement;
  private readonly go: HTMLButtonElement;
  private onClose: (() => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'ending-card');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box ending-card-box');
    this.bar = el(doc, 'div', 'ending-card-bar');
    this.kind = el(doc, 'p', 'ending-card-kind');
    this.heading = el(doc, 'h2', 'menu-heading ending-card-title');
    this.revealLine = el(doc, 'p', 'ending-card-reveal');
    this.after = el(doc, 'p', 'ending-card-after');
    this.note = el(doc, 'p', 'ending-card-note');
    this.count = el(doc, 'p', 'ending-card-count');
    this.go = button(doc, '', () => this.close(), 'menu-button menu-primary');
    const row = el(doc, 'div', 'menu-row');
    row.append(this.go);
    box.append(this.bar, this.kind, this.heading, this.revealLine, this.after, this.note, this.count, row);
    this.root.append(box);
  }

  /** Shows `view`; its button hides the card, then calls `onClose` once. The button takes the focus, so Enter goes on. */
  show(view: EndingCardView, onClose: () => void): void {
    this.onClose = onClose;
    this.bar.className = `ending-card-bar ending-card-bar-${view.group}`;
    this.kind.textContent = view.groupLabel;
    this.heading.textContent = view.heading;
    this.revealLine.textContent = view.line;
    this.after.textContent = view.after;
    this.note.textContent = view.keepsake ?? '';
    this.note.hidden = view.keepsake === null;
    this.count.textContent = view.count;
    this.go.textContent = view.button;
    this.reveal();
    this.go.focus();
  }

  private close(): void {
    const done = this.onClose;
    this.onClose = null;
    this.hide();
    done?.();
  }
}
