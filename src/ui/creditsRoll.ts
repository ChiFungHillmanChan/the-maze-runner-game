import type { CreditsView } from '../story/credits';
import { BOOK_UI } from '../story/script/s18book';
import { button, el } from './menus';
import { scrub } from './scrub';

// The special credits on screen (beta spec §14, S15; beta stage 13): after a Reinstall ending, before its card, the
// run's credits roll up the black once, as film credits do, and stay at their end: the test, the protagonist, the
// roster (the cut in grey, a deleted name a blank row), who was brought back, what you did (with a blank row for
// something never tried), Humanity, and who made it. Continue (S15 cr.next) goes on to the card at any time. Built into
// the ending card's layer (ui/endingCard), so the run is held while it is up as it is for the card.

export class CreditsRoll {
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private readonly go: HTMLButtonElement;
  private onDone: (() => void) | null = null;

  constructor(private readonly doc: Document) {
    this.root = el(doc, 'div', 'credits-roll');
    this.root.hidden = true;
    const view = el(doc, 'div', 'credits-view');
    this.list = el(doc, 'div', 'credits-list');
    view.append(this.list);
    this.go = button(doc, BOOK_UI.creditsNext, () => this.done(), 'menu-button menu-primary credits-next');
    this.root.append(view, this.go);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Rolls `c`; Continue hides it and calls `onDone` once. The button takes the focus, so Enter goes on. */
  show(c: CreditsView, onDone: () => void): void {
    this.onDone = onDone;
    const d = this.doc, row = (cls: string, text: string): HTMLElement => el(d, 'div', cls, scrub(text));
    const lines: HTMLElement[] = [
      row('credits-title', c.title),
      row('credits-head', c.protagonist.head), row('credits-name', c.protagonist.name),
      row('credits-head', c.roster.head),
      ...c.roster.rows.map((r) => (r.kind === 'deleted' ? el(d, 'div', 'credits-row deleted') : row(`credits-row${r.kind === 'cut' ? ' cut' : ''}`, r.text))),
      ...c.rescued.map((t) => row('credits-row rescued', t)),
      row('credits-head', c.did.head), row('credits-row', c.did.row),
      ...(c.did.blank !== null ? [row('credits-row blank', c.did.blank)] : []),
      row('credits-human', c.humanity),
      row('credits-head', c.developed.head),
      ...c.developed.names.map((n) => row('credits-name', n)),
    ];
    this.list.replaceChildren(...lines);
    this.list.style.setProperty('--lines', String(lines.length));
    this.root.hidden = false;
    this.go.focus();
  }

  hide(): void {
    this.onDone = null;
    this.root.hidden = true;
  }

  private done(): void {
    const done = this.onDone;
    this.hide();
    done?.();
  }
}
