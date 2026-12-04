import { expect, test } from 'vitest';
import { ENDINGS, endingDef } from '../../src/story/endings';
import type { EndingsBook } from '../../src/story/book';
import { EndingsBookLayer, SCROLL_HINT, bookRows } from '../../src/ui/endingsTab';
import { STYLES } from './css';

// The endings book's rows (each ending's page, §17.11) and the title's Endings layer, which turns the same book the
// journal's Endings tab does (ui/bookPager; its pages are tested in bookPages.test.ts).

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

/** A stand-in element (Node has no DOM): what the title's book layer builds itself from. */
class El {
  className = '';
  textContent = '';
  innerHTML = '';
  hidden = false;
  type = '';
  readonly kids: El[] = [];
  // The page hears Escape and the turn keys while the book is open, so the stand-in takes and drops a listener.
  readonly keys: ((e: unknown) => void)[] = [];
  readonly ownerDocument = {
    createElement: () => new El(), activeElement: null,
    addEventListener: (type: string, fn: (e: unknown) => void) => void (type === 'keydown' && this.keys.push(fn)),
    removeEventListener: (type: string, fn: (e: unknown) => void) => {
      const at = this.keys.indexOf(fn);
      if (type === 'keydown' && at >= 0) this.keys.splice(at, 1);
    },
  };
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

/** Text as the page shows it: the HTML's entities turned back. */
const shown = (html: string): string => html.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test("the title's book opens on the map page, and the arrow keys turn it to a found ending's page", () => {
  const root = new El();
  const layer = new EndingsBookLayer(root as unknown as HTMLElement);
  layer.show(book, ['juno']);
  expect(layer.isOpen).toBe(true);
  const body = root.find('endings-book')!;
  expect(shown(body.innerHTML)).toContain('Endings found 2 / 20');
  expect(shown(body.innerHTML)).toContain('1 / 4'); // the map, crash, idle, the names
  expect(body.innerHTML).not.toContain(endingDef('crash').card);
  const press = (code: string) => {
    const e = { code, repeat: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {} };
    for (const fn of root.keys) fn(e);
  };
  press('ArrowRight');
  expect(shown(body.innerHTML)).toContain(endingDef('crash').card);
  expect(shown(body.innerHTML)).toContain(endingDef('crash').keepsake!.hint);
  expect(body.innerHTML).not.toContain(endingDef('swap').card);
  press('ArrowRight');
  press('ArrowRight');
  expect(shown(body.innerHTML)).toContain('Juno'); // the names page, with the name learned
  // Shown again, it opens on the map, and hears a key once (one page a press).
  layer.show(book);
  expect(shown(body.innerHTML)).toContain('Endings found 2 / 20');
  press('ArrowRight');
  expect(shown(body.innerHTML)).toContain('2 / 4');
});

test('the bar carries the journal\'s "Scroll for more", which only a tab too full to show at once turns on', () => {
  const root = new El();
  new EndingsBookLayer(root as unknown as HTMLElement).show(book);
  expect(root.find('endings-book')!.innerHTML).toContain(`<span class="endings-more"> · ${SCROLL_HINT}</span>`);
});

test('the sheet: "Scroll for more" shows only on a tab that scrolls, and the tab can be scrolled', () => {
  expect(STYLES).toMatch(/\n\.endings-more \{\n  display: none;/);
  expect(STYLES).toMatch(/\n\.journal-endings\.scrolls \.endings-more \{\n  display: inline;/);
  // The pane can be scrolled: the journal moves it by the wheel, a finger moves it in touch mode.
  expect(STYLES).toMatch(/\n\.journal-endings \{[^}]*overflow-y: auto;/);
});
