import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock } from './css';
import { CONFIG } from '../../src/config';
import { CAST } from '../../src/people/cast';
import { MISSIONS } from '../../src/story/missions';
import { TABS, tabCounts, type JournalTab } from '../../src/ui/journal';

// The compact journal's side column (review UI-5), counted from the stylesheet (Node has no layout engine): the ✕, the
// tabs, the pen's bar and the foot stand in one column beside the pane, and the book is as tall as that column when it
// outgrows the pane. The book is centred under the HUD's row, so a column taller than the room there puts the ✕ under
// the HUD and the foot off the bottom. With a seventh tab it was 34 px too tall at 568x320 in touch mode and about
// 25 px at 640x360 with a mouse; the eighth (the dev's Log, beta stage 03) fits with the tabs set close (no gap) and
// the pen's bar 2 px under them (10-compact.css). Every tab added to TABS is counted here.

const COMPACT = '@media (max-height: 500px)';

// Comments out first, so a brace or a selector inside one is never read as a rule.
const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);

interface Rule {
  selectors: string[];
  block: string | null;
  decls: Record<string, string>;
}

const RULES: Rule[] = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
  const decls: Record<string, string> = {};
  for (const d of m[2].split(';')) {
    const i = d.indexOf(':');
    if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return { selectors: m[1].split(',').map((s) => s.trim()), block: enclosingBlock(css, depth, m.index + m[1].length), decls };
});

/** The declarations of the rules with exactly this selector in `block` (null: the top level), later over earlier. */
const decls = (selector: string, block: string | null): Record<string, string> =>
  Object.assign({}, ...RULES.filter((r) => r.block === block && r.selectors.includes(selector)).map((r) => r.decls));

/**
 * What the compact layout gives an element: each selector's top-level declarations, then its compact ones, in the order
 * given. The selectors are listed from the least specific to the most, as the cascade ranks them: no rule here is
 * outranked by a top-level one of a longer selector (the touch targets' 44 px rule stops at 501 px of height).
 */
const compact = (...selectors: string[]): Record<string, string> =>
  Object.assign({}, ...selectors.map((s) => decls(s, null)), ...selectors.map((s) => decls(s, COMPACT)));

const num = (v: string | undefined, what: string): number => {
  expect(v, what).toMatch(/^-?\d+(\.\d+)?(px)?$/);
  return parseFloat(v!);
};

/** The two lengths of a `padding` or `margin` written `a b` or `a b c`: its top and its bottom, in px. */
function topBottom(v: string | undefined, what: string): [number, number] {
  expect(v, what).toBeTypeOf('string');
  const parts = v!.split(/\s+/);
  expect(parts.length, `${what}: ${v}`).toBeGreaterThanOrEqual(1);
  const top = num(parts[0], what);
  return [top, parts.length >= 3 ? num(parts[2], what) : top];
}

/** A `font` shorthand's size and line height (`italic 17px/1.15 var(--font-serif)`), with font-size and line-height over them. */
function lineOf(d: Record<string, string>, what: string): number {
  const m = /(\d+(?:\.\d+)?)px(?:\s*\/\s*(\d+(?:\.\d+)?))?/.exec(d.font ?? '');
  const size = d['font-size'] ? num(d['font-size'], `${what} font-size`) : parseFloat(m?.[1] ?? 'NaN');
  const height = d['line-height'] ? num(d['line-height'], `${what} line-height`) : parseFloat(m?.[2] ?? 'NaN');
  expect([size, height].every(Number.isFinite), `${what}: a font size and a line height`).toBe(true);
  return size * height;
}

