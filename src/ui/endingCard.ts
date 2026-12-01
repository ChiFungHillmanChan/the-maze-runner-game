import { Layer, button, el } from './menus';
import type { CreditsView } from '../story/credits';
import { CreditsRoll } from './creditsRoll';
import type { EndingCardView } from './endingView';
import { shelfSvg } from './keepsakeArt';

// The ending card (beta spec §17.10): a full-screen layer over the run when an ending is reached. The group's colour
// bar and label, the ending's name, its card line, what comes after, its keepsake's silhouette on a shelf's outline
// (appearing there the first time, with its name), the count of endings found, and one button. The run is held while
// it is up. After a Reinstall ending the special credits roll first, in the same layer (ui/creditsRoll), and Continue
// goes on to the card.

export { endingCardView, type EndingCardView } from './endingView';

export class EndingCard extends Layer {
  private readonly bar: HTMLElement;
  private readonly kind: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly revealLine: HTMLElement;
  private readonly after: HTMLElement;
  private readonly note: HTMLElement;
  private readonly box: HTMLElement;
  private readonly shelf: HTMLElement;
  private readonly count: HTMLElement;
  private readonly roll: CreditsRoll;
  private readonly go: HTMLButtonElement;
  private onClose: (() => void) | null = null;

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'ending-card');
    const doc = this.doc;
    const box = (this.box = el(doc, 'div', 'menu-box ending-card-box'));
    this.bar = el(doc, 'div', 'ending-card-bar');
    this.kind = el(doc, 'p', 'ending-card-kind');
    this.heading = el(doc, 'h2', 'menu-heading ending-card-title');
    this.revealLine = el(doc, 'p', 'ending-card-reveal');
    this.after = el(doc, 'p', 'ending-card-after');
    this.shelf = el(doc, 'div', 'ending-card-shelf');
    this.note = el(doc, 'p', 'ending-card-note');
    this.count = el(doc, 'p', 'ending-card-count');
    this.go = button(doc, '', () => this.close(), 'menu-button menu-primary');
    const row = el(doc, 'div', 'menu-row');
    row.append(this.go);
    box.append(this.bar, this.kind, this.heading, this.revealLine, this.after, this.shelf, this.note, this.count, row);
    this.roll = new CreditsRoll(doc);
    this.root.append(box, this.roll.root);
  }

  /**
   * Shows `view`; its button hides the card, then calls `onClose` once. The button takes the focus, so Enter goes on.
   * With `credits`, they roll first, and their Continue shows the card.
   */
  show(view: EndingCardView, onClose: () => void, credits: CreditsView | null = null): void {
    this.onClose = onClose;
    this.box.className = `menu-box ending-card-box book-g-${view.group}`;
    this.bar.className = `ending-card-bar ending-card-bar-${view.group}`;
    this.shelf.innerHTML = view.shelf ? shelfSvg(view.shelf.id, view.shelf.first) : '';
    this.shelf.hidden = view.shelf === null;
    this.kind.textContent = view.groupLabel;
    this.heading.textContent = view.heading;
    this.revealLine.textContent = view.line;
    this.after.textContent = view.after;
    this.note.textContent = view.keepsake ?? '';
    this.note.hidden = view.keepsake === null;
    this.count.textContent = view.count;
    this.go.textContent = view.button;
    this.reveal();
    if (credits) {
      this.box.hidden = true;
      this.roll.show(credits, () => {
        this.box.hidden = false;
        this.go.focus();
      });
      return;
    }
    this.roll.hide();
    this.box.hidden = false;
    this.go.focus();
  }

  /** The special credits are rolling (before the card). */
  get rolling(): boolean {
    return this.roll.isOpen;
  }

  private close(): void {
    const done = this.onClose;
    this.onClose = null;
    this.hide();
    done?.();
  }
}
