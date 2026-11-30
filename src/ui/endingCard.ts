import { Layer, button, el } from './menus';
import type { EndingCardView } from './endingView';

// The ending card (spec 10.1, step 5): a full-screen layer over the run when an ordinary ending is reached. The heading,
// the kind, then the first time what it reveals and that the book has it, and one button. The run is held while it is up.

export { endingCardView, type EndingCardView } from './endingView';

export class EndingCard extends Layer {
  private readonly heading: HTMLElement;
  private readonly kind: HTMLElement;
  private readonly revealLine: HTMLElement;
  private readonly note: HTMLElement;
  private readonly go: HTMLButtonElement;
  private onClose: (() => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'ending-card');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box ending-card-box');
    this.heading = el(doc, 'h2', 'menu-heading ending-card-title');
    this.kind = el(doc, 'p', 'ending-card-kind');
    this.revealLine = el(doc, 'p', 'ending-card-reveal');
    this.note = el(doc, 'p', 'ending-card-note');
    this.go = button(doc, '', () => this.close(), 'menu-button menu-primary');
    const row = el(doc, 'div', 'menu-row');
    row.append(this.go);
    box.append(this.heading, this.kind, this.revealLine, this.note, row);
    this.root.append(box);
  }

  /** Shows `view`; its button hides the card, then calls `onClose` once. The button takes the focus, so Enter goes on. */
  show(view: EndingCardView, onClose: () => void): void {
    this.onClose = onClose;
    this.heading.textContent = view.heading;
    this.kind.textContent = view.kind;
    this.revealLine.textContent = view.reveal ?? '';
    this.revealLine.hidden = view.reveal === null;
    this.note.textContent = view.note ?? '';
    this.note.hidden = view.note === null;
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
