import { expect, test } from 'vitest';
import type { EndingsBook } from '../../src/story/book';
import { ENDINGS, endingDef } from '../../src/story/endings';
import { BookPager, NO_HOLD, keyTurn, padHold, padTurn, type PadLike } from '../../src/ui/bookPager';
import { TAP_AGAIN, TAP_HINT, barHtml, bookRows, endingHtml, gamesHtml, mapHtml, namesHtml, pageHtml, type BookRow } from '../../src/ui/bookPages';
import { KEEPSAKE_ART, keepsakeSvg } from '../../src/ui/keepsakeArt';
import { STYLES } from './css';

// Beta stage 13: the endings book's pages as HTML (§17.11) and the pager the journal's tab and the title's book share.

const book: EndingsBook = { crash: { firstDay: 3, times: 2, firstTest: 4 }, nowall: { firstDay: 4, times: 1 }, idle: { firstDay: 5, times: 1 } };

/** Text as the page shows it: tags dropped, the HTML's entities turned back. */
const text = (html: string): string =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('the map page: the count (the egg never counts), a node per ending, found ones named and pressable, links lit or dashed', () => {
  const html = mapHtml({ ...book, late: { firstDay: 8, times: 1 } });
  expect(text(html)).toContain('Endings found 3 / 20');
  expect(html.match(/<g class="book-node/g)).toHaveLength(20);
  expect(html.match(/book-node found/g)).toHaveLength(3);
  expect(html).toContain('data-page="ending:crash"');
  expect(html).not.toContain('data-page="ending:out"');
  expect(text(html)).toContain('Not');
  expect(text(html)).toContain('Responding');
  expect(html.match(/>\?\?\?</g)).toHaveLength(17);
  expect(html).toContain('class="book-link lit book-g-up" x1="60" y1="40" x2="160" y2="40"'); // crash → nowall
  expect(html).toMatch(/class="book-link hint book-g-up"[^>]*x2="260"/); // nowall → out, out not found
  expect(html).toMatch(/class="book-link hint book-g-dev"/); // idle → axed
  expect(html.match(/<line /g)).toHaveLength(3);
  expect(html).toContain('book-node unfound book-g-stay end'); // Everyone, larger, at the end
});

test("an ending's page: group, name, card line, times seen, first test (else day), keepsake drawn, what it teaches", () => {
  const rows = bookRows(book);
  const crash = text(endingHtml(rows.find((r) => r.id === 'crash')!, false));
  for (const s of ['Climbing', 'Not Responding', 'Level_01 is not responding.', 'Times seen: 2', 'First seen in Test #4', 'Keepsake: A frozen log (shakes)', endingDef('crash').keepsake!.hint]) {
    expect(crash).toContain(s);
  }
  expect(endingHtml(rows.find((r) => r.id === 'crash')!, false)).toContain('<svg class="book-keep-art"');
  const idle = text(endingHtml(rows.find((r) => r.id === 'idle')!, false));
  expect(idle).toContain('First seen on day 5');
  expect(idle).not.toContain('Test #');
  // Every string is escaped.
  const evil: BookRow = {
    id: 'ship', group: 'stay', groupLabel: '<s>', name: '<img src=x> & co', card: '<i>', times: 1, firstTest: 1, firstDay: 1, keepsake: '<u>', teaches: '<b>',
  };
  const out = endingHtml(evil, false);
  for (const tag of ['<img', '<i>', '<b>', '<u>', '<s>']) expect(out).not.toContain(tag);
  expect(out).toContain('&lt;img src=x&gt; &amp; co');
});

test('the secret page is A Week Late, headed as the secret page, with no keepsake', () => {
  const html = pageHtml({ kind: 'secret' }, { book: { late: { firstDay: 8, times: 1 } }, names: [], deleted: [] });
  expect(text(html)).toContain('Secret page');
  expect(text(html)).toContain('A Week Late');
  expect(html).not.toContain('book-keep');
});

test('no copy of an ending shows before it is in the book, on any page', () => {
  const view = { book, names: [], deleted: [] };
  const pages = [mapHtml(book), namesHtml(view), ...bookRows(book).filter((r) => r.name !== null).map((r) => endingHtml(r, false))];
  const all = text(pages.join(' '));
  for (const e of ENDINGS) {
    if (e.id in book) continue;
    for (const s of [e.name, e.card, ...(e.keepsake ? [e.keepsake.name, e.keepsake.hint] : [])]) expect(all, `${e.id}: ${s}`).not.toContain(s);
  }
});

test('the names page: ten plates, a learned name written in, a deleted one a blank cell with no plate', () => {
  const html = namesHtml({ book: {}, names: ['juno', 'fen'], deleted: ['fen'] });
  expect(html.match(/class="book-plate[ "]/g)).toHaveLength(10);
  expect(text(html)).toContain('Juno');
  expect(text(html)).not.toContain('Fen');
  expect(html.match(/book-plate deleted/g)).toHaveLength(1);
  expect(html.match(/book-plate-tag/g)).toHaveLength(9);
  expect(text(html)).toContain('NPC_10');
});

test('the abandoned games: five names and years, and an empty line until The First Game', () => {
  const before = gamesHtml({ stay: { firstDay: 1, times: 1 } });
  expect(text(before)).toContain('Jump Bun');
  expect(text(before)).toContain('untitled_project_5');
  expect(before.match(/book-game empty/g)).toHaveLength(1);
  expect(text(before)).not.toContain('MAZE!!');
  expect(text(gamesHtml({ stay: { firstDay: 1, times: 1 }, first: { firstDay: 2, times: 1 } }))).toContain('MAZE!!');
});

test('the page bar: the count, ‹ › (both off for a one-page book), the keys or the finger', () => {
  expect(text(barHtml(1, 4, false))).toContain('2 / 4');
  expect(text(barHtml(1, 4, false))).toContain('← → turn the page');
  expect(text(barHtml(0, 4, true))).toContain('Swipe or tap ‹ › to turn the page');
  expect(barHtml(0, 1, false).match(/ disabled/g)).toHaveLength(2);
  expect(barHtml(0, 4, false)).not.toContain(' disabled');
});

test('every keepsake has a drawing, of the three tones only', () => {
  expect(Object.keys(KEEPSAKE_ART).sort()).toEqual(ENDINGS.filter((e) => !e.egg).map((e) => e.id).sort());
  for (const [id, shapes] of Object.entries(KEEPSAKE_ART)) {
    expect(shapes.length, id).toBeGreaterThan(0);
    for (const [tone, d] of shapes) {
      expect(['a', 'b', 'c'], id).toContain(tone);
      expect(d, id).toMatch(/^M[\d .,\-a-zA-Z]+$/);
    }
  }
  expect(keepsakeSvg('crash', 'x')).toMatch(/^<svg class="x" viewBox="0 0 48 48"/);
});

test('keys and pads: ← → [ ] Page Up / Down turn; a pad turns once per press, not while held', () => {
  const k = (code: string, mod = false) => keyTurn({ code, altKey: false, ctrlKey: mod, metaKey: false });
  expect([k('ArrowLeft'), k('BracketLeft'), k('PageUp'), k('ArrowRight'), k('BracketRight'), k('PageDown'), k('KeyQ'), k('ArrowRight', true)])
    .toEqual([-1, -1, -1, 1, 1, 1, 0, 0]);
  const pad = (pressed: number[], x = 0): PadLike => ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })), axes: [x, 0] });
  expect(padHold([pad([4])])).toEqual({ back: true, on: false });
  expect(padHold([null, pad([15])])).toEqual({ back: false, on: true });
  expect(padHold([pad([], -0.9)])).toEqual({ back: true, on: false });
  expect(padHold([pad([], 0.3)])).toEqual(NO_HOLD);
  const held = padHold([pad([5])]);
  expect(padTurn(NO_HOLD, held)).toBe(1);
  expect(padTurn(held, held)).toBe(0);
  expect(padTurn(held, NO_HOLD)).toBe(0);
  expect(padTurn(NO_HOLD, { back: true, on: true })).toBe(0);
});

