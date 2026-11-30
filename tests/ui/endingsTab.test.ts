import { expect, test } from 'vitest';
import { bookRows, endingsHtml, type BookRow } from '../../src/ui/endingsTab';

// The endings book on screen: its twenty rows from the browser's book, and those rows as HTML.

const book = { 10: { firstDay: 3, times: 2 }, 9: { firstDay: 5, times: 1 } };

test('bookRows: twenty rows in number order, found ones in full, the rest blank but for their kind', () => {
  const rows = bookRows(book);
  expect(rows.map((r) => r.n)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  expect(rows[9]).toEqual({
    n: 10, kind: 'Bad', name: 'Died in the Maze', firstDay: 3, reveal: 'how Husks eat memories', needs: null, opens: null,
  });
  expect(rows[8].opens).toBe('Opens: 5, 6, 7, 20');
  expect(rows[6]).toEqual({ n: 7, kind: 'Hidden', name: null, firstDay: null, reveal: null, needs: null, opens: null });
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
  const evil: BookRow = { n: 1, kind: 'Hard', name: '<img src=x> & co', firstDay: 1, reveal: '<b>', needs: null, opens: null };
  const out = endingsHtml([evil]);
  expect(out).not.toContain('<img');
  expect(out).not.toContain('<b>');
  expect(out).toContain('&lt;img src=x&gt; &amp; co');
});
