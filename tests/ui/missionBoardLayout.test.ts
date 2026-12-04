import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock } from './css';
import { DutyBoardPanel } from '../../src/ui/dutyBoard';
import { EMPTY_DUTY_BOARD, type DutyBoardView } from '../../src/story/dutyBoard';

// The mission board's ways out (review UI-1), pinned in the stylesheet (Node has no layout engine; the boxes below were
// measured in a browser at 800x360, 844x390, 667x375 and 568x320 before the fix, where the touch mini map stood over
// Close). While the board is read the run is held, so in touch mode the play's controls are away. What is left that
// takes a finger must never stand on the sheet's Close: the mini map is taken down as the board opens (GameUi
// openMissionBoard, tests/game/gameUi.test.ts), Pause stays up beside the sheet, and a tap beside the sheet closes it.

/** The compact layout's blocks: 10-compact.css's, and the token files' own (written `all and`, the same screens). */
const isCompact = (block: string | null): boolean => block === '@media (max-height: 500px)' || block === '@media all and (max-height: 500px)';

// Comments out first, so a brace or a selector inside one is never read as a rule.
const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);

interface Rule {
  selectors: string[];
  /** The block the rule sits in, or null at the top level. */
  block: string | null;
  decls: Record<string, string>;
}

/** Every innermost rule in the sheet, in order. */
const RULES: Rule[] = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
  const decls: Record<string, string> = {};
  for (const d of m[2].split(';')) {
    const i = d.indexOf(':');
    if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return { selectors: m[1].split(',').map((s) => s.trim()), block: enclosingBlock(css, depth, m.index + m[1].length), decls };
});

/** A selector's declarations on a screen `h` px tall: the top level's, with the compact block's over them when it applies. */
function decls(selector: string, h: number): Record<string, string> {
  const of = (inBlock: (block: string | null) => boolean): Record<string, string> =>
    Object.assign({}, ...RULES.filter((r) => inBlock(r.block) && r.selectors.includes(selector)).map((r) => r.decls));
  const out = { ...of((b) => b === null), ...(h <= 500 ? of(isCompact) : {}) };
  expect(Object.keys(out).length, `a rule for ${selector}`).toBeGreaterThan(0);
  return out;
}

/** A screen: its size, and the safe areas at its left and right (a notch held sideways). */
interface Screen { w: number; h: number; safe: number }

/** The tokens on :root for a screen `h` px tall. */
const tokens = (h: number): Record<string, string> => decls(':root', h);

/**
 * A length in px on `s`: var() from the tokens (the left and right safe areas are the screen's, the top and bottom 0),
 * vw, and calc(), min() and max() worked out. Fails on anything else.
 */