/** A stand-in pane: what the pager writes and the events it hears. */
function pane() {
  const on: Record<string, (e: unknown) => void> = {};
  let writes = 0;
  let html = '';
  const el = {
    get innerHTML() {
      return html;
    },
    set innerHTML(v: string) {
      html = v;
      writes++;
    },
    ownerDocument: null,
    addEventListener: (type: string, fn: (e: unknown) => void) => void (on[type] = fn),
  };
  return { el: el as unknown as HTMLElement, on, writes: () => writes, html: () => html };
}

test('the pager: turns within the book, writes the pane only on a change, keeps its page across a new book, goes to a node', () => {
  const p = pane();
  const pager = new BookPager(p.el, () => true);
  pager.set({ book, names: [], deleted: [] });
  expect(pager.count).toBe(5); // the map, nowall, crash, idle, the names (the table's order)
  expect(pager.page).toEqual({ kind: 'map' });
  expect(pager.turn(-1)).toBe(false);
  const n = p.writes();
  pager.set({ book: { ...book }, names: [], deleted: [] });
  expect(p.writes()).toBe(n); // the same book: not written again
  expect(pager.turn(2)).toBe(true);
  expect(pager.page).toEqual({ kind: 'ending', id: 'crash' });
  pager.set({ book: { ...book, white: { firstDay: 9, times: 1 } }, names: [], deleted: [] });
  expect(pager.page).toEqual({ kind: 'ending', id: 'crash' }); // still on its page, now the third of six
  expect(text(p.html())).toContain('3 / 6');
  pager.turn(99);
  expect(pager.page).toEqual({ kind: 'names' });
  // A click on a found node turns to its page; on ‹ it turns back.
  pager.goTo({ kind: 'map' });
  p.on.click({ target: { closest: () => ({ getAttribute: (a: string) => (a === 'data-page' ? 'ending:idle' : null) }) } });
  expect(pager.page).toEqual({ kind: 'ending', id: 'idle' });
  p.on.click({ target: { closest: () => ({ getAttribute: (a: string) => (a === 'data-turn' ? '-1' : null) }) } });
  expect(pager.page).toEqual({ kind: 'ending', id: 'white' }); // the page before Idle's in the table's order
  // A finger's swipe to the left turns on; a short or a downward one does not.
  const swipe = (dx: number, dy: number) => {
    p.on.pointerdown({ pointerType: 'touch', pointerId: 1, clientX: 200, clientY: 100 });
    p.on.pointerup({ pointerType: 'touch', pointerId: 1, clientX: 200 + dx, clientY: 100 + dy });
  };
  swipe(-80, 10);
  expect(pager.page).toEqual({ kind: 'ending', id: 'idle' });
  swipe(-20, 0);
  swipe(-60, 90);
  expect(pager.page).toEqual({ kind: 'ending', id: 'idle' });
  swipe(80, 0);
  expect(pager.page).toEqual({ kind: 'ending', id: 'white' });
});

