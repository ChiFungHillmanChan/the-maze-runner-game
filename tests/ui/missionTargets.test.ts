import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock } from './css';

// The missions' buttons as a finger's targets, pinned in the stylesheet (Node has no layout engine): the journal's Pin
// and the mission board's Close and Pin are 44 px in touch mode, as the game's other touch buttons are, at full size
// and in the compact layout alike (both lists scroll by finger, so they have the room).

const FULL = '@media (min-height: 501px)';
const COMPACT = '@media (max-height: 500px)';

// Comments out first, so a brace or a selector inside one is never read as a rule.
const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);

/** Every innermost rule in the sheet, in order: its selectors, the block it sits in (null: the top level), its declarations. */
const RULES = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
  const decls: Record<string, string> = {};
  for (const d of m[2].split(';')) {
    const i = d.indexOf(':');
    if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return { selectors: m[1].split(',').map((s) => s.trim()), block: enclosingBlock(css, depth, m.index + m[1].length), decls };
});

/** A selector's declarations in one block, later rules over earlier. */
const decls = (selector: string, block: string | null = null): Record<string, string> =>
  Object.assign({}, ...RULES.filter((r) => r.block === block && r.selectors.includes(selector)).map((r) => r.decls));

/** A button as a finger finds it at one height: its own rules, then touch mode's over them (the more specific). */
const touch = (selector: string, block: string): Record<string, string> => ({
  ...decls(selector), ...decls(selector, block), ...decls(`.touch-mode ${selector}`), ...decls(`.touch-mode ${selector}`, block),
});

const BUTTONS = ['.journal-pin', '.mission-board-close', '.mission-card-pin'];

test("in touch mode the journal's Pin and the mission board's Close and Pin are 44 px targets, at full size and in compact (UI-13)", () => {
  for (const selector of BUTTONS) {
    for (const block of [FULL, COMPACT]) {
      const d = touch(selector, block);
      for (const side of ['min-width', 'min-height']) expect(parseFloat(d[side]), `${selector} ${side} (${block})`).toBeGreaterThanOrEqual(44);
      // Nothing caps them under that.
      for (const cap of ['height', 'max-height', 'width', 'max-width']) expect(d[cap], `${selector} ${cap} (${block})`).toBeUndefined();
    }
  }
});

test('with a mouse the three buttons are as they were', () => {
  expect(decls('.journal-pin').padding).toBe('1px 10px');
  expect(decls('.journal-pin')['min-height']).toBeUndefined();
  for (const selector of ['.mission-board-close', '.mission-card-pin']) expect(decls(selector)['min-height']).toBe('32px');
});

test("the journal's Pin takes a finger: its pane lets presses through, so the button asks for its own", () => {
  expect(decls('.journal-pin')['pointer-events']).toBe('auto');
});