function px(value: string | undefined, s: Screen): number {
  expect(value, 'a length').toBeTypeOf('string');
  const t = tokens(s.h);
  let js = value!;
  for (let i = 0; i < 10 && js.includes('var('); i++) {
    js = js.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, name: string, fallback?: string) => {
      if (name === '--safe-left' || name === '--safe-right') return `${s.safe}px`;
      if (name.startsWith('--safe-')) return '0px';
      return `(${t[name] ?? fallback ?? 'NaN'})`;
    });
  }
  js = js.replace(/(-?\d+(?:\.\d+)?)vw/g, (_, n: string) => `${(parseFloat(n) * s.w) / 100}px`)
    .replace(/calc\(/g, '(').replace(/max\(/g, 'M.max(').replace(/min\(/g, 'M.min(').replace(/(-?\d+(?:\.\d+)?)px/g, '$1');
  expect(js.replace(/M\.(max|min)/g, ''), value).toMatch(/^[\d\s.+\-*/(),]*$/); // nothing but numbers and sums left
  return Function('M', `return ${js}`)(Math) as number;
}

/** The four lengths of a `padding` shorthand written with all four (top right bottom left), split outside brackets. */
function sides(shorthand: string): [string, string, string, string] {
  const parts: string[] = [];
  let open = 0, from = 0;
  for (let i = 0; i <= shorthand.length; i++) {
    const c = shorthand[i];
    if (c === '(') open++;
    else if (c === ')') open--;
    else if ((c === ' ' || c === undefined) && open === 0) {
      if (i > from) parts.push(shorthand.slice(from, i));
      from = i + 1;
    }
  }
  expect(parts, shorthand).toHaveLength(4);
  return parts as [string, string, string, string];
}

/** The review's table, then the smallest phone's two sizes and a tablet (the full-size rules). */
const SCREENS: Screen[] = [
  { w: 800, h: 360, safe: 0 }, { w: 780, h: 360, safe: 0 }, { w: 760, h: 360, safe: 0 }, { w: 844, h: 390, safe: 47 },
  { w: 896, h: 414, safe: 44 }, { w: 852, h: 393, safe: 59 }, { w: 736, h: 414, safe: 0 }, { w: 667, h: 375, safe: 0 },
  { w: 568, h: 320, safe: 0 }, { w: 640, h: 360, safe: 0 }, { w: 1180, h: 820, safe: 0 }, { w: 600, h: 520, safe: 0 },
];

/**
 * Where the board's sheet and Pause stand on `s` in touch mode. The sheet is the board's one flex item, centred in the
 * board's padding box and never wider than it; Close stands inside the sheet, anywhere down the board's height.
 */
function boxes(s: Screen) {
  const board = { ...decls('.mission-board', s.h), ...decls('.touch-mode .mission-board', s.h) };
  const [top, right, bottom, left] = sides(board.padding).map((v) => px(v, s));
  const padRight = board['padding-right'] ? px(board['padding-right'], s) : right;
  const room = s.w - left - padRight;
  const sheetW = Math.min(px(decls('.mission-board-sheet', s.h).width, s), room);
  const sheetLeft = left + (room - sheetW) / 2;
  const pause = decls('.touch-pause', s.h);
  const pauseRight = s.w - px(pause.right, s);
  return {
    board: { top, bottom: s.h - bottom },
    sheet: { left: sheetLeft, right: sheetLeft + sheetW },
    pause: { left: pauseRight - px(pause.width, s), right: pauseRight, top: px(pause.top, s), bottom: px(pause.top, s) + px(pause.height, s) },
  };
}

test('under the mission board the touch layer leaves only Pause, over the board, and takes no other finger', () => {
  const layer = decls('.touch.touch-board', 360);
  // Over the board's scrim (which takes every tap beside the sheet), or Pause could not be pressed.
  expect(layer['z-index']).toBe('var(--z-hud)');
  const z = (name: string): number => parseInt(tokens(360)[name], 10);
  expect(z('--z-hud')).toBeGreaterThan(z('--z-journal'));
  expect(decls('.mission-board', 360)['z-index']).toBe('var(--z-journal)');
  // The layer itself lets every finger through to the board; only Pause takes its own.
  expect(layer['pointer-events']).toBe('none');
  expect(decls('.touch.touch-board > :not(.touch-pause)', 360).display).toBe('none');
  expect(decls('.touch.touch-board > .touch-pause', 360)['pointer-events']).toBe('auto');
  // At every height: none of it sits inside a media query.
  for (const r of RULES.filter((x) => x.selectors.some((sel) => sel.includes('.touch-board')))) expect(r.block, r.selectors.join(', ')).toBeNull();
});

test('on every phone of the review, Pause stands clear of the sheet, so nothing that takes a finger is on Close', () => {
  for (const s of SCREENS) {
    const { board, sheet, pause } = boxes(s);
    const where = `${s.w}x${s.h}${s.safe ? ` (safe ${s.safe})` : ''}: sheet ${sheet.left}..${sheet.right}, Pause ${pause.left}..${pause.right} x ${pause.top}..${pause.bottom}`;
    // Beside the sheet (Close is inside it), or above the board's whole box.
    expect(pause.left >= sheet.right || pause.bottom <= board.top, where).toBe(true);
    // And Pause is on the screen, inside the safe area.
    expect(pause.right, where).toBeLessThanOrEqual(s.w - s.safe);
    expect(pause.top, where).toBeGreaterThanOrEqual(0);
    // The sheet keeps a readable width beside it.
    expect(sheet.right - sheet.left, where).toBeGreaterThanOrEqual(480);
  }
});

test('the board takes the pointer over the whole screen, so a tap beside the sheet reaches it', () => {
  const board = decls('.mission-board', 360);
  expect([board.position, board.inset, board['pointer-events']]).toEqual(['absolute', '0', 'auto']);
});

// --- A tap beside the sheet, on just enough of a DOM (Node has none) --------------------------------------------------

class El {
  className = '';
  textContent = '';
  hidden = false;
  type = '';
  kids: El[] = [];
  parent: El | null = null;
  private readonly listeners: ((e: { target: El; stopPropagation(): void }) => void)[] = [];
  constructor(readonly ownerDocument: { createElement(tag: string): El }) {}
  appendChild(c: El): El {
    c.parent = this;
    this.kids.push(c);
    return c;
  }
  append(...cs: El[]): void {
    cs.forEach((c) => this.appendChild(c));
  }
  replaceChildren(...cs: El[]): void {
    this.kids = [];
    this.append(...cs);
  }
  setAttribute(): void {}
  addEventListener(type: string, fn: (e: { target: El; stopPropagation(): void }) => void): void {
    if (type === 'click') this.listeners.push(fn);
  }
  focus(): void {}
  /** A click that lands on this element and bubbles up, as the browser's does. */
  click(): void {
    let stopped = false;
    const e = { target: this as El, stopPropagation: () => void (stopped = true) };
    for (let at: El | null = this; at && !stopped; at = at.parent) for (const fn of at.listeners) fn(e);
  }
  find(cls: string): El {
    const hit = [this, ...this.kids.flatMap((k) => k.all())].find((k) => k.className.split(' ').includes(cls));
    if (!hit) throw new Error(`no .${cls}`);
    return hit;
  }
  all(): El[] {
    return [this, ...this.kids.flatMap((k) => k.all())];
  }
}

const VIEW: DutyBoardView = { ...EMPTY_DUTY_BOARD, today: 'Today: Farming with Bram.' };

test('a tap or click beside the sheet closes the board as its Close button does; one on the sheet does not', () => {
  const doc = { createElement: (): El => new El(doc) };
  const root = new El(doc);
  const panel = new DutyBoardPanel(root as unknown as HTMLElement); // the duty board, in the mission board's shell (beta stage 04)
  let closed = 0;
  panel.onClose = () => void closed++;
  panel.open(VIEW, 'Day 4 · gates close in 7:20');
  const board = root.find('mission-board');
  // On the sheet, its heading or a line of it: read, not closed.
  for (const cls of ['mission-board-sheet', 'mission-board-heading', 'mission-board-text']) {
    board.find(cls).click();
    expect([panel.isOpen, closed], cls).toEqual([true, 0]);
  }
  // Beside the sheet: put away, and the run told, once (Game takes the mouse back, or engages in touch mode).
  board.click();
  expect([panel.isOpen, board.hidden, closed]).toEqual([false, true, 1]);
  panel.open(VIEW, 'Day 4 · gates close in 7:20');
  board.find('mission-board-close').click();
  expect([panel.isOpen, closed]).toEqual([false, 2]); // Close still closes it once, not twice through the scrim
});
