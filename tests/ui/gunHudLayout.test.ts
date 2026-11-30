import { expect, test } from 'vitest';
import { STYLES, cssDepth, enclosingBlock } from './css';

// The gun's chips against the Use prompt (review UI-10), counted from the stylesheet (Node has no layout engine). The
// chips hang from the screen's centre: the count, whose Husk the ring is on, and with a mouse how to fire. The prompt
// stands on a line 22% up the screen, above the bottom safe area ("Ask everyone not to fire", "Put the gun down"). A
// stack three chips deep under the ring reached it on a short screen: the label's chip covered the prompt's upper half
// under 375 px of height (by 15 px at 568x320, by 4 px at 640x360), and the hint's under about 475 px. Every size here
// is set in px and plain numbers, so the heights are exact. Widths are text and are not counted.

/** The compact layout's blocks: the screens' own, and the token files' (written `all and`, the same screens). */
const isCompact = (block: string | null): boolean => block === '@media (max-height: 500px)' || block === '@media all and (max-height: 500px)';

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

/** A selector's declarations on a screen `h` px tall: the top level's, with the compact blocks' over them when they apply. */
function decls(selector: string, h: number): Record<string, string> {
  const of = (inBlock: (block: string | null) => boolean): Record<string, string> =>
    Object.assign({}, ...RULES.filter((r) => inBlock(r.block) && r.selectors.includes(selector)).map((r) => r.decls));
  const out = { ...of((b) => b === null), ...(h <= 500 ? of(isCompact) : {}) };
  expect(Object.keys(out).length, `a rule for ${selector}`).toBeGreaterThan(0);
  return out;
}

/**
 * A length down the screen in px: var() from the tokens (the bottom safe area is `safe`, the others 0), a percentage
 * of the screen's height, and calc() worked out. Fails on anything else.
 */