test('the sheet: the group colours of §17.10, the map\'s lit and dashed links, the book\'s slice imported', () => {
  for (const [g, c] of [['up', '#ff9a5c'], ['down', '#ff5cb4'], ['out', '#c3c8d3'], ['stay', '#5fd39a'], ['dev', '#8fb0ff']]) {
    expect(STYLES).toContain(`--c-group-${g}: ${c};`);
    expect(STYLES).toMatch(new RegExp(`\\.book-g-${g} \\{\\n  --g: var\\(--c-group-${g}\\);`));
  }
  expect(STYLES).toMatch(/\.book-link\.hint \{\n  stroke-dasharray:/);
  expect(STYLES).toMatch(/\.book-node\.unfound circle \{\n  fill: none;/);
  expect(STYLES).toMatch(/\.book-teaches \{[^}]*font: [^;]*var\(--font-dev\);/);
  expect(STYLES).toMatch(/\.book-name \{[^}]*var\(--font-serif\);/);
});

test("beta 15b: a label's lines step in ems from under its node, so a bigger label on a phone keeps its lines apart", () => {
  const html = mapHtml(book);
  // Not Responding (crash, at 60, 40, r 11): its first line just under the node, the next a line below it.
  expect(html).toContain('<tspan x="60" y="54" dy="0.8em">Not</tspan><tspan x="60" dy="1.1em">Responding</tspan>');
  expect(html).not.toMatch(/<tspan [^>]*y="\d+" dy="1\.1em"/);
});

test('beta 15b: by touch a tap on a found node names it under the map, a second opens its page; a mouse opens at once', () => {
  // The map's HTML: each found node carries its name; the line under the web says what a tap does, or the node named.
  const blank = mapHtml(book);
  expect(blank).toContain('data-name="Not Responding"');
  expect(text(blank)).toContain(TAP_HINT);
  const named = mapHtml(book, 'crash');
  expect(text(named)).toContain(`Not Responding · ${TAP_AGAIN}`);
  expect(named).toMatch(/<g class="book-node found [^"]*named"[^>]*data-page="ending:crash"/);
  const node = (id: string) => ({ target: { closest: () => ({ getAttribute: (a: string) => (a === 'data-page' ? `ending:${id}` : null) }) } });
  const p = pane();
  const pager = new BookPager(p.el, () => true);
  pager.set({ book, names: [], deleted: [] });
  pager.touch = true;
  expect(p.html()).toContain('class="book-page book-touch"'); // not `touch`: that is the touch layer's root (09-touch.css)
  p.on.click(node('idle'));
  expect(pager.page).toEqual({ kind: 'map' }); // named, not opened
  expect(text(p.html())).toContain(`No Response · ${TAP_AGAIN}`);
  p.on.click(node('crash'));
  expect(text(p.html())).toContain(`Not Responding · ${TAP_AGAIN}`); // another node: named instead
  p.on.click(node('crash'));
  expect(pager.page).toEqual({ kind: 'ending', id: 'crash' });
  pager.goTo({ kind: 'map' });
  expect(text(p.html())).toContain(TAP_HINT); // back on the map, nothing named
  // With a mouse a click opens the page at once (its label is on the map).
  pager.touch = false;
  p.on.click(node('idle'));
  expect(pager.page).toEqual({ kind: 'ending', id: 'idle' });
});
