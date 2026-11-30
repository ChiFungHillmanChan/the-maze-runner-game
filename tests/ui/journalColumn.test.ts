import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock } from './css';
import { TABS } from '../../src/ui/journal';

// The compact journal's side column (review UI-5), counted from the stylesheet (Node has no layout engine): the ✕, the
// tabs, the pen's bar and the foot stand in one column beside the pane, and the book is as tall as that column when it
// outgrows the pane. The book is centred under the HUD's row, so a column taller than the room there puts the ✕ under
// the HUD and the foot off the bottom. With a seventh tab it was 34 px too tall at 568x320 in touch mode and about
// 25 px at 640x360 with a mouse. Every tab added to TABS is counted here.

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
  expect(TABS).toHaveLength(7);
});

test('in touch mode at 568 x 320 the seven tabs, the ✕ and Draw fit the room, and each tab keeps its 23 px for a finger', () => {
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
