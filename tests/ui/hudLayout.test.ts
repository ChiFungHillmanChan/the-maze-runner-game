import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { missionCard } from '../../src/story/missionBoard';
import { GRAPH, MISSIONS } from '../../src/story/missions';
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
  for (const s of ['.hud-items', '.hud-duty', '.hud-pin-rest', '.hud-pin-place', '.hud-glow', '.prompt-verb']) {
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

test("the pin's line gives way at its title's end, then at its place's: the stars, the title's first word, the marker and the distance are never cut (spec 9.8, UI-9, BS-8)", () => {
  // `★★★ Late from the maze · ↗ Ivo's cache · 40 m` in a stack 173 px wide at 568x320: one ellipsis on the whole line
  // ended it inside the title, and the marker was never seen (UI-9). Then the title alone gave way, down to "★..".
  const pin = rule('.hud-pin'), part = rule('.hud-pin > *'), rest = rule('.hud-pin-rest'), place = rule('.hud-pin-place');
  // One line, its parts side by side, nothing outside the chip, and no ellipsis of the line's own. The chip is as wide
  // as the stack lets it be, which is the Today card's width over it.
  expect([pin.display, pin['white-space'], pin.overflow, pin['max-width']]).toEqual(['flex', 'nowrap', 'hidden', '100%']);
  expect(pin['text-overflow']).toBeUndefined();
  // No part shrinks unless it says so, and each keeps the spaces its text starts or ends with.
  expect([part.flex, part['white-space']]).toEqual(['none', 'pre']);
  for (const fixed of ['.hud-pin-stars', '.hud-pin-first', '.hud-pin-mark', '.hud-pin-far']) expect(css, fixed).not.toMatch(new RegExp(`\\${fixed}[^{]*\\{[^}]*flex`));
  // The title after its first word goes first, down to nothing, and only then the place's name: a million to one.
  expect([rest.flex, rest['min-width']]).toEqual(['0 1000000 auto', '0']);
  expect([place.flex, place['min-width']]).toEqual(['0 1 auto', '0']);
  // The two rules that cut come after the one that holds every part, which they outrank by their place alone.
  expect(css.indexOf('.hud-pin > * {')).toBeLessThan(Math.min(css.indexOf('.hud-pin-rest {'), css.indexOf('.hud-pin-place {')));
});

// The pin's font as Chrome draws it (13 px, 0.02em apart), in px: each string measured in the chip at 568x320.
const PIN_PX: Record<string, number> = {
  '★★★★★ ': 70.41, '★★ ': 30.3, '5★ ': 24.59, '2★ ': 24.39, Twenty: 44.73, ' bullets': 43.95, 'Lio:': 21.64, ' a driving lesson': 97.22,
  ' · ↗ ': 24.09, 'The truck, by the workshop': 164.31, ' · 120 m': 47.05,
};
const pinPx = (...parts: string[]): number => parts.reduce((w, t) => {
  expect(PIN_PX[t], `"${t}" has a measured width`).toBeTypeOf('number');
  return w + PIN_PX[t];
}, 0);

/** The room the pin's text has at a screen `w` px wide: the top-left stack's width, less the chip's two sides. */
function pinRoom(w: number, compact: boolean): number {
  // A token's px: its own, or the spacing step it names (`var(--s-2)`).
  const px = (file: string, name: string, small = compact): number => {
    const v = token(file, name, small), step = /^var\((--s-\d)\)$/.exec(v);
    const n = parseFloat(step ? token('tokens.css', step[1]) : v);
    expect(Number.isFinite(n), `${name}: ${v}`).toBe(true);
    return n;
  };
  const tl = rule('.hud-stack-tl')['max-width'];
  expect(tl).toBe('min(var(--stack-tl-w), calc(50% - var(--story-meter-w) / 2 - var(--gap) - var(--hud-edge) - var(--safe-left)))');
  const stack = Math.min(
    px('tokens-hud.css', '--stack-tl-w'),
    w / 2 - px('tokens-hud.css', '--story-meter-w') / 2 - px('tokens.css', '--gap', false) - px('tokens-hud.css', '--hud-edge'),
  );
  expect(rule('.hud-pin').padding).toBe('5px 10px');
  return stack - 20;
}

test('on a short screen the pin counts its stars, "5★ Twenty bullets", so the title has the row\'s room; a full-size screen keeps the row (BS-8)', () => {
  // The chip's rooms, as the browser lays them out: 153 px at 568x320, 189 at 640x360 and 300 on a desktop.
  expect([pinRoom(568, true), pinRoom(640, true), pinRoom(1512, false)]).toEqual([153, 189, 300]);
  // With the row, "★★★★★ Twenty bullets" was 6 px too wide at 568x320 and read "Twenty bull…".
  expect(pinPx('★★★★★ ', 'Twenty', ' bullets')).toBeGreaterThan(pinRoom(568, true));
  // The short screen hides the row and writes the number the HUD gives the chip (hud.test.ts), before the title.
  expect(rule('.hud-pin-stars', true).display).toBe('none');
  expect(rule('.hud-pin::before', true)).toMatchObject({ content: 'attr(data-count)', flex: 'none', 'white-space': 'pre' });
  // Only there: at full size the row stays and no number is written.
  expect(ruleHeads(css, '.hud-pin::before').filter((at) => enclosingBlock(css, depth, at) !== COMPACT)).toEqual([]);
  expect(ruleHeads(css, '.hud-pin-stars').filter((at) => enclosingBlock(css, depth, at) !== COMPACT)).toEqual([]);
  expect(pinPx('★★★★★ ', 'Twenty', ' bullets')).toBeLessThanOrEqual(pinRoom(1512, false));
  // Whole at both phone sizes.
  for (const w of [568, 640]) expect(pinPx('5★ ', 'Twenty', ' bullets'), `at ${w}`).toBeLessThanOrEqual(pinRoom(w, true));
});

test('the longest title beside a place keeps its first word, the marker and the distance on a phone, with room left for the start of the place\'s name (BS-8)', () => {
  // Of the cards the pin can point from (those with a place in the base), the longest title, by the longest place.
  const placed = MISSIONS.map((m) => missionCard(GRAPH.def(m.id))).filter((c) => c.at !== null).sort((a, b) => b.title.length - a.title.length);
  expect([placed[0].stars, placed[0].title, placed[0].where]).toEqual([2, 'Lio: a driving lesson', 'The truck, by the workshop']);
  expect(Math.max(...placed.map((c) => c.where.length))).toBe(placed[0].where.length);
  // `2★ Lio: a driving lesson · ↗ The truck, by the workshop · 120 m` is 379 px: it fits no phone's chip.
  const never = pinPx('2★ ', 'Lio:', ' · ↗ ', ' · 120 m'), all = never + pinPx(' a driving lesson', 'The truck, by the workshop');
  for (const w of [568, 640]) {
    const room = pinRoom(w, true);
    expect(all).toBeGreaterThan(room);
    // What is never cut fits, and what is left over goes to the place's name: at least three letters and the ellipsis.
    expect(room - never, `at ${w}`).toBeGreaterThanOrEqual(30);
    // The title's end gives way wholly before the place's name loses a letter, and here it has to.
    expect(never + pinPx('The truck, by the workshop')).toBeGreaterThan(room);
  }
});

test("while the title still has an end to give, the place's name loses nothing a browser can lay out: no ellipsis on a name that fits (BS-8)", () => {
  // Both parts shrink in one pass, each by its factor times its width, so the place's name gives a share of whatever
  // the title's end gives; and a name short by any part of a px gets an ellipsis that takes letters with it. At a
  // thousand to one "The truck, by the workshop" lost 0.14 px on a desktop, its chip 300 px wide, and read
  // "The truck, by the worksh…" beside a title that had only begun to give way.
  const factor = (flex: string): number => Number(flex.split(' ')[1]);
  const ratio = factor(rule('.hud-pin-rest').flex) / factor(rule('.hud-pin-place').flex);
  const room = pinRoom(1512, false), restW = PIN_PX[' a driving lesson'], placeW = PIN_PX['The truck, by the workshop'];
  const over = pinPx('★★ ', 'Lio:', ' a driving lesson', ' · ↗ ', 'The truck, by the workshop', ' · 120 m') - room;
  expect(over).toBeGreaterThan(0);
  expect(over).toBeLessThan(restW); // the title's end alone can give it
  // What the place's name gives of it; a browser lays out in 64ths of a px, so under half of one it gives nothing.
  const LAID = 1 / 64;
  expect((over * placeW) / (ratio * restW + placeW)).toBeLessThan(LAID / 2);
  // And so for any title and any place in any chip: the name never gives more than its own width over the ratio, and
  // it is never wider than the widest chip.
  expect(room / ratio).toBeLessThan(LAID / 2);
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
