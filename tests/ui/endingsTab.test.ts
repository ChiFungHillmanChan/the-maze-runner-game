import { expect, test } from 'vitest';
import { ENDINGS, endingDef } from '../../src/story/endings';
import type { EndingsBook } from '../../src/story/book';
import { EndingsBookLayer, SCROLL_HINT, bookRows, endingsHtml, type BookRow } from '../../src/ui/endingsTab';
import { STYLES } from './css';

// The endings book on screen (beta spec §17.11's ending pages): its twenty rows from the browser's book, and those rows
// as HTML.

const book: EndingsBook = { crash: { firstDay: 3, times: 2, firstTest: 4 }, idle: { firstDay: 5, times: 1 } };

test('bookRows: twenty rows in table order, found ones in full, the rest blank but for their group; the egg only once found', () => {
  const rows = bookRows(book);
  expect(rows.map((r) => r.id)).toEqual(ENDINGS.filter((e) => !e.egg).map((e) => e.id));
  expect(rows.find((r) => r.id === 'crash')).toEqual({
    id: 'crash', group: 'up', groupLabel: 'Climbing', name: 'Not Responding', card: 'Level_01 is not responding.', times: 2, firstTest: 4,
    firstDay: 3, keepsake: 'A frozen log (shakes)', teaches: endingDef('crash').keepsake!.hint,
  });
  expect(rows.find((r) => r.id === 'idle')!.firstTest).toBeNull();
  expect(rows.find((r) => r.id === 'swap')).toEqual({
    id: 'swap', group: 'down', groupLabel: 'The lift', name: null, card: null, times: null, firstTest: null, firstDay: null, keepsake: null, teaches: null,
  });
  const egg = bookRows({ late: { firstDay: 8, times: 1 } });
  expect(egg).toHaveLength(21);
  expect(egg.at(-1)).toMatchObject({ id: 'late', name: 'A Week Late', keepsake: null, teaches: null });
});

test('endingsHtml: the count first, blanks for the unfound, and every string escaped', () => {
  const html = endingsHtml(bookRows(book));
  expect(html).toMatch(/^<[^>]+>Endings found 2 \/ 20</);
  expect(endingsHtml(bookRows({ ...book, late: { firstDay: 8, times: 1 } }))).toMatch(/^<[^>]+>Endings found 2 \/ 20</); // the egg is not one of the twenty
  const blank = endingsHtml([bookRows({})[0]]);
  expect(blank).toContain('???');
  expect(blank).toContain('Not found yet');
  const evil: BookRow = {
    id: 'ship', group: 'stay', groupLabel: '<s>', name: '<img src=x> & co', card: '<i>', times: 1, firstTest: 1, firstDay: 1, keepsake: '<u>', teaches: '<b>',
  };
  const out = endingsHtml([evil]);
  for (const tag of ['<img', '<i>', '<b>', '<u>', '<s>']) expect(out).not.toContain(tag);
  expect(out).toContain('&lt;img src=x&gt; &amp; co');
});

// The journal's Endings tab and the title's book both draw endingsHtml(bookRows(book)), so these hold for both.

/** Text as the page shows it: the HTML's entities turned back. */
const shown = (html: string): string => html.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('a found ending says its card line, how many times it was seen, the test it was first seen in, its keepsake and what it teaches', () => {
  const html = shown(endingsHtml(bookRows(book)));
  expect(html).toContain('Level_01 is not responding.');
  expect(html).toContain('Times seen: 2');
  expect(html).toContain('First seen in Test #4');
  expect(html).toContain('First seen on day 5'); // idle: no test number in its entry, so the day
  expect(html).toContain('Keepsake: A frozen log (shakes)');
  expect(html).toContain(endingDef('crash').keepsake!.hint);
});

test('an ending not yet found is a blank: none of its copy shows before it is in the book', () => {
  const none = shown(endingsHtml(bookRows({})));
  const two = shown(endingsHtml(bookRows(book)));
  for (const e of ENDINGS) {
    const copy = [e.name, e.card, ...(e.keepsake ? [e.keepsake.name, e.keepsake.hint] : [])];
    for (const text of copy) expect(none, `${e.id}: ${text}`).not.toContain(text);
    if (e.id === 'crash' || e.id === 'idle') continue;
    for (const text of copy) expect(two, `${e.id}: ${text}`).not.toContain(text);
  }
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

test("the title's book draws the same rows: a found ending's page, and blanks for the rest", () => {
  const root = new El();
  const layer = new EndingsBookLayer(root as unknown as HTMLElement);
  layer.show(book);
  expect(layer.isOpen).toBe(true);
  const page = shown(root.find('endings-book')!.innerHTML);
  expect(page).toBe(shown(endingsHtml(bookRows(book))));
  expect(page).toContain(endingDef('crash').card);
  expect(page).toContain(endingDef('crash').keepsake!.hint);
  expect(page).not.toContain(endingDef('swap').card);
  expect(page).not.toContain(endingDef('swap').keepsake!.hint);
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
