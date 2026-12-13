import type { EndingsBook } from '../story/book';
import { BookPager } from './bookPager';
import { Layer, button, el } from './menus';

// The endings book over the title (beta spec §17.11): the title's Endings layer, the same book the journal's Endings
// tab turns (ui/bookPager, ui/bookPages), with Close to go back. The pointer is free on the title, so its page bar's
// buttons and the map's nodes take a click; the keys and a gamepad turn its pages too.

export { SCROLL_HINT, bookRows, type BookRow } from './bookPages';

export class EndingsBookLayer extends Layer {
  private readonly body: HTMLElement;
  private readonly pager: BookPager;

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-endings');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box endings-box');
    this.body = el(doc, 'div', 'endings-book');
    this.pager = new BookPager(this.body, () => this.isOpen);
    box.append(el(doc, 'h2', 'endings-title', 'Endings'), this.body, button(doc, 'Close', () => this.hide(), 'menu-button menu-primary'));
    this.root.append(box);
    this.onEscape = () => this.hide(); // Escape closes it, as Close does (Layer hears it while the book is up)
  }

  /** The turn keys, heard on the document only while the book is up. */
  private readonly onKey = (e: Event): void => {
    if (this.isOpen && !(e as KeyboardEvent).repeat) this.pager.keydown(e as KeyboardEvent);
  };

  /** Up over the title, on the map page, with `names` (the names book's ids) for the names page. */
  show(book: EndingsBook, names: readonly string[] = []): void {
    this.pager.set({ book, names, deleted: [] });
    this.doc.removeEventListener('keydown', this.onKey);
    this.doc.addEventListener('keydown', this.onKey);
    this.reveal();
    this.pager.showTracker(); // scroll to the pin once the pane is visible
    this.body.querySelector?.<HTMLButtonElement>('.route-row.selected .route-select')?.focus({ preventScroll: true });
  }

  override hide(): void {
    this.doc.removeEventListener('keydown', this.onKey);
    super.hide();
  }

  /** Touch mode: the page bar says a finger turns the page. */
  setTouch(on: boolean): void {
    this.pager.touch = on;
  }
}
