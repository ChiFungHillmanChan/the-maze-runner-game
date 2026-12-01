import { expect, test } from 'vitest';
import { ENDINGS, endingDef } from '../../src/story/endings';
import { EndingsBookLayer, SCROLL_HINT, bookRows, endingsHtml, type BookRow } from '../../src/ui/endingsTab';
import { STYLES } from './css';

// The endings book on screen: its twenty rows from the browser's book, and those rows as HTML.

const book = { 10: { firstDay: 3, times: 2 }, 9: { firstDay: 5, times: 1 } };

test('bookRows: twenty rows in number order, found ones in full, the rest blank but for their kind', () => {
  const rows = bookRows(book);
  expect(rows.map((r) => r.n)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  expect(rows[9]).toEqual({
    n: 10, kind: 'Bad', name: 'Died in the Maze', firstDay: 3, how: endingDef(10).how, secret: endingDef(10).secret, needs: null, opens: null,
  });
  expect(rows[8].opens).toBe('Opens: 5, 6, 7, 20');
  expect(rows[6]).toEqual({ n: 7, kind: 'Hidden', name: null, firstDay: null, how: null, secret: null, needs: null, opens: null });
});

test('bookRows: a found ending says what it needed first', () => {
  const rows = bookRows({ 5: { firstDay: 9, times: 1 }, 7: { firstDay: 9, times: 1 }, 20: { firstDay: 30, times: 1 } });
  expect(rows[4].needs).toBe('Needs: 9, plus finding the false name');
  expect(rows[6].needs).toBe('Needs: 9, 13');
  expect(rows[6].opens).toBe('Opens: 8, 20');
  expect(rows[19].needs).toBe('Needs: all 19 others');
});

test('endingsHtml: the count first, blanks for the unfound, and every string escaped', () => {
  const html = endingsHtml(bookRows(book));
  expect(html).toMatch(/^<[^>]+>2 \/ 20 found</);
  const blank = endingsHtml([bookRows({})[0]]);
  expect(blank).toContain('???');
  expect(blank).toContain('Not found yet');
  const evil: BookRow = { n: 1, kind: 'Hard', name: '<img src=x> & co', firstDay: 1, how: '<i>', secret: '<b>', needs: null, opens: null };
  const out = endingsHtml([evil]);
  expect(out).not.toContain('<img');
  expect(out).not.toContain('<i>');
  expect(out).not.toContain('<b>');
  expect(out).toContain('&lt;img src=x&gt; &amp; co');
});

// The journal's Endings tab and the title's book both draw endingsHtml(bookRows(book)), so these hold for both.

/** Text as the page shows it: the HTML's entities turned back. */
const shown = (html: string): string => html.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('a found ending says how it was reached and tells its secret (spec 10.2)', () => {
  const html = shown(endingsHtml(bookRows(book)));
  for (const n of [9, 10] as const) {
    expect(html, `ending ${n}'s how`).toContain(endingDef(n).how);
    expect(html, `ending ${n}'s secret`).toContain(endingDef(n).secret);
  }
  // The secret itself, in place of the table's heading for it.
  expect(html).not.toContain('Revealed:');
});

test('an ending not yet found is a blank: none of its copy shows before it is in the book', () => {
  const none = shown(endingsHtml(bookRows({})));
  const two = shown(endingsHtml(bookRows(book)));
  for (const e of ENDINGS) {
    for (const text of [e.name, e.how, e.secret, e.reveals]) expect(none, `ending ${e.n}: ${text}`).not.toContain(text);
    if (e.n === 9 || e.n === 10) continue;
    for (const text of [e.name, e.how, e.secret, e.reveals]) expect(two, `ending ${e.n}: ${text}`).not.toContain(text);
  }
  // A blank says only its number, its kind and that it is not found.
  const blank = bookRows({})[10];
  expect(blank).toEqual({ n: 11, kind: 'Hidden', name: null, firstDay: null, how: null, secret: null, needs: null, opens: null });
});

/** A stand-in element (Node has no DOM): what the title's book layer builds itself from. */
class El {
  className = '';
  textContent = '';
  innerHTML = '';
  hidden = false;
  type = '';
  readonly kids: El[] = [];
  // The page hears Escape while the book is open (UI-12), so the stand-in takes and drops a listener.
  readonly ownerDocument = { createElement: () => new El(), activeElement: null, addEventListener() {}, removeEventListener() {} };
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  addEventListener(): void {}
  /** The first element below this one with `cls` among its class names. */
  find(cls: string): El | null {
    for (const k of this.kids) {
      if (k.className.split(' ').includes(cls)) return k;
      const below = k.find(cls);
      if (below) return below;
    }
    return null;
  }
}

test("the title's book draws the same rows: a found ending's two lines, and blanks for the rest", () => {
  const root = new El();
  const layer = new EndingsBookLayer(root as unknown as HTMLElement);
  layer.show(book);
  expect(layer.isOpen).toBe(true);
  const page = shown(root.find('endings-book')!.innerHTML);
  expect(page).toBe(shown(endingsHtml(bookRows(book))));
  expect(page).toContain(endingDef(10).how);
  expect(page).toContain(endingDef(10).secret);
  expect(page).not.toContain(endingDef(11).how);
  expect(page).not.toContain(endingDef(11).secret);
});

test('the count carries the journal\'s "Scroll for more", which only a tab too full to show at once turns on', () => {
  expect(endingsHtml(bookRows(book))).toContain(`<span class="endings-more"> · ${SCROLL_HINT}</span>`);
});

test('the sheet: the how line is set as the other small lines are, and "Scroll for more" shows only on a tab that scrolls', () => {
  expect(STYLES).toMatch(/\.endings-day,\n\.endings-how,\n\.endings-reveal,\n\.endings-link \{/);
  expect(STYLES).toMatch(/\n\.endings-more \{\n  display: none;/);
  expect(STYLES).toMatch(/\n\.journal-endings\.scrolls \.endings-more \{\n  display: inline;/);
  // The pane can be scrolled: the journal moves it by the wheel, a finger moves it in touch mode.
  expect(STYLES).toMatch(/\n\.journal-endings \{[^}]*overflow-y: auto;/);
});