function px(value: string | undefined, h: number, safe = 0): number {
  expect(value, 'a length').toBeTypeOf('string');
  const t = decls(':root', h);
  let js = value!;
  for (let i = 0; i < 10 && js.includes('var('); i++) {
    js = js.replace(/var\((--[\w-]+)\)/g, (_, name: string) => (name === '--safe-bottom' ? `${safe}px` : name.startsWith('--safe-') ? '0px' : `(${t[name] ?? 'NaN'})`));
  }
  js = js.replace(/(-?\d+(?:\.\d+)?)%/g, (_, n: string) => `${(parseFloat(n) * h) / 100}px`).replace(/calc\(/g, '(').replace(/(-?\d+(?:\.\d+)?)px/g, '$1');
  expect(js, value).toMatch(/^[\d\s.+\-*/()]*$/); // nothing but numbers and sums left
  return Function(`return ${js}`)() as number;
}

type Chip = 'gun-bullets' | 'gun-aim' | 'gun-hint';
const CHIPS: Chip[] = ['gun-bullets', 'gun-aim', 'gun-hint'];

/** A chip's box down the screen: hung from the HUD's top (the screen's) by its `top`, one line and its padding tall. */
function chip(cls: Chip, h: number) {
  const d = decls(`.${cls}`, h);
  expect([d.position, d['white-space']], cls).toEqual(['absolute', 'nowrap']);
  const font = /(\d+(?:\.\d+)?)px\/(\d+(?:\.\d+)?) /.exec(d.font ?? '');
  expect(font, `${cls}: a size and a line height in its font`).not.toBeNull();
  expect(d['line-height'], cls).toBeUndefined();
  const size = d['font-size'] ? px(d['font-size'], h) : parseFloat(font![1]);
  const pad = /^(\d+)px \d+px$/.exec(d.padding ?? '');
  expect(pad, `${cls}: its padding`).not.toBeNull();
  const top = px(d.top, h);
  // Which side of the screen's centre line it keeps to, or 'centre' when it stands across it.
  const side = d.left === '50%' && d.transform === 'translateX(-50%)' ? 'centre'
    : d.transform === 'none' && d.left === 'auto' && /^calc\(50% \+ \d+px\)$/.test(d.right ?? '') ? 'left'
    : d.transform === 'none' && d.right === undefined && /^calc\(50% \+ \d+px\)$/.test(d.left ?? '') ? 'right'
    : 'unknown';
  return { cls, top, bottom: top + size * parseFloat(font![2]) + 2 * parseInt(pad![1], 10), side };
}

/** Where the prompt's box starts, down a screen `h` px tall whose bottom safe area is `safe`. */
function promptTop(h: number, safe = 0): number {
  const prompt = decls('.prompt', h);
  expect([prompt.position, prompt.bottom, prompt['box-sizing']]).toEqual(['absolute', '0', 'border-box']);
  const height = px(prompt['min-height'], h);
  // Its key and its padding are no taller than that, so the minimum is its height.
  expect(px(decls('.prompt-key', h).height, h) + 2 * parseFloat(prompt.padding)).toBeLessThanOrEqual(height);
  return h - px(decls('.hud-prompt-group', h).bottom, h, safe) - height;
}

test('the count is as the rules below take it: the HUD fills the screen, the ring is 14 px at its centre, the prompt stands on the 22% line', () => {
  const hud = decls('.gun-hud', 360);
  expect([hud.position, hud.inset]).toEqual(['absolute', '0']);
  const ring = decls('.gun-cross', 360);
  expect([ring.top, ring.height, ring.margin]).toEqual(['50%', '14px', '-7px 0 0 -7px']);
  expect(decls('.hud-stack', 360).position).toBe('absolute');
  expect(decls('.hud-prompt-group', 360).bottom).toBe('calc(22% + var(--safe-bottom))');
  expect([promptTop(320), promptTop(360), promptTop(720)].map((n) => Math.round(n * 10) / 10)).toEqual([219.6, 250.8, 525.6]);
  expect(promptTop(390, 21)).toBeCloseTo(253.2, 5); // a phone's home bar lifts it
});

test('at 568 x 320 and 640 x 360 the count, the label and the hint all end above the Use prompt (UI-10)', () => {
  for (const h of [320, 360]) {
    for (const cls of CHIPS) {
      const c = chip(cls, h);
      expect(c.bottom, `${cls} at ${h}: ends ${c.bottom}, the prompt starts ${promptTop(h)}`).toBeLessThanOrEqual(promptTop(h));
    }
  }
});

test('and at every height from 320 px up; in touch mode, where a home bar lifts the prompt 21 px, the count and the label still do', () => {
  for (let h = 320; h <= 1200; h++) {
    for (const cls of CHIPS) expect(chip(cls, h).bottom, `${cls} at ${h}`).toBeLessThanOrEqual(promptTop(h));
    // Touch mode has no hint (gunView): its Fire button says it.
    for (const cls of ['gun-bullets', 'gun-aim'] as const) expect(chip(cls, h).bottom, `${cls} at ${h} over a home bar`).toBeLessThanOrEqual(promptTop(h, 21));
  }
});

test('no chip stands on the ring, and two chips on one line keep to opposite sides of the centre', () => {
  for (const h of [320, 360, 500, 501, 720, 1080]) {
    const boxes = CHIPS.map((cls) => chip(cls, h));
    for (const c of boxes) {
      expect(c.top, `${c.cls} at ${h}`).toBeGreaterThanOrEqual(h / 2 + 7 + 2); // the ring's foot, and a little air
      expect(c.side, `${c.cls} at ${h}`).not.toBe('unknown');
    }
    for (const a of boxes) for (const b of boxes) {
      if (a.cls >= b.cls || a.bottom <= b.top || b.bottom <= a.top) continue;
      expect([a.side, b.side].sort(), `${a.cls} and ${b.cls} at ${h}`).toEqual(['left', 'right']);
    }
  }
});

test('the count takes the left of a shared line: it is the narrow one, and the top-left stack ends a gap short of the middle', () => {
  // The stack's width stops at the story meter's edge less a gap: 103 px from the centre in compact. "Bullets 20" in
  // 13 px type is about 85 px with its padding; a label ("Your own Husk") is over 100.
  const stack = decls('.hud-stack-tl', 360);
  expect(stack['max-width']).toBe('min(var(--stack-tl-w), calc(50% - var(--story-meter-w) / 2 - var(--gap) - var(--hud-edge) - var(--safe-left)))');
  expect(px('calc(var(--story-meter-w) / 2 + var(--gap))', 360)).toBe(103);
  const count = chip('gun-bullets', 360), label = chip('gun-aim', 360);
  if (count.bottom > label.top && label.bottom > count.top) {
    expect(count.side).toBe('left');
    expect(px(/\+ (\d+px)\)$/.exec(decls('.gun-bullets', 360).right)![1], 360) + 85).toBeLessThanOrEqual(103);
  }
});