/** The side column's parts, in px, with a mouse or in touch mode, reading or with the pen on the map. */
function column(touch: boolean, drawing: boolean) {
  const mode = (base: string, ...more: string[]): Record<string, string> =>
    compact(base, ...more, ...(touch ? [base, ...more].map((s) => `.touch-mode ${s}`) : []));
  // The ✕, in the column's first row.
  const close = num(mode('.journal-close').height, 'the ✕');
  // A tab: its line, its padding and the rule under it. The pen's tools are tabs too (`journal-tab journal-tool`).
  const tab = mode('.journal-tab');
  const [padTop, padBottom] = topBottom(tab.padding, 'a tab\'s padding');
  const rule = /^(\d+)px solid/.exec(tab['border-bottom'] ?? '');
  expect(rule, "a tab's rule").not.toBeNull();
  const tabH = lineOf(tab, 'a tab') + padTop + padBottom + parseInt(rule![1], 10);
  // The tabs, one under another; while the pen draws the column drops them (stylesheet.test.ts).
  const tabsHidden = decls('.journal.drawing .journal-tabs', COMPACT).display === 'none';
  expect(tabsHidden, 'the pen drops the tabs').toBe(true);
  const tabs = drawing ? 0 : TABS.length * tabH + (TABS.length - 1) * num(compact('.journal-tabs').gap, 'the tabs\' gap');
  // The pen's bar: Draw alone while reading the Map tab (the tallest tab's column), its five tools while drawing.
  const bar = compact('.journal-pen-bar');
  const tools = drawing ? 5 : 1;
  const pen = num(bar['margin-top'], "the bar's margin") + tools * tabH + (tools - 1) * num(bar.gap, "the bar's gap");
  // The foot: gone, or its margin and as many lines as its clamp lets it wrap to.
  const foot = { ...compact('.journal-foot'), ...(touch ? decls('.touch-mode .journal-foot', COMPACT) : {}) };
  const reading = touch ? decls('.touch-mode .journal:not(.drawing) .journal-foot', COMPACT) : {};
  let footH = 0;
  if (!(reading.display === 'none' && !drawing)) {
    const [marginTop] = topBottom(foot.margin, "the foot's margin");
    expect([foot.display, foot['-webkit-box-orient'], foot.overflow], 'the foot wraps to a set number of lines at most').toEqual(['-webkit-box', 'vertical', 'hidden']);
    footH = marginTop + num(foot['-webkit-line-clamp'], "the foot's lines") * lineOf(foot, 'the foot');
  }
  return { close, tabH, tabs, pen, foot: footH, total: close + tabs + pen + footH };
}

/** The height the book may take on a screen `h` px tall: under the journal's top, over its foot, inside the book's own padding. */
function room(h: number): number {
  const journal = compact('.journal');
  expect(journal.padding).toBe('calc(var(--top) + var(--safe-top)) calc(8px + var(--safe-right)) calc(6px + var(--safe-bottom)) calc(8px + var(--safe-left))');
  const [bookTop, bookBottom] = topBottom(compact('.journal-book').padding, "the book's padding");
  return h - num(journal['--top'], 'the top') - 6 - bookTop - bookBottom;
}

test('the column is laid out as the count takes it: one grid column of four rows, the foot in the last', () => {
  const book = compact('.journal-book');
  expect(book.display).toBe('grid');
  expect(book['grid-template-rows']).toBe('auto auto auto 1fr');
  expect([compact('.journal-close')['grid-area'], compact('.journal-tabs')['grid-area'], compact('.journal-pen-bar')['grid-area'], compact('.journal-foot')['grid-area']])
    .toEqual(['1 / 2', '2 / 2', '3 / 2', '4 / 2']);
  expect(compact('.journal-tabs')['flex-direction']).toBe('column');
  expect(room(320)).toBe(256);
  expect(room(360)).toBe(296);
  expect(TABS).toHaveLength(8);
});

test('in touch mode at 568 x 320 the eight tabs, the ✕ and Draw fit the room, and each tab keeps its 23 px for a finger', () => {
  const c = column(true, false);
  expect(c.tabH).toBeGreaterThanOrEqual(23);
  expect(c.close).toBeGreaterThanOrEqual(32);
  expect(c.foot).toBe(0); // no room for it: its line names only the Journal button and the tabs, both on screen
  expect(c.total, JSON.stringify(c)).toBeLessThanOrEqual(room(320));
  // A tab's count sits in another face beside its name and may raise its line a little: a few px are kept for that.
  expect(room(320) - c.total).toBeGreaterThanOrEqual(8);
});

test('with a mouse at 640 x 360 the column fits with its foot, which is the one place under pointer lock that says Q turns the tab', () => {
  const c = column(false, false);
  expect(c.foot).toBeGreaterThan(0);
  expect(c.total, JSON.stringify(c)).toBeLessThanOrEqual(room(360));
  expect(room(360) - c.total).toBeGreaterThanOrEqual(8);
});

test('with the pen on the map the tabs are away and the tools and the foot fit, in touch mode at 568 x 320 and with a mouse at 640 x 360', () => {
  const touch = column(true, true), mouse = column(false, true);
  expect(touch.foot).toBeGreaterThan(0); // "Drawing: time stands still" is said here and nowhere else
  expect(touch.total, JSON.stringify(touch)).toBeLessThanOrEqual(room(320));
  expect(mouse.total, JSON.stringify(mouse)).toBeLessThanOrEqual(room(360));
});

// BS-5: the panes beside that column. In the compact layout every pane was as tall as the square map, and in touch mode
// the map's side is what the width leaves beside the zoom strips: 116 px at 568 wide, so every text tab was read through
// a 116 px window on a sheet about 270 px tall.

