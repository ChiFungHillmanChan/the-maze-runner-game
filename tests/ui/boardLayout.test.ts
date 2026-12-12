import { expect, test } from 'vitest';
import { STYLES } from './css';
import { CONFIG } from '../../src/config';

// The Chart House board's sheet and the toasts round it, pinned in the stylesheet (Node has no layout engine; the
// numbers were checked in a browser at 1280x520 and, in touch mode, at 844x390): the sheet's text never goes under a
// readable floor and scrolls instead, and a toast neither covers the sheet's title nor reaches the mini map.

// Comments out, so a colon in one is no declaration.
const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const SHORT = css.indexOf('@media (max-height: 500px)');
// The board's own, taller breakpoint: its sheet is 64 px shorter than the HUD alone would leave it (a toast's strip), so
// it scrolls from a little higher up than the rest of the short-screen layout does.
const BOARD_MEDIA = /@media \(max-height: (\d+)px\) \{\s*\.chart-board-sheet \{/; // the only media block that opens on the sheet
const BOARD_SHORT = css.search(BOARD_MEDIA);
const BOARD_SHORT_PX = parseInt(css.match(BOARD_MEDIA)?.[1] ?? '0', 10);

/** The declarations of the rules with exactly this selector inside `from`..`to` (later over earlier). */
function rule(selector: string, from = 0, to = css.length): Record<string, string> {
  const out: Record<string, string> = {};
  const head = new RegExp(`^ *${selector.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&')} \\{`, 'gm');
  let found = 0;
  for (const m of css.slice(from, to).matchAll(head)) {
    found++;
    const at = from + m.index;
    for (const d of css.slice(at + m[0].length, css.indexOf('}', at)).split(';')) {
      const [k, v] = d.split(/:(.+)/).map((x) => x?.trim());
      if (k && v) out[k] = v;
    }
  }
  expect(found, `a rule for ${selector}`).toBeGreaterThan(0);
  return out;
}

/** The sum of the px lengths in a calc(), e.g. `calc(112px + 104px + 8px + var(--safe-right))`: 224. */
const pxSum = (v: string): number => [...v.matchAll(/(\d+(?:\.\d+)?)px/g)].reduce((n, m) => n + parseFloat(m[1]), 0);

test('on a phone or a short screen the sheet keeps its text at 12px or more and scrolls', () => {
  const touch = rule('.touch-mode .chart-board-sheet', 0, SHORT);
  const short = rule('.chart-board-sheet', SHORT);
  const shortTouch = rule('.touch-mode .chart-board-sheet', SHORT);
  expect(shortTouch.padding).toBe('7px 12px');
  expect(rule('.touch-mode .chart-board-line', SHORT)['margin-bottom']).toBe('0.2em');
  for (const r of [touch, short, shortTouch]) expect(r['font-size']).toMatch(/^max\(12px, /);
  for (const r of [touch, short]) {
    expect(r['overflow-y']).toBe('auto');
    expect(r['touch-action']).toBe('pan-y');
  }
  // A short desktop's sheet takes the pointer too, or its wheel could not reach it.
  expect(short['pointer-events']).toBe('auto');
  // Desktop at a normal height is as it was: whole text, no scroll.
  expect(rule('.chart-board-sheet', 0, BOARD_SHORT).overflow).toBe('hidden');
});

test("the sheet's floor and scroll start above the 500 px short layout, where the toast's strip takes 64 px of it (1280x520)", () => {
  expect(BOARD_SHORT).toBeGreaterThan(0);
  expect(BOARD_SHORT).toBeLessThan(SHORT); // the short layout's rules come later and win under 500 px
  expect(BOARD_SHORT_PX).toBeGreaterThanOrEqual(560);
  const sheet = rule('.chart-board-sheet', BOARD_SHORT, SHORT);
  expect(sheet['font-size']).toMatch(/^max\(12px, /);
  expect(sheet['overflow-y']).toBe('auto');
  expect(sheet['touch-action']).toBe('pan-y');
  expect(sheet['pointer-events']).toBe('auto'); // its wheel reaches it
});

test('the toast is as wide as its words up to a cap, wraps centred, and in touch mode clears the mini map', () => {
  const toast = rule('.toast');
  expect(toast['width']).toBe('max-content');
  expect(toast['max-width']).toContain('--toast-gutter');
  expect(toast['text-align']).toBe('center');
  // Touch: Journal and Pause sit beside or above the mini map, which is touchSize square and this far in from the edge.
  const mini = CONFIG.MAP.mini.touchSize;
  const normalIn = pxSum(rule('.touch-mode .mini-map', 0, SHORT)['right'] ?? '10px') || 10;
  const shortIn = pxSum(rule('.touch-mode .mini-map', SHORT)['right']);
  const normalGutter = pxSum(rule('.touch-mode .toast', 0, SHORT)['--toast-gutter']);
  // The toast is centred, so each side of it keeps clear of the mini map's far edge from the screen's edge.
  expect(normalGutter).toBeGreaterThanOrEqual(normalIn + mini);
  // Short screens: the toast stands at the left, from `left` for `max-width`, and ends before the mini map's left edge.
  const t = rule('.touch-mode .toast', SHORT);
  // The toast's right edge is 100% less (what max-width takes off, less `left`); the mini map's, 100% less (its inset and its width).
  // The safe areas cancel between them.
  expect(pxSum(t['max-width']) - pxSum(t.left)).toBeGreaterThanOrEqual(shortIn + mini);
  expect(t['max-width']).toMatch(/^calc\(100% - /);
});

test('while the board is read a toast stands above the sheet, which leaves it the room', () => {
  const standing = (from: number, to: number): { top: number; room: number } => {
    const toast = rule('.game-ui:has(.chart-board:not([hidden])) .toast', from, to);
    const font = parseFloat(rule('.toast', from, to)['font-size']);
    // Its box when it wraps to two lines (about 1.2 of the font each) and 0.4em of padding above and below.
    const bottom = pxSum(toast.top) + font * 2.4 + font * 0.8;
    const board = rule('.chart-board', from, to);
    // The top is `padding-top`, or the first length of the `padding` shorthand.
    return { top: bottom, room: parseFloat(board['padding-top']?.match(/\d+(?:\.\d+)?/)?.[0] ?? board.padding.match(/\d+(?:\.\d+)?/)![0]) };
  };
  const desktop = standing(0, BOARD_SHORT);
  expect(desktop.room).toBeGreaterThanOrEqual(desktop.top);
  const short = standing(SHORT, css.length);
  expect(short.room).toBeGreaterThanOrEqual(short.top);
});
