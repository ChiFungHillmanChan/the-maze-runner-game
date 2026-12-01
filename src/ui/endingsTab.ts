import type { EndingsBook } from '../story/book';
import { ENDINGS, GROUP_LABELS, bookCount, type EndingGroup } from '../story/endings';
import type { BookId } from '../story/ids';
import { BOOK_LINES } from '../story/script/s18';
import { keepsakeLine } from './endingView';
import { Layer, button, el } from './menus';
import { scrub } from './scrub';

// The endings book on screen (beta spec §17.11, its ending pages; the link map, the names book and the abandoned games
// are later stages'): the journal's Endings tab and the title's Endings layer draw the same rows, as HTML text, so a
// test can read them. Both set it as innerHTML, so every string is escaped here.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/**
 * One ending's page. Only its group shows until it is found; then its name, its card line, how many times it was seen,
 * the test (and day) it was first seen in, its keepsake and what it teaches (the keepsake's hint, S12).
 */
export interface BookRow {
  id: BookId;
  group: EndingGroup;
  /** The group's label (S18 groups). */
  groupLabel: string;
  name: string | null;
  card: string | null;
  times: number | null;
  firstTest: number | null;
  firstDay: number | null;
  keepsake: string | null;
  teaches: string | null;
}

/**
 * The twenty rows in the table's order (by group), a found ending in full, the rest as blanks that keep only their
 * group; then the egg's secret page (A Week Late), once it is found.
 */
export function bookRows(book: EndingsBook): BookRow[] {
  return ENDINGS.flatMap((e): BookRow[] => {
    const entry = book[e.id];
    const blank: BookRow = {
      id: e.id, group: e.group, groupLabel: GROUP_LABELS[e.group], name: null, card: null, times: null, firstTest: null, firstDay: null,
      keepsake: null, teaches: null,
    };
    if (!entry) return e.egg ? [] : [blank];
    return [{
      ...blank, name: e.name, card: e.card, times: entry.times, firstTest: entry.firstTest ?? null, firstDay: entry.firstDay,
      keepsake: e.keepsake?.name ?? null, teaches: e.keepsake?.hint ?? null,
    }];
  });
}

const line = (cls: string, text: string): string => `<div class="${cls}">${esc(scrub(text))}</div>`; // beta stage 10: blank squares
const fill = (text: string, n: number): string => text.replace('{n}', String(n));

/** Beside the count while the journal's tab holds more rows than it can show (Journal.fitEndings). */
export const SCROLL_HINT = 'Scroll for more';

/**
 * The book as HTML: "Endings found n / 20", then a page for each ending, found or not. A found page says its card line,
 * how many times it was seen, the test it was first seen in, its keepsake and what it teaches; a blank says none of them.
 */
export function endingsHtml(rows: readonly BookRow[]): string {
  const found = rows.filter((r) => r.name !== null && r.id !== 'late').length;
  const head = `<div class="endings-head">${esc(bookCount(found))}<span class="endings-more"> · ${SCROLL_HINT}</span></div>`;
  const body = rows.map((r) => {
    const top = `<div class="endings-top"><span class="endings-n endings-${r.group}">${esc(r.groupLabel)}</span>` +
      `<span class="endings-name">${r.name === null ? '???' : esc(r.name)}</span></div>`;
    if (r.name === null) return `<div class="endings-row blank">${top}${line('endings-day', BOOK_LINES.unfound)}</div>`;
    const lines = [
      ...(r.card !== null ? [line('endings-how', r.card)] : []),
      ...(r.times !== null ? [line('endings-day', fill(BOOK_LINES.times, r.times))] : []),
      ...(r.firstTest !== null ? [line('endings-day', fill(BOOK_LINES.test, r.firstTest))] : []),
      ...(r.firstTest === null && r.firstDay !== null ? [line('endings-day', fill(BOOK_LINES.day, r.firstDay))] : []),
      ...(r.keepsake !== null ? [line('endings-link', keepsakeLine(r.keepsake))] : []),
      ...(r.teaches !== null ? [line('endings-reveal', r.teaches)] : []),
    ];
    return `<div class="endings-row found">${top}${lines.join('')}</div>`;
  });
  return `${head}<div class="endings-list">${body.join('')}</div>`;
}

/**
 * The title's Endings: the book over the title, by tap or click, with Close to go back. The pointer is free on the
 * title, so the list scrolls.
 */
export class EndingsBookLayer extends Layer {
  private readonly body: HTMLElement;

  constructor(uiRoot: HTMLElement) {
    super(uiRoot, 'menu-endings');
    const doc = this.doc;
    const box = el(doc, 'div', 'menu-box endings-box');
    this.body = el(doc, 'div', 'endings-book');
    box.append(el(doc, 'h2', 'endings-title', 'Endings'), this.body, button(doc, 'Close', () => this.hide(), 'menu-button menu-primary'));
    this.root.append(box);
    this.onEscape = () => this.hide(); // Escape closes it, as Close does (Layer hears it while the book is up)
  }

  show(book: EndingsBook): void {
    this.body.innerHTML = endingsHtml(bookRows(book));
    this.reveal();
  }
}