/** The touch book's lengths at `w` x `h`, in px, as the compact rules give them (no safe-area insets). */
function touchBook(w: number, h: number) {
  const touch = decls('.touch-mode .journal', null), compactTouch = decls('.touch-mode .journal', COMPACT), journal = compact('.journal');
  expect(touch['--gutter']).toBe('calc(20px + 84px + 16px + 60px + 12px + var(--safe-right))');
  const gutter = 20 + 84 + 16 + 60 + 12;
  expect(compactTouch['--room']).toBe('calc(100vw - 8px - var(--safe-left) - var(--gutter))');
  const roomW = w - 8 - gutter;
  expect(journal['--map-h']).toBe('calc(100 * var(--vh) - var(--top) - 6px - 12px - var(--safe-top) - var(--safe-bottom))');
  const mapH = h - num(journal['--top'], 'the top') - 6 - 12;
  expect(mapH).toBe(room(h)); // the height the book's panes may take
  const side = num(journal['--side'], 'the side column'), zoom = num(journal['--zoom'], 'the zoom strip');
  expect(compactTouch['--map']).toBe('min(600px, var(--map-h), calc(var(--room) - var(--side) - 24px - 2 * var(--zoom) - 16px))');
  const map = Math.min(600, mapH, roomW - side - 24 - 2 * zoom - 16);
  expect(compactTouch['--pane']).toBe('calc(var(--map) + 2 * var(--zoom) + 16px)');
  return { mapH, map, pane: map + 2 * zoom + 16 };
}

test("BS-5: a text tab's pane is as tall as the room under the HUD row, not as the square map", () => {
  const pane = compact('.journal-pane');
  expect([pane['grid-area'], pane.width, pane.height]).toEqual(['1 / 1 / -1 / 2', 'var(--pane)', 'var(--map-h)']);
  // What that gives a phone: the map is the narrow square it was, and the text has the sheet's height.
  expect(touchBook(568, 320)).toEqual({ mapH: 256, map: 116, pane: 260 });
  expect(touchBook(640, 360)).toEqual({ mapH: 296, map: 188, pane: 332 });
  // The map keeps its square: its sheet is sized by --map, and its pane makes no box of its own here.
  expect([decls('.journal-map', null).width, decls('.journal-map', null).height]).toEqual(['var(--map)', 'var(--map)']);
  expect(compact('.journal-map-pane').display).toBe('contents');
  // The column still fits beside the taller pane: the room is the same room (the tests above).
  expect(column(true, false).total).toBeLessThanOrEqual(touchBook(568, 320).mapH);
});

test("BS-5: the Code tab fits that pane at 568 x 320 in touch mode: its six glyphs are held to the pane's width, and it is no taller than the pane", () => {
  const { pane, mapH } = touchBook(568, 320);
  const slots = compact('.journal-slots'), slot = compact('.journal-slot');
  const gap = num(slots.gap, "the slots' gap");
  // Each slot is 40 px at most and shrinks with the others when the row is held to less; it stays round.
  expect([slots.display, slots['max-width']]).toEqual(['flex', '100%']);
  expect([slot.width, slot.height, slot['aspect-ratio'], slot['border-radius']]).toEqual(['40px', 'auto', '1', '50%']);
  expect([slot.flex, slot['flex-shrink'], slot['min-width']], 'nothing stops a slot shrinking').toEqual([undefined, undefined, undefined]);
  const natural = 6 * 40 + 5 * gap;
  expect(natural).toBeGreaterThan(pane); // why it must shrink there: 270 in 260
  const each = (Math.min(natural, pane) - 5 * gap) / 6;
  expect(each).toBeGreaterThanOrEqual(num(compact('.journal-slot canvas').width, "a glyph's canvas") + 8); // the ring stays clear of its glyph
  // Its height: the title, the glyphs and the hint's lines, with the two gaps between. The hint is 88 letters; at 15 px
  // italic a line of 260 px holds about 34, so three lines, and four are counted.
  const code = compact('.journal-code'), book = compact('.journal-book');
  const line = lineOf(book, 'the book');
  const title = num(decls('.journal-code-title', null)['font-size'], 'the title') * 1.45;
  const tall = title + num(code.gap, "the code's gap") * 2 + 40 + 4 * line;
  expect(tall, String(tall)).toBeLessThanOrEqual(mapH);
});

