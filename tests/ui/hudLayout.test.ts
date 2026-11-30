import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock, ruleHeads } from './css';

// The HUD's layout in look A, pinned in the stylesheet's text (Node has no layout engine): corner stacks placed from
// the size tokens rather than hand-summed pixels, long text kept inside its box, no blur, and HUD text that reads.

// Comments out, so a word or a colon in one is no declaration.
const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
const { depth } = cssDepth(css);
const COMPACT = '@media (max-height: 500px)';
const read = (f: string): string => readFileSync(new URL(`../../src/ui/styles/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of every rule with exactly this selector, top level (`compact` false) or compact (true), later over earlier. */
function rule(selector: string, compact = false): Record<string, string> {
  const out: Record<string, string> = {};
  const heads = ruleHeads(css, selector).filter((at) => (enclosingBlock(css, depth, at) === COMPACT) === compact);
  expect(heads.length, `a ${compact ? 'compact ' : ''}rule for ${selector}`).toBeGreaterThan(0);
  for (const at of heads) {
    for (const d of css.slice(at + 1, css.indexOf('}', at)).split(';')) {
      const [k, v] = d.split(/:(.+)/s).map((x) => x?.trim());
      if (k && v) out[k] = v;
    }
  }
  return out;
}

/** The value a token is given on :root in `file` (its compact value with `compact`, under `max-height: 500px`). */
function token(file: string, name: string, compact = false): string {
  const text = read(file);
  const at = text.search(/@media (all and )?\(max-height: 500px\)/);
  const part = compact ? text.slice(at) : at < 0 ? text : text.slice(0, at);
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(part);
  expect(m, `${name} in ${file}${compact ? ' (compact)' : ''}`).not.toBeNull();
  return m![1].trim();
}

const pxTerms = (v: string): number => [...v.matchAll(/\d+(?:\.\d+)?px/g)].length;

test('no backdrop-filter or blur in any stylesheet', () => {
  expect(css).not.toMatch(/backdrop-filter/);
  expect(css).not.toMatch(/blur\(/);
});

test('no HUD rule places an element by summed pixel offsets', () => {
  const hud = read('02-hud.css');
  for (const m of hud.matchAll(/^\s*(top|bottom|left|right):\s*([^;]+);/gm)) {
    expect(pxTerms(m[2]), `${m[1]}: ${m[2]}`).toBeLessThan(2);
  }
  // The stacks and the compass stand on the HUD's insets.
  expect(rule('.hud-stack-tl').top).toBe('calc(var(--hud-top) + var(--safe-top))');
  expect(rule('.hud-stack-tl').left).toBe('calc(var(--hud-edge) + var(--safe-left))');
  expect(rule('.hud-stack-tr').padding).toBe('calc(var(--hud-top) + var(--safe-top)) calc(var(--hud-edge) + var(--safe-right)) 0 0');
  expect(rule('.hud-compass').top).toBe('calc(var(--hud-top) + var(--safe-top))');
  // The objective no longer drops below the task panel by a typed height: the stack closes up instead.
  expect(css).not.toMatch(/\.hud-objective:has/);
});

test('the top-left stack fits at 640x360 with a task running: narrow, and above the prompt group', () => {
  const tl = rule('.hud-stack-tl');
  // Its bottom stays over the prompt's room above the 22% line (78% from the top), from wherever its top is.
  expect(tl['max-height']).toBe('calc(78% - var(--prompt-h) - var(--gap) - var(--hud-top) - var(--safe-top) - var(--safe-bottom))');
  // It stops a gap short of the story meter in the middle, and at its own widest.
  expect(tl['max-width']).toBe(
    'min(var(--stack-tl-w), calc(50% - var(--story-meter-w) / 2 - var(--gap) - var(--hud-edge) - var(--safe-left)))',
  );
  expect(parseFloat(token('tokens-hud.css', '--stack-tl-w', true))).toBeLessThanOrEqual(260);
  // 640x360: room for the stack is 78% of 360, less the prompt's room, a gap and the top inset.
  const room = 0.78 * 360 - parseFloat(token('tokens-hud.css', '--prompt-h', true)) - 8 - parseFloat(token('tokens-hud.css', '--hud-top', true));
  expect(room).toBeGreaterThanOrEqual(230); // the worst stack drawn at that size (clock, 3-line objective, duty, task) is about 222 px
  // The objective is the one part that gives way, and its words stop at three lines there.
  expect(rule('.hud-objective')).toMatchObject({ 'flex-shrink': '1', 'min-height': '0', overflow: 'hidden' });
  expect(rule('.hud-objective-text', true)['-webkit-line-clamp']).toBe('3');
  expect(rule('.hud-stack > *')['flex-shrink']).toBe('0');
});

test('long strings stay inside their boxes', () => {
  for (const s of ['.hud-objective', '.toast']) {
    const r = rule(s);
    expect(r['max-width'], `${s} max-width`).toBeTruthy();
    expect(r['overflow-wrap'], `${s} wraps`).toBe('anywhere');
  }
  for (const s of ['.hud-items', '.hud-duty', '.hud-pin-text', '.hud-pin-where', '.hud-glow', '.prompt-verb']) {
    const r = rule(s);
    expect(r['text-overflow'], `${s} ellipsis`).toBe('ellipsis');
    expect(r.overflow, `${s} overflow`).toBe('hidden');
  }
  expect(rule('.hud-items')['max-width']).toBeTruthy();
  expect(rule('.hud-duty')['max-width']).toBe('100%');
  expect(rule('.hud-pin')['max-width']).toBe('100%');
  expect(rule('.hud-glow')['max-width']).toBe('100%');
  expect(rule('.prompt')['max-width']).toBe('100%');
  expect(rule('.prompt-verb')['min-width']).toBe('0');
});

test("the pin's line cuts only its title short, so the direction marker to its place is always read (spec 9.8, UI-9)", () => {
  // `★★★ Late from the maze · ↗ Ivo's cache · 40 m` in a stack 173 px wide at 568x320: one ellipsis on the whole line
  // ended it inside the title, and the marker was never seen.
  const pin = rule('.hud-pin'), title = rule('.hud-pin-text'), where = rule('.hud-pin-where');
  // One line, its two parts side by side, nothing outside the chip, and no ellipsis of the line's own.
  expect([pin.display, pin['white-space'], pin.overflow, pin['max-width']]).toEqual(['flex', 'nowrap', 'hidden', '100%']);
  expect(pin['text-overflow']).toBeUndefined();
  // The title gives way, down to nothing, with an ellipsis.
  expect([title.flex, title['min-width']]).toEqual(['0 1 auto', '0']);
  // The place's part never shrinks for the title's sake. Alone wider than the chip, it is cut at its far end, so the
  // marker at its start is the last thing to go.
  expect([where.flex, where['max-width']]).toEqual(['none', '100%']);
  // Its text starts ` · `: the space at the start of its own box is kept.
  expect(where['white-space']).toBe('pre');
});

