import type { EndingsBook } from '../story/book';
import { ENDINGS, KIND_LABELS, opensFrom, type EndingDef, type EndingNo } from '../story/endings';
import { Layer, button, el } from './menus';

// The endings book on screen (spec 10.2): the journal's Endings tab and the title's Endings layer draw the same rows,
// as HTML text, so a test can read them. Both set it as innerHTML, so every string is escaped here.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** One ending in the book. Only its number and kind show until it is found; then its name, day, how, secret and links. */
export interface BookRow {
  n: EndingNo;
  /** The kind as the player reads it (KIND_LABELS). */
  kind: string;
  name: string | null;
  firstDay: number | null;
  /** How it was reached: one sentence. */
  how: string | null;
  /** The secret it revealed, told in full. */
  secret: string | null;
  /** "Needs: 9, 13": the endings it needed first, and any condition beyond them. Null when it needed none. */
  needs: string | null;
  /** "Opens: 5, 6, 7, 20": the endings it opens. Every ending opens 20, so one that opens 20 alone says nothing. */
  opens: string | null;
}

const TRUE_END: EndingNo = 20;

function needsLine(e: EndingDef): string | null {
  if (e.n === TRUE_END) return 'Needs: all 19 others';
  const parts = [...(e.needs.length > 0 ? [e.needs.join(', ')] : []), ...(e.needsNote ? [e.needsNote] : [])];
  return parts.length > 0 ? `Needs: ${parts.join(', plus ')}` : null;
}

function opensLine(n: EndingNo): string | null {
  const opens = opensFrom(n);
  return opens.some((m) => m !== TRUE_END) ? `Opens: ${opens.join(', ')}` : null;
}

/** The twenty rows, in number order: a found ending in full, the rest as blanks that keep only their kind. */
export function bookRows(book: EndingsBook): BookRow[] {
  return ENDINGS.map((e) => {
    const kind = KIND_LABELS[e.kind];
    const entry = book[e.n];
    if (!entry) return { n: e.n, kind, name: null, firstDay: null, how: null, secret: null, needs: null, opens: null };
    return { n: e.n, kind, name: e.name, firstDay: entry.firstDay, how: e.how, secret: e.secret, needs: needsLine(e), opens: opensLine(e.n) };
  });
}

const line = (cls: string, text: string): string => `<div class="${cls}">${esc(text)}</div>`;

/** Beside the count while the journal's tab holds more rows than it can show (Journal.fitEndings). */
export const SCROLL_HINT = 'Scroll for more';

/**
 * The book as HTML: "2 / 20 found", then a row for each ending, found or not. A found row says the day, how the ending
 * was reached and the secret it revealed (spec 10.2); a blank says none of them.
 */
export function endingsHtml(rows: readonly BookRow[]): string {
  const found = rows.filter((r) => r.name !== null).length;
  const head = `<div class="endings-head">${found} / ${rows.length} found<span class="endings-more"> · ${SCROLL_HINT}</span></div>`;
  const body = rows.map((r) => {
    const top = `<div class="endings-top"><span class="endings-n">${r.n}</span>` +
      `<span class="endings-name">${r.name === null ? '???' : esc(r.name)}</span>` +
      `<span class="endings-kind">${esc(r.kind)}</span></div>`;
    if (r.name === null) return `<div class="endings-row blank">${top}${line('endings-day', 'Not found yet')}</div>`;
    const lines = [
      ...(r.firstDay !== null ? [line('endings-day', `First found on day ${r.firstDay}`)] : []),
      ...(r.how !== null ? [line('endings-how', r.how)] : []),
      ...(r.secret !== null ? [line('endings-reveal', r.secret)] : []),
      ...(r.needs !== null ? [line('endings-link', r.needs)] : []),
      ...(r.opens !== null ? [line('endings-link', r.opens)] : []),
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