// The column's width. A tab is its name and, on four of them, a count in another face; the tabs stand at the column's
// left edge and a tab wider than the column runs out to the right, where the sheet ends 8 px on. "Endings 20/20" was
// 98 px in the column's 84: its count touched the paper's edge and its rule ran 6 px past it, with a mouse and in touch
// mode alike. Node measures no text, so the names and the count's figures are as Chrome draws them, in em.

/**
 * Each tab's name in the tab's italic serif, in em (measured at 15 px: 28.67, 48.25, 30.67, 28.03, 35, 49.42, 46.75 px).
 * Log's is not measured: it is taken as Map's and a little more (it is no wider than Map, a letter for a letter).
 */
const NAME_EM: Record<JournalTab, number> = {
  map: 28.67 / 15, schedule: 48.25 / 15, pages: 30.67 / 15, code: 28.03 / 15, people: 35 / 15, missions: 49.42 / 15, log: 30 / 15, endings: 46.75 / 15,
};
/** The count's face (600, tabular figures): a digit and the slash, in em (measured at 12 px: "0/6" 20.08 px, "20/20" 35.16 px). */
const DIGIT_EM = (35.16 - 20.08) / 2 / 12, SLASH_EM = (20.08 - 2 * ((35.16 - 20.08) / 2)) / 12;
const countEm = (text: string): number => [...text].reduce((w, ch) => w + (ch === '/' ? SLASH_EM : DIGIT_EM), 0);

/** A `padding` shorthand's right and left, in px (`a`, `a b`, `a b c` or `a b c d`). */
function rightLeft(v: string | undefined, what: string): [number, number] {
  expect(v, what).toBeTypeOf('string');
  const parts = v!.split(/\s+/).map((part) => num(part, what));
  const right = parts[1] ?? parts[0];
  return [right, parts[3] ?? right];
}

/** A font's size from `font-size`, or from the `font` shorthand under it. */
function sizeOf(d: Record<string, string>, what: string): number {
  const size = d['font-size'] ? num(d['font-size'], `${what} font-size`) : parseFloat(/(\d+(?:\.\d+)?)px/.exec(d.font ?? '')?.[1] ?? 'NaN');
  expect(Number.isFinite(size), `${what}: a font size`).toBe(true);
  return size;
}

test('every tab with its longest count ends inside the sheet, its rule with it: "Endings 20/20" keeps 4 px of paper to its right', () => {
  const side = num(compact('.journal')['--side'], 'the side column');
  const [paperRight] = rightLeft(compact('.journal-book').padding, "the book's padding");
  expect(compact('.journal-tabs')['align-items']).toBe('flex-start'); // a tab starts at the column's left edge
  // The most each tab can say: every page held, everyone met, every mission open at once, every ending found.
  const counts = tabCounts({
    pagesHeld: CONFIG.PAGES, pagesTotal: CONFIG.PAGES, peopleMet: CAST.length, missionsOpen: MISSIONS.length, endingsReached: 20,
  });
  expect(counts.endings).toBe('20/20');
  const count = compact('.journal-tab-count');
  for (const touch of [false, true]) {
    const tab = compact('.journal-tab', ...(touch ? ['.touch-mode .journal-tab'] : []));
    const [padRight, padLeft] = rightLeft(tab.padding, "a tab's padding");
    for (const t of TABS) {
      const text = counts[t];
      const counted = text === undefined ? 0 : num(count['margin-left'], "the count's margin") + countEm(text) * sizeOf(count, 'the count');
      const width = padLeft + NAME_EM[t] * sizeOf(tab, 'a tab') + counted + padRight;
      expect(width, `${t}${touch ? ', touch' : ''}: ${width.toFixed(1)} px of ${side} + ${paperRight}`).toBeLessThanOrEqual(side + paperRight - 4);
    }
  }
});

test('in the compact layout the open journal fills the view, so a toast and the patch slip wait unseen while it is open', () => {
  // The beta's play-test (2026-12-02) at 568 x 320: "A name, remembered: Remy" stood over the tabs and "Patch 0.2.3 · No
  // changes." over the page. The selector holds a comma inside :is(), so the rule is found in the text, not in RULES.
  const at = css.indexOf('.game-ui:has(> .journal:not([hidden])) > :is(.toast, .patch-slip) {');
  expect(at, 'the rule').toBeGreaterThan(-1);
  expect(enclosingBlock(css, depth, at)).toBe(COMPACT);
  expect(css.slice(at, css.indexOf('}', at))).toMatch(/visibility: hidden;/);
  // Only there: at full size the journal leaves the toast its strip above the book and the slip its corner.
  expect(css.split('.game-ui:has(> .journal:not([hidden])) > :is(.toast').length).toBe(2);
});