test('touch: the mini map starts below Journal and Pause, from the size tokens, never literal sums', () => {
  const full = rule('.touch-mode .mini-map');
  expect(full.position).toBe('absolute');
  expect(full.top).toBe('calc(var(--hud-top) + var(--touch-small) + var(--gap) + var(--safe-top))');
  expect(full.right).toBe('calc(var(--hud-edge) + var(--safe-right))');
  // Compact: beside them, under the pages chip.
  const short = rule('.touch-mode .mini-map', true);
  expect(short.top).toBe('calc(var(--hud-top) + var(--chip-h) + var(--gap) + var(--safe-top))');
  expect(short.right).toBe('calc(var(--hud-edge) + 2 * (var(--touch-small) + var(--gap)) + var(--safe-right))');
  for (const v of [full.top, full.right, short.top, short.right]) expect(pxTerms(v), v).toBe(0);
  // The pages chip leaves the buttons their room on its row at full size, and keeps the corner in compact.
  expect(rule('.touch-mode .hud-pages').margin).toBe('calc((var(--touch-small) - var(--chip-h)) / 2) calc(2 * (var(--touch-small) + var(--gap))) 0 0');
  expect(rule('.touch-mode .hud-pages', true).margin).toBe('0');
});

test('the fps counter sits under the mini map from the tokens, at --z-fps', () => {
  const fps = rule('.fps-counter');
  expect(fps['z-index']).toBe('var(--z-fps)');
  expect(fps.top).toBe('calc(var(--hud-top) + var(--chip-h) + var(--gap) + var(--mini-size) + var(--gap) + var(--safe-top))');
  expect(fps.right).toBe('calc(var(--hud-edge) + var(--safe-right))');
  expect(rule('html.touch-input .fps-counter').top).toBe(
    'calc(var(--hud-top) + var(--touch-small) + var(--gap) + var(--mini-size-touch) + var(--gap) + var(--safe-top))',
  );
  // Compact touch: the map stands beside the buttons, so the counter goes under Pause.
  expect(pxTerms(rule('html.touch-input .fps-counter', true).top)).toBe(0);
  // The pages chip is a chip tall, which the counter's place counts on.
  expect(rule('.hud-pages').height).toBe('var(--chip-h)');
});

test('a part given a display of its own still hides', () => {
  for (const s of ['.prompt[hidden]', '.prompt-key[hidden]', '.mini-map[hidden]', '.hud-meter[hidden]', '.hud-crouch[hidden]', '.hud-duty[hidden]', '.hud-pin[hidden]', '.hud-glow[hidden]', '.task-hud[hidden]']) {
    expect(rule(s).display, s).toBe('none');
  }
});

test('HUD text reads at 4.5:1 on a chip over a white frame', () => {
  const hex = token('tokens.css', '--c-text');
  const chip = token('tokens.css', '--c-chip').match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/)!.slice(1).map(Number);
  const text = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const a = chip[3];
  const under = [0, 1, 2].map((i) => chip[i] * a + 255 * (1 - a)); // the chip over white
  const lum = (c: number[]): number => {
    const [r, g, b] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(text), lum(under)].sort((x, y) => y - x);
  expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(4.5);
});

test('an open sheet sends the HUD story lines and bars aside, a conversation the bottom bars', () => {
  const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).toMatch(/\.game-ui:has\(:is\(\.journal, \.chart-board, \.mission-board, \.page-overlay, \.exit-panel\):not\(\[hidden\]\)\) :is\(\.hud-objective, \.hud-pin, \.hud-duty, \.task-hud, \.hud-prompt-group, \.hud-bottom\) \{\s*visibility: hidden;/);
  expect(css).toMatch(/\.game-ui:has\(\.dialogue:not\(\[hidden\]\)\) \.hud-bottom \{\s*visibility: hidden;/);
});
